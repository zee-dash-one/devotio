import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import rateLimiter from "@convex-dev/rate-limiter/test";
import schema from "./convex/schema";

const modules = {
  "./convex/_generated/server.ts": () => import("./convex/_generated/server"),
  "./convex/peregrino.ts": () => import("./convex/peregrino"),
};
const setKey = makeFunctionReference<"mutation">("peregrino:setKey");
const explore = makeFunctionReference<"action">("peregrino:explore");
const key = "sk-or-v1-chave-de-teste-que-nao-pode-vazar-123456";
const passage = { book: "sl", chapter: 46, first: 1, last: 3, version: "alm1911" as const };

const ideas = [
  { title: "O refúgio não é ausência de abalo", explanation: "Esta abordagem parte do contraste do salmo: a terra se muda e, mesmo assim, o salmista não teme. Mostra que a Escritura não promete uma vida sem tremores, e sim um Deus presente dentro deles, e leva o leitor a examinar onde firma a sua segurança." },
  { title: "Deus como socorro bem presente", explanation: "A abordagem detém-se na expressão socorro bem presente e explica que a ajuda de Deus não é distante nem tardia. O autor pode sustentar que a presença antecede o alívio, e conduzir quem lê a procurar o Senhor já na angústia." },
  { title: "Medo e soberania", explanation: "Aqui o foco é a relação entre o que amedronta e quem governa. O caminho contrasta montes que caem com o trono que permanece, e apresenta a soberania de Deus como o fundamento do descanso." },
];
const prayers = [
  { title: "Confiança no meio do abalo", explanation: "A oração partiria do reconhecimento do medo e pediria firmeza no refúgio que é Deus. O parágrafo explica o movimento: da inquietação à confiança." },
  { title: "Gratidão pela presença", explanation: "A oração agradeceria pela presença de Deus que não abandona. Explica-se por que a gratidão fortalece a fé quando tudo parece instável." },
];
const good = JSON.stringify({ ideas, prayers, question: "Quem você imagina lendo este devocional?" });
const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

interface Sent { url: string; headers: Record<string, string>; body: { models: string[]; reasoning: unknown; response_format: unknown; messages: { content: string }[] } }

beforeEach(() => { vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64")); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function setup(options: { withKey?: boolean; answer?: (call: number) => Response } = {}) {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  await t.run(async ctx => {
    await ctx.db.insert("users", { authId: "owner", name: "Dona do piloto", email: "owner@example.com", status: "approved", editorial: true, superuser: true });
    await ctx.db.insert("users", { authId: "writer", name: "Autor", email: "writer@example.com", status: "approved", editorial: true });
    await ctx.db.insert("users", { authId: "reader", name: "Leitor", email: "reader@example.com", status: "approved", editorial: false });
  });
  const sent: Sent[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    return options.answer ? options.answer(sent.length) : reply(good);
  });
  vi.stubGlobal("fetch", fetchMock);
  const owner = t.withIdentity({ subject: "owner" });
  if (options.withKey !== false) await owner.mutation(setKey, { key });
  return { t, sent, fetchMock, writer: t.withIdentity({ subject: "writer" }), reader: t.withIdentity({ subject: "reader" }) };
}

