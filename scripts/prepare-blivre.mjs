import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";

const pin = "f20b8e7a63d0e8090701128a55e83ae992db081b";
const credit = "Bíblia Livre (BLIVRE). Diego Santos, Mario Sérgio e Marco Teles. Licença CC BY 4.0. Fonte: damarals/biblias, data/canonical/BLIVRE, commit f20b8e7a63d0e8090701128a55e83ae992db081b.";
const expectedHash = "adb8b30e32aaa33adca48ec537fb205388a892e76ee89eb03830d8ba46dd8deb";
const sourceUrl = new URL("../docs/bibles/BLIVRE.json", import.meta.url);
const order = [
  ["GEN", "gn"], ["EXO", "ex"], ["LEV", "lv"], ["NUM", "nm"], ["DEU", "dt"],
  ["JOS", "js"], ["JDG", "jz"], ["RUT", "rt"], ["1SA", "1sm"], ["2SA", "2sm"],
  ["1KI", "1rs"], ["2KI", "2rs"], ["1CH", "1cr"], ["2CH", "2cr"], ["EZR", "ed"],
  ["NEH", "ne"], ["EST", "et"], ["JOB", "Jo"], ["PSA", "sl"], ["PRO", "pv"],
  ["ECC", "ec"], ["SNG", "ct"], ["ISA", "is"], ["JER", "jr"], ["LAM", "lm"],
  ["EZK", "ez"], ["DAN", "dn"], ["HOS", "os"], ["JOL", "jl"], ["AMO", "am"],
  ["OBA", "ob"], ["JON", "jn"], ["MIC", "mq"], ["NAM", "na"], ["HAB", "hc"],
  ["ZEP", "sf"], ["HAG", "ag"], ["ZEC", "zc"], ["MAL", "ml"], ["MAT", "mt"],
  ["MRK", "mc"], ["LUK", "lc"], ["JHN", "jo"], ["ACT", "at"], ["ROM", "rm"],
  ["1CO", "1co"], ["2CO", "2co"], ["GAL", "gl"], ["EPH", "ef"], ["PHP", "fp"],
  ["COL", "cl"], ["1TH", "1ts"], ["2TH", "2ts"], ["1TI", "1tm"], ["2TI", "2tm"],
  ["TIT", "tt"], ["PHM", "fm"], ["HEB", "hb"], ["JAS", "tg"], ["1PE", "1pe"],
  ["2PE", "2pe"], ["1JN", "1jo"], ["2JN", "2jo"], ["3JN", "3jo"], ["JUD", "jd"],
  ["REV", "ap"],
];
const canonical = "gn ex lv nm dt js jz rt 1sm 2sm 1rs 2rs 1cr 2cr ed ne et job sl pv ec ct is jr lm ez dn os jl am ob jn mq na hc sf ag zc ml mt mc lc jo at rm 1co 2co gl ef fp cl 1ts 2ts 1tm 2tm tt fm hb tg 1pe 2pe 1jo 2jo 3jo jd ap".split(" ");
const chapterCounts = [50,40,27,36,34,24,21,4,31,24,22,25,29,36,10,13,10,42,150,31,12,8,66,52,5,48,12,14,3,9,1,4,7,3,3,3,2,14,4,28,16,24,21,28,16,16,13,6,6,4,4,5,3,6,4,3,1,13,5,5,3,5,1,1,1,22];

if (!existsSync(sourceUrl) || process.argv.includes("--fetch")) {
  const books = [];
  for (const [code, abbrev] of order) {
    const response = await fetch(`https://raw.githubusercontent.com/damarals/biblias/${pin}/data/canonical/BLIVRE/${code}.json`);
    if (!response.ok) throw new Error(`Não foi possível baixar ${code}: ${response.status}`);
    const book = await response.json();
    const chapters = [...book.chapters].sort((a, b) => a.number - b.number).map(chapter =>
      [...chapter.verses].sort((a, b) => a.number - b.number).map(verse => String(verse.text).trim()),
    );
    books.push({ abbrev, name: String(book.name).trim(), chapters });
  }
  await writeFile(sourceUrl, JSON.stringify(books), "utf8");
}

const raw = await readFile(sourceUrl);
const hash = createHash("sha256").update(raw).digest("hex");
if (hash !== expectedHash) throw new Error(`Fonte BLIVRE alterada (${hash}). Revise a edição e seu hash antes de gerar o pacote.`);
const input = JSON.parse(raw.toString("utf8"));
if (input.length !== 66) throw new Error("A Bíblia Livre precisa ter 66 livros.");
const books = input.map((book, index) => {
  const source = String(book.abbrev).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const expected = canonical[index] === "job" ? "jo" : canonical[index];
  if (source !== expected || book.chapters.length !== chapterCounts[index]) throw new Error(`Livro divergente na posição ${index}.`);
  return {
    abbrev: canonical[index],
    name: book.name,
    testament: index < 39 ? "VT" : "NT",
    order: index + 1,
    chapters: book.chapters,
  };
});
const total = books.reduce((sum, book) => sum + book.chapters.reduce((count, chapter) => count + chapter.length, 0), 0);
const editionRoot = new URL("../apps/web/public/bibles/blivre/", import.meta.url);
const root = new URL(`${hash}/`, editionRoot);
await mkdir(root, { recursive: true });
const catalog = {
  version: "blivre",
  books: books.map(({ chapters, ...book }) => ({ ...book, chapters: chapters.length })),
  verses: total,
  importedAt: null,
  source: credit,
};
const rows = [];
for (const book of books) {
  await mkdir(new URL(`${book.abbrev}/`, root), { recursive: true });
  for (const [index, texts] of book.chapters.entries()) {
    const chapter = {
      version: "blivre",
      book: { abbrev: book.abbrev, name: book.name, chapters: book.chapters.length, testament: book.testament, order: book.order },
      chapter: index + 1,
      verses: texts.map((text, number) => ({ abbrev: book.abbrev, bookName: book.name, chapter: index + 1, number: number + 1, text })),
    };
    await writeFile(new URL(`${book.abbrev}/${index + 1}.json`, root), JSON.stringify(chapter));
    for (const verse of chapter.verses) {
      const words = verse.text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
      rows.push([book.abbrev, verse.chapter, verse.number, [...new Set(words)].join(" ")]);
    }
  }
}
await writeFile(new URL("search.json", root), JSON.stringify(rows));
await writeFile(new URL("catalog.json", root), JSON.stringify(catalog));
await writeFile(new URL("edition.json", editionRoot), JSON.stringify({ version: "blivre", revision: hash, verses: total, books: 66 }));
console.log(`BLIVRE preparada: 66 livros, ${books.reduce((n, book) => n + book.chapters.length, 0)} capítulos, ${total} versículos.`);
