/**
 * Replay store interface:
 * - isUsed(paymentHash: string) => Promise<boolean>
 * - markUsed(paymentHash: string, context: { resource: string; when: Date; amountSats: string }) => Promise<void>
 */

/**
 * @param {ReturnType<import("./config.mjs").loadConfig>} config
 */
export async function loadReplayStore(config) {
  const kind = config.X402_REPLAY_STORE || process.env.X402_REPLAY_STORE || "memory";

  if (kind === "memory") {
    const used = new Set();

    return {
      /**
       * @param {string} paymentHash
       * @returns {Promise<boolean>}
       */
      async isUsed(paymentHash) {
        return used.has(paymentHash);
      },

      /**
       * @param {string} paymentHash
       * @param {{ resource: string; when: Date; amountSats: string }} _context
       * @returns {Promise<void>}
       */
      async markUsed(paymentHash, _context) {
        used.add(paymentHash);
      }
    };
  }

  throw new Error(`Unsupported X402_REPLAY_STORE: ${kind}`);
}
