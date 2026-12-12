/**
 * x402 version 1 over HTTP: headers, status codes and bodies. Nothing outside this folder knows them.
 */

/**
 * @typedef {Object} PaymentRequirements
 * @property {string} scheme               // "exact"
 * @property {string} network              // e.g. "btc-lightning-signet"
 * @property {string} maxAmountRequired    // price in satoshis, as a string ("1000")
 * @property {string} asset                // "BTC"
 * @property {string} payTo
 * @property {string} resource             // absolute URL
 * @property {string} description
 * @property {string} mimeType
 * @property {number} maxTimeoutSeconds    // equal to the invoice expiry
 * @property {{ invoice: string }} extra   // BOLT11 invoice to pay
 */

/**
 * @typedef {Object} PaymentPayload
 * @property {1} x402Version
 * @property {string} scheme
 * @property {string} network
 * @property {any} payload                 // scheme-specific payload
 */

/** Errors about the form of the payment. Version 1 answers these with 400, all others with 402. */
const MALFORMED = new Set(["invalid_payload", "invalid_x402_version", "invalid_preimage"]);

/**
 * Read the payment from the X-PAYMENT header.
 *
 * @param {import("express").Request} req
 * @returns {{ payment?: PaymentPayload, error?: string }}
 */
export function readPayment(req) {
  const header = req.get("X-PAYMENT");
  if (!header) return { error: "missing_payment_header" };

  let payment;
  try {
    payment = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  } catch {
    return { error: "invalid_payload" };
  }

  if (payment?.x402Version !== 1) return { error: "invalid_x402_version" };

  if (
    typeof payment.scheme !== "string" ||
    typeof payment.network !== "string" ||
    typeof payment.payload !== "object" ||
    payment.payload === null
  ) {
    return { error: "invalid_payload" };
  }

  return { payment };
}

/**
 * Refuse the request and say how to pay.
 *
 * @param {import("express").Response} res
 * @param {PaymentRequirements} requirements
 * @param {string} error
 */
export function sendPaymentRequired(res, requirements, error) {
  res.status(MALFORMED.has(error) ? 400 : 402).json({
    x402Version: 1,
    error,
    accepts: [requirements]
  });
}

/**
 * Put the receipt on the response of a paid request. Version 1 lists `payer` as required, but
 * Lightning does not reveal who paid, so it is left out, as in the upstream Lightning scheme.
 *
 * @param {import("express").Response} res
 * @param {{ transaction: string, network: string }} receipt
 */
export function setPaymentResponse(res, { transaction, network }) {
  const receipt = { success: true, transaction, network };
  res.set("X-PAYMENT-RESPONSE", Buffer.from(JSON.stringify(receipt)).toString("base64"));
}
