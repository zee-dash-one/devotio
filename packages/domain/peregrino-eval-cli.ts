import {
  PeregrinoCallError, peregrinoErrorMessage, peregrinoFallbackModels, peregrinoModel, peregrinoRequestBody, peregrinoRetryableStatus,
  peregrinoStageMessages, retryPeregrinoCall, type PeregrinoField, type PeregrinoStage,
} from "./peregrino";
import { defaultPassages, evaluate, formatReport, resolvePassage, summarize, type BibleBook } from "./peregrino-eval";
import { evaluateIdeas, formatIdeasReport, summarizeIdeas } from "./peregrino-eval-ideas";
import { peregrinoExploreMessages } from "./peregrino-ideas";
import { peregrinoApproachExamples } from "./peregrino-style";

export interface CliDeps {
  argv: string[];
  env: Record<string, string | undefined>;
  bible: BibleBook[];
  fetch: typeof fetch;
  sleep(ms: number): Promise<void>;
  now(): Date;
  write(path: string, content: string): void;
  log(line: string): void;
  error(line: string): void;
}

const help = `Uso: OPENROUTER_API_KEY=... npm run peregrino:eval -- [opções]
  --model <id>        modelo a avaliar; repita para comparar (padrão: ${[peregrinoModel, ...peregrinoFallbackModels].join(", ")})
  --passages <n>      quantos trechos usar, de 1 a ${defaultPassages.length} (padrão 4)
  --fields <campo>    reflection, prayer ou both (padrão both)
  --focus <texto>     enfoque enviado em todos os pedidos
  --pause <ms>        espera entre pedidos, para respeitar o limite do plano gratuito (padrão 3500)
  --out <pasta>       onde gravar o relatório (padrão .peregrino-eval)
  --ideas             avalia o modo mentor (ideias, orações e pergunta) em vez dos textos prontos
  --show-prompt       mostra as mensagens de cada etapa para o primeiro trecho e sai, sem chave
  --dry               roda sem rede, com um modelo de mentira, só para testar o script`;

const canned: Record<PeregrinoField, string> = {
  reflection: "A pressa do mundo nos convence de que a paz depende de nós. A Escritura, porém, não nos chama a controlar o amanhã, mas a descansar na providência de Deus. Nossa segurança está em Cristo, que governa a história com graça e fidelidade.",
  prayer: "Senhor, ensina-nos a descansar na tua providência e a confiar na graça de Cristo. Amém.",
};

