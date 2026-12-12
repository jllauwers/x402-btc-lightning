import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fetchWithX402 } from "@getalby/lightning-tools/402";
import { loadConfig } from "../config.mjs";
import { createLnd } from "../lnd.mjs";
import { openReplayStore } from "../replay-store.mjs";
import { createApp } from "../setup-app.mjs";
import { startFakeLnd } from "./fake-lnd.mjs";

const MACAROON = "0201c0ffee";
const SIGNET = "lnbtc:00000008819873e925422c1ff0f99f7c";
const PATH = "/examples/lightning";
const OTHER_PATH = "/examples/lightning-2";

let lnd;
let dir;
let store;
let app;
let server;
let origin;
let logged;

/** (Re)start the app, as a new process would: same address, same record file. */
function startApp(routes) {
  store?.close();
  const config = loadConfig();
  store = openReplayStore(config.REPLAY_DB_PATH);
  app = createApp(config, createLnd(config), store, routes);
}

beforeEach(async () => {
  logged = [];
  for (const method of ["log", "warn", "error"]) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      logged.push(...args.map(arg => arg?.stack ?? String(arg)));
    });
  }
  lnd = await startFakeLnd();
  dir = mkdtempSync(join(tmpdir(), "x402-"));
  server = createServer((req, res) => app(req, res));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;

  vi.stubEnv("PUBLIC_ORIGIN", origin);
  vi.stubEnv("LIGHTNING_NETWORK", "signet");
  vi.stubEnv("LND_REST_URL", lnd.url);
  vi.stubEnv("LND_MACAROON_HEX", MACAROON);
  vi.stubEnv("LND_NODE_PUBKEY", lnd.pubkey);
  vi.stubEnv("REPLAY_DB_PATH", join(dir, "data", "replay.db"));
  startApp();
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await lnd.stop();
  store.close();
  store = undefined;
  rmSync(dir, { recursive: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  expect(logged.join("\n")).not.toContain(MACAROON);
});

const decode = header => header && JSON.parse(Buffer.from(header, "base64").toString());

async function get(path, payment, options) {
  const headers = payment && { "PAYMENT-SIGNATURE": payment };
  const res = await fetch(origin + path, { headers, ...options });
  return {
    status: res.status,
    headers: res.headers,
    terms: decode(res.headers.get("payment-required")),
    receipt: decode(res.headers.get("payment-response")),
    body: await res.text()
  };
}

/** Like get(), for paths and headers that fetch would change. */
function ask(path, headers) {
  const { hostname, port } = new URL(origin);
  return new Promise((resolve, reject) => {
    httpRequest({ hostname, port, path, headers }, res => { res.resume(); resolve(res); })
      .on("error", reject).end();
  });
}

/** Get a 402, pay its invoice, return the PAYMENT-SIGNATURE header. `change` edits the payment first. */
async function buy(path, change = () => {}) {
  const { terms } = await get(path);
  const payment = {
    x402Version: 2,
    resource: terms.resource,
    accepted: terms.accepts[0],
    payload: { preimage: lnd.pay(terms.accepts[0].extra.invoice) }
  };
  change(payment);
  return Buffer.from(JSON.stringify(payment)).toString("base64");
}

function expectRefused(res, reason) {
  expect(res.status).toBe(402);
  expect(res.receipt).toMatchObject({ success: false, errorReason: reason });
  expect(JSON.parse(res.body)).toEqual({ error: reason });
  expect(res.headers.get("cache-control")).toBe("no-store");
}

