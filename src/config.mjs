import dotenv from "dotenv";
dotenv.config();

/**
 * Load config from env vars.
 * Keep it very small and explicit at first.
 */
export function loadConfig() {
  return {
    PORT: process.env.PORT || "8080",
    LIGHTNING_BACKEND: process.env.LIGHTNING_BACKEND || "lnd",
    LND_REST_URL: process.env.LND_REST_URL || "",
    LND_MACAROON_HEX: process.env.LND_MACAROON_HEX || "",
    // later: LNbits, CLN, etc.
  };
}
