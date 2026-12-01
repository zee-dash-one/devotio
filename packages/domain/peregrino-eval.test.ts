import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PeregrinoCallError } from "./peregrino";
import { copyRatio, defaultPassages, evaluate, formatReport, resolvePassage, scoreText, summarize, type BibleBook } from "./peregrino-eval";
import { peregrinoExamples } from "./peregrino-style";

const original = "A pressa do mundo nos convence de que a paz depende de nós. A Escritura, porém, não nos chama a controlar o amanhã, mas a descansar na providência de Deus. Quando tudo ao redor treme, nossa segurança está em Cristo, que governa a história com graça e fidelidade. Por isso, podemos entregar nossas ansiedades ao Pai e caminhar com confiança, sabendo que a paz que o mundo promete e não entrega nos é dada gratuitamente por aquele que venceu o mundo.";
const prayer = "Senhor, ensina-nos a descansar na tua providência. Guarda nosso coração da pressa e firma nossa confiança em Cristo. Amém.";
const books: BibleBook[] = [{ abbrev: "Sl", name: "Salmos", chapters: [["um", "dois"], ["a", "b", "c"]] }, { abbrev: "1Pe", name: "1 Pedro", chapters: [["x", "y"]] }];

describe("text score", () => {
  it("gives a high score to an original text in the owner's voice", () => {
    const reflection = scoreText("reflection", original);
    expect(reflection.problem).toBeNull();
    expect(reflection.contrast).toBe(true);
    expect(reflection.vocabulary).toEqual(expect.arrayContaining(["providência", "graça"]));
    expect(reflection.copyRatio).toBeLessThan(0.3);
    expect(reflection.inTargetBand).toBe(true);
    expect(reflection.score).toBeGreaterThanOrEqual(90);
    const praying = scoreText("prayer", prayer);
    expect(praying).toMatchObject({ opensWithInvocation: true, endsWithAmen: true, problem: null });
    expect(praying.score).toBeGreaterThanOrEqual(90);
  });
  it("scores a text that breaks the rules low and says why", () => {
    const bad = scoreText("reflection", `Você merece usar a energia do universo na sua jornada 🙏 ${"x".repeat(520)}`);
    expect(bad.withinLimit).toBe(false);
    expect(bad.problem).toBeTruthy();
    expect(bad.avoided).toEqual(expect.arrayContaining(["energia", "universo", "jornada"]));
    expect(bad.score).toBeLessThan(30);
    expect(scoreText("prayer", "Obrigado por tudo.").score).toBeLessThan(60);
  });
  it("catches a text copied from an approved example", () => {
    for (const example of peregrinoExamples) {
      expect(copyRatio("reflection", example.reflection)).toBe(1);
      expect(copyRatio("prayer", example.prayer)).toBe(1);
    }
    expect(copyRatio("reflection", original)).toBeLessThan(0.1);
    expect(copyRatio("reflection", "curto")).toBe(0);
    expect(scoreText("reflection", peregrinoExamples[0].reflection).copyRatio).toBe(1);
  });
});

describe("passages", () => {
  it("builds the scripture string the server sends and the reference", () => {
    expect(resolvePassage(books, { book: "salmos", chapter: 2, first: 2, last: 3 })).toEqual({ reference: "Salmos 2:2–3", scripture: "2 - b\n3 - c" });
    expect(resolvePassage(books, { book: "1 Pedro", chapter: 1, first: 1, last: 1 })).toEqual({ reference: "1 Pedro 1:1", scripture: "1 - x" });
    expect(resolvePassage(books, { book: "Sl", chapter: 1, first: 1, last: 2 }).reference).toBe("Salmos 1:1–2");
  });
  it("fails loudly on a book, chapter or verse that does not exist", () => {
    expect(() => resolvePassage(books, { book: "Atlantis", chapter: 1, first: 1, last: 1 })).toThrow("Livro não encontrado");
    expect(() => resolvePassage(books, { book: "Salmos", chapter: 9, first: 1, last: 1 })).toThrow("Capítulo não encontrado");
    expect(() => resolvePassage(books, { book: "Salmos", chapter: 1, first: 1, last: 5 })).toThrow("Versículo não encontrado");
  });
  it("every default passage exists in the repository Bible and is short enough for a prompt", () => {
    const real = JSON.parse(readFileSync(new URL("../../docs/bibles/ALM1911.json", import.meta.url), "utf8").replace(/^\uFEFF/, "")) as BibleBook[];
    expect(defaultPassages.length).toBeGreaterThanOrEqual(6);
    for (const spec of defaultPassages) {
      const passage = resolvePassage(real, spec);
      expect(passage.scripture.length, passage.reference).toBeGreaterThan(40);
      expect(passage.scripture.length, passage.reference).toBeLessThan(900);
    }
    const examples = new Set(peregrinoExamples.map(example => example.reference));
    for (const spec of defaultPassages) expect(examples.has(resolvePassage(real, spec).reference)).toBe(false);
  });
});

