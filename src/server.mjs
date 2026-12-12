import { loadConfig } from "./config.mjs";
import { createLnd } from "./lnd.mjs";
import { openReplayStore } from "./replay-store.mjs";
import { createApp } from "./setup-app.mjs";

const config = loadConfig();
const app = createApp(config, createLnd(config), openReplayStore(config.REPLAY_DB_PATH));

if (config.NETWORK.currency === "bc") {
  console.warn("[server] MAINNET: experimental software taking real money, at your own risk. No warranty, no refunds.");
}

app.listen(Number(config.PORT), config.LISTEN_HOST, () => {
  console.log(`[server] listening on ${config.LISTEN_HOST}, port ${config.PORT}`);
});
