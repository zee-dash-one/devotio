import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { runPeregrinoEvalCli, type CliDeps } from "./peregrino-eval-cli";
import { evaluateIdeas, formatIdeasReport, scoreIdeas, summarizeIdeas } from "./peregrino-eval-ideas";
import type { BibleBook } from "./peregrino-eval";
import { peregrinoApproachExamples } from "./peregrino-style";
import type { PeregrinoIdeas } from "./peregrino-ideas";

const ideas = peregrinoApproachExamples.slice(0, 4).map(example => example.idea);
const prayers = peregrinoApproachExamples.slice(0, 2).map(example => example.prayer);
const question = "Quem você imagina lendo este devocional: alguém em crise agora ou alguém que precisa de firmeza antes da crise?";
const good: PeregrinoIdeas = { ideas, prayers, question };
const modelAnswer = JSON.stringify(good);
const passages = [{ reference: "Salmos 46:1–3", scripture: "1 - Deus é o nosso refúgio" }, { reference: "João 15:1–5", scripture: "1 - Eu sou a videira" }];

describe("ideas score", () => {
  it("gives a high score to varied, doctrinal ideas of a good size", () => {
    const score = scoreIdeas(good);
    expect(score).toMatchObject({ ideas: 4, prayers: 2, christCentered: true, avoided: [] });
    expect(score.maxOverlap).toBeLessThan(0.4);
    expect(score.vocabulary.length).toBeGreaterThanOrEqual(3);
    expect(score.averageLength).toBeGreaterThan(200);
    expect(score.score).toBeGreaterThanOrEqual(90);
  });
  it("scores low ideas that repeat each other, skip Christ, use self-help words and are tiny", () => {
    const same = { title: "Energia do universo", explanation: "A abordagem explora a energia do universo e a jornada interior de quem busca positividade." };
    const poor = scoreIdeas({ ideas: [same, { ...same, title: "Outra energia" }, { ...same, title: "Mais energia" }], prayers: [same, same], question: "Qual?" });
    expect(poor.maxOverlap).toBeGreaterThan(0.6);
    expect(poor.christCentered).toBe(false);
    expect(poor.avoided).toEqual(expect.arrayContaining(["energia", "universo", "jornada"]));
    expect(poor.score).toBeLessThan(40);
  });
  it("rewards the right counts and a real question separately", () => {
    const base = scoreIdeas(good).score;
    expect(scoreIdeas({ ...good, question: "Qual foco?" }).score).toBe(base - 5);
    // Fewer ideas also carry less vocabulary, so the drop is at least the 20 points for the count.
    expect(scoreIdeas({ ...good, ideas: ideas.slice(0, 2) as never }).score).toBeLessThanOrEqual(base - 20);
  });
});

describe("ideas evaluation run", () => {
  const fake = (behaviour: (model: string) => string | Error) => (model: string) => async () => {
    const result = behaviour(model);
    if (result instanceof Error) throw result;
    return result;
  };
  it("runs one round per model and passage and scores each", async () => {
    let ticks = 0;
    const progress: number[] = [];
    const records = await evaluateIdeas({ models: ["a", "b"], passages, complete: fake(() => modelAnswer), now: () => (ticks += 1000), onProgress: (_record, done, total) => progress.push(done / total) });
    expect(records).toHaveLength(4);
    expect(records.every(record => record.calls === 1 && record.score && record.error === null)).toBe(true);
    expect(records[0]).toMatchObject({ model: "a", reference: "Salmos 46:1–3", ms: 1000 });
    expect(progress.at(-1)).toBe(1);
  });
  it("records a model that keeps failing and one that answers out of format, without stopping the run", async () => {
    const records = await evaluateIdeas({ models: ["quebrado", "torto", "bom"], passages: [passages[0]], complete: fake(model => model === "quebrado" ? new Error("sem rede") : model === "torto" ? "{ \"ideas\": [] }" : modelAnswer) });
    expect(records[0].error).toContain("Parou ao montar as ideias: chamada ao modelo. sem rede");
    expect(records[1].error).toContain("resposta fora do formato");
    expect(records[1].calls).toBe(2);
    expect(records[2].score?.score).toBeGreaterThanOrEqual(90);
  });
  it("summarizes the success rate and the usual problems and writes a report with every idea", async () => {
    const records = await evaluateIdeas({ models: ["quebrado", "bom"], passages, focus: "cansaço", complete: fake(model => model === "quebrado" ? new Error("sem rede") : modelAnswer) });
    const [broken, fine] = summarizeIdeas(records);
    expect(broken).toMatchObject({ model: "quebrado", succeeded: 0, successRate: 0 });
    expect(broken.topProblems[0].problem).toContain("sem rede");
    expect(fine).toMatchObject({ model: "bom", succeeded: 2, successRate: 1 });
    const report = formatIdeasReport(records, { startedAt: "2026-12-03 20:00", focus: "cansaço" });
    expect(report).toContain("# Avaliação do Peregrino: ideias");
    expect(report).toContain("enfoque: cansaço");
    expect(report).toMatch(/\| bom \| 2\/2 \(100%\) \|/);
    expect(report).toContain("### Salmos 46:1–3 · bom");
    expect(report).toContain("1. **A graça antes de qualquer mérito**");
    expect(report).toContain("Orações:");
    expect(report).toContain(`Pergunta: ${question}`);
    expect(report).toContain("Não concluiu:");
    expect(report).toContain("Ela não julga a teologia");
  });
});

