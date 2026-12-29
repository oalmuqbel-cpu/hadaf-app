# Hadaf prediction model

Produces `assets/data/predictions.json`, which installed apps load by themselves.

`.github/workflows/predictions.yml` runs it every 6 hours: `collect.py` (results, prices, injuries), `top_managers.py`
(once per gameweek), `predict_next_gw.py` (component model + gradient boosting), `export_app_json.py`.

Odds (`data/market/gw{N}_1x2.csv`) and team news (`data/intel/gw{N}.json`) are collected by hand. A gameweek without
them uses the two models and the official injury flags only.

The data comes from the game's public endpoints and the community mirror vaastav/Fantasy-Premier-League. It is
downloaded on each run and is not stored in this repository.
