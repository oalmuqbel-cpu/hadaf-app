"""Explainable component expected-points model ("Engine A").

xP = appearance + goals + assists + clean sheet + goals-conceded penalty
     + saves + bonus + defensive contribution + cards
Every component is returned so the app can show *why* a player is projected.
Inputs come only from features.build() (point-in-time).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.stats import poisson

from ..rules import rules_for

LEAGUE_XG = 1.35   # league-average xG per team per match (approx., used for scaling)
HOME_ADV = 1.10
PRIOR_WEIGHT = 1.0
VERSION = 2    # multiplicative attack boost at home (and 1/HOME_ADV away)


def predict(rows: pd.DataFrame) -> pd.DataFrame:
    r = rows
    pos = r["position"]
    # --- minutes / availability -------------------------------------------
    # Shrink observed availability toward a weak prior when history is short.
    n = r["n_fix_r4"].fillna(0)
    # Prior weight W (in fixtures). W=1 caps a nailed starter at p_play=0.86, which
    # makes absolute xP conservative. Dev-season sweep (2024-25, W in 1.0..0.1):
    # ranking unchanged (Spearman 0.489), MAE best at W=1.0, Brier best at 0.6. Kept 1.0.
    W = PRIOR_WEIGHT
    if VERSION == 1:
        p_play = ((r["played_r4"].fillna(0) + 0.3 * W) / (n + W)).clip(0, 1)
        p60 = ((r["sixty_r4"].fillna(0) + 0.15 * W) / (n + W)).clip(0, 1)
        exp_min = (r["mins_per_fix_r4"].fillna(0) * n + 10 * W) / (n + W)
    else:
        # v2: blend the last 4 and last 10 team fixtures, with a light prior, so a
        # player who started every game is not capped at 86%.
        n10 = r["n_fix_r10"].fillna(0)
        played = 0.6 * r["played_r4"].fillna(0) / n.clip(lower=1) + 0.4 * r["played_r10"].fillna(0) / n10.clip(lower=1)
        sixty = 0.6 * r["sixty_r4"].fillna(0) / n.clip(lower=1) + 0.4 * r["sixty_r10"].fillna(0) / n10.clip(lower=1)
        mins = 0.6 * r["minutes_r4"].fillna(0) / n.clip(lower=1) + 0.4 * r["minutes_r10"].fillna(0) / n10.clip(lower=1)
        k = n10.clip(upper=10)
        p_play = ((played * k + 0.3 * W) / (k + W)).clip(0, 1)
        p60 = ((sixty * k + 0.15 * W) / (k + W)).clip(0, 1)
        exp_min = (mins * k + 10 * W) / (k + W)
    p60 = np.minimum(p60, p_play)
    exp_min = np.minimum(exp_min, 90 * p_play + 1e-9)

    # --- fixture context -----------------------------------------------------
    home = r["was_home"].astype(float)
    ha = np.where(home == 1, HOME_ADV, 1 / HOME_ADV)
    att_mult = (r["opp_def"] / LEAGUE_XG).clip(0.5, 1.8) * ha
    # expected goals conceded by player's team in this match
    team_xga = (0.5 * r["opp_att"] + 0.5 * r["own_def"]) / ha
    team_xga = team_xga.clip(0.3, 3.5)
    p_cs = np.exp(-team_xga)

    xg90 = r["xg90"] if VERSION == 1 else r["xg90_v2"]
    xa90 = r["xa90"] if VERSION == 1 else r["xa90_v2"]
    bonus90 = r["bonus90"] if VERSION == 1 else r["bonus90_v2"]
    lam_g = xg90 * exp_min / 90 * att_mult
    lam_a = xa90 * exp_min / 90 * att_mult

    out = pd.DataFrame(index=r.index)
    pts_goal = np.zeros(len(r)); pts_cs = np.zeros(len(r)); dc_pts = np.zeros(len(r))
    seasons = r["season"].unique()
    for s in seasons:
        m = (r["season"] == s).values
        rl = rules_for(s)
        pts_goal[m] = pos[m].map(rl.goal).values
        pts_cs[m] = pos[m].map(rl.clean_sheet).values
        dc_pts[m] = rl.defensive_contribution_points

    out["c_appearance"] = p_play * 1 + p60 * 1
    out["c_goals"] = lam_g * pts_goal
    out["c_assists"] = lam_a * 3
    # clean sheet requires 60+ mins; approximate P(CS while on pitch 60+)
    out["c_clean_sheet"] = p60 * p_cs * pts_cs
    is_gd = pos.isin(["GK", "DEF"]).values
    # E[floor(GC/2)] under Poisson, scaled by share of match played
    k = np.arange(0, 12)
    pmf = poisson.pmf(k[None, :], team_xga.values[:, None])
    e_pairs = (pmf * (k // 2)[None, :]).sum(axis=1)
    out["c_conceded"] = np.where(is_gd, -e_pairs * (exp_min / 90), 0.0)
    out["c_saves"] = np.where(pos == "GK", r["saves90"] * exp_min / 90 / 3 * (team_xga / LEAGUE_XG), 0.0)
    out["c_bonus"] = bonus90 * exp_min / 90
    dc_rate = r["dc_rate"].fillna(0.0)
    out["c_defcon"] = dc_pts * dc_rate * p60
    out["c_cards"] = -(r["yellow_cards_r10"].fillna(0) / r["n_fix_r10"].clip(lower=1)) * p_play
    comps = [c for c in out.columns if c.startswith("c_")]
    out["xp_component"] = out[comps].sum(axis=1)
    out["p_play"] = p_play
    out["p60"] = p60
    out["exp_minutes"] = exp_min
    out["p_clean_sheet"] = p_cs
    out["p_goal"] = 1 - np.exp(-lam_g)
    out["p_assist"] = 1 - np.exp(-lam_a)
    return out
