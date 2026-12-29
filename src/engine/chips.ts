import { applyTransfers, bestLineup, indexPlayers, MAX_PER_CLUB, SQUAD_LIMITS, xpAt } from "./optimizer.ts";
import type { Chip, ChipAdvice, Lineup, PlayerPrediction, Position, Recommendation, SquadInput } from "./types.ts";

/** Chips come in two sets: the first can be played up to GW19, the second from GW20 to GW38. */
export const FIRST_SET_LAST_GW = 19;
export const SEASON_LAST_GW = 38;
/** Two weeks closer than this are within the model's noise: shown as a close call. Heuristic. */
export const CLOSE_CALL = 1.5;
/** Weight of a bench player when picking a squad, so the bench is made of people who play. */
const BENCH_WEIGHT = 0.05;

const POSITIONS: Position[] = ["GK", "DEF", "MID", "FWD"];
const XI_MIN: Record<Position, number> = { GK: 1, DEF: 3, MID: 2, FWD: 1 };

export function chipExpiry(gameweek: number): number {
  return gameweek <= FIRST_SET_LAST_GW ? FIRST_SET_LAST_GW : SEASON_LAST_GW;
}

interface Item { id: number; pos: number; club: string; price: number; xp: number[]; total: number }

/** Best XI + captain (+ a sliver of the bench) summed over the weeks. Same XI as bestLineup, but cheap. */
function squadValue(squad: Item[], weeks: number): number {
  let value = 0;
  for (let k = 0; k < weeks; k++) {
    const by: number[][] = [[], [], [], []];
    for (const s of squad) by[s.pos].push(s.xp[k]);
    const rest: number[] = [];
    let xi = 0, top = 0, bench = 0;
    for (let p = 0; p < 4; p++) {
      by[p].sort((a, b) => b - a);
      top = Math.max(top, by[p][0]);
      const min = XI_MIN[POSITIONS[p]];
      for (let i = 0; i < by[p].length; i++) {
        if (i < min) xi += by[p][i]; else if (p === 0) bench += by[p][i]; else rest.push(by[p][i]);
      }
    }
    rest.sort((a, b) => b - a);
    for (let i = 0; i < rest.length; i++) if (i < 4) xi += rest[i]; else bench += rest[i];
    value += xi + top + BENCH_WEIGHT * bench;
  }
  return value;
}

/**
 * A strong 15 within the budget and club limit for weeks from..to-1 (one week = Free Hit, several = Wildcard).
 * Starts from price-penalised greedy squads, then swaps one or two players while that helps. Not proven
 * optimal; tests compare it with the exact optimum on real data. Null when the budget fits no squad.
 */
export function bestSquad(players: PlayerPrediction[], budget: number, from: number, to: number): number[] | null {
  const weeks = to - from;
  const all: Item[] = players.map((p) => {
    const xp = Array.from({ length: weeks }, (_, k) => xpAt(p, from + k));
    return { id: p.id, pos: POSITIONS.indexOf(p.position), club: p.team, price: p.price, xp, total: xp.reduce((a, b) => a + b, 0) };
  });
  // Drop players that several cheaper (or equal) ones in the same position beat.
  const pool: Item[][] = POSITIONS.map((_, pos) => {
    const kept: Item[] = [];
    for (const it of all.filter((x) => x.pos === pos).sort((a, b) => b.total - a.total || a.price - b.price)) {
      if (kept.filter((x) => x.price <= it.price).length < SQUAD_LIMITS[POSITIONS[pos]]) kept.push(it);
    }
    return kept;
  });
  const cost = (s: Item[]) => s.reduce((a, x) => a + x.price, 0);
  const clubOk = (s: Item[]) => {
    const n = new Map<string, number>();
    for (const x of s) { const c = (n.get(x.club) ?? 0) + 1; if (c > MAX_PER_CLUB) return false; n.set(x.club, c); }
    return true;
  };
  const greedy = (penalty: number): Item[] | null => {
    const clubs = new Map<string, number>(), out: Item[] = [], need = POSITIONS.map((p) => SQUAD_LIMITS[p]);
    for (const x of pool.flat().sort((a, b) => (b.total - penalty * b.price) - (a.total - penalty * a.price))) {
      if (!need[x.pos] || (clubs.get(x.club) ?? 0) >= MAX_PER_CLUB) continue;
      out.push(x); need[x.pos]--; clubs.set(x.club, (clubs.get(x.club) ?? 0) + 1);
    }
    return out.length === 15 ? out : null;
  };
  const starts: Item[][] = [];
  for (let step = 0; step <= 40 && starts.length < 3; step++) {
    const s = greedy(weeks * step * 0.1);
    if (s && cost(s) <= budget + 1e-9) starts.push(s);
  }
  const cheapest = greedy(1e6);
  if (!starts.length && cheapest && cost(cheapest) <= budget + 1e-9) starts.push(cheapest);

  let best: Item[] | null = null, bestValue = -Infinity;
  for (const start of starts) {
    let cur = start, value = squadValue(cur, weeks);
    for (let round = 0; round < 40; round++) {
      let next: Item[] | null = null, nextValue = value + 1e-6;
      const money = budget - cost(cur) + 1e-9;
      const has = new Set(cur.map((x) => x.id));
      const consider = (s: Item[]) => { const v = squadValue(s, weeks); if (v > nextValue && clubOk(s)) { next = s; nextValue = v; } };
      for (let a = 0; a < 15; a++) for (const i of pool[cur[a].pos]) {
        if (has.has(i.id) || i.price - cur[a].price > money) continue;
        const s = cur.slice(); s[a] = i; consider(s);
      }
      // Pairs only once no single swap helps: a makes room (money or club limit) for an upgrade of b.
      if (!next) {
        const captain = Array.from({ length: weeks }, (_, k) => Math.max(...cur.map((x) => x.xp[k])));
        for (let b = 0; b < 15; b++) for (const j of pool[cur[b].pos]) {
          if (has.has(j.id)) continue;
          // The most the squad can gain from this upgrade, counting the captaincy.
          let bound = 0;
          for (let k = 0; k < weeks; k++) bound += Math.max(0, j.xp[k] - cur[b].xp[k]) + Math.max(0, j.xp[k] - captain[k]);
          for (let a = 0; a < 15; a++) {
            if (a === b || value + bound <= nextValue) continue;
            for (const i of pool[cur[a].pos]) {
              if (i.id === j.id || has.has(i.id) || (i.price >= cur[a].price && cur[a].club !== j.club)) continue;
              if (i.price - cur[a].price + j.price - cur[b].price > money) continue;
              const s = cur.slice(); s[a] = i; s[b] = j; consider(s);
            }
          }
        }
      }
      if (!next) break;
      cur = next; value = nextValue;
    }
    if (value > bestValue) { best = cur; bestValue = value; }
  }
  return best && best.map((x) => x.id);
}

