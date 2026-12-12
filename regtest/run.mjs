/**
 * Buy from our server with real LND nodes: one sells, one pays. Needs Docker.
 * Run from the repository root: node regtest/run.mjs
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { ExactLnbtcClient, httpRequestBinding } from "../vendor/x402-lnbtc.mjs";

const REGTEST = "lnbtc:0f9188f13cb7b2c71f2a335e3a4fc328";
const PORT = "18402";
const ORIGIN = `http://127.0.0.1:${PORT}`;
const URL_TO_BUY = `${ORIGIN}/examples/lightning?from=regtest`;

const dir = mkdtempSync(join(tmpdir(), "x402-regtest-"));
let server;
const run = (command, args) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const compose = (...args) => run("docker", ["compose", "-f", "regtest/compose.yml", ...args]);
const lncli = (node, ...args) => compose("exec", "-T", node, "lncli", "--network=regtest", ...args);
const bitcoin = (...args) =>
  compose("exec", "-T", "bitcoind", "bitcoin-cli", "-regtest", "-rpcuser=regtest", "-rpcpassword=regtest", ...args);

async function until(what, check) {
  for (let i = 0; i < 120; i++) {
    try {
      if (await check()) return console.log(`ok   ${what}`);
    } catch { /* not ready yet */ }
    await sleep(500);
  }
  throw new Error(`gave up waiting: ${what}`);
}

async function openChannel() {
  const info = node => JSON.parse(lncli(node, "getinfo"));
  await until("nodes started", () => info("seller") && info("buyer"));

  const { address } = JSON.parse(lncli("buyer", "newaddress", "p2wkh"));
  bitcoin("generatetoaddress", "101", address);
  await until("buyer has test coins", () =>
    info("buyer").synced_to_chain && info("seller").synced_to_chain &&
    Number(JSON.parse(lncli("buyer", "walletbalance")).confirmed_balance) > 0);

  const seller = info("seller").identity_pubkey;
  lncli("buyer", "connect", `${seller}@seller:9735`);
  lncli("buyer", "openchannel", `--node_key=${seller}`, "--local_amt=1000000");
  bitcoin("generatetoaddress", "6", address);
  await until("channel is open", () => ["seller", "buyer"].every(node => info(node).num_active_channels === 1));
  return seller;
}

/** Start the real server as its own process, with the settings an owner would use. */
async function startServer(pubkey, macaroon, certificate) {
  server = spawn(process.execPath, ["src/server.mjs"], {
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      PORT,
      PUBLIC_ORIGIN: ORIGIN,
      LIGHTNING_NETWORK: "regtest",
      LND_REST_URL: "https://127.0.0.1:18081",
      LND_MACAROON_HEX: macaroon,
      LND_NODE_PUBKEY: pubkey,
      REPLAY_DB_PATH: join(dir, "replay.db"),
      NODE_EXTRA_CA_CERTS: certificate
    }
  });
  await until("server started", async () => (await fetch(`${ORIGIN}/health`)).ok);
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const exited = new Promise(resolve => server.once("exit", resolve));
  server.kill();
  await exited;
}

/** Pays with the buyer's LND node. */
const payer = {
  async payInvoice(invoice) {
    const paid = JSON.parse(lncli("buyer", "payinvoice", "--force", "--json", invoice));
    return {
      invoice,
      paymentHash: paid.payment_hash,
      amountMsat: BigInt(paid.value_msat),
      status: paid.status === "SUCCEEDED" ? "paid" : "unpaid",
      preimage: paid.payment_preimage
    };
  }
};

try {
  compose("up", "-d");
  const pubkey = await openChannel();

  const macaroon = lncli("seller", "bakemacaroon", "uri:/lnrpc.Lightning/AddInvoice").trim();
  const certificate = join(dir, "tls.cert");
  writeFileSync(certificate, compose("exec", "-T", "seller", "cat", "/root/.lnd/tls.cert"));
  await startServer(pubkey, macaroon, certificate);

  // The official client pays in BTC only when told to, and up to a limit.
  const allowedAssets = [{ network: REGTEST, asset: "BTC", maxAmountPerPayment: "1000000" }];
  const client = new x402Client().setSpendControls({ allowedAssets }).register(REGTEST, new ExactLnbtcClient({
    payer,
    networks: { [REGTEST]: "bcrt" },
    requestBinding: () =>
      httpRequestBinding({ method: "GET", url: URL_TO_BUY, boundHeaders: [], getHeader: () => undefined })
  }));
  const challenge = await fetch(URL_TO_BUY);
  assert.equal(challenge.status, 402);
  const terms = decodePaymentRequiredHeader(challenge.headers.get("payment-required"));
  const payment = encodePaymentSignatureHeader(await client.createPaymentPayload(terms));
  const buy = () => fetch(URL_TO_BUY, { headers: { "PAYMENT-SIGNATURE": payment } });

  const paid = await buy();
  assert.equal(paid.status, 200);
  const receipt = decodePaymentResponseHeader(paid.headers.get("payment-response"));
  assert.equal(receipt.success, true);
  console.log("ok   paid over Lightning and got:", await paid.json());

  const invoice = JSON.parse(lncli("seller", "lookupinvoice", receipt.transaction));
  assert.equal(invoice.state, "SETTLED");
  assert.equal(invoice.amt_paid_msat, "1000000");
  console.log("ok   the seller's node received 1000 sats");

  assert.equal((await buy()).status, 402);
  await stopServer();
  await startServer(pubkey, macaroon, certificate);
  const reused = await buy();
  assert.equal(reused.status, 402);
  assert.equal((await reused.json()).error, "duplicate_settlement");
  console.log("ok   the same payment is refused, also after a restart");
  console.log("PASSED");
} finally {
  await stopServer();
  compose("down", "-v");
  rmSync(dir, { recursive: true });
}
