import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyse, sellingPrice } from "../src/engine/analyse.ts";
import { assignWeeks, bestSquad } from "../src/engine/chips.ts";
import { buyPrices, chipsLeft, chooseChips, importTeam } from "../src/engine/fplApi.ts";
import { bestLineup, indexPlayers, validateSquad } from "../src/engine/optimizer.ts";
import type { Chip, PredictionsFile } from "../src/engine/types.ts";

const file: PredictionsFile = JSON.parse(readFileSync(new URL("../assets/data/predictions.json", import.meta.url), "utf8"));
const squad = JSON.parse(readFileSync(new URL("./real_squad_gw15.json", import.meta.url), "utf8"));
const idx = indexPlayers(file.players);
const H = file.players[0].xpByGw!.length;
const ALL: Chip[] = ["benchboost", "triplecaptain", "freehit", "wildcard"];
/** The real points under other gameweek numbers, so the tests do not depend on the bundled week. */
const at = (first: number): PredictionsFile => ({ ...file, gameweek: first, gameweeks: Array.from({ length: H }, (_, k) => first + k) });
const run = (first: number, chips: Chip[]) => analyse({ playerIds: squad.playerIds, bank: squad.bank, freeTransfers: 1, chips }, at(first));
const cost = (ids: number[]) => ids.reduce((s, id) => s + idx.get(id)!.price, 0);

test("best squad follows the rules and beats the greedy value of the user's squad", () => {
  for (const budget of [85, 95, 100]) for (const [from, to] of [[0, 1], [1, 2], [0, H]]) {
    const ids = bestSquad(file.players, budget, from, to)!;
    assert.deepEqual(validateSquad(ids, idx), []);
    assert.ok(cost(ids) <= budget + 1e-6);
  }
  const own = cost(squad.playerIds) + squad.bank;
  assert.ok(bestLineup(bestSquad(file.players, own, 0, 1)!, idx).expectedPoints >= bestLineup(squad.playerIds, idx).expectedPoints);
  assert.equal(bestSquad(file.players, 20, 0, 1), null);
});

test("every chip gets a gameweek, and never one after it expires", () => {
  const r = run(18, ALL);
  assert.deepEqual(r.chipAdvice.map((c) => c.chip), ALL);
  for (const c of r.chipAdvice) {
    assert.equal(c.untilGw, 19);
    assert.equal(c.valueByGw.length, 2); // GW18 and GW19 only
    assert.equal(c.windowCovered, true);
  }
  // Two gameweeks left and one chip per gameweek: exactly two chips can be played.
  const weeks = r.chipAdvice.map((c) => c.bestIndex).filter((k) => k !== null);
  assert.deepEqual([...weeks].sort(), [0, 1]);
});

test("a single chip is placed in its best gameweek", () => {
  for (const chip of ALL) {
    const [c] = run(18, [chip]).chipAdvice;
    assert.equal(c.valueByGw[c.bestIndex!], Math.max(...c.valueByGw));
    assert.equal(c.lineup !== undefined, chip === "freehit" || chip === "wildcard");
  }
});

test("free hit gain is the suggested squad minus the user's own squad", () => {
  const r = run(18, ["freehit"]);
  const [c] = r.chipAdvice, k = c.bestIndex!;
  const own = [...squad.playerIds.filter((id: number) => !r.transfers.some((t) => t.out === id)), ...r.transfers.map((t) => t.in)];
  assert.ok(Math.abs(c.valueByGw[k] - (c.lineup!.expectedPoints - bestLineup(own, idx, k).expectedPoints)) < 1e-9);
  assert.deepEqual(validateSquad([...c.lineup!.starters, ...c.lineup!.bench], idx), []);
});

test("second-half chips say that later gameweeks are unseen; the last gameweek still works", () => {
  const [c] = run(20, ["freehit"]).chipAdvice;
  assert.equal(c.untilGw, 38);
  assert.equal(c.windowCovered, false);
  assert.equal(run(19, ["freehit"]).chipAdvice[0].bestIndex, 0);
  assert.deepEqual(run(18, []).chipAdvice, []);
});

test("weeks are shared out for the highest total", () => {
  assert.deepEqual(assignWeeks([[5, 4], [5, 1]]), [1, 0]);
  assert.deepEqual(assignWeeks([[5], [3]]), [0, null]);
});

test("chips left come from the history of the current half", () => {
  const played = [{ name: "3xc", event: 7 }, { name: "wildcard", event: 15 }, { name: "bboost", event: 16 }];
  assert.deepEqual(chipsLeft(played, 18), ["freehit"]);
  assert.equal(chipsLeft(played, 20).length, 4);
  assert.deepEqual(chooseChips([], ["freehit"]), { chips: ["freehit"], chipsUsed: [], chipsDetected: true });
  assert.deepEqual(chooseChips(["wildcard", "freehit"], ["freehit"]), { chips: ["freehit"], chipsUsed: ["wildcard"], chipsDetected: false });
  assert.deepEqual(chooseChips(["wildcard"], null).chips, ["wildcard"]);
});

test("after a free hit the import uses the squad from the week before", async () => {
  const picks = (first: number, chip: string | null) => ({ active_chip: chip, entry_history: { bank: first }, picks: Array.from({ length: 15 }, (_, i) => ({ element: first + i })) });
  const replies: Record<string, unknown> = {
    "/entry/1/": { name: "T" }, "/entry/1/event/18/picks/": picks(100, "freehit"), "/entry/1/event/17/picks/": picks(10, null),
    "/entry/1/history/": { chips: [{ name: "freehit", event: 18 }] },
  };
  const fake = (async (url: string) => {
    const body = replies[url.split("/api")[1]];
    return { ok: !!body, status: body ? 200 : 404, json: async () => body };
  }) as unknown as typeof fetch;
  const team = await importTeam(1, 19, fake);
  assert.equal(team.playerIds[0], 10);
  assert.equal(team.bank, 1);
  assert.ok(!team.chipsLeft!.includes("freehit"));
});

test("selling price returns half of a rise and all of a fall", () => {
  assert.equal(sellingPrice(5.0, 5.3), 5.1);
  assert.equal(sellingPrice(5.0, 5.4), 5.2);
  assert.equal(sellingPrice(5.0, 4.8), 4.8);
});

test("buy price is the last real transfer in, else the opening price", () => {
  const t = (id: number, cost: number, event: number) => ({ element_in: id, element_in_cost: cost, event, time: `2026-10-${10 + event}T00:00:00Z` });
  const el = new Map([[3, { nowCost: 6.2, costChangeStart: 0.7 }]]) as any;
  const rows = [t(1, 60, 9), t(1, 55, 4), t(2, 70, 5)];
  assert.deepEqual(buyPrices([1, 2, 3], rows, [5], 1, el), { 1: 6, 3: 5.5 });
  assert.deepEqual(buyPrices([3], rows, [], 4, el), {});
});

test("paper profit is not spendable", () => {
  const buyPrices = Object.fromEntries(squad.playerIds.map((id: number) => [id, idx.get(id)!.price - 1]));
  const r = analyse({ playerIds: squad.playerIds, bank: 0, freeTransfers: 1, chips: ["freehit"], buyPrices }, at(18));
  const { starters, bench } = r.chipAdvice[0].lineup!;
  const sell = (id: number) => (squad.playerIds.includes(id) ? sellingPrice(buyPrices[id], idx.get(id)!.price) : idx.get(id)!.price);
  const budget = squad.playerIds.reduce((s: number, id: number) => s + sell(id), 0);
  assert.ok([...starters, ...bench].reduce((s, id) => s + sell(id), 0) <= budget + 1e-6);
});
