export type StyleField = "reflection" | "prayer";

export interface StyleExample { reference: string; reflection: string; prayer: string }

/**
 * Devotionals written and approved by the owner. They are the entry barrier for
 * Peregrino: the model imitates their voice and structure. Add a new one only
 * after the owner reviews it. Text is verbatim from the published pilot entries.
 */
export const peregrinoExamples: readonly StyleExample[] = [
  {
    reference: "Efésios 2:8–10",
    reflection: "Não fomos nós que encontramos o caminho até Deus. Foi sua graça que nos alcançou quando nada tínhamos para oferecer. Até mesmo as boas obras que praticamos são frutos dessa graça, nunca a causa da nossa salvação. Em Cristo, somos amados antes de sermos capazes de produzir qualquer mérito.\n\nAgostinho de Hipona enfatizava que a graça divina não apenas perdoa, mas também transforma a vontade humana.",
    prayer: "Senhor, livra-me da ilusão de que posso conquistar teu amor. Ensina-me a descansar na graça de Cristo e a viver em gratidão. Amém.",
  },
  {
    reference: "Mateus 6:25–34",
    reflection: "A ansiedade tenta nos convencer de que tudo depende de nossas mãos. Jesus, porém, nos lembra de que pertencemos a um Pai que conhece nossas necessidades. Confiar na providência não significa abandonar nossas responsabilidades, mas cumpri-las sabendo que o futuro permanece nas mãos de Deus.\n\nJoão Calvino ensinava que reconhecer a providência divina produz confiança e paciência diante das adversidades.",
    prayer: "Pai, quando meu coração estiver inquieto, lembra-me de que tua providência nunca falha. Dá-me fidelidade no presente e confiança no amanhã. Amém.",
  },
  {
    reference: "Ezequiel 36:26–27",
    reflection: "O maior problema humano não está apenas nas circunstâncias externas, mas no coração inclinado ao pecado. Por isso, nossa esperança não está em simplesmente melhorar nossos hábitos. Precisamos da obra regeneradora de Deus, que transforma nossos desejos e nos conduz à obediência.\n\nAgostinho destacou a necessidade da graça para que o ser humano passe a amar verdadeiramente aquilo que Deus ordena.",
    prayer: "Senhor, transforma meu coração. Que teu Espírito renove meus desejos e me ensine a amar aquilo que te agrada. Amém.",
  },
  {
    reference: "Colossenses 3:23–24",
    reflection: "Nem toda obediência acontece em momentos extraordinários. Muitas vezes, glorificamos a Deus no trabalho comum, no cuidado com a família e nas responsabilidades silenciosas. A fé cristã transforma nossa maneira de viver porque tudo pode ser feito diante do Senhor e para sua glória.\n\nA tradição reformada destaca a vocação cristã: servir a Deus também nas atividades ordinárias da vida.",
    prayer: "Senhor, ajuda-me a ser fiel nas pequenas responsabilidades. Que meu trabalho, minhas palavras e minhas atitudes revelem teu caráter. Amém.",
  },
  {
    reference: "Romanos 8:38–39",
    reflection: "Nossa segurança não está na intensidade dos nossos sentimentos, mas na fidelidade de Deus. As circunstâncias mudam, nossa fé enfrenta lutas, mas o amor de Deus em Cristo permanece. Aquele que nos chamou pela graça também é poderoso para nos guardar até o fim.\n\nA perseverança dos santos, na tradição reformada, está fundamentada na fidelidade de Deus, que preserva aqueles que pertencem a Cristo.",
    prayer: "Pai, fortalece minha fé nas tuas promessas. Quando as circunstâncias me abalarem, firma meu coração no amor eterno de Cristo. Amém.",
  },
];

/** Deterministic, so the same passage always sees the same examples and none is copied by luck. */
export function pickExamples(seed: string, count = 2): StyleExample[] {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const start = hash % peregrinoExamples.length;
  return Array.from({ length: Math.min(count, peregrinoExamples.length) }, (_, index) => peregrinoExamples[(start + index * 2) % peregrinoExamples.length]);
}

/** People the text may credit, always as a paraphrase and never with a number. */
export const peregrinoAllowedNames = ["Agostinho", "João Calvino", "Calvino", "Martinho Lutero", "Lutero", "Charles Spurgeon", "Spurgeon"] as const;
export const peregrinoAllowedDocuments = ["tradição reformada", "Confissão de Fé de Westminster", "Catecismo de Heidelberg"] as const;

export const peregrinoVocabulary = [
  "graça", "soberania de Deus", "providência", "regeneração", "justificação pela fé", "santificação", "arrependimento", "perseverança dos santos",
  "glória de Deus", "Escritura", "aliança", "redenção", "cruz de Cristo", "obediência", "adoração", "pecado", "misericórdia", "fidelidade de Deus",
];
export const peregrinoAvoid = [
  "autoajuda", "energia", "universo", "jornada", "propósito de vida", "merecer", "prosperidade", "positividade", "manifestar", "poder interior", "você merece",
];

