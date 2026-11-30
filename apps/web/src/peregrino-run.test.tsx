import { describe, expect, it, vi } from "vitest";
import { createPeregrinoRun, retryPauses, stageAttempts, type RunSnapshot, type StepInput } from "./pages/peregrino-run";

type Script = (input: StepInput, call: number) => Promise<{ text: string; notes: string; thinking: string }> | { text: string; notes: string; thinking: string };

function setup(script?: Script) {
  const calls: StepInput[] = [];
  const pauses: number[] = [];
  const snapshots: RunSnapshot[] = [];
  const step = vi.fn(async (input: StepInput) => {
    calls.push(input);
    if (script) return script(input, calls.length);
    return { text: `${input.field}-${input.stage}`, notes: "", thinking: `feito ${input.stage}` };
  });
  const run = createPeregrinoRun({ step, sleep: async ms => { pauses.push(ms); }, onChange: snapshot => snapshots.push(snapshot) });
  return { run, calls, pauses, snapshots, step };
}
const fail = (message = "Parou na escrita da meditação: chamada ao modelo.") => Promise.reject(new Error(message));

describe("Peregrino run", () => {
  it("runs write, review and polish for each text, passing the text from stage to stage", async () => {
    const { run, calls } = setup();
    await run.start(["reflection", "prayer"]);
    expect(calls.map(call => `${call.field}:${call.stage}`)).toEqual([
      "reflection:draft", "reflection:review", "reflection:polish", "prayer:draft", "prayer:review", "prayer:polish",
    ]);
    expect(calls[0].text).toBeUndefined();
    expect(calls[1].text).toBe("reflection-draft");
    expect(calls[2].text).toBe("reflection-review");
    expect(calls[3].text).toBeUndefined();
    expect(run.snapshot().phase).toBe("done");
    expect(run.snapshot().results).toEqual({ reflection: { text: "reflection-polish", partial: false }, prayer: { text: "prayer-polish", partial: false } });
    expect(run.snapshot().trace.every(item => item.state === "done")).toBe(true);
  });

  it("retries a failing stage by itself and goes on", async () => {
    const { run, pauses, snapshots } = setup((_input, call) => call <= 2 ? fail() : { text: "ok", notes: "", thinking: "feito" });
    await run.start(["reflection"]);
    expect(run.snapshot().phase).toBe("done");
    expect(pauses).toEqual(retryPauses.slice(0, 2));
    const attempts = snapshots.flatMap(snapshot => snapshot.trace).filter(item => item.key === "reflection:draft").map(item => item.attempt);
    expect(Math.max(...attempts)).toBe(3);
  });

  it("pauses after three failures, keeps what was written and shows the cause", async () => {
    const { run, calls, snapshots } = setup((input) => input.stage === "review" ? fail("Parou na revisão da meditação: chamada ao modelo. O Peregrino está com muitas solicitações agora.") : { text: "rascunho", notes: "n", thinking: "feito" });
    await run.start(["reflection", "prayer"]);
    const state = run.snapshot();
    expect(state.phase).toBe("paused");
    expect(state.paused).toMatchObject({ field: "reflection", stage: "review", canUseDraft: true });
    expect(state.paused?.message).toContain("muitas solicitações");
    expect(calls.filter(call => call.stage === "review")).toHaveLength(stageAttempts);
    expect(state.trace.find(item => item.key === "reflection:review")?.state).toBe("error");
    expect(snapshots.at(-1)?.phase).toBe("paused");
    expect(calls.some(call => call.field === "prayer")).toBe(false);
  });

  it("offers no draft when the very first stage failed", async () => {
    const { run } = setup(() => fail());
    await run.start(["reflection"]);
    expect(run.snapshot().paused).toMatchObject({ stage: "draft", canUseDraft: false });
    run.useDraft();
    expect(run.snapshot().phase).toBe("paused");
  });

  it("tries once more from the stage that stopped, with the earlier text kept", async () => {
    let broken = true;
    const { run, calls } = setup((input) => input.stage === "review" && broken ? fail() : { text: `${input.field}-${input.stage}`, notes: "", thinking: "feito" });
    await run.start(["reflection"]);
    expect(run.snapshot().phase).toBe("paused");
    const before = calls.length;
    broken = false;
    await run.force();
    expect(run.snapshot().phase).toBe("done");
    const resumed = calls.slice(before);
    expect(resumed.map(call => call.stage)).toEqual(["review", "polish"]);
    expect(resumed[0].text).toBe("reflection-draft");
    expect(run.snapshot().results.reflection).toEqual({ text: "reflection-polish", partial: false });
  });

  it("makes a single attempt when forced and pauses again if it fails, then allows another", async () => {
    let healthy = false;
    const { run, calls } = setup((input) => input.stage === "draft" && !healthy ? fail() : { text: "ok", notes: "", thinking: "feito" });
    await run.start(["reflection"]);
    const before = calls.length;
    await run.force();
    expect(calls.length - before).toBe(1);
    expect(run.snapshot().phase).toBe("paused");
    healthy = true;
    await run.force();
    expect(run.snapshot().phase).toBe("done");
  });

  it("uses the last written text and carries on with the next text", async () => {
    const { run, calls } = setup((input) => input.field === "reflection" && input.stage !== "draft" ? fail() : { text: `${input.field}-${input.stage}`, notes: "", thinking: "feito" });
    await run.start(["reflection", "prayer"]);
    expect(run.snapshot().paused?.canUseDraft).toBe(true);
    await run.useDraft();
    const state = run.snapshot();
    expect(state.phase).toBe("done");
    expect(state.results.reflection).toEqual({ text: "reflection-draft", partial: true });
    expect(state.results.prayer).toEqual({ text: "prayer-polish", partial: false });
    expect(calls.filter(call => call.field === "prayer")).toHaveLength(3);
  });

  it("starts over from scratch", async () => {
    let healthy = false;
    const { run, calls } = setup((input) => !healthy ? fail() : { text: `${input.field}-${input.stage}`, notes: "", thinking: "feito" });
    await run.start(["reflection"]);
    healthy = true;
    const before = calls.length;
    await run.start(["reflection"]);
    expect(calls[before].stage).toBe("draft");
    expect(calls[before].text).toBeUndefined();
    expect(run.snapshot()).toMatchObject({ phase: "done", paused: null });
  });

  it("redoes one text and keeps the other", async () => {
    const { run, calls } = setup();
    await run.start(["reflection", "prayer"]);
    const before = calls.length;
    await run.redo("prayer");
    expect(calls.slice(before).every(call => call.field === "prayer")).toBe(true);
    expect(run.snapshot().results.reflection?.text).toBe("reflection-polish");
    expect(run.snapshot().results.prayer?.text).toBe("prayer-polish");
  });

  it("stops asking the model once cancelled", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const { run, calls } = setup(async () => { await gate; return { text: "x", notes: "", thinking: "feito" }; });
    const running = run.start(["reflection", "prayer"]);
    await Promise.resolve();
    run.cancel();
    release();
    await running;
    expect(calls).toHaveLength(1);
    expect(run.snapshot().phase).not.toBe("running");
  });

  it("resets to the idle state", async () => {
    const { run } = setup();
    await run.start(["prayer"]);
    run.reset();
    expect(run.snapshot()).toEqual({ phase: "idle", trace: [], results: {}, paused: null });
  });
});
