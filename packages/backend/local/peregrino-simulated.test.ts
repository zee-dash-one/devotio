import { afterEach, describe, expect, it, vi } from "vitest";
import { PeregrinoCallError, exploreRoundLimitMessage, parsePeregrinoIdeas, parsePeregrinoStage, peregrinoExploreMessages, peregrinoStageMessages, peregrinoStages, summarizeRound, type PeregrinoField, type PeregrinoStage } from "../../domain/index";
import { LocalDatabase } from "./database.local";
import { isPeregrinoSimulated, SimulatedPeregrino } from "./peregrino-simulated.local";
import { exploreLocal, resetLocalPeregrinoLimits, stepLocal, suggestLocal } from "./peregrino.local";

const fixed = Date.parse("2026-10-06T12:00:00Z");
const stores: LocalDatabase[] = [];
afterEach(() => { resetLocalPeregrinoLimits(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); stores.splice(0).forEach(db => db.close()); });

function messages(stage: PeregrinoStage, field: PeregrinoField, focus?: string, reference = "Salmos 46:1–3") {
  return peregrinoStageMessages({ stage, field, reference, scripture: "1 - Deus é o nosso refúgio", focus, text: "texto anterior" });
}
function setup() {
  const db = new LocalDatabase(":memory:", undefined, () => fixed);
  stores.push(db);
  const editor = db.profile("ester");
  db.command(editor, { action: "publish", input: { date: "2026-10-04", reference: "Salmos 23:1", translation: "AA", scripture: "1 - O Senhor é o meu pastor", reflection: "Reflexão de teste", prayerSuggestion: "Oração de teste", credit: "Teste", licenseEvidence: "Fixture de teste", reviewedBy: "Ester", reason: "Verificação", publishedAt: fixed - 1 } } as never);
  return { db, editor };
}
const stepInput = (field: PeregrinoField, stage: PeregrinoStage, focus?: string) => ({ date: "2026-10-04", field, stage, focus });

describe("simulated model", () => {
  it("is on only when PEREGRINO_SIMULATED is exactly 1", () => {
    expect(isPeregrinoSimulated({ PEREGRINO_SIMULATED: "1" })).toBe(true);
    for (const value of [undefined, "", "0", "true", "yes"]) expect(isPeregrinoSimulated({ PEREGRINO_SIMULATED: value })).toBe(false);
  });

  it("answers every stage and text in a way the real parser and checks accept", async () => {
    const model = new SimulatedPeregrino(async () => {});
    for (const reference of ["Salmos 46:1–3", "João 15:1–5", "Hebreus 12:1–2", "Tiago 1:2–4"]) {
      for (const field of ["reflection", "prayer"] as const) {
        for (const stage of peregrinoStages) {
          const raw = await model.call(messages(stage, field, undefined, reference));
          expect(() => parsePeregrinoStage(raw, field, stage), `${reference} ${field} ${stage}`).not.toThrow();
        }
      }
    }
    expect(await model.call(messages("draft", "reflection"))).toBe(await model.call(messages("draft", "reflection")));
  });

  it("falhar:N fails the next N calls with a call error that is not retried, then answers", async () => {
    const model = new SimulatedPeregrino(async () => {});
    const focus = "falhar:2";
    for (const remaining of [1, 0]) {
      const failure = await model.call(messages("draft", "reflection", focus)).then(() => null, (error: unknown) => error as PeregrinoCallError);
      expect(failure).toBeInstanceOf(PeregrinoCallError);
      expect(failure!.message).toContain(`Falha simulada (${remaining} restantes)`);
      expect(failure!.retryable).toBe(false);
    }
    const raw = await model.call(messages("draft", "reflection", focus));
    expect(() => parsePeregrinoStage(raw, "reflection", "draft")).not.toThrow();
  });

  it("starts the markers over after a finished run and keeps each text apart", async () => {
    const model = new SimulatedPeregrino(async () => {});
    const focus = "falhar:1";
    await expect(model.call(messages("draft", "reflection", focus))).rejects.toThrow("Falha simulada");
    await model.call(messages("draft", "reflection", focus));
    await model.call(messages("review", "reflection", focus));
    await model.call(messages("polish", "reflection", focus));
    await expect(model.call(messages("draft", "reflection", focus))).rejects.toThrow("Falha simulada");
    await expect(model.call(messages("draft", "prayer", focus))).rejects.toThrow("Falha simulada");
  });

  it("formato:N answers with text that breaks the rules, so the real checks have to catch it", async () => {
    const model = new SimulatedPeregrino(async () => {});
    for (let i = 0; i < 2; i += 1) {
      const raw = await model.call(messages("draft", "reflection", "formato:2"));
      expect(() => parsePeregrinoStage(raw, "reflection", "draft")).toThrow();
    }
    const clean = await model.call(messages("draft", "reflection", "formato:2"));
    expect(() => parsePeregrinoStage(clean, "reflection", "draft")).not.toThrow();
  });

  it("lento:MS waits for the requested time, never more than five seconds, and only when asked", async () => {
    const waits: number[] = [];
    const model = new SimulatedPeregrino(async ms => { waits.push(ms); });
    await model.call(messages("draft", "prayer", "lento:1500"));
    await model.call(messages("draft", "prayer", "lento:90000 outro"));
    await model.call(messages("draft", "prayer"));
    expect(waits).toEqual([1500, 5000]);
  });
});

