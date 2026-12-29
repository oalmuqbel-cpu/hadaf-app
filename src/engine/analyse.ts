import { withChipAdvice } from "./chips.ts";
import { recommend } from "./optimizer.ts";
import type { PredictionsFile, Recommendation, SquadInput } from "./types.ts";

/** The one entry point for advice: used by the Analyse button and by every live recalculation. */
export function analyse(team: SquadInput, file: PredictionsFile): Recommendation {
  return withChipAdvice(recommend(team, file.players), team, file.players, file.gameweeks ?? [file.gameweek]);
}
