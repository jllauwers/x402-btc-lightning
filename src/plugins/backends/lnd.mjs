/**
 * Minimal LND REST adapter implementing LightningProvider.
 *
 * Expected config fields:
 * - LND_REST_URL      e.g. https://127.0.0.1:8081
 * - LND_MACAROON_HEX  may create and look up invoices, nothing more
 *
 * LND's certificate is self-signed by default: start Node with NODE_EXTRA_CA_CERTS=<path to tls.cert>.
 */

const TIMEOUT_MS = 5000;

/**
 * @param {ReturnType<import("../../config.mjs").loadConfig>} config
 * @returns {Promise<import("../../lightning/provider.mjs").LightningProvider>}
 */
export async function createLightningBackend(config) {
  const baseUrl = (config.LND_REST_URL || "").replace(/\/$/, "");
  const macaroon = config.LND_MACAROON_HEX || "";

  if (!/^https?:\/\//.test(baseUrl) || !URL.canParse(baseUrl)) {
    throw new Error("LND_REST_URL must be a URL that starts with https:// or http://");
  }
  if (!/^([0-9a-f]{2})+$/i.test(macaroon)) {
    throw new Error("LND_MACAROON_HEX must be a macaroon in hex");
  }

  /**
   * Call the LND REST API: POST when there is a body, GET otherwise.
   * @param {string} path
   * @param {object} [body]
   * @returns {Promise<any>}
   */
  async function callLnd(path, body) {
    let res;
    let reply;
    try {
      res = await fetch(baseUrl + path, {
        method: body ? "POST" : "GET",
        headers: { "Grpc-Metadata-macaroon": macaroon },
        body: body && JSON.stringify(body),
        redirect: "error", // a redirect would hand the macaroon to another address
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      reply = await res.json();
    } catch (err) {
      // Keep only the code: the message can quote a malformed macaroon or a piece of the reply,
      // and the reply to a lookup contains the preimage.
      const status = res ? ` (HTTP ${res.status})` : "";
      throw new Error(`LND request failed${status}: ${err.cause?.code || err.name}`);
    }

    if (!res.ok) {
      const err = new Error(`LND error ${res.status}: ${reply.message}`);
      err.status = res.status;
      throw err;
    }

    return reply;
  }

  return {
    async createInvoice({ amountSats, memo, expirySeconds }) {
      const reply = await callLnd("/v1/invoices", {
        value: amountSats,
        memo,
        expiry: String(expirySeconds)
      });
      return reply.payment_request;
    },

    async lookupInvoice(paymentHash) {
      let reply;
      try {
        reply = await callLnd(`/v1/invoice/${paymentHash}`);
      } catch (err) {
        if (err.status === 404) return null;
        throw err;
      }

      // Pick the fields we need: the reply also contains r_preimage, which must not leave this file.
      return {
        memo: reply.memo,
        amountSats: reply.value,
        settled: reply.state === "SETTLED",
        canceled: reply.state === "CANCELED",
        expiresAt: Number(reply.creation_date) + Number(reply.expiry)
      };
    }
  };
}
