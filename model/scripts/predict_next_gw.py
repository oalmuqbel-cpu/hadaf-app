"""Predict the next gameweek from live official data and append to the prediction log.

Pipeline: mirror history (past seasons) + live current-season history + upcoming
fixtures -> point-in-time features -> Engine A (component) + Engine B (ML trained on
all finished GWs) -> ensemble -> availability adjustment from official status /
chance_of_playing (NOT yet backtested: no historical snapshots of these fields).
The log file is written once with a timestamp and never edited afterwards.
"""
import argparse, json, sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
import pandas as pd
from fpl_intel import features as F
from fpl_intel.ingest import historical, live_history
from fpl_intel.models import component, ml

UNAVAILABLE = {"i", "s", "u", "n"}


def availability_multiplier(status, chance):
    if chance is not None and not pd.isna(chance):
        return float(chance) / 100.0
    if status in UNAVAILABLE:
        return 0.0
    return 1.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default="data/raw")
    ap.add_argument("--live", default="data/live")
    ap.add_argument("--season", default="2026-27")
    ap.add_argument("--log", default="prediction_log")
    ap.add_argument("--horizon", type=int, default=4)
    a = ap.parse_args()
    live = Path(a.live)
    boot = json.loads((live / "bootstrap_latest.json").read_text())
    fixtures = json.loads((live / "fixtures_latest.json").read_text())
    nxt = next(e for e in boot["events"] if e["is_next"])
    gw, deadline = nxt["id"], nxt["deadline_time"]
    past_seasons = [s for s in historical.SEASONS_WITH_XG if s != a.season]
    hist = historical.load_all(past_seasons, raw_dir=a.raw)
    cur = live_history.normalise(pd.read_csv(live / f"{a.season}_history.csv"), a.season)
    up = live_history.normalise(live_history.upcoming_rows(boot, fixtures, gw), a.season)
    df = pd.concat([hist, cur, up], ignore_index=True).sort_values(["kickoff_time", "fixture", "element"])
    rows = F.build(df.reset_index(drop=True))
    rows = rows.join(component.predict(rows))
    rows = ml.prepare(rows)
    t_target = int(a.season[:4]) * 100 + gw
    train = rows[(rows["t"] < t_target) & rows["total_points"].notna() & (rows["season_idx"] >= 2022)]
    model = ml.fit(train)
    tgt = rows[rows["t"] == t_target].copy()
    tgt["gw"] = gw
    # Later gameweeks: same as-of-deadline player and team state, new fixture context.
    # (Player form is frozen at the next deadline; only opponent and venue change.)
    team_state = (tgt.groupby("team")[["own_att", "own_def"]].first())
    player_cols = [c for c in tgt.columns if c not in ("fixture", "kickoff_time", "opponent", "opponent_team",
                   "was_home", "own_att", "own_def", "opp_att", "opp_def", "GW", "gw")]
    base = tgt.drop_duplicates("pkey")[player_cols].set_index("team", drop=False)
    frames = [tgt]
    for k in range(1, a.horizon):
        fut = live_history.upcoming_rows(boot, fixtures, gw + k)
        if fut.empty:
            continue
        fut = fut[["element", "fixture", "kickoff_time", "opponent", "opponent_team", "was_home", "team"]]
        r = base.reset_index(drop=True).merge(fut.drop(columns=["team"]), on="element", how="inner")
        r["was_home"] = r["was_home"].astype(int)
        r = r.join(team_state, on="team").join(team_state.rename(columns={"own_att": "opp_att", "own_def": "opp_def"}), on="opponent")
        for c, v in (("own_att", 1.05), ("own_def", 1.7), ("opp_att", 1.05), ("opp_def", 1.7)):
            r[c] = r[c].fillna(v)
        r = r.drop(columns=[c for c in r.columns if c.startswith("c_") or c in
                            ("xp_component", "p_play", "p60", "exp_minutes", "p_clean_sheet", "p_goal", "p_assist")])
        r = r.join(component.predict(r))
        r["gw"] = gw + k
        frames.append(r)
    allr = pd.concat(frames, ignore_index=True)
    allr["xp_ml"] = ml.predict(model, allr)
    allr["xp_ensemble"] = 0.5 * allr["xp_component"] + 0.5 * allr["xp_ml"]
    comp_cols = [c for c in allr.columns if c.startswith("c_")]
    agg = {c: "sum" for c in comp_cols + ["xp_component", "xp_ml", "xp_ensemble", "exp_minutes"]}
    agg.update(p_play="max", p_clean_sheet="mean", p_goal=lambda s: 1 - (1 - s).prod(),
               p_assist=lambda s: 1 - (1 - s).prod(), price="max", position="last",
               team="last", element="last", opponent=lambda s: " + ".join(s),
               was_home=lambda s: "".join("H" if v else "A" for v in s))
    pg = allr.groupby(["pkey", "gw"], as_index=False).agg(agg)
    meta = live_history._players(boot).set_index("element")
    pg = pg.join(meta[["web_name", "status", "chance_next", "news", "news_added",
                       "selected_by_percent", "ep_next_official"]], on="element")
    m0 = pd.Series([availability_multiplier(s, c) for s, c in zip(pg["status"], pg["chance_next"])], index=pg.index)
    # Heuristic (not backtested): a flag fades halfway back to fit each later gameweek.
    k = pg["gw"] - gw
    pg["avail_mult"] = 1 - (1 - m0) * (0.5 ** k)
    pg["xp_final"] = pg["xp_ensemble"] * pg["avail_mult"]
    pg["engine_gap"] = (pg["xp_component"] - pg["xp_ml"]).abs()
    pg = pg.sort_values(["gw", "xp_final"], ascending=[True, False])
    now = datetime.now(timezone.utc)
    assert now < datetime.fromisoformat(deadline.replace("Z", "+00:00")), "deadline passed: not logging"
    out = Path(a.log); out.mkdir(parents=True, exist_ok=True)
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    f = out / f"{a.season}_GW{gw:02d}__{stamp}.csv"
    pg.to_csv(f, index=False)
    (out / f"{a.season}_GW{gw:02d}__{stamp}.meta.json").write_text(json.dumps({
        "season": a.season, "gw": gw, "deadline": deadline, "created_utc": stamp,
        "n_train_rows": int(len(train)), "last_history_t": int(cur["t"].max()),
        "horizon": a.horizon, "model": "component v2 + ML ensemble",
        "availability_adjustment": "chance_of_playing/100, status i/s/u/n -> 0; fades 50%/GW after next; not backtested"}, indent=2))
    print("wrote", f)
    cols = ["web_name", "team", "position", "price", "opponent", "p_play", "xp_component", "xp_ml",
            "avail_mult", "xp_final"]
    print(pg[pg.gw == gw][cols].head(25).round(2).to_string(index=False))


if __name__ == "__main__":
    main()
