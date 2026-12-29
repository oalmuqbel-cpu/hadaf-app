"""Build the current season's per-fixture history straight from the official API,
in the same schema as ingest/historical.py, so we no longer depend on the
mirror's lag. Also builds the rows for an upcoming gameweek (no outcomes).
"""
from __future__ import annotations

import pandas as pd

from .official_api import FPLClient, POSITION_MAP

HIST_FIELDS = ["minutes", "starts", "goals_scored", "assists", "clean_sheets", "goals_conceded",
               "saves", "bonus", "bps", "yellow_cards", "red_cards", "own_goals",
               "penalties_missed", "penalties_saved", "expected_goals", "expected_assists",
               "expected_goals_conceded", "defensive_contribution", "value", "selected",
               "total_points"]


def _players(boot: dict) -> pd.DataFrame:
    teams = {t["id"]: t["name"] for t in boot["teams"]}
    return pd.DataFrame([{
        "element": e["id"],
        "name": f'{e["first_name"]} {e["second_name"]}',
        "web_name": e["web_name"],
        "position": POSITION_MAP[e["element_type"]],
        "team_id": e["team"], "team": teams[e["team"]],
        "now_cost": e["now_cost"], "status": e["status"],
        "chance_next": e["chance_of_playing_next_round"],
        "news": e["news"], "news_added": e["news_added"],
        "selected_by_percent": float(e["selected_by_percent"] or 0),
        "ep_next_official": float(e["ep_next"] or 0),
    } for e in boot["elements"]])


def season_history(client: FPLClient, boot: dict, log=print) -> pd.DataFrame:
    players = _players(boot)
    teams = {t["id"]: t["name"] for t in boot["teams"]}
    rows = []
    for i, p in enumerate(players.itertuples()):
        d = client.get("element_summary", player_id=p.element)
        for h in d.get("history", []):
            r = {k: h.get(k) for k in HIST_FIELDS}
            r.update(name=p.name, position=p.position, team=p.team, element=p.element,
                     fixture=h["fixture"], kickoff_time=h["kickoff_time"], GW=h["round"],
                     opponent_team=h["opponent_team"], opponent=teams.get(h["opponent_team"]),
                     was_home=bool(h["was_home"]), xP=None)
            rows.append(r)
        if log and i % 100 == 0:
            log(f"  element-summary {i}/{len(players)}")
    return pd.DataFrame(rows)


def upcoming_rows(boot: dict, fixtures: list[dict], gw: int) -> pd.DataFrame:
    players = _players(boot)
    teams = {t["id"]: t["name"] for t in boot["teams"]}
    rows = []
    for f in fixtures:
        if f.get("event") != gw:
            continue
        for side, opp, home in (("team_h", "team_a", True), ("team_a", "team_h", False)):
            squad = players[players["team_id"] == f[side]]
            for p in squad.itertuples():
                rows.append(dict(name=p.name, position=p.position, team=p.team, element=p.element,
                                 fixture=f["id"], kickoff_time=f["kickoff_time"], GW=gw,
                                 opponent_team=f[opp], opponent=teams[f[opp]], was_home=home,
                                 value=p.now_cost, xP=None))
    return pd.DataFrame(rows)


def normalise(df: pd.DataFrame, season: str) -> pd.DataFrame:
    """Same post-processing as historical.load_season."""
    df = df.copy()
    df["season"] = season
    df["kickoff_time"] = pd.to_datetime(df["kickoff_time"], utc=True)
    df["was_home"] = df["was_home"].astype(bool).astype(int)
    for c in HIST_FIELDS + ["GW", "fixture", "element", "opponent_team"]:
        if c in df.columns:
            df[c] = pd.to_numeric(df[c], errors="coerce")
    df["price"] = df["value"] / 10.0
    df["season_idx"] = int(season[:4])
    df["t"] = df["season_idx"] * 100 + df["GW"]
    df["pkey"] = df["name"]
    return df
