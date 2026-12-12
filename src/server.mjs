import { loadConfig } from "./config.mjs";
import { createLnd } from "./lnd.mjs";
import { openReplayStore } from "./replay-store.mjs";
import { createApp } from "./setup-app.mjs";

const config = loadConfig();
const app = createApp(config, createLnd(config), openReplayStore(config.REPLAY_DB_PATH));

app.listen(Number(config.PORT), () => {
  console.log(`[server] listening on http://localhost:${config.PORT}`);
});
