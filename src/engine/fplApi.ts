import type { SquadInput } from "./types.ts";

const BASE = "https://fantasy.premierleague.com/api";

export interface ImportedTeam extends SquadInput {
  teamName: string;
  overallRank: number | null;
  fromGameweek: number;
  activeChip: string | null;
}

/**
 * Import a manager's squad from the public endpoints. Picks become public only after a
 * deadline, so we read the last started gameweek; transfers made since then are not visible
 * and must be edited by the user.
 */
export async function importTeam(entryId: number, nextGameweek: number, fetchFn: typeof fetch = fetch): Promise<ImportedTeam> {
  const gw = nextGameweek - 1;
  const [entryRes, picksRes] = await Promise.all([
    fetchFn(`${BASE}/entry/${entryId}/`),
    fetchFn(`${BASE}/entry/${entryId}/event/${gw}/picks/`),
  ]);
  if (entryRes.status === 404) throw new Error("team_not_found");
  if (!entryRes.ok || !picksRes.ok) throw new Error("fpl_unavailable");
  const entry = await entryRes.json();
  const picks = await picksRes.json();
  return {
    teamName: entry.name,
    overallRank: entry.summary_overall_rank ?? null,
    playerIds: picks.picks.map((p: { element: number }) => p.element),
    bank: (picks.entry_history?.bank ?? 0) / 10,
    freeTransfers: 1,
    fromGameweek: gw,
    activeChip: picks.active_chip ?? null,
  };
}
