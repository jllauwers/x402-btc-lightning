# Vendored: the official x402 Lightning package, before its release

`x402-lnbtc.mjs` is `@x402/lnbtc` from [x402-foundation/x402, pull request 3688](https://github.com/x402-foundation/x402/pull/3688),
commit `75516292413608dd08c565a71c02e96b7c2b9300`, built into one file. The pull request is **not merged or approved yet**.
Replace this folder with the npm package as soon as it is published.

Do not edit the file by hand. The only change to the source is that the three classes called `ExactLnbtcScheme`
are exported as `ExactLnbtcServer`, `ExactLnbtcFacilitator` and `ExactLnbtcClient`. It was built with esbuild from
`typescript/packages/mechanisms/lnbtc/src`, with this entry file next to `src`:

```ts
export { ExactLnbtcScheme as ExactLnbtcServer, httpTransportBinding } from "./src/exact/server";
export { ExactLnbtcScheme as ExactLnbtcFacilitator } from "./src/exact/facilitator";
export { ExactLnbtcScheme as ExactLnbtcClient } from "./src/exact/client";
export { httpRequestBinding } from "./src/binding";
```

```sh
npx esbuild entry.ts --bundle --packages=external --format=esm --platform=node --outfile=x402-lnbtc.mjs \
  --banner:js="// the four lines at the top of the file"
```

Copyright 2026 x402 Foundation, Apache License 2.0: see `LICENSE` and `NOTICE`.
