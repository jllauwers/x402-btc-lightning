import dotenv from "dotenv";
dotenv.config();

/**
 * Networks this server may run on: x402 network id and BOLT11 currency prefix. Mainnet is left out on purpose.
 * Upstream defines only testnet. The other two follow the same rule and are in use by other x402 Lightning tools.
 */
const NETWORKS = {
  testnet: { id: "lnbtc:000000000933ea01ad0ee984209779ba", currency: "tb" },
  signet: { id: "lnbtc:00000008819873e925422c1ff0f99f7c", currency: "tbs" },
  regtest: { id: "lnbtc:0f9188f13cb7b2c71f2a335e3a4fc328", currency: "bcrt" }
};

/** Load and check the settings. This is the only place that reads environment variables. */
export function loadConfig() {
  const env = process.env;
  const check = (name, valid, rule) => {
    if (!valid(env[name] || "")) throw new Error(`${name} must be ${rule}`);
    return env[name];
  };

  return {
    PORT: env.PORT || "8080",
    PUBLIC_ORIGIN: check("PUBLIC_ORIGIN", isOrigin, "an address such as https://api.example.com, without a path"),
    NETWORK: NETWORKS[check("LIGHTNING_NETWORK", name => Object.hasOwn(NETWORKS, name), "testnet, signet or regtest")],
    LND_REST_URL: check("LND_REST_URL", isHttpUrl, "a URL that starts with https:// or http://").replace(/\/$/, ""),
    LND_MACAROON_HEX: check("LND_MACAROON_HEX", hex => /^([0-9a-f]{2})+$/i.test(hex), "a macaroon in hex"),
    LND_NODE_PUBKEY: check("LND_NODE_PUBKEY", key => /^0[23][0-9a-f]{64}$/.test(key), "66 lowercase hex characters"),
    REPLAY_DB_PATH: env.REPLAY_DB_PATH || "data/replay.db"
  };
}

function isHttpUrl(value) {
  return /^https?:\/\//.test(value) && URL.canParse(value);
}

function isOrigin(value) {
  return isHttpUrl(value) && new URL(value).origin === value;
}
