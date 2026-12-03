import { ideasOverlap, runPeregrinoExplore, type PeregrinoIdeas } from "./peregrino-ideas";
import { peregrinoAvoid, peregrinoVocabulary } from "./peregrino-style";
import type { Passage } from "./peregrino-eval";

/**
 * Offline scoring for the mentor flow. Anything in a devotional voice was already
 * refused by the reader, so what is left to measure is variety, doctrine,
 * vocabulary, size and the question. It cannot judge theology: the report lists
 * every idea so the owner reads them.
 */
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const percent = (value: number) => `${Math.round(value * 100)}%`;

export interface IdeasScore {
  ideas: number;
  prayers: number;
  averageLength: number;
  /** Highest word overlap between two ideas: lower means more different angles. */
  maxOverlap: number;
  vocabulary: string[];
  avoided: string[];
  christCentered: boolean;
  questionLength: number;
  score: number;
}

export function scoreIdeas(result: PeregrinoIdeas): IdeasScore {
  const body = [...result.ideas, ...result.prayers].map(item => `${item.title} ${item.explanation}`).join(" ");
  const folded = fold(body);
  const vocabulary = peregrinoVocabulary.filter(term => folded.includes(fold(term)));
  const avoided = peregrinoAvoid.filter(term => folded.includes(fold(term)));
  const averageLength = mean(result.ideas.map(idea => idea.explanation.length));
  let maxOverlap = 0;
  for (let i = 0; i < result.ideas.length; i += 1) {
    for (let j = i + 1; j < result.ideas.length; j += 1) maxOverlap = Math.max(maxOverlap, ideasOverlap(result.ideas[i].explanation, result.ideas[j].explanation));
  }
  const christCentered = /cristo|graca/.test(folded);
  let score = 0;
  if (result.ideas.length >= 3 && result.ideas.length <= 5 && result.prayers.length === 2) score += 20;
  if (maxOverlap <= 0.4) score += 20; else if (maxOverlap <= 0.5) score += 10;
  score += vocabulary.length >= 3 ? 20 : vocabulary.length * 6;
  if (christCentered) score += 15;
  if (!avoided.length) score += 10;
  if (averageLength >= 200 && averageLength <= 420) score += 10;
  if (result.question.length >= 40) score += 5;
  return { ideas: result.ideas.length, prayers: result.prayers.length, averageLength, maxOverlap, vocabulary, avoided, christCentered, questionLength: result.question.length, score };
}

export interface IdeasRecord {
  model: string;
  reference: string;
  result: PeregrinoIdeas | null;
  error: string | null;
  calls: number;
  ms: number;
  score: IdeasScore | null;
}

export interface IdeasEvalOptions {
  models: string[];
  passages: Passage[];
  focus?: string;
  /** Builds the model call for one model. It must throw on a failed request. */
  complete(model: string): (messages: { role: "system" | "user"; content: string }[]) => Promise<string>;
  now?: () => number;
  onProgress?(record: IdeasRecord, done: number, total: number): void;
}

/** First round of the mentor flow for each model and passage, one at a time. */
export async function evaluateIdeas(options: IdeasEvalOptions): Promise<IdeasRecord[]> {
  const now = options.now ?? Date.now;
  const records: IdeasRecord[] = [];
  const total = options.models.length * options.passages.length;
  for (const model of options.models) {
    const call = options.complete(model);
    for (const passage of options.passages) {
      let calls = 0;
      const started = now();
      let result: PeregrinoIdeas | null = null;
      let error: string | null = null;
      try {
        result = await runPeregrinoExplore(async messages => { calls += 1; return call(messages); }, { ...passage, focus: options.focus, rounds: [] });
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause);
      }
      const record: IdeasRecord = { model, reference: passage.reference, result, error, calls, ms: now() - started, score: result ? scoreIdeas(result) : null };
      records.push(record);
      options.onProgress?.(record, records.length, total);
    }
  }
  return records;
}

export interface IdeasSummary {
  model: string;
  runs: number;
  succeeded: number;
  successRate: number;
  averageScore: number;
  averageCalls: number;
  averageSeconds: number;
  topProblems: { problem: string; count: number }[];
}

export function summarizeIdeas(records: IdeasRecord[]): IdeasSummary[] {
  return [...new Set(records.map(record => record.model))].map(model => {
    const own = records.filter(record => record.model === model);
    const done = own.filter(record => record.score);
    const problems = new Map<string, number>();
    for (const record of own) if (record.error) problems.set(record.error, (problems.get(record.error) ?? 0) + 1);
    return {
      model,
      runs: own.length,
      succeeded: done.length,
      successRate: own.length ? done.length / own.length : 0,
      averageScore: mean(done.map(record => record.score!.score)),
      averageCalls: mean(own.map(record => record.calls)),
      averageSeconds: mean(own.map(record => record.ms / 1000)),
      topProblems: [...problems.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([problem, count]) => ({ problem, count })),
    };
  });
}

export function formatIdeasReport(records: IdeasRecord[], meta: { startedAt: string; focus?: string }) {
  const summary = summarizeIdeas(records);
  const lines = [
    "# Avaliação do Peregrino: ideias",
    "",
    `Rodada em ${meta.startedAt}${meta.focus ? `, enfoque: ${meta.focus}` : ""}. Primeira rodada de cada trecho. A nota mede variedade entre as ideias, vocabulário reformado, Cristo e graça presentes, tamanho dos parágrafos e a pergunta. Ela não julga a teologia: leia as ideias abaixo.`,
    "",
    "## Resumo por modelo",
    "",
    "| Modelo | Concluídos | Nota média | Pedidos por rodada | Tempo médio |",
    "|---|---|---|---|---|",
    ...summary.map(item => `| ${item.model} | ${item.succeeded}/${item.runs} (${percent(item.successRate)}) | ${item.averageScore.toFixed(0)} | ${item.averageCalls.toFixed(1)} | ${item.averageSeconds.toFixed(1)} s |`),
    "",
  ];
  for (const item of summary) {
    if (item.topProblems.length) lines.push(`Problemas mais comuns em ${item.model}: ${item.topProblems.map(problem => `${problem.problem} (${problem.count})`).join("; ")}.`, "");
  }
  lines.push("## Ideias", "");
  for (const record of records) {
    lines.push(`### ${record.reference} · ${record.model}`, "");
    if (!record.result || !record.score) { lines.push(`Não concluiu: ${record.error}`, ""); continue; }
    const score = record.score;
    lines.push(`Nota ${score.score}/100 · ${score.ideas} ideias · parágrafo médio de ${score.averageLength.toFixed(0)} caracteres · maior semelhança entre ideias ${percent(score.maxOverlap)} · ${record.calls} pedidos · ${(record.ms / 1000).toFixed(1)} s`, "");
    record.result.ideas.forEach((idea, index) => lines.push(`${index + 1}. **${idea.title}**. ${idea.explanation}`));
    lines.push("", "Orações:", "", ...record.result.prayers.map(prayer => `- **${prayer.title}**. ${prayer.explanation}`), "", `Pergunta: ${record.result.question}`, "");
  }
  return lines.join("\n");
}
