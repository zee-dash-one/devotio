import { describe, expect, it, vi } from "vitest";
import type { PeregrinoExploreInput, PeregrinoIdeas } from "domain/core";
import { createPeregrinoExplore, exploreAttempts, exploreRetryPauses, type ExploreResult, type ExploreState } from "./pages/peregrino-explore";

const make = (tag: string): ExploreResult => ({
  ideas: [1, 2, 3].map(number => ({ title: `${tag} ideia ${number}`, explanation: `A abordagem ${tag} ${number} explica um caminho.` })),
  prayers: [1, 2].map(number => ({ title: `${tag} oração ${number}`, explanation: `A oração ${tag} ${number} pediria algo.` })),
  question: `Pergunta ${tag}?`,
  model: "m",
});
type Script = (input: PeregrinoExploreInput, call: number) => Promise<ExploreResult> | ExploreResult;

function setup(script?: Script) {
  const inputs: PeregrinoExploreInput[] = [];
  const pauses: number[] = [];
  const states: ExploreState[] = [];
  const explore = vi.fn(async (input: PeregrinoExploreInput) => {
    inputs.push(input);
    return script ? script(input, inputs.length) : make(`r${inputs.length}`);
  });
  const run = createPeregrinoExplore({ explore, sleep: async ms => { pauses.push(ms); }, onChange: state => states.push(state) });
  return { run, inputs, pauses, states, explore };
}
const fail = (message = "Parou ao montar as ideias: chamada ao modelo.") => Promise.reject(new Error(message));

