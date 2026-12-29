export type Position = "GK" | "DEF" | "MID" | "FWD";

export interface PlayerPrediction {
  id: number;
  name: string;          // short display name (web_name)
  team: string;
  teamShort?: string;    // 3-letter club code
  position: Position;
  price: number;         // current price in millions
  xp: number;            // final expected points for the target gameweek
  xpA: number;           // engine A (explainable component model)
  xpB: number;           // engine B (machine learning)
  pPlay: number;         // probability of appearing, from minutes history
  availability: number;  // official chance of playing (0..1), 1 if no flag
  status: string;        // official status code: a, d, i, s, u, n
  news: string;
  opponent: string;
  components: Record<string, number>; // xp breakdown from engine A
  xpByGw?: number[];     // expected points for each gameweek in PredictionsFile.gameweeks
  xpFitByGw?: number[];  // the same before availability is applied
  availByGw?: number[];  // availability (0..1) already inside xpByGw
  dayByGw?: string[];    // date of the club's first match in each gameweek, "" when blank
  officialChance?: number; // the game's own chance of playing when the file was made (0..1)
  oppByGw?: string[];
  venueByGw?: string[];  // "H", "A", "HA" (double), "" (blank)
  expMinutes?: number;   // next gameweek
  pGoal?: number;        // P(scores at least once), next gameweek
  pAssist?: number;
  pCleanSheet?: number;
  xpM?: number;          // engine D: engine A rescaled to betting odds (next gameweek)
  intel?: PlayerIntel;   // news and context from outside the official game, next gameweek
}

export interface PlayerIntel {
  trackers?: Partial<Record<"ffs" | "squawka", { pct: number; until: string | null; asOf: string }>>;
  conflict?: boolean;    // sources differ by 50 points or more on the chance of playing
  xi?: Partial<Record<"ffs" | "hub" | "pundit", boolean>>; // in the predicted line-up? (key missing = club not covered)
  notInXi?: boolean;     // in none of the predicted line-ups that cover the club
  setPieces?: Partial<Record<"pens" | "freeKicks" | "corners", number>>; // order in the list, 1 = first
  quotes?: { ar: string; en: string; source: string; url: string; date: string }[];
  top100?: { own: number; cap: number };  // shares of the top 100 managers after the last deadline
  market?: { gf: number; ga: number; win: number }; // goals and win chance of the club implied by odds
}

export type SourceId = "fpl" | "odds" | "ffs" | "squawka" | "x" | "ffsXi" | "hubXi" | "punditXi" | "setPieces" | "top100";

export interface AnalysisSource {
  id: SourceId;
  use: "numbers" | "warning" | "info"; // changes expected points / raises a warning / shown only
  url?: string;          // missing = shown without a link (betting sites are not linked from the app)
  asOf?: string;         // date of the source's newest item used, YYYY-MM-DD
  gw?: number;
  gws?: number[];
  clubs?: number;        // when the source did not cover all 20 clubs
}

export interface PredictionsFile {
  season: string;
  gameweek: number;
  deadline: string;      // ISO time
  createdUtc: string;
  horizonGameweeks: number;
  gameweeks?: number[];
  sources?: AnalysisSource[];
  players: PlayerPrediction[];
}

export type Chip = "wildcard" | "freehit" | "benchboost" | "triplecaptain";

export interface SquadInput {
  playerIds: number[];   // 15 ids
  bank: number;          // millions
  freeTransfers: number; // 0..5
  chips?: Chip[];        // chips the user says are still available
  buyPrices?: Record<number, number>; // millions paid per player; missing = unknown, sold at the current price
}

export interface Lineup {
  starters: number[];    // 11 ids
  bench: number[];       // 4 ids, order: GK first, then outfield by priority
  captain: number;
  viceCaptain: number;
  formation: string;     // e.g. "3-4-3"
  expectedPoints: number; // includes captain double
}

export interface Transfer { out: number; in: number; }

export interface Plan {
  kind: "none" | "one" | "two";
  transfers: Transfer[];
  pointsByGw: number[];  // best XI each gameweek, captain NOT counted (fair comparison)
  total: number;         // sum of pointsByGw
  hitCost: number;
  net: number;           // total - hitCost
  vsNone: number;        // net minus the no-transfer plan's net
  bankAfter: number;
}

export interface CaptainOption { id: number; xp: number; }

export interface ChipAdvice {
  chip: Chip;
  valueByGw: number[];      // points gained by playing it in each gameweek it is still valid for
  bestIndex: number | null; // index into gameweeks; null = no gameweek left (one chip per gameweek)
  untilGw: number;          // last gameweek the chip can be played in
  close: boolean;           // another gameweek is nearly as good
  windowCovered: boolean;   // the predictions reach untilGw, so no later gameweek is unseen
  lineup?: Lineup;          // free hit / wildcard: suggested squad for the best gameweek
}

export interface Recommendation {
  gameweeks: number[];
  plans: Plan[];         // none, best single, best double (when feasible)
  chosen: Plan;          // the recommended plan
  transfers: Transfer[]; // = chosen.transfers
  hitCost: number;
  netGain: number;       // chosen.vsNone (over the horizon)
  bankAfter: number;
  lineup: Lineup;        // next gameweek lineup of the chosen squad (captain included)
  captainOptions: CaptainOption[]; // top 5 starters by next-GW xp
  chipAdvice: ChipAdvice[]; // filled by withChipAdvice (chips.ts)
  risks: string[];
  rollValue: number;
}
