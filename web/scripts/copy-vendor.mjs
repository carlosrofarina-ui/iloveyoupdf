// Copies browser libraries that must stay separate files into public/vendor (not committed):
// libheif-js is LGPL-3.0, so its unmodified WASM bundle is served on its own and loaded on demand
// (see docs/licencas.md and src/lib/convert/heic.ts).
import { cpSync, mkdirSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, "public", "vendor", "libheif");
mkdirSync(dest, { recursive: true });
for (const f of ["libheif-bundle.mjs", "LICENSE"]) cpSync(join(root, "node_modules", "libheif-js", "libheif-wasm", f), join(dest, f));
console.log("vendor: libheif-js → public/vendor/libheif");
