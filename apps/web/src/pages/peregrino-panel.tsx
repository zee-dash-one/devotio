import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Feather } from "lucide-react";
import { peregrinoLimit, peregrinoSelection, peregrinoStageName, peregrinoStages, type BibleSelection, type PeregrinoField, type PeregrinoTarget } from "domain/core";
import { useApp } from "../context";
import { ErrorMessage } from "../components";
import { Button, IconButton } from "../ui/button";
import { copyText } from "../share-text";
import { createPeregrinoRun, stageAttempts, type RunSnapshot } from "./peregrino-run";

const questions: { target: PeregrinoTarget; label: string }[] = [
  { target: "reflection", label: "Prepara a meditação" },
  { target: "prayer", label: "Prepara a oração" },
  { target: "both", label: "Prepara os dois" },
];
const fieldLabel: Record<PeregrinoField, string> = { reflection: "Meditação", prayer: "Oração" };
const idle: RunSnapshot = { phase: "idle", trace: [], results: {}, paused: null };
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function PeregrinoPanel({ selection, date, onApply, pause = sleep }: {
  selection?: BibleSelection;
  date?: string;
  /** Wait between automatic tries. Tests replace it so they do not really wait. */
  pause?: (ms: number) => Promise<void>;
  onApply(patch: { reflection?: string; prayerSuggestion?: string }): void;
}) {
  const app = useApp();
  const system = app.repository?.system;
  const titleId = useId();
  const dockRef = useRef<HTMLDivElement>(null);
  const balloonRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [focus, setFocus] = useState("");
  const [notice, setNotice] = useState("");
  const [state, setState] = useState<RunSnapshot>(idle);
  const latest = useRef({ selection, date, focus, system });
  latest.current = { selection, date, focus, system };
  const ready = Boolean(selection || date);

  const run = useMemo(() => createPeregrinoRun({
    sleep: ms => pause(ms),
    onChange: setState,
    step: input => {
      const { selection: chosen, date: day, focus: enfoque, system: current } = latest.current;
      return current!.peregrinoStep({
        selection: chosen ? peregrinoSelection(chosen) : undefined,
        date: day,
        ...(enfoque.trim() ? { focus: enfoque.trim() } : {}),
        ...input,
      });
    },
  }), []);
  useEffect(() => () => run.cancel(), [run]);

  useEffect(() => {
    if (!system) return;
    let active = true;
    system.peregrinoStatus().then(value => { if (active) setConfigured(value.configured); }).catch(() => { if (active) setConfigured(null); });
    return () => { active = false; };
  }, [system]);
  useEffect(() => {
    if (!open) return;
    balloonRef.current?.querySelector<HTMLElement>("button, textarea, a")?.focus();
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

  function send(text: string, to: PeregrinoField) {
    onApply(to === "reflection" ? { reflection: text } : { prayerSuggestion: text });
    setNotice(`Texto enviado para ${to === "reflection" ? "a meditação" : "a oração"}. Você pode editar no campo.`);
  }
  async function copy(text: string) {
    setNotice((await copyText(text)) === "copied" ? "Texto copiado." : "Não foi possível copiar. Selecione o texto e copie manualmente.");
  }
  function begin(target: PeregrinoTarget) {
    setNotice("");
    void run.start(target === "both" ? ["reflection", "prayer"] : [target]);
  }

  const results = (Object.keys(state.results) as PeregrinoField[]).sort((a, b) => (a === "reflection" ? -1 : 1) - (b === "reflection" ? -1 : 1));
  const showStart = configured && ready && (state.phase === "idle" || (state.phase === "done" && results.length === 0));

  return (
    <div className="peregrino-dock" ref={dockRef}>
      {open && (
        <div className="peregrino-balloon" role="dialog" aria-labelledby={titleId} ref={balloonRef}>
          <p id={titleId} className="peregrino-greeting">Peregrino</p>
          {configured === false && (
            <p role="status">Ainda não há chave. {app.localProfile?.superuser || app.pilotAccess?.superuser ? <Link to="/sistema/peregrino">Informar a chave</Link> : "Peça a um superusuário para informar a chave do OpenRouter."}</p>
          )}
          {configured !== false && !ready && (
            <p role="status">Escolha o trecho na Bíblia. Eu preparo a meditação e a oração a partir dele.</p>
          )}
          {showStart && (
            <>
              <p>Meditação até 500. Oração até 250.</p>
              <ol className="peregrino-trace" aria-label="Caminho do Peregrino">
                {peregrinoStages.map((stage) => <li key={stage}>{peregrinoStageName(stage)}</li>)}
              </ol>
              <div className="peregrino-questions">
                {questions.map(question => (
                  <Button key={question.target} type="button" variant="secondary" onClick={() => begin(question.target)}>{question.label}</Button>
                ))}
              </div>
              <label className="field">
                <span>Enfoque, se quiser</span>
                <textarea rows={2} maxLength={160} value={focus} placeholder="Por exemplo: acolher quem está cansado" onChange={event => setFocus(event.target.value)} />
              </label>
            </>
          )}
          {(state.phase === "running" || state.phase === "paused") && !!state.trace.length && (
            <ol className="peregrino-trace" aria-live="polite" aria-label="Caminho do Peregrino">
              {state.trace.map(item => (
                <li key={item.key} data-state={item.state}>
                  {item.thinking}{item.state === "run" && item.attempt > 1 ? ` · tentativa ${item.attempt} de ${stageAttempts}` : ""}
                </li>
              ))}
            </ol>
          )}
          {state.phase === "running" && (
            <div className="peregrino-questions">
              <Button type="button" variant="ghost" onClick={() => run.cancel()}>Parar</Button>
            </div>
          )}
          {state.phase === "paused" && state.paused && (
            <>
              <ErrorMessage message={`Parei depois de ${stageAttempts} tentativas. ${state.paused.message}`} />
              <div className="peregrino-questions">
                <Button type="button" onClick={() => void run.force()}>Tentar mais uma vez</Button>
                {state.paused.canUseDraft && <Button type="button" variant="secondary" onClick={() => void run.useDraft()}>Usar o que já tenho</Button>}
                <Button type="button" variant="ghost" onClick={() => run.reset()}>Recomeçar</Button>
              </div>
            </>
          )}
          {results.map(field => {
            const result = state.results[field]!;
            return (
              <section key={field} className="peregrino-result" aria-label={fieldLabel[field]}>
                <h3>{fieldLabel[field]} <span className="caption">{result.text.length}/{peregrinoLimit(field)}</span></h3>
                <p>{result.text}</p>
                {result.partial && <p className="caption">Este é o rascunho, sem a revisão e o acabamento.</p>}
                <div className="peregrino-questions">
                  <Button type="button" onClick={() => send(result.text, "reflection")}>Usar na meditação</Button>
                  <Button type="button" onClick={() => send(result.text, "prayer")}>Usar na oração</Button>
                  <Button type="button" variant="ghost" onClick={() => void copy(result.text)}>Copiar</Button>
                  <Button type="button" variant="ghost" disabled={state.phase === "running"} onClick={() => void run.redo(field)}>Refazer só esta</Button>
                </div>
              </section>
            );
          })}
          {notice && <p role="status">{notice}</p>}
          {state.phase === "done" && results.length > 0 && (
            <div className="peregrino-questions">
              <Button type="button" variant="ghost" onClick={() => { run.reset(); setNotice(""); }}>Pedir de outro jeito</Button>
            </div>
          )}
        </div>
      )}
      <IconButton type="button" className="peregrino-launcher" aria-label="Peregrino" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <Feather size={22} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
