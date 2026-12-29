import type {
  CaptainOption, ChipAdvice, Lineup, Plan, PlayerPrediction, Position, Recommendation, SquadInput, Transfer,
} from "./types.ts";

export const SQUAD_LIMITS: Record<Position, number> = { GK: 2, DEF: 5, MID: 5, FWD: 3 };
export const MAX_PER_CLUB = 3;
export const HIT_COST = 4;
/** Points credited to keeping a free transfer (future flexibility). Heuristic, not yet backtested. */
export const ROLL_VALUE = 0.5;

type Index = Map<number, PlayerPrediction>;

const FORMATIONS: [number, number, number][] = [];
for (let d = 3; d <= 5; d++) for (let m = 2; m <= 5; m++) for (let f = 1; f <= 3; f++) if (d + m + f === 10) FORMATIONS.push([d, m, f]);

export function indexPlayers(players: PlayerPrediction[]): Index {
  return new Map(players.map((p) => [p.id, p]));
}

/** Expected points of a player in the k-th gameweek of the horizon (0 = next). */
export function xpAt(p: PlayerPrediction | undefined, k = 0): number {
  if (!p) return 0;
  if (p.xpByGw && p.xpByGw.length > k) return p.xpByGw[k];
  return k === 0 ? p.xp : 0;
}

/** Best starting XI, bench order and captaincy for gameweek k of the horizon. */
export function bestLineup(ids: number[], idx: Index, k = 0, withCaptain = true): Lineup {
  const xp = (id: number) => xpAt(idx.get(id), k);
  const desc = (a: number, b: number) => xp(b) - xp(a);
  const groups: Record<Position, number[]> = { GK: [], DEF: [], MID: [], FWD: [] };
  for (const id of ids) {
    const p = idx.get(id);
    if (!p) throw new Error(`unknown player ${id}`);
    groups[p.position].push(id);
  }
  for (const key of Object.keys(groups) as Position[]) groups[key].sort(desc);
  let best: Lineup | null = null;
  for (const [d, m, f] of FORMATIONS) {
    if (groups.DEF.length < d || groups.MID.length < m || groups.FWD.length < f || groups.GK.length < 1) continue;
    const starters = [groups.GK[0], ...groups.DEF.slice(0, d), ...groups.MID.slice(0, m), ...groups.FWD.slice(0, f)];
    const sorted = [...starters].sort(desc);
    const total = starters.reduce((s, id) => s + xp(id), 0) + (withCaptain ? xp(sorted[0]) : 0);
    if (!best || total > best.expectedPoints + 1e-9) {
      const outfieldBench = [...groups.DEF.slice(d), ...groups.MID.slice(m), ...groups.FWD.slice(f)].sort(desc);
      best = {
        starters, bench: [...groups.GK.slice(1), ...outfieldBench], captain: sorted[0], viceCaptain: sorted[1],
        formation: `${d}-${m}-${f}`, expectedPoints: total,
      };
    }
  }
  if (!best) throw new Error("squad cannot form a valid XI");
  return best;
}

export function validateSquad(ids: number[], idx: Index): string[] {
  const errors: string[] = [];
  if (ids.length !== 15) errors.push(`squad_size:${ids.length}`);
  if (new Set(ids).size !== ids.length) errors.push("duplicate_player");
  const pos: Record<string, number> = {};
  const club: Record<string, number> = {};
  for (const id of ids) {
    const p = idx.get(id);
    if (!p) { errors.push(`unknown_player:${id}`); continue; }
    pos[p.position] = (pos[p.position] ?? 0) + 1;
    club[p.team] = (club[p.team] ?? 0) + 1;
  }
  for (const k of Object.keys(SQUAD_LIMITS) as Position[]) if ((pos[k] ?? 0) !== SQUAD_LIMITS[k]) errors.push(`position_count:${k}`);
  for (const [t, n] of Object.entries(club)) if (n > MAX_PER_CLUB) errors.push(`club_limit:${t}`);
  return errors;
}

export function applyTransfers(ids: number[], ts: Transfer[]): number[] {
  const out = new Set(ts.map((t) => t.out));
  return [...ids.filter((id) => !out.has(id)), ...ts.map((t) => t.in)];
}

function feasible(ids: number[], ts: Transfer[], bank: number, idx: Index): number | null {
  let money = bank;
  for (const t of ts) money += idx.get(t.out)!.price - idx.get(t.in)!.price;
  if (money < -1e-9) return null;
  const club: Record<string, number> = {};
  for (const id of applyTransfers(ids, ts)) {
    const team = idx.get(id)!.team;
    club[team] = (club[team] ?? 0) + 1;
    if (club[team] > MAX_PER_CLUB) return null;
  }
  return money;
}

/**
 * Compare three plans over the horizon (no transfer, best single, best double), each scored
 * as the best XI per gameweek WITHOUT the captain, minus hits. The captain is decided
 * separately for the chosen squad. Selling price = current price (not public).
 */