describe("Peregrino on the local server", () => {
  it("works with no key and no network when simulated, through the real step", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { db, editor } = setup();
    expect(db.query(editor, { query: "peregrinoStatus" })).toEqual({ configured: true, model: "simulado (sem rede)" });
    expect(db.query(db.profile("hil"), { query: "peregrinoKeyStatus" })).toEqual({ configured: false });
    const draft = await stepLocal(db, "ester", stepInput("reflection", "draft"));
    expect(draft.thinking).toBe("Escrevendo a meditação");
    expect(draft.text.length).toBeGreaterThan(200);
    const review = await stepLocal(db, "ester", { ...stepInput("reflection", "review"), text: draft.text });
    const polish = await stepLocal(db, "ester", { ...stepInput("reflection", "polish"), text: review.text });
    expect(polish.text).toBe(draft.text);
    const prayer = await stepLocal(db, "ester", stepInput("prayer", "draft"));
    expect(prayer.text).toMatch(/^(Senhor|Pai),.*Amém\.$/s);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows the real failure message and recovers when the markers run out", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    const focus = "falhar:1 teste-um";
    await expect(stepLocal(db, "hil", stepInput("reflection", "draft", focus))).rejects.toThrow("Parou na escrita da meditação: chamada ao modelo. Falha simulada (0 restantes).");
    const recovered = await stepLocal(db, "hil", stepInput("reflection", "draft", focus));
    expect(recovered.text.length).toBeGreaterThan(200);
  });

  it("reports a broken answer as out of format at the writing stage", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    await expect(stepLocal(db, "hil", stepInput("reflection", "draft", "formato:1 teste-dois"))).rejects.toThrow("resposta fora do formato");
  });

  it("keeps a later stage's text when its answer breaks the rules, as the real fallback does", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    const kept = "Nossa esperança está em Cristo, não em nós mesmos. Ele nos alcançou pela graça.";
    const result = await stepLocal(db, "hil", { ...stepInput("reflection", "review", "formato:1 teste-tres"), text: kept });
    expect(result.text).toBe(kept);
    expect(result.notes).toContain("mantida");
  });

  it("runs the whole request for both texts without a key", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    const result = await suggestLocal(db, "hil", { date: "2026-10-04", target: "both" });
    expect(result.reflection?.length).toBeGreaterThan(200);
    expect(result.prayerSuggestion).toMatch(/Amém\.$/);
  });

  it("changes nothing without the variable: no key still means not configured", async () => {
    const { db, editor } = setup();
    expect(db.query(editor, { query: "peregrinoStatus" })).toMatchObject({ configured: false, model: "baidu/ernie-5.5-flash-preview:free" });
    await expect(stepLocal(db, "ester", stepInput("reflection", "draft"))).rejects.toThrow("ainda não foi configurado");
    await expect(suggestLocal(db, "hil", { date: "2026-10-04", target: "prayer" })).rejects.toThrow("ainda não foi configurado");
  });

  it("still asks the editorial permission in simulated mode", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    await expect(stepLocal(db, "marina", stepInput("reflection", "draft"))).rejects.toThrow("Acesso exclusivo");
    expect(() => db.query(db.profile("marina"), { query: "peregrinoStatus" })).toThrow("Acesso exclusivo");
  });
});

const ideaMessages = (focus?: string, extra: { rounds?: ReturnType<typeof summarizeRound>[]; direction?: "broaden" | "narrow" | "redirect" } = {}) =>
  peregrinoExploreMessages({ reference: "Salmos 46:1–3", scripture: "1 - Deus é o nosso refúgio", focus, rounds: extra.rounds ?? [], direction: extra.direction });

