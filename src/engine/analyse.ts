import { recommend } from "./optimizer.ts";
import type { PredictionsFile, Recommendation, SquadInput } from "./types.ts";

/** The one entry point for advice: used by the Analyse button and by every live recalculation. */
export function analyse(team: SquadInput, file: PredictionsFile): Recommendation {
  return recommend(team, file.players);
}
