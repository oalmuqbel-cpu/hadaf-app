import { parseEvents, type EventLite } from "./gameweek.ts";
import type { PlayerPrediction } from "./types.ts";

const BASE = "https://fantasy.premierleague.com/api";

/** The few bootstrap fields the player page needs. */
export interface BootstrapLite {
  totalPlayers: number;
  teams: Map<number, { name: string; short: string }>;
  elements: Map<number, ElementLite>;
  events: EventLite[];
}

export interface ElementLite {
  id: number;
  nowCost: number;            // millions
  costChangeStart: number;    // millions since season start
  selectedByPercent: number;
  form: number;
  pointsPerGame: number;
  totalPoints: number;
  minutes: number;
  starts: number;
  status: string;
  news: string;
  chanceNext: number | null;  // 0..100, null = no flag
  transfersInEvent: number;
  transfersOutEvent: number;
}

interface HistoryRow { round: number; total_points: number; minutes: number; opponent_team: number; was_home: boolean; value: number; selected: number }
interface FixtureRow { event: number | null; team_h: number; team_a: number; is_home: boolean; difficulty: number }
export interface ElementSummary { history: HistoryRow[]; fixtures: FixtureRow[] }

let bootstrapCache: Promise<BootstrapLite> | null = null;
let bootstrapAt = 0;
/** Long enough to share one download between screens, short enough to count as live. */
const BOOTSTRAP_MAX_AGE = 15_000;
// The game's servers may hand out a copy up to 5 minutes old. The minute in the address limits that to
// one minute, while everyone asking in the same minute still shares one copy.

/** bootstrap-static is ~2 MB, so it is shared by the whole app and refetched when older than 15 seconds. */
export function fetchBootstrap(fetchFn: typeof fetch = fetch): Promise<BootstrapLite> {
  if (!bootstrapCache || Date.now() - bootstrapAt > BOOTSTRAP_MAX_AGE) {
    bootstrapAt = Date.now();
    bootstrapCache = fetchFn(`${BASE}/bootstrap-static/?v=${Math.floor(bootstrapAt / 60_000)}`, { cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("fpl_unavailable"); return r.json(); })
      .then(parseBootstrap)
      .catch((e) => { bootstrapCache = null; throw e; });
  }
  return bootstrapCache;
}

export function parseBootstrap(raw: any): BootstrapLite {
  const teams = new Map<number, { name: string; short: string }>();
  for (const t of raw.teams) teams.set(t.id, { name: t.name, short: t.short_name });
  const elements = new Map<number, ElementLite>();
  for (const e of raw.elements) {
    elements.set(e.id, {
      id: e.id,
      nowCost: e.now_cost / 10,
      costChangeStart: e.cost_change_start / 10,
      selectedByPercent: Number(e.selected_by_percent),
      form: Number(e.form),
      pointsPerGame: Number(e.points_per_game),
      totalPoints: e.total_points,
      minutes: e.minutes,
      starts: e.starts ?? 0,
      status: e.status,
      news: e.news ?? "",
      chanceNext: e.chance_of_playing_next_round ?? null,
      transfersInEvent: e.transfers_in_event ?? 0,
      transfersOutEvent: e.transfers_out_event ?? 0,
    });
  }
  return { totalPlayers: raw.total_players, teams, elements, events: parseEvents(raw) };
}

export async function fetchElementSummary(id: number, fetchFn: typeof fetch = fetch): Promise<ElementSummary> {
  const r = await fetchFn(`${BASE}/element-summary/${id}/`);
  if (!r.ok) throw new Error("fpl_unavailable");
  const j = await r.json();
  return { history: j.history ?? [], fixtures: j.fixtures ?? [] };
}

export interface PastCell {
  gw: number;
  played: boolean;          // false = blank gameweek for the club
  points: number;
  minutes: number;
  opp: string;              // "ARS (H)" or "ARS (H)+CHE (A)" for doubles
  price: number | null;     // millions at that gameweek
}

export interface NextCell {
  gw: number;
  opp: string;              // "" = blank gameweek
  difficulty: number;       // 1..5, highest of a double; 0 when blank
  double: boolean;
  xp: number | null;        // our expected points when the gameweek is in the prediction horizon
}

export interface PlayerDetail {
  past: PastCell[];
  next: NextCell[];
  avgPoints: number;        // per played gameweek in the window
  avgMinutes: number;
  priceStart: number | null;
}

/**
 * Group the per-match history into gameweeks (doubles are summed, blanks kept as empty cells)
 * and join the upcoming fixtures with our per-gameweek predictions.
 */
export function buildDetail(
  s: ElementSummary, teams: BootstrapLite["teams"], nextGw: number, p: PlayerPrediction,
  predGws: number[], opts: { pastCount?: number; nextCount?: number } = {},
): PlayerDetail {
  const pastCount = opts.pastCount ?? 10, nextCount = opts.nextCount ?? 6;
  const short = (id: number) => teams.get(id)?.short ?? "?";
  const past: PastCell[] = [];
  const firstGw = Math.max(1, nextGw - pastCount);
  for (let gw = firstGw; gw < nextGw; gw++) {
    const rows = s.history.filter((h) => h.round === gw);
    past.push({
      gw,
      played: rows.length > 0,
      points: rows.reduce((a, h) => a + h.total_points, 0),
      minutes: rows.reduce((a, h) => a + h.minutes, 0),
      opp: rows.map((h) => `${short(h.opponent_team)} (${h.was_home ? "H" : "A"})`).join("+"),
      price: rows.length ? rows[rows.length - 1].value / 10 : null,
    });
  }
  const next: NextCell[] = [];
  for (let gw = nextGw; gw < nextGw + nextCount; gw++) {
    const rows = s.fixtures.filter((f) => f.event === gw);
    const k = predGws.indexOf(gw);
    next.push({
      gw,
      opp: rows.map((f) => `${short(f.is_home ? f.team_a : f.team_h)} (${f.is_home ? "H" : "A"})`).join("+"),
      difficulty: rows.length ? Math.max(...rows.map((f) => f.difficulty)) : 0,
      double: rows.length > 1,
      xp: k >= 0 && p.xpByGw ? p.xpByGw[k] ?? null : k === 0 ? p.xp : null,
    });
  }
  const played = past.filter((c) => c.played);
  const sorted = [...s.history].sort((a, b) => a.round - b.round);
  return {
    past, next,
    avgPoints: played.length ? played.reduce((a, c) => a + c.points, 0) / played.length : 0,
    avgMinutes: played.length ? played.reduce((a, c) => a + c.minutes, 0) / played.length : 0,
    priceStart: sorted.length ? sorted[0].value / 10 : null,
  };
}

/** Points heat level 0..4 used to colour past gameweeks. */
export function pointsLevel(points: number, played: boolean): number {
  if (!played) return -1;
  if (points <= 1) return 0;
  if (points <= 3) return 1;
  if (points <= 5) return 2;
  if (points <= 8) return 3;
  return 4;
}