const passages = [{ reference: "Salmos 46:1–3", scripture: "1 - Deus é o nosso refúgio" }, { reference: "João 15:1–5", scripture: "1 - Eu sou a videira" }];
const fakeModel = (behaviour: (model: string, stage: string) => string | Error) => (model: string) => async (messages: { content: string }[]) => {
  const stage = (JSON.parse(messages[1].content) as { etapa: string; campo: string }).etapa;
  const field = (JSON.parse(messages[1].content) as { campo: string }).campo;
  const result = behaviour(model, stage);
  if (result instanceof Error) throw result;
  return JSON.stringify({ text: result === "ok" ? (field === "prayer" ? prayer : original) : result, notes: "" });
};

describe("evaluation run", () => {
  it("runs three requests per text for every model and passage and scores them", async () => {
    let ticks = 0;
    const progress: number[] = [];
    const records = await evaluate({
      models: ["modelo-a", "modelo-b"], passages, fields: ["reflection", "prayer"],
      complete: fakeModel(() => "ok"), now: () => (ticks += 1000), onProgress: (_record, done, total) => progress.push(done / total),
    });
    expect(records).toHaveLength(2 * 2 * 2);
    expect(records.every(record => record.calls === 3 && record.score && record.error === null)).toBe(true);
    expect(records[0]).toMatchObject({ model: "modelo-a", reference: "Salmos 46:1–3", field: "reflection", ms: 1000 });
    expect(progress.at(-1)).toBe(1);
    expect(progress).toHaveLength(8);
  });
  it("records a model that keeps failing without stopping the run", async () => {
    const records = await evaluate({
      models: ["quebrado", "bom"], passages: [passages[0]], fields: ["reflection"],
      complete: fakeModel(model => model === "quebrado" ? new PeregrinoCallError("O Peregrino está com muitas solicitações agora.", true) : "ok"),
    });
    expect(records[0]).toMatchObject({ model: "quebrado", text: null, score: null });
    expect(records[0].error).toContain("Parou na escrita da meditação");
    expect(records[0].error).toContain("muitas solicitações");
    expect(records[1].score?.score).toBeGreaterThanOrEqual(90);
  });
  it("summarizes the success rate, the average score and the usual problems per model", async () => {
    const records = await evaluate({
      models: ["quebrado", "bom"], passages, fields: ["reflection", "prayer"],
      complete: fakeModel(model => model === "quebrado" ? new Error("sem rede") : "ok"),
    });
    const [broken, good] = summarize(records);
    expect(broken).toMatchObject({ model: "quebrado", runs: 4, succeeded: 0, successRate: 0 });
    expect(broken.topProblems[0].problem).toContain("sem rede");
    expect(good).toMatchObject({ model: "bom", runs: 4, succeeded: 4, successRate: 1, averageCalls: 3 });
    expect(good.averageScore).toBeGreaterThanOrEqual(90);
    expect(good.topProblems).toEqual([]);
  });
  it("writes a report with the table and every text", async () => {
    const records = await evaluate({ models: ["bom"], passages: [passages[0]], fields: ["reflection", "prayer"], complete: fakeModel(() => "ok") });
    const report = formatReport(records, { startedAt: "2026-11-30 20:00", focus: "cansaço" });
    expect(report).toContain("# Avaliação do Peregrino");
    expect(report).toContain("enfoque: cansaço");
    expect(report).toMatch(/\| bom \| 2\/2 \(100%\) \|/);
    expect(report).toContain("### Salmos 46:1–3 · meditação · bom");
    expect(report).toContain("> Senhor, ensina-nos a descansar");
    expect(report).toContain("leia os textos abaixo");
  });
});
