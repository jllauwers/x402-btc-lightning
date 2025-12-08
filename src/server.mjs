import dotenv from "dotenv";
dotenv.config();

import express from "express";
import { loadConfig } from "./config.mjs";
import { createApp } from "./setup-app.mjs";
import { loadReplayStore } from "./replay-store.mjs";

async function main() {
  const config = loadConfig();

  const replayStore = await loadReplayStore(config);
  const app = await createApp(express, replayStore);

  const port = Number(config.PORT || process.env.PORT || 8080);

  app.listen(port, () => {
    console.log(`[server] listening on http://localhost:${port}`);
  });
}

main().catch(err => {
  console.error("[fatal]", err);
  process.exit(1);
});
