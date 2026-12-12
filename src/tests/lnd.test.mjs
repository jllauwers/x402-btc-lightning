import { createServer } from "node:http";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createLnd } from "../lnd.mjs";
import { startFakeLnd } from "./fake-lnd.mjs";

const MACAROON = "0201c0ffee";
const HASH = "ab".repeat(32);
const ORDER = { amountMsat: 1500n, descriptionHash: HASH, expirySeconds: 300 };

let node;
let log;

beforeEach(async () => {
  node = await startFakeLnd();
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  await node.stop();
  expect(JSON.stringify(log.mock.calls)).not.toContain(MACAROON);
  vi.restoreAllMocks();
});

const create = (url = node.url) =>
  createLnd({ LND_REST_URL: url, LND_MACAROON_HEX: MACAROON }).createInvoice(ORDER);

async function expectFailure(promise, logged) {
  const err = await promise.catch(e => e);
  expect(err.message).toBe("lightning_unavailable");
  expect(err.cause).toBeUndefined();
  expect(log).toHaveBeenCalledWith(logged);
}

describe("LND adapter", () => {
  it("asks LND for an invoice with the exact amount, hash and expiry", async () => {
    expect(await create()).toMatch(/^lntbs15000p1/);

    const [{ method, url, headers, body }] = node.requests;
    expect(method).toBe("POST");
    expect(url).toBe("/v1/invoices");
    expect(headers["grpc-metadata-macaroon"]).toBe(MACAROON);
    expect(headers["content-type"]).toBe("application/json");
    expect(JSON.parse(body)).toEqual({
      value_msat: "1500",
      description_hash: Buffer.from(HASH, "hex").toString("base64"),
      expiry: "300"
    });
  });

  it("hides LND's refusal from the caller and logs it", async () => {
    node.answer = (_req, res) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ code: 2, message: "permission denied", details: [] }));
    };
    await expectFailure(create(), "[lnd] refused to create an invoice (HTTP 500): permission denied");
  });

  it("fails on a reply that is not JSON, without quoting it", async () => {
    node.answer = (_req, res) => res.end("<html>");
    await expectFailure(create(), "[lnd] request failed (HTTP 200): SyntaxError");
  });

  it("fails when the node is unreachable", async () => {
    await node.stop();
    await expectFailure(create(), "[lnd] request failed: ECONNREFUSED");
  });

  it("gives up on a node that does not answer", async () => {
    const timeout = AbortSignal.timeout;
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout.call(AbortSignal, 50));
    node.answer = () => {};
    await expectFailure(create(), "[lnd] request failed: TimeoutError");
    expect(spy).toHaveBeenCalledWith(5000);
  });

  it("does not follow a redirect with the macaroon", async () => {
    const redirect = createServer((_req, res) => res.writeHead(307, { location: node.url }).end());
    await new Promise(resolve => redirect.listen(0, "127.0.0.1", resolve));
    const err = await create(`http://127.0.0.1:${redirect.address().port}`).catch(e => e);
    redirect.close();

    expect(err.message).toBe("lightning_unavailable");
    expect(node.requests).toHaveLength(0);
  });
});
