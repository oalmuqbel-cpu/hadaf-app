import type { PlayerPrediction, PredictionsFile } from "./types.ts";

/** One gameweek and its deadline, from bootstrap-static `events`. */
export interface EventLite { id: number; deadline: string }

/**
 * final:        the predictions target the next open gameweek and were made close to its deadline.
 * provisional:  the gameweek in the file has started (or the file is old), so the app advises for the
 *               next open gameweek using the later gameweeks of the file's horizon. A fresh file follows.
 * unavailable:  the file has nothing for the next open gameweek: the app asks the user to wait.
 */
export type TargetMode = "final" | "provisional" | "unavailable";

export interface Target {
  mode: TargetMode;
  gameweek: number;           // the gameweek the advice is for (the next one that has not started)
  deadline: string | null;    // its deadline, when known
  basedOnGw: number;          // the gameweek the predictions file was made for
  finalBy: string | null;     // when the final analysis is due (deadline minus FINAL_LEAD_HOURS)
  predictions: PredictionsFile; // the file re-based on `gameweek` (unchanged when final)
}

/** The final analysis is published about this long before a deadline. */
export const FINAL_LEAD_HOURS = 24;
/** A file made earlier than this before its deadline misses most press conferences: provisional. */
export const FINAL_WINDOW_HOURS = 36;

const HOUR = 3600_000;
const ms = (iso: string) => Date.parse(iso);
const createdMs = (stamp: string) =>
  ms(stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"));
/** Null once that time has passed, so the app never promises an analysis for a moment already gone. */
const finalByOf = (deadline: string | null, now: number) => {
  const t = deadline ? ms(deadline) - FINAL_LEAD_HOURS * HOUR : 0;
  return t > now ? new Date(t).toISOString() : null;
};

/** Events from a raw bootstrap-static payload. */
export function parseEvents(raw: { events?: { id: number; deadline_time: string }[] }): EventLite[] {
  return (raw.events ?? []).map((e) => ({ id: e.id, deadline: e.deadline_time }));
}

/** The first gameweek whose deadline is still ahead. */
export function nextOpenEvent(events: EventLite[], now: number): EventLite | null {
  return [...events].sort((a, b) => a.id - b.id).find((e) => ms(e.deadline) > now) ?? null;
}

/** Drop the first k gameweeks of a player's horizon. Per-match details of the dropped gameweek go too. */
function shiftPlayer(p: PlayerPrediction, k: number): PlayerPrediction {
  const xpByGw = p.xpByGw?.slice(k);
  const oppByGw = p.oppByGw?.slice(k);
  return {
    ...p,
    xp: xpByGw?.[0] ?? 0,
    xpByGw,
    xpFitByGw: p.xpFitByGw?.slice(k),
    availByGw: p.availByGw?.slice(k),
    dayByGw: p.dayByGw?.slice(k),
    availability: p.availByGw?.[k] ?? p.availability,
    oppByGw,
    venueByGw: p.venueByGw?.slice(k),
    opponent: oppByGw?.[0] ?? "",
    // These were computed for the gameweek that has started, not for the new target.
    expMinutes: undefined, pGoal: undefined, pAssist: undefined, pCleanSheet: undefined, xpM: undefined,
    // Set-piece roles outlive a gameweek; news, line-ups and odds do not.
    intel: p.intel?.setPieces ? { setPieces: p.intel.setPieces } : undefined,
  };
}

/**
 * Decide which gameweek the app advises for. `events` may be null when the live calendar could not
 * be fetched; then the file's own deadline and horizon are used.
 */
export function resolveTarget(file: PredictionsFile, events: EventLite[] | null, now: number): Target {
  const gws = file.gameweeks ?? [file.gameweek];
  const next = events ? nextOpenEvent(events, now) : null;
  const fileOpen = ms(file.deadline) > now;
  const nextGw = next?.id ?? (fileOpen ? file.gameweek : gws.find((g) => g > file.gameweek) ?? file.gameweek + 1);
  const deadline = next?.deadline ?? (nextGw === file.gameweek ? file.deadline : null);

  if (nextGw === file.gameweek && fileOpen) {
    const early = ms(file.deadline) - createdMs(file.createdUtc) > FINAL_WINDOW_HOURS * HOUR;
    return {
      mode: early ? "provisional" : "final", gameweek: nextGw, deadline: file.deadline, basedOnGw: file.gameweek,
      finalBy: early ? finalByOf(file.deadline, now) : null, predictions: file,
    };
  }

  const k = gws.indexOf(nextGw);
  const covered = k > 0 && file.players.some((p) => (p.xpByGw?.length ?? 0) > k);
  if (!covered) {
    return { mode: "unavailable", gameweek: nextGw, deadline, basedOnGw: file.gameweek, finalBy: finalByOf(deadline, now), predictions: file };
  }
  const left = gws.slice(k);
  return {
    mode: "provisional", gameweek: nextGw, deadline, basedOnGw: file.gameweek, finalBy: finalByOf(deadline, now),
    predictions: {
      ...file, gameweek: nextGw, deadline: deadline ?? "", gameweeks: left, horizonGameweeks: left.length,
      players: file.players.map((p) => shiftPlayer(p, k)),
    },
  };
}

/** Short local date and time for a deadline, e.g. "Friday 25 December, 14:00". Empty when unknown. */
export function formatWhen(iso: string | null, lang: "ar" | "en" = "en"): string {
  if (!iso || Number.isNaN(ms(iso))) return "";
  return new Date(iso).toLocaleString(lang === "ar" ? "ar-u-ca-gregory-nu-latn" : "en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}
