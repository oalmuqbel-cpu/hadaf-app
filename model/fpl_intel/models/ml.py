"""Gradient-boosted expected-points model ("Engine B"), trained walk-forward.

For each target gameweek t it is fitted only on fixtures with gameweek < t.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

FEATURES = [
    "pos_code", "was_home", "price", "p_play_hist", "p_sixty_hist", "mins_per_fix_r4",
    "start_rate_r10", "ppg_r4", "ppg_r10", "xg90", "xa90", "bonus90", "saves90",
    "dc_rate", "gw_history", "own_att", "own_def", "opp_att", "opp_def",
    "minutes_r10", "n_fix_r4",
    # Engine A outputs as inputs (stacking) – they are themselves point-in-time
    "xp_component", "p_play", "p60", "p_clean_sheet",
]
POS_CODE = {"GK": 0, "DEF": 1, "MID": 2, "FWD": 3}


def prepare(rows: pd.DataFrame) -> pd.DataFrame:
    X = rows.copy()
    X["pos_code"] = X["position"].map(POS_CODE)
    return X


def fit(train: pd.DataFrame, seed: int = 0) -> HistGradientBoostingRegressor:
    m = HistGradientBoostingRegressor(
        loss="squared_error", max_iter=300, learning_rate=0.05, max_leaf_nodes=31,
        min_samples_leaf=80, l2_regularization=1.0, random_state=seed,
        categorical_features=[FEATURES.index("pos_code")])
    m.fit(train[FEATURES].astype(float), train["total_points"].astype(float))
    return m


def predict(model, rows: pd.DataFrame) -> np.ndarray:
    return model.predict(rows[FEATURES].astype(float))