const bible = JSON.parse(readFileSync(new URL("../../docs/bibles/ALM1911.json", import.meta.url), "utf8").replace(/^\uFEFF/, "")) as BibleBook[];
const key = "sk-or-v1-segredo-que-nao-pode-vazar-1234567890";
function cli(argv: string[], options: { env?: Record<string, string>; reply?: (call: number) => Response } = {}) {
  const logs: string[] = [];
  const files = new Map<string, string>();
  const sent: { models: string[]; messages: { content: string }[] }[] = [];
  const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return options.reply ? options.reply(sent.length) : new Response(JSON.stringify({ choices: [{ message: { content: modelAnswer } }] }), { status: 200 });
  });
  const deps: CliDeps = {
    argv, env: options.env ?? { OPENROUTER_API_KEY: key }, bible, fetch: fetchMock as unknown as typeof fetch, sleep: async () => {},
    now: () => new Date("2026-12-03T20:00:00Z"), write: (path, content) => { files.set(path, content); }, log: line => logs.push(line), error: line => logs.push(line),
  };
  return { run: () => runPeregrinoEvalCli(deps), logs, files, sent, fetchMock };
}

describe("peregrino:eval --ideas", () => {
  it("runs offline with --dry and writes the report and the data", async () => {
    const t = cli(["--ideas", "--dry", "--passages", "2", "--model", "m"], { env: {} });
    expect(await t.run()).toBe(0);
    expect(t.fetchMock).not.toHaveBeenCalled();
    expect(t.logs.join("\n")).toContain("modo mentor");
    expect(t.logs.join("\n")).toMatch(/m: 2\/2 concluídos · nota média \d+/);
    expect([...t.files.keys()]).toEqual([".peregrino-eval/ideias-2026-12-03-20-00.md", ".peregrino-eval/ideias-2026-12-03-20-00.json"]);
    expect(t.files.get(".peregrino-eval/ideias-2026-12-03-20-00.md")).toContain("# Avaliação do Peregrino: ideias");
    expect(JSON.parse(t.files.get(".peregrino-eval/ideias-2026-12-03-20-00.json")!)).toHaveLength(2);
  });
  it("sends one ideas request per passage, each model alone, with the key only in the header", async () => {
    const t = cli(["--ideas", "--passages", "2", "--model", "vendor/um", "--pause", "0"]);
    expect(await t.run()).toBe(0);
    expect(t.sent).toHaveLength(2);
    expect(t.sent.every(request => request.models.length === 1 && request.models[0] === "vendor/um")).toBe(true);
    expect((JSON.parse(t.sent[0].messages[1].content) as { modo: string }).modo).toBe("ideias");
    expect(t.logs.join("\n")).not.toContain(key);
    for (const content of t.files.values()) expect(content).not.toContain(key);
  });
  it("stops before any request without a key and shows the first-round prompt without one", async () => {
    const noKey = cli(["--ideas", "--passages", "1"], { env: {} });
    expect(await noKey.run()).toBe(1);
    expect(noKey.fetchMock).not.toHaveBeenCalled();
    const prompt = cli(["--ideas", "--show-prompt"], { env: {} });
    expect(await prompt.run()).toBe(0);
    const out = prompt.logs.join("\n");
    expect(out).toContain("Salmos 46:1–3 · ideias · primeira rodada");
    expect(out).toContain("nunca entrega o texto pronto");
    expect(out).toContain("Primeira rodada");
    expect(out).toContain("Não escreva a meditação nem a oração");
  });
  it("records a refused key as a failed round and still writes the report", async () => {
    const t = cli(["--ideas", "--passages", "1", "--model", "vendor/um", "--pause", "0"], { reply: () => new Response("{}", { status: 402 }) });
    expect(await t.run()).toBe(0);
    expect(t.logs.join("\n")).toContain("FALHOU");
    expect(t.logs.join("\n")).toContain("saldo ou limite");
    expect([...t.files.values()][0]).toContain("Não concluiu");
  });
  it("leaves the default text evaluation untouched without the flag", async () => {
    const t = cli(["--dry", "--passages", "1", "--fields", "prayer", "--model", "m"], { env: {} });
    expect(await t.run()).toBe(0);
    expect([...t.files.keys()][0]).toBe(".peregrino-eval/2026-12-03-20-00.md");
  });
});
