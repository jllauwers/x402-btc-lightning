import dotenv from "dotenv";
dotenv.config();

/**
 * Networks this server may run on: x402 network id and BOLT11 currency prefix.
 * Upstream defines mainnet and testnet. The other two follow the same rule and are in use by other x402 Lightning tools.
 */
const NETWORKS = {
  mainnet: { id: "lnbtc:000000000019d6689c085ae165831e93", currency: "bc" },
  testnet: { id: "lnbtc:000000000933ea01ad0ee984209779ba", currency: "tb" },
  signet: { id: "lnbtc:00000008819873e925422c1ff0f99f7c", currency: "tbs" },
  regtest: { id: "lnbtc:0f9188f13cb7b2c71f2a335e3a4fc328", currency: "bcrt" }
};

/** Load and check the settings. This is the only place that reads environment variables. */
export function loadConfig() {
  const env = process.env;
  const check = (name, valid, rule, fallback = "") => {
    const value = env[name] || fallback;
    if (!valid(value)) throw new Error(`${name} must be ${rule}`);
    return value;
  };

  if (env.LIGHTNING_NETWORK === "mainnet" && env.MAINNET_AT_MY_OWN_RISK !== "yes") {
    throw new Error("LIGHTNING_NETWORK=mainnet takes real money with experimental software. " +
      "Read \"Mainnet\" in README.md. To accept the risk, also set MAINNET_AT_MY_OWN_RISK=yes");
  }

  return {
    PORT: check("PORT", port => /^\d+$/.test(port) && port >= 1 && port <= 65535, "a number from 1 to 65535", "8080"),
    LISTEN_HOST: env.LISTEN_HOST || "127.0.0.1",
    PUBLIC_ORIGIN: check("PUBLIC_ORIGIN", isOrigin, "an address such as https://api.example.com, without a path"),
    NETWORK: NETWORKS[check("LIGHTNING_NETWORK", name => Object.hasOwn(NETWORKS, name), "testnet, signet, regtest or mainnet")],
    LND_REST_URL: check("LND_REST_URL", isPrivateUrl, "a URL that starts with https://").replace(/\/$/, ""),
    LND_MACAROON_HEX: check("LND_MACAROON_HEX", hex => /^([0-9a-f]{2})+$/i.test(hex), "a macaroon in hex"),
    LND_NODE_PUBKEY: check("LND_NODE_PUBKEY", key => /^0[23][0-9a-f]{64}$/.test(key), "66 lowercase hex characters"),
    REPLAY_DB_PATH: check("REPLAY_DB_PATH", path => !/^(file:|:memory:)/.test(path), "the path of a file", "data/replay.db")
  };
}

function isHttpUrl(value) {
  return /^https?:\/\//.test(value) && URL.canParse(value);
}

/** Nobody in between can read the macaroon: encrypted, or on this machine. */
function isPrivateUrl(value) {
  return isHttpUrl(value) &&
    (value.startsWith("https:") || ["127.0.0.1", "localhost", "[::1]"].includes(new URL(value).hostname));
}

function isOrigin(value) {
  return isHttpUrl(value) && new URL(value).origin === value;
}
