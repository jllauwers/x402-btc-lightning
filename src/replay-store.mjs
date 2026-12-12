/**
 * Replay store interface:
 * - markUsed(paymentHash: string) => Promise<boolean>
 *   Claims the hash in one atomic step: true for the first caller, false when it was already used.
 */

/**
 * @param {ReturnType<import("./config.mjs").loadConfig>} config
 */
export async function loadReplayStore(config) {
  const kind = config.X402_REPLAY_STORE;

  if (kind === "memory") {
    const used = new Set();

    return {
      /**
       * @param {string} paymentHash
       * @returns {Promise<boolean>}
       */
      async markUsed(paymentHash) {
        // No await between the check and the add, so two requests cannot both pass.
        if (used.has(paymentHash)) return false;
        used.add(paymentHash);
        return true;
      }
    };
  }

  throw new Error(`Unsupported X402_REPLAY_STORE: ${kind}`);
}
