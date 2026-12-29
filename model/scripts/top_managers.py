"""Snapshot of the overall top-N managers: squads, captains, chips, banking.

Public endpoints only (picks are public after each deadline, so this shows the
last finished GW, never the coming one). Output: data/live/top{N}_gw{GW}.json
"""
import argparse, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fpl_intel.ingest.official_api import FPLClient


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=100)
    ap.add_argument("--gw", type=int, required=True)
    ap.add_argument("--out", default="data/live")
    a = ap.parse_args()
    c = FPLClient(snapshot_dir="data/snapshots", min_interval_s=1.0)
    top = c.top_managers(a.n)
    res = []
    for i, t in enumerate(top):
        e = t["entry"]
        try:
            picks = c.entry_picks(e, a.gw)
            hist = c.entry_history(e)
        except Exception as ex:  # keep going: one failure should not lose the rest
            print("skip", e, ex); continue
        res.append({"rank": t["rank"], "entry": e, "total": t["total"], "picks": picks, "history": hist})
        if i % 20 == 0:
            print(i, flush=True)
    Path(a.out).mkdir(parents=True, exist_ok=True)
    Path(a.out, f"top{a.n}_gw{a.gw}.json").write_text(json.dumps(res))
    print("saved", len(res))


if __name__ == "__main__":
    main()
