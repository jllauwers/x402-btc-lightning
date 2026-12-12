import express from "express";
import { loadLightningBackend } from "./plugins/load-backend.mjs";
import { loadReplayStore } from "./replay-store.mjs";
import { readPayment, sendPaymentRequired, setPaymentResponse } from "./x402/core.mjs";
import { LightningExactFacilitator } from "./lightning/facilitator.mjs";

/** Terms shared by the demo endpoints. */
const DEMO_REQUIREMENTS = {
  scheme: "exact",
  network: "btc-lightning-signet",
  maxAmountRequired: "1000", // satoshis
  asset: "BTC",
  payTo: "lightning:lnd-node", // purely informational: the invoice names the node to pay
  mimeType: "application/json",
  maxTimeoutSeconds: 300
};

const DEMOS = [
  {
    path: "/examples/lightning",
    description: "Lightning-powered random number demo (payment #1)",
    message: "Access granted via x402 over Lightning 🎉 (payment #1)"
  },
  {
    path: "/examples/lightning-2",
    description: "Lightning-powered second step demo (payment #2)",
    message: "Access granted via x402 over Lightning (payment #2)"
  }
];

/**
 * Wire up the Express app. Throws when the config is not usable, so that the server does not start.
 *
 * @param {ReturnType<import("./config.mjs").loadConfig>} config
 */
export async function createApp(config) {
  const app = express();
  const replayStore = await loadReplayStore(config);
  const facilitator = new LightningExactFacilitator(
    await loadLightningBackend(config),
    config.LIGHTNING_INVOICE_MAX_SKEW_SECONDS
  );

  // Says that this server runs, not that the Lightning node answers.
  app.get("/health", (_req, res) => {
    res.json({ ok: true, backend: config.LIGHTNING_BACKEND });
  });

  /**
   * Payment flow shared by all paid GET endpoints. Sends the response itself when access is refused.
   *
   * @param {import("express").Request} req
   * @param {import("express").Response} res
   * @param {string} path the route path: the invoice is valid for this path only
   * @param {typeof DEMO_REQUIREMENTS & { description: string }} requirements
   * @returns {Promise<boolean>} true when the request is paid
   */
  async function requirePayment(req, res, path, requirements) {
    // Express also sends HEAD requests here: they would use up a payment and return nothing.
    if (req.method !== "GET") {
      res.set("Allow", "GET").status(405).end();
      return false;
    }

    // Without this, a proxy in front could keep a paid response and serve it for free.
    res.set("Cache-Control", "no-store");

    const memo = `x402 GET ${path}`;
    try {
      const { payment, error: readError } = readPayment(req);
      let { paymentHash, error } = payment
        ? await facilitator.checkPayment(requirements, memo, payment)
        : { error: readError };

      // The client hung up while we asked the node: do not use up its payment.
      if (res.destroyed) return false;

      if (!error) {
        if (await replayStore.markUsed(paymentHash)) {
          setPaymentResponse(res, { transaction: paymentHash, network: requirements.network });
          return true;
        }
        error = "payment_already_used";
      }

      if (error === "payment_not_settled") {
        // The client has paid and our node is still collecting. A 402 with a new invoice would make
        // it pay twice, so ask it to come back with the same preimage.
        res.set("Retry-After", "2").status(503).json({ error });
        return false;
      }

      const invoice = await facilitator.createInvoice(requirements, memo);
      const resource = `${req.protocol}://${req.get("host")}${path}`;
      sendPaymentRequired(res, { ...requirements, resource, extra: { invoice } }, error);
    } catch (err) {
      // Our fault, not the client's. The payment is not claimed, so the same preimage works later.
      console.error(`[${path}] Lightning backend failed:`, err);
      res.status(503).json({ error: "lightning_unavailable" });
    }
    return false;
  }

  for (const { path, description, message } of DEMOS) {
    const requirements = { ...DEMO_REQUIREMENTS, description };

    app.get(path, async (req, res) => {
      if (!(await requirePayment(req, res, path, requirements))) return;

      res.json({
        message,
        network: requirements.network,
        amountSats: requirements.maxAmountRequired,
        randomNumber: Math.floor(Math.random() * 1_000_000)
      });
    });
  }

  return app;
}
