/** BOLT11 currency prefix -> network name used in this project. */
const NETWORKS = {
  lnbc: "btc-lightning-mainnet",
  lntb: "btc-lightning-testnet",
  lntbs: "btc-lightning-signet",
  lnbcrt: "btc-lightning-regtest"
};

/**
 * Read the network from the prefix of a BOLT11 invoice.
 * The part before the last "1" is the prefix plus an optional amount, e.g. "lntbs" + "10u".
 *
 * @param {string} bolt11
 * @returns {string | null} null when the prefix is not one we know; never assume a network then
 */
export function networkFromBolt11(bolt11) {
  const match = /^(lnbcrt|lnbc|lntbs|lntb)(\d+[munp]?)?1[02-9a-z]+$/i.exec(bolt11);
  return match ? NETWORKS[match[1].toLowerCase()] : null;
}
