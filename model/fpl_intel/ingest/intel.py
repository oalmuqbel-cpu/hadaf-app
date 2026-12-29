"""Hand-collected team news for one gameweek (data/intel/gw{N}.json) -> per-player intel.

The file holds facts, dates and links read from the sources in docs/DATA_SOURCES.md, never
article text. Players are written by name and resolved here against the official list; an
unresolved or ambiguous name raises, so a typo cannot silently drop a news item.

What may change the numbers (nothing here is backtested: no historical snapshots exist):
- return dates (official news + both trackers): decide later gameweeks instead of a blind fade
- both trackers say "out" while the official flag does not: next-GW availability capped at 0.25
- a manager quote carrying an explicit `avail` (and optionally `back`, a return date)
Predicted line-ups, set pieces, price moves and top-100 ownership only inform or warn.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date, datetime, timedelta

OUT_CAP = 0.25                    # both trackers say out, official flag disagrees
UNKNOWN_RETURN = (0.0, 0.25)      # injured, no date anywhere: GW+1, then every later GW
AFTER_RETURN = (0.5, 0.75)        # first GW after the expected return, then later GWs
CONFLICT_GAP = 0.5
_TRANS = str.maketrans({"ø": "o", "Ø": "o", "ı": "i", "ł": "l", "đ": "d", "ß": "ss", "æ": "ae"})
MONTHS = {m: i + 1 for i, m in enumerate("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split())}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.translate(_TRANS))
    return re.sub(r"[^a-z ]", " ", "".join(c for c in s if not unicodedata.combining(c)).lower()).strip()


class Resolver:
    def __init__(self, boot: dict):
        self.short = {t["id"]: t["short_name"] for t in boot["teams"]}
        self.by_team: dict[str, list[dict]] = {}
        for e in boot["elements"]:
            if e["status"] != "u":
                self.by_team.setdefault(self.short[e["team"]], []).append(e)

    def __call__(self, team: str, name: str) -> int:
        want = set(norm(name).split())
        full = lambda e: set(norm(f'{e["first_name"]} {e["second_name"]} {e["web_name"]}').split())
        squad = self.by_team[team]
        exact = [e for e in squad if norm(e["web_name"]) == norm(name)]
        hits = exact or [e for e in squad if want <= full(e)]
        if len(hits) > 1:         # e.g. brothers or shared surnames: the regular is meant
            hits = sorted(hits, key=lambda e: -e["minutes"])
            if hits[0]["minutes"] < 3 * max(1, hits[1]["minutes"]):
                raise ValueError(f"ambiguous {team} {name}: {[e['web_name'] for e in hits]}")
        if not hits:
            raise ValueError(f"unresolved {team} {name}")
        return hits[0]["id"]


def official_return(news: str, today: date) -> date | None:
    """'Expected back 27 Dec' / 'Suspended until 30 Dec' -> date (next occurrence)."""
    m = re.search(r"(?:back|until) (\d{1,2}) ([A-Z][a-z]{2})", news or "")
    if not m or m[2] not in MONTHS:
        return None
    d = date(today.year, MONTHS[m[2]], int(m[1]))
    return d if d >= today - timedelta(days=90) else d.replace(year=today.year + 1)


def official_chance(e: dict) -> float:
    c = e["chance_of_playing_next_round"]
    return c / 100 if c is not None else (0.0 if e["status"] in "isun" else 1.0)


def horizon_availability(chance: float, status: str, returns: list[date], match_days: list[date | None]) -> list[float]:
    """Availability per gameweek; match_days[k] is the club's first match in that gameweek."""
    out, after, unknown = [chance], 0, 0
    back = max(returns) if returns else None     # sources disagree: trust the later date
    for k, day in enumerate(match_days[1:], start=1):
        if chance >= 1:
            v = 1.0
        elif chance > 0:                          # doubt: fades as before
            v = 1 - (1 - chance) * 0.5 ** k
            if back and day and back > day:
                v = min(v, chance)
        elif back:
            if day is None or back > day:
                v = 0.0
            elif status == "s":
                v = 1.0
            else:
                v = AFTER_RETURN[min(after, 1)]; after += 1
        else:
            v = UNKNOWN_RETURN[min(unknown, 1)]; unknown += 1
        out.append(round(v, 3))
    return out


