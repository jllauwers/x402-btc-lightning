import dotenv from "dotenv";
dotenv.config();

/** Load and check the settings. This is the only place that reads environment variables. */
export function loadConfig() {
  const config = {
    PORT: process.env.PORT || "8080",
    LIGHTNING_BACKEND: process.env.LIGHTNING_BACKEND || "lnd",
    LND_REST_URL: process.env.LND_REST_URL || "",
    LND_MACAROON_HEX: process.env.LND_MACAROON_HEX || "",
    LIGHTNING_INVOICE_MAX_SKEW_SECONDS: Number(process.env.LIGHTNING_INVOICE_MAX_SKEW_SECONDS || "300"),
    X402_REPLAY_STORE: process.env.X402_REPLAY_STORE || "memory"
  };

  if (!(config.LIGHTNING_INVOICE_MAX_SKEW_SECONDS >= 0)) {
    throw new Error("LIGHTNING_INVOICE_MAX_SKEW_SECONDS must be a number of seconds, 0 or more");
  }
  return config;
}
