import fetch from "node-fetch";

/**
 * Minimal LND REST adapter skeleton.
 * You'll flesh out decodeInvoice/getInvoiceStatus later.
 */
export async function createLightningBackend(config) {
  const baseUrl = (config.LND_REST_URL || "").replace(/\/$/, "");
  const macaroon = config.LND_MACAROON_HEX || "";

  if (!baseUrl || !macaroon) {
    console.warn("[lnd-backend] Missing LND_REST_URL or LND_MACAROON_HEX");
  }

  async function callLnd(path, method = "GET") {
    const res = await fetch(baseUrl + path, {
      method,
      headers: {
        "Grpc-Metadata-macaroon": macaroon
      }
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`LND error ${res.status}: ${text}`);
    }
    return res.json();
  }

  return {
    /**
     * Decode a BOLT11 invoice string.
     * @param {string} bolt11
     */
    async decodeInvoice(bolt11) {
      // TODO: real implementation using /v1/payreq
      // const info = await callLnd(`/v1/payreq/${encodeURIComponent(bolt11)}`);
      return {
        settled: false,
        amountSats: "0",
        network: "btc-lightning-mainnet",
        description: "decodeInvoice not implemented yet",
        raw: { bolt11 }
      };
    },

    /**
     * Check whether an invoice is settled.
     * @param {string} bolt11
     */
    async getInvoiceStatus(bolt11) {
      // TODO: real implementation mapping BOLT11 -> r_hash -> /v1/invoice
      return {
        settled: false,
        amountSats: "0",
        network: "btc-lightning-mainnet",
        description: "getInvoiceStatus not implemented yet",
        raw: { bolt11 }
      };
    }
  };
}
