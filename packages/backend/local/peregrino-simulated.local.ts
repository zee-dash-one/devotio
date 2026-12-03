import { PeregrinoCallError, peregrinoApproachExamples, peregrinoExamples, pickExamples, type PeregrinoField } from "../../domain/index";

/**
 * Local stand-in for the model call. Start the dev server with PEREGRINO_SIMULATED=1
 * and Peregrino needs no OpenRouter key and no network: only the call to the model
 * is replaced, so prompts, parsing, checks, retries and failure messages are the real ones.
 *
 * Put markers in the "Enfoque" box to rehearse trouble:
 *   falhar:N   the next N calls fail (3 shows the retry, 4 pauses the run, 5 needs the force button)
 *   formato:N  the next N answers break the rules, as a model that ignores the guide would
 *   lento:MS   each call waits MS milliseconds (at most 5000), to watch the steps run
 * In the ideas mode each marker is counted once per Enfoque text: change a word to rehearse again.
 */
export function isPeregrinoSimulated(env: Record<string, string | undefined> = process.env) {
  return env.PEREGRINO_SIMULATED === "1";
}

const maxDelay = 5000;
const marker = (focus: string, name: string) => {
  const found = new RegExp(`${name}:(\\d+)`, "i").exec(focus);
  return found ? Math.min(Number(found[1]), name === "lento" ? maxDelay : 99) : 0;
};

export class SimulatedPeregrino {
  private readonly pending = new Map<string, { fail: number; format: number }>();
  constructor(private readonly sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))) {}

  /** Same shape as the real call: takes the chat messages, returns the model's raw answer. */
  call = async (messages: { role: "system" | "user"; content: string }[]): Promise<string> => {
    const request = JSON.parse(messages[1].content) as { modo?: string; rodada?: number; direcao?: string; etapa: string; campo: PeregrinoField; referencia: string; enfoque?: string };
    const focus = request.enfoque ?? "";
    const delay = marker(focus, "lento");
    if (delay) await this.sleep(delay);

    const ideas = request.modo === "ideias";
    const key = `${request.referencia}|${ideas ? "ideias" : request.campo}|${focus}`;
    let state = this.pending.get(key);
    if (!state) {
      state = { fail: marker(focus, "falhar"), format: marker(focus, "formato") };
      this.pending.set(key, state);
    }
    if (state.fail > 0) {
      state.fail -= 1;
      throw new PeregrinoCallError(`Falha simulada (${state.fail} restantes).`, false);
    }
    if (state.format > 0) {
      state.format -= 1;
      if (ideas) return JSON.stringify({ ideas: [{ title: "Pronta", explanation: "Nós confiamos no Senhor e ele nos guarda. Amém." }], prayers: [], question: "" });
      return JSON.stringify({ text: "Você precisa confiar em Deus e buscar sua energia interior 🙏", notes: "Resposta simulada fora do formato." });
    }
    if (ideas) return JSON.stringify(simulatedIdeas(request.rodada ?? 1, request.direcao));
    // A finished run starts clean, so the same markers can be rehearsed again.
    if (request.etapa === "polish") this.pending.delete(key);
    const example = pickExamples(request.referencia, 1)[0] ?? peregrinoExamples[0];
    return JSON.stringify({ text: request.campo === "reflection" ? example.reflection : example.prayer, notes: "Texto simulado, sem chamar o modelo." });
  };
}

export const simulatedPeregrino = new SimulatedPeregrino();

const simulatedQuestions = [
  "Quem você imagina lendo este devocional: alguém em crise agora ou alguém que precisa de firmeza antes da crise?",
  "Você prefere enfatizar o consolo que o texto oferece ou o chamado à obediência que ele provoca?",
  "Qual parte do trecho mais o toca hoje, e o que você gostaria que o leitor levasse dela para a semana?",
];

/** Canned ideas built from the approach examples, rotated by round so each round looks different. */
function simulatedIdeas(round: number, direction?: string) {
  const size = peregrinoApproachExamples.length;
  const start = (round - 1) * (direction === "narrow" ? 1 : 2);
  const count = direction === "narrow" ? 3 : 4;
  return {
    ideas: Array.from({ length: count }, (_, index) => peregrinoApproachExamples[(start + index) % size].idea),
    prayers: [0, 1].map(offset => peregrinoApproachExamples[(start + offset) % size].prayer),
    question: simulatedQuestions[(round - 1) % simulatedQuestions.length],
  };
}