def build(intel: dict, boot: dict, fixtures: list[dict], gws: list[int], top: list[dict] | None = None) -> dict[int, dict]:
    """element id -> {avail: [per gw], ...display facts}."""
    find = Resolver(boot)
    today = date.fromisoformat(intel["collected"][:10])
    info: dict[int, dict] = {e["id"]: {} for e in boot["elements"]}
    trackers: dict[int, dict] = {}
    for src, teams in intel["trackers"].items():
        for team, rows in teams.items():
            for name, pct, until, as_of in rows:
                trackers.setdefault(find(team, name), {})[src] = {"pct": pct, "until": until, "asOf": as_of}
    for src, lu in intel["lineups"].items():
        for team, names in lu["teams"].items():
            if len(names) != 11:
                raise ValueError(f"{src} {team}: {len(names)} names")
            xi = {find(team, n) for n in names}
            for e in find.by_team[team]:
                info[e["id"]].setdefault("xi", {})[src] = e["id"] in xi
    for team, roles in intel["set_pieces"]["teams"].items():
        for role, names in roles.items():
            for rank, n in enumerate(names, start=1):
                info[find(team, n)].setdefault("setPieces", {})[role] = rank
    for move, rows in intel["prices"]["moves"].items():
        for team, n in rows:
            info[find(team, n)]["price"] = move
    for q in intel["quotes"]:
        i = find(q["team"], q["player"])
        info[i].setdefault("quotes", []).append({k: q[k] for k in ("ar", "en", "source", "url", "date") if k in q})
        if "avail" in q:
            info[i]["quoteAvail"] = q["avail"]
        if "back" in q:
            info[i]["quoteBack"] = date.fromisoformat(q["back"])
    if top:
        own, cap = {}, {}
        for m in top:
            for p in m["picks"]["picks"]:
                own[p["element"]] = own.get(p["element"], 0) + 1
                cap[p["element"]] = cap.get(p["element"], 0) + p["is_captain"]
        for i, n in own.items():
            info[i]["top100"] = {"own": round(n / len(top), 2), "cap": round(cap[i] / len(top), 2)}
    first_day: dict[tuple, date] = {}
    for f in fixtures:
        if f["event"] in gws and f["kickoff_time"]:
            d = datetime.fromisoformat(f["kickoff_time"].replace("Z", "+00:00")).date()
            for t in (f["team_h"], f["team_a"]):
                first_day[(t, f["event"])] = min(d, first_day.get((t, f["event"]), d))
    for e in boot["elements"]:
        o, tr = info[e["id"]], trackers.get(e["id"], {})
        base = official_chance(e)
        chance = base
        if len(tr) >= 2 and all(v["pct"] == 0 for v in tr.values()):
            chance = min(chance, OUT_CAP)
        quoted = "quoteAvail" in o
        chance = o.pop("quoteAvail", chance)
        rets = [official_return(e["news"], today)] + [date.fromisoformat(v["until"]) for v in tr.values() if v["until"]]
        if "quoteBack" in o:          # the manager outranks every tracker
            rets = [o.pop("quoteBack")]
        o["avail"] = horizon_availability(chance, e["status"], [r for r in rets if r],
                                          [first_day.get((e["team"], g)) for g in gws])
        if tr:
            o["trackers"] = tr
            views = [base] + [tr[s]["pct"] / 100 if s in tr else 1.0 for s in intel["trackers"]]
            if max(views) - min(views) >= CONFLICT_GAP and not quoted:
                o["conflict"] = True
        xi = o.get("xi")
        if xi and not any(xi.values()):
            o["notInXi"] = True
    return info
