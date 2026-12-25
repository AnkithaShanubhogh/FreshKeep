// GitHub Pages serves static files only: it has no SPA rewrite rules like Netlify's
// _redirects. Copying index.html to 404.html lets deep links such as
// /FreshKeep/batches still boot the React app (the router then shows the right page).
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const indexFile = resolve(dist, "index.html");

if (!existsSync(indexFile)) {
  console.error("dist/index.html not found. Run vite build before this script.");
  process.exit(1);
}

copyFileSync(indexFile, resolve(dist, "404.html"));
// Stop GitHub Pages from running Jekyll over the build output.
writeFileSync(resolve(dist, ".nojekyll"), "");
console.log("GitHub Pages postbuild: wrote dist/404.html and dist/.nojekyll");
