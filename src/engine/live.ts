import type { BootstrapLite, ElementLite } from "./playerDetail.ts";
import type { PlayerPrediction, PredictionsFile } from "./types.ts";

/**
 * Lays the game's live injury flags and prices over the predictions file, so a player ruled out after the
 * file was made is never started or bought. Mirrors horizon_availability in the Python model (intel.py).
 */
const OUT_STATUSES = new Set(["i", "s", "u", "n"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86_400_000;
/** Injured with no return date: first later gameweek, then every one after it. */
const UNKNOWN_RETURN = [0, 0.25];
/** First gameweek after the expected return, then every one after it. */
const AFTER_RETURN = [0.5, 0.75];

/** The game's own chance of playing in the next gameweek, 0..1. */
export function officialChance(status: string, chanceNext: number | null): number {
  return chanceNext != null ? chanceNext / 100 : OUT_STATUSES.has(status) ? 0 : 1;
}

/** "Expected back 27 Dec" / "Suspended until 2 Jan" -> ISO date (next occurrence), or null. */
export function returnDate(news: string, now: number): string | null {
  const m = /(?:back|until) (\d{1,2}) ([A-Z][a-z]{2})/.exec(news);
  const month = m ? MONTHS.indexOf(m[2]) : -1;
  if (!m || month < 0) return null;
  const year = new Date(now).getUTCFullYear();
  let t = Date.UTC(year, month, Number(m[1]));
  if (t < now - 90 * DAY) t = Date.UTC(year + 1, month, Number(m[1]));
  return new Date(t).toISOString().slice(0, 10);
}

/** Availability in each gameweek; days[k] is the club's first match date in it ("" = no match). */
export function horizonAvailability(chance: number, status: string, back: string | null, days: string[]): number[] {
  let after = 0, unknown = 0;
  return days.map((day, k) => {
    if (k === 0 || chance >= 1) return chance;
    if (chance > 0) {
      const v = 1 - (1 - chance) * 0.5 ** k;
      return back && day && back > day ? Math.min(v, chance) : v;
    }
    if (!back) return UNKNOWN_RETURN[Math.min(unknown++, 1)];
    if (!day || back > day) return 0;
    return status === "s" ? 1 : AFTER_RETURN[Math.min(after++, 1)];
  });
}

function livePlayer(p: PlayerPrediction, el: ElementLite, now: number): PlayerPrediction {
  const chance = officialChance(el.status, el.chanceNext);
  const out: PlayerPrediction = { ...p, price: el.nowCost, status: el.status, news: el.news };
  const { xpFitByGw: fit, availByGw: stored, dayByGw: days } = p;
  if (!fit || !stored || !days) {
    // A file without per-gameweek availability: only the certain case can be corrected.
    return chance > 0 ? out : { ...out, availability: 0, xp: 0, xpByGw: p.xpByGw?.map((x, k) => (k === 0 ? 0 : x)) };
  }
  const live = horizonAvailability(chance, el.status, returnDate(el.news, now), days);
  // Flag unchanged since the file: keep whatever the file's other sources (managers, trackers) lowered further.
  const unchanged = p.officialChance === chance;
  const avail = live.map((v, k) => (unchanged ? Math.min(v, stored[k]) : v));
  const xpByGw = fit.map((x, k) => x * avail[k]);
  return { ...out, availability: avail[0], availByGw: avail, xpByGw, xp: xpByGw[0] ?? 0 };
}

/** Everything the advice takes from the live feed; the advice is recalculated only when this changes. */
export function liveSignature(b: BootstrapLite): string {
  const parts = b.events.map((e) => `${e.id}@${e.deadline}`);
  for (const e of b.elements.values()) parts.push(`${e.id}:${e.status}:${e.chanceNext}:${e.nowCost}:${e.news}`);
  return parts.join("|");
}

export function applyLive(file: PredictionsFile, elements: Map<number, ElementLite>, now: number): PredictionsFile {
  return {
    ...file,
    players: file.players.map((p) => {
      const el = elements.get(p.id);
      return el ? livePlayer(p, el, now) : p;
    }),
  };
}
