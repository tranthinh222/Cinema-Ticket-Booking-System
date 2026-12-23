import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url);
const html = readFileSync(new URL("index.html", dist), "utf8");
const files = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"']+\.(?:js|css))"/g)]
  .map((match) => match[1]))];
if (!files.length) throw new Error("No entry assets found in client/dist/index.html. Run the build first.");

const bytes = files.reduce((total, path) => total + gzipSync(readFileSync(new URL(path.slice(1), dist))).length, 0);
const limit = 250 * 1024;
console.log(`Client entry JS/CSS: ${(bytes / 1024).toFixed(1)} KiB gzip (budget: 250 KiB)`);
if (bytes > limit) process.exitCode = 1;
