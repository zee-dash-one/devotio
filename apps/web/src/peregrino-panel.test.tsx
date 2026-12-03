import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PeregrinoExploreInput, Repository, SystemRepository } from "domain/core";
import { AppContext, type AppContextValue } from "./context";
import { PeregrinoPanel } from "./pages/peregrino-panel";
import type { ExploreResult } from "./pages/peregrino-explore";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const make = (tag: string): ExploreResult => ({
  ideas: [1, 2, 3, 4].map(number => ({ title: `Ideia ${tag}${number}`, explanation: `A abordagem ${tag}${number} descreve um caminho para o trecho.` })),
  prayers: [1, 2].map(number => ({ title: `Oração ${tag}${number}`, explanation: `A oração ${tag}${number} pediria algo ligado ao trecho.` })),
  question: `Pergunta ${tag}: quem vai ler?`,
  model: "m",
});

function setup(script?: (input: PeregrinoExploreInput, call: number) => ExploreResult | Promise<ExploreResult>, options: { configured?: boolean; superuser?: boolean; ready?: boolean } = {}) {
  let calls = 0;
  const peregrinoExplore = vi.fn(async (input: PeregrinoExploreInput) => { calls += 1; return script ? script(input, calls) : make(`R${calls}-`); });
  const system = { peregrinoStatus: vi.fn().mockResolvedValue({ configured: options.configured ?? true, model: "x" }), peregrinoExplore } as unknown as SystemRepository;
  const value = { repository: { system } as unknown as Repository, pilotAccess: { status: "approved", editorial: true, superuser: options.superuser ?? false }, configured: true, loading: false, userKey: "me", onLogin: vi.fn(), onLogout: vi.fn() } as unknown as AppContextValue;
  render(
    <AppContext.Provider value={value}>
      <PeregrinoPanel {...(options.ready === false ? {} : { date: "2026-10-04" })} pause={async () => {}} />
    </AppContext.Provider>,
  );
  return { peregrinoExplore };
}
const openPanel = async () => { fireEvent.click(screen.getByRole("button", { name: "Peregrino" })); return screen.findByRole("dialog", { name: /Peregrino/ }); };
const start = async () => { await openPanel(); fireEvent.click(await screen.findByRole("button", { name: "Trazer ideias" })); await screen.findByRole("region", { name: "Ideias para a meditação" }); };

