import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, afterEach } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "x402-"));
let server;

afterEach(() => {
  server.kill();
  rmSync(dir, { recursive: true, force: true });
});

it("listens on this machine only, unless told otherwise", async () => {
  server = spawn(process.execPath, ["src/server.mjs"], {
    env: {
      PATH: process.env.PATH,
      PORT: "18991",
      PUBLIC_ORIGIN: "http://localhost:18991",
      LIGHTNING_NETWORK: "regtest",
      LND_REST_URL: "https://lnd.test",
      LND_MACAROON_HEX: "0201c0ffee",
      LND_NODE_PUBKEY: "02" + "ab".repeat(32),
      LISTEN_HOST: "", // the default, also when the owner's .env has another value
      REPLAY_DB_PATH: join(dir, "replay.db")
    }
  });
  const output = await new Promise(resolve => server.stdout.once("data", data => resolve(String(data))));
  expect(output).toContain("listening on 127.0.0.1, port 18991");
  expect((await fetch("http://127.0.0.1:18991/health")).status).toBe(200);
});