describe("buying", () => {
  it.each([PATH, OTHER_PATH])("sells %s to Alby's client, which we did not write", async (path) => {
    const wallet = { payInvoice: vi.fn(async ({ invoice }) => ({ preimage: lnd.pay(invoice) })) };
    const res = await fetchWithX402(origin + path, {}, { wallet });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ message: expect.stringContaining("Access granted") });
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(wallet.payInvoice).toHaveBeenCalledOnce();

    const preimage = lnd.pay(wallet.payInvoice.mock.calls[0][0].invoice);
    expect(decode(res.headers.get("payment-response"))).toEqual({
      success: true,
      transaction: createHash("sha256").update(preimage, "hex").digest("hex"),
      network: SIGNET
    });
  });

  it("sells on mainnet to Alby's client, after the owner opted in (fake node, no real money)", async () => {
    vi.stubEnv("LIGHTNING_NETWORK", "mainnet");
    vi.stubEnv("MAINNET_AT_MY_OWN_RISK", "yes");
    lnd.currency = "bc";
    startApp();

    const { terms } = await get(PATH);
    expect(terms.accepts[0].network).toBe("lnbtc:000000000019d6689c085ae165831e93");
    const wallet = { payInvoice: async ({ invoice }) => ({ preimage: lnd.pay(invoice) }) };
    expect((await fetchWithX402(origin + PATH, {}, { wallet })).status).toBe(200);
  });

  it("offers a fresh invoice for the exact request in every 402", async () => {
    const first = await get(`${PATH}?q=1`);
    const second = await get(`${PATH}?q=1`);

    expect(first.status).toBe(402);
    expect(first.headers.get("cache-control")).toBe("no-store");
    expect(first.terms).toMatchObject({
      x402Version: 2,
      resource: { url: `${origin}${PATH}?q=1`, mimeType: "application/json" },
      accepts: [{
        scheme: "exact",
        network: SIGNET,
        amount: "1000000",
        asset: "BTC",
        payTo: lnd.pubkey,
        maxTimeoutSeconds: 300,
        extra: { assetTransferMethod: "bolt11", paymentFlow: "upfront", requestBindingProfile: "http:1" }
      }]
    });
    expect(first.terms.accepts[0].extra.invoice).not.toBe(second.terms.accepts[0].extra.invoice);
  });

  it("accepts one of ten simultaneous requests with the same payment", async () => {
    const payment = await buy(PATH);
    const all = await Promise.all(Array.from({ length: 10 }, () => get(PATH, payment)));

    expect(all.filter(res => res.status === 200)).toHaveLength(1);
    for (const res of all.filter(res => res.status !== 200)) expectRefused(res, "duplicate_settlement");
  });

  it("refuses a used payment, also after a restart", async () => {
    const payment = await buy(PATH);
    expect((await get(PATH, payment)).status).toBe(200);
    expectRefused(await get(PATH, payment), "duplicate_settlement");

    startApp();
    expectRefused(await get(PATH, payment), "duplicate_settlement");
  });
});

