import { undated, type Capture, type PlateVersion } from "../src/core/types.ts";

/** What Esri said of one release: its capture, `null` when it answered that it has none, `undefined` when it did not answer. */
export type Answer = Capture | null | undefined;
export type VersionRow = PlateVersion;

/** Lists saved before a silence and a "there is none" were told apart have a bare null: those are asked again too. */
export const pending = undated;

/** What is kept of an answer: a capture, a settled "there is none", or a question still open. */
export const settled = (answer: Answer): { capture: Capture | null; unanswered?: boolean } => (answer ? { capture: answer } : { capture: null, unanswered: answer === undefined });

/**
 * Asks for the captures that are missing, a few at a time and once more for those that failed: under load Esri leaves
 * questions unanswered, and a plate without a date cannot be compared with the others.
 */
export async function fillCaptures(rows: VersionRow[], ask: (release: number) => Promise<Answer>, { atOnce = 6, rounds = 2 } = {}): Promise<VersionRow[]> {
  const out = rows.map((row) => ({ ...row }));
  for (let round = 0; round < rounds; round++) {
    const left = out.filter(pending);
    // Gentler the second time: what made it silent was often the number of questions.
    const width = Math.max(1, Math.round(atOnce / (round + 1)));
    let next = 0;
    const work = async () => {
      while (next < left.length) {
        const row = left[next++]!;
        const { capture, unanswered } = settled(await ask(row.release).catch(() => undefined));
        row.capture = capture;
        if (unanswered === undefined) delete row.unanswered;
        else row.unanswered = unanswered;
      }
    };
    await Promise.all(Array.from({ length: Math.min(width, left.length) }, work));
  }
  return out;
}