describe("painel do Peregrino como mentor", () => {
  it("traz as ideias, as orações e a pergunta, sem texto pronto nem botões de colar", async () => {
    setup();
    const dialog = await openPanel();
    expect(dialog.textContent).toContain("Eu não escrevo o devocional");
    fireEvent.click(await screen.findByRole("button", { name: "Trazer ideias" }));
    const ideas = await screen.findByRole("region", { name: "Ideias para a meditação" });
    expect(within(ideas).getAllByRole("heading", { level: 4 })).toHaveLength(4);
    expect(within(ideas).getByText("A abordagem R1-1 descreve um caminho para o trecho.")).toBeTruthy();
    const prayers = screen.getByRole("region", { name: "Ideias de oração" });
    expect(within(prayers).getAllByRole("heading", { level: 4 })).toHaveLength(2);
    const question = screen.getByRole("region", { name: "Pergunta do Peregrino" });
    expect(question.textContent).toContain("Pergunta R1-: quem vai ler?");
    expect(screen.getByRole("dialog").textContent).toContain("Rodada 1 de 5");
    for (const name of ["Usar na meditação", "Usar na oração", "Copiar", "Refazer só esta", "Usar sugestão"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("envia o enfoque na primeira rodada", async () => {
    const { peregrinoExplore } = setup();
    await openPanel();
    fireEvent.change(await screen.findByLabelText("Enfoque, se quiser"), { target: { value: "acolher quem está cansado" } });
    fireEvent.click(screen.getByRole("button", { name: "Trazer ideias" }));
    await screen.findByRole("region", { name: "Ideias para a meditação" });
    expect(peregrinoExplore).toHaveBeenCalledWith({ date: "2026-10-04", focus: "acolher quem está cansado", rounds: [] });
  });

  it("muda a rodada pela direção escolhida, com a resposta e o histórico, e limpa o campo", async () => {
    const { peregrinoExplore } = setup();
    await start();
    const answer = screen.getByLabelText("Sua resposta, se quiser") as HTMLTextAreaElement;
    fireEvent.change(answer, { target: { value: "para quem está em crise" } });
    expect(screen.getByText("23/400")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Afunilar" }));
    await screen.findByText("Pergunta R2-: quem vai ler?");
    expect(peregrinoExplore).toHaveBeenLastCalledWith({
      date: "2026-10-04", direction: "narrow", answer: "para quem está em crise",
      rounds: [{ ideas: ["Ideia R1-1", "Ideia R1-2", "Ideia R1-3", "Ideia R1-4"], prayers: ["Oração R1-1", "Oração R1-2"], question: "Pergunta R1-: quem vai ler?", answer: "para quem está em crise", direction: "narrow" }],
    });
    expect(screen.getByRole("dialog").textContent).toContain("Rodada 2 de 5");
    expect((screen.getByLabelText("Sua resposta, se quiser") as HTMLTextAreaElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Redirecionar" }));
    await screen.findByText("Pergunta R3-: quem vai ler?");
    expect(peregrinoExplore.mock.calls[2][0]).toMatchObject({ direction: "redirect" });
    expect(peregrinoExplore.mock.calls[2][0]).not.toHaveProperty("answer");
    fireEvent.click(screen.getByRole("button", { name: "Ampliar" }));
    await screen.findByText("Pergunta R4-: quem vai ler?");
    expect(peregrinoExplore.mock.calls[3][0].rounds).toHaveLength(3);
  });

  it("deixa marcar um caminho uma única vez e o leva às rodadas seguintes", async () => {
    const { peregrinoExplore } = setup();
    await start();
    const buttons = screen.getAllByRole("button", { name: "Este caminho" });
    expect(buttons).toHaveLength(4);
    fireEvent.click(buttons[1]);
    expect(await screen.findByText("Ideia R1-2", { selector: "strong" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Caminho escolhido");
    expect(screen.queryByRole("button", { name: "Este caminho" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Afunilar" }));
    await screen.findByText("Pergunta R2-: quem vai ler?");
    expect(peregrinoExplore.mock.calls[1][0]).toMatchObject({ path: "Ideia R1-2" });
    expect(screen.queryByRole("button", { name: "Este caminho" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Ideia R1-2");
  });

  it("recomeça do zero e libera de novo a marca do caminho", async () => {
    const { peregrinoExplore } = setup();
    await start();
    fireEvent.click(screen.getAllByRole("button", { name: "Este caminho" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Recomeçar" })[0]);
    expect(await screen.findByRole("button", { name: "Trazer ideias" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Ideias para a meditação" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Trazer ideias" }));
    await screen.findByRole("region", { name: "Ideias para a meditação" });
    expect(peregrinoExplore.mock.calls.at(-1)?.[0]).toEqual({ date: "2026-10-04", rounds: [] });
    expect(screen.getAllByRole("button", { name: "Este caminho" })).toHaveLength(4);
  });

  it("tenta de novo sozinho e mostra a tentativa", async () => {
    const { peregrinoExplore } = setup((_input, call) => { if (call <= 2) throw new Error("Parou ao montar as ideias: chamada ao modelo."); return make("OK-"); });
    await start();
    expect(peregrinoExplore).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("depois de três falhas pausa com a causa e deixa forçar mais uma vez", async () => {
    let broken = true;
    const { peregrinoExplore } = setup(() => { if (broken) throw new Error("Parou ao montar as ideias: chamada ao modelo. O Peregrino está com muitas solicitações agora."); return make("F-"); });
    await openPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Trazer ideias" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Parei depois de 3 tentativas");
    expect(alert.textContent).toContain("muitas solicitações");
    expect(screen.queryByRole("button", { name: "Voltar às ideias" })).toBeNull();
    const before = peregrinoExplore.mock.calls.length;
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Tentar mais uma vez" }));
    await screen.findByRole("region", { name: "Ideias para a meditação" });
    expect(peregrinoExplore.mock.calls.length - before).toBe(1);
  });

  it("volta às ideias anteriores quando a rodada seguinte falha", async () => {
    setup((_input, call) => { if (call === 1) return make("A-"); throw new Error("Parou ao montar as ideias: chamada ao modelo."); });
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Ampliar" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Voltar às ideias" }));
    expect(await screen.findByText("Pergunta A-: quem vai ler?")).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain("Rodada 1 de 5");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("para na quinta rodada e só oferece recomeçar", async () => {
    const { peregrinoExplore } = setup();
    await start();
    for (let round = 2; round <= 4; round += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Ampliar" }));
      await screen.findByText(`Pergunta R${round}-: quem vai ler?`);
    }
    // On the fifth round the question gives way to the limit message.
    fireEvent.click(screen.getByRole("button", { name: "Ampliar" }));
    await screen.findByText(/Chegamos a 5 rodadas/);
    expect(screen.getByRole("dialog").textContent).toContain("Rodada 5 de 5");
    expect(screen.queryByRole("region", { name: "Pergunta do Peregrino" })).toBeNull();
    for (const name of ["Ampliar", "Afunilar", "Redirecionar"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByLabelText("Sua resposta, se quiser")).toBeNull();
    expect(peregrinoExplore).toHaveBeenCalledTimes(5);
    fireEvent.click(screen.getByRole("button", { name: "Recomeçar" }));
    expect(await screen.findByRole("button", { name: "Trazer ideias" })).toBeTruthy();
  });

  it("pede o trecho antes e sem chave não oferece pedidos", async () => {
    setup(undefined, { ready: false });
    await openPanel();
    expect(screen.getByRole("dialog").textContent).toContain("Escolha o trecho na Bíblia");
    expect(screen.queryByRole("button", { name: "Trazer ideias" })).toBeNull();
    cleanup();
    setup(undefined, { configured: false });
    await openPanel();
    await waitFor(() => expect(screen.getByRole("dialog").textContent).toContain("Peça a um superusuário"));
    expect(screen.queryByRole("button", { name: "Trazer ideias" })).toBeNull();
  });
});
