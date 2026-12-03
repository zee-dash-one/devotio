import { describe, expect, it } from "vitest";
import {
  exploreRoundLimitMessage, ideasLimits, parsePeregrinoIdeas, peregrinoDirectionLabels, peregrinoExploreFailure, peregrinoExploreMessages, peregrinoExploreSchema,
  runPeregrinoExplore, summarizeRound, type PeregrinoIdeas,
} from "./peregrino-ideas";
import { checkPeregrinoExplanation, peregrinoApproachExamples, pickApproachExamples } from "./peregrino-style";

const ideas = [
  { title: "O refúgio não é ausência de abalo", explanation: "Esta abordagem parte do contraste do salmo: a terra se muda e, mesmo assim, o salmista não teme. Mostra que a Escritura não promete uma vida sem tremores, e sim um Deus presente dentro deles, e leva o leitor a examinar onde firma a sua segurança." },
  { title: "Deus como socorro bem presente", explanation: "A abordagem detém-se na expressão socorro bem presente e explica que a ajuda de Deus não é distante nem tardia. O autor pode sustentar que a presença antecede o alívio, e conduzir quem lê a procurar o Senhor já na angústia." },
  { title: "Medo e soberania", explanation: "Aqui o foco é a relação entre o que amedronta e quem governa. O caminho contrasta montes que caem com o trono que permanece, e apresenta a soberania de Deus como o fundamento do descanso." },
  { title: "Cristo no salmo", explanation: "Esta leitura enxerga Cristo como o refúgio definitivo prometido. A abordagem liga a firmeza do salmo à obra de quem sustenta os seus, e termina na graça que alcança o aflito." },
  { title: "O salmo para quem está em crise", explanation: "A abordagem é pastoral: imagina uma pessoa no meio de uma perda e mostra como o texto fala com ela. Sugere começar pela dor reconhecida e só então apontar a fidelidade de Deus." },
];
const prayers = [
  { title: "Confiança no meio do abalo", explanation: "A oração partiria do reconhecimento do medo e pediria firmeza no refúgio que é Deus. O parágrafo explica o movimento: da inquietação à confiança." },
  { title: "Gratidão pela presença", explanation: "A oração agradeceria pela presença de Deus que não abandona. Explica-se por que a gratidão fortalece a fé quando tudo parece instável." },
];
const question = "Quem você imagina lendo: alguém em crise agora ou alguém que precisa de firmeza antes da crise?";
const answer = (patch: Partial<Record<string, unknown>> = {}) => JSON.stringify({ ideas, prayers, question, ...patch });
const refused = (patch: Partial<Record<string, unknown>>) => () => parsePeregrinoIdeas(answer(patch));
const context = { reference: "Salmos 46:1–3", scripture: "1 - Deus é o nosso refúgio", rounds: [] };

describe("approach examples", () => {
  it("every example the owner's devotionals gave follows the rules and fits the limits", () => {
    expect(peregrinoApproachExamples.length).toBeGreaterThanOrEqual(5);
    for (const example of peregrinoApproachExamples) {
      for (const item of [example.idea, example.prayer]) {
        expect(checkPeregrinoExplanation(`${item.title}. ${item.explanation}`), example.reference).toBeNull();
        expect(item.title.length, example.reference).toBeLessThanOrEqual(ideasLimits.title);
        expect(item.explanation.length, example.reference).toBeLessThanOrEqual(ideasLimits.explanation);
      }
    }
  });
  it("picks the same two distinct examples for the same passage", () => {
    const first = pickApproachExamples("Salmos 46:1–3");
    expect(first).toHaveLength(2);
    expect(first[0]).not.toBe(first[1]);
    expect(pickApproachExamples("Salmos 46:1–3")).toEqual(first);
  });
});

