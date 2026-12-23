// Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDetail, parseBootstrap, pointsLevel, type ElementSummary } from "../src/engine/playerDetail.ts";
import type { PlayerPrediction } from "../src/engine/types.ts";

const teams = parseBootstrap({
  total_players: 100,
  teams: [{ id: 1, name: "Arsenal", short_name: "ARS" }, { id: 2, name: "Chelsea", short_name: "CHE" }, { id: 3, name: "Spurs", short_name: "TOT" }],
  elements: [{ id: 9, now_cost: 62, cost_change_start: 2, selected_by_percent: "12.3", form: "5.0", points_per_game: "4.1",
    total_points: 50, minutes: 900, starts: 10, status: "d", news: "Knock", chance_of_playing_next_round: 75, transfers_in_event: 5, transfers_out_event: 7 }],
}).teams;

const h = (round: number, pts: number, mins: number, opp: number, home: boolean) =>
  ({ round, total_points: pts, minutes: mins, opponent_team: opp, was_home: home, value: 60 + round, selected: 1000 });

const summary: ElementSummary = {
  // GW13 double (two rows), GW14 blank (no rows), GW15 single.
  history: [h(12, 2, 90, 2, true), h(13, 6, 90, 2, false), h(13, 3, 70, 3, true), h(15, 1, 10, 3, false)],
  fixtures: [
    { event: 16, team_h: 1, team_a: 2, is_home: true, difficulty: 3 },
    { event: 17, team_h: 3, team_a: 1, is_home: false, difficulty: 4 },
    { event: 17, team_h: 1, team_a: 2, is_home: true, difficulty: 2 },
    { event: 19, team_h: 2, team_a: 1, is_home: false, difficulty: 5 },
  ],
};
const p = { id: 9, xp: 4.2, xpByGw: [4.2, 7.9, 0, 3.1] } as unknown as PlayerPrediction;

test("past gameweeks: doubles summed, blanks kept, window ends before next gameweek", () => {
  const d = buildDetail(summary, teams, 16, p, [16, 17, 18, 19], { pastCount: 5 });
  assert.deepEqual(d.past.map((c) => c.gw), [11, 12, 13, 14, 15]);
  const [g11, g12, g13, g14, g15] = d.past;
  assert.equal(g11.played, false);
  assert.equal(g12.opp, "CHE (H)");
  assert.equal(g13.points, 9);
  assert.equal(g13.minutes, 160);
  assert.equal(g13.opp, "CHE (A)+TOT (H)");
  assert.equal(g14.played, false);
  assert.equal(g15.points, 1);
  assert.equal(d.avgPoints, (2 + 9 + 1) / 3);
  assert.equal(d.priceStart, 7.2);
});

test("upcoming: opponent from the player's side, hardest fixture of a double, our xp joined", () => {
  const d = buildDetail(summary, teams, 16, p, [16, 17, 18, 19]);
  assert.equal(d.next.length, 6);
  assert.equal(d.next[0].opp, "CHE (H)");
  assert.equal(d.next[0].xp, 4.2);
  assert.equal(d.next[1].double, true);
  assert.equal(d.next[1].difficulty, 4);
  assert.equal(d.next[1].opp, "TOT (A)+CHE (H)");
  assert.equal(d.next[2].opp, "");          // blank GW18
  assert.equal(d.next[2].difficulty, 0);
  assert.equal(d.next[3].xp, 3.1);
  assert.equal(d.next[4].xp, null);         // beyond the prediction horizon
});

test("bootstrap parsing and heat levels", () => {
  const b = parseBootstrap({ total_players: 1, teams: [], elements: [{ id: 9, now_cost: 62, cost_change_start: -3, selected_by_percent: "1.5", form: "2", points_per_game: "3", total_points: 1, minutes: 0, status: "a", news: "", chance_of_playing_next_round: null }] });
  const e = b.elements.get(9)!;
  assert.equal(e.nowCost, 6.2);
  assert.equal(e.costChangeStart, -0.3);
  assert.equal(e.chanceNext, null);
  assert.deepEqual([0, 2, 5, 8, 15].map((x) => pointsLevel(x, true)), [0, 1, 2, 3, 4]);
  assert.equal(pointsLevel(0, false), -1);
});
