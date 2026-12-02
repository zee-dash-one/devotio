import { useMemo } from "react";
import { useRepository, useWatch } from "domain/react";
import {
  bibleVersionNames,
  resolveBibleVersion,
  selectionVerses,
  type BibleChapter,
  type BibleSelection,
  type Watch,
} from "domain/core";
import { usePreferences } from "./preferences";

/** The reader sees the version they chose. The stored name stays as the record of how it was written or sent. */
export function useReaderScripture(source: BibleSelection | undefined, fallback: { number: number; text: string }[], writtenName?: string) {
  const { preferences } = usePreferences();
  const repository = useRepository();
  const versions = repository.bible?.versions ?? [];
  const preferred = versions.length ? resolveBibleVersion(preferences.bibleVersion, versions) : undefined;
  const watch = useMemo((): Watch<BibleChapter | null> => {
    if (!source || !preferred || preferred === source.version || !repository.bible) return () => () => {};
    return repository.bible.forVersion(preferred).watchChapter(source.book, source.chapter);
  }, [preferred, repository, source]);
  const loaded = useWatch(watch);
  const picked = source && loaded.data ? selectionVerses(source).map(number => loaded.data?.verses.find(verse => verse.number === number)) : [];
  const verses = picked.length > 0 && picked.every(verse => verse) ? picked.map(verse => ({ number: verse!.number, text: verse!.text })) : fallback;
  const changed = Boolean(source && preferred && preferred !== source.version && verses !== fallback);
  return {
    verses,
    version: changed ? preferred : source?.version,
    label: changed && preferred ? bibleVersionNames[preferred] : writtenName,
    writtenName,
    changed,
  };
}
