import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { loadConfig } from "../config.mjs";

beforeEach(() => {
  vi.stubEnv("PUBLIC_ORIGIN", "https://shop.test");
  vi.stubEnv("LIGHTNING_NETWORK", "regtest");
  vi.stubEnv("LND_REST_URL", "https://127.0.0.1:8081/");
  vi.stubEnv("LND_MACAROON_HEX", "0201c0ffee");
  vi.stubEnv("LND_NODE_PUBKEY", "02" + "ab".repeat(32));
  vi.stubEnv("PORT", "");
  vi.stubEnv("REPLAY_DB_PATH", "");
});

afterEach(() => vi.unstubAllEnvs());

describe("loadConfig", () => {
  it("reads the settings and fills in the defaults", () => {
    expect(loadConfig()).toEqual({
      PORT: "8080",
      LISTEN_HOST: "127.0.0.1",
      PUBLIC_ORIGIN: "https://shop.test",
      NETWORK: { id: "lnbtc:0f9188f13cb7b2c71f2a335e3a4fc328", currency: "bcrt" },
      LND_REST_URL: "https://127.0.0.1:8081",
      LND_MACAROON_HEX: "0201c0ffee",
      LND_NODE_PUBKEY: "02" + "ab".repeat(32),
      REPLAY_DB_PATH: "data/replay.db"
    });
  });

  it.each([undefined, "", "no", "true", "YES"])("refuses mainnet when MAINNET_AT_MY_OWN_RISK is %j", (value) => {
    vi.stubEnv("LIGHTNING_NETWORK", "mainnet");
    vi.stubEnv("MAINNET_AT_MY_OWN_RISK", value);
    expect(loadConfig).toThrow("MAINNET_AT_MY_OWN_RISK=yes");
  });

  it("accepts mainnet only with both settings", () => {
    vi.stubEnv("MAINNET_AT_MY_OWN_RISK", "yes");
    expect(loadConfig().NETWORK.currency).toBe("bcrt"); // the second setting alone changes nothing

    vi.stubEnv("LIGHTNING_NETWORK", "mainnet");
    expect(loadConfig().NETWORK).toEqual({ id: "lnbtc:000000000019d6689c085ae165831e93", currency: "bc" });
  });

  it("accepts http:// for a node on this machine", () => {
    vi.stubEnv("LND_REST_URL", "http://localhost:8081");
    expect(loadConfig().LND_REST_URL).toBe("http://localhost:8081");
  });

  it.each([
    ["PORT", "0"],
    ["PORT", "65536"],
    ["PORT", "80a"],
    ["REPLAY_DB_PATH", ":memory:"],
    ["REPLAY_DB_PATH", "file::memory:"],
    ["LND_REST_URL", "http://lnd.test:8080"],
    ["LND_REST_URL", "http://127.0.0.1.lnd.test"],
    ["PUBLIC_ORIGIN", ""],
    ["PUBLIC_ORIGIN", "shop.test"],
    ["PUBLIC_ORIGIN", "https://shop.test/"],
    ["PUBLIC_ORIGIN", "https://shop.test/api"],
    ["LIGHTNING_NETWORK", ""],
    ["LIGHTNING_NETWORK", "toString"],
    ["LND_REST_URL", "127.0.0.1:8081"],
    ["LND_REST_URL", "https://"],
    ["LND_MACAROON_HEX", "your_macaroon_hex_here"],
    ["LND_MACAROON_HEX", "c0ffe"],
    ["LND_NODE_PUBKEY", "04" + "ab".repeat(32)],
    ["LND_NODE_PUBKEY", "02" + "AB".repeat(32)]
  ])("refuses %s=%j, without repeating it", (name, value) => {
    vi.stubEnv(name, value);
    const err = (() => { try { loadConfig(); } catch (e) { return e; } })();
    expect(err?.message).toMatch(new RegExp(`^${name} must be `));
    if (name === "LND_MACAROON_HEX") expect(err.message).not.toContain(value);
  });
});
