import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLive, horizonAvailability, liveSignature, officialChance, returnDate } from "../src/engine/live.ts";
import { bestLineup, indexPlayers, recommend } from "../src/engine/optimizer.ts";
import { parseBootstrap } from "../src/engine/playerDetail.ts";
import type { PlayerPrediction, Position, PredictionsFile } from "../src/engine/types.ts";

const NOW = Date.parse("2026-12-29T03:00:00Z");
const DAYS = ["2026-12-30", "2027-01-02", "2027-01-06", "2027-01-16"];

// Hand-built universe (not real data): 15 owned players and one tempting forward on the market.
const POS: Position[] = ["GK", "GK", "DEF", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "MID", "FWD", "FWD", "FWD"];
const mk = (id: number, position: Position, xp: number, over: Partial<PlayerPrediction> = {}): PlayerPrediction => ({
  id, name: `p${id}`, team: `T${id}`, position, price: 5, xp, xpA: xp, xpB: xp, pPlay: 1, availability: 1, status: "a", news: "",
  opponent: "X", components: {}, xpByGw: [xp, xp, xp, xp], xpFitByGw: [xp, xp, xp, xp], availByGw: [1, 1, 1, 1], dayByGw: DAYS, officialChance: 1, ...over,
});
const squad = POS.map((p, i) => mk(i + 1, p, 3));
squad[12] = mk(13, "FWD", 6);
const file: PredictionsFile = {
  season: "2026-27", gameweek: 18, deadline: "2026-12-29T18:00:00Z", createdUtc: "20261228T090000Z", horizonGameweeks: 4,
  gameweeks: [18, 19, 20, 21], players: [...squad, mk(100, "FWD", 9)],
};
const boot = (flags: Record<number, { status: string; chance: number | null; news?: string; cost?: number }>) => parseBootstrap({
  total_players: 1, teams: [], events: [{ id: 18, deadline_time: "2026-12-29T18:00:00Z" }],
  elements: file.players.map((p) => ({ id: p.id, now_cost: flags[p.id]?.cost ?? 50, cost_change_start: 0, status: flags[p.id]?.status ?? "a", news: flags[p.id]?.news ?? "", chance_of_playing_next_round: flags[p.id]?.chance ?? null })),
});
const live = (flags: Parameters<typeof boot>[0], f = file) => applyLive(f, boot(flags).elements, NOW);
const team = { playerIds: squad.map((p) => p.id), bank: 0, freeTransfers: 1 };
const HAMSTRING = { status: "i", chance: 0, news: "Hamstring injury - Unknown return date" };

test("a starter ruled out after the file was made drops to the bench", () => {
  assert.ok(bestLineup(team.playerIds, indexPlayers(file.players)).starters.includes(13));
  const l = bestLineup(team.playerIds, indexPlayers(live({ 13: HAMSTRING }).players));
  assert.ok(!l.starters.includes(13));
});

test("a player ruled out after the file was made is never bought", () => {
  assert.deepEqual(recommend(team, file.players).transfers.map((t) => t.in), [100]);
  const r = recommend(team, live({ 100: HAMSTRING }).players);
  assert.ok(r.plans.every((p) => p.transfers.every((t) => t.in !== 100)));
});

test("a cleared player gets his points back", () => {
  const out = mk(13, "FWD", 0, { officialChance: 0, status: "i", xpFitByGw: [6, 6, 6, 6], xpByGw: [0, 0, 0, 0], availByGw: [0, 0, 0, 0], availability: 0 });
  const f = { ...file, players: file.players.map((p) => (p.id === 13 ? out : p)) };
  assert.equal(live({ 13: { status: "a", chance: 100 } }, f).players.find((p) => p.id === 13)!.xp, 6);
});

test("an unchanged flag keeps what managers and trackers lowered further", () => {
  const f = { ...file, players: file.players.map((p) => (p.id === 13 ? { ...p, availByGw: [0.25, 0.5, 1, 1], availability: 0.25 } : p)) };
  const p = live({}, f).players.find((x) => x.id === 13)!;
  assert.deepEqual(p.availByGw, [0.25, 0.5, 1, 1]);
  assert.equal(p.xp, 1.5);
});

test("live prices replace the stored ones", () => {
  const r = recommend(team, live({ 100: { status: "a", chance: null, cost: 51 } }).players);
  assert.ok(r.transfers.every((t) => t.in !== 100), "now too expensive");
});

test("return dates decide the later gameweeks", () => {
  assert.equal(returnDate("Suspended until 2 Jan", NOW), "2027-01-02");
  assert.equal(returnDate("Thigh injury - Expected back 27 Dec", NOW), "2026-12-27");
  assert.equal(returnDate("Knee injury - Unknown return date", NOW), null);
  assert.deepEqual(horizonAvailability(0, "s", "2027-01-02", DAYS), [0, 1, 1, 1]);
  assert.deepEqual(horizonAvailability(0, "i", "2027-01-06", DAYS), [0, 0, 0.5, 0.75]);
  assert.deepEqual(horizonAvailability(0, "i", null, DAYS), [0, 0, 0.25, 0.25]);
  assert.deepEqual(horizonAvailability(0.5, "d", null, DAYS), [0.5, 0.75, 0.875, 0.9375]);
  assert.equal(officialChance("i", null), 0);
  assert.equal(officialChance("a", null), 1);
});

test("the signature changes with a flag or a price, not otherwise", () => {
  assert.equal(liveSignature(boot({})), liveSignature(boot({})));
  assert.notEqual(liveSignature(boot({})), liveSignature(boot({ 13: HAMSTRING })));
  assert.notEqual(liveSignature(boot({})), liveSignature(boot({ 13: { status: "a", chance: null, cost: 51 } })));
});
