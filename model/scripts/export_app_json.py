"""Export the latest prediction-log entry to the JSON file the mobile app reads.

Optional extra sources, found by default in data/ (the first two are collected by hand):
  market/gw{N}_1x2.csv   betting odds -> engine D, averaged with engines A and B for those gameweeks
  intel/gw{N}.json       trackers, predicted line-ups, set pieces, manager quotes (fpl_intel/ingest/intel.py)
  live/top100_gw{N-1}.json  squads of the overall top 100 after the last deadline
Without them the output is the plain two-engine prediction.
"""
import argparse, json, sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
import pandas as pd
from fpl_intel.decision import market as M
from fpl_intel.ingest import intel as I

# Odds files use short club names; the official names differ for the promoted clubs.
NAME_MAP = {"Hull": "Hull City", "Coventry": "Coventry City", "Ipswich": "Ipswich Town"}


def add_market(df, gws, market_dir):
    """Average engine D into xp for every gameweek with an odds file. Returns {gw: rates}."""
    df["xp_market"] = np.nan
    rates = {}
    for g in gws:
        f = Path(market_dir, f"gw{g}_1x2.csv")
        if not f.exists():
            continue
        odds = pd.read_csv(f)
        r = M.team_rates(odds, NAME_MAP)
        rows = df[df["gw"] == g]
        unknown = set(r["team"]) - set(rows["team"])
        if unknown:
            raise ValueError(f"{f.name}: unknown clubs {unknown}")
        d = M.market_adjust(rows, r)
        # market_adjust assumes one fixture per club: leave doubles to engines A and B
        ok = d["xp_market"].notna() & ~d["opponent"].str.contains(r"\+", regex=True)
        d = d[ok]
        df.loc[d.index, "xp_market"] = d["xp_market"]
        df.loc[d.index, "p_goal"] = 1 - np.exp(-(d["lam_g"] + d["lam_g_mk"]) / 2)
        df.loc[d.index, "p_assist"] = 1 - np.exp(-(d["lam_a"] + d["lam_a_mk"]) / 2)
        df.loc[d.index, "p_clean_sheet"] = (d["p_clean_sheet"] + d["p_cs_mk"]) / 2
        rates[g] = (r.set_index("team"), str(odds["retrieved_utc"].max())[:10])
    df["xp_ensemble"] = df[["xp_component", "xp_ml", "xp_market"]].mean(axis=1)
    return rates


TRACKER_URLS = {
    "ffs": "https://www.fantasyfootballscout.co.uk/fantasy-football-injuries",
    "squawka": "https://www.squawka.com/us/epl-premier-league/premier-league-injuries-and-suspensions/",
}
LINEUP_URLS = {
    "ffs": "https://www.fantasyfootballscout.co.uk/team-news/",
    "hub": "https://www.fantasyfootballhub.co.uk/predicted-lineups",
    "pundit": "https://www.fantasyfootballpundit.com/fantasy-premier-league-team-news/",
}


def source_list(rates, intel, top_gw, live_date):
    """What the app shows on its sources card. `use`: numbers | warning | info."""
    out = [{"id": "fpl", "asOf": live_date, "use": "numbers", "url": "https://fantasy.premierleague.com"}]
    if rates:
        out.append({"id": "odds", "asOf": max(d for _, d in rates.values()), "use": "numbers", "gws": sorted(rates)})  # no link: betting site
    if intel:
        for src, url in TRACKER_URLS.items():
            dates = [r[3] for rows in intel["trackers"].get(src, {}).values() for r in rows]
            if dates:
                out.append({"id": src, "asOf": max(dates), "use": "numbers", "url": url})
        if intel["quotes"]:
            out.append({"id": "x", "asOf": max(q["date"] for q in intel["quotes"]),
                        "use": "numbers" if any("avail" in q for q in intel["quotes"]) else "info", "url": "https://x.com"})
        for src, lu in intel["lineups"].items():
            n = len(lu["teams"])
            out.append({"id": f"{src}Xi", "asOf": lu["asOf"], "use": "warning", "url": LINEUP_URLS[src], **({"clubs": n} if n < 20 else {})})
        out += [{"id": "setPieces", "asOf": intel["set_pieces"]["asOf"], "use": "info", "url": "https://www.fantasyfootballscout.co.uk/fantasy-premier-league-set-piece-takers"}]
    if top_gw:
        out.append({"id": "top100", "gw": top_gw, "use": "info", "url": "https://fantasy.premierleague.com"})
    return out


