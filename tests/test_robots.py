"""Robots (BUILD 2036): the safety validator, the rules fallback and the API in mock mode."""
import os

os.environ.setdefault("GEMBA_LLM", "mock")
os.environ.setdefault("GEMBA_PROBE", "0")

from fastapi.testclient import TestClient  # noqa: E402

from app.agents import robot_program as RP  # noqa: E402
from app.main import app  # noqa: E402


def status(v, rule):
    return next(c["status"] for c in v["checks"] if c["rule"] == rule)


def test_unknown_station_blocks():
    v = RP.validate("RBT-701", [{"op": "move", "target": "unknown:the canteen"}])
    assert status(v, "stations") == "fail" and not v["ok"]


def test_payload_over_rating_blocks():
    v = RP.validate("RBT-701", [{"op": "pick", "target": "pallet", "part": "battery_tray"}, {"op": "place", "target": "scrap_bin"}])
    assert status(v, "payload") == "fail"      # 31 kg tray on a 20 kg robot


def test_place_without_pick_blocks():
    v = RP.validate("RBT-701", [{"op": "place", "target": "pallet"}])
    assert status(v, "gripper") == "fail"


def test_shared_zone_speed_is_clamped_not_blocked():
    v = RP.validate("RBT-701", [{"op": "pick", "target": "operator_table", "part": "bracket", "speed_pct": 90},
                                {"op": "place", "target": "scrap_bin"}])
    assert status(v, "people") == "fixed" and v["ok"]
    assert v["steps"][0]["speed_mm_s"] <= RP.SHARED_ZONE_MM_S


def test_reach_and_tool():
    v = RP.validate("RBT-702", [{"op": "weld", "target": "rework_rack", "seconds": 6}])
    assert status(v, "reach") == "fail"
    v = RP.validate("RBT-701", [{"op": "weld", "target": "fixture_1"}])
    assert status(v, "tool") == "fail"         # a gripper cannot weld


def test_home_added_and_cycle_time():
    v = RP.validate("RBT-702", [{"op": "weld", "target": "fixture_1", "seconds": 8}])
    assert v["steps"][-1]["op"] == "home" and status(v, "home") == "fixed"
    assert v["cycle_s"] > 8 * RP.WELD_SPOT_S


def test_rules_parser_understands_hinglish():
    out = RP.from_rules("RBT-701", "conveyor se tray uthao, fixture 2 pe rakho, phir inspection bhejo")
    ops = [(s["op"], s["target"]) for s in out["steps"]]
    assert ops[0] == ("pick", "conveyor_in") and ("place", "fixture_2") in ops and ops[-1][1] == "inspection"


def test_api_mock_flow():
    c = TestClient(app)
    d = c.get("/api/robots?plant=PTH").json()
    ids = {r["id"]: r for r in d["robots"]}
    assert set(ids) == {"RBT-701", "RBT-702", "RBT-703", "RBT-704"} and len(d["amrs"]) == 2
    assert ids["RBT-702"]["status"] in ("alarm", "down") and d["examples"]["gripper"]
    p = c.post("/api/robots/program", json={"robot_id": "RBT-701", "instruction": "pick a bracket from the operator table and drop it in the scrap bin"}).json()
    assert p["source"] == "rules" and p["ok"]
    assert c.post(f"/api/robots/program/{p['id']}/approve", json={"name": ""}).status_code == 400
    r = c.post(f"/api/robots/program/{p['id']}/approve", json={"name": "Test Person"}).json()
    assert r["status"] == "approved" and r["approved_by"] == "Test Person"
    bad = c.post("/api/robots/program", json={"robot_id": "RBT-701", "instruction": "put it on the pallet"}).json()
    assert not bad["ok"] and c.post(f"/api/robots/program/{bad['id']}/approve", json={"name": "Test Person"}).status_code == 409
    w = c.post("/api/robots/rebalance", json={"share": 0.2}).json()
    assert w["after"]["weld_defect_pct"] < w["before"]["weld_defect_pct"] and w["trip_gain_h"] > 0
    assert w["after"]["share_702"] < w["before"]["share_702"]
