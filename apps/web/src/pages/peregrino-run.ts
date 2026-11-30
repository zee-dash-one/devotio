import { peregrinoStages, peregrinoThinking, validationMessage, type PeregrinoField, type PeregrinoStage } from "domain/core";

/** Automatic tries per stage before the run pauses and offers the "try once more" button. */
export const stageAttempts = 3;
export const retryPauses = [1500, 4000];

export interface StepInput { field: PeregrinoField; stage: PeregrinoStage; text?: string; notes?: string }
export interface StepResult { text: string; notes: string; thinking: string }
export interface TraceItem { key: string; thinking: string; state: "run" | "done" | "error"; attempt: number }
export interface PausedRun { field: PeregrinoField; stage: PeregrinoStage; message: string; canUseDraft: boolean }
export interface RunSnapshot {
  phase: "idle" | "running" | "paused" | "done";
  trace: TraceItem[];
  results: Partial<Record<PeregrinoField, { text: string; partial: boolean }>>;
  paused: PausedRun | null;
}

export interface RunDeps {
  step(input: StepInput): Promise<StepResult>;
  sleep(ms: number): Promise<void>;
  onChange(snapshot: RunSnapshot): void;
}

const empty = (): RunSnapshot => ({ phase: "idle", trace: [], results: {}, paused: null });

/**
 * Runs the writing stages one request at a time. A failing stage retries by
 * itself; after three failures it pauses, keeping everything written so far,
 * and waits for the person: try once more, use the draft, or start over.
 */
export function createPeregrinoRun(deps: RunDeps) {
  let snapshot = empty();
  let queue: PeregrinoField[] = [];
  let cursor = { field: 0, stage: 0 };
  let text = "";
  let notes = "";
  let generation = 0;

  const emit = (patch: Partial<RunSnapshot>) => { snapshot = { ...snapshot, ...patch }; deps.onChange(snapshot); };
  const mark = (key: string, thinking: string, state: TraceItem["state"], attempt: number) => {
    const trace = snapshot.trace.some(item => item.key === key)
      ? snapshot.trace.map(item => item.key === key ? { key, thinking, state, attempt } : item)
      : [...snapshot.trace, { key, thinking, state, attempt }];
    emit({ trace });
  };

  /** Tries one stage up to `attempts` times. Returns the error message when all fail. */
  async function attemptStage(field: PeregrinoField, stage: PeregrinoStage, attempts: number, run: number): Promise<string | null> {
    const key = `${field}:${stage}`;
    let last = "";
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      if (run !== generation) return "cancelled";
      mark(key, peregrinoThinking(stage, field), "run", attempt);
      try {
        const step = await deps.step({ field, stage, text: text || undefined, notes: notes || undefined });
        if (run !== generation) return "cancelled";
        text = step.text;
        notes = step.notes;
        mark(key, step.thinking, "done", attempt);
        return null;
      } catch (cause) {
        last = validationMessage(cause);
        if (run !== generation) return "cancelled";
        mark(key, peregrinoThinking(stage, field), attempt < attempts ? "run" : "error", attempt);
        if (attempt < attempts) await deps.sleep(retryPauses[Math.min(attempt - 1, retryPauses.length - 1)]);
      }
    }
    return last || "Falha sem detalhe.";
  }

  async function drive(run: number, firstAttempts = stageAttempts) {
    emit({ phase: "running", paused: null });
    let attempts = firstAttempts;
    while (cursor.field < queue.length) {
      const field = queue[cursor.field];
      while (cursor.stage < peregrinoStages.length) {
        const stage = peregrinoStages[cursor.stage];
        const failure = await attemptStage(field, stage, attempts, run);
        attempts = stageAttempts;
        if (failure === "cancelled") return;
        if (failure) {
          emit({ phase: "paused", paused: { field, stage, message: failure, canUseDraft: !!text } });
          return;
        }
        cursor.stage += 1;
      }
      emit({ results: { ...snapshot.results, [field]: { text, partial: false } } });
      cursor = { field: cursor.field + 1, stage: 0 };
      text = "";
      notes = "";
    }
    emit({ phase: "done", paused: null });
  }

  return {
    snapshot: () => snapshot,
    /** Starts from scratch for the requested texts. */
    start(fields: PeregrinoField[]) {
      generation += 1;
      queue = fields;
      cursor = { field: 0, stage: 0 };
      text = ""; notes = "";
      snapshot = empty();
      return drive(generation);
    },
    /** One more try of the stage that stopped, with everything written so far kept. */
    force() {
      if (snapshot.phase !== "paused") return Promise.resolve();
      generation += 1;
      return drive(generation, 1);
    },
    /** Accepts the last text that passed a stage instead of the finished one. */
    useDraft() {
      const paused = snapshot.paused;
      if (!paused || !text) return;
      generation += 1;
      emit({ results: { ...snapshot.results, [paused.field]: { text, partial: true } }, paused: null });
      cursor = { field: cursor.field + 1, stage: 0 };
      text = ""; notes = "";
      return drive(generation);
    },
    /** Regenerates one text and keeps the others. */
    redo(field: PeregrinoField) {
      generation += 1;
      const { [field]: _removed, ...kept } = snapshot.results;
      void _removed;
      queue = [field];
      cursor = { field: 0, stage: 0 };
      text = ""; notes = "";
      snapshot = { ...empty(), results: kept };
      return drive(generation);
    },
    cancel() { generation += 1; emit({ phase: snapshot.paused ? "paused" : "idle" }); },
    reset() { generation += 1; queue = []; text = ""; notes = ""; snapshot = empty(); deps.onChange(snapshot); },
  };
}