/** Give each chip its own gameweek (one chip per gameweek), maximising the total gain. */
export function assignWeeks(values: number[][]): (number | null)[] {
  let best: (number | null)[] = values.map(() => null), bestSum = -Infinity;
  const walk = (i: number, used: Set<number>, picks: (number | null)[], sum: number) => {
    if (i === values.length) { if (sum > bestSum + 1e-9) { best = picks; bestSum = sum; } return; }
    values[i].forEach((v, k) => { if (!used.has(k)) walk(i + 1, new Set(used).add(k), [...picks, k], sum + v); });
    walk(i + 1, used, [...picks, null], sum);
  };
  walk(0, new Set(), [], 0);
  return best;
}

/**
 * The best gameweek for every chip the user still has, over the weeks that the predictions cover and the
 * chip can still be played in. Each value is points gained over not playing the chip that week:
 * bench boost = the bench, triple captain = the captain once more, free hit = the best one-week squad
 * minus the user's own, wildcard = the best new squad minus the user's own until the last covered week.
 */
export function adviseChips(squad: SquadInput, transfersIds: number[], players: PlayerPrediction[], gws: number[]): ChipAdvice[] {
  const chips = [...new Set(squad.chips ?? [])];
  if (!chips.length || !gws.length) return [];
  const idx = indexPlayers(players);
  const until = chipExpiry(gws[0]);
  const weeks = gws.filter((g) => g <= until).map((_, k) => k);
  const own = gws.map((_, k) => bestLineup(transfersIds, idx, k, true));
  const budget = squad.playerIds.reduce((s, id) => s + (idx.get(id)?.price ?? 0), squad.bank);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const rows = chips.map((chip) => {
    const lineups: (Lineup | undefined)[] = [];
    const values = weeks.map((k) => {
      if (chip === "benchboost") return sum(own[k].bench.map((id) => xpAt(idx.get(id), k)));
      if (chip === "triplecaptain") return xpAt(idx.get(own[k].captain), k);
      const end = chip === "freehit" ? k + 1 : gws.length;
      const ids = bestSquad(players, budget, k, end);
      if (!ids) return 0;
      lineups[k] = bestLineup(ids, idx, k, true);
      let gain = 0;
      for (let w = k; w < end; w++) gain += bestLineup(ids, idx, w, true).expectedPoints - own[w].expectedPoints;
      return Math.max(0, gain);
    });
    return { chip, values, lineups };
  });
  const picks = assignWeeks(rows.map((r) => r.values));
  return rows.map(({ chip, values, lineups }, i) => {
    const best = picks[i];
    const others = values.filter((_, k) => k !== best);
    return {
      chip, valueByGw: values, bestIndex: best, untilGw: until,
      close: best !== null && others.length > 0 && values[best] - Math.max(...others) < CLOSE_CALL,
      windowCovered: gws[weeks.length - 1] === until,
      lineup: best === null ? undefined : lineups[best],
    };
  });
}

/** Attach chip advice to a recommendation. The user's own squad includes the recommended transfers. */
export function withChipAdvice(r: Recommendation, squad: SquadInput, players: PlayerPrediction[], gws: number[]): Recommendation {
  return { ...r, chipAdvice: adviseChips(squad, applyTransfers(squad.playerIds, r.transfers), players, gws) };
}

/** Chips that replace the whole squad: the suggested transfers do not apply in the week they are played. */
export const replacesSquad = (chip: Chip) => chip === "freehit" || chip === "wildcard";
