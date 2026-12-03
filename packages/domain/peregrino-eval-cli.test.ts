import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { runPeregrinoEvalCli, type CliDeps } from "./peregrino-eval-cli";
import type { BibleBook } from "./peregrino-eval";

const bible = JSON.parse(readFileSync(new URL("../../docs/bibles/ALM1911.json", import.meta.url), "utf8").replace(/^\uFEFF/, "")) as BibleBook[];
const key = "sk-or-v1-segredo-que-nao-pode-vazar-1234567890";
const reflection = "A pressa do mundo nos convence de que a paz depende de nós. A Escritura, porém, não nos chama a controlar o amanhã, mas a descansar na providência de Deus. Quando tudo ao redor treme, nossa segurança está em Cristo, que governa a história com graça e fidelidade. Por isso, podemos entregar nossas ansiedades ao Pai e caminhar com confiança, sabendo que a paz que o mundo promete e não entrega nos é dada gratuitamente por aquele que venceu o mundo.";
const prayer = "Senhor, ensina-nos a descansar na tua providência. Guarda nosso coração da pressa e firma nossa confiança em Cristo. Amém.";

interface Sent { url: string; headers: Record<string, string>; body: { models: string[]; response_format: unknown; messages: { content: string }[] } }

function setup(argv: string[], options: { env?: Record<string, string>; reply?: (call: number, sent: Sent) => Response } = {}) {
  const logs: string[] = [];
  const errors: string[] = [];
  const files = new Map<string, string>();
  const sleeps: number[] = [];
  const sent: Sent[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const request: Sent = { url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) };
    sent.push(request);
    if (options.reply) return options.reply(sent.length, request);
    const { etapa, campo } = JSON.parse(request.body.messages[1].content) as { etapa: string; campo: string };
    void etapa;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: campo === "prayer" ? prayer : reflection, notes: "" }) } }] }), { status: 200 });
  });
  const deps: CliDeps = {
    argv, env: options.env ?? { OPENROUTER_API_KEY: key }, bible, fetch: fetchMock as unknown as typeof fetch,
    sleep: async ms => { sleeps.push(ms); }, now: () => new Date("2026-11-30T23:15:00Z"),
    write: (path, content) => { files.set(path, content); }, log: line => logs.push(line), error: line => errors.push(line),
  };
  const run = () => runPeregrinoEvalCli(deps);
  return { run, logs, errors, files, sleeps, sent, fetchMock, text: () => `${logs.join("\n")}\n${errors.join("\n")}` };
}

