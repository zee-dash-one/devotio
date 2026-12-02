import { Link } from "@tanstack/react-router";
import { selectionVerses, type BibleQuote } from "domain/core";
import { useReaderScripture } from "./reader-scripture";
export function Quote({ quote, onOpen }: { quote: BibleQuote; onOpen?: () => void }) {
  const numbers = selectionVerses(quote);
  const lines = quote.text.split("\n").filter(Boolean);
  const fallback = numbers.map((number, index) => ({ number, text: lines[index]?.replace(/^\d+\s*-\s*/, "") ?? "" }));
  const reading = useReaderScripture(quote, fallback, quote.versionName);
  const text = reading.changed ? reading.verses.map(verse => `${verse.number} - ${verse.text}`).join("\n") : quote.text;
  return (
    <blockquote className="community-quote">
      <p>{text}</p>
      <footer>
        {quote.reference} · {reading.changed ? reading.label : quote.versionName}
        {reading.changed && <span className="caption"> Enviada na {quote.versionName}.</span>}
      </footer>
      <Link
        onClick={onOpen}
        to="/biblia"
        search={{
          book: quote.book,
          chapter: quote.chapter,
          verse: quote.first,
          version: reading.version ?? quote.version,
        }}
      >
        Ler na Bíblia
      </Link>
    </blockquote>
  );
}
