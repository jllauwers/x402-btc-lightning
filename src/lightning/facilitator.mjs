import { build402Body } from "../x402/core.mjs";

/**
 * @typedef {import("./provider.mjs").LightningProvider} LightningProvider
 * @typedef {import("../x402/core.mjs").PaymentRequirements} PaymentRequirements
 * @typedef {import("../x402/core.mjs").PaymentPayload} PaymentPayload
 */

/**
 * @typedef {PaymentRequirements & {
 *   scheme: "exact",
 *   network: string,
 *   asset?: string
 * }} LightningPaymentRequirements
 */

/**
 * @typedef {PaymentPayload & {
 *   scheme: "exact",
 *   network: string,
 *   payload: {
 *     bolt11: string;
 *     invoiceId?: string;
 *   }
 * }} LightningExactPayload
 */

/**
 * @typedef {Object} VerifyResponse
 * @property {string} [invalidReason]
 *
 * @typedef {Object} SettleResponse
 * @property {string} [errorReason]
 */

/**
 * LightningExactFacilitator implements x402 "exact" scheme for Bitcoin Lightning.
 */
export class LightningExactFacilitator {
  /**
   * @param {LightningProvider} provider
   */
  constructor(provider) {
    this.provider = provider;
  }

  /**
   * Verify the *shape* and economic conditions of the payment (network, amount).
   *
   * @param {LightningPaymentRequirements} requirements
   * @param {LightningExactPayload} payload
   * @returns {Promise<VerifyResponse>}
   */
  async verify(requirements, payload) {
    const bolt11 = payload && payload.payload && payload.payload.bolt11;
    if (!bolt11 || typeof bolt11 !== "string") {
      return { invalidReason: "invalid_bolt11" };
    }

    const decoded = await this.provider.decodeInvoice(bolt11);

    if (requirements.network && decoded.network && decoded.network !== requirements.network) {
      return { invalidReason: "wrong_network" };
    }

    if (decoded.expiry && decoded.timestamp) {
        const nowSec = Math.floor(Date.now() / 1000);
        const createdSec = Number(decoded.timestamp);
        const expirySec = Number(decoded.expiry);

        const maxSkew = Number(process.env.LIGHTNING_INVOICE_MAX_SKEW_SECONDS || "300");
        const deadline = createdSec + expirySec + maxSkew;

        if (!Number.isNaN(createdSec) && !Number.isNaN(expirySec) && nowSec > deadline) {
            return { invalidReason: "invoice_expired" };
        }
    }

    const required = BigInt(requirements.maxAmountRequired);
    const got = BigInt(decoded.amountSats || "0");

    if (got < required) {
      return { invalidReason: "insufficient_funds" };
    }

    // You could also check expiry / description here if you want strictness.
    return {};
  }

  /**
   * Check settlement on the Lightning backend.
   *
   * @param {LightningPaymentRequirements} requirements
   * @param {LightningExactPayload} payload
   * @returns {Promise<SettleResponse>}
   */
  async settle(requirements, payload) { // eslint-disable-line no-unused-vars
    const bolt11 = payload && payload.payload && payload.payload.bolt11;
    if (!bolt11 || typeof bolt11 !== "string") {
      return { errorReason: "invalid_bolt11" };
    }

    const status = await this.provider.getInvoiceStatus(bolt11);

    if (!status.settled) {
      return { errorReason: "payment_not_settled" };
    }

    return {};
  }
}

/**
 * Helper to build a 402 body for this scheme.
 * @param {LightningPaymentRequirements} requirements
 * @param {string} [error]
 */
export function buildLightning402(requirements, error) {
  return build402Body([requirements], error);
}
