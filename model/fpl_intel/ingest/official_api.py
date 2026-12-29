"""Client for the public (undocumented) Fantasy Premier League JSON endpoints.

IMPORTANT LIMITS (see docs/DATA_SOURCES.md):
- These endpoints are public but undocumented; FPL can change or rate-limit them
  without notice.
- premierleague.com terms forbid commercial use and building databases from
  site/app material without prior written approval. Personal/research use is
  the working assumption until a licence or legal opinion is obtained.

Every response is written to a timestamped snapshot so the system can later be
back-tested *as of* a given moment (point-in-time data), which public mirrors
do not provide (e.g. injury status/news before a deadline).
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://fantasy.premierleague.com/api"

ENDPOINTS = {
    "bootstrap": "/bootstrap-static/",              # players, teams, events, status/news
    "fixtures": "/fixtures/",                        # all fixtures + FDR
    "element_summary": "/element-summary/{player_id}/",  # per-player history + upcoming
    "event_live": "/event/{gw}/live/",               # live/final per-player stats for a GW
    "entry": "/entry/{entry_id}/",                   # a manager's public profile
    "entry_history": "/entry/{entry_id}/history/",   # season history + chips used
    "entry_picks": "/entry/{entry_id}/event/{gw}/picks/",  # picks, captain, chip (public after deadline)
    "entry_transfers": "/entry/{entry_id}/transfers/",
    "league_classic": "/leagues-classic/{league_id}/standings/?page_standings={page}",
}

# Overall global league (all managers) — used for the top-N tracker.
OVERALL_LEAGUE_ID = 314


class FPLClient:
    def __init__(self, snapshot_dir: str | Path = "data/snapshots",
                 min_interval_s: float = 1.0, timeout_s: float = 20.0,
                 max_retries: int = 3, user_agent: str = "fpl-intel-research/0.1"):
        self.snapshot_dir = Path(snapshot_dir)
        self.min_interval_s = min_interval_s
        self.timeout_s = timeout_s
        self.max_retries = max_retries
        self.user_agent = user_agent
        self._last_call = 0.0

    # ---- low level -----------------------------------------------------
    def _throttle(self):
        wait = self.min_interval_s - (time.monotonic() - self._last_call)
        if wait > 0:
            time.sleep(wait)
        self._last_call = time.monotonic()

    def get(self, name: str, snapshot: bool = True, **params) -> dict:
        path = ENDPOINTS[name].format(**params)
        url = BASE + path
        last_err = None
        for attempt in range(self.max_retries):
            self._throttle()
            req = urllib.request.Request(url, headers={"User-Agent": self.user_agent})
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_s) as r:
                    data = json.loads(r.read().decode("utf-8"))
                if snapshot:
                    self._save(name, params, data)
                return data
            except urllib.error.HTTPError as e:
                last_err = e
                if e.code in (404,):
                    raise
                time.sleep(2 ** attempt)
            except (urllib.error.URLError, TimeoutError) as e:
                last_err = e
                time.sleep(2 ** attempt)
        raise RuntimeError(f"FPL request failed after retries: {url}: {last_err}")

    def _save(self, name: str, params: dict, data: dict):
        ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        key = "_".join(f"{k}{v}" for k, v in sorted(params.items())) or "all"
        out = self.snapshot_dir / name / f"{key}__{ts}.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(data))

    # ---- convenience ---------------------------------------------------
    def bootstrap(self):
        return self.get("bootstrap")

    def fixtures(self):
        return self.get("fixtures")

    def event_live(self, gw: int):
        return self.get("event_live", gw=gw)

    def entry_picks(self, entry_id: int, gw: int):
        return self.get("entry_picks", entry_id=entry_id, gw=gw)

    def entry_history(self, entry_id: int):
        return self.get("entry_history", entry_id=entry_id)

    def top_managers(self, n: int = 100, league_id: int = OVERALL_LEAGUE_ID) -> list[dict]:
        """Top-n rows of a classic league standings (50 per page)."""
        rows, page = [], 1
        while len(rows) < n:
            d = self.get("league_classic", league_id=league_id, page=page)
            res = d.get("standings", {}).get("results", [])
            if not res:
                break
            rows.extend(res)
            if not d["standings"].get("has_next"):
                break
            page += 1
        return rows[:n]


# ---- parsing helpers (pure functions, unit-tested) ------------------------
POSITION_MAP = {1: "GK", 2: "DEF", 3: "MID", 4: "FWD"}


def players_table(bootstrap: dict):
    """Flatten bootstrap-static into a player table with status/news fields."""
    import pandas as pd
    teams = {t["id"]: t["short_name"] for t in bootstrap["teams"]}
    rows = []
    for e in bootstrap["elements"]:
        rows.append({
            "player_id": e["id"],
            "web_name": e["web_name"],
            "team": teams.get(e["team"]),
            "position": POSITION_MAP.get(e["element_type"]),
            "price": e["now_cost"] / 10.0,
            "status": e.get("status"),                       # a,d,i,s,u,n
            "chance_next": e.get("chance_of_playing_next_round"),
            "news": e.get("news", ""),
            "news_added": e.get("news_added"),
            "selected_by_percent": float(e.get("selected_by_percent") or 0),
            "ep_next_official": float(e.get("ep_next") or 0),
        })
    return pd.DataFrame(rows)


def current_gameweek(bootstrap: dict) -> int | None:
    for ev in bootstrap["events"]:
        if ev.get("is_next"):
            return ev["id"]
    return None
