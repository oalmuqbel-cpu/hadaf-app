import importlib.util, sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("p", Path(__file__).resolve().parents[1] / "scripts" / "predict_next_gw.py")
p = importlib.util.module_from_spec(spec); spec.loader.exec_module(p)


def test_availability_multiplier():
    assert p.availability_multiplier("a", None) == 1.0
    assert p.availability_multiplier("d", 75) == 0.75
    assert p.availability_multiplier("i", None) == 0.0
    assert p.availability_multiplier("i", 25) == 0.25
    assert p.availability_multiplier("s", float("nan")) == 0.0
