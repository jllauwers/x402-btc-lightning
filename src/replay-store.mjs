import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Permanent record of used payments, one SQLite file. Servers that sell for the same node must share one record.
 *
 * @param {string} path
 */
export function openReplayStore(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: 5000 }); // wait for another process that is writing
  // EXTRA: a used payment is on disk before we answer, also when the power fails right after.
  db.exec("PRAGMA synchronous = EXTRA");
  db.exec("CREATE TABLE IF NOT EXISTS used (key TEXT PRIMARY KEY, retain_until INTEGER NOT NULL) STRICT");
  db.prepare("DELETE FROM used WHERE retain_until < ?").run(Math.floor(Date.now() / 1000));
  const insert = db.prepare("INSERT OR IGNORE INTO used VALUES (?, ?)");

  return {
    /**
     * Claim a payment in one atomic step.
     *
     * @param {string} key network and payment hash
     * @param {number} retainUntil Unix seconds
     * @returns {Promise<boolean>} true for the first caller, false when it was already used
     */
    async consume(key, retainUntil) {
      try {
        return insert.run(key, retainUntil).changes === 1;
      } catch (err) {
        console.error("[replay-store] write failed:", err);
        // The middleware sends this text to the client. The name is the one proposed upstream.
        throw new Error("exact_lnbtc_replay_store_unavailable");
      }
    },
    close: () => db.close()
  };
}
