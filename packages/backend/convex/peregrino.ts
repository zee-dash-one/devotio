import { ConvexError, v } from "convex/values";
import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import type { ComponentApi } from "@convex-dev/rate-limiter/_generated/component.js";
import { componentsGeneric, makeFunctionReference } from "convex/server";
import {
  openRouterKeySchema, parsePeregrinoStage, peregrinoErrorMessage, PeregrinoCallError, normalizePeregrinoStage, peregrinoFallback, peregrinoRequestBody, peregrinoRetryableStatus, retryPeregrinoCall, peregrinoMissingKey, peregrinoModel, peregrinoRateLimit, peregrinoStageFailure, peregrinoStageMessages, peregrinoTargetSchema, peregrinoThinking, runPeregrinoPipeline,
  exploreRoundLimitMessage, ideasLimits, peregrinoExploreFailure, peregrinoExploreSchema, runPeregrinoExplore, validationMessage,
} from "domain/core";
import { action, internalMutation, internalQuery, mutation, query, env } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./server";
import { findUser } from "./access";
import { editorialScripture } from "./scriptures";
import { scriptureSelectionValidator } from "./scriptureValidators";

const components = componentsGeneric() as unknown as { rateLimiter: ComponentApi };
const limiter = new RateLimiter(components.rateLimiter, {
  peregrino: { kind: "token bucket", rate: 10, period: 10 * MINUTE, capacity: 10 },
});

async function requireWriter(ctx: QueryCtx) {
  const user = await findUser(ctx);
  if (user.superuser !== true && user.editorial !== true) throw new ConvexError("Acesso exclusivo da gestão editorial.");
  return user;
}
async function requireSystem(ctx: QueryCtx) {
  const user = await findUser(ctx);
  if (user.superuser !== true) throw new ConvexError("Acesso exclusivo de superusuários.");
  return user;
}
function encode(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}
function decode(value: string) {
  const text = atob(value);
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}
async function masterKey() {
  if (!env.INTEGRATION_ENCRYPTION_KEY) throw new ConvexError("A configuração de segurança do servidor está incompleta. Procure o responsável pelo piloto.");
  const raw = decode(env.INTEGRATION_ENCRYPTION_KEY);
  if (raw.length !== 32) throw new ConvexError("A configuração de segurança do servidor está incompleta. Procure o responsável pelo piloto.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await masterKey(), new TextEncoder().encode(value));
  return { ciphertext: encode(new Uint8Array(cipher)), iv: encode(iv) };
}
async function open(ciphertext: string, iv: string) {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv) }, await masterKey(), decode(ciphertext));
  return new TextDecoder().decode(plain);
}