describe("peregrino:explore on Convex", () => {
  it("returns ideas, two prayer ideas and a question, asking OpenRouter for ideas with reasoning off", async () => {
    const { writer, sent } = await setup();
    const result = await writer.action(explore, { selection: passage, rounds: [] });
    expect(result.ideas).toHaveLength(3);
    expect(result.prayers).toHaveLength(2);
    expect(result.question).toBe("Quem você imagina lendo este devocional?");
    expect(result.model).toBe("baidu/ernie-5.5-flash-preview:free");
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(sent[0].headers.Authorization).toBe(`Bearer ${key}`);
    expect(sent[0].body.models).toHaveLength(3);
    expect(sent[0].body.reasoning).toEqual({ enabled: false });
    expect(sent[0].body.response_format).toEqual({ type: "json_object" });
    const prompt = JSON.parse(sent[0].body.messages[1].content) as { modo: string; rodada: number; referencia: string; trecho: string; tarefa: string };
    expect(prompt).toMatchObject({ modo: "ideias", rodada: 1, referencia: "Salmos 46:1–3" });
    expect(prompt.trecho.length).toBeGreaterThan(20);
    expect(prompt.tarefa).toContain("Não escreva a meditação nem a oração");
  });

  it("carries the history, the direction, the answer and the chosen path into the next round", async () => {
    const { writer, sent } = await setup();
    await writer.action(explore, {
      selection: passage, direction: "narrow", answer: "para quem está em crise", path: "Medo e soberania",
      rounds: [{ ideas: ["A", "B", "C"], prayers: ["D", "E"], question: "Qual público?", answer: "crise", direction: "broaden" }],
    });
    const prompt = JSON.parse(sent[0].body.messages[1].content) as Record<string, unknown> & { tarefa: string };
    expect(prompt.rodada).toBe(2);
    expect(prompt.direcao).toBe("narrow");
    expect(prompt.resposta).toBe("para quem está em crise");
    expect(prompt.caminho).toBe("Medo e soberania");
    expect(prompt.tarefa).toContain("AFUNILAR");
    expect(prompt.historico).toEqual([{ ideas: ["A", "B", "C"], prayers: ["D", "E"], question: "Qual público?", answer: "crise", direction: "broaden" }]);
  });

  it("refuses a sixth round on the server without asking the model", async () => {
    const { writer, fetchMock } = await setup();
    const round = { ideas: ["A"], prayers: [], question: "Qual?" };
    await expect(writer.action(explore, { selection: passage, rounds: Array(5).fill(round) })).rejects.toThrow("5 rodadas");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks the size of what the browser sends again", async () => {
    const { writer, fetchMock } = await setup();
    await expect(writer.action(explore, { selection: passage, answer: "x".repeat(401), rounds: [] })).rejects.toThrow("400");
    await expect(writer.action(explore, { selection: passage, focus: "x".repeat(161), rounds: [] })).rejects.toThrow("160");
    await expect(writer.action(explore, { selection: passage, rounds: [{ ideas: ["A"], prayers: [], question: "q".repeat(300) }] })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is only for editorial people and needs a saved key", async () => {
    const readerSide = await setup();
    await expect(readerSide.reader.action(explore, { selection: passage, rounds: [] })).rejects.toThrow("Acesso exclusivo da gestão editorial");
    expect(readerSide.fetchMock).not.toHaveBeenCalled();
    const noKey = await setup({ withKey: false });
    await expect(noKey.writer.action(explore, { selection: passage, rounds: [] })).rejects.toThrow("ainda não foi configurado");
    expect(noKey.fetchMock).not.toHaveBeenCalled();
  });

  it("asks twice when the first answer is refused, then names the problem, without leaking the key", async () => {
    const recovers = await setup({ answer: call => reply(call === 1 ? JSON.stringify({ ideas, prayers, question: "" }) : good) });
    const result = await recovers.writer.action(explore, { selection: passage, rounds: [] });
    expect(result.ideas).toHaveLength(3);
    expect(recovers.sent).toHaveLength(2);
    expect(JSON.parse(recovers.sent[1].body.messages[1].content)).toMatchObject({ correcao: "faltou a pergunta ao autor" });

    const broken = await setup({ answer: () => reply("não é json") });
    const failure = await broken.writer.action(explore, { selection: passage, rounds: [] }).catch((error: Error) => error);
    expect(String(failure)).toContain("Parou ao montar as ideias: resposta fora do formato");
    expect(broken.sent).toHaveLength(2);
    expect(String(failure)).not.toContain(key);
    expect(String(failure)).not.toContain("sk-or-");
  });

  it("explains a busy provider and retries a transient failure before giving up", async () => {
    const busy = await setup({ answer: () => new Response("{}", { status: 429 }) });
    const failure = await busy.writer.action(explore, { selection: passage, rounds: [] }).catch((error: Error) => error);
    expect(String(failure)).toContain("Parou ao montar as ideias: chamada ao modelo");
    expect(String(failure)).toContain("muitas solicitações");
    expect(String(failure)).not.toContain(key);
  }, 30_000);

  it("limits a person to ten requests in ten minutes", async () => {
    const { writer, fetchMock } = await setup();
    for (let i = 0; i < 10; i += 1) await writer.action(explore, { selection: passage, rounds: [] });
    await expect(writer.action(explore, { selection: passage, rounds: [] })).rejects.toThrow("muitas vezes");
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });
});
