import { runPeregrinoField, type PeregrinoField } from "./peregrino";
import { checkPeregrinoText, peregrinoAvoid, peregrinoExamples, peregrinoLimits, peregrinoVocabulary } from "./peregrino-style";

/**
 * Offline scoring for Peregrino output. It measures what code can measure:
 * limits, voice, structure, vocabulary and copying. It cannot judge whether a
 * text is good theology, so the report always lists the raw texts for the owner.
 */

const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export interface TextScore {
  field: PeregrinoField;
  length: number;
  withinLimit: boolean;
  inTargetBand: boolean;
  problem: string | null;
  contrast: boolean;
  opensWithInvocation: boolean;
  endsWithAmen: boolean;
  paragraphs: number;
  vocabulary: string[];
  avoided: string[];
  copyRatio: number;
  score: number;
}

const targetBand = { reflection: [380, 480], prayer: [110, 200] } as const;

function shingles(text: string, size = 5) {
  const words = fold(text).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const set = new Set<string>();
  for (let i = 0; i + size <= words.length; i += 1) set.add(words.slice(i, i + size).join(" "));
  return set;
}

/** Share of the text's 5-word runs found in the closest approved example (0 to 1). */
export function copyRatio(field: PeregrinoField, text: string) {
  const mine = shingles(text);
  if (!mine.size) return 0;
  let best = 0;
  for (const example of peregrinoExamples) {
    const theirs = shingles(field === "reflection" ? example.reflection : example.prayer);
    let shared = 0;
    for (const run of mine) if (theirs.has(run)) shared += 1;
    best = Math.max(best, shared / mine.size);
  }
  return best;
}

export function scoreText(field: PeregrinoField, rawText: string): TextScore {
  const text = rawText.trim();
  const folded = fold(text);
  const length = text.length;
  const [low, high] = targetBand[field];
  const limit = peregrinoLimits[field].max;
  const problem = checkPeregrinoText(field, text);
  const vocabulary = peregrinoVocabulary.filter(term => folded.includes(fold(term)));
  const avoided = peregrinoAvoid.filter(term => folded.includes(fold(term)));
  const contrast = /(?<![\p{L}])não(?![\p{L}])[^.!?]{0,140}?(?:,|;)?\s*(?:mas|e sim)(?![\p{L}])/iu.test(text);
  const opensWithInvocation = /^(Senhor|Pai),/.test(text);
  const endsWithAmen = /amém\.?$/i.test(text);
  const paragraphs = text.split(/\n\s*\n/).filter(Boolean).length;
  const copied = copyRatio(field, text);
  const withinLimit = length > 0 && length <= limit;
  const inTargetBand = length >= low && length <= high;
  const noCopy = copied < 0.3;

  let score = 0;
  if (withinLimit) score += 15;
  if (!problem) score += 25;
  if (inTargetBand) score += 10;
  if (!avoided.length) score += field === "reflection" ? 10 : 5;
  if (noCopy) score += 5;
  if (field === "reflection") {
    if (contrast) score += 15;
    score += vocabulary.length >= 2 ? 15 : vocabulary.length === 1 ? 8 : 0;
    if (paragraphs >= 1 && paragraphs <= 2) score += 5;
  } else {
    if (opensWithInvocation) score += 15;
    if (endsWithAmen) score += 15;
    if (vocabulary.length >= 1) score += 10;
  }
  return { field, length, withinLimit, inTargetBand, problem, contrast, opensWithInvocation, endsWithAmen, paragraphs, vocabulary, avoided, copyRatio: copied, score };
}

export interface PassageSpec { book: string; chapter: number; first: number; last: number }
export interface Passage { reference: string; scripture: string }
export interface BibleBook { abbrev: string; name: string; chapters: string[][] }

/** Builds the same "N - text" scripture string the server sends, from the repository Bible file. */
export function resolvePassage(books: BibleBook[], spec: PassageSpec): Passage {
  const wanted = fold(spec.book);
  const book = books.find(item => fold(item.name) === wanted || fold(item.abbrev) === wanted);
  if (!book) throw new Error(`Livro não encontrado: ${spec.book}`);
  const verses = book.chapters[spec.chapter - 1];
  if (!verses) throw new Error(`Capítulo não encontrado: ${spec.book} ${spec.chapter}`);
  const lines: string[] = [];
  for (let number = spec.first; number <= spec.last; number += 1) {
    const text = verses[number - 1];
    if (text === undefined) throw new Error(`Versículo não encontrado: ${spec.book} ${spec.chapter}:${number}`);
    lines.push(`${number} - ${text}`);
  }
  const range = spec.first === spec.last ? `${spec.first}` : `${spec.first}–${spec.last}`;
  return { reference: `${book.name} ${spec.chapter}:${range}`, scripture: lines.join("\n") };
}

/** Passages chosen to differ from the approved examples, so copying shows up. */
export const defaultPassages: PassageSpec[] = [
  { book: "Salmos", chapter: 46, first: 1, last: 3 },
  { book: "Isaías", chapter: 40, first: 28, last: 31 },
  { book: "João", chapter: 15, first: 1, last: 5 },
  { book: "Filipenses", chapter: 4, first: 6, last: 7 },
  { book: "1 Pedro", chapter: 5, first: 6, last: 7 },
  { book: "Hebreus", chapter: 12, first: 1, last: 2 },
  { book: "Tiago", chapter: 1, first: 2, last: 4 },
  { book: "Lamentações de Jeremias", chapter: 3, first: 22, last: 23 },
];

