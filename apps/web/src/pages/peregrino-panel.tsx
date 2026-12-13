import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Feather } from "lucide-react";
import { exploreRoundLimitMessage, ideasLimits, peregrinoDirectionLabels, peregrinoDirections, peregrinoSelection, type BibleSelection } from "domain/core";
import { useApp } from "../context";
import { ErrorMessage } from "../components";
import { Button, IconButton } from "../ui/button";
import { createPeregrinoExplore, exploreAttempts, type ExploreState } from "./peregrino-explore";
import { useFloatingDrawer } from "../ui/floating-drawer";

const idle: ExploreState = { phase: "idle", round: 0, current: null, path: null, attempt: 0, paused: null, limitReached: false };
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Peregrino as a mentor. It never hands over finished text: each round brings ideas
 * for the meditation, ideas for the prayer and one question, and the author steers
 * the next round by answering it.
 */
export function PeregrinoPanel({ selection, date, pause = sleep }: {
  selection?: BibleSelection;
  date?: string;
  /** Wait between automatic tries. Tests replace it so they do not really wait. */
  pause?: (ms: number) => Promise<void>;
}) {
  const app = useApp();
  const system = app.repository?.system;
  const titleId = useId();
  const dockRef = useRef<HTMLDivElement>(null);
  const drawer = useFloatingDrawer();
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [focus, setFocus] = useState("");
  const [answer, setAnswer] = useState("");
  const [state, setState] = useState<ExploreState>(idle);
  const latest = useRef({ selection, date, system });
  latest.current = { selection, date, system };
  const ready = Boolean(selection || date);

  const run = useMemo(() => createPeregrinoExplore({
    sleep: ms => pause(ms),
    onChange: setState,
    explore: input => {
      const { selection: chosen, date: day, system: current } = latest.current;
      return current!.peregrinoExplore({ selection: chosen ? peregrinoSelection(chosen) : undefined, date: day, ...input });
    },
  }), [pause]);
  useEffect(() => () => run.cancel(), [run]);
  // A new round brings the panel back to the top.
  useEffect(() => { panelRef.current?.scrollTo?.({ top: 0 }); }, [state.round]);
  // The answer is cleared as the round is sent, so the old text never shows next to new ideas.
  function nextRound(direction: (typeof peregrinoDirections)[number]) {
    const text = answer;
    setAnswer("");
    void run.next({ direction, answer: text, focus });
  }

  useEffect(() => {
    if (!system) return;
    let active = true;
    system.peregrinoStatus().then(value => { if (active) setConfigured(value.configured); }).catch(() => { if (active) setConfigured(null); });
    return () => { active = false; };
  }, [system]);
  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>("button, textarea, a")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      dockRef.current?.querySelector<HTMLButtonElement>(".peregrino-launcher")?.focus();
    };
  }, [open]);
  if (!system) return null;

  const { current } = state;
  const showStart = configured && ready && state.phase === "idle";
  const showIdeas = current && state.phase === "ready";

  return (
    <div className="peregrino-dock" ref={dockRef}>
      {open && (
        <div className="peregrino-balloon peregrino-panel" role="dialog" aria-labelledby={titleId} ref={panelRef}>
          <p id={titleId} className="peregrino-greeting">
            Peregrino{state.round > 0 && <span className="caption"> · Rodada {state.round} de {ideasLimits.rounds}</span>}
          </p>
          {configured === false && (
            <p role="status">Ainda não há chave. {app.localProfile?.superuser || app.pilotAccess?.superuser ? <Link to="/sistema/peregrino">Informar a chave</Link> : "Peça a um superusuário para informar a chave do OpenRouter."}</p>
          )}
          {configured !== false && !ready && (
            <p role="status">Escolha o trecho na Bíblia. Eu trago ideias de como abordá-lo.</p>
          )}
          {showStart && (
            <>
              <p>Eu não escrevo o devocional. Trago de 3 a 5 ideias de como abordar o trecho, 2 ideias de oração e uma pergunta para você.</p>
              <label className="field">
                <span>Enfoque, se quiser</span>
                <textarea rows={2} maxLength={160} value={focus} placeholder="Por exemplo: acolher quem está cansado" onChange={event => setFocus(event.target.value)} />
              </label>
              <div className="peregrino-questions">
                <Button type="button" onClick={() => void run.start({ focus })}>Trazer ideias</Button>
              </div>
            </>
          )}
          {state.phase === "running" && (
            <>
              <ol className="peregrino-trace" aria-live="polite" aria-label="Caminho do Peregrino">
                <li data-state="run">Pensando nas ideias{state.attempt > 1 ? ` · tentativa ${state.attempt} de ${exploreAttempts}` : ""}</li>
              </ol>
              <div className="peregrino-questions">
                <Button type="button" variant="ghost" onClick={() => run.cancel()}>Parar</Button>
              </div>
            </>
          )}
          {state.phase === "paused" && state.paused && (
            <>
              <ErrorMessage message={`Parei depois de ${exploreAttempts} tentativas. ${state.paused.message}`} />
              <div className="peregrino-questions">
                <Button type="button" onClick={() => void run.force()}>Tentar mais uma vez</Button>
                {current && <Button type="button" variant="secondary" onClick={() => run.back()}>Voltar às ideias</Button>}
                <Button type="button" variant="ghost" onClick={() => run.reset()}>Recomeçar</Button>
              </div>
            </>
          )}
          {showIdeas && (
            <>
              {state.path && <p className="peregrino-path" role="status">Caminho escolhido: <strong>{state.path}</strong></p>}
              <section className="peregrino-ideas" aria-label="Ideias para a meditação">
                <h3>Ideias para a meditação</h3>
                <ol>
                  {current.ideas.map((idea, index) => (
                    <li key={idea.title} className="peregrino-idea">
                      <h4>{idea.title}</h4>
                      <p>{idea.explanation}</p>
                      {!state.path && <Button type="button" variant="ghost" onClick={() => run.markPath(index)}>Este caminho</Button>}
                    </li>
                  ))}
                </ol>
              </section>
              <section className="peregrino-ideas" aria-label="Ideias de oração">
                <h3>Ideias de oração</h3>
                <ul>
                  {current.prayers.map(prayer => (
                    <li key={prayer.title} className="peregrino-idea">
                      <h4>{prayer.title}</h4>
                      <p>{prayer.explanation}</p>
                    </li>
                  ))}
                </ul>
              </section>
              {state.limitReached ? (
                <>
                  <p role="status">{exploreRoundLimitMessage}</p>
                  <div className="peregrino-questions">
                    <Button type="button" onClick={() => run.reset()}>Recomeçar</Button>
                  </div>
                </>
              ) : (
                <section className="peregrino-answer" aria-label="Pergunta do Peregrino">
                  <h3>Pergunta do Peregrino</h3>
                  <p>{current.question}</p>
                  <label className="field">
                    <span>Sua resposta, se quiser</span>
                    <textarea rows={3} maxLength={ideasLimits.answer} value={answer} onChange={event => setAnswer(event.target.value)} />
                  </label>
                  <p className="caption">{answer.length}/{ideasLimits.answer}</p>
                  <div className="peregrino-questions">
                    {peregrinoDirections.map(direction => (
                      <Button key={direction} type="button" variant={direction === "broaden" ? "primary" : "secondary"} onClick={() => nextRound(direction)}>{peregrinoDirectionLabels[direction]}</Button>
                    ))}
                    <Button type="button" variant="ghost" onClick={() => run.reset()}>Recomeçar</Button>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
      <IconButton type="button" {...drawer} className="peregrino-launcher" aria-label="Peregrino" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <Feather size={22} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
