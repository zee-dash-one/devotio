import { describe, expect, it } from "vitest";
import {
  PeregrinoCallError, normalizePeregrinoStage, parsePeregrinoStage, peregrinoErrorMessage, peregrinoFallback, peregrinoModel, peregrinoRequestBody,
  peregrinoSelection, peregrinoStageFailure, peregrinoStageMessages, peregrinoStageName, peregrinoStages, peregrinoStepSchema, peregrinoThinking,
  retryPeregrinoCall, runPeregrinoPipeline,
} from "./peregrino";

const context = { reference: "João 1:1", scripture: "1 - No princípio era o Verbo", focus: "cansaço" };
const reflection = "Nossa esperança não está em nós mesmos, mas em Cristo. Ele nos alcançou pela graça quando nada tínhamos a oferecer.";
const prayer = "Senhor, ensina-nos a confiar na tua graça. Amém.";
const sample = (field: string) => field === "prayer" ? prayer : reflection;
const bodyOf = (messages: { content: string }[]) => JSON.parse(messages[1].content) as { etapa: string; campo: string; guia: { voz: string }; exemplos?: unknown[]; tarefa: string; trecho: string };

describe("Peregrino prompts", () => {
  it("keeps the scripture as data and sends the guide and two examples to the writing stage", () => {
    const draft = bodyOf(peregrinoStageMessages({ stage: "draft", field: "reflection", ...context }));
    expect(draft.trecho).toContain("No princípio");
    expect(draft.guia.voz).toContain("nós");
    expect(draft.exemplos).toHaveLength(2);
    expect(draft.tarefa).toContain("sem copiar frases");
    expect(peregrinoStageMessages({ stage: "draft", field: "reflection", ...context })[0].content).toContain("reformados e conservadores");
  });
  it("reviews against the guide without examples and polishes with them", () => {
    const review = bodyOf(peregrinoStageMessages({ stage: "review", field: "reflection", ...context, text: reflection }));
    expect(review.exemplos).toBeUndefined();
    expect(review.tarefa).toContain("lista permitida");
    const polish = bodyOf(peregrinoStageMessages({ stage: "polish", field: "prayer", ...context, text: prayer }));
    expect(polish.exemplos).toHaveLength(2);
    expect(polish.tarefa).toContain("Amém");
  });
  it("no longer names a skill the model cannot read nor forbids the contrast the author uses", () => {
    const all = peregrinoStages.map(stage => peregrinoStageMessages({ stage, field: "reflection", ...context }).map(message => message.content).join("\n")).join("\n");
    expect(all).not.toContain("humanizar-posts-ptbr");
    expect(all).not.toMatch(/remova contraste|não-é-X-é-Y/i);
    expect(all).toContain("não é X, mas Y");
  });
  it("picks the same examples for the same passage", () => {
    const first = bodyOf(peregrinoStageMessages({ stage: "draft", field: "prayer", ...context })).exemplos;
    expect(bodyOf(peregrinoStageMessages({ stage: "draft", field: "prayer", ...context })).exemplos).toEqual(first);
  });
  it("names the stages in Portuguese", () => {
    expect(peregrinoStages).toEqual(["draft", "review", "polish"]);
    expect(peregrinoThinking("review", "reflection")).toBe("Revisando fontes e doutrina da meditação");
    expect(peregrinoThinking("polish", "prayer")).toBe("Dando o acabamento na oração");
    expect(peregrinoStageName("draft")).toBe("escrita");
    expect(peregrinoStageFailure("draft", "reflection", "call")).toBe("Parou na escrita da meditação: chamada ao modelo.");
    expect(peregrinoStageFailure("review", "prayer", "answer", "precisa terminar com Amém")).toBe("Parou na revisão da oração: resposta fora do formato. precisa terminar com Amém");
  });
  it("strips the quote label from the selection", () => {
    const selection = peregrinoSelection({ book: "ap", chapter: 22, first: 1, last: 5, version: "alm1911", reference: "rótulo", text: "trecho", versionName: "nome" } as never);
    expect(selection).toEqual({ book: "ap", chapter: 22, first: 1, last: 5, version: "alm1911" });
  });
});

describe("Peregrino request", () => {
  it("asks the Baidu free model first, falls back to the free router and requests JSON", () => {
    expect(peregrinoModel).toBe("baidu/ernie-5.5-flash-preview:free");
    const body = peregrinoRequestBody([{ role: "user", content: "x" }]);
    expect(body.models).toEqual(["baidu/ernie-5.5-flash-preview:free", "nvidia/nemotron-3.5-super-vl:free", "openrouter/free"]);
    expect(body.models.length).toBeLessThanOrEqual(3);
    expect(body.response_format).toEqual({ type: "json_object" });
    // Reasoning on made free models burn the whole budget and return an empty answer.
    expect(body.reasoning).toEqual({ enabled: false });
    expect(body.max_tokens).toBeGreaterThanOrEqual(3000);
  });
  it("lets the owner override the model and never repeats the fallback", () => {
    expect(peregrinoRequestBody([], { model: " vendor/model " }).models).toEqual(["vendor/model", "nvidia/nemotron-3.5-super-vl:free", "openrouter/free"]);
    expect(peregrinoRequestBody([], { model: "openrouter/free" }).models).toEqual(["openrouter/free", "nvidia/nemotron-3.5-super-vl:free"]);
    expect(peregrinoRequestBody([], { model: "   " }).models[0]).toBe(peregrinoModel);
  });
  it("accepts the old five stage names from an open tab and maps them to the three new ones", () => {
    expect(normalizePeregrinoStage("verify")).toBe("review");
    expect(normalizePeregrinoStage("critique")).toBe("review");
    expect(normalizePeregrinoStage("humanize")).toBe("polish");
    expect(normalizePeregrinoStage("revise")).toBe("polish");
    expect(normalizePeregrinoStage("draft")).toBe("draft");
    const parsed = peregrinoStepSchema.parse({ field: "prayer", stage: "humanize" });
    expect(parsed.stage).toBe("polish");
    expect(peregrinoStepSchema.safeParse({ field: "prayer", stage: "outra" }).success).toBe(false);
  });
});