export function recommend(squad: SquadInput, players: PlayerPrediction[], opts: { poolPerPosition?: number } = {}): Recommendation {
  const idx = indexPlayers(players);
  const H = Math.max(1, ...players.map((p) => p.xpByGw?.length ?? 1));
  const pool = opts.poolPerPosition ?? 20;
  const owned = new Set(squad.playerIds);
  const horizonXp = (p: PlayerPrediction) => Array.from({ length: H }, (_, k) => xpAt(p, k)).reduce((a, b) => a + b, 0);
  const score = (ids: number[]) => Array.from({ length: H }, (_, k) => bestLineup(ids, idx, k, false).expectedPoints);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

  const candidates: Record<Position, number[]> = { GK: [], DEF: [], MID: [], FWD: [] };
  for (const p of [...players].sort((a, b) => horizonXp(b) - horizonXp(a))) {
    if (owned.has(p.id) || p.availability === 0) continue;
    if (candidates[p.position].length < pool) candidates[p.position].push(p.id);
  }
  const make = (kind: Plan["kind"], ts: Transfer[], bank: number): Plan => {
    const pointsByGw = score(applyTransfers(squad.playerIds, ts));
    const total = sum(pointsByGw);
    const hitCost = Math.max(0, ts.length - squad.freeTransfers) * HIT_COST;
    return { kind, transfers: ts, pointsByGw, total, hitCost, net: total - hitCost, vsNone: 0, bankAfter: bank };
  };
  const none = make("none", [], squad.bank);
  let bestOne: Plan | null = null, bestTwo: Plan | null = null;
  const outs = squad.playerIds;
  for (const o of outs) for (const i of candidates[idx.get(o)!.position]) {
    const ts = [{ out: o, in: i }];
    const bank = feasible(outs, ts, squad.bank, idx);
    if (bank === null) continue;
    const p = make("one", ts, bank);
    if (!bestOne || p.net > bestOne.net) bestOne = p;
  }
  for (let a = 0; a < outs.length; a++) for (let b = a + 1; b < outs.length; b++) {
    const ca = candidates[idx.get(outs[a])!.position].slice(0, 10), cb = candidates[idx.get(outs[b])!.position].slice(0, 10);
    for (const i of ca) for (const j of cb) {
      if (i === j) continue;
      const ts = [{ out: outs[a], in: i }, { out: outs[b], in: j }];
      const bank = feasible(outs, ts, squad.bank, idx);
      if (bank === null) continue;
      const p = make("two", ts, bank);
      if (!bestTwo || p.net > bestTwo.net) bestTwo = p;
    }
  }
  const plans = [none, bestOne, bestTwo].filter((p): p is Plan => p !== null);
  for (const p of plans) p.vsNone = p.net - none.net;
  const rollValue = squad.freeTransfers < 5 ? ROLL_VALUE : 0;
  // A move has to beat the value of keeping a free transfer; otherwise roll.
  let chosen = none;
  for (const p of plans) if (p !== none && p.vsNone > rollValue && p.net > chosen.net) chosen = p;

  const finalIds = applyTransfers(squad.playerIds, chosen.transfers);
  const lineup = bestLineup(finalIds, idx, 0, true);
  const captainOptions: CaptainOption[] = [...lineup.starters]
    .sort((a, b) => xpAt(idx.get(b)) - xpAt(idx.get(a))).slice(0, 5).map((id) => ({ id, xp: xpAt(idx.get(id)) }));

  const chips = new Set(squad.chips ?? []);
  const chipAdvice: ChipAdvice[] = [];
  if (chips.has("benchboost")) {
    const v = Array.from({ length: H }, (_, k) => sum(bestLineup(finalIds, idx, k, false).bench.map((id) => xpAt(idx.get(id), k))));
    chipAdvice.push({ chip: "benchboost", valueByGw: v, bestIndex: v.indexOf(Math.max(...v)) });
  }
  if (chips.has("triplecaptain")) {
    const v = Array.from({ length: H }, (_, k) => { const l = bestLineup(finalIds, idx, k, true); return xpAt(idx.get(l.captain), k); });
    chipAdvice.push({ chip: "triplecaptain", valueByGw: v, bestIndex: v.indexOf(Math.max(...v)) });
  }

  const risks: string[] = [];
  // A new signing gets its warnings even when it starts on the bench.
  for (const id of new Set([...lineup.starters, ...chosen.transfers.map((t) => t.in)])) {
    const p = idx.get(id)!;
    if (p.availability < 1) risks.push(`flagged:${id}`);
    else if (p.pPlay < 0.6) risks.push(`low_minutes:${id}`);
    if (Math.abs(p.xpA - p.xpB) > 1.5) risks.push(`engines_disagree:${id}`);
    if (p.intel?.quotes?.length) risks.push(`quote:${id}`);
    if (p.intel?.conflict) risks.push(`sources_conflict:${id}`);
    // A flagged player's absence from the predicted line-up is already covered by the flag.
    if (p.intel?.notInXi && p.availability === 1) risks.push(`not_in_xi:${id}`);
  }
  return {
    gameweeks: Array.from({ length: H }, (_, k) => k),
    plans, chosen, transfers: chosen.transfers, hitCost: chosen.hitCost, netGain: chosen.vsNone,
    bankAfter: chosen.bankAfter, lineup, captainOptions, chipAdvice, risks, rollValue,
  };
}
