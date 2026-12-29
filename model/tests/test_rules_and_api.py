from fpl_intel.rules import rules_for
from fpl_intel.ingest.official_api import players_table, current_gameweek


def test_rules_by_season():
    assert rules_for("2024-25").defensive_contribution_points == 0
    r = rules_for("2026-27")
    assert r.defensive_contribution_points == 2
    assert r.dc_threshold["DEF"] == 10 and r.dc_threshold["MID"] == 12
    assert r.goal["DEF"] == 6 and r.goal["FWD"] == 4


def test_bootstrap_parsing_on_hand_written_fixture():
    # Hand-written structural test fixture (NOT real data): checks field mapping only.
    boot = {
        "teams": [{"id": 1, "short_name": "AAA"}],
        "events": [{"id": 1, "is_next": False}, {"id": 2, "is_next": True}],
        "elements": [{"id": 7, "web_name": "Test", "team": 1, "element_type": 3, "now_cost": 75,
                      "status": "d", "chance_of_playing_next_round": 50, "news": "Knock",
                      "news_added": "2026-01-01T00:00:00Z", "selected_by_percent": "12.3", "ep_next": "4.1"}],
    }
    t = players_table(boot)
    assert t.loc[0, "position"] == "MID" and t.loc[0, "price"] == 7.5 and t.loc[0, "chance_next"] == 50
    assert current_gameweek(boot) == 2
