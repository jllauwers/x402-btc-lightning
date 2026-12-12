import { describe, it, expect } from "vitest";
import { networkFromBolt11 } from "../lightning/bolt11.mjs";

describe("networkFromBolt11", () => {
  it.each([
    ["lnbc10u1madeup", "btc-lightning-mainnet"],
    ["lnbc1madeup", "btc-lightning-mainnet"],
    ["lntb20m1madeup", "btc-lightning-testnet"],
    ["lntb1madeup", "btc-lightning-testnet"],
    ["lntbs10u1madeup", "btc-lightning-signet"],
    ["lntbs1madeup", "btc-lightning-signet"],
    ["lntbs111n1madeup", "btc-lightning-signet"],
    ["LNTBS10U1MADEUP", "btc-lightning-signet"],
    ["lnbcrt10u1madeup", "btc-lightning-regtest"],
    ["lnbcrt1madeup", "btc-lightning-regtest"]
  ])("%s is %s", (bolt11, network) => {
    expect(networkFromBolt11(bolt11)).toBe(network);
  });

  it.each([
    "",
    "garbage",
    "lnsb10u1madeup", // simnet: not a network of this project
    "lnbcx10u1madeup",
    "lnbc2500x1madeup", // no such multiplier
    "lntbsmadeup", // no separator
    "lntbs10u1",
    "xlntbs10u1madeup"
  ])("does not guess a network for %j", (bolt11) => {
    expect(networkFromBolt11(bolt11)).toBeNull();
  });
});
