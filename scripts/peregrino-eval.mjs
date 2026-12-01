// Evaluates Peregrino with your own OpenRouter key and writes a report.
//   OPENROUTER_API_KEY=sk-or-... npm run peregrino:eval -- --passages 4
// The logic lives in packages/domain/peregrino-eval-cli.ts and is tested there.
// This file only connects it to the real files, network and clock. See docs/development.md.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runPeregrinoEvalCli } from "../packages/domain/peregrino-eval-cli.ts";

const bible = JSON.parse(readFileSync(fileURLToPath(new URL("../docs/bibles/ALM1911.json", import.meta.url)), "utf8").replace(/^\uFEFF/, ""));
const code = await runPeregrinoEvalCli({
  argv: process.argv.slice(2),
  env: process.env,
  bible,
  fetch,
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  now: () => new Date(),
  write: (path, content) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content); },
  log: line => console.info(line),
  error: line => console.error(line),
});
process.exit(code);
