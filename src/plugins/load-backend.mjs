import { createLightningBackend as createLnd } from "./backends/lnd.mjs";

/**
 * Create the Lightning backend named in the config. Add a new backend here.
 *
 * @param {ReturnType<import("../config.mjs").loadConfig>} config
 * @returns {Promise<import("../lightning/provider.mjs").LightningProvider>}
 */
export async function loadLightningBackend(config) {
  if (config.LIGHTNING_BACKEND === "lnd") return createLnd(config);

  throw new Error(`Unsupported LIGHTNING_BACKEND: ${config.LIGHTNING_BACKEND}`);
}