export const peregrinoLimits = { reflection: { max: 500, target: "380 a 480" }, prayer: { max: 250, target: "110 a 200" } } as const;

export function peregrinoGuide(field: StyleField) {
  return field === "reflection"
    ? {
        voz: "Primeira pessoa do plural (nós, nosso, nos). Tom pastoral, sóbrio e claro. Nunca trate o leitor por você.",
        estrutura: "Parágrafo 1 com 3 ou 4 frases: parta do que o trecho afirma, use um contraste claro (não é X, mas Y) quando couber e termine em Cristo ou na graça. Parágrafo 2 opcional, com uma frase que credita uma ideia a alguém da lista permitida, parafraseada e sem aspas.",
        tamanho: `${peregrinoLimits.reflection.target} caracteres, no máximo ${peregrinoLimits.reflection.max}.`,
        vocabulario: peregrinoVocabulary,
        evitar: peregrinoAvoid,
        pessoasPermitidas: [...peregrinoAllowedNames, ...peregrinoAllowedDocuments],
        regras: "Escritura em primeiro lugar, Cristo no centro, graça e não mérito. Prometa só o que o trecho promete. Sem número, citação literal, data ou fato que o trecho não traga.",
      }
    : {
        voz: "Dirige-se a Deus. Primeira pessoa do singular ou do plural. Tom reverente, simples e doutrinário.",
        estrutura: "Abra com Senhor, ou Pai,. Faça dois pedidos ligados ao trecho, como graça, fé, obediência ou gratidão. Termine com Amém.",
        tamanho: `${peregrinoLimits.prayer.target} caracteres, no máximo ${peregrinoLimits.prayer.max}.`,
        vocabulario: peregrinoVocabulary,
        evitar: peregrinoAvoid,
        regras: "A oração fala com Deus e não explica o trecho. Sem pedido de prosperidade nem promessa que o trecho não faça.",
      };
}

function fold(text: string) { return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase(); }

const attribution = /((?:[A-ZÀ-Ú][\p{L}'-]+)(?: (?:de|do|da|dos|das) [A-ZÀ-Ú][\p{L}'-]+| [A-ZÀ-Ú][\p{L}'-]+)*) (?:ensinava|ensinou|destacou|destacava|enfatizava|enfatizou|afirmou|afirmava|escreveu|escrevia|dizia|disse|pregou|observou|lembrava|lembrou|defendia|defendeu|argumentou|declarou|chamou|ensina)\b/gu;
const scripturalSubjects = new Set([
  "deus", "jesus", "cristo", "senhor", "espirito", "escritura", "palavra", "evangelho", "biblia", "igreja", "lei", "paulo", "pedro", "joao", "tiago",
  "moises", "davi", "isaias", "jeremias", "ezequiel", "daniel", "salomao", "abraao", "jo", "mateus", "marcos", "lucas", "judas", "neemias", "josue", "pai", "filho",
]);

/**
 * Deterministic checks that do not depend on the model. Returns the first
 * problem as a short Portuguese sentence, or null when the text is acceptable.
 */
export function checkPeregrinoText(field: StyleField, text: string): string | null {
  const body = text.trim();
  if (/\p{Extended_Pictographic}/u.test(body) || /#\p{L}/u.test(body)) return "sem emoji nem hashtag";
  // \b does not see accented letters, so the word edges are spelled with Unicode lookarounds.
  if (/(?<![\p{L}])vocês?(?![\p{L}])/iu.test(body)) return "não trate o leitor por você";
  if (field === "reflection" && !/(?<![\p{L}])(nós|nos|nosso|nossa|nossos|nossas)(?![\p{L}])/iu.test(body)) return "use a primeira pessoa do plural (nós)";
  for (const match of body.matchAll(attribution)) {
    const name = fold(match[1]).replace(/^(a|o|e|que|mas|porque|pois|como|se|quando) /, "");
    const known = scripturalSubjects.has(name) || peregrinoAllowedNames.some(allowed => name === fold(allowed) || name.startsWith(fold(allowed) + " ") || name.endsWith(" " + fold(allowed)))
      || name.split(" ").every(word => scripturalSubjects.has(word) || ["de", "do", "da", "dos", "das"].includes(word));
    if (!known) return `não credite ideias a ${match[1]}; use só pessoas da lista permitida`;
  }
  if (/\b(artigo|capítulo|pergunta|questão)\s+\d+/i.test(body)) return "sem número de artigo ou pergunta";
  return null;
}
