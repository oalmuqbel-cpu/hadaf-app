import { chipExpiry, FIRST_SET_LAST_GW } from "./chips.ts";
import type { Chip, SquadInput } from "./types.ts";

const BASE = "https://fantasy.premierleague.com/api";

export interface ImportedTeam extends SquadInput {
  teamName: string;
  overallRank: number | null;
  fromGameweek: number;
  activeChip: string | null;
  chipsLeft: Chip[] | null;  // from the public history; null when it could not be read
  chipsUsed?: Chip[];        // ticked by the user but already played
  chipsDetected?: boolean;   // advice covers chips read from the history, not ticked
}

const CHIP_NAMES: Record<string, Chip> = { wildcard: "wildcard", freehit: "freehit", bboost: "benchboost", "3xc": "triplecaptain" };

/** Chips not yet played in the half of the season that `gameweek` belongs to. */
export function chipsLeft(played: { name: string; event: number }[], gameweek: number): Chip[] {
  const from = gameweek <= FIRST_SET_LAST_GW ? 1 : FIRST_SET_LAST_GW + 1, to = chipExpiry(gameweek);
  const used = new Set(played.filter((c) => c.event >= from && c.event <= to).map((c) => CHIP_NAMES[c.name]));
  return Object.values(CHIP_NAMES).filter((c) => !used.has(c));
}

/** The chips to advise on: the ticked ones that are really left, or everything left when none is ticked. */
export function chooseChips(ticked: Chip[], left: Chip[] | null): Pick<ImportedTeam, "chips" | "chipsUsed" | "chipsDetected"> {
  if (!left) return { chips: ticked, chipsUsed: [], chipsDetected: false };
  if (!ticked.length) return { chips: left, chipsUsed: [], chipsDetected: left.length > 0 };
  return { chips: ticked.filter((c) => left.includes(c)), chipsUsed: ticked.filter((c) => !left.includes(c)), chipsDetected: false };
}

/**
 * Import a manager's squad from the public endpoints. Picks become public only after a
 * deadline, so we read the last started gameweek; transfers made since then are not visible
 * and must be edited by the user.
 */
export async function importTeam(entryId: number, nextGameweek: number, fetchFn: typeof fetch = fetch): Promise<ImportedTeam> {
  const gw = nextGameweek - 1;
  const picksOf = (g: number) => fetchFn(`${BASE}/entry/${entryId}/event/${g}/picks/`);
  const [entryRes, picksRes, historyRes] = await Promise.all([
    fetchFn(`${BASE}/entry/${entryId}/`),
    picksOf(gw),
    // Only used to know which chips are left: the import works without it.
    fetchFn(`${BASE}/entry/${entryId}/history/`).catch(() => null),
  ]);
  if (entryRes.status === 404) throw new Error("team_not_found");
  if (!entryRes.ok || !picksRes.ok) throw new Error("fpl_unavailable");
  const entry = await entryRes.json();
  let picks = await picksRes.json();
  const activeChip: string | null = picks.active_chip ?? null;
  if (activeChip === "freehit" && gw > 1) {
    // A free hit squad lasts one gameweek: the real squad is the one from the week before.
    const before = await picksOf(gw - 1);
    if (!before.ok) throw new Error("fpl_unavailable");
    picks = await before.json();
  }
  const history = historyRes?.ok ? await historyRes.json().catch(() => null) : null;
  return {
    teamName: entry.name,
    overallRank: entry.summary_overall_rank ?? null,
    playerIds: picks.picks.map((p: { element: number }) => p.element),
    bank: (picks.entry_history?.bank ?? 0) / 10,
    freeTransfers: 1,
    fromGameweek: gw,
    activeChip,
    chipsLeft: Array.isArray(history?.chips) ? chipsLeft(history.chips, nextGameweek) : null,
  };
}
