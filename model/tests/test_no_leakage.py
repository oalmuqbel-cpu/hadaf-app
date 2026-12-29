"""Leakage tests: features for gameweek t must not change when data of
gameweeks >= t is corrupted. Uses the real historical files if present,
otherwise is skipped (no synthetic data is passed off as real)."""
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from fpl_intel import features as F
from fpl_intel.ingest import historical
from fpl_intel.models import component

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
pytestmark = pytest.mark.skipif(not (RAW / "2025-26" / "merged_gw.csv").exists(),
                                reason="historical data not downloaded")

OUTCOME_COLS = ["minutes", "starts", "goals_scored", "assists", "clean_sheets", "goals_conceded",
                "saves", "bonus", "bps", "yellow_cards", "red_cards", "expected_goals",
                "expected_assists", "expected_goals_conceded", "defensive_contribution", "total_points"]
FEATURE_COLS = ["p_play_hist", "p_sixty_hist", "xg90", "xa90", "bonus90", "dc_rate", "ppg_r4",
                "own_att", "own_def", "opp_att", "opp_def"]


@pytest.fixture(scope="module")
def df():
    return historical.load_all(["2024-25", "2025-26"], raw_dir=RAW)


@pytest.mark.parametrize("cut_gw", [5, 21, 26])  # 2025-26 GW 26 includes a double GW for some teams
def test_future_corruption_does_not_change_features(df, cut_gw):
    t_cut = 2025 * 100 + cut_gw
    base = F.build(df)
    bad = df.copy()
    fut = bad["t"] >= t_cut
    rng = np.random.default_rng(1)
    for c in OUTCOME_COLS:
        bad.loc[fut, c] = rng.integers(0, 20, fut.sum())
    corrupted = F.build(bad)
    key = ["pkey", "fixture", "season"]
    a = base[base["t"] == t_cut].set_index(key)[FEATURE_COLS].sort_index()
    b = corrupted[corrupted["t"] == t_cut].set_index(key)[FEATURE_COLS].sort_index()
    pd.testing.assert_frame_equal(a, b)
    pa = component.predict(base[base["t"] == t_cut])["xp_component"].values
    pb = component.predict(corrupted[corrupted["t"] == t_cut])["xp_component"].values
    np.testing.assert_allclose(np.sort(pa), np.sort(pb))


def test_double_gw_second_fixture_blind_to_first(df):
    # find a player with two fixtures in the same GW
    x = df[df["season"] == "2025-26"]
    dup = x.groupby(["pkey", "t"]).size()
    dup = dup[dup > 1]
    if dup.empty:
        pytest.skip("no double GW in data")
    pkey, t = dup.index[0]
    rows = F.build(df)
    r = rows[(rows["pkey"] == pkey) & (rows["t"] == t)]
    # opponent features legitimately differ (two different opponents); everything
    # about the player and their own team must be identical for both fixtures.
    own = [c for c in FEATURE_COLS if not c.startswith("opp_")]
    assert r[own].nunique(dropna=False).max() == 1, "fixtures in one GW must share pre-deadline features"
