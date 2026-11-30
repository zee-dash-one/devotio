import { describe, expect, it } from "vitest";
import { checkPeregrinoText, peregrinoAllowedNames, peregrinoExamples, peregrinoGuide, peregrinoLimits, pickExamples } from "./peregrino-style";

describe("owner examples", () => {
  it("every example follows the rules the checker enforces and fits the limits", () => {
    expect(peregrinoExamples.length).toBeGreaterThanOrEqual(5);
    for (const example of peregrinoExamples) {
      expect(checkPeregrinoText("reflection", example.reflection), example.reference).toBeNull();
      expect(checkPeregrinoText("prayer", example.prayer), example.reference).toBeNull();
      expect(example.reflection.length, example.reference).toBeLessThanOrEqual(peregrinoLimits.reflection.max);
      expect(example.prayer.length, example.reference).toBeLessThanOrEqual(peregrinoLimits.prayer.max);
      expect(example.prayer, example.reference).toMatch(/^(Senhor|Pai),/);
      expect(example.prayer, example.reference).toMatch(/Amém\.$/);
    }
  });
  it("uses the contrast and the plural voice the owner writes in", () => {
    const joined = peregrinoExamples.map(example => example.reflection).join(" ");
    expect(joined).toMatch(/não [^.]+, mas /i);
    for (const example of peregrinoExamples) expect(example.reflection).toMatch(/\b(nós|nos|nossa|nosso|nossas|nossos)\b/i);
  });
  it("picks distinct examples, always the same ones for the same seed", () => {
    const first = pickExamples("João 1:1–5");
    expect(first).toHaveLength(2);
    expect(first[0]).not.toBe(first[1]);
    expect(pickExamples("João 1:1–5")).toEqual(first);
    expect(pickExamples("x", 99)).toHaveLength(peregrinoExamples.length);
    const spread = new Set(["Gênesis 1:1", "Salmos 23", "Romanos 8:1", "Atos 2:1", "Judas 1:24", "Isaías 40:31", "Mateus 5:3"].map(seed => pickExamples(seed)[0].reference));
    expect(spread.size).toBeGreaterThan(1);
  });
});

describe("text checks", () => {
  it("accepts the plural voice and attributions to listed people", () => {
    expect(checkPeregrinoText("reflection", "Nossa fé repousa em Cristo, não em nós.\n\nJoão Calvino ensinava que a providência sustenta tudo.")).toBeNull();
    expect(checkPeregrinoText("reflection", "Nós descansamos na graça. Lutero escreveu que a fé recebe o que Cristo dá.")).toBeNull();
    expect(checkPeregrinoText("reflection", "Paulo escreveu que nada nos separa do amor de Deus. Nós cremos.")).toBeNull();
    expect(checkPeregrinoText("reflection", "A Escritura ensina que a graça nos alcança.")).toBeNull();
  });
  it("blocks credit to people outside the list", () => {
    const problem = checkPeregrinoText("reflection", "Nossa esperança é Cristo. Tomás de Aquino ensinava que a fé busca entender.");
    expect(problem).toContain("lista permitida");
    expect(checkPeregrinoText("reflection", "Nós cremos. Billy Graham dizia que a graça basta.")).toContain("lista permitida");
  });
  it("blocks the reader address, emoji, hashtags and article numbers", () => {
    expect(checkPeregrinoText("reflection", "Você precisa confiar em Deus e nós também.")).toBe("não trate o leitor por você");
    expect(checkPeregrinoText("prayer", "Senhor, guia você. Amém.")).toBe("não trate o leitor por você");
    expect(checkPeregrinoText("reflection", "Nós confiamos 🙏 em Deus.")).toBe("sem emoji nem hashtag");
    expect(checkPeregrinoText("prayer", "Senhor, guia-nos #fé. Amém.")).toBe("sem emoji nem hashtag");
    expect(checkPeregrinoText("reflection", "Nós cremos, como diz o artigo 3 da confissão.")).toBe("sem número de artigo ou pergunta");
  });
  it("asks for the plural voice in the meditation but not in the prayer", () => {
    expect(checkPeregrinoText("reflection", "A graça sustenta o crente que confia.")).toBe("use a primeira pessoa do plural (nós)");
    expect(checkPeregrinoText("prayer", "Senhor, sustenta a minha fé. Amém.")).toBeNull();
  });
});

describe("guide", () => {
  it("carries the Reformed vocabulary, the lists and the sizes into the prompt", () => {
    const reflection = peregrinoGuide("reflection");
    expect(reflection.vocabulario).toEqual(expect.arrayContaining(["graça", "soberania de Deus", "providência", "regeneração", "santificação"]));
    expect(reflection.evitar).toContain("autoajuda");
    expect((reflection as { pessoasPermitidas: string[] }).pessoasPermitidas).toEqual(expect.arrayContaining([...peregrinoAllowedNames, "tradição reformada"]));
    expect(reflection.tamanho).toContain("500");
    const prayer = peregrinoGuide("prayer");
    expect(prayer.estrutura).toContain("Amém");
    expect(prayer.tamanho).toContain("250");
  });
});