export interface EvalRecord {
  model: string;
  reference: string;
  field: PeregrinoField;
  text: string | null;
  error: string | null;
  calls: number;
  ms: number;
  score: TextScore | null;
}

export interface EvalOptions {
  models: string[];
  passages: Passage[];
  fields: PeregrinoField[];
  focus?: string;
  /** Builds the model call for one model. It must throw on a failed request. */
  complete(model: string): (messages: { role: "system" | "user"; content: string }[]) => Promise<string>;
  now?: () => number;
  onProgress?(record: EvalRecord, done: number, total: number): void;
}

/** Runs the real three-stage pipeline for each model, passage and text, one at a time. */
export async function evaluate(options: EvalOptions): Promise<EvalRecord[]> {
  const now = options.now ?? Date.now;
  const records: EvalRecord[] = [];
  const total = options.models.length * options.passages.length * options.fields.length;
  for (const model of options.models) {
    const call = options.complete(model);
    for (const passage of options.passages) {
      for (const field of options.fields) {
        let calls = 0;
        const started = now();
        let text: string | null = null;
        let error: string | null = null;
        try {
          text = await runPeregrinoField(async messages => { calls += 1; return call(messages); }, field, { ...passage, focus: options.focus });
        } catch (cause) {
          error = cause instanceof Error ? cause.message : String(cause);
        }
        const record: EvalRecord = { model, reference: passage.reference, field, text, error, calls, ms: now() - started, score: text ? scoreText(field, text) : null };
        records.push(record);
        options.onProgress?.(record, records.length, total);
      }
    }
  }
  return records;
}

export interface ModelSummary {
  model: string;
  runs: number;
  succeeded: number;
  successRate: number;
  averageScore: number;
  averageLength: number;
  averageCalls: number;
  averageSeconds: number;
  copied: number;
  topProblems: { problem: string; count: number }[];
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

export function summarize(records: EvalRecord[]): ModelSummary[] {
  const models = [...new Set(records.map(record => record.model))];
  return models.map(model => {
    const own = records.filter(record => record.model === model);
    const done = own.filter(record => record.score);
    const problems = new Map<string, number>();
    for (const record of own) {
      const reason = record.error ?? record.score?.problem;
      if (reason) problems.set(reason, (problems.get(reason) ?? 0) + 1);
    }
    return {
      model,
      runs: own.length,
      succeeded: done.length,
      successRate: own.length ? done.length / own.length : 0,
      averageScore: mean(done.map(record => record.score!.score)),
      averageLength: mean(done.map(record => record.score!.length)),
      averageCalls: mean(own.map(record => record.calls)),
      averageSeconds: mean(own.map(record => record.ms / 1000)),
      copied: done.filter(record => record.score!.copyRatio >= 0.3).length,
      topProblems: [...problems.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([problem, count]) => ({ problem, count })),
    };
  });
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function formatReport(records: EvalRecord[], meta: { startedAt: string; focus?: string }) {
  const summary = summarize(records);
  const lines = [
    "# Avaliação do Peregrino",
    "",
    `Rodada em ${meta.startedAt}${meta.focus ? `, enfoque: ${meta.focus}` : ""}. A nota mede só o que o código consegue medir (limites, voz, estrutura, vocabulário e cópia dos exemplos). Ela não julga a teologia: leia os textos abaixo.`,
    "",
    "## Resumo por modelo",
    "",
    "| Modelo | Concluídos | Nota média | Tamanho médio | Pedidos por texto | Tempo médio | Copiou exemplo |",
    "|---|---|---|---|---|---|---|",
    ...summary.map(item => `| ${item.model} | ${item.succeeded}/${item.runs} (${percent(item.successRate)}) | ${item.averageScore.toFixed(0)} | ${item.averageLength.toFixed(0)} | ${item.averageCalls.toFixed(1)} | ${item.averageSeconds.toFixed(1)} s | ${item.copied} |`),
    "",
  ];
  for (const item of summary) {
    if (!item.topProblems.length) continue;
    lines.push(`Problemas mais comuns em ${item.model}: ${item.topProblems.map(problem => `${problem.problem} (${problem.count})`).join("; ")}.`, "");
  }
  lines.push("## Textos", "");
  for (const record of records) {
    lines.push(`### ${record.reference} · ${record.field === "reflection" ? "meditação" : "oração"} · ${record.model}`, "");
    if (record.score) {
      const score = record.score;
      lines.push(`Nota ${score.score}/100 · ${score.length} caracteres · ${record.calls} pedidos · ${(record.ms / 1000).toFixed(1)} s${score.problem ? ` · problema: ${score.problem}` : ""}${score.copyRatio >= 0.3 ? " · copiou um exemplo" : ""}`, "", record.text!.split("\n").map(line => `> ${line}`).join("\n"), "");
    } else {
      lines.push(`Não concluiu: ${record.error}`, "");
    }
  }
  return lines.join("\n");
}
