import { bibleQuote, canManageEditorial, canManageSystem, parsePeregrinoStage, peregrinoErrorMessage, PeregrinoCallError, peregrinoFallback, peregrinoRequestBody, peregrinoRetryableStatus, retryPeregrinoCall, peregrinoMissingKey, peregrinoRateLimit, peregrinoStageFailure, peregrinoStageMessages, peregrinoTargetSchema, peregrinoThinking, runPeregrinoPipeline, exploreRoundLimitMessage, ideasLimits, peregrinoExploreFailure, peregrinoExploreSchema, runPeregrinoExplore, peregrinoModel, type PeregrinoExploreInput, type BibleSelection, type PeregrinoField, type PeregrinoStage, type PeregrinoTarget } from "../../domain/index";
import { LocalDatabase, LocalError } from "./database.local";
import { isPeregrinoSimulated, simulatedPeregrino } from "./peregrino-simulated.local";

const attempts = new Map<string, number[]>();
/** Tests start each case with an empty ten-minute window. */
export function resetLocalPeregrinoLimits() { attempts.clear(); }

async function callModel(key: string, messages: { role: "system" | "user"; content: string }[]) {
  let response: Response;
  try {
    response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "Devotio" },
      body: JSON.stringify(peregrinoRequestBody(messages, { model: process.env.PEREGRINO_MODEL, temperature: 0.5 })),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new PeregrinoCallError("O Peregrino não respondeu a tempo. Tente novamente em instantes.", true);
  }
  if (!response.ok) throw new PeregrinoCallError(peregrinoErrorMessage(response.status), peregrinoRetryableStatus(response.status));
  const body = await response.json().catch(() => ({})) as { choices?: { message?: { content?: unknown } }[]; error?: { code?: number } };
  if (body.error) throw new PeregrinoCallError(peregrinoErrorMessage(typeof body.error.code === "number" ? body.error.code : 503), typeof body.error.code !== "number" || peregrinoRetryableStatus(body.error.code));
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new PeregrinoCallError("O Peregrino devolveu uma resposta inesperada. Tente novamente.", true);
  return content;
}

export async function suggestLocal(database: LocalDatabase, userId: string, input: { selection?: BibleSelection; date?: string; reflection?: string; prayerSuggestion?: string; focus?: string; target: PeregrinoTarget }) {
  const user = database.profile(userId);
  if (!canManageEditorial(user) && !canManageSystem(user)) throw new LocalError("Acesso exclusivo da gestão editorial.", 403);
  const now = Date.now();
  const recent = (attempts.get(userId) ?? []).filter(at => now - at < 600000);
  if (recent.length >= 10) throw new LocalError(peregrinoRateLimit, 429);
  recent.push(now);
  attempts.set(userId, recent);
  const key = database.openRouterKey();
  const simulated = isPeregrinoSimulated();
  if (!key && !simulated) throw new LocalError(peregrinoMissingKey);
  const callOnce = simulated ? simulatedPeregrino.call : (messages: { role: "system" | "user"; content: string }[]) => callModel(key, messages);
  const target = peregrinoTargetSchema.parse(input.target);
  let reference = "";
  let scripture = "";
  if (input.selection) {
    const chapter = database.chapter(input.selection.book, input.selection.chapter, input.selection.version);
    if (!chapter) throw new LocalError("Capítulo bíblico não encontrado.", 404);
    const quote = bibleQuote({ ...chapter, version: input.selection.version }, input.selection);
    reference = quote.reference;
    scripture = quote.text;
  } else if (input.date) {
    const row = database.get<{ data: string }>("SELECT data FROM devotionals WHERE date=?", input.date);
    if (!row) throw new LocalError("Devocional não encontrado.", 404);
    const day = JSON.parse(row.data) as { reference: string; scripture: string };
    reference = day.reference;
    scripture = day.scripture;
  } else throw new LocalError("Escolha o trecho bíblico antes de pedir auxílio.");
  const complete = (messages: { role: "system" | "user"; content: string }[]) => retryPeregrinoCall(() => callOnce(messages));
  return runPeregrinoPipeline(complete, { reference, scripture, focus: input.focus, target });
}

