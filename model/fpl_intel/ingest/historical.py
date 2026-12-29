"""Historical per-fixture data from the community mirror github.com/vaastav/Fantasy-Premier-League.

The mirror republishes the official FPL per-gameweek player history. It is a
community project (not official) and lags the live season. It does NOT contain
pre-deadline snapshots of injury news/status, so it cannot reproduce
"what was known at the deadline" for availability — our own snapshots
(ingest/official_api.py) close that gap going forward.
"""
from __future__ import annotations

import urllib.request
from pathlib import Path

import pandas as pd

RAW = "https://raw.githubusercontent.com/vaastav/Fantasy-Premier-League/master/data/{season}/{file}"
SEASONS_WITH_XG = ["2022-23", "2023-24", "2024-25", "2025-26", "2026-27"]

KEEP = ["name", "position", "team", "element", "fixture", "kickoff_time", "GW",
        "opponent_team", "was_home", "minutes", "starts", "goals_scored", "assists",
        "clean_sheets", "goals_conceded", "saves", "bonus", "bps", "yellow_cards",
        "red_cards", "own_goals", "penalties_missed", "penalties_saved",
        "expected_goals", "expected_assists", "expected_goals_conceded",
        "defensive_contribution", "value", "selected", "total_points", "xP"]


def download(season: str, dest: str | Path = "data/raw") -> Path:
    dest = Path(dest) / season
    dest.mkdir(parents=True, exist_ok=True)
    for f in ("gws/merged_gw.csv", "teams.csv"):
        out = dest / Path(f).name
        if not out.exists():
            urllib.request.urlretrieve(RAW.format(season=season, file=f), out)
    return dest


def load_season(season: str, raw_dir: str | Path = "data/raw") -> pd.DataFrame:
    d = Path(raw_dir) / season
    df = pd.read_csv(d / "merged_gw.csv")
    teams = pd.read_csv(d / "teams.csv")[["id", "name"]]
    id2name = dict(zip(teams["id"], teams["name"]))
    for c in KEEP:
        if c not in df.columns:
            df[c] = pd.NA
    df = df[KEEP].copy()
    df["opponent"] = df["opponent_team"].map(id2name)
    df["season"] = season
    df["position"] = df["position"].replace({"GKP": "GK"})
    # 2024/25 had "Assistant Manager" rows (position AM): not players, drop them.
    df = df[df["position"].isin(["GK", "DEF", "MID", "FWD"])].copy()
    df["kickoff_time"] = pd.to_datetime(df["kickoff_time"], utc=True)
    df["was_home"] = df["was_home"].astype(str).str.lower().eq("true").astype(int)
    num = [c for c in KEEP if c not in ("name", "position", "team", "kickoff_time", "was_home")]
    for c in num:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    df["price"] = df["value"] / 10.0
    # season-ordinal so GW ordering is global across seasons
    df["season_idx"] = int(season[:4])
    df["t"] = df["season_idx"] * 100 + df["GW"]
    return df


def load_all(seasons=SEASONS_WITH_XG, raw_dir="data/raw") -> pd.DataFrame:
    frames = [load_season(s, raw_dir) for s in seasons]
    df = pd.concat(frames, ignore_index=True)
    # Cross-season player key: the mirror's element ids are per-season, so we use the
    # full name. Known limitation: rare namesakes are merged.
    df["pkey"] = df["name"]
    return df.sort_values(["kickoff_time", "fixture", "element"]).reset_index(drop=True)
