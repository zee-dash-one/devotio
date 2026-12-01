import { afterEach, describe, expect, it, vi } from "vitest";
import { PeregrinoCallError, parsePeregrinoStage, peregrinoStageMessages, peregrinoStages, type PeregrinoField, type PeregrinoStage } from "../../domain/index";
import { LocalDatabase } from "./database.local";
import { isPeregrinoSimulated, SimulatedPeregrino } from "./peregrino-simulated.local";
import { stepLocal, suggestLocal } from "./peregrino.local";

const fixed = Date.parse("2026-10-06T12:00:00Z");
const stores: LocalDatabase[] = [];
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); stores.splice(0).forEach(db => db.close()); });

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
