"""Point-in-time feature engineering.

Rule enforced everywhere: a feature for gameweek t may only use rows with
gameweek index < t (strictly earlier gameweeks, across seasons). Because
double gameweeks have two fixtures inside the same GW, we aggregate to the
player-GW level BEFORE rolling and shift by one GW. This means the second
fixture of a double GW never sees the first fixture's result.
tests/test_no_leakage.py verifies this by corrupting future targets.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

DC_THRESH = {"GK": np.nan, "DEF": 10, "MID": 12, "FWD": 12}

# Shrinkage priors (per-90 rates by position) – deliberately round numbers,
# not fitted on test seasons.
PRIOR_XG90 = {"GK": 0.0, "DEF": 0.04, "MID": 0.15, "FWD": 0.35}
PRIOR_XA90 = {"GK": 0.01, "DEF": 0.06, "MID": 0.12, "FWD": 0.12}
PRIOR_MINUTES = 270.0  # weight of the prior in minutes
M_RECENT = 450.0       # weight of a player's long-run rate in the recent rate (v2)


def _player_gw(df: pd.DataFrame) -> pd.DataFrame:
    x = df.copy()
    x["played"] = (x["minutes"] > 0).astype(int)
    x["sixty"] = (x["minutes"] >= 60).astype(int)
    thr = x["position"].map(DC_THRESH)
    x["dc_hit"] = np.where(x["defensive_contribution"].notna(),
                           (x["defensive_contribution"] >= thr).astype(float), np.nan)
    agg = dict(minutes="sum", starts="sum", played="sum", sixty="sum",
               goals_scored="sum", assists="sum", expected_goals="sum",
               expected_assists="sum", bonus="sum", saves="sum",
               total_points="sum", dc_hit="sum", yellow_cards="sum",
               fixture="count")
    g = (x.groupby(["pkey", "t"], sort=True)
           .agg({**agg, "position": "last", "season_idx": "last"})
           .rename(columns={"fixture": "n_fix"})
           .reset_index())
    g["dc_obs"] = x.groupby(["pkey", "t"])["dc_hit"].count().values
    return g


def _roll(g: pd.DataFrame, col: str, w: int) -> pd.Series:
    # rolling sum over the previous w player-GWs, excluding the current one
    return (g.groupby("pkey")[col]
              .transform(lambda s: s.shift(1).rolling(w, min_periods=1).sum()))


def player_features(df: pd.DataFrame) -> pd.DataFrame:
    g = _player_gw(df)
    out = g[["pkey", "t"]].copy()
    for w in (4, 10, 38):
        for c in ("minutes", "played", "sixty", "starts", "n_fix", "total_points",
                  "expected_goals", "expected_assists", "bonus", "saves",
                  "dc_hit", "dc_obs", "goals_scored", "assists", "yellow_cards"):
            out[f"{c}_r{w}"] = _roll(g, c, w)
    pos = g["position"]
    # availability rates (per fixture of the team in the window)
    out["p_play_hist"] = out["played_r4"] / out["n_fix_r4"]
    out["p_sixty_hist"] = out["sixty_r4"] / out["n_fix_r4"]
    out["mins_per_fix_r4"] = out["minutes_r4"] / out["n_fix_r4"]
    out["start_rate_r10"] = out["starts_r10"] / out["n_fix_r10"]
    out["ppg_r4"] = out["total_points_r4"] / out["n_fix_r4"]
    out["ppg_r10"] = out["total_points_r10"] / out["n_fix_r10"]
    # shrunk per-90 rates
    m = out["minutes_r10"].fillna(0)
    out["xg90"] = (out["expected_goals_r10"].fillna(0) + pos.map(PRIOR_XG90) * PRIOR_MINUTES / 90) / (m + PRIOR_MINUTES) * 90
    out["xa90"] = (out["expected_assists_r10"].fillna(0) + pos.map(PRIOR_XA90) * PRIOR_MINUTES / 90) / (m + PRIOR_MINUTES) * 90
    out["bonus90"] = (out["bonus_r10"].fillna(0) + 0.1 * PRIOR_MINUTES / 90) / (m + PRIOR_MINUTES) * 90
    out["saves90"] = (out["saves_r10"].fillna(0) + 2.5 * (pos == "GK") * PRIOR_MINUTES / 90) / (m + PRIOR_MINUTES) * 90
    out["dc_rate"] = (out["dc_hit_r10"] + 0.5) / (out["dc_obs_r10"] + 2)  # Beta(0.5,1.5) prior
    out.loc[out["dc_obs_r10"].fillna(0) == 0, "dc_rate"] = np.nan
    # v2: hierarchical per-90 rates. Long-run player rate (last 38 player-GWs, shrunk to the
    # position prior) is itself the prior for the recent 10-GW rate. v1 shrank recent rates
    # straight to the position mean, which pulled elite players (e.g. a 0.77 xG/90 striker)
    # far down. M_RECENT is the weight (minutes) of the long-run rate.
    m38 = out["minutes_r38"].fillna(0)
    for col, prior in (("expected_goals", PRIOR_XG90), ("expected_assists", PRIOR_XA90)):
        long = (out[f"{col}_r38"].fillna(0) + pos.map(prior) * PRIOR_MINUTES / 90) / (m38 + PRIOR_MINUTES) * 90
        name = "xg90_v2" if col == "expected_goals" else "xa90_v2"
        out[name] = (out[f"{col}_r10"].fillna(0) + long * M_RECENT / 90) / (m + M_RECENT) * 90
    out["bonus90_v2"] = (out["bonus_r10"].fillna(0) + ((out["bonus_r38"].fillna(0) + 0.1 * PRIOR_MINUTES / 90) / (m38 + PRIOR_MINUTES) * 90) * M_RECENT / 90) / (m + M_RECENT) * 90
    out["gw_history"] = g.groupby("pkey").cumcount()  # number of prior player-GWs
    return out


def team_features(df: pd.DataFrame) -> pd.DataFrame:
    """Rolling team attack/defence from xG, using only earlier gameweeks."""
    tf = (df.groupby(["season", "fixture", "team", "opponent", "t"], as_index=False)
            .agg(xgf=("expected_goals", "sum"), gf=("goals_scored", "sum")))
    opp = tf.rename(columns={"team": "opponent", "opponent": "team", "xgf": "xga", "gf": "ga"})
    tf = tf.merge(opp[["season", "fixture", "team", "xga", "ga"]], on=["season", "fixture", "team"], how="left")
    tg = tf.groupby(["team", "t"], as_index=False).agg(xgf=("xgf", "sum"), xga=("xga", "sum"), nf=("fixture", "count"))
    tg = tg.sort_values(["team", "t"])
    for c in ("xgf", "xga", "nf"):
        tg[f"{c}_r8"] = tg.groupby("team")[c].transform(lambda s: s.shift(1).rolling(8, min_periods=1).sum())
    tg["att"] = tg["xgf_r8"] / tg["nf_r8"]
    tg["def"] = tg["xga_r8"] / tg["nf_r8"]  # xG conceded per match (higher = worse)
    return tg[["team", "t", "att", "def"]]


def build(df: pd.DataFrame) -> pd.DataFrame:
    """Return fixture-level rows with point-in-time features attached."""
    pf = player_features(df)
    rows = df.merge(pf, on=["pkey", "t"], how="left")
    tf = team_features(df)
    # Team strength must be known at t. Teams play in most GWs; for a team's
    # (team,t) row the features already exclude t. For safety we use the latest
    # team state with t' <= t via merge_asof on (team, t).
    tf = tf.sort_values("t")
    rows = rows.sort_values("t")
    own = pd.merge_asof(rows[["t", "team"]].reset_index(), tf.rename(columns={"att": "own_att", "def": "own_def"}),
                        on="t", by="team", direction="backward").set_index("index")
    oppo = pd.merge_asof(rows[["t", "opponent"]].reset_index(),
                         tf.rename(columns={"team": "opponent", "att": "opp_att", "def": "opp_def"}),
                         on="t", by="opponent", direction="backward").set_index("index")
    rows = rows.join(own[["own_att", "own_def"]]).join(oppo[["opp_att", "opp_def"]])
    # Promoted / unseen teams: weak prior
    rows["own_att"] = rows["own_att"].fillna(1.05)
    rows["own_def"] = rows["own_def"].fillna(1.70)
    rows["opp_att"] = rows["opp_att"].fillna(1.05)
    rows["opp_def"] = rows["opp_def"].fillna(1.70)
    return rows.sort_values(["kickoff_time", "fixture", "element"]).reset_index(drop=True)
