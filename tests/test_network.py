"""Supply network: risk scoring, deterministic drills, transparent recommendation rule, API smoke (no model)."""
import os

import pytest

os.environ["GEMBA_LLM"] = "mock"
os.environ["GEMBA_PROBE"] = "0"

from app.sim import network as N  # noqa: E402
from app.sim.plant import ANCHOR, H, World  # noqa: E402

NOW = ANCHOR + 0.25 * H


def test_risk_score_factors_and_bands():
    r = N.supplier_risk("S03")        # single-source reducer distributor, no stock on hand
    assert r["parts"]["single_source"] == 25 and r["parts"]["cover"] == 20
    assert r["band"] == "high" and any("Single source" in x for x in r["reasons"])
    assert N.supplier_risk("S11")["band"] == "low"          # local weld-cap supplier, well stocked
    q = N.supplier_risk("S05")        # the casting supplier with the porous lot
    assert q["parts"]["quality"] == 25 and q["reasons"][0].startswith("1 quality incident")
    for sid in N.SUPPLIERS:
        r = N.supplier_risk(sid)
        assert 0 <= r["score"] <= 100
        assert r["band"] == ("high" if r["score"] >= 60 else "medium" if r["score"] >= 35 else "low")


def test_network_shape_and_lanes():
    net = N.network(NOW)
    ids = {n["id"] for n in net["nodes"]}
    assert {"PUN", "CHK", "PTH", "RAY", "P1", "P2", "P3"} <= ids
    for l in net["lanes"]:
        assert l["from"] in ids and l["to"] in ids and l["km"] > 0 and l["co2_kg"] >= 0
    air = N.lane_dict(("X", "PUN", "PTH", "air", 1, 1, 1000, 1, "", ""))
    road = N.lane_dict(("X", "PUN", "PTH", "road", 1, 1, 1000, 1, "", ""))
    assert air["co2_kg"] > 4 * road["co2_kg"]               # air freight is far dirtier per tonne-km
    k = net["kpis"]
    assert k["tier1"] + k["tier2"] == k["suppliers"] == len(N.SUPPLIERS) and k["high_risk"] >= 1
    sos = [o["so"] for o in net["orders"]]
    assert len(sos) == len(set(sos)), "an order must never appear twice"


@pytest.mark.parametrize("sc", list(N.SCENARIOS))
def test_every_drill_is_deterministic_and_complete(sc):
    a, b = N.disrupt(sc, World(), NOW), N.disrupt(sc, World(), NOW)
    assert a == b
    assert a["options"] and sum(o["recommended"] for o in a["options"]) == 1
    best = min(a["options"], key=lambda o: o["expected"]["total"])
    assert a["recommended"] == best["id"]                    # the rule, not the model, picks
    for o in a["options"]:
        e = o["expected"]
        assert abs(e["option_cost"] + e["residual_risk"] + e["carbon"] - e["total"]) <= 2
    assert set(a["affected_lanes"]) <= {l[0] for l in N.LANES}
    assert a["parts_short"] and a["value_at_risk"] >= 0


def test_hero_drills_tell_the_right_story():
    w = World()
    nh52 = N.disrupt("monsoon_nh52", w, NOW)
    assert {"L19", "L21"} <= set(nh52["affected_lanes"])     # crates and the Pune → Pithampur transfer use NH-52
    assert any(o["product"] == "BT-75" for o in nh52["orders_at_risk"])
    red = N.disrupt("reducer_stockout", w, NOW)
    assert red["recommended"] == "transfer_pune"              # Pune's spare beats air freight from Japan
    lot = N.disrupt("lot_al2210", w, NOW)
    assert [o["so"] for o in lot["orders_at_risk"]] == ["SO-24105"]
    cell = N.disrupt("cell_export", w, NOW)
    assert cell["orders_at_risk"] == [] and cell["value_at_risk"] > 0   # open orders safe, next month is not
    with pytest.raises(KeyError):
        N.disrupt("nope", w, NOW)


def test_network_api_smoke():
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        d = c.get("/api/network").json()
        assert d["kpis"]["suppliers"] == len(N.SUPPLIERS) and len(d["scenarios"]) == len(N.SCENARIOS)
        r = c.post("/api/network/disrupt", json={"scenario": "reducer_stockout"}).json()
        assert r["recommended"] == "transfer_pune"
        assert c.post("/api/network/disrupt", json={"scenario": "bogus"}).status_code == 404
        adv = c.post("/api/network/advise", json={"scenario": "reducer_stockout"}).json()
        assert adv["source"] == "rules" and adv["pick"] == "transfer_pune" and "₹" in adv["note"]
        assert c.post("/api/network/act", json={"scenario": "reducer_stockout", "option": "transfer_pune", "name": ""}).status_code == 422
        assert c.post("/api/network/act", json={"scenario": "reducer_stockout", "option": "nope", "name": "Asha"}).status_code == 404
        ok = c.post("/api/network/act", json={"scenario": "reducer_stockout", "option": "air_japan", "name": "Asha Rao"}).json()
        assert ok["approved_by"] == "Asha Rao" and ok["recommended"] is False
        audit = c.get("/api/audit").json()
        rows = audit if isinstance(audit, list) else audit.get("rows") or audit.get("audit") or []
        assert any(a.get("actor") == "Asha Rao" and "differs from the recommended" in a.get("detail", "") for a in rows)
