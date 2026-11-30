"""Autonomy levels and the robot spare-part guard (BUILD 2036)."""
import pytest

from app.store import autonomy, session as sessions, workorders


def _card(cid, kinds, title="t", machine="RBT-702"):
    acts = []
    for k in kinds:
        a = {"kind": k, "target": machine, "when_h": 0.0}
        if k == "transfer_part":
            a.update(target="PTH", part_no="RDC-RV80", from_plant="PUN")
        if k == "slow":
            a["value"] = 0.8
        acts.append(a)
    return {"id": cid, "title": title, "machine_id": machine, "status": "proposed", "actions": acts}


def test_levels_hand_over_only_named_action_kinds():
    assert autonomy.eligible(_card("a", ["slow"]), 2)[0] is False            # L2: a person approves everything
    assert autonomy.eligible(_card("a", ["slow"]), 3)[0] is True
    assert autonomy.eligible(_card("a", ["recalibrate"]), 3)[0] is True
    assert autonomy.eligible(_card("a", ["fix_leak"]), 3)[0] is False
    assert autonomy.eligible(_card("a", ["fix_leak"]), 4)[0] is True
    ok, why = autonomy.eligible(_card("a", ["slow", "repair"]), 4)
    assert ok is False and "lock-out" in why                                  # repairs never, at any level


def test_policy_approves_low_risk_and_leaves_repairs():
    s = sessions.get(None)
    s.cards["c1"] = _card("c1", ["slow"], "Slow RBT-702")
    s.cards["c2"] = _card("c2", ["transfer_part", "repair"], "Replace reducer")
    with pytest.raises(ValueError):
        autonomy.set_level(s, 5, "Asha")                                      # L5 is the roadmap
    r = autonomy.set_level(s, 3, "Asha")
    assert [a["card"] for a in r["auto_approved"]] == ["c1"]
    assert s.cards["c1"]["status"] != "proposed" and s.cards["c2"]["status"] == "proposed"
    assert any("Autonomy policy L3 (set by Asha)" in a["actor"] for a in s.audit)


def test_robot_repair_waits_for_the_reducer():
    s = sessions.get(None)
    card = _card("c3", ["transfer_part", "repair"])
    card["actions"][1]["when_h"] = 16.0
    with pytest.raises(ValueError, match="J2 reducer reaches PTH in 14 h"):
        workorders.approve(s, dict(card, actions=[dict(a) for a in card["actions"]]), "Neha", when_h={1: 5})
    wos = workorders.approve(s, card, "Neha")
    rep = next(w for w in wos if w["kind"] == "repair")
    assert rep["steps"][0]["text"].startswith("Lock-out") and "RDC-RV80" in " ".join(x["text"] for x in rep["steps"])


def test_rupeeize_cleans_dollar_figures_from_model_text():
    from app.agents.money import rupeeize, rupeeize_obj
    assert rupeeize("costing ₹2.07 lakh / $2,350") == "costing ₹2.07 lakh"
    assert rupeeize("is $520 per hour (₹45,760 per hour)") == "is ₹45,760 per hour"
    assert rupeeize("₹1.83 lakh ($2,080), avoiding") == "₹1.83 lakh, avoiding"
    assert rupeeize("about $8.8k a year") == "about ₹7.74 lakh a year"
    assert rupeeize_obj({"a": ["saves $1.2M"], "sql": "SELECT '$1'"}) == {"a": ["saves ₹10.56 crore"], "sql": "SELECT '$1'"}


def test_busy_server_serves_the_labelled_recorded_walk(monkeypatch, tmp_path):
    import json
    import pathlib
    from fastapi.testclient import TestClient
    from app.agents import walk
    from app.main import app
    from app.store import limits
    rec = json.loads((pathlib.Path(__file__).resolve().parent.parent / "static/recordings/hero-walk.json").read_text())
    monkeypatch.setattr(walk, "DATA_DIR", tmp_path)
    (tmp_path / "last-walk.json").write_text(json.dumps(rec))
    monkeypatch.setattr(limits, "LIVE_WALKS", 0)
    with TestClient(app) as c:
        r = c.post("/api/walk").json()
        assert r["recorded"] is True and r["reason"] == "busy"
