import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

function collectTsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
      out.push(fullPath);
    }
  }
  return out;
}

const entryPoints = ["server.ts", ...collectTsFiles("src")];

fs.rmSync("dist", { recursive: true, force: true });

await build({
  entryPoints,
  outdir: "dist",
  outbase: ".",
  format: "cjs",
  platform: "node",
  target: "es2020",
  sourcemap: false,
  logLevel: "info",
});
