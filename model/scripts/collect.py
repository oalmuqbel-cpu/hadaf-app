"""Bring data/live up to date: players, fixtures and every finished gameweek's results.

First run (no history file): one request per player, about 12 minutes. Later runs: one request per new
gameweek, plus one per player whose match can't be told from it (double gameweeks, players who moved club).
Gameweeks still being played are left out, so a half-finished one is never stored.
"""
import argparse, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pandas as pd
from fpl_intel.ingest import live_history as L
from fpl_intel.ingest.official_api import FPLClient


class Client(FPLClient):
    """The throttled client without its snapshot files."""
    def get(self, name, snapshot=False, **params):
        return super().get(name, snapshot=False, **params)


def finished(boot):
    return {e["id"] for e in boot["events"] if e["finished"] and e["data_checked"]}


def gameweek_rows(client, boot, fixtures, gw):
    """One row per player and match of a finished gameweek, in the history file's columns."""
    live = {e["id"]: e for e in client.event_live(gw)["elements"]}
    players = L._players(boot).set_index("element")
    matches = {f["id"]: f for f in fixtures if f["event"] == gw}
    teams = {t["id"]: t["name"] for t in boot["teams"]}
    rows, ask = [], []
    for el, e in live.items():
        if el not in players.index:
            continue
        p = players.loc[el]
        played = [x["fixture"] for x in e["explain"]]
        own = [f for f in matches.values() if p.team_id in (f["team_h"], f["team_a"])]
        if len(played) > 1 or len(own) > 1 or [f["id"] for f in own] != played:
            ask.append(el)
            continue
        if not own:
            continue
        f, home = own[0], own[0]["team_h"] == p.team_id
        opp = f["team_a"] if home else f["team_h"]
        rows.append({**{k: e["stats"].get(k) for k in L.HIST_FIELDS}, "value": p.now_cost,
                     "selected": round(p.selected_by_percent / 100 * boot["total_players"]),
                     "name": p["name"], "position": p.position, "team": p.team, "element": el, "fixture": f["id"],
                     "kickoff_time": f["kickoff_time"], "GW": gw, "opponent_team": opp, "opponent": teams[opp],
                     "was_home": home, "xP": None})
    for el in ask:
        p = players.loc[el]
        for h in client.get("element_summary", player_id=el)["history"]:
            if h["round"] == gw:
                rows.append({**{k: h.get(k) for k in L.HIST_FIELDS}, "name": p["name"], "position": p.position,
                             "team": p.team, "element": el, "fixture": h["fixture"], "kickoff_time": h["kickoff_time"],
                             "GW": gw, "opponent_team": h["opponent_team"], "opponent": teams.get(h["opponent_team"]),
                             "was_home": bool(h["was_home"]), "xP": None})
    print(f"GW{gw}: {len(rows)} rows, {len(ask)} players asked one by one")
    return pd.DataFrame(rows)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="data/live")
    ap.add_argument("--season", default="2026-27")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    c = Client(min_interval_s=1.0)
    boot, fixtures = c.bootstrap(), c.fixtures()
    path, done = out / f"{a.season}_history.csv", finished(boot)
    if path.exists():
        hist = pd.read_csv(path)
        for gw in sorted(done - set(hist["GW"])):
            hist = pd.concat([hist, gameweek_rows(c, boot, fixtures, gw)[hist.columns]], ignore_index=True)
    else:
        hist = L.season_history(c, boot)
    hist = hist[hist["GW"].isin(done)]
    hist.to_csv(path, index=False)
    (out / "bootstrap_latest.json").write_text(json.dumps(boot))
    (out / "fixtures_latest.json").write_text(json.dumps(fixtures))
    print("history up to GW", hist["GW"].max(), len(hist), "rows")


if __name__ == "__main__":
    main()
