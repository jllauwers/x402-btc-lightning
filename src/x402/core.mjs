/**
 * x402 core helpers: PaymentRequirements, PaymentPayload parsing, 402 bodies.
 */

/**
 * @typedef {Object} PaymentRequirements
 * @property {string} scheme               // e.g. "exact"
 * @property {string} network              // e.g. "btc-lightning-signet"
 * @property {string} maxAmountRequired    // amount in smallest units, as a string ("1000")
 * @property {string} [resource]
 * @property {string} [description]
 * @property {string} [mimeType]
 * @property {string} [payTo]
 * @property {number} [maxTimeoutSeconds]
 * @property {string} [asset]              // e.g. "BTC"
 */

/**
 * @typedef {Object} PaymentPayload
 * @property {1} x402Version
 * @property {string} scheme
 * @property {string} network
 * @property {any} payload                 // scheme-specific payload
 */

/**
 * @typedef {Object} X402ErrorResponseBody
 * @property {1} x402Version
 * @property {PaymentRequirements[]} [accepts]
 * @property {string} [error]
 * @property {string} [payer]
 */

/**
 * Parse a raw X-PAYMENT header JSON string into a PaymentPayload.
 *
 * Throws Errors with messages you can surface as `error` in x402 bodies:
 * - "invalid_payment_payload_json"
 * - "invalid_x402_version"
 * - "invalid_payment_payload_fields"
 *
 * @param {string} headerValue
 * @returns {PaymentPayload}
 */
export function parsePaymentPayload(headerValue) {
  let obj;
  try {
    obj = JSON.parse(headerValue);
  } catch (e) {
    const err = new Error("invalid_payment_payload_json");
    err.cause = e;
    throw err;
  }

  if (!obj || obj.x402Version !== 1) {
    throw new Error("invalid_x402_version");
  }

  if (typeof obj.scheme !== "string" || typeof obj.network !== "string") {
    throw new Error("invalid_payment_payload_fields");
  }

  return /** @type {PaymentPayload} */ (obj);
}

/**
 * Build a standard 402 response body.
 *
 * @param {PaymentRequirements[]} accepts
 * @param {string} [error]
 * @returns {X402ErrorResponseBody}
 */
export function build402Body(accepts, error) {
  /** @type {X402ErrorResponseBody} */
  const body = { x402Version: 1 };
  if (accepts && accepts.length) body.accepts = accepts;
  if (error) body.error = error;
  return body;
}

/**
 * Convenience helper: safely read & parse X-PAYMENT from an Express request.
 *
 * @param {import("express").Request} req
 * @returns {{ ok: true, payload: PaymentPayload } | { ok: false, error: string }}
 */
export function readPaymentPayloadFromRequest(req) {
  const header = req.headers["x-payment"];
  if (!header) {
    return { ok: false, error: "missing_payment_header" };
  }

  const raw = Array.isArray(header) ? header[0] : header;

  try {
    const payload = parsePaymentPayload(String(raw));
    return { ok: true, payload };
  } catch (e) {
    return { ok: false, error: e.message || "invalid_payment_payload" };
  }
}
