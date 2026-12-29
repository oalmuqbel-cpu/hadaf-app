"""Market-implied model (engine D) and Monte Carlo point distributions.

Market model: de-vig 1X2 odds (proportional method), solve the two Poisson
team-goal rates that reproduce P(home win) and P(away win), then rescale each
player's goal/assist rates by (market team goals / model team goals) and replace
the model clean-sheet probability with exp(-market goals against).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.optimize import least_squares
from scipy.stats import poisson

from ..rules import rules_for

K = np.arange(0, 11)


def devig(oh, od, oa):
    p = np.array([1 / oh, 1 / od, 1 / oa])
    return p / p.sum(), p.sum() - 1.0


def outcome_probs(lh, la):
    ph, pa = poisson.pmf(K, lh), poisson.pmf(K, la)
    m = np.outer(ph, pa)
    return np.tril(m, -1).sum(), np.trace(m), np.triu(m, 1).sum()


def implied_rates(oh, od, oa):
    (H, D, A), margin = devig(oh, od, oa)

    def f(x):
        h, d, a = outcome_probs(np.exp(x[0]), np.exp(x[1]))
        return [h - H, a - A, 0.15 * (d - D)]
    r = least_squares(f, x0=[np.log(1.5), np.log(1.1)])
    lh, la = np.exp(r.x)
    return lh, la, margin, (H, D, A)


def team_rates(odds: pd.DataFrame, name_map: dict) -> pd.DataFrame:
    rows = []
    for o in odds.itertuples():
        lh, la, margin, (H, D, A) = implied_rates(o.odds_h, o.odds_d, o.odds_a)
        h, a = name_map.get(o.home, o.home), name_map.get(o.away, o.away)
        rows.append({"team": h, "opp": a, "home": 1, "mk_for": lh, "mk_against": la, "p_win": H, "margin": margin})
        rows.append({"team": a, "opp": h, "home": 0, "mk_for": la, "mk_against": lh, "p_win": A, "margin": margin})
    return pd.DataFrame(rows)


def market_adjust(pg: pd.DataFrame, rates: pd.DataFrame, season="2026-27") -> pd.DataFrame:
    """pg: next-GW rows from the prediction log (single fixture per team assumed)."""
    rl = rules_for(season)
    d = pg.copy()
    d["lam_g"] = -np.log(1 - d["p_goal"].clip(0, 0.999))
    d["lam_a"] = -np.log(1 - d["p_assist"].clip(0, 0.999))
    model_team = d.groupby("team")["lam_g"].sum()
    rates = rates.set_index("team")
    d = d.join(rates[["mk_for", "mk_against"]], on="team")
    d["model_team_goals"] = d["team"].map(model_team)
    ratio = (d["mk_for"] / d["model_team_goals"]).clip(0.4, 2.5)
    d["mk_ratio"] = ratio
    d["lam_g_mk"] = d["lam_g"] * ratio
    d["lam_a_mk"] = d["lam_a"] * ratio
    d["p_cs_mk"] = np.exp(-d["mk_against"])
    gpts = d["position"].map(rl.goal)
    cspts = d["position"].map(rl.clean_sheet)
    p60 = (d["c_appearance"] - d["p_play"]).clip(lower=0)
    d["p60"] = p60
    pmf = poisson.pmf(K[None, :], d["mk_against"].fillna(1.3).values[:, None])
    e_pairs = (pmf * (K // 2)[None, :]).sum(axis=1)
    gd = d["position"].isin(["GK", "DEF"])
    new_conc = np.where(gd, -e_pairs * d["exp_minutes"] / 90, 0.0)
    has = d["mk_for"].notna()
    xp_mk = (d["xp_component"] - d["c_goals"] - d["c_assists"] - d["c_clean_sheet"] - d["c_conceded"]
             - d["c_bonus"]
             + d["lam_g_mk"] * gpts + d["lam_a_mk"] * 3 + p60 * d["p_cs_mk"] * cspts + new_conc
             + d["c_bonus"] * ratio.pow(0.5))
    d["xp_market"] = np.where(has, xp_mk, np.nan)
    return d


def simulate(d: pd.DataFrame, n=20000, seed=7, season="2026-27") -> pd.DataFrame:
    """Per-player single-GW points distribution (market-adjusted rates where present)."""
    rl = rules_for(season)
    rng = np.random.default_rng(seed)
    out = []
    for r in d.itertuples():
        pp = max(min(r.p_play, 1.0), 1e-6)
        p60c = min(max(r.p60 / pp, 0), 1)
        lg = (r.lam_g_mk if not np.isnan(r.lam_g_mk) else r.lam_g) / pp
        la = (r.lam_a_mk if not np.isnan(r.lam_a_mk) else r.lam_a) / pp
        pcs = r.p_cs_mk if not np.isnan(r.p_cs_mk) else r.p_clean_sheet
        played = rng.random(n) < pp
        sixty = played & (rng.random(n) < p60c)
        g = np.where(played, rng.poisson(lg, n), 0)
        a = np.where(played, rng.poisson(la, n), 0)
        cs = sixty & (rng.random(n) < pcs)
        raw_b = np.clip(g + 0.5 * a + 0.3 * cs * (r.position in ("GK", "DEF")), 0, 3)
        mb = raw_b.mean()
        bonus = raw_b * (r.c_bonus / mb) if mb > 0 else 0
        pts = (played * 1 + sixty * 1 + g * rl.goal[r.position] + a * 3 + cs * rl.clean_sheet[r.position]
               + bonus + (r.c_conceded + r.c_saves + r.c_defcon + r.c_cards))
        out.append({"pkey": r.pkey, "mc_mean": pts.mean(), "mc_sd": pts.std(), "p_haul": (pts >= 10).mean(),
                    "p_brace": (g >= 2).mean(), "p_return": ((g + a) >= 1).mean(), "p90": np.percentile(pts, 90),
                    "p_blank": (pts <= 2).mean()})
    return pd.DataFrame(out)
