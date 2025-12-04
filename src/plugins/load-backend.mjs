import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Dynamically load a Lightning backend adapter based on config.
 *
 * @param {ReturnType<import("../config.mjs").loadConfig>} config
 */
export async function loadLightningBackend(config) {
  const backend = (config.LIGHTNING_BACKEND || "lnd").toLowerCase();

  let mod;
  if (backend === "lnd") {
    // Local default path for now; can be turned into external plugin later.
    const full = path.resolve("src/plugins/backends/lnd.mjs");
    try {
      mod = await import(pathToFileURL(full).href);
    } catch (err) {
      console.warn("[warn] LND backend not found at", full, "-", err.message);
      return null;
    }
  } else {
    // Future: support "lnbits", "cln" and external npm modules.
    console.warn("[warn] Unsupported LIGHTNING_BACKEND:", backend);
    return null;
  }

  if (!mod || typeof mod.createLightningBackend !== "function") {
    console.warn("[warn] Backend module missing createLightningBackend()");
    return null;
  }

  const instance = await mod.createLightningBackend(config);
  return instance;
}
