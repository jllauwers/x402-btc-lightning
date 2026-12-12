import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { openReplayStore } from "../replay-store.mjs";

const LATER = Math.floor(Date.now() / 1000) + 3600;
let dir;
let path;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "x402-"));
  path = join(dir, "new", "folder", "replay.db");
});

afterEach(() => {
  rmSync(dir, { recursive: true });
  vi.restoreAllMocks();
});

describe("replay store", () => {
  it("claims a key once, also between two servers with the same file and after a restart", async () => {
    const first = openReplayStore(path);
    const second = openReplayStore(path);
    expect(await first.consume("net:a", LATER)).toBe(true);
    expect(await first.consume("net:a", LATER)).toBe(false);
    expect(await second.consume("net:a", LATER)).toBe(false);
    expect(await second.consume("other-net:a", LATER)).toBe(true);
    first.close();
    second.close();

    const reopened = openReplayStore(path);
    expect(await reopened.consume("net:a", LATER)).toBe(false);
    reopened.close();
  });

  it("lets two processes write at the same time, and claims each key once", async () => {
    const code = `
      import { openReplayStore } from ${JSON.stringify(new URL("../replay-store.mjs", import.meta.url).href)};
      const store = openReplayStore(process.argv[1]);
      let claimed = 0;
      for (let i = 0; i < 200; i++) if (await store.consume("key" + i, ${LATER})) claimed++;
      console.log(claimed);`;
    const claim = () => promisify(execFile)(process.execPath, ["--input-type=module", "-e", code, path]);

    const results = await Promise.all([claim(), claim()]);
    expect(results.reduce((sum, { stdout }) => sum + Number(stdout), 0)).toBe(200);
  }, 30_000);

  it("forgets only entries that may go", async () => {
    const store = openReplayStore(path);
    await store.consume("old", 1);
    await store.consume("new", LATER);
    store.close();

    const reopened = openReplayStore(path);
    expect(await reopened.consume("new", LATER)).toBe(false);
    expect(await reopened.consume("old", LATER)).toBe(true);
    reopened.close();
  });

  it("throws a fixed text when it cannot write, and logs the reason", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = openReplayStore(path);
    store.close();

    await expect(store.consume("net:a", LATER)).rejects.toThrow(/^exact_lnbtc_replay_store_unavailable$/);
    expect(log).toHaveBeenCalledOnce();
  });
});
