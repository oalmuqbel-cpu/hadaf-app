"""FPL scoring rules by season.

Sources (checked 2026-12-14):
- premierleague.com/news/4362211  (2025/26 changes: defensive contributions)
- premierleague.com/en/news/4679873 (2026/27 changes: DC retained, BPS tweaks)
Base scoring: premierleague.com/en/news/2174909
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class ScoringRules:
    goal: dict            # points per goal by position
    clean_sheet: dict     # points per clean sheet by position (requires 60+ mins)
    assist: int = 3
    appearance_lt60: int = 1
    appearance_60: int = 2
    saves_per_point: int = 3          # GK: 1 pt per 3 saves
    goals_conceded_per_minus: int = 2  # GK/DEF: -1 per 2 conceded
    yellow: int = -1
    red: int = -3
    defensive_contribution_points: int = 0   # 2 from 2025/26
    dc_threshold: dict = None                # CBIT(DEF)=10, CBIRT(MID/FWD)=12


_BASE_GOAL = {"GK": 10, "DEF": 6, "MID": 5, "FWD": 4}
_CS = {"GK": 4, "DEF": 4, "MID": 1, "FWD": 0}

PRE_2025 = ScoringRules(goal=_BASE_GOAL, clean_sheet=_CS)
FROM_2025 = ScoringRules(
    goal=_BASE_GOAL, clean_sheet=_CS,
    defensive_contribution_points=2,
    dc_threshold={"GK": None, "DEF": 10, "MID": 12, "FWD": 12},
)


def rules_for(season: str) -> ScoringRules:
    start = int(season[:4])
    return FROM_2025 if start >= 2025 else PRE_2025
