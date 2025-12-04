import { loadConfig } from "./config.mjs";
import { loadLightningBackend } from "./plugins/load-backend.mjs";

/**
 * Wire up the Express app with config and Lightning backend.
 * Real x402 routing will be added later.
 *
 * @param {typeof import("express")} express
 */
export async function createApp(express) {
  const config = loadConfig();
  const app = express();
  app.use(express.json());

  // Load Lightning backend (e.g. LND, LNbits, CLN)
  const lightning = await loadLightningBackend(config);

  // TODO: add x402 routes here; for now, just a healthcheck and backend info.
  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      backend: config.LIGHTNING_BACKEND || null
    });
  });

  app.get("/debug/lightning-backend", (_req, res) => {
    res.json({
      backend: config.LIGHTNING_BACKEND || null,
      // don't leak secrets, just basic info:
      hasBackend: Boolean(lightning)
    });
  });

  return app;
}
