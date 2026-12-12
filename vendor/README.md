# Vendored: the official x402 Lightning package, before its release

`x402-lnbtc.mjs` is `@x402/lnbtc` from [x402-foundation/x402, pull request 3688](https://github.com/x402-foundation/x402/pull/3688),
commit `75516292413608dd08c565a71c02e96b7c2b9300`, built into one file with esbuild 0.28.2. The pull request is **not merged or approved yet**.
Replace this folder with the npm package as soon as it is published.

Do not edit the file by hand. The only change to the source is that the three classes called `ExactLnbtcScheme`
are exported as `ExactLnbtcServer`, `ExactLnbtcFacilitator` and `ExactLnbtcClient`. It was built with esbuild from
`typescript/packages/mechanisms/lnbtc/src`, with this entry file, `entry.ts`, next to `src`:

```ts
export { ExactLnbtcScheme as ExactLnbtcServer, httpTransportBinding } from "./src/exact/server";
export { ExactLnbtcScheme as ExactLnbtcFacilitator } from "./src/exact/facilitator";
export { ExactLnbtcScheme as ExactLnbtcClient } from "./src/exact/client";
export { httpRequestBinding } from "./src/binding";
```

Run in `typescript/packages/mechanisms`, then put the four comment lines from the top of the current file above the
result. The same commit gives exactly the same file, SHA-256
`ff580dec23de7fdcef2eea2274a2e3d97e1c675dff14207c8af3e53b5c00ebdf`.

```sh
npx esbuild@0.28.2 lnbtc/entry.ts --bundle --packages=external --format=esm --platform=node \
  --tsconfig-raw='{"compilerOptions":{"useDefineForClassFields":true}}' --outfile=body.mjs
```

Copyright 2026 x402 Foundation, Apache License 2.0: see `LICENSE` and `NOTICE`.