describe("reading the model's answer", () => {
  it("accepts three to five ideas, two prayers and one question", () => {
    const parsed = parsePeregrinoIdeas(answer());
    expect(parsed.ideas).toHaveLength(5);
    expect(parsed.prayers).toHaveLength(2);
    expect(parsed.question).toBe(question);
    expect(parsePeregrinoIdeas(answer({ ideas: ideas.slice(0, 3) })).ideas).toHaveLength(3);
  });
  it("takes fenced JSON and Portuguese key names", () => {
    const portuguese = JSON.stringify({
      ideias: ideas.slice(0, 3).map(item => ({ titulo: item.title, explicação: item.explanation })),
      oracoes: prayers.map(item => ({ título: item.title, exemplo: item.explanation })),
      pergunta: question,
    });
    const parsed = parsePeregrinoIdeas("```json\n" + portuguese + "\n```");
    expect(parsed.ideas[0]).toEqual({ title: ideas[0].title, explanation: ideas[0].explanation });
    expect(parsed.prayers).toHaveLength(2);
  });
  it("keeps the first five ideas and the first two prayers when the model sends more", () => {
    const extra = { title: "Sexta ideia", explanation: "A abordagem explora a linguagem das águas e dos montes como imagens de estabilidade, e discute o que significa a criação tremer diante do Criador." };
    const parsed = parsePeregrinoIdeas(answer({ ideas: [...ideas, extra], prayers: [...prayers, prayers[0]] }));
    expect(parsed.ideas).toHaveLength(5);
    expect(parsed.prayers).toHaveLength(2);
  });
  it("refuses an answer with the wrong number of parts and says what is missing", () => {
    expect(refused({ ideas: ideas.slice(0, 2) })).toThrow("de 3 a 5 ideias");
    expect(refused({ prayers: prayers.slice(0, 1) })).toThrow("2 ideias de oração");
    expect(refused({ question: "" })).toThrow("faltou a pergunta");
    expect(refused({ question: "Qual o foco" })).toThrow("única pergunta");
    expect(refused({ question: "Qual o foco? E o público?" })).toThrow("única pergunta");
    expect(() => parsePeregrinoIdeas("sem json nenhum")).toThrow("só o JSON");
    expect(() => parsePeregrinoIdeas("{ quebrado")).toThrow("só o JSON");
    expect(() => parsePeregrinoIdeas("{ \"ideas\": [ }")).toThrow("quebrado");
  });
  it("refuses a title or paragraph that is missing, too long or in more than one paragraph", () => {
    expect(refused({ ideas: [{ title: "", explanation: "A abordagem explica algo." }, ...ideas.slice(1, 3)] })).toThrow("título e de um parágrafo");
    expect(refused({ ideas: [{ title: "T".repeat(81), explanation: "A abordagem explica algo." }, ...ideas.slice(1, 3)] })).toThrow("título passou de 80");
    expect(refused({ ideas: [{ title: "Longa", explanation: "A abordagem " + "explica ".repeat(60) }, ...ideas.slice(1, 3)] })).toThrow("parágrafo passou de 420");
    expect(refused({ ideas: [{ title: "Dois", explanation: "A abordagem explica.\n\nE depois continua." }, ...ideas.slice(1, 3)] })).toThrow("único parágrafo");
  });
  it("refuses text the author could paste: devotional voice, a ready prayer or the reader addressed as você", () => {
    const swap = (explanation: string) => ({ ideas: [{ title: "Pronta", explanation }, ...ideas.slice(1, 3)] });
    expect(refused(swap("Nossa esperança não está em nós mesmos, mas em Cristo, que nos alcançou pela graça."))).toThrow("voz devocional");
    expect(refused(swap("Eu confio no Senhor porque ele é o meu refúgio e a minha fortaleza."))).toThrow("voz devocional");
    expect(refused(swap("A abordagem termina com um pedido de paz. Amém."))).toThrow("voz devocional");
    expect(refused(swap("A abordagem mostra que você precisa confiar em Deus."))).toThrow("terceira pessoa");
    expect(refused({ prayers: [{ title: "Pronta", explanation: "Senhor, guarda o meu coração e firma a minha fé." }, prayers[1]] })).toThrow();
    expect(refused({ prayers: [{ title: "Pronta", explanation: "Senhor, guarda os que confiam e firma a fé de quem lê." }, prayers[1]] })).toThrow("oração pronta");
  });
  it("keeps the doctrinal guards: no emoji, no unlisted authority, no article numbers", () => {
    const swap = (explanation: string) => ({ ideas: [{ title: "Guarda", explanation }, ...ideas.slice(1, 3)] });
    expect(refused(swap("A abordagem convida à paz 🙏 em meio ao medo."))).toThrow("emoji");
    expect(refused(swap("A abordagem lembra que Tomás de Aquino ensinava que a fé busca entender."))).toThrow("lista permitida");
    expect(refused(swap("A abordagem cita o artigo 3 da confissão para sustentar a segurança."))).toThrow("artigo");
    expect(parsePeregrinoIdeas(answer(swap("A abordagem acrescenta uma frase atribuída a Agostinho sobre a graça que transforma a vontade, sem citação literal."))).ideas[0].title).toBe("Guarda");
  });
  it("lets the question address the author as você but not rest on emoji or authorities", () => {
    expect(parsePeregrinoIdeas(answer({ question: "Você prefere enfatizar o consolo ou o chamado à obediência?" })).question).toContain("Você");
    expect(refused({ question: "Você quer 🙏 ampliar?" })).toThrow("emoji");
  });
  it("refuses repeated titles and ideas that are the same angle written twice", () => {
    expect(refused({ ideas: [ideas[0], { ...ideas[1], title: ideas[0].title }, ideas[2]] })).toThrow("títulos repetidos");
    expect(refused({ ideas: [ideas[0], { title: "Outro nome", explanation: ideas[0].explanation }, ideas[2]] })).toThrow("parecidas");
  });
});

