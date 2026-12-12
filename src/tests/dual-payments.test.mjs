import { createHash, randomBytes } from "node:crypto";
import { connect } from "node:net";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { loadConfig } from "../config.mjs";
import { createApp } from "../setup-app.mjs";
import * as replayStores from "../replay-store.mjs";

const MACAROON = "0201c0ffee";
const now = () => Math.floor(Date.now() / 1000);

// --- Fake LND: the app runs with the real adapter, only fetch is replaced -----

function makeLnd() {
  const invoices = new Map(); // by payment hash (hex)
  const reply = (body, status = 200) => Response.json(body, { status });

  const lnd = {
    prefix: "lntbs10u1",

    create({ value, memo, expiry }) {
      const preimage = randomBytes(32);
      const hash = createHash("sha256").update(preimage).digest();
      const invoice = {
        memo,
        r_preimage: preimage.toString("base64"),
        r_hash: hash.toString("base64"),
        value,
        creation_date: String(now()),
        expiry,
        payment_request: `${lnd.prefix}${hash.toString("hex").replaceAll("1", "x")}`,
        state: "OPEN"
      };
      invoices.set(hash.toString("hex"), invoice);
      return reply({ r_hash: invoice.r_hash, payment_request: invoice.payment_request });
    },

    lookup(hash) {
      return invoices.has(hash)
        ? reply(invoices.get(hash))
        : reply({ code: 5, message: "unable to locate invoice", details: [] }, 404);
    },

    fetch: vi.fn(async (url, { method, headers, body }) => {
      expect(headers["Grpc-Metadata-macaroon"]).toBe(MACAROON);
      const { pathname } = new URL(url);
      return method === "POST" && pathname === "/v1/invoices"
        ? lnd.create(JSON.parse(body))
        : lnd.lookup(pathname.replace("/v1/invoice/", ""));
    }),

    /** Pay like a client's wallet: give an invoice, get the preimage. `fields` overrule the result. */
    pay(bolt11, fields) {
      const invoice = [...invoices.values()].find(i => i.payment_request === bolt11);
      Object.assign(invoice, { state: "SETTLED" }, fields);
      const preimage = Buffer.from(invoice.r_preimage, "base64").toString("hex");
      secrets.push(preimage, invoice.r_preimage);
      return preimage;
    }
  };
  return lnd;
}

// --- Helpers -----------------------------------------------------------------

let lnd;
let app;
let secrets; // must not show up in `seen`
let seen; // everything the server logged or sent

beforeEach(async () => {
  secrets = [MACAROON];
  seen = [];
  for (const method of ["log", "info", "warn", "error"]) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      seen.push(...args.map(arg => arg?.stack ?? String(arg)));
    });
  }
  vi.stubEnv("LIGHTNING_BACKEND", "lnd");
  vi.stubEnv("LND_REST_URL", "https://lnd.test");
  vi.stubEnv("LND_MACAROON_HEX", MACAROON);
  vi.stubEnv("LIGHTNING_INVOICE_MAX_SKEW_SECONDS", "300");
  vi.stubEnv("X402_REPLAY_STORE", "memory");
  lnd = makeLnd();
  vi.stubGlobal("fetch", lnd.fetch);
  app = await createApp(loadConfig());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const secret of secrets) expect(seen.join("\n")).not.toContain(secret);
});

const encode = value => Buffer.from(JSON.stringify(value)).toString("base64");
const decode = header => JSON.parse(Buffer.from(header, "base64").toString());

async function get(path, header) {
  const req = request(app).get(path).set("Host", "shop.test");
  const res = await (header === undefined ? req : req.set("X-PAYMENT", header));
  const receipt = res.headers["x-payment-response"];
  seen.push(JSON.stringify(res.headers), res.text, receipt ? JSON.stringify(decode(receipt)) : "");
  return res;
}

/** Build the header from what the 402 said, like a client that knows nothing else. */
function header({ scheme, network }, preimage, overrides) {
  return encode({ x402Version: 1, scheme, network, payload: { preimage }, ...overrides });
}

/** Get a 402, pay its invoice, return the X-PAYMENT header. */
async function buy(path, fields) {
  const [terms] = (await get(path)).body.accepts;
  return header(terms, lnd.pay(terms.extra.invoice, fields));
}

function expectRefusal(res, path, error, status = 402) {
  expect(res.status).toBe(status);
  expect(res.body).toEqual({
    x402Version: 1,
    error,
    accepts: [{
      scheme: "exact",
      network: "btc-lightning-signet",
      maxAmountRequired: "1000",
      asset: "BTC",
      payTo: "lightning:lnd-node",
      resource: `http://shop.test${path}`,
      description: expect.any(String),
      mimeType: "application/json",
      maxTimeoutSeconds: 300,
      extra: { invoice: expect.stringMatching(/^lntbs10u1/) }
    }]
  });
  expect(res.headers).not.toHaveProperty("x-payment-response");
  expect(res.headers["cache-control"]).toBe("no-store");
}

