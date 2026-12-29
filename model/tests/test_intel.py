import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fpl_intel.ingest import intel as I

DAYS = [date(2026, 12, 26), date(2026, 12, 30), date(2027, 1, 2), date(2027, 1, 5)]


def test_official_return_rolls_over_new_year():
    today = date(2026, 12, 23)
    assert I.official_return("Thigh injury - Expected back 27 Dec", today) == date(2026, 12, 27)
    assert I.official_return("Suspended until 2 Jan", today) == date(2027, 1, 2)
    assert I.official_return("Knee injury - Unknown return date", today) is None


def test_long_injury_stays_out_for_the_whole_horizon():
    assert I.horizon_availability(0, "i", [date(2027, 4, 1)], DAYS) == [0, 0, 0, 0]


def test_suspension_ends_on_its_date():
    assert I.horizon_availability(0, "s", [date(2026, 12, 30)], DAYS) == [0, 1, 1, 1]


def test_later_of_two_return_dates_is_used():
    assert I.horizon_availability(0, "i", [date(2026, 12, 27), date(2027, 1, 2)], DAYS) == [0, 0, .5, .75]


def test_doubt_fades_and_fit_stays_fit():
    assert I.horizon_availability(.5, "d", [], DAYS) == [.5, .75, .875, .938]
    assert I.horizon_availability(1, "a", [], DAYS) == [1, 1, 1, 1]


def _boot(status="a", chance=None):
    e = dict(id=1, first_name="Martin", second_name="Ødegaard", web_name="Ødegaard", team=1, minutes=900,
             status=status, chance_of_playing_next_round=chance, news="")
    return {"teams": [{"id": 1, "short_name": "ARS"}], "elements": [e]}


def _intel(rows):
    return {"collected": "2026-12-23T00:00Z", "trackers": rows, "lineups": {}, "set_pieces": {"teams": {}},
            "prices": {"moves": {}}, "quotes": []}


def test_one_tracker_alone_only_flags_a_conflict():
    x = _intel({"a": {"ARS": [["Odegaard", 0, None, "2026-12-22"]]}, "b": {}})
    p = I.build(x, _boot(), [], [17])[1]
    assert p["avail"] == [1.0] and p["conflict"]


def test_two_trackers_out_cap_availability():
    row = {"ARS": [["Odegaard", 0, None, "2026-12-22"]]}
    assert I.build(_intel({"a": row, "b": row}), _boot(), [], [17])[1]["avail"] == [I.OUT_CAP]


def test_unknown_name_raises():
    with pytest.raises(ValueError):
        I.build(_intel({"a": {"ARS": [["Nobody", 0, None, "x"]]}}), _boot(), [], [17])
