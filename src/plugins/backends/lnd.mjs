/**
 * Minimal LND REST adapter implementing LightningProvider.
 *
 * Expected config fields:
 * - LND_REST_URL    e.g. https://127.0.0.1:8080
 * - LND_MACAROON_HEX
 *
 * NOTE: This assumes TLS is already trusted or you handle NODE_TLS_REJECT_UNAUTHORIZED=0
 * in your dev env if using self-signed certs.
 */

/**
 * @param {ReturnType<import("../../config.mjs").loadConfig>} config
 */
export async function createLightningBackend(config) {
  const baseUrl = (config.LND_REST_URL || "").replace(/\/$/, "");
  const macaroon = config.LND_MACAROON_HEX || "";

  if (!baseUrl || !macaroon) {
    console.warn("[lnd-backend] Missing LND_REST_URL or LND_MACAROON_HEX");
  }

  /**
   * Call LND REST API with macaroon header.
   * @param {string} path
   * @param {string} [method]
   * @returns {Promise<any>}
   */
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

  /**
   * Decode a BOLT11 invoice using /v1/payreq/{pay_req}
   */
  async function decodeInvoice(bolt11) {
    const info = await callLnd(`/v1/payreq/${encodeURIComponent(bolt11)}`);

    return {
      settled: false, // decodePayReq itself doesn't know if it's paid
      amountSats: String(info.num_satoshis ?? "0"),
      network: info.network || "btc-lightning-mainnet",
      description: info.description,
      paymentHash: info.payment_hash,
      timestamp: info.timestamp, // <--- added
      expiry: info.expiry,       // <--- added
      rawDecode: info
    };
  }

  /**
   * Lookup invoice status using /v1/invoice/{r_hash_str}
   */
  async function getInvoiceStatus(bolt11) {
    const decoded = await decodeInvoice(bolt11);

    if (!decoded.paymentHash) {
      // can't lookup without payment hash
      return {
        settled: false,
        amountSats: decoded.amountSats,
        network: decoded.network,
        description: decoded.description,
        paymentHash: undefined,
        timestamp: decoded.timestamp,
        expiry: decoded.expiry,
        rawDecode: decoded.rawDecode,
        rawInvoice: null
      };
    }

    const inv = await callLnd(`/v1/invoice/${decoded.paymentHash}`);

    return {
      settled: Boolean(inv.settled),
      amountSats: String(inv.amt_paid_sat ?? decoded.amountSats),
      network: decoded.network,
      description: decoded.description || inv.memo,
      paymentHash: decoded.paymentHash,
      timestamp: decoded.timestamp, // reuse decoded, not "info"
      expiry: decoded.expiry,
      rawDecode: decoded.rawDecode,
      rawInvoice: inv
    };
  }

  // This object matches the LightningProvider interface.
  return {
    decodeInvoice,
    getInvoiceStatus
  };
}