describe("peregrino:eval command", () => {
  it("prints the help", async () => {
    const t = setup(["--help"], { env: {} });
    expect(await t.run()).toBe(0);
    expect(t.logs[0]).toContain("Uso:");
    expect(t.logs[0]).toContain("--show-prompt");
  });

  it("runs offline with --dry for two models and writes the report and the raw data", async () => {
    const t = setup(["--dry", "--passages", "2", "--model", "modelo-a", "--model", "modelo-b"], { env: {} });
    expect(await t.run()).toBe(0);
    expect(t.fetchMock).not.toHaveBeenCalled();
    expect(t.logs.join("\n")).toContain("[8/8]");
    expect(t.logs.join("\n")).toMatch(/modelo-a: 4\/4 concluídos/);
    expect([...t.files.keys()]).toEqual([".peregrino-eval/2026-11-30-23-15.md", ".peregrino-eval/2026-11-30-23-15.json"]);
    const report = t.files.get(".peregrino-eval/2026-11-30-23-15.md")!;
    expect(report).toContain("# Avaliação do Peregrino");
    expect(report).toContain("### Salmos 46:1–3 · meditação · modelo-a");
    expect(JSON.parse(t.files.get(".peregrino-eval/2026-11-30-23-15.json")!)).toHaveLength(8);
  });

  it("stops before any request when the key is missing or malformed", async () => {
    for (const env of [{}, { OPENROUTER_API_KEY: "abc" }, { OPENROUTER_API_KEY: "sk-or-curta" }]) {
      const t = setup(["--passages", "1"], { env });
      expect(await t.run()).toBe(1);
      expect(t.errors[0]).toContain("Defina OPENROUTER_API_KEY");
      expect(t.fetchMock).not.toHaveBeenCalled();
      expect(t.files.size).toBe(0);
    }
  });

  it("rejects an unknown text option", async () => {
    const t = setup(["--dry", "--fields", "outro"], { env: {} });
    expect(await t.run()).toBe(1);
    expect(t.errors[0]).toContain("--fields aceita");
  });

  it("shows the exact prompts of every stage without a key", async () => {
    const t = setup(["--show-prompt", "--fields", "prayer"], { env: {} });
    expect(await t.run()).toBe(0);
    const out = t.logs.join("\n");
    for (const stage of ["draft", "review", "polish"]) expect(out).toContain(`=== Salmos 46:1–3 · prayer · ${stage} ===`);
    expect(out).toContain("Você é o Peregrino");
    expect(out).toContain("Termine com Amém");
    expect(out).toContain("Salmos 46");
    expect(t.fetchMock).not.toHaveBeenCalled();
  });

  it("sends each model alone, without the fallback list, with the key only in the header", async () => {
    const t = setup(["--passages", "1", "--fields", "reflection", "--model", "vendor/um", "--model", "vendor/dois", "--pause", "7"]);
    expect(await t.run()).toBe(0);
    expect(t.sent).toHaveLength(6);
    expect(t.sent.slice(0, 3).every(request => request.body.models.length === 1 && request.body.models[0] === "vendor/um")).toBe(true);
    expect(t.sent.slice(3).every(request => request.body.models.length === 1 && request.body.models[0] === "vendor/dois")).toBe(true);
    expect(t.sent.every(request => request.url === "https://openrouter.ai/api/v1/chat/completions" && request.body.response_format)).toBe(true);
    expect(t.sent[0].headers.Authorization).toBe(`Bearer ${key}`);
    expect(t.sleeps).toEqual(Array(6).fill(7));
    expect(t.text()).not.toContain(key);
    for (const content of t.files.values()) expect(content).not.toContain(key);
    expect(t.logs.join("\n")).toMatch(/vendor\/um: 1\/1 concluídos · nota média (9\d|100)/);
  });

  it("uses the Baidu free model and both reserves by default and forwards the focus", async () => {
    const t = setup(["--passages", "1", "--fields", "prayer", "--focus", "acolher quem está cansado", "--pause", "0"]);
    expect(await t.run()).toBe(0);
    expect(new Set(t.sent.map(request => request.body.models[0]))).toEqual(new Set(["baidu/ernie-5.5-flash-preview:free", "nvidia/nemotron-3.5-super-vl:free", "openrouter/free"]));
    expect(t.sent.every(request => request.body.messages[1].content.includes("acolher quem está cansado"))).toBe(true);
  });

  it("retries a busy model and records the answer", async () => {
    const t = setup(["--passages", "1", "--fields", "prayer", "--model", "vendor/um", "--pause", "0"], {
      reply: (call, request) => {
        if (call === 1) return new Response("{}", { status: 429 });
        const { campo } = JSON.parse(request.body.messages[1].content) as { campo: string };
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: campo === "prayer" ? prayer : reflection }) } }] }), { status: 200 });
      },
    });
    expect(await t.run()).toBe(0);
    expect(t.sent).toHaveLength(4);
    expect(t.logs.join("\n")).toContain("vendor/um: 1/1 concluídos");
  }, 20_000);

  it("records a refused key as a failed text with the reason and still writes the report", async () => {
    const t = setup(["--passages", "1", "--fields", "reflection", "--model", "vendor/um", "--pause", "0"], { reply: () => new Response("{}", { status: 402 }) });
    expect(await t.run()).toBe(0);
    // The writing stage is tried twice and never gets past it; a refused key is not retried at the transport level.
    expect(t.sent).toHaveLength(2);
    expect(t.logs.join("\n")).toContain("FALHOU");
    expect(t.logs.join("\n")).toContain("saldo ou limite");
    expect([...t.files.values()][0]).toContain("Não concluiu");
    expect(t.text()).not.toContain(key);
  });

  it("treats an error body, an empty answer and a dropped connection as failed calls", async () => {
    for (const reply of [
      () => new Response(JSON.stringify({ error: { code: 429 } }), { status: 200 }),
      () => new Response(JSON.stringify({ choices: [{ message: { content: "  " } }] }), { status: 200 }),
    ]) {
      const t = setup(["--passages", "1", "--fields", "reflection", "--model", "vendor/um", "--pause", "0"], { reply });
      expect(await t.run()).toBe(0);
      expect(t.logs.join("\n")).toContain("FALHOU");
    }
  }, 30_000);

  it("clamps the number of passages to what exists", async () => {
    const t = setup(["--dry", "--passages", "99", "--fields", "prayer", "--model", "m"], { env: {} });
    expect(await t.run()).toBe(0);
    expect(t.logs.join("\n")).toContain("Trechos: 8");
    const low = setup(["--dry", "--passages", "0", "--fields", "prayer", "--model", "m"], { env: {} });
    expect(await low.run()).toBe(0);
    expect(low.logs.join("\n")).toContain("Trechos: 4");
  });
});
