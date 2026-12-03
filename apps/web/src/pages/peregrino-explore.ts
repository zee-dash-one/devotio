import {
  ideasLimits, summarizeRound, validationMessage,
  type PeregrinoDirection, type PeregrinoExploreInput, type PeregrinoIdeas, type PeregrinoRoundSummary,
} from "domain/core";

/** Automatic tries for one request before the run pauses and offers the "try once more" button. */
export const exploreAttempts = 3;
export const exploreRetryPauses = [1500, 4000];

export type ExploreResult = PeregrinoIdeas & { model: string };
export interface ExploreState {
  phase: "idle" | "running" | "paused" | "ready";
  /** Answers received so far, from 0 to the limit. */
  round: number;
  current: PeregrinoIdeas | null;
  /** The one idea the author marked as the path. It can be set once and clears only on reset. */
  path: string | null;
  attempt: number;
  paused: { message: string } | null;
  limitReached: boolean;
}
export interface ExploreDeps {
  explore(input: PeregrinoExploreInput): Promise<ExploreResult>;
  sleep(ms: number): Promise<void>;
  onChange(state: ExploreState): void;
}

/** The request being tried, kept so "try once more" repeats exactly the same one. */
interface Pending { focus?: string; direction?: PeregrinoDirection; answer?: string; path?: string; rounds: PeregrinoRoundSummary[] }

/** A request without the keys that carry nothing, so empty fields are never sent. */
function request(fields: Pending): Pending {
  const focus = fields.focus?.trim();
  return { ...(focus ? { focus } : {}), ...(fields.direction ? { direction: fields.direction } : {}), ...(fields.answer ? { answer: fields.answer } : {}), ...(fields.path ? { path: fields.path } : {}), rounds: fields.rounds };
}

const empty = (): ExploreState => ({ phase: "idle", round: 0, current: null, path: null, attempt: 0, paused: null, limitReached: false });

/**
 * Drives the mentor rounds. Each round is one request. A failing request retries by
 * itself; after three failures it pauses, keeps the earlier ideas, and waits for the
 * author: try once more, go back to the ideas, or start over.
 */
export function createPeregrinoExplore(deps: ExploreDeps) {
  let state = empty();
  let history: PeregrinoRoundSummary[] = [];
  let pending: Pending | null = null;
  let generation = 0;

  const emit = (patch: Partial<ExploreState>) => { state = { ...state, ...patch }; deps.onChange(state); };

  async function attempt(run: number, attempts: number) {
    const request = pending;
    if (!request) return;
    emit({ phase: "running", paused: null, attempt: 1 });
    let last = "";
    for (let number = 1; number <= attempts; number += 1) {
      if (run !== generation) return;
      emit({ attempt: number });
      try {
        const { model: _model, ...result } = await deps.explore(request);
        void _model;
        if (run !== generation) return;
        history = request.rounds;
        pending = null;
        const round = state.round + 1;
        emit({ phase: "ready", round, current: result, attempt: 0, paused: null, limitReached: round >= ideasLimits.rounds });
        return;
      } catch (cause) {
        last = validationMessage(cause);
        if (run !== generation) return;
        if (number < attempts) await deps.sleep(exploreRetryPauses[Math.min(number - 1, exploreRetryPauses.length - 1)]);
      }
    }
    emit({ phase: "paused", attempt: 0, paused: { message: last || "Falha sem detalhe." } });
  }

  return {
    state: () => state,
    /** First round for the passage. */
    start(options: { focus?: string } = {}) {
      generation += 1;
      history = [];
      state = empty();
      pending = request({ focus: options.focus, rounds: [] });
      return attempt(generation, exploreAttempts);
    },
    /** Next round: the current ideas, with the author's answer and direction, join the history. */
    next(options: { direction: PeregrinoDirection; answer?: string; focus?: string }) {
      if (state.phase !== "ready" || !state.current || state.limitReached) return Promise.resolve();
      generation += 1;
      const answer = options.answer?.trim() || undefined;
      pending = request({
        focus: options.focus,
        direction: options.direction,
        answer,
        path: state.path ?? undefined,
        rounds: [...history, summarizeRound(state.current, { text: answer, direction: options.direction })],
      });
      return attempt(generation, exploreAttempts);
    },
    /** One more try of the request that stopped, with the earlier ideas kept. */
    force() {
      if (state.phase !== "paused" || !pending) return Promise.resolve();
      generation += 1;
      return attempt(generation, 1);
    },
    /** Marks one idea as the path. Allowed once; later calls change nothing. */
    markPath(index: number) {
      const idea = state.current?.ideas[index];
      if (state.phase !== "ready" || state.path || !idea) return false;
      emit({ path: idea.title });
      return true;
    },
    /** Gives up the failed request and shows the ideas that were already there. */
    back() {
      if (state.phase !== "paused" || !state.current) return;
      generation += 1;
      pending = null;
      emit({ phase: "ready", paused: null, attempt: 0 });
    },
    cancel() {
      generation += 1;
      if (state.phase === "running") emit({ phase: state.current ? "ready" : "idle", attempt: 0 });
    },
    reset() { generation += 1; history = []; pending = null; state = empty(); deps.onChange(state); },
  };
}
