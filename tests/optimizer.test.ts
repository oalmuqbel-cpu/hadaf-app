// Run: node --test tests/  (Node >= 22.18 strips TypeScript types natively)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bestLineup, indexPlayers, recommend, validateSquad, MAX_PER_CLUB } from "../src/engine/optimizer.ts";
import type { PlayerPrediction, PredictionsFile } from "../src/engine/types.ts";

// Real GW16 predictions exported from the model, and a real public squad (player ids only).
const preds: PredictionsFile = JSON.parse(readFileSync(new URL("../assets/data/predictions.json", import.meta.url), "utf8"));
const squad = JSON.parse(readFileSync(new URL("./real_squad_gw15.json", import.meta.url), "utf8"));
const idx = indexPlayers(preds.players);

test("real squad is valid under FPL rules", () => {
  assert.deepEqual(validateSquad(squad.playerIds, idx), []);
});

test("lineup respects formation rules and captain is top xp starter", () => {
  const l = bestLineup(squad.playerIds, idx);
  assert.equal(l.starters.length, 11);
  assert.equal(l.bench.length, 4);
  const pos = l.starters.map((id) => idx.get(id)!.position);
  assert.equal(pos.filter((p) => p === "GK").length, 1);
  assert.ok(pos.filter((p) => p === "DEF").length >= 3);
  assert.ok(pos.filter((p) => p === "FWD").length >= 1);
  assert.equal(idx.get(l.bench[0])!.position, "GK");
  const maxXp = Math.max(...l.starters.map((id) => idx.get(id)!.xp));
  assert.equal(idx.get(l.captain)!.xp, maxXp);
  assert.notEqual(l.captain, l.viceCaptain);
});

test("recommendation is feasible: budget, club limit, positions", () => {
  for (const ft of [1, 2]) {
    const r = recommend({ playerIds: squad.playerIds, bank: squad.bank, freeTransfers: ft }, preds.players);
    assert.ok(r.bankAfter >= -1e-9);
    const out = new Set(r.transfers.map((t) => t.out));
    const after = [...squad.playerIds.filter((id: number) => !out.has(id)), ...r.transfers.map((t) => t.in)];
    assert.deepEqual(validateSquad(after, idx), []);
    for (const t of r.transfers) assert.equal(idx.get(t.out)!.position, idx.get(t.in)!.position);
    const none = r.plans.find((p) => p.kind === "none")!;
    assert.equal(none.vsNone, 0);
    assert.ok(r.chosen === none || r.chosen.vsNone > r.rollValue);
    for (const p of r.plans) assert.equal(p.pointsByGw.length, preds.players[0].xpByGw?.length ?? 1);
    assert.equal(r.captainOptions[0].id, r.lineup.captain);
  }
});

test("a hit is only taken when the gain covers 4 points", () => {
  const r = recommend({ playerIds: squad.playerIds, bank: squad.bank, freeTransfers: 0 }, preds.players);
  if (r.transfers.length) assert.ok(r.chosen.hitCost === 4 * r.transfers.length && r.chosen.vsNone > r.rollValue);
});

test("bench boost advice lists bench points for every gameweek", () => {
  const r = recommend({ playerIds: squad.playerIds, bank: squad.bank, freeTransfers: 1, chips: ["benchboost", "triplecaptain"] }, preds.players);
  const bb = r.chipAdvice.find((c) => c.chip === "benchboost")!;
  assert.equal(bb.valueByGw.length, r.gameweeks.length);
  assert.equal(bb.valueByGw[bb.bestIndex], Math.max(...bb.valueByGw));
  assert.ok(r.chipAdvice.some((c) => c.chip === "triplecaptain"));
});

test("club limit enforced on a constructed squad", () => {
  // Hand-built small universe (NOT real data): 4 players of club A available as upgrades.
  const mk = (id: number, team: string, position: PlayerPrediction["position"], xp: number, price = 5): PlayerPrediction =>
    ({ id, name: `p${id}`, team, position, price, xp, xpA: xp, xpB: xp, pPlay: 1, availability: 1, status: "a", news: "", opponent: "X", components: {} });
  const base = [mk(1, "A", "GK", 3), mk(2, "B", "GK", 1), mk(3, "A", "DEF", 3), mk(4, "A", "DEF", 3), mk(5, "C", "DEF", 1),
    mk(6, "C", "DEF", 1), mk(7, "D", "DEF", 1), mk(8, "D", "MID", 1), mk(9, "E", "MID", 1), mk(10, "E", "MID", 1),
    mk(11, "F", "MID", 1), mk(12, "F", "MID", 1), mk(13, "G", "FWD", 1), mk(14, "G", "FWD", 1), mk(15, "H", "FWD", 1)];
  const extra = [mk(100, "A", "MID", 10), mk(101, "I", "MID", 6)];
  const r = recommend({ playerIds: base.map((p) => p.id), bank: 0, freeTransfers: 1 }, [...base, ...extra]);
  assert.ok(!r.transfers.some((t) => t.in === 100), `club ${MAX_PER_CLUB} limit must block player 100`);
  assert.deepEqual(r.transfers.map((t) => t.in), [101]);
});

test("outside news raises warnings for starters and never changes the points", () => {
  const plain = preds.players.map((p) => ({ ...p, intel: undefined, availability: 1 }));
  const base = recommend({ playerIds: squad.playerIds, bank: squad.bank, freeTransfers: 1 }, plain);
  const id = base.lineup.starters[5];
  const quote = { ar: "x", en: "x", source: "s", url: "u", date: "2026-12-23" };
  const withIntel = plain.map((p) => (p.id === id ? { ...p, intel: { notInXi: true, conflict: true, quotes: [quote] } } : p));
  const r = recommend({ playerIds: squad.playerIds, bank: squad.bank, freeTransfers: 1 }, withIntel);
  for (const code of ["quote", "sources_conflict", "not_in_xi"]) assert.ok(r.risks.includes(`${code}:${id}`));
  assert.equal(r.lineup.expectedPoints, base.lineup.expectedPoints);
});

test("bundled file lists its sources, and every kind of use is known", () => {
  assert.ok((preds.sources ?? []).length > 0);
  for (const s of preds.sources!) { assert.ok(["numbers", "warning", "info"].includes(s.use)); if (s.url) assert.match(s.url, /^https:/); }
});
