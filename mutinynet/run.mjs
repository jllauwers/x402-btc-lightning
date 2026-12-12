/**
 * Our server on the public Mutinynet test network, bought from by Alby's client. Needs Docker.
 * Run from the repository root: node mutinynet/run.mjs
 * It does what can be done now and says what it needs from you. Run it again to go on.
 */
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { fetchWithX402 } from "@getalby/lightning-tools/402";
import { dockerNodes, until } from "../regtest/nodes.mjs";

const SHOP = "http://127.0.0.1:8402";
const CHANNEL_SATS = 200_000;
const { compose, exec, lncli, info, sellerAccess, pay } = dockerNodes("mutinynet/compose.yml", "signet");

async function startNodes() {
  compose(["up", "-d", "--build", "bitcoind"]);
  const chain = () => JSON.parse(exec("bitcoind", "bitcoin-cli", "getblockchaininfo"));
  await until("Bitcoin node answers", chain);
  for (let state = chain(); state.initialblockdownload; state = chain()) {
    console.log(`     syncing: block ${state.blocks} of ${state.headers}. You can stop this script, the sync goes on.`);
    await sleep(30_000);
  }
  // Only now: LND stopped answering when it was started during the first sync.
  compose(["up", "-d", "seller", "buyer"]);
  await until("LND nodes are in sync", () => ["seller", "buyer"].every(node => info(node).synced_to_chain), 1800);
}

/** @returns {Promise<boolean>} false when the buyer first needs coins */
async function openChannel() {
  const buyer = (...args) => JSON.parse(lncli("buyer", ...args));
  const seller = info("seller").identity_pubkey;
  // A channel that is used up does not count: the buyer then opens another one.
  const usable = (...args) =>
    buyer("listchannels", ...args).channels.filter(channel => Number(channel.local_balance) > 10_000).length;
  const connect = () => {
    // Every time: after a restart the nodes can have other addresses.
    if (buyer("listpeers").peers.some(peer => peer.pub_key === seller)) return true;
    lncli("buyer", "connect", `${seller}@seller:9735`);
    return true;
  };

  if (!usable() && !buyer("pendingchannels").pending_open_channels.length) {
    const needed = CHANNEL_SATS + 10_000;
    const { confirmed_balance, unconfirmed_balance } = buyer("walletbalance");
    if (Number(confirmed_balance) + Number(unconfirmed_balance) < needed) {
      const { address } = buyer("newaddress", "p2wkh");
      console.log(`
The buyer needs test coins:
  1. Open https://faucet.mutinynet.com and log in with GitHub.
  2. Send 500000 sats on-chain to ${address}
  3. Run this script again.`);
      return false;
    }
    await until("coins have arrived", () => Number(buyer("walletbalance").confirmed_balance) >= needed, 900);
    await until("nodes are connected", connect);
    lncli("buyer", "openchannel", `--node_key=${seller}`, `--local_amt=${CHANNEL_SATS}`);
  }
  await until("channel is open", () => connect() && usable("--active_only"), 900);
  return true;
}

async function startShop() {
  const { pubkey, macaroon, certificate } = sellerAccess();
  compose(["up", "-d", "--build", "--no-deps", "shop"],
    { env: { SELLER_PUBKEY: pubkey, SELLER_MACAROON: macaroon, SELLER_TLS: certificate } });
  await until("shop is open", async () => (await fetch(`${SHOP}/health`)).ok);
}

async function buy() {
  const wallet = { payInvoice: async ({ invoice }) => ({ preimage: pay(invoice).payment_preimage }) };
  const res = await fetchWithX402(`${SHOP}/examples/lightning`, {}, { wallet });
  if (res.status !== 200) throw new Error(`the purchase failed: ${res.status} ${await res.text()}`);

  console.log("ok   Alby's client bought:", await res.json());

  const receipt = JSON.parse(atob(res.headers.get("payment-response")));
  assert.equal(receipt.success, true);
  const invoice = () => JSON.parse(lncli("seller", "lookupinvoice", receipt.transaction));
  await until("the seller's node has collected the payment", () => invoice().state === "SETTLED");
  assert.equal(invoice().amt_paid_msat, "1000000");
  console.log("ok   it received exactly 1000 sats");
}

await startNodes();
if (await openChannel()) {
  await startShop();
  await buy();
  console.log(`\nPASSED. The shop stays open at ${SHOP}/examples/lightning`);
}
