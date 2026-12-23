/** Bundles the web app into dist/. */
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export async function buildWeb(outDir?: string): Promise<string> {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const out = outDir ?? join(root, "dist");
  mkdirSync(out, { recursive: true });
  for (const file of ["index.html", "styles.css"]) {
    cpSync(join(root, "src", "web", file), join(out, file));
  }
  await build({
    entryPoints: [join(root, "src", "web", "main.ts")],
    outfile: join(out, "app.js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    sourcemap: true,
    logLevel: "warning",
  });
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildWeb();
