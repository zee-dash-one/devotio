import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "peregrino-eval-"));
afterAll(() => rmSync(out, { recursive: true, force: true }));

/**
 * One real run only: it proves that scripts/peregrino-eval.mjs is wired to the
 * Bible file, the file system and the exit code. The logic is covered in-process
 * by peregrino-eval-cli.test.ts, so this stays a single process to keep the suite light.
 */
describe("peregrino:eval script wiring", { timeout: 90_000 }, () => {
  it("runs from the repository root, writes the report and never prints the key", () => {
    const key = "sk-or-v1-segredo-que-nao-pode-vazar-1234567890";
    const result = spawnSync(process.execPath, [join(root, "node_modules/vite-node/vite-node.mjs"), "scripts/peregrino-eval.mjs", "--dry", "--passages", "1", "--model", "m", "--out", out], {
      cwd: root, encoding: "utf8", env: { ...process.env, OPENROUTER_API_KEY: key }, timeout: 80_000,
    });
    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain("[2/2]");
    expect(`${result.stdout}${result.stderr}`).not.toContain(key);
    const files = readdirSync(out);
    expect(files.map(file => file.split(".").pop()).sort()).toEqual(["json", "md"]);
    for (const file of files) expect(readFileSync(join(out, file), "utf8")).not.toContain(key);
    expect(readFileSync(join(out, files.find(file => file.endsWith(".md"))!), "utf8")).toContain("# Avaliação do Peregrino");
  });
});
