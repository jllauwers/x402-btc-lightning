import express from "express";
import { x402Facilitator } from "@x402/core/facilitator";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactLnbtcFacilitator, ExactLnbtcServer, httpTransportBinding } from "../vendor/x402-lnbtc.mjs";

/** What is for sale: GET only. The full URL, query included, is part of what a payment pays for. */
const PAID_ROUTES = {
  "/examples/lightning": {
    price: "1000 sats",
    description: "Lightning-powered random number demo (payment #1)",
    handler: (_req, res) => res.json({
      message: "Access granted via x402 over Lightning 🎉 (payment #1)",
      randomNumber: Math.floor(Math.random() * 1_000_000)
    })
  },
  "/examples/lightning-2": {
    price: "1000 sats",
    description: "Lightning-powered second step demo (payment #2)",
    handler: (_req, res) => res.json({
      message: "Access granted via x402 over Lightning (payment #2)",
      randomNumber: Math.floor(Math.random() * 1_000_000)
    })
  }
};

/**
 * Wire up the Express app. The official x402 packages do the protocol, inside this process.
 *
 * @param {ReturnType<import("./config.mjs").loadConfig>} config
 * @param {ReturnType<import("./lnd.mjs").createLnd>} lnd
 * @param {ReturnType<import("./replay-store.mjs").openReplayStore>} replayStore
 * @param {typeof PAID_ROUTES} [routes]
 */
export function createApp(config, lnd, replayStore, routes = PAID_ROUTES) {
  const { id: network, currency } = config.NETWORK;
  const networks = { [network]: currency };

  const facilitator = new x402Facilitator()
    .register(network, new ExactLnbtcFacilitator({ replayStore, networks }));
  const x402 = new x402ResourceServer({
    verify: facilitator.verify.bind(facilitator),
    settle: facilitator.settle.bind(facilitator),
    getSupported: async () => facilitator.getSupported()
  }).register(network, new ExactLnbtcServer({
    receiver: lnd,
    networks,
    requestBinding: httpTransportBinding({ publicOrigin: config.PUBLIC_ORIGIN })
  }));

  const app = express();
  // Believe a proxy on this machine or a private network when it says the client used https.
  app.set("trust proxy", ["loopback", "uniquelocal"]);

  // Says that this server runs, not that the Lightning node answers.
  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  for (const [path, { price, description, handler }] of Object.entries(routes)) {
    const terms = {
      accepts: [{ scheme: "exact", price, network, payTo: config.LND_NODE_PUBKEY, maxTimeoutSeconds: 300 }],
      description,
      mimeType: "application/json",
      // The reason is in a header. Repeat it in the body, for people.
      settlementFailedResponseBody: async (_context, failure) => ({
        contentType: "application/json",
        body: { error: failure.errorReason }
      })
    };
    // The paywall gets terms without a path, so Express alone decides which route a request is for. With two
    // route tables, a path that only Express recognises would be free.
    app.all(path, prepare, paymentMiddleware(terms, x402), (req, res, next) => {
      // Express 4 does not catch a rejected async handler.
      Promise.resolve(handler(req, res, next)).catch(next);
    });
  }

  return app;
}

/** Runs before the paywall of every paid route. */
function prepare(req, res, next) {
  // Express also sends HEAD requests to GET routes: they would sell an empty answer.
  if (req.method !== "GET") return res.set("Allow", "GET").status(405).end();

  // These would turn a paid answer into an empty 304.
  delete req.headers["if-none-match"];
  delete req.headers["if-modified-since"];

  // Without this, a proxy in front could keep a paid answer and serve it for free.
  res.set("Cache-Control", "no-store");
  next();
}
