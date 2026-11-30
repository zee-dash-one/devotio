import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Repository, SystemRepository } from "domain/core";
import { AppContext, type AppContextValue } from "./context";
import { PeregrinoPanel } from "./pages/peregrino-panel";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

type Step = { field: "reflection" | "prayer"; stage: string; text?: string };
const answer = (input: Step) => ({ text: `${input.field === "prayer" ? "Oração" : "Meditação"} ${input.stage}`, notes: "", thinking: `feito ${input.stage}` });

function setup(step: (input: Step, call: number) => unknown = answer, configured = true, superuser = true) {
  let calls = 0;
  const peregrinoStep = vi.fn(async (input: Step) => { calls += 1; return step(input, calls) as ReturnType<typeof answer>; });
  const system = { peregrinoStatus: vi.fn().mockResolvedValue({ configured, model: "x" }), peregrinoStep } as unknown as SystemRepository;
  const onApply = vi.fn();
  const value = { repository: { system } as unknown as Repository, pilotAccess: { status: "approved", editorial: true, superuser }, configured: true, loading: false, userKey: "me", onLogin: vi.fn(), onLogout: vi.fn() } as unknown as AppContextValue;
  render(
    <AppContext.Provider value={value}>
      <PeregrinoPanel selection={{ book: "jo", chapter: 1, first: 1, last: 1, version: "alm1911" } as never} onApply={onApply} pause={async () => {}} />
    </AppContext.Provider>,
  );
  return { peregrinoStep, onApply };
}
const openBalloon = async () => { fireEvent.click(screen.getByRole("button", { name: "Peregrino" })); await screen.findByRole("dialog", { name: "Peregrino" }); };
const start = async (name: string) => { await openBalloon(); fireEvent.click(await screen.findByRole("button", { name })); };