function expectUnavailable(res) {
  expect(res.status).toBe(503);
  expect(res.body).toEqual({ error: "lightning_unavailable" });
}

// --- Tests -------------------------------------------------------------------

describe.each([
  ["/examples/lightning", "/examples/lightning-2"],
  ["/examples/lightning-2", "/examples/lightning"]
])("paid endpoint %s", (path, otherPath) => {
  it("sells the resource once to a client that knows only the URL", async () => {
    const challenge = await get(path);
    expectRefusal(challenge, path, "missing_payment_header");

    const [terms] = challenge.body.accepts;
    const preimage = lnd.pay(terms.extra.invoice);
    const paid = await get(path, header(terms, preimage));

    expect(paid.status).toBe(200);
    expect(paid.headers["cache-control"]).toBe("no-store");
    expect(paid.body).toEqual({
      message: expect.stringContaining("Access granted"),
      network: "btc-lightning-signet",
      amountSats: "1000",
      randomNumber: expect.any(Number)
    });
    expect(decode(paid.headers["x-payment-response"])).toEqual({
      success: true,
      transaction: createHash("sha256").update(preimage, "hex").digest("hex"),
      network: "btc-lightning-signet"
    });

    expectRefusal(await get(path, header(terms, preimage)), path, "payment_already_used");
  });

  it("puts a fresh invoice for this resource in every 402", async () => {
    const first = await get(path);
    const second = await get(path);
    expect(first.body.accepts[0].extra.invoice).not.toBe(second.body.accepts[0].extra.invoice);

    const [, options] = lnd.fetch.mock.calls[0];
    expect(JSON.parse(options.body)).toEqual({
      value: "1000",
      memo: `x402 GET ${path}`,
      expiry: "300"
    });
  });

  it("refuses the preimage of another resource's invoice, which stays valid there", async () => {
    const payment = await buy(otherPath);

    expectRefusal(await get(path, payment), path, "wrong_resource");
    expect((await get(otherPath, payment)).status).toBe(200);
    expectRefusal(await get(path, payment), path, "wrong_resource");
  });

  it("accepts one of two simultaneous requests with the same preimage", async () => {
    const payment = await buy(path);

    // Hold both lookups, so that both requests reach the replay store together.
    const lookup = lnd.lookup;
    let waiting = 0;
    let release;
    const bothArrived = new Promise(resolve => { release = resolve; });
    lnd.lookup = async (hash) => {
      if (++waiting === 2) release();
      await bothArrived;
      return lookup(hash);
    };

    const responses = await Promise.all([get(path, payment), get(path, payment)]);

    expect(responses.map(res => res.status).sort()).toEqual([200, 402]);
    expectRefusal(responses.find(res => res.status === 402), path, "payment_already_used");
  });

  it("returns 503 when the node is down, then works again with the same preimage", async () => {
    lnd.fetch.mockRejectedValueOnce(new TypeError("fetch failed"));
    expectUnavailable(await get(path));

    const payment = await buy(path);
    lnd.fetch.mockRejectedValueOnce(new TypeError("fetch failed"));
    expectUnavailable(await get(path, payment));

    expect((await get(path, payment)).status).toBe(200);
  });
});

const PATH = "/examples/lightning";