describe("prompts per round", () => {
  const body = (messages: { content: string }[]) => JSON.parse(messages[1].content) as Record<string, unknown> & { tarefa: string; guia: Record<string, unknown>; exemplos: unknown[] };
  it("asks for ideas, never for the text, in the first round with the guide and two approach examples", () => {
    const messages = peregrinoExploreMessages(context);
    expect(messages[0].content).toContain("nunca entrega o texto pronto");
    const first = body(messages);
    expect(first.modo).toBe("ideias");
    expect(first.rodada).toBe(1);
    expect(first.tarefa).toContain("Primeira rodada");
    expect(first.tarefa).toContain("Não escreva a meditação nem a oração");
    expect(first.exemplos).toHaveLength(2);
    expect(first.historico).toBeUndefined();
    expect(first.guia.paragrafo).toContain("terceira pessoa");
    expect(first.trecho).toContain("refúgio");
  });
  it("turns the author's direction and answer into the next round", () => {
    const rounds = [summarizeRound(parsePeregrinoIdeas(answer()), { text: "para quem está em crise", direction: "narrow" })];
    const broaden = body(peregrinoExploreMessages({ ...context, rounds, direction: "broaden", answer: "quero outros ângulos" }));
    expect(broaden.rodada).toBe(2);
    expect(broaden.tarefa).toContain("AMPLIAR");
    expect(broaden.resposta).toBe("quero outros ângulos");
    expect(body(peregrinoExploreMessages({ ...context, rounds, direction: "narrow" })).tarefa).toContain("AFUNILAR");
    expect(body(peregrinoExploreMessages({ ...context, rounds, direction: "redirect" })).tarefa).toContain("REDIRECIONAR");
    expect(body(peregrinoExploreMessages({ ...context, rounds, answer: "só a resposta" })).tarefa).toContain("AMPLIAR");
  });
  it("carries the chosen path into the prayers and keeps only the last three rounds", () => {
    const round = summarizeRound(parsePeregrinoIdeas(answer()));
    const rounds = Array.from({ length: 5 }, (_, index) => ({ ...round, question: `Pergunta ${index}?` }));
    const next = body(peregrinoExploreMessages({ ...context, rounds, direction: "narrow", path: "Cristo no salmo" }));
    expect(next.tarefa).toContain("Cristo no salmo");
    expect(next.tarefa).toContain("ideias de oração devem se alinhar");
    expect(next.caminho).toBe("Cristo no salmo");
    expect((next.historico as { question: string }[]).map(item => item.question)).toEqual(["Pergunta 2?", "Pergunta 3?", "Pergunta 4?"]);
    expect(next.rodada).toBe(6);
  });
  it("sends the correction when the last try was refused", () => {
    expect(body(peregrinoExploreMessages({ ...context, correction: "faltou a pergunta ao autor" })).correcao).toBe("faltou a pergunta ao autor");
  });
});

