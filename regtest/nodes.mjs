/** Helpers for the scripts that drive LND nodes in Docker Compose. Run those from the repository root. */
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * @param {string} file compose file
 * @param {string} network LND's name of the Bitcoin network
 */
export function dockerNodes(file, network) {
  const compose = (args, { env, timeout } = {}) => execFileSync("docker", ["compose", "-f", file, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...env },
    timeout
  });
  const exec = (...args) => compose(["exec", "-T", ...args], { timeout: 90_000 });
  const lncli = (node, ...args) => exec(node, "lncli", `--network=${network}`, ...args);

  const info = node => JSON.parse(lncli(node, "getinfo"));

  return {
    compose,
    exec,
    lncli,
    info,

    /** What our server needs to know about its node: may create invoices and nothing else. */
    sellerAccess: () => ({
      pubkey: info("seller").identity_pubkey,
      macaroon: lncli("seller", "bakemacaroon", "uri:/lnrpc.Lightning/AddInvoice").trim(),
      certificate: exec("seller", "cat", "/root/.lnd/tls.cert")
    }),

    /** Throws until the buyer can pay the seller. LND calls a channel active almost a second before that. */
    canPay: sats => lncli("buyer", "queryroutes", `--dest=${info("seller").identity_pubkey}`, `--amt=${sats}`),

    /** Pay an invoice with the buyer's node. The reply contains the preimage. */
    pay: invoice => JSON.parse(lncli("buyer", "payinvoice", "--force", "--json", invoice))
  };
}

/** Try until `check` returns something true. An error counts as "not yet". */
export async function until(what, check, seconds = 60) {
  let reason = "";
  for (let i = 0; i < seconds * 2; i++) {
    try {
      const result = await check();
      if (result) {
        console.log(`ok   ${what}`);
        return result;
      }
    } catch (err) {
      reason = `\n${err.stderr || err.message}`;
    }
    await sleep(500);
  }
  throw new Error(`gave up waiting: ${what}${reason}`);
}