def load_intel(folder, gw):
    """This gameweek's file. Without one, only the set-piece takers of the newest earlier file: news and
    predicted line-ups belong to their gameweek."""
    path = folder / f"gw{gw}.json"
    if path.exists():
        return json.loads(path.read_text())
    older = sorted((int(p.stem[2:]), p) for p in folder.glob("gw*.json") if int(p.stem[2:]) < gw)
    if not older:
        return None
    old = json.loads(older[-1][1].read_text())
    today = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"gw": gw, "collected": today, "trackers": {}, "lineups": {}, "set_pieces": old["set_pieces"],
            "prices": {"moves": {}}, "quotes": []}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--log", default="prediction_log")
    ap.add_argument("--out", required=True)
    ap.add_argument("--data", default="data")
    a = ap.parse_args()
    metas = sorted(Path(a.log).glob("*.meta.json"))
    if not metas:
        sys.exit("no prediction log entries")
    meta = json.loads(metas[-1].read_text())
    df = pd.read_csv(str(metas[-1]).replace(".meta.json", ".csv"))
    if "gw" not in df.columns:
        df["gw"] = meta["gw"]
    gws = sorted(int(g) for g in df["gw"].unique())
    comps = [c for c in df.columns if c.startswith("c_")]
    data = Path(a.data)
    boot_path = data / "live" / "bootstrap_latest.json"
    boot = json.loads(boot_path.read_text()) if boot_path.exists() else None
    short = {t["name"]: t["short_name"] for t in boot["teams"]} if boot else {}
    rates = add_market(df, gws, data / "market")
    intel, info, top_gw = load_intel(data / "intel", gws[0]), {}, None
    if intel and boot:
        top_path = data / "live" / f"top100_gw{gws[0] - 1}.json"
        top = json.loads(top_path.read_text()) if top_path.exists() else None
        top_gw = gws[0] - 1 if top else None
        info = I.build(intel, boot, json.loads((data / "live" / "fixtures_latest.json").read_text()), gws, top)
        avail = {(e, g): v for e, d in info.items() for g, v in zip(gws, d["avail"])}
        df["avail_mult"] = [avail.get((e, g), m) for e, g, m in zip(df["element"], df["gw"], df["avail_mult"])]
    df["xp_final"] = df["xp_ensemble"] * df["avail_mult"]
    # Date of each club's first match per gameweek: the app needs it to apply live return dates.
    elem = {e["id"]: e for e in boot["elements"]} if boot else {}
    first_day = {}
    if boot:
        for f in json.loads((data / "live" / "fixtures_latest.json").read_text()):
            if f["event"] in gws and f["kickoff_time"]:
                for t in (f["team_h"], f["team_a"]):
                    k, d = (t, f["event"]), f["kickoff_time"][:10]
                    first_day[k] = min(d, first_day.get(k, d))
    num = lambda v, d=2: round(float(v), d) if pd.notna(v) else 0.0
    players = []
    for element, g in df.groupby("element"):
        g = g.set_index("gw")
        r = g.loc[gws[0]] if gws[0] in g.index else g.iloc[0]
        by = lambda col, f=num: [f(g.loc[w, col]) if w in g.index else 0.0 for w in gws]
        players.append({
            "id": int(element), "name": r.web_name, "team": r.team, "teamShort": short.get(r.team, str(r.team)[:3].upper()),
            "position": r.position, "price": float(r.price),
            "xp": num(r.xp_final) if gws[0] in g.index else 0.0,
            "xpByGw": by("xp_final"),
            "xpFitByGw": by("xp_ensemble"),
            "availByGw": by("avail_mult"),
            **({"dayByGw": [first_day.get((elem[element]["team"], w), "") for w in gws],
                "officialChance": I.official_chance(elem[element])} if element in elem else {}),
            "oppByGw": [str(g.loc[w, "opponent"]) if w in g.index else "" for w in gws],
            "venueByGw": [str(g.loc[w, "was_home"]) if w in g.index else "" for w in gws],
            "xpA": num(r.xp_component), "xpB": num(r.xp_ml),
            **({"xpM": num(r.xp_market)} if pd.notna(r.xp_market) else {}),
            "pPlay": num(r.p_play, 3), "availability": num(r.avail_mult),
            "expMinutes": num(r.get("exp_minutes", 0), 0), "pGoal": num(r.get("p_goal", 0), 3),
            "pAssist": num(r.get("p_assist", 0), 3), "pCleanSheet": num(r.get("p_clean_sheet", 0), 3),
            "status": r.status, "news": "" if pd.isna(r.news) else r.news,
            "opponent": str(r.opponent) if gws[0] in g.index else "",
            "components": {c[2:]: num(r[c]) for c in comps} if gws[0] in g.index else {},
        })
        extra = {k: v for k, v in info.get(int(element), {}).items() if k != "avail"}
        if gws[0] in rates and r.team in rates[gws[0]][0].index:
            m = rates[gws[0]][0].loc[r.team]
            extra["market"] = {"gf": num(m.mk_for, 1), "ga": num(m.mk_against, 1), "win": num(m.p_win)}
        if extra:
            players[-1]["intel"] = extra
    live_date = meta["created_utc"]
    live_date = f"{live_date[:4]}-{live_date[4:6]}-{live_date[6:8]}"
    out = {"season": meta["season"], "gameweek": meta["gw"], "deadline": meta["deadline"],
           "createdUtc": meta["created_utc"], "horizonGameweeks": len(gws), "gameweeks": gws,
           "model": meta.get("model", "v1") + (" + market odds" if rates else ""),
           "sources": source_list(rates, intel, top_gw, live_date), "players": players}
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(out, ensure_ascii=False))
    print("exported", len(players), "players for GWs", gws, "->", a.out)


if __name__ == "__main__":
    main()