describe("refusals", () => {
  const valid = { x402Version: 1, scheme: "exact", network: "btc-lightning-signet" };

  it.each([
    ["not base64 JSON", "{oops", "invalid_payload"],
    ["raw JSON", JSON.stringify({ ...valid, payload: { preimage: "ab".repeat(32) } }), "invalid_payload"],
    ["no JSON object", encode(null), "invalid_x402_version"],
    ["another x402 version", encode({ ...valid, x402Version: 2, payload: {} }), "invalid_x402_version"],
    ["no scheme", encode({ ...valid, scheme: undefined, payload: {} }), "invalid_payload"],
    ["no network", encode({ ...valid, network: undefined, payload: {} }), "invalid_payload"],
    ["no payload", encode(valid), "invalid_payload"],
    ["a null payload", encode({ ...valid, payload: null }), "invalid_payload"]
  ])("answers 400 to a header with %s", async (_name, value, error) => {
    expectRefusal(await get(PATH, value), PATH, error, 400);
  });

  it.each([
    ["missing", undefined],
    ["not a string", ["ab".repeat(32)]],
    ["too short", "ab".repeat(31)],
    ["too long", "ab".repeat(33)],
    ["uppercase", "AB".repeat(32)],
    ["not hex", "xy".repeat(32)]
  ])("answers 400 to a preimage that is %s, without looking it up", async (_name, preimage) => {
    expectRefusal(await get(PATH, header(valid, preimage)), PATH, "invalid_preimage", 400);
    expect(lnd.fetch).toHaveBeenCalledOnce(); // only the new invoice
  });

  it.each([
    ["scheme", { scheme: "upto" }, "unsupported_scheme"],
    ["network", { network: "btc-lightning-mainnet" }, "invalid_network"]
  ])("refuses another %s", async (_name, overrides, error) => {
    const value = header(valid, "ab".repeat(32), overrides);
    expectRefusal(await get(PATH, value), PATH, error);
  });

  it("refuses a preimage the node does not know", async () => {
    const preimage = randomBytes(32).toString("hex");
    secrets.push(preimage);
    expectRefusal(await get(PATH, header(valid, preimage)), PATH, "unknown_payment");
  });

  it.each(["999", "1001"])("refuses an invoice of %s sats", async (value) => {
    expectRefusal(await get(PATH, await buy(PATH, { value })), PATH, "wrong_amount");
  });

  it("asks to retry, not to pay again, while the node is collecting the payment", async () => {
    const [terms] = (await get(PATH)).body.accepts;
    const payment = header(terms, lnd.pay(terms.extra.invoice, { state: "ACCEPTED" }));
    const early = await get(PATH, payment);
    expect(early.status).toBe(503);
    expect(early.headers["retry-after"]).toBe("2");
    expect(early.body).toEqual({ error: "payment_not_settled" }); // no new invoice to pay

    lnd.pay(terms.extra.invoice);
    expect((await get(PATH, payment)).status).toBe(200);
  });

  it("accepts a payment until expiry (300) plus skew (300), and refuses it after", async () => {
    const inTime = await buy(PATH, { creation_date: String(now() - 590) });
    const tooLate = await buy(PATH, { creation_date: String(now() - 601) });

    expect((await get(PATH, inTime)).status).toBe(200);
    expectRefusal(await get(PATH, tooLate), PATH, "payment_expired");
  });

  it("does not ask to retry a payment that the node gave up on", async () => {
    const payment = await buy(PATH, { state: "CANCELED" });
    expectRefusal(await get(PATH, payment), PATH, "payment_canceled");
  });

  it("does not use up a payment for a HEAD request", async () => {
    const payment = await buy(PATH);
    const head = await request(app).head(PATH).set("X-PAYMENT", payment);

    expect(head.status).toBe(405);
    expect(head.headers.allow).toBe("GET");
    expect((await get(PATH, payment)).status).toBe(200);
  });

  it("does not use up the payment of a client that hangs up during the check", async () => {
    const payment = await buy(PATH);
    const lookup = lnd.lookup;
    let finish;
    const lookedUp = new Promise(resolve => {
      lnd.lookup = async (hash) => {
        resolve();
        await new Promise(done => { finish = done; });
        return lookup(hash);
      };
    });

    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const closed = new Promise(resolve => server.once("connection", socket => socket.once("close", resolve)));
    const client = connect(server.address().port, "127.0.0.1");
    client.write(`GET ${PATH} HTTP/1.1\r\nHost: shop.test\r\nX-PAYMENT: ${payment}\r\n\r\n`);
    await lookedUp;
    client.destroy();
    await closed;
    finish();
    server.close();

    lnd.lookup = lookup;
    expect((await get(PATH, payment)).status).toBe(200);
  });

  it("treats an invoice without a date as expired", async () => {
    const payment = await buy(PATH, { creation_date: undefined });
    expectRefusal(await get(PATH, payment), PATH, "payment_expired");
  });
});

describe("server problems", () => {
  it("never hands out an invoice of a node on another network", async () => {
    lnd.prefix = "lnbc10u1";
    const res = await get(PATH);

    expectUnavailable(res);
    expect(seen.join("\n")).toContain(
      "made an invoice for btc-lightning-mainnet, not btc-lightning-signet"
    );
  });

  it("claims nothing when the replay store fails", async () => {
    const store = await replayStores.loadReplayStore(loadConfig());
    vi.spyOn(store, "markUsed").mockRejectedValueOnce(new Error("store down"));
    vi.spyOn(replayStores, "loadReplayStore").mockResolvedValue(store);
    app = await createApp(loadConfig());
    const payment = await buy(PATH);

    expectUnavailable(await get(PATH, payment));
    expect((await get(PATH, payment)).status).toBe(200);
  });

  it.each([
    ["LIGHTNING_BACKEND", "other"],
    ["LND_REST_URL", ""],
    ["LND_MACAROON_HEX", ""],
    ["X402_REPLAY_STORE", "other"],
    ["LIGHTNING_INVOICE_MAX_SKEW_SECONDS", "5m"],
    ["LIGHTNING_INVOICE_MAX_SKEW_SECONDS", "-1"]
  ])("does not start with %s=%j", async (name, value) => {
    vi.stubEnv(name, value);
    await expect((async () => createApp(loadConfig()))()).rejects.toThrow(name);
  });
});