/** Runs the evaluation command. Returns the exit code; everything it touches comes from `deps`. */
export async function runPeregrinoEvalCli(deps: CliDeps): Promise<number> {
  const args = deps.argv.filter(arg => arg !== "--");
  const option = (name: string, fallback?: string) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 && args[at + 1] && !args[at + 1].startsWith("--") ? args[at + 1] : fallback;
  };
  const options = (name: string) => args.flatMap((arg, at) => (arg === `--${name}` && args[at + 1] && !args[at + 1].startsWith("--") ? [args[at + 1]] : []));
  const flag = (name: string) => args.includes(`--${name}`);

  if (flag("help")) { deps.log(help); return 0; }

  const count = Math.max(1, Math.min(defaultPassages.length, Number(option("passages", "4")) || 4));
  const passages = defaultPassages.slice(0, count).map(spec => resolvePassage(deps.bible, spec));
  const fieldsOption = option("fields", "both");
  const fields: PeregrinoField[] | null = fieldsOption === "both" ? ["reflection", "prayer"] : fieldsOption === "reflection" || fieldsOption === "prayer" ? [fieldsOption] : null;
  if (!fields) { deps.error("--fields aceita reflection, prayer ou both."); return 1; }
  const focus = option("focus");

  if (flag("show-prompt") && flag("ideas")) {
    deps.log(`\n=== ${passages[0].reference} · ideias · primeira rodada ===`);
    for (const message of peregrinoExploreMessages({ ...passages[0], focus, rounds: [] })) {
      deps.log(`[${message.role}]\n${message.role === "user" ? JSON.stringify(JSON.parse(message.content), null, 2) : message.content}`);
    }
    return 0;
  }

  if (flag("show-prompt")) {
    for (const field of fields) {
      for (const stage of ["draft", "review", "polish"] as PeregrinoStage[]) {
        deps.log(`\n=== ${passages[0].reference} · ${field} · ${stage} ===`);
        for (const message of peregrinoStageMessages({ stage, field, ...passages[0], focus, text: "<texto da etapa anterior>" })) {
          deps.log(`[${message.role}]\n${message.role === "user" ? JSON.stringify(JSON.parse(message.content), null, 2) : message.content}`);
        }
      }
    }
    return 0;
  }

  const models = options("model").length ? options("model") : [peregrinoModel, ...peregrinoFallbackModels];
  const pause = Math.max(0, Number(option("pause", "3500")) || 0);
  const dry = flag("dry");
  const key = deps.env.OPENROUTER_API_KEY ?? "";
  if (!dry && !/^sk-or-[A-Za-z0-9_-]{16,}$/.test(key)) {
    deps.error("Defina OPENROUTER_API_KEY com a chave do OpenRouter (começa com sk-or-). Para testar o script sem chave use --dry.");
    return 1;
  }

  const complete = (model: string) => {
    if (dry) {
      return async (messages: { content: string }[]) => {
        const request = JSON.parse(messages[1].content) as { modo?: string; campo: PeregrinoField };
        if (request.modo === "ideias") {
          return JSON.stringify({
            ideas: peregrinoApproachExamples.slice(0, 4).map(example => example.idea),
            prayers: peregrinoApproachExamples.slice(0, 2).map(example => example.prayer),
            question: "Quem você imagina lendo este devocional: alguém em crise agora ou alguém que precisa de firmeza antes da crise?",
          });
        }
        return JSON.stringify({ text: canned[request.campo], notes: "" });
      };
    }
    const once = async (messages: { role: "system" | "user"; content: string }[]) => {
      await deps.sleep(pause);
      let response: Response;
      try {
        // One model only: the fallback list would hide a model that fails.
        response = await deps.fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "Devotio eval" },
          body: JSON.stringify({ ...peregrinoRequestBody(messages, { model }), models: [model] }),
          signal: AbortSignal.timeout(60_000),
        });
      } catch {
        throw new PeregrinoCallError("O modelo não respondeu a tempo.", true);
      }
      if (!response.ok) throw new PeregrinoCallError(peregrinoErrorMessage(response.status), peregrinoRetryableStatus(response.status));
      const body = await response.json().catch(() => ({})) as { choices?: { message?: { content?: unknown } }[]; error?: { code?: number } };
      if (body.error) throw new PeregrinoCallError(peregrinoErrorMessage(typeof body.error.code === "number" ? body.error.code : 503), true);
      const content = body.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) throw new PeregrinoCallError("O modelo devolveu uma resposta vazia.", true);
      return content;
    };
    return (messages: { role: "system" | "user"; content: string }[]) => retryPeregrinoCall(() => once(messages));
  };

  if (flag("ideas")) {
    deps.log(`Modelos: ${models.join(", ")}\nTrechos: ${passages.length} · modo mentor: 1 rodada por trecho · pedidos previstos: ${models.length * passages.length}+ (mais retentativas)${dry ? " · SEM REDE (--dry)" : ` · pausa de ${pause} ms`}\n`);
    const ideasStartedAt = deps.now().toISOString().slice(0, 16).replace("T", " ");
    const ideaRecords = await evaluateIdeas({
      models, passages, focus,
      complete: complete as never,
      now: () => deps.now().getTime(),
      onProgress: (record, done, total) => deps.log(`[${done}/${total}] ${record.model} · ${record.reference} · ${record.score ? `nota ${record.score.score} · ${record.score.ideas} ideias` : "FALHOU"} · ${record.calls} pedidos · ${(record.ms / 1000).toFixed(1)} s${record.error ? ` · ${record.error.slice(0, 120)}` : ""}`),
    });
    const ideasFolder = option("out", ".peregrino-eval")!;
    const ideasStamp = `ideias-${ideasStartedAt.replace(/[: ]/g, "-")}`;
    deps.write(`${ideasFolder}/${ideasStamp}.md`, formatIdeasReport(ideaRecords, { startedAt: ideasStartedAt, focus }));
    deps.write(`${ideasFolder}/${ideasStamp}.json`, JSON.stringify(ideaRecords, null, 2));
    deps.log("\nResumo");
    for (const item of summarizeIdeas(ideaRecords)) {
      deps.log(`  ${item.model}: ${item.succeeded}/${item.runs} concluídos · nota média ${item.averageScore.toFixed(0)} · ${item.averageCalls.toFixed(1)} pedidos por rodada · ${item.averageSeconds.toFixed(1)} s${item.topProblems.length ? ` · problemas: ${item.topProblems.map(problem => `${problem.problem} (${problem.count})`).join("; ")}` : ""}`);
    }
    deps.log(`\nRelatório com todas as ideias: ${ideasFolder}/${ideasStamp}.md`);
    return 0;
  }

  const requests = models.length * passages.length * fields.length * 3;
  deps.log(`Modelos: ${models.join(", ")}\nTrechos: ${passages.length} · textos por trecho: ${fields.length} · pedidos previstos: ${requests}+ (3 por texto, mais retentativas)${dry ? " · SEM REDE (--dry)" : ` · pausa de ${pause} ms`}\n`);

  const startedAt = deps.now().toISOString().slice(0, 16).replace("T", " ");
  const records = await evaluate({
    models, passages, fields, focus,
    complete: complete as never,
    now: () => deps.now().getTime(),
    onProgress: (record, done, total) => deps.log(`[${done}/${total}] ${record.model} · ${record.reference} · ${record.field === "reflection" ? "meditação" : "oração"} · ${record.score ? `nota ${record.score.score}` : "FALHOU"} · ${record.calls} pedidos · ${(record.ms / 1000).toFixed(1)} s${record.error ? ` · ${record.error.slice(0, 120)}` : ""}`),
  });

  const folder = option("out", ".peregrino-eval")!;
  const stamp = startedAt.replace(/[: ]/g, "-");
  deps.write(`${folder}/${stamp}.md`, formatReport(records, { startedAt, focus }));
  deps.write(`${folder}/${stamp}.json`, JSON.stringify(records, null, 2));

  deps.log("\nResumo");
  for (const item of summarize(records)) {
    deps.log(`  ${item.model}: ${item.succeeded}/${item.runs} concluídos · nota média ${item.averageScore.toFixed(0)} · ${item.averageCalls.toFixed(1)} pedidos por texto · ${item.averageSeconds.toFixed(1)} s · copiou exemplo ${item.copied}${item.topProblems.length ? ` · problemas: ${item.topProblems.map(problem => `${problem.problem} (${problem.count})`).join("; ")}` : ""}`);
  }
  deps.log(`\nRelatório com todos os textos: ${folder}/${stamp}.md`);
  return 0;
}
