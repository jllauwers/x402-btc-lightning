import { createServer } from "node:http";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createLightningBackend } from "../plugins/backends/lnd.mjs";

// Made-up values. LND's REST API sends `bytes` as base64 and 64-bit integers as strings.
const HASH = "ab".repeat(32);
const R_PREIMAGE = Buffer.alloc(32, 7).toString("base64");
const MACAROON = "0201c0ffee";

const INVOICE = {
  memo: "x402 GET /made-up",
  r_preimage: R_PREIMAGE,
  r_hash: Buffer.from(HASH, "hex").toString("base64"),
  value: "1000",
  value_msat: "1000000",
  settled: false,
  creation_date: "1700000000",
  settle_date: "0",
  payment_request: "lntbs10u1madeup",
  expiry: "300",
  amt_paid_sat: "0",
  state: "OPEN"
};

const fail = (status, message) => Response.json({ code: 2, message, details: [] }, { status });

const connect = config =>
  createLightningBackend({ LND_REST_URL: "https://lnd.test/", LND_MACAROON_HEX: MACAROON, ...config });

let lnd;

beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn());
  lnd = await connect();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("LND adapter", () => {
  it("creates an invoice", async () => {
    fetch.mockResolvedValue(Response.json({
      r_hash: INVOICE.r_hash,
      payment_request: INVOICE.payment_request,
      add_index: "1",
      payment_addr: INVOICE.r_hash
    }));

    const bolt11 = await lnd.createInvoice({ amountSats: "1000", memo: INVOICE.memo, expirySeconds: 300 });

    expect(bolt11).toBe("lntbs10u1madeup");
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("https://lnd.test/v1/invoices");
    expect(options.method).toBe("POST");
    expect(options.headers).toEqual({ "Grpc-Metadata-macaroon": MACAROON });
    expect(JSON.parse(options.body)).toEqual({ value: "1000", memo: INVOICE.memo, expiry: "300" });
  });

  it.each([
    ["SETTLED", true, false],
    ["OPEN", false, false],
    ["ACCEPTED", false, false],
    ["PENDING_SETTLE", false, false],
    ["CANCELED", false, true]
  ])("looks up an invoice in state %s, without its preimage", async (state, settled, canceled) => {
    // `settled` is deprecated: give it the opposite value to prove it is not read.
    fetch.mockResolvedValue(Response.json({ ...INVOICE, state, settled: !settled }));

    expect(await lnd.lookupInvoice(HASH)).toEqual({
      memo: INVOICE.memo,
      amountSats: "1000",
      settled,
      canceled,
      expiresAt: 1700000300
    });
    expect(fetch.mock.calls[0][0]).toBe(`https://lnd.test/v1/invoice/${HASH}`);
    expect(fetch.mock.calls[0][1].method).toBe("GET");
  });

  it("returns null for an invoice the node does not know", async () => {
    fetch.mockResolvedValue(fail(404, "unable to locate invoice"));
    expect(await lnd.lookupInvoice(HASH)).toBeNull();
  });

  it("throws on every other refusal", async () => {
    fetch.mockResolvedValueOnce(fail(500, "permission denied"));
    await expect(lnd.lookupInvoice(HASH)).rejects.toThrow("LND error 500: permission denied");

    fetch.mockResolvedValueOnce(fail(404, "Not Found"));
    await expect(lnd.createInvoice({})).rejects.toThrow("LND error 404: Not Found");
  });

  it("throws the network error code when the node is unreachable", async () => {
    fetch.mockRejectedValue(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }));
    await expect(lnd.lookupInvoice(HASH)).rejects.toThrow("LND request failed: ECONNREFUSED");
  });

  it("gives up on a node that does not answer", async () => {
    vi.unstubAllGlobals();
    const timeout = AbortSignal.timeout;
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout.call(AbortSignal, 50));
    const silent = createServer(() => {}).listen(0, "127.0.0.1");
    await new Promise(resolve => silent.once("listening", resolve));

    try {
      const slow = await connect({ LND_REST_URL: `http://127.0.0.1:${silent.address().port}` });
      await expect(slow.lookupInvoice(HASH)).rejects.toThrow("LND request failed: TimeoutError");
      expect(spy).toHaveBeenCalledWith(5000);
    } finally {
      silent.closeAllConnections();
      silent.close();
    }
  });

  it("keeps the preimage out of the error when a reply is not valid JSON", async () => {
    // JSON.parse quotes the text around the mistake in its error message.
    fetch.mockResolvedValue(new Response(`{"r_preimage":${R_PREIMAGE}}`));

    const err = await lnd.lookupInvoice(HASH).catch(e => e);
    expect(err.message).toBe("LND request failed (HTTP 200): SyntaxError");
    expect(err.stack).not.toContain(R_PREIMAGE.slice(0, 5));
    expect(err.cause).toBeUndefined();
  });

  it.each(["", "your_macaroon_hex_here", "c0ffee\nc0ffee", "c0ffe"])(
    "does not start with the macaroon %j, and does not repeat it",
    async (LND_MACAROON_HEX) => {
      const err = await connect({ LND_MACAROON_HEX }).catch(e => e);
      expect(err.message).toBe("LND_MACAROON_HEX must be a macaroon in hex");
    }
  );

  it.each(["", "127.0.0.1:8081", "ftp://lnd.test", "https://"])(
    "does not start with the address %j",
    async (LND_REST_URL) => {
      await expect(connect({ LND_REST_URL })).rejects.toThrow("LND_REST_URL must be a URL");
    }
  );

  it("does not follow a redirect with the macaroon", async () => {
    vi.unstubAllGlobals();
    let leaked = false;
    const target = createServer((_req, res) => { leaked = true; res.end("{}"); }).listen(0, "127.0.0.1");
    await new Promise(resolve => target.once("listening", resolve));
    const location = `http://127.0.0.1:${target.address().port}/`;
    const source = createServer((_req, res) => res.writeHead(307, { location }).end()).listen(0, "127.0.0.1");
    await new Promise(resolve => source.once("listening", resolve));

    try {
      const redirected = await connect({ LND_REST_URL: `http://127.0.0.1:${source.address().port}` });
      await expect(redirected.lookupInvoice(HASH)).rejects.toThrow("LND request failed");
      expect(leaked).toBe(false);
    } finally {
      source.close();
      target.close();
    }
  });
});
