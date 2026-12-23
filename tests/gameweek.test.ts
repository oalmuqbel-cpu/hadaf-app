import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importTeam } from "../src/engine/fplApi.ts";
import { resolveTarget, type EventLite } from "../src/engine/gameweek.ts";
import { recommend } from "../src/engine/optimizer.ts";
import type { PredictionsFile } from "../src/engine/types.ts";

// The bundled file changes every gameweek, so its players are relabelled to a fixed calendar.
const bundled: PredictionsFile = JSON.parse(readFileSync(new URL("../assets/data/predictions.json", import.meta.url), "utf8"));
const file: PredictionsFile = {
  ...bundled, gameweek: 16, deadline: "2026-12-19T11:00:00Z", createdUtc: "20261218T094655Z", gameweeks: [16, 17, 18, 19], horizonGameweeks: 4,
};
const events: EventLite[] = [
  { id: 15, deadline: "2026-12-12T13:30:00Z" },
  { id: 16, deadline: "2026-12-19T11:00:00Z" },
  { id: 17, deadline: "2026-12-26T11:00:00Z" },
  { id: 18, deadline: "2026-12-29T18:00:00Z" },
  { id: 19, deadline: "2027-01-01T18:30:00Z" },
  { id: 20, deadline: "2027-01-05T18:30:00Z" },
];
const at = (iso: string) => Date.parse(iso);

test("before the deadline, a file made the day before is final", () => {
  const t = resolveTarget(file, events, at("2026-12-18T20:00:00Z"));
  assert.equal(t.mode, "final");
  assert.equal(t.gameweek, 16);
  assert.equal(t.predictions, file);
});

test("once gameweek 16 starts, the app advises for 17 as provisional", () => {
  const t = resolveTarget(file, events, at("2026-12-20T17:00:00Z"));
  assert.equal(t.mode, "provisional");
  assert.equal(t.gameweek, 17);
  assert.equal(t.basedOnGw, 16);
  assert.equal(t.deadline, "2026-12-26T11:00:00Z");
  assert.equal(t.finalBy, "2026-12-25T11:00:00.000Z");
  assert.deepEqual(t.predictions.gameweeks, [17, 18, 19]);
  const p = file.players.find((x) => (x.xpByGw?.length ?? 0) === 4)!;
  const q = t.predictions.players.find((x) => x.id === p.id)!;
  assert.equal(q.xp, p.xpByGw![1]);
  assert.deepEqual(q.xpByGw, p.xpByGw!.slice(1));
  assert.equal(q.pGoal, undefined);
});

test("news, line-ups and odds of a started gameweek are dropped; set-piece roles stay", () => {
  const p = { ...file.players[0], xpM: 4, intel: { setPieces: { pens: 1 }, notInXi: true, conflict: true, market: { gf: 1, ga: 1, win: 0.3 } } };
  const t = resolveTarget({ ...file, players: [p, ...file.players.slice(1)] }, events, at("2026-12-20T17:00:00Z"));
  assert.deepEqual(t.predictions.players[0].intel, { setPieces: { pens: 1 } });
  assert.equal(t.predictions.players[0].xpM, undefined);
});

test("without the live calendar, the file's horizon still moves on", () => {
  const t = resolveTarget(file, null, at("2026-12-20T17:00:00Z"));
  assert.equal(t.mode, "provisional");
  assert.equal(t.gameweek, 17);
  assert.equal(t.deadline, null);
});

test("past the file's horizon, the app asks to wait", () => {
  const t = resolveTarget(file, events, at("2027-01-02T10:00:00Z"));
  assert.equal(t.mode, "unavailable");
  assert.equal(t.gameweek, 20);
});

test("a file for the next gameweek made a week early is provisional", () => {
  const early = { ...file, gameweek: 17, deadline: "2026-12-26T11:00:00Z", createdUtc: "20261220T120000Z", gameweeks: [17, 18, 19, 20] };
  assert.equal(resolveTarget(early, events, at("2026-12-20T17:00:00Z")).mode, "provisional");
  const threeDays = { ...early, createdUtc: "20261223T130000Z" }; // before most press conferences
  assert.equal(resolveTarget(threeDays, events, at("2026-12-23T14:00:00Z")).mode, "provisional");
  const fresh = { ...early, createdUtc: "20261225T090000Z" };
  assert.equal(resolveTarget(fresh, events, at("2026-12-25T10:00:00Z")).mode, "final");
});

test("provisional GW17 advice runs end to end and imports the GW16 squad", async () => {
  const t = resolveTarget(file, events, at("2026-12-20T17:00:00Z"));
  const asked: string[] = [];
  const squad = file.players.filter((p) => p.position === "GK").slice(0, 2)
    .concat(file.players.filter((p) => p.position === "DEF").slice(0, 5))
    .concat(file.players.filter((p) => p.position === "MID").slice(0, 5))
    .concat(file.players.filter((p) => p.position === "FWD").slice(0, 3));
  const fake = (async (url: string) => {
    asked.push(url);
    const body = url.includes("/picks/") ? { picks: squad.map((p) => ({ element: p.id })), entry_history: { bank: 5 } } : { name: "x" };
    return new Response(JSON.stringify(body));
  }) as typeof fetch;
  const team = await importTeam(1, t.predictions.gameweek, fake);
  assert.ok(asked.some((u) => u.endsWith("/event/16/picks/")));
  const rec = recommend(team, t.predictions.players);
  assert.equal(rec.plans[0].pointsByGw.length, 3);
});
