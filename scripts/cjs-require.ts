// Imported first by cron.ts: in a single-file ESM bundle (the collector's image)
// the CommonJS packages inside still expect require() and __dirname, which ESM
// does not have.
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const g = globalThis as { require?: NodeRequire; __dirname?: string };
g.require ??= createRequire(import.meta.url);
g.__dirname ??= dirname(fileURLToPath(import.meta.url));