describe("balão do Peregrino", () => {
  it("prepara os dois textos em três etapas cada e mostra os botões de envio", async () => {
    const { peregrinoStep } = setup();
    await start("Prepara os dois");
    const reflection = await screen.findByRole("region", { name: "Meditação" });
    const prayer = screen.getByRole("region", { name: "Oração" });
    expect(peregrinoStep).toHaveBeenCalledTimes(6);
    expect(within(reflection).getByText("Meditação polish")).toBeTruthy();
    expect(within(reflection).getByText(/\/500/)).toBeTruthy();
    expect(within(prayer).getByText(/\/250/)).toBeTruthy();
    for (const region of [reflection, prayer]) {
      for (const name of ["Usar na meditação", "Usar na oração", "Copiar", "Refazer só esta"]) expect(within(region).getByRole("button", { name })).toBeTruthy();
    }
  });

  it("envia cada texto para a meditação ou para a oração, inclusive trocado de campo", async () => {
    const { onApply } = setup();
    await start("Prepara os dois");
    const reflection = await screen.findByRole("region", { name: "Meditação" });
    const prayer = screen.getByRole("region", { name: "Oração" });
    fireEvent.click(within(reflection).getByRole("button", { name: "Usar na meditação" }));
    expect(onApply).toHaveBeenLastCalledWith({ reflection: "Meditação polish" });
    expect(screen.getByText(/Texto enviado para a meditação/)).toBeTruthy();
    fireEvent.click(within(prayer).getByRole("button", { name: "Usar na oração" }));
    expect(onApply).toHaveBeenLastCalledWith({ prayerSuggestion: "Oração polish" });
    fireEvent.click(within(reflection).getByRole("button", { name: "Usar na oração" }));
    expect(onApply).toHaveBeenLastCalledWith({ prayerSuggestion: "Meditação polish" });
    fireEvent.click(within(prayer).getByRole("button", { name: "Usar na meditação" }));
    expect(onApply).toHaveBeenLastCalledWith({ reflection: "Oração polish" });
    expect(onApply).toHaveBeenCalledTimes(4);
  });

  it("copia o texto", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    setup();
    await start("Prepara a oração");
    fireEvent.click(within(await screen.findByRole("region", { name: "Oração" })).getByRole("button", { name: "Copiar" }));
    await screen.findByText("Texto copiado.");
    expect(writeText).toHaveBeenCalledWith("Oração polish");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });

  it("tenta de novo sozinho e mostra a tentativa", async () => {
    const { peregrinoStep } = setup((input, call) => { if (call <= 2) throw new Error("Parou na escrita da meditação: chamada ao modelo."); return answer(input); });
    await start("Prepara a meditação");
    await screen.findByRole("region", { name: "Meditação" });
    expect(peregrinoStep).toHaveBeenCalledTimes(5);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("depois de três falhas pausa com os botões e deixa forçar mais uma vez", async () => {
    let broken = true;
    const { peregrinoStep } = setup((input) => { if (broken && input.stage === "review") throw new Error("Parou na revisão da meditação: chamada ao modelo. O Peregrino está com muitas solicitações agora."); return answer(input); });
    await start("Prepara a meditação");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Parei depois de 3 tentativas");
    expect(alert.textContent).toContain("muitas solicitações");
    expect(screen.getByRole("button", { name: "Usar o que já tenho" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Recomeçar" })).toBeTruthy();
    const before = peregrinoStep.mock.calls.length;
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Tentar mais uma vez" }));
    await screen.findByRole("region", { name: "Meditação" });
    expect(peregrinoStep.mock.calls.slice(before).map(call => call[0].stage)).toEqual(["review", "polish"]);
    expect(peregrinoStep.mock.calls[before][0].text).toBe("Meditação draft");
  });

  it("aceita o rascunho quando a revisão não sai e avisa que é rascunho", async () => {
    setup((input) => { if (input.stage !== "draft") throw new Error("Parou: chamada ao modelo."); return answer(input); });
    await start("Prepara a meditação");
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Usar o que já tenho" }));
    const reflection = await screen.findByRole("region", { name: "Meditação" });
    expect(within(reflection).getByText("Meditação draft")).toBeTruthy();
    expect(within(reflection).getByText(/rascunho, sem a revisão/)).toBeTruthy();
  });

  it("não oferece o rascunho quando nem a escrita saiu e recomeça do zero", async () => {
    let healthy = false;
    const { peregrinoStep } = setup((input) => { if (!healthy) throw new Error("Parou na escrita: chamada ao modelo."); return answer(input); });
    await start("Prepara a oração");
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "Usar o que já tenho" })).toBeNull();
    healthy = true;
    const before = peregrinoStep.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Recomeçar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Prepara a oração" }));
    await screen.findByRole("region", { name: "Oração" });
    expect(peregrinoStep.mock.calls[before][0].stage).toBe("draft");
  });

  it("refaz só um dos textos e mantém o outro", async () => {
    const { peregrinoStep } = setup();
    await start("Prepara os dois");
    const prayer = await screen.findByRole("region", { name: "Oração" });
    const before = peregrinoStep.mock.calls.length;
    fireEvent.click(within(prayer).getByRole("button", { name: "Refazer só esta" }));
    await waitFor(() => expect(peregrinoStep.mock.calls.length - before).toBe(3));
    expect(peregrinoStep.mock.calls.slice(before).every(call => call[0].field === "prayer")).toBe(true);
    expect(screen.getByRole("region", { name: "Meditação" })).toBeTruthy();
  });

  it("volta ao início em Pedir de outro jeito", async () => {
    setup();
    await start("Prepara a meditação");
    await screen.findByRole("region", { name: "Meditação" });
    fireEvent.click(screen.getByRole("button", { name: "Pedir de outro jeito" }));
    expect(await screen.findByRole("button", { name: "Prepara a meditação" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Meditação" })).toBeNull();
  });

  it("sem chave não oferece pedidos", async () => {
    setup(answer, false, false);
    await openBalloon();
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Peregrino" }).textContent).toContain("Peça a um superusuário"));
    expect(screen.queryByRole("button", { name: "Prepara a meditação" })).toBeNull();
  });
});
