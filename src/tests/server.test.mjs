import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, afterAll, afterEach, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "x402-"));
let server;

afterEach(() => server.kill());
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Start the real server, and wait for its first line on stdout. */
async function start(settings) {
  server = spawn(process.execPath, ["src/server.mjs"], {
    env: {
      PATH: process.env.PATH,
      PORT: "18991",
      PUBLIC_ORIGIN: "http://localhost:18991",
      LND_REST_URL: "https://lnd.test",
      LND_MACAROON_HEX: "0201c0ffee",
      LND_NODE_PUBKEY: "02" + "ab".repeat(32),
      LISTEN_HOST: "", // the default, also when the owner's .env has another value
      REPLAY_DB_PATH: join(dir, "replay.db"),
      ...settings
    }
  });
  let warnings = "";
  server.stderr.on("data", data => { warnings += data; });
  const output = await new Promise(resolve => server.stdout.once("data", data => resolve(String(data))));
  return { output, warnings: () => warnings };
}

it("listens on this machine only, unless told otherwise", async () => {
  const { output, warnings } = await start({ LIGHTNING_NETWORK: "regtest" });
  expect(output).toContain("listening on 127.0.0.1, port 18991");
  expect((await fetch("http://127.0.0.1:18991/health")).status).toBe(200);
  expect(warnings()).not.toContain("MAINNET");
});

it("warns at every start on mainnet", async () => {
  const { warnings } = await start({ LIGHTNING_NETWORK: "mainnet", MAINNET_AT_MY_OWN_RISK: "yes" });
  await vi.waitFor(() => expect(warnings()).toContain("MAINNET: experimental software taking real money"));
});
