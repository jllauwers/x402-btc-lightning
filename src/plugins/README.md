# Plugins

This project is designed so Lightning backends (LND, LNbits, CLN, etc.)
can be implemented as small, focused "plugins" or adapters.

For now we'll keep them local under `src/plugins/backends/`, but the same
shape can be exported as standalone npm packages later.