describe("simulated model, ideas mode", () => {
  it("answers every round and direction in a way the real reader accepts, with new ideas each round", async () => {
    const model = new SimulatedPeregrino(async () => {});
    const seen = new Set<string>();
    let rounds: ReturnType<typeof summarizeRound>[] = [];
    for (const direction of [undefined, "broaden", "narrow", "redirect", "broaden"] as const) {
      const parsed = parsePeregrinoIdeas(await model.call(ideaMessages(undefined, { rounds, direction })));
      expect(parsed.ideas.length).toBeGreaterThanOrEqual(3);
      expect(parsed.prayers).toHaveLength(2);
      seen.add(parsed.ideas[0].title);
      rounds = [...rounds, summarizeRound(parsed, { direction })];
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  it("falhar:N and formato:N work in the ideas mode, counted once per Enfoque text", async () => {
    const model = new SimulatedPeregrino(async () => {});
    await expect(model.call(ideaMessages("falhar:1 ideias"))).rejects.toThrow("Falha simulada (0 restantes)");
    const afterFailure = await model.call(ideaMessages("falhar:1 ideias"));
    expect(() => parsePeregrinoIdeas(afterFailure)).not.toThrow();
    const broken = await model.call(ideaMessages("formato:1 ideias"));
    expect(() => parsePeregrinoIdeas(broken)).toThrow();
    const clean = await model.call(ideaMessages("formato:1 ideias"));
    expect(() => parsePeregrinoIdeas(clean)).not.toThrow();
    // After a success the counters stay spent for the same Enfoque text.
    await expect(model.call(ideaMessages("falhar:1 ideias"))).resolves.toBeTruthy();
  });

  it("lento:MS waits in the ideas mode too", async () => {
    const waits: number[] = [];
    await new SimulatedPeregrino(async ms => { waits.push(ms); }).call(ideaMessages("lento:700"));
    expect(waits).toEqual([700]);
  });
});

const exploreInput = { date: "2026-10-04", rounds: [] as ReturnType<typeof summarizeRound>[] };

describe("exploreLocal on the local server", () => {
  it("returns ideas, two prayer ideas and a question with no key and no network when simulated", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { db } = setup();
    const result = await exploreLocal(db, "hil", exploreInput);
    expect(result.ideas.length).toBeGreaterThanOrEqual(3);
    expect(result.ideas.length).toBeLessThanOrEqual(5);
    expect(result.prayers).toHaveLength(2);
    expect(result.question).toMatch(/\?$/);
    expect(result.model).toBe("simulado (sem rede)");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("changes nothing without the variable: no key still means not configured", async () => {
    const { db } = setup();
    await expect(exploreLocal(db, "hil", exploreInput)).rejects.toThrow("ainda não foi configurado");
  });

  it("builds the next round from the answer, the direction and the chosen path", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    const first = await exploreLocal(db, "hil", exploreInput);
    const second = await exploreLocal(db, "hil", { ...exploreInput, rounds: [summarizeRound(first, { text: "para quem está em crise", direction: "narrow" })], direction: "narrow", answer: "para quem está em crise", path: first.ideas[0].title });
    expect(second.ideas.map(idea => idea.title)).not.toEqual(first.ideas.map(idea => idea.title));
    expect(second.ideas).toHaveLength(3);
  });

  it("refuses a sixth round, an oversized answer and anyone without editorial access", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    const round = summarizeRound(await exploreLocal(db, "hil", exploreInput));
    await expect(exploreLocal(db, "hil", { ...exploreInput, rounds: Array(5).fill(round) })).rejects.toThrow(exploreRoundLimitMessage);
    await expect(exploreLocal(db, "hil", { ...exploreInput, answer: "x".repeat(401) })).rejects.toThrow();
    await expect(exploreLocal(db, "marina", exploreInput)).rejects.toThrow("Acesso exclusivo");
    await expect(exploreLocal(db, "hil", { rounds: [] })).rejects.toThrow("Escolha o trecho");
  });

  it("retries once inside the round and names the problem when two answers in a row are refused", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    const recovered = await exploreLocal(db, "hil", { ...exploreInput, focus: "falhar:1 rodada-um" });
    expect(recovered.ideas.length).toBeGreaterThanOrEqual(3);
    await expect(exploreLocal(db, "hil", { ...exploreInput, focus: "falhar:2 rodada-dois" })).rejects.toThrow("Parou ao montar as ideias: chamada ao modelo. Falha simulada");
    const afterwards = await exploreLocal(db, "hil", { ...exploreInput, focus: "falhar:2 rodada-dois" });
    expect(afterwards.prayers).toHaveLength(2);
    const fixed = await exploreLocal(db, "hil", { ...exploreInput, focus: "formato:1 rodada-tres" });
    expect(fixed.question).toMatch(/\?$/);
    await expect(exploreLocal(db, "hil", { ...exploreInput, focus: "formato:2 rodada-quatro" })).rejects.toThrow("Parou ao montar as ideias: resposta fora do formato");
  });

  it("limits a person to ten requests in ten minutes, like Convex", async () => {
    vi.stubEnv("PEREGRINO_SIMULATED", "1");
    const { db } = setup();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 3 * 3600_000);
    try {
      for (let i = 0; i < 10; i += 1) await exploreLocal(db, "ester", { ...exploreInput, focus: `limite ${i}` });
      await expect(exploreLocal(db, "ester", exploreInput)).rejects.toThrow("muitas vezes");
    } finally { vi.useRealTimers(); }
  });
});
