import express from "express";
import dotenv from "dotenv";
import { createApp } from "./setup-app.mjs";

dotenv.config();

async function main() {
  const app = await createApp(express);

  const port = Number(process.env.PORT || "8080");
  const replayStore = await loadReplayStore(config);
  
  app.listen(port, () => {
    console.log(`x402-btc-lightning server listening on http://localhost:${port}`);
  });
}

main().catch(err => {
  console.error("[fatal]", err);
  process.exit(1);
});
