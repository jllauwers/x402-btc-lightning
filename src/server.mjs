import { loadConfig } from "./config.mjs";
import { createApp } from "./setup-app.mjs";

async function main() {
  const config = loadConfig();
  const app = await createApp(config);

  app.listen(Number(config.PORT), () => {
    console.log(`[server] listening on http://localhost:${config.PORT}`);
  });
}

main().catch(err => {
  console.error("[fatal]", err);
  process.exit(1);
});