describe("Peregrino explore rounds", () => {
  it("brings the first round with no history and keeps the focus", async () => {
    const { run, inputs } = setup();
    await run.start({ focus: "acolher quem está cansado" });
    expect(inputs).toEqual([{ focus: "acolher quem está cansado", rounds: [] }]);
    const state = run.state();
    expect(state).toMatchObject({ phase: "ready", round: 1, path: null, limitReached: false });
    expect(state.current?.ideas).toHaveLength(3);
    expect(state.current?.prayers).toHaveLength(2);
  });

  it("sends only titles, question, answer and direction of earlier rounds, never the paragraphs", async () => {
    const { run, inputs } = setup();
    await run.start();
    await run.next({ direction: "narrow", answer: "  para quem está em crise  " });
    expect(inputs[1]).toMatchObject({ direction: "narrow", answer: "para quem está em crise" });
    expect(inputs[1].rounds).toEqual([{
      ideas: ["r1 ideia 1", "r1 ideia 2", "r1 ideia 3"], prayers: ["r1 oração 1", "r1 oração 2"], question: "Pergunta r1?", answer: "para quem está em crise", direction: "narrow",
    }]);
    expect(JSON.stringify(inputs[1])).not.toContain("explica um caminho");
    await run.next({ direction: "redirect" });
    expect(inputs[2].rounds).toHaveLength(2);
    expect(inputs[2].rounds?.[1]).toEqual({ ideas: ["r2 ideia 1", "r2 ideia 2", "r2 ideia 3"], prayers: ["r2 oração 1", "r2 oração 2"], question: "Pergunta r2?", direction: "redirect" });
    expect(inputs[2]).not.toHaveProperty("answer");
    expect(run.state().round).toBe(3);
  });

  it("marks the path once, sends it from then on and ignores a second mark", async () => {
    const { run, inputs } = setup();
    await run.start();
    expect(run.markPath(1)).toBe(true);
    expect(run.state().path).toBe("r1 ideia 2");
    expect(run.markPath(0)).toBe(false);
    expect(run.markPath(9)).toBe(false);
    expect(run.state().path).toBe("r1 ideia 2");
    await run.next({ direction: "narrow" });
    expect(inputs[1].path).toBe("r1 ideia 2");
    await run.next({ direction: "broaden" });
    expect(inputs[2].path).toBe("r1 ideia 2");
    expect(run.markPath(0)).toBe(false);
  });

  it("does not mark a path while nothing is ready or after a reset it can be marked again", async () => {
    const { run } = setup();
    expect(run.markPath(0)).toBe(false);
    await run.start();
    run.markPath(0);
    run.reset();
    expect(run.state().path).toBeNull();
    await run.start();
    expect(run.markPath(2)).toBe(true);
    expect(run.state().path).toBe("r2 ideia 3");
  });

  it("stops at five rounds and refuses a sixth", async () => {
    const { run, explore } = setup();
    await run.start();
    for (let i = 0; i < 4; i += 1) await run.next({ direction: "broaden" });
    expect(run.state()).toMatchObject({ round: 5, limitReached: true, phase: "ready" });
    expect(explore).toHaveBeenCalledTimes(5);
    await run.next({ direction: "broaden" });
    expect(explore).toHaveBeenCalledTimes(5);
    expect(explore.mock.calls[4][0].rounds).toHaveLength(4);
  });

  it("retries a failing request by itself and goes on", async () => {
    const { run, pauses, states } = setup((_input, call) => call <= 2 ? fail() : make("ok"));
    await run.start();
    expect(run.state()).toMatchObject({ phase: "ready", round: 1 });
    expect(pauses).toEqual(exploreRetryPauses.slice(0, 2));
    expect(Math.max(...states.map(state => state.attempt))).toBe(exploreAttempts);
  });

  it("pauses after three failures with the cause, keeping the earlier ideas", async () => {
    const { run, explore } = setup((_input, call) => call === 1 ? make("r1") : fail("Parou ao montar as ideias: chamada ao modelo. O Peregrino está com muitas solicitações agora."));
    await run.start();
    await run.next({ direction: "narrow", answer: "crise" });
    const state = run.state();
    expect(state.phase).toBe("paused");
    expect(state.paused?.message).toContain("muitas solicitações");
    expect(state.current?.ideas[0].title).toBe("r1 ideia 1");
    expect(state.round).toBe(1);
    expect(explore).toHaveBeenCalledTimes(1 + exploreAttempts);
  });

  it("tries once more with exactly the same request and moves on when it works", async () => {
    let broken = true;
    const { run, inputs } = setup((_input, call) => call === 1 ? make("r1") : broken ? fail() : make("r2"));
    await run.start();
    await run.next({ direction: "narrow", answer: "crise" });
    const before = inputs.length;
    broken = false;
    await run.force();
    expect(inputs.length - before).toBe(1);
    expect(inputs.at(-1)).toEqual(inputs[1]);
    expect(run.state()).toMatchObject({ phase: "ready", round: 2 });
    expect(run.state().current?.ideas[0].title).toBe("r2 ideia 1");
  });

  it("makes a single attempt when forced and pauses again if it fails", async () => {
    const { run, inputs } = setup((_input, call) => call === 1 ? make("r1") : fail());
    await run.start();
    await run.next({ direction: "broaden" });
    const before = inputs.length;
    await run.force();
    expect(inputs.length - before).toBe(1);
    expect(run.state().phase).toBe("paused");
  });

  it("goes back to the earlier ideas after a failure without losing the round", async () => {
    const { run } = setup((_input, call) => call === 1 ? make("r1") : fail());
    await run.start();
    await run.next({ direction: "broaden" });
    run.back();
    expect(run.state()).toMatchObject({ phase: "ready", round: 1, paused: null });
    expect(run.state().current?.question).toBe("Pergunta r1?");
  });

  it("offers no way back when the very first round failed, and starting again begins clean", async () => {
    let healthy = false;
    const { run, inputs } = setup(() => healthy ? make("ok") : fail());
    await run.start();
    expect(run.state()).toMatchObject({ phase: "paused", current: null });
    run.back();
    expect(run.state().phase).toBe("paused");
    healthy = true;
    run.reset();
    await run.start({ focus: "novo" });
    expect(inputs.at(-1)).toEqual({ focus: "novo", rounds: [] });
    expect(run.state()).toMatchObject({ phase: "ready", round: 1 });
  });

  it("stops asking the model once cancelled and ignores the late answer", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const { run, explore } = setup(async () => { await gate; return make("tarde"); });
    const running = run.start();
    await Promise.resolve();
    run.cancel();
    release();
    await running;
    expect(explore).toHaveBeenCalledTimes(1);
    expect(run.state()).toMatchObject({ phase: "idle", current: null, round: 0 });
  });

  it("does nothing for the next round before ideas are ready", async () => {
    const { run, explore } = setup();
    await run.next({ direction: "broaden" });
    await run.force();
    run.back();
    expect(explore).not.toHaveBeenCalled();
    expect(run.state().phase).toBe("idle");
  });

  it("hands back ideas that fit the contract the screen draws", async () => {
    const { run } = setup();
    await run.start();
    const current: PeregrinoIdeas | null = run.state().current;
    expect(current).not.toHaveProperty("model");
  });
});
