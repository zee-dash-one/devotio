import { readFileSync } from "node:fs";
import { alm1911DatasetSchema } from "../../domain/validators/bible.ts";
import type { BibleChapter } from "../../domain/reading";

let books: ReturnType<typeof alm1911DatasetSchema.parse> | undefined;
/** Trusted Bíblia Livre source. The browser does not supply the verse text. */
export function blivreChapter(abbrev: string, chapter: number): BibleChapter | null {
  books ??= alm1911DatasetSchema.parse(JSON.parse(readFileSync(new URL("../../../docs/bibles/BLIVRE.json", import.meta.url), "utf8")));
  const book = books.find(item => item.abbrev === abbrev);
  const texts = book?.chapters[chapter - 1];
  if (!book || !texts) return null;
  const { chapters, ...metadata } = book;
  return {
    version: "blivre",
    book: { ...metadata, chapters: chapters.length },
    chapter,
    verses: texts.map((text, index) => ({ abbrev: book.abbrev, bookName: book.name, chapter, number: index + 1, text })),
  };
}