export const keyStatus = query({
  args: {},
  returns: v.object({ configured: v.boolean() }),
  handler: async (ctx) => {
    await requireSystem(ctx);
    const row = await ctx.db.query("integrationSecrets").withIndex("by_provider", (q) => q.eq("provider", "openrouter")).unique();
    return { configured: !!row };
  },
});
export const status = query({
  args: {},
  returns: v.object({ configured: v.boolean(), model: v.string() }),
  handler: async (ctx) => {
    await requireWriter(ctx);
    const row = await ctx.db.query("integrationSecrets").withIndex("by_provider", (q) => q.eq("provider", "openrouter")).unique();
    return { configured: !!row, model: peregrinoModel };
  },
});
export const setKey = mutation({
  args: { key: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await requireSystem(ctx);
    const key = openRouterKeySchema.parse(args.key);
    const sealed = await seal(key);
    const current = await ctx.db.query("integrationSecrets").withIndex("by_provider", (q) => q.eq("provider", "openrouter")).unique();
    const value = { provider: "openrouter" as const, ...sealed, updatedAt: Date.now(), updatedBy: actor._id };
    if (current) await ctx.db.replace(current._id, value);
    else await ctx.db.insert("integrationSecrets", value);
    return null;
  },
});
export const clearKey = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await requireSystem(ctx);
    const current = await ctx.db.query("integrationSecrets").withIndex("by_provider", (q) => q.eq("provider", "openrouter")).unique();
    if (current) await ctx.db.delete(current._id);
    return null;
  },
});
export const consume = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx: MutationCtx) => {
    const user = await requireWriter(ctx);
    const result = await limiter.limit(ctx, "peregrino", { key: user._id });
    if (!result.ok) throw new ConvexError(peregrinoRateLimit);
    return null;
  },
});
export const prepare = internalQuery({
  args: {
    selection: v.optional(scriptureSelectionValidator),
    date: v.optional(v.string()),
    reflection: v.optional(v.string()),
    prayerSuggestion: v.optional(v.string()),
    focus: v.optional(v.string()),
    target: v.union(v.literal("both"), v.literal("reflection"), v.literal("prayer")),
  },
  returns: v.object({
    reference: v.string(), scripture: v.string(), reflection: v.optional(v.string()), prayerSuggestion: v.optional(v.string()), focus: v.optional(v.string()), target: v.string(), ciphertext: v.string(), iv: v.string(),
  }),
  handler: async (ctx, args) => {
    await requireWriter(ctx);
    const secret = await ctx.db.query("integrationSecrets").withIndex("by_provider", (q) => q.eq("provider", "openrouter")).unique();
    if (!secret) throw new ConvexError(peregrinoMissingKey);
    let reference = "";
    let scripture = "";
    if (args.selection) {
      const quote = editorialScripture(args.selection);
      reference = quote.reference;
      scripture = quote.text;
    } else if (args.date) {
      const day = await ctx.db.query("devotionals").withIndex("by_date", (q) => q.eq("date", args.date!)).unique();
      if (!day) throw new ConvexError("Devocional não encontrado.");
      reference = day.reference;
      scripture = day.scripture;
    } else throw new ConvexError("Escolha o trecho bíblico antes de pedir auxílio.");
    return { reference, scripture, reflection: args.reflection, prayerSuggestion: args.prayerSuggestion, focus: args.focus, target: args.target, ciphertext: secret.ciphertext, iv: secret.iv };
  },
});

