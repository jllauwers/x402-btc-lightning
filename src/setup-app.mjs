import { loadConfig } from "./config.mjs";
import { loadLightningBackend } from "./plugins/load-backend.mjs";
import { readPaymentPayloadFromRequest, build402Body } from "./x402/core.mjs";
import {
  LightningExactFacilitator,
  buildLightning402
} from "./lightning/facilitator.mjs";

/**
 * Wire up the Express app with config and Lightning backend.
 *
 * @param {typeof import("express")} express
 */
export async function createApp(express, replayStore) {
  const config = loadConfig();
  const app = express();
  app.use(express.json());

  // Load Lightning backend (e.g. LND, later LNbits/CLN etc.)
  const lightningBackend = await loadLightningBackend(config);
  const facilitator = lightningBackend
    ? new LightningExactFacilitator(lightningBackend)
    : null;

  // Basic healthcheck
  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      backend: config.LIGHTNING_BACKEND || null
    });
  });

  app.get("/debug/lightning-backend", (_req, res) => {
    res.json({
      backend: config.LIGHTNING_BACKEND || null,
      hasBackend: Boolean(lightningBackend)
    });
  });

  // ---------------------------------------------------------------------------
  // x402-protected demo endpoint #1: /examples/lightning
  // ---------------------------------------------------------------------------

  /**
   * Fixed demo requirements for now.
   * In a real system you might compute or load this from config.
   */
  const demoRequirements1 = {
    scheme: "exact",
    network: "btc-lightning-signet",
    maxAmountRequired: "1000",
    description: "Lightning-powered random number demo (payment #1)",
    asset: "BTC",
    resource: "/examples/lightning",
    mimeType: "application/json",
    payTo: "lightning:lnd-node" // purely informational for now
  };

  app.get("/examples/lightning", async (req, res) => {
    if (!facilitator || !lightningBackend) {
      return res.status(500).json({ error: "lightning_backend_not_configured" });
    }

    // 1. If there's no X-PAYMENT header -> respond with 402 + PaymentRequirements
    const header = req.headers["x-payment"];
    if (!header) {
      const body = buildLightning402(demoRequirements1);
      return res.status(402).json(body);
    }

    // 2. Try to parse the X-PAYMENT header
    const parsedHeader = readPaymentPayloadFromRequest(req);
    if (!parsedHeader.ok) {
      const body = build402Body([demoRequirements1], parsedHeader.error);
      return res.status(402).json(body);
    }

    /** @type {import("./lightning/facilitator.mjs").LightningExactPayload} */
    const payload = /** @type any */ (parsedHeader.payload);

    // Sanity: scheme & network should match
    if (payload.scheme !== "exact") {
      const body = build402Body([demoRequirements1], "unsupported_scheme");
      return res.status(402).json(body);
    }

    if (payload.network !== demoRequirements1.network) {
      const body = build402Body([demoRequirements1], "wrong_network");
      return res.status(402).json(body);
    }

    // 3. Verify economic conditions (amount, basic invoice validity)
    const verify = await facilitator.verify(demoRequirements1, payload);
    if (verify.invalidReason) {
      const body = buildLightning402(demoRequirements1, verify.invalidReason);
      return res.status(402).json(body);
    }

    // 4. Check settlement status (generic)
    const settle = await facilitator.settle(demoRequirements1, payload);
    if (settle.errorReason) {
      const body = buildLightning402(demoRequirements1, settle.errorReason);
      return res.status(402).json(body);
    }

    // 5. DEMO-SPECIFIC: enforce that this payment hash has not been used before
    try {
      const bolt11 = payload.payload && payload.payload.bolt11;
      const status = await lightningBackend.getInvoiceStatus(bolt11);
      const paymentHash = status.paymentHash;

      if (!paymentHash) {
        const body = buildLightning402(demoRequirements1, "missing_payment_hash");
        return res.status(402).json(body);
      }

      if (usedPaymentHashes.has(paymentHash)) {
        const body = buildLightning402(demoRequirements1, "payment_already_used");
        return res.status(402).json(body);
      }

    await replayStore.markUsed(paymentHash, {
      resource: demoRequirements1.resource || "/examples/lightning",
      when: new Date(),
      amountSats: demoRequirements1.maxAmountRequired
    }); 

    } catch (err) {
      console.error("[examples/lightning] replay check failed:", err);
      const body = buildLightning402(demoRequirements1, "replay_check_failed");
      return res.status(402).json(body);
    }

    // 6. If we get here, payment is valid, settled, and not reused -> return demo payload
    const demoPayload = {
      message: "Access granted via x402 over Lightning 🎉 (payment #1)",
      network: demoRequirements1.network,
      transaction: "demo-txid-1", // you could plug real invoice info here
      amountSats: demoRequirements1.maxAmountRequired,
      randomNumber: Math.floor(Math.random() * 1_000_000)
    };

    return res.status(200).json(demoPayload);
  });

  // ---------------------------------------------------------------------------
  // x402-protected demo endpoint #2: /examples/lightning-2
  // Same amount, same network, but must be a DISTINCT Lightning payment.
  // ---------------------------------------------------------------------------

  const demoRequirements2 = {
    scheme: "exact",
    network: "btc-lightning-signet",
    maxAmountRequired: "1000",
    description: "Lightning-powered second step demo (payment #2)",
    asset: "BTC",
    resource: "/examples/lightning-2",
    mimeType: "application/json",
    payTo: "lightning:lnd-node"
  };

  app.get("/examples/lightning-2", async (req, res) => {
    if (!facilitator || !lightningBackend) {
      return res.status(500).json({ error: "lightning_backend_not_configured" });
    }

    const header = req.headers["x-payment"];
    if (!header) {
      const body = buildLightning402(demoRequirements2);
      return res.status(402).json(body);
    }

    const parsedHeader = readPaymentPayloadFromRequest(req);
    if (!parsedHeader.ok) {
      const body = build402Body([demoRequirements2], parsedHeader.error);
      return res.status(402).json(body);
    }

    /** @type {import("./lightning/facilitator.mjs").LightningExactPayload} */
    const payload = /** @type any */ (parsedHeader.payload);

    if (payload.scheme !== "exact") {
      const body = build402Body([demoRequirements2], "unsupported_scheme");
      return res.status(402).json(body);
    }

    if (payload.network !== demoRequirements2.network) {
      const body = build402Body([demoRequirements2], "wrong_network");
      return res.status(402).json(body);
    }

    const verify = await facilitator.verify(demoRequirements2, payload);
    if (verify.invalidReason) {
      const body = buildLightning402(demoRequirements2, verify.invalidReason);
      return res.status(402).json(body);
    }

    const settle = await facilitator.settle(demoRequirements2, payload);
    if (settle.errorReason) {
      const body = buildLightning402(demoRequirements2, settle.errorReason);
      return res.status(402).json(body);
    }

    // Replay / reuse protection: same global set as endpoint #1
    try {
      const bolt11 = payload.payload && payload.payload.bolt11;
      const status = await lightningBackend.getInvoiceStatus(bolt11);
      const paymentHash = status.paymentHash;

      if (!paymentHash) {
        const body = buildLightning402(demoRequirements2, "missing_payment_hash");
        return res.status(402).json(body);
      }

      if (usedPaymentHashes.has(paymentHash)) {
        const body = buildLightning402(demoRequirements2, "payment_already_used");
        return res.status(402).json(body);
      }

      await replayStore.markUsed(paymentHash, {
        resource: demoRequirements2.resource || "/examples/lightning-2",
        when: new Date(),
        amountSats: demoRequirements2.maxAmountRequired
      });

    } catch (err) {
      console.error("[examples/lightning-2] replay check failed:", err);
      const body = buildLightning402(demoRequirements2, "replay_check_failed");
      return res.status(402).json(body);
    }

    const demoPayload = {
      message: "Access granted via x402 over Lightning (payment #2)",
      network: demoRequirements2.network,
      transaction: "demo-txid-2",
      amountSats: demoRequirements2.maxAmountRequired,
      randomNumber: Math.floor(Math.random() * 1_000_000)
    };

    return res.status(200).json(demoPayload);
  });

  return app;
}
