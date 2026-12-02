import almSource from "../../../docs/bibles/ALM1911.json";
import livreSource from "../../../docs/bibles/BLIVRE.json";
import { ConvexError } from "convex/values";
import { alm1911DatasetSchema, bibleQuote, bibleSelectionSchema, type BibleSelection } from "domain/core";
const corpora = new Map<string, ReturnType<typeof alm1911DatasetSchema.parse>>();
/** Trusted server source. No scripture, author or edition label comes from the client. */
export function editorialScripture(input: BibleSelection) {
  const selection = bibleSelectionSchema.parse(input);
  if (selection.version !== "alm1911" && selection.version !== "blivre") throw new ConvexError("Esta tradução não está disponível para novas seleções.");
  let corpus = corpora.get(selection.version);
  if (!corpus) {
    corpus = alm1911DatasetSchema.parse(selection.version === "blivre" ? livreSource : almSource);
    corpora.set(selection.version, corpus);
  }
  const book = corpus.find(book => book.abbrev === selection.book);
  const texts = book?.chapters[selection.chapter - 1];
  if (!book || !texts) throw new ConvexError("Capítulo bíblico não encontrado.");
  const { chapters, ...metadata } = book;
  return bibleQuote({ version: selection.version, book: { ...metadata, chapters: chapters.length }, chapter: selection.chapter,
    verses: texts.map((text, i) => ({ abbrev: book.abbrev, bookName: book.name, chapter: selection.chapter, number: i + 1, text })) }, selection);
}
