import { makeFunctionReference } from "convex/server";
import { createSocialRepository } from "./social";
import { createGovernanceRepository } from "./community-governance";
import { createNotificationsRepository } from "./notifications";
export { createAdministration, createConnectedEditorial, usePilotAccess } from "./administration";
import { ConvexError } from "convex/values";
import type { ConvexReactClient, Watch as ConvexWatch } from "convex/react";
import type {
  Repository,
  HomeData,
  Community,
  CommunityDetail,
} from "../types";
import type { ReadingData } from "../reading";
import { dateInZone } from "../reading";
export const refs = {
  home: makeFunctionReference<"query", { date: string }, HomeData>("home:get"),
  reading: makeFunctionReference<"query", { today: string }, ReadingData>("reading:get"),
  favorite: makeFunctionReference<"mutation", { date: string; saved: boolean }, string | null>("reading:setFavorite"),
  restoreFavorite: makeFunctionReference<"mutation", { token: string }, null>("reading:restoreFavorite"),
  communities: makeFunctionReference<
    "query",
    { governance?: boolean },
    Community[]
  >("communities:list"),
  detail: makeFunctionReference<
    "query",
    { id: string; cursor: string | null; governance?: boolean },
    CommunityDetail | null
  >("communities:detail"),
  preview: makeFunctionReference<
    "query",
    { code: string },
    { id: string; name: string } | null
  >("communities:previewInvite"),
  create: makeFunctionReference<
    "mutation",
    { name: string; description: string },
    string
  >("communities:create"),
  join: makeFunctionReference<"mutation", { code: string }, string>(
    "communities:join",
  ),
  send: makeFunctionReference<
    "mutation",
    { id: string; content: string },
    null
  >("communities:send"),
  scripture: makeFunctionReference<
    "mutation",
    { id: string; scripture: string },
    null
  >("communities:updateScripture"),
  list: makeFunctionReference<
    "mutation",
    { id: string; name: string; items: string[] },
    null
  >("communities:createChecklist"),
  tick: makeFunctionReference<
    "mutation",
    { itemId: string; checked: boolean },
    null
  >("communities:setTick"),
  remove: makeFunctionReference<
    "mutation",
    { id: string; memberId: string },
    null
  >("communities:removeMember"),
};
async function safe<T>(operation: Promise<T>): Promise<T> {
  try {
    return await operation;
  } catch (error) {
    throw new Error(
      error instanceof ConvexError && typeof error.data === "string"
        ? error.data
        : "Não foi possível concluir. Verifique sua conexão e tente novamente.",
    );
  }
}
export function createConvexRepository(client: ConvexReactClient): Repository {
  function subscribe<T>(
    watch: ConvexWatch<T>,
    next: (data: T) => void,
    error: (error: Error) => void,
  ) {
    const emit = () => {
      try {
        const data = watch.localQueryResult();
        if (data !== undefined) next(data);
      } catch (e) {
        error(e instanceof Error ? e : new Error("Não foi possível carregar."));
      }
    };
    const stop = watch.onUpdate(emit);
    emit();
    return stop;
  }
  return {
    mode: "live",
    devotionalReading: {
      watchReading: () => (next, error) => subscribe(client.watchQuery(refs.reading, { today: dateInZone("America/Sao_Paulo") }), next, error),
      setFavorite: (date, saved) => safe(client.mutation(refs.favorite, { date, saved })),
      restoreFavorite: async token => { await safe(client.mutation(refs.restoreFavorite, { token })); },
    },
    watchDevotionalImages: (id, revision) => (next, error) => subscribe(client.watchQuery(makeFunctionReference<"query", { id: string; revision: string }, import("../devotional-images").DevotionalImageManifest>("devotionalImages:get"), { id, revision }), next, error),
    retryDevotionalImages: async id => { await safe(client.mutation(makeFunctionReference<"mutation">("devotionalImages:retry"), { id })); },
    social: createSocialRepository(client),
    governance: createGovernanceRepository(client),
    notifications: createNotificationsRepository(client),
    communityMessage: (id, messageId) => safe(client.query(makeFunctionReference<"query", { id: string; messageId: string }, import("../types").Message>("communities:message"), { id, messageId })),
    watchHome: (date) => (next, error) =>
      subscribe(client.watchQuery(refs.home, { date }), next, error),
    watchCommunities: () => (next, error) =>
      subscribe(client.watchQuery(refs.communities, { governance: true }), next, error),
    watchCommunity: (id, cursor) => (next, error) =>
      subscribe(client.watchQuery(refs.detail, { id, cursor, governance: true }), next, error),
    createCommunity: (input) => safe(client.mutation(refs.create, input)),
    previewInvite: (code) => safe(client.query(refs.preview, { code })),
    joinCommunity: (code) => safe(client.mutation(refs.join, { code })),
    async sendMessage(id, content) {
      await safe(client.mutation(refs.send, { id, content }));
    },
    async updateScripture(id, scripture) {
      await safe(client.mutation(refs.scripture, { id, scripture }));
    },
    async createChecklist(id, name, items) {
      await safe(client.mutation(refs.list, { id, name, items }));
    },
    system: {
      listUsers: () => safe(client.query(makeFunctionReference<"query", Record<string, never>, import("../system").SystemDirectoryUser[]>("superuser:listUsers"), {})),
      setUserStatus: async (id, status) => { await safe(client.mutation(makeFunctionReference<"mutation", { id: string; status: "approved" | "disabled" }, null>("superuser:setStatus"), { id, status })); },
      setUserRole: async (id, role, grant) => { await safe(client.mutation(makeFunctionReference<"mutation", { id: string; role: "editorial" | "superuser"; grant: boolean }, null>("superuser:setRole"), { id, role, grant })); },
      deleteUser: async (id, confirmEmail) => { await safe(client.mutation(makeFunctionReference<"mutation", { id: string; confirmEmail: string }, null>("superuser:deleteUser"), { id, confirmEmail })); },
      getThemes: () => safe(client.query(makeFunctionReference<"query", Record<string, never>, import("../system").ThemesInput>("superuser:getThemes"), {})),
      setThemes: async (input) => { await safe(client.mutation(makeFunctionReference<"mutation", import("../system").ThemesInput, null>("superuser:setThemes"), input)); },
      peregrinoKeyStatus: () => safe(client.query(makeFunctionReference<"query", Record<string, never>, { configured: boolean }>("peregrino:keyStatus"), {})),
      setOpenRouterKey: async (key) => { await safe(client.mutation(makeFunctionReference<"mutation", { key: string }, null>("peregrino:setKey"), { key })); },
      clearOpenRouterKey: async () => { await safe(client.mutation(makeFunctionReference<"mutation", Record<string, never>, null>("peregrino:clearKey"), {})); },
      peregrinoStatus: () => safe(client.query(makeFunctionReference<"query", Record<string, never>, { configured: boolean; model: string }>("peregrino:status"), {})),
      peregrinoSuggest: (input) => safe(client.action(makeFunctionReference<"action", typeof input, { reflection?: string; prayerSuggestion?: string; model: string }>("peregrino:suggest"), input)),
      peregrinoStep: (input) => safe(client.action(makeFunctionReference<"action", typeof input, { text: string; notes: string; thinking: string }>("peregrino:step"), input)),
      peregrinoExplore: (input) => safe(client.action(makeFunctionReference<"action", typeof input, import("../peregrino-ideas").PeregrinoIdeas & { model: string }>("peregrino:explore"), input)),
    },
    async setTick(itemId, checked) {
      await safe(client.mutation(refs.tick, { itemId, checked }));
    },
    async removeMember(id, memberId) {
      await safe(client.mutation(refs.remove, { id, memberId }));
    },
  };
}
