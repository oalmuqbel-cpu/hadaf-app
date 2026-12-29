import { chipExpiry, FIRST_SET_LAST_GW } from "./chips.ts";
import type { ElementLite } from "./playerDetail.ts";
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

interface TransferRow { element_in: number; element_in_cost: number; event: number; time: string }

/** What the user paid: the last transfer in, or the season's opening price for a player held since GW1. */
export function buyPrices(ids: number[], transfers: TransferRow[], freeHitGws: number[], startedGw: number, elements?: Map<number, ElementLite>): Record<number, number> {
  const out: Record<number, number> = {};
  // Free hit signings are handed back after the gameweek, so they are not purchases.
  const kept = transfers.filter((t) => !freeHitGws.includes(t.event)).sort((a, b) => a.time.localeCompare(b.time));
  for (const id of ids) {
    const bought = kept.filter((t) => t.element_in === id).at(-1);
    const el = elements?.get(id);
    if (bought) out[id] = bought.element_in_cost / 10;
    else if (el && startedGw === 1) out[id] = Math.round((el.nowCost - el.costChangeStart) * 10) / 10;
  }
  return out;
}

/**
 * Import a manager's squad from the public endpoints. Picks become public only after a
 * deadline, so we read the last started gameweek; transfers made since then are not visible
 * and must be edited by the user.
 */
export async function importTeam(entryId: number, nextGameweek: number, fetchFn: typeof fetch = fetch, elements?: Map<number, ElementLite>): Promise<ImportedTeam> {
  const gw = nextGameweek - 1;
  const picksOf = (g: number) => fetchFn(`${BASE}/entry/${entryId}/event/${g}/picks/`);
  const [entryRes, picksRes, historyRes, transfersRes] = await Promise.all([
    fetchFn(`${BASE}/entry/${entryId}/`),
    picksOf(gw),
    // Only for the chips left and the selling prices: the import works without them.
    fetchFn(`${BASE}/entry/${entryId}/history/`).catch(() => null),
    fetchFn(`${BASE}/entry/${entryId}/transfers/`).catch(() => null),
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
  const transfers = transfersRes?.ok ? await transfersRes.json().catch(() => null) : null;
  const playerIds: number[] = picks.picks.map((p: { element: number }) => p.element);
  const freeHits = (history?.chips ?? []).filter((c: { name: string }) => c.name === "freehit").map((c: { event: number }) => c.event);
  return {
    teamName: entry.name,
    overallRank: entry.summary_overall_rank ?? null,
    playerIds,
    buyPrices: Array.isArray(transfers) ? buyPrices(playerIds, transfers, freeHits, entry.started_event ?? 0, elements) : undefined,
    bank: (picks.entry_history?.bank ?? 0) / 10,
    freeTransfers: 1,
    fromGameweek: gw,
    activeChip,
    chipsLeft: Array.isArray(history?.chips) ? chipsLeft(history.chips, nextGameweek) : null,
  };
}
