import { createHash } from "node:crypto";
import { networkFromBolt11 } from "./bolt11.mjs";

/**
 * @typedef {import("./provider.mjs").LightningProvider} LightningProvider
 * @typedef {import("../x402/core.mjs").PaymentRequirements} PaymentRequirements
 * @typedef {import("../x402/core.mjs").PaymentPayload} PaymentPayload
 */

/**
 * LightningExactFacilitator implements the x402 "exact" scheme for Bitcoin Lightning.
 * The memo ties an invoice to the resource it was made for.
 */
export class LightningExactFacilitator {
  /**
   * @param {LightningProvider} provider
   * @param {number} maxSkewSeconds how long after expiry a paid invoice still opens the resource
   */
  constructor(provider, maxSkewSeconds) {
    this.provider = provider;
    this.maxSkewSeconds = maxSkewSeconds;
  }

  /**
   * Create a fresh invoice for the resource.
   *
   * @param {Omit<PaymentRequirements, "resource" | "extra">} requirements
   * @param {string} memo
   * @returns {Promise<string>} BOLT11 invoice
   */
  async createInvoice(requirements, memo) {
    const bolt11 = await this.provider.createInvoice({
      amountSats: requirements.maxAmountRequired,
      memo,
      expirySeconds: requirements.maxTimeoutSeconds
    });

    const network = networkFromBolt11(bolt11);
    if (network !== requirements.network) {
      throw new Error(`Lightning node made an invoice for ${network}, not ${requirements.network}`);
    }
    return bolt11;
  }

  /**
   * Check that the payment was made for this resource. It does not know whether the payment was used
   * before: the caller must still claim the payment hash in the replay store.
   *
   * @param {Omit<PaymentRequirements, "resource" | "extra">} requirements
   * @param {string} memo
   * @param {PaymentPayload} payment
   * @returns {Promise<{ paymentHash?: string, error?: string }>}
   */
  async checkPayment(requirements, memo, payment) {
    if (payment.scheme !== requirements.scheme) return { error: "unsupported_scheme" };
    if (payment.network !== requirements.network) return { error: "invalid_network" };

    const { preimage } = payment.payload;
    if (typeof preimage !== "string" || !/^[0-9a-f]{64}$/.test(preimage)) {
      return { error: "invalid_preimage" };
    }
    const paymentHash = createHash("sha256").update(preimage, "hex").digest("hex");

    const invoice = await this.provider.lookupInvoice(paymentHash);
    if (!invoice) return { error: "unknown_payment" };
    if (invoice.memo !== memo) return { error: "wrong_resource" };
    if (invoice.amountSats !== requirements.maxAmountRequired) return { error: "wrong_amount" };
    if (invoice.canceled) return { error: "payment_canceled" };
    if (!invoice.settled) return { error: "payment_not_settled" };
    // Written so that a missing date counts as expired.
    if (!(Date.now() / 1000 <= invoice.expiresAt + this.maxSkewSeconds)) {
      return { error: "payment_expired" };
    }

    return { paymentHash };
  }
}