export async function stepLocal(database: LocalDatabase, userId: string, input: { selection?: BibleSelection; date?: string; focus?: string; field: PeregrinoField; stage: PeregrinoStage; text?: string; notes?: string }) {
  const user = database.profile(userId);
  if (!canManageEditorial(user) && !canManageSystem(user)) throw new LocalError("Acesso exclusivo da gestão editorial.", 403);
  if (input.stage === "draft") {
    const now = Date.now();
    const recent = (attempts.get(userId) ?? []).filter(at => now - at < 600000);
    if (recent.length >= 10) throw new LocalError(peregrinoRateLimit, 429);
    recent.push(now);
    attempts.set(userId, recent);
  }
  const key = database.openRouterKey();
  const simulated = isPeregrinoSimulated();
  if (!key && !simulated) throw new LocalError(peregrinoMissingKey);
  const callOnce = simulated ? simulatedPeregrino.call : (messages: { role: "system" | "user"; content: string }[]) => callModel(key, messages);
  let reference = "";
  let scripture = "";
  if (input.selection) {
    const chapter = database.chapter(input.selection.book, input.selection.chapter, input.selection.version);
    if (!chapter) throw new LocalError("Capítulo bíblico não encontrado.", 404);
    const quote = bibleQuote({ ...chapter, version: input.selection.version }, input.selection);
    reference = quote.reference;
    scripture = quote.text;
  } else if (input.date) {
    const row = database.get<{ data: string }>("SELECT data FROM devotionals WHERE date=?", input.date);
    if (!row) throw new LocalError("Devocional não encontrado.", 404);
    const day = JSON.parse(row.data) as { reference: string; scripture: string };
    reference = day.reference;
    scripture = day.scripture;
  } else throw new LocalError("Escolha o trecho bíblico antes de pedir auxílio.");
  const thinking = peregrinoThinking(input.stage, input.field);
  let raw = "";
  try {
    const messages = peregrinoStageMessages({ stage: input.stage, field: input.field, reference, scripture, focus: input.focus, text: input.text, notes: input.notes });
    raw = await retryPeregrinoCall(() => callOnce(messages));
  } catch (error) {
    const detail = error instanceof PeregrinoCallError ? error.message : "O Peregrino não respondeu a tempo. Tente novamente em instantes.";
    throw new LocalError(peregrinoStageFailure(input.stage, input.field, "call", detail), 502);
  }
  try {
    const parsed = parsePeregrinoStage(raw, input.field, input.stage);
    return { text: parsed.text, notes: parsed.notes ?? "", thinking };
  } catch (error) {
    const kept = peregrinoFallback(input.stage, input.field, input.text);
    if (kept) return { ...kept, thinking };
    const detail = error instanceof Error ? error.message : undefined;
    throw new LocalError(peregrinoStageFailure(input.stage, input.field, "answer", detail));
  }
}

/** One round of the mentor flow, with the same permission, limit and round cap as Convex. */
export async function exploreLocal(database: LocalDatabase, userId: string, rawInput: PeregrinoExploreInput) {
  const user = database.profile(userId);
  if (!canManageEditorial(user) && !canManageSystem(user)) throw new LocalError("Acesso exclusivo da gestão editorial.", 403);
  const input = peregrinoExploreSchema.parse(rawInput);
  if (input.rounds.length >= ideasLimits.rounds) throw new LocalError(exploreRoundLimitMessage, 429);
  const now = Date.now();
  const recent = (attempts.get(userId) ?? []).filter(at => now - at < 600000);
  if (recent.length >= 10) throw new LocalError(peregrinoRateLimit, 429);
  recent.push(now);
  attempts.set(userId, recent);
  const key = database.openRouterKey();
  const simulated = isPeregrinoSimulated();
  if (!key && !simulated) throw new LocalError(peregrinoMissingKey);
  const callOnce = simulated ? simulatedPeregrino.call : (messages: { role: "system" | "user"; content: string }[]) => callModel(key, messages);
  let reference = "";
  let scripture = "";
  if (input.selection) {
    const chapter = database.chapter(input.selection.book, input.selection.chapter, input.selection.version);
    if (!chapter) throw new LocalError("Capítulo bíblico não encontrado.", 404);
    const quote = bibleQuote({ ...chapter, version: input.selection.version }, input.selection);
    reference = quote.reference;
    scripture = quote.text;
  } else if (input.date) {
    const row = database.get<{ data: string }>("SELECT data FROM devotionals WHERE date=?", input.date);
    if (!row) throw new LocalError("Devocional não encontrado.", 404);
    const day = JSON.parse(row.data) as { reference: string; scripture: string };
    reference = day.reference;
    scripture = day.scripture;
  } else throw new LocalError("Escolha o trecho bíblico antes de pedir auxílio.");
  try {
    const result = await runPeregrinoExplore(messages => retryPeregrinoCall(() => callOnce(messages)), {
      reference, scripture, focus: input.focus, direction: input.direction, answer: input.answer, path: input.path, rounds: input.rounds,
    });
    return { ...result, model: simulated ? "simulado (sem rede)" : peregrinoModel };
  } catch (error) {
    throw new LocalError(error instanceof Error ? error.message : peregrinoExploreFailure("call"), 502);
  }
}
