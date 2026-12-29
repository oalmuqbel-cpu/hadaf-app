import { withChipAdvice } from "./chips.ts";
import { recommend } from "./optimizer.ts";
import type { PredictionsFile, Recommendation, SquadInput } from "./types.ts";

/** The game returns half of a price rise, rounded down to 0.1m, and takes the whole of a fall. */
export function sellingPrice(buy: number, now: number): number {
  const b = Math.round(buy * 10), n = Math.round(now * 10);
  return (n > b ? b + Math.floor((n - b) / 2) : n) / 10;
}

/** The one entry point for advice: used by the Analyse button and by every live recalculation. */
export function analyse(team: SquadInput, file: PredictionsFile): Recommendation {
  // An owned player is worth what the user gets for selling, so every budget below is the real one.
  const owned = new Set(team.playerIds);
  const players = file.players.map((p) => {
    const buy = owned.has(p.id) ? team.buyPrices?.[p.id] : undefined;
    return buy === undefined ? p : { ...p, price: sellingPrice(buy, p.price) };
  });
  return withChipAdvice(recommend(team, players), team, players, file.gameweeks ?? [file.gameweek]);
}