async function complete(key: string, messages: { role: "system" | "user"; content: string }[]) {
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

export const suggest = action({
  args: {
    selection: v.optional(scriptureSelectionValidator),
    date: v.optional(v.string()),
    reflection: v.optional(v.string()),
    prayerSuggestion: v.optional(v.string()),
    focus: v.optional(v.string()),
    target: v.union(v.literal("both"), v.literal("reflection"), v.literal("prayer")),
  },
  returns: v.object({ reflection: v.optional(v.string()), prayerSuggestion: v.optional(v.string()), model: v.string() }),
  handler: async (ctx, args) => {
    await ctx.runMutation(makeFunctionReference<"mutation">("peregrino:consume"), {});
    const prepared = await ctx.runQuery(makeFunctionReference<"query", typeof args, {
      reference: string; scripture: string; reflection?: string; prayerSuggestion?: string; focus?: string; target: string; ciphertext: string; iv: string;
    }>("peregrino:prepare"), args);
    const target = peregrinoTargetSchema.parse(prepared.target);
    const key = await open(prepared.ciphertext, prepared.iv);
    return await runPeregrinoPipeline((messages) => retryPeregrinoCall(() => complete(key, messages)), { reference: prepared.reference, scripture: prepared.scripture, focus: prepared.focus, target });
  },
});

export const step = action({
  args: {
    selection: v.optional(scriptureSelectionValidator),
    date: v.optional(v.string()),
    focus: v.optional(v.string()),
    field: v.union(v.literal("reflection"), v.literal("prayer")),
    // The old five names stay valid so a web tab opened before this release keeps working.
    stage: v.union(v.literal("draft"), v.literal("review"), v.literal("polish"), v.literal("verify"), v.literal("critique"), v.literal("humanize"), v.literal("revise")),
    text: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  returns: v.object({ text: v.string(), notes: v.string(), thinking: v.string() }),
  handler: async (ctx, args) => {
    const stage = normalizePeregrinoStage(args.stage);
    if (stage === "draft") await ctx.runMutation(makeFunctionReference<"mutation">("peregrino:consume"), {});
    const prepared = await ctx.runQuery(makeFunctionReference<"query", { selection?: typeof args.selection; date?: string; target: "reflection" | "prayer" }, {
      reference: string; scripture: string; ciphertext: string; iv: string;
    }>("peregrino:prepare"), { selection: args.selection, date: args.date, target: args.field });
    const key = await open(prepared.ciphertext, prepared.iv);
    const thinking = peregrinoThinking(stage, args.field);
    let raw = "";
    try {
      const messages = peregrinoStageMessages({ stage: stage, field: args.field, reference: prepared.reference, scripture: prepared.scripture, focus: args.focus, text: args.text, notes: args.notes });
      raw = await retryPeregrinoCall(() => complete(key, messages));
    } catch (error) {
      const detail = error instanceof PeregrinoCallError ? error.message : undefined;
      throw new ConvexError(peregrinoStageFailure(stage, args.field, "call", detail));
    }
    try {
      const parsed = parsePeregrinoStage(raw, args.field, stage);
      return { text: parsed.text, notes: parsed.notes ?? "", thinking };
    } catch (error) {
      const kept = peregrinoFallback(stage, args.field, args.text);
      if (kept) return { ...kept, thinking };
      const detail = error instanceof Error ? error.message : undefined;
      throw new ConvexError(peregrinoStageFailure(stage, args.field, "answer", detail));
    }
  },
});

const directionValidator = v.union(v.literal("broaden"), v.literal("narrow"), v.literal("redirect"));
const ideaValidator = v.object({ title: v.string(), explanation: v.string() });
const roundValidator = v.object({
  ideas: v.array(v.string()), prayers: v.array(v.string()), question: v.string(), answer: v.optional(v.string()), direction: v.optional(directionValidator),
});

/**
 * Peregrino as a mentor: one request per round returns 3 to 5 ways to approach the
 * passage, 2 prayer ideas and a question. It never returns finished text. The earlier
 * rounds come from the browser, so the size limits are checked again here.
 */
export const explore = action({
  args: {
    selection: v.optional(scriptureSelectionValidator),
    date: v.optional(v.string()),
    focus: v.optional(v.string()),
    direction: v.optional(directionValidator),
    answer: v.optional(v.string()),
    path: v.optional(v.string()),
    rounds: v.optional(v.array(roundValidator)),
  },
  returns: v.object({ ideas: v.array(ideaValidator), prayers: v.array(ideaValidator), question: v.string(), model: v.string() }),
  handler: async (ctx, args) => {
    const parsed = peregrinoExploreSchema.safeParse(args);
    if (!parsed.success) throw new ConvexError(validationMessage(parsed.error));
    const input = parsed.data;
    if (input.rounds.length >= ideasLimits.rounds) throw new ConvexError(exploreRoundLimitMessage);
    await ctx.runMutation(makeFunctionReference<"mutation">("peregrino:consume"), {});
    const prepared = await ctx.runQuery(makeFunctionReference<"query", { selection?: typeof args.selection; date?: string; target: "reflection" | "prayer" }, {
      reference: string; scripture: string; ciphertext: string; iv: string;
    }>("peregrino:prepare"), { selection: args.selection, date: args.date, target: "reflection" });
    const key = await open(prepared.ciphertext, prepared.iv);
    try {
      const result = await runPeregrinoExplore(messages => retryPeregrinoCall(() => complete(key, messages)), {
        reference: prepared.reference, scripture: prepared.scripture, focus: input.focus, direction: input.direction, answer: input.answer, path: input.path, rounds: input.rounds,
      });
      return { ...result, model: peregrinoModel };
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : peregrinoExploreFailure("call"));
    }
  },
});