describe("running a round", () => {
  it("returns the ideas on the first valid answer", async () => {
    let calls = 0;
    const result = await runPeregrinoExplore(async () => { calls += 1; return answer(); }, context);
    expect(calls).toBe(1);
    expect(result.ideas).toHaveLength(5);
  });
  it("tries once more with the reason the first answer was refused", async () => {
    const corrections: (string | undefined)[] = [];
    let calls = 0;
    const result = await runPeregrinoExplore(async messages => {
      calls += 1;
      corrections.push((JSON.parse(messages[1].content) as { correcao?: string }).correcao);
      return calls === 1 ? answer({ question: "" }) : answer();
    }, context);
    expect(calls).toBe(2);
    expect(corrections).toEqual([undefined, "faltou a pergunta ao autor"]);
    expect(result.question).toBe(question);
  });
  it("names the problem after two refused answers", async () => {
    await expect(runPeregrinoExplore(async () => answer({ ideas: ideas.slice(0, 1) }), context)).rejects.toThrow("Parou ao montar as ideias: resposta fora do formato. traga de 3 a 5 ideias");
  });
  it("names a failing call and keeps its reason", async () => {
    await expect(runPeregrinoExplore(async () => { throw new Error("O Peregrino está com muitas solicitações agora."); }, context)).rejects.toThrow("Parou ao montar as ideias: chamada ao modelo. O Peregrino está com muitas solicitações agora.");
    expect(peregrinoExploreFailure("call")).toBe("Parou ao montar as ideias: chamada ao modelo.");
  });
});

describe("request and summary", () => {
  it("defaults the history, limits the answer and rounds, and accepts only the three directions", () => {
    expect(peregrinoExploreSchema.parse({ date: "2026-10-04" }).rounds).toEqual([]);
    expect(peregrinoExploreSchema.safeParse({ date: "2026-10-04", answer: "x".repeat(401) }).success).toBe(false);
    expect(peregrinoExploreSchema.safeParse({ date: "2026-10-04", rounds: Array(6).fill({ ideas: [], prayers: [], question: "?" }) }).success).toBe(false);
    expect(peregrinoExploreSchema.safeParse({ date: "2026-10-04", direction: "outra" }).success).toBe(false);
    for (const direction of ["broaden", "narrow", "redirect"]) expect(peregrinoExploreSchema.safeParse({ date: "2026-10-04", direction }).success).toBe(true);
    expect(peregrinoDirectionLabels).toEqual({ broaden: "Ampliar", narrow: "Afunilar", redirect: "Redirecionar" });
    expect(exploreRoundLimitMessage).toContain("5 rodadas");
  });
  it("summarizes a round into titles, question and the author's answer only", () => {
    const parsed: PeregrinoIdeas = parsePeregrinoIdeas(answer());
    const summary = summarizeRound(parsed, { text: "  para quem está em crise ", direction: "narrow" });
    expect(summary).toEqual({ ideas: ideas.map(item => item.title), prayers: prayers.map(item => item.title), question, answer: "para quem está em crise", direction: "narrow" });
    expect(JSON.stringify(summary)).not.toContain("explanation");
    expect(summarizeRound(parsed)).not.toHaveProperty("answer");
  });
});