describe("Peregrino pipeline", () => {
  it("runs three requests per text", async () => {
    const seen: string[] = [];
    const result = await runPeregrinoPipeline(async (messages) => {
      const body = bodyOf(messages);
      seen.push(`${body.campo}:${body.etapa}`);
      return JSON.stringify({ text: sample(body.campo), notes: body.etapa === "review" ? "sem citação extra" : "" });
    }, { ...context, target: "both" });
    expect(seen).toEqual(["reflection", "prayer"].flatMap(field => peregrinoStages.map(stage => `${field}:${stage}`)));
    expect(seen).toHaveLength(6);
    expect(result.reflection?.length).toBeLessThanOrEqual(500);
    expect(result.prayerSuggestion?.length).toBeLessThanOrEqual(250);
    expect(result.prayerSuggestion).toMatch(/Amém\.?$/);
    expect(result.model).toBe(peregrinoModel);
  });
  it("retries a stage once when the text is over the limit", async () => {
    let calls = 0;
    const result = await runPeregrinoPipeline(async () => {
      calls += 1;
      return JSON.stringify({ text: calls === 1 ? "x".repeat(501) : reflection });
    }, { reference: "João 1:1", scripture: "1 - No princípio", target: "reflection" });
    expect(calls).toBe(4);
    expect(result.reflection).toBe(reflection);
  });
  it("sends the correction back to the model when the checks fail", async () => {
    const notes: string[] = [];
    let calls = 0;
    await runPeregrinoPipeline(async (messages) => {
      calls += 1;
      notes.push(JSON.parse(messages[1].content).notas ?? "");
      return JSON.stringify({ text: calls === 1 ? "Você precisa confiar em Deus." : reflection });
    }, { reference: "João 1:1", scripture: "1 - No princípio", target: "reflection" });
    expect(notes[1]).toContain("não trate o leitor por você");
  });
  it("keeps the written text when the review or polish stage keeps failing the checks", async () => {
    const result = await runPeregrinoPipeline(async (messages) => {
      const body = bodyOf(messages);
      return JSON.stringify({ text: body.etapa === "draft" ? reflection : "Você, leitor, merece sucesso e prosperidade." });
    }, { ...context, target: "reflection" });
    expect(result.reflection).toBe(reflection);
  });
  it("accepts a plain answer when the model skips the JSON", () => {
    expect(parsePeregrinoStage(reflection, "reflection", "draft").text).toBe(reflection);
  });
  it("accepts the prayer under the key the model prefers", () => {
    expect(parsePeregrinoStage(JSON.stringify({ prayerSuggestion: prayer }), "prayer", "polish").text).toBe(prayer);
    expect(parsePeregrinoStage(JSON.stringify({ prayer }), "prayer", "polish").text).toBe(prayer);
  });
  it("requires the final prayer to end with Amém but not the earlier stages", () => {
    expect(() => parsePeregrinoStage("Senhor, ensina-nos a confiar.", "prayer", "polish")).toThrow("Amém");
    expect(parsePeregrinoStage("Senhor, ensina-nos a confiar.", "prayer", "draft").text).toContain("Senhor");
  });
  it("caps the notes so the next stage request stays valid", () => {
    expect(parsePeregrinoStage(JSON.stringify({ text: reflection, notes: "n".repeat(3000) }), "reflection", "review").notes?.length).toBe(1000);
  });
  it("names the stage when the model call fails", async () => {
    await expect(runPeregrinoPipeline(async () => { throw new Error("tempo esgotado"); }, { reference: "João 1:1", scripture: "1 - No princípio", target: "reflection" })).rejects.toThrow("Parou na escrita da meditação: chamada ao modelo.");
  });
});

describe("Peregrino fallbacks and retries", () => {
  it("only falls back after the writing stage, within the limit and the checks", () => {
    expect(peregrinoFallback("draft", "reflection", reflection)).toBeUndefined();
    expect(peregrinoFallback("review", "reflection", reflection)?.text).toBe(reflection);
    expect(peregrinoFallback("polish", "prayer", "Senhor, ouve.")).toBeUndefined();
    expect(peregrinoFallback("polish", "prayer", prayer)?.text).toBe(prayer);
    expect(peregrinoFallback("review", "reflection", "Você precisa confiar.")).toBeUndefined();
    expect(peregrinoFallback("review", "reflection", "x".repeat(501))).toBeUndefined();
    expect(peregrinoFallback("review", "reflection", "  ")).toBeUndefined();
  });
  it("retries transient model failures but not refused keys", async () => {
    let calls = 0;
    expect(await retryPeregrinoCall(async () => { calls += 1; if (calls < 2) throw new PeregrinoCallError("muitas solicitações", true); return "ok"; }, 2, 0)).toBe("ok");
    let refused = 0;
    await expect(retryPeregrinoCall(async () => { refused += 1; throw new PeregrinoCallError("chave recusada", false); }, 2, 0)).rejects.toThrow("chave recusada");
    expect(refused).toBe(1);
  });
  it("maps provider statuses to Portuguese", () => {
    expect(peregrinoErrorMessage(401)).toMatch(/chave/);
    expect(peregrinoErrorMessage(402)).toMatch(/saldo ou limite/);
    expect(peregrinoErrorMessage(429)).toMatch(/muitas/);
    expect(peregrinoErrorMessage(503)).toMatch(/não respondeu/);
  });
});