describe("refusals", () => {
  it.each([[PATH, OTHER_PATH], [OTHER_PATH, PATH]])("runs the handler of %s only for an accepted payment", async (path, other) => {
    const handler = vi.fn((_req, res) => res.json({ sold: true }));
    const route = { price: "1 sat", description: "counted", handler };
    startApp({ [path]: route, [other]: { ...route, handler: (_req, res) => res.end() } });
    const payment = await buy(path);

    await get(path);
    await get(path, "%%%");
    await get(path, await buy(path, p => { p.payload.preimage = "ab".repeat(32); }));
    await get(path, await buy(other));
    await get(path, payment, { method: "HEAD" });
    vi.spyOn(store, "consume").mockRejectedValueOnce(new Error("exact_lnbtc_replay_store_unavailable"));
    await get(path, payment);
    expect(handler).not.toHaveBeenCalled();

    await get(path, payment);
    await get(path, payment);
    expect(handler).toHaveBeenCalledOnce();
  });

  it.each([
    ["another route", OTHER_PATH],
    ["another query", `${PATH}?x=1`]
  ])("does not take a payment for %s, and does not use it up", async (_name, path) => {
    const payment = await buy(PATH);
    const res = await get(path, payment);

    expect(res.status).toBe(402);
    expect(res.terms.error).toBe("No matching payment requirements");
    expect((await get(PATH, payment)).status).toBe(200);
  });

  it.each(["HEAD", "POST", "OPTIONS"])("answers 405 to %s, and does not use up the payment", async (method) => {
    const payment = await buy(PATH);
    const res = await get(PATH, payment, { method });

    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
    expect((await get(PATH, payment)).status).toBe(200);
  });

  it.each([
    ["a wrong preimage", "ab".repeat(32), "invalid_exact_lnbtc_preimage_hash_mismatch"],
    ["no preimage", undefined, "invalid_exact_lnbtc_preimage_missing"]
  ])("refuses %s", async (_name, preimage, reason) => {
    const payment = await buy(PATH, p => { p.payload = { preimage }; });
    expectRefused(await get(PATH, payment), reason);
  });

  it("refuses an invoice that another node signed, with its real preimage", async () => {
    const otherNode = await startFakeLnd();
    const { terms } = await get(PATH);
    const { amount, maxTimeoutSeconds, extra } = terms.accepts[0];
    const reply = await fetch(`${otherNode.url}/v1/invoices`, {
      method: "POST",
      body: JSON.stringify({
        value_msat: amount,
        description_hash: Buffer.from(extra.requestHash, "hex").toString("base64"),
        expiry: String(maxTimeoutSeconds)
      })
    });
    const { payment_request: invoice } = await reply.json();
    const payment = await buy(PATH, p => {
      p.accepted.extra.invoice = invoice;
      p.payload = { preimage: otherNode.pay(invoice) };
    });
    await otherNode.stop();

    expectRefused(await get(PATH, payment), "invalid_exact_lnbtc_invoice_payee_mismatch");
  });

  it("accepts a payment until 60 seconds after the invoice expired (300), and refuses it after", async () => {
    const inTime = await buy(PATH);
    const tooLate = await buy(PATH);
    const now = Date.now();

    vi.spyOn(Date, "now").mockReturnValue(now + 350_000);
    expect((await get(PATH, inTime)).status).toBe(200);
    Date.now.mockReturnValue(now + 362_000);
    expectRefused(await get(PATH, tooLate), "invalid_exact_lnbtc_invoice_expired");
  });

  it("treats a header it cannot read as no payment", async () => {
    const res = await get(PATH, "%%%");
    expect(res.status).toBe(402);
    expect(res.terms.accepts).toHaveLength(1);
  });

  it.each([
    "/Examples/Lightning",
    "/examples/lightning/",
    "/examples/%6cightning",
    "//examples/lightning",
    "/examples//lightning",
    "/x/../examples/lightning",
    "/examples/lightning%2f",
    "/examples/lightning;a=1",
    "/examples/lightning%00",
    "/examples/lightning%0a"
  ])("at %s, either sells the resource or says 404 without selling", async (path) => {
    // Not with fetch: it tidies up the path first.
    const res = await ask(path);
    if (res.statusCode === 404) return expect(res.headers).not.toHaveProperty("payment-required");

    expect(res.statusCode).toBe(402);
    const [terms] = decode(res.headers["payment-required"]).accepts;
    const payment = {
      x402Version: 2,
      accepted: terms,
      payload: { preimage: lnd.pay(terms.extra.invoice) }
    };
    const paid = await ask(path, { "payment-signature": Buffer.from(JSON.stringify(payment)).toString("base64") });
    expect(paid.statusCode).toBe(200);
  });

  it.each([
    ["/report/", "/report/"],
    ["/report/:day?", "/report"],
    ["/report/:day?", "/report/monday"],
    ["/report/:day(\\d+)", "/report/7"],
    ["/caf%C3%A9", "/caf%C3%A9"],
    ["/files/*", "/files/a/b"]
  ])("charges for a route added as %s, at %s", async (pattern, path) => {
    const handler = vi.fn((_req, res) => res.json({ sold: true }));
    startApp({ [pattern]: { price: "1 sat", description: "added later", handler } });

    expect((await get(path)).status).toBe(402);
    expect(handler).not.toHaveBeenCalled();
    expect(await get(path, await buy(path))).toMatchObject({ status: 200, body: '{"sold":true}' });
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("server problems", () => {
  it.each([
    ["throws", () => { throw new Error("route failed"); }],
    ["rejects", async () => { throw new Error("route failed"); }]
  ])("uses up the payment when a route %s, and still answers", async (_name, handler) => {
    startApp({ [PATH]: { price: "1 sat", description: "broken", handler } });
    const payment = await buy(PATH);
    const res = await get(PATH, payment);

    expect(res.status).toBe(500);
    expect(res.receipt).toMatchObject({ success: true });
    expectRefused(await get(PATH, payment), "duplicate_settlement");
  });

  it("gives the full answer when a client asks for changes only", async () => {
    const payment = await buy(PATH);
    const res = await ask(PATH, { "payment-signature": payment, "if-none-match": "*" });
    expect(res.statusCode).toBe(200);
  });

  it("cannot sell while the node is down, but still delivers what was paid", async () => {
    const payment = await buy(PATH);
    lnd.answer = (_req, res) => { res.statusCode = 503; res.end("{}"); };

    const unpaid = await get(PATH);
    expect(unpaid.status).toBe(500);
    expect(unpaid.body).toBe('{"error":"Internal Server Error"}');
    expect((await get(PATH, payment)).status).toBe(200);

    lnd.answer = null;
    expect((await get(PATH)).status).toBe(402);
  });

  it.each([
    ["on another network", node => { node.currency = "bc"; }],
    ["with another key", node => { node.key = new Uint8Array(32).fill(7); }]
  ])("never hands out an invoice of a node %s", async (_name, change) => {
    change(lnd);
    const res = await get(PATH);
    expect(res.status).toBe(500);
    expect(res.terms).toBeNull();
  });

  it("keeps a payment valid when the record cannot be written", async () => {
    const payment = await buy(PATH);
    const consume = vi.spyOn(store, "consume");
    consume.mockRejectedValueOnce(new Error("exact_lnbtc_replay_store_unavailable"));

    expectRefused(await get(PATH, payment), "exact_lnbtc_replay_store_unavailable");
    expect((await get(PATH, payment)).status).toBe(200);
  });

  it("sells behind a proxy that keeps Host and sets X-Forwarded-Proto", async () => {
    vi.stubEnv("PUBLIC_ORIGIN", "https://shop.test");
    startApp();

    const good = await ask(PATH, { host: "shop.test", "x-forwarded-proto": "https" });
    expect(good.statusCode).toBe(402);
    expect(decode(good.headers["payment-required"]).resource.url).toBe(`https://shop.test${PATH}`);

    expect((await ask(PATH, { host: "internal:3000", "x-forwarded-proto": "https" })).statusCode).toBe(500);
    expect((await ask(PATH, { host: "shop.test" })).statusCode).toBe(500);
  });

  it("answers /health without the node", async () => {
    await lnd.stop();
    lnd.stop = async () => {};
    expect(await get("/health")).toMatchObject({ status: 200, body: '{"ok":true}' });
  });
});
