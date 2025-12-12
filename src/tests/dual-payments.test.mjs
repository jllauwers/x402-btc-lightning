import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import express from "express";
import { vi } from "vitest";

// --- Fake Lightning backend (implements LightningProvider) -------------------

/**
 * Simple in-memory fixture for invoices.
 *
 * Each key is a BOLT11 string, value defines:
 * - amountSats
 * - network
 * - settled
 * - paymentHash
 */
const invoices = {
  "ln-invoice-A": {
    amountSats: "1000",
    network: "btc-lightning-signet",
    settled: true,
    paymentHash: "hash-A"
  },
  "ln-invoice-B": {
    amountSats: "1000",
    network: "btc-lightning-signet",
    settled: true,
    paymentHash: "hash-B"
  }
};

/**
 * Fake LightningProvider that uses the `invoices` object above.
 */
const fakeLightningBackend = {
  async decodeInvoice(bolt11) {
    const entry = invoices[bolt11];
    if (!entry) {
      throw new Error("unknown_invoice");
    }

    const {
      amountSats,
      network,
      paymentHash
    } = entry;

    return {
      settled: false,
      amountSats,
      network,
      description: "test invoice",
      paymentHash,
      timestamp: undefined,
      expiry: undefined,
      rawDecode: entry
    };
  },

  async getInvoiceStatus(bolt11) {
    const entry = invoices[bolt11];
    if (!entry) {
      throw new Error("unknown_invoice");
    }

    const {
      amountSats,
      network,
      settled,
      paymentHash
    } = entry;

    return {
      settled,
      amountSats,
      network,
      description: "test invoice",
      paymentHash,
      timestamp: undefined,
      expiry: undefined,
      rawDecode: entry,
      rawInvoice: { settled }
    };
  }
};

// --- Mock the real Lightning backend loader ---------------------------------

/**
 * We mock ../src/plugins/load-backend.mjs so that createApp()
 * always gets our fakeLightningBackend instead of talking to LND.
 *
 * IMPORTANT: this vi.mock must be declared before importing setup-app.mjs.
 */
vi.mock("../src/plugins/load-backend.mjs", () => {
  return {
    loadLightningBackend: async () => fakeLightningBackend
  };
});

// --- Build app once for all tests -------------------------------------------

let app;

beforeAll(async () => {
  // Optionally ensure config doesn't break anything
  process.env.LIGHTNING_BACKEND = "lnd";
  process.env.LIGHTNING_INVOICE_MAX_SKEW_SECONDS = "300";

  const { createApp } = await import("../src/setup-app.mjs");

  // If you updated createApp to accept a replayStore, adjust this call:
  //   const { loadReplayStore } = await import("../src/replay-store.mjs");
  //   const configModule = await import("../src/config.mjs");
  //   const config = configModule.loadConfig();
  //   const replayStore = await loadReplayStore(config);
  //   app = await createApp(express, replayStore);
  //
  // For now we assume the simpler signature: createApp(express)
  app = await createApp(express);
});

// --- Helpers -----------------------------------------------------------------

function makePaymentHeader(bolt11, network = "btc-lightning-signet") {
  return JSON.stringify({
    x402Version: 1,
    scheme: "exact",
    network,
    payload: {
      bolt11,
      invoiceId: null
    }
  });
}

// --- Tests -------------------------------------------------------------------

describe("x402 Lightning demo endpoints (dual payment + replay protection)", () => {
  it("returns 402 and PaymentRequirements when called without X-PAYMENT", async () => {
    const res = await request(app).get("/examples/lightning");

    expect(res.status).toBe(402);
    expect(res.body).toHaveProperty("x402Version", 1);
    expect(res.body.accepts).toBeInstanceOf(Array);
    expect(res.body.accepts[0]).toMatchObject({
      scheme: "exact",
      network: "btc-lightning-signet"
    });
  });

  it("allows a settled invoice to unlock /examples/lightning (payment #1)", async () => {
    const paymentHeader = makePaymentHeader("ln-invoice-A");

    const res = await request(app)
      .get("/examples/lightning")
      .set("X-PAYMENT", paymentHeader);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("message");
    expect(res.body).toHaveProperty("network", "btc-lightning-signet");
    expect(res.body).toHaveProperty("amountSats", "1000");
  });

  it("prevents reusing the same invoice on /examples/lightning-2", async () => {
    const paymentHeader = makePaymentHeader("ln-invoice-A");

    // First, ensure invoice A is accepted on /examples/lightning
    const first = await request(app)
      .get("/examples/lightning")
      .set("X-PAYMENT", paymentHeader);

    expect(first.status).toBe(200);

    // Then, try to reuse the same invoice on /examples/lightning-2
    const second = await request(app)
      .get("/examples/lightning-2")
      .set("X-PAYMENT", paymentHeader);

    expect(second.status).toBe(402);
    expect(second.body).toHaveProperty("x402Version", 1);
    expect(second.body).toHaveProperty("error", "payment_already_used");
  });

  it("allows a different settled invoice to unlock /examples/lightning-2", async () => {
    const paymentHeader = makePaymentHeader("ln-invoice-B");

    const res = await request(app)
      .get("/examples/lightning-2")
      .set("X-PAYMENT", paymentHeader);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("message");
    expect(res.body).toHaveProperty("network", "btc-lightning-signet");
    expect(res.body).toHaveProperty("amountSats", "1000");
  });
});
