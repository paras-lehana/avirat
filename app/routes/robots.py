"""Robot fleet API (BUILD 2036): robot health, the cell's stations, talk-to-program and weld-point rebalancing.

GET  /api/robots?plant=PTH            robots (spec + live health + task + weld share), AMRs, cell stations, people zone
POST /api/robots/program              {robot_id, instruction, lang?} -> Gemini program + safety checks + cycle time
GET  /api/robots/programs             this visitor's programs (newest first)
POST /api/robots/program/{id}/approve {name} -> deployed (simulated), audit row
POST /api/robots/rebalance            {share} what-if only: move weld spots from RBT-702 to RBT-703
GET  /api/robots/{robot_id}/default   the robot's everyday cycle (for the 3D view)
"""
import asyncio
import copy
import time
from collections import OrderedDict

import numpy as np
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from ..agents import llm
from ..agents import robot_program as RP
from ..analytics.snapshot import machine_state
from ..sim import plant as P
from ..sim.catalog import MACHINES, PRODUCTS, SPARES
from ..store import limits

router = APIRouter()
H = P.H
WELDERS = ("RBT-702", "RBT-703")
_PROGRAMS: "OrderedDict[str, OrderedDict]" = OrderedDict()     # session id -> program id -> program
_MAX_SESSIONS, _MAX_PER_SESSION = 400, 30


def _programs(sid: str) -> OrderedDict:
    if sid not in _PROGRAMS:
        _PROGRAMS[sid] = OrderedDict()
        while len(_PROGRAMS) > _MAX_SESSIONS:
            _PROGRAMS.popitem(last=False)
    _PROGRAMS.move_to_end(sid)
    return _PROGRAMS[sid]


def _f(v, d=3):
    return None if v is None else round(float(v), d)


def _rate(world, mid, now):
    return float(P.parts_rate(world, mid, np.array([now]))[0])


def weld_share(world, now) -> dict:
    """Share of weld spots each twin weld robot is doing right now (from the simulator's parts rates)."""
    a, b = _rate(world, "RBT-702", now), _rate(world, "RBT-703", now)
    tot = a + b
    slow = world.last("slow", "RBT-702", now)
    return {"RBT-702": _f(a / tot if tot else 0.5), "RBT-703": _f(b / tot if tot else 0.5),
            "trays_per_h": _f(tot / 2, 1), "slowed_to": _f(slow.value, 2) if slow else None}


def _amr(world, mid, now) -> dict:
    soc = float(P.sensor(world, mid, "soc", np.array([now]))[0])
    phase = int(now // 600 + (1 if mid.endswith("2") else 0)) % 3
    if soc < 24:
        mission, state = "Charging at the dock", "charging"
    elif soc < 32:
        mission, state = "Going to charge", "to-charger"
    else:
        mission = ["Raw frames: in-feed → VMC-711", "Welded trays: weld cell → vision station VSN-721", "Finished trays: palletiser → dispatch"][phase]
        state = "moving"
    trend = float(P.sensor(world, mid, "soc", np.array([now - 600]))[0])
    return {"id": mid, "name": MACHINES[mid].name, "battery_pct": round(soc, 1), "charging": soc > trend + 0.5 or state == "charging",
            "mission": mission, "state": state, "pos": list(MACHINES[mid].pos)}


def hours_to_trip(world, mid, now, horizon_h=240.0):
    """Simulate forward on a 15-minute grid until vibration crosses the trip limit (None if not within the horizon)."""
    spec = next(s for s in MACHINES[mid].sensors if s.key == "vib")
    ts = np.arange(now, now + horizon_h * H, 900.0)
    v = spec.nominal + P.bearing_level(world, mid, ts)
    idx = np.where(v >= spec.trip)[0]
    return None if not len(idx) else round((ts[idx[0]] - now) / H, 1)


def _robot(world, mid, now) -> dict:
    st = machine_state(world, mid, now)
    spec = RP.ROBOTS[mid]
    m = MACHINES[mid]
    sensors = {s.key: {"label": s.label, "unit": s.unit, "nominal": s.nominal, "alarm": s.alarm, "trip": s.trip} for s in m.sensors}
    return {"id": mid, "name": m.name, "role": spec["role"], "task": spec["task"], "axes": spec["axes"],
            "payload_kg": spec["payload_kg"], "reach_mm": spec["reach_mm"], "tool": spec["tool"], "tool_label": spec["tool_label"],
            "controller": spec["controller"], "cycle_s": spec["cycle_s"] if not m.cycle_s else m.cycle_s, "criticality": m.criticality,
            "status": st["status"], "reasons": st.get("reasons", []), "health": st.get("health"), "running": st.get("running"),
            "ttf": st.get("ttf"), "zone": st.get("zone"), "readings": st.get("readings", {}), "sensors": sensors,
            "scrap_24h_pct": st.get("scrap_24h_pct"), "good_24h": st.get("good_24h"), "kw": st.get("kw"),
            "hours_to_trip_sim": hours_to_trip(world, mid, now) if st["status"] in ("alarm", "watch", "down") else None,
            "pos": list(m.pos)}


@router.get("/api/robots")
async def robots(request: Request, plant: str = "PTH"):
    s = request.state.session
    plant = plant.upper()
    if plant != "PTH":
        return {"plant": plant, "robots": [], "amrs": [], "note": "Robots run at the Pithampur plant (PTH)."}

    if not RP._WARMED:
        asyncio.get_running_loop().create_task(RP.warm())

    def build():
        w, now = s.world, s.world.now()
        bots = [_robot(w, mid, now) for mid in RP.ROBOTS]
        amrs = [_amr(w, mid, now) for mid, m in MACHINES.items() if m.kind == "AMR"]
        sp = SPARES["RDC-RV80"]
        return {"plant": plant, "now": now, "line": "EV Battery Tray Line", "product": PRODUCTS["BT-75"]["name"],
                "tray_price_usd": PRODUCTS["BT-75"]["price"], "robots": bots, "amrs": amrs, "weld_share": weld_share(w, now),
                "cell": RP.cell(), "spare": {"part_no": "RDC-RV80", "name": sp["name"], "price_usd": sp["price"],
                                             "stock": {p: s.stock("RDC-RV80", p) for p in sp["stock"]}, "transfer_h": sp["transfer_h"]},
                "glossary": GLOSSARY, "examples": RP.EXAMPLES}
    return await asyncio.to_thread(build)


@router.get("/api/robots/{robot_id}/default")
async def default_cycle(robot_id: str):
    rid = robot_id.upper()
    if rid not in RP.ROBOTS:
        raise HTTPException(404, "unknown robot")
    return {"robot_id": rid, "steps": RP.default_program(rid)}


class ProgramIn(BaseModel):
    robot_id: str = Field("RBT-701", max_length=12)
    instruction: str = Field(..., min_length=3, max_length=500)
    lang: str = Field("", max_length=12)


@router.post("/api/robots/program")
async def program(request: Request, b: ProgramIn):
    s = request.state.session
    rid = b.robot_id.upper()
    if rid not in RP.ROBOTS:
        raise HTTPException(404, "unknown robot")
    msg = limits.check(request, "ask")
    if msg:
        raise HTTPException(429, msg)
    prog = await RP.build(rid, b.instruction.strip())
    prog.update(id=s.next_id("PRG"), created=time.time(), status="draft", approved_by="", lang_hint=b.lang)
    store = _programs(s.id)
    store[prog["id"]] = prog
    while len(store) > _MAX_PER_SESSION:
        store.popitem(last=False)
    fails = [c["label"] for c in prog["checks"] if c["status"] == "fail"]
    s.log("Robot programmer" if prog["source"] == "gemini" else "Rules engine", f"Robot program drafted for {rid}",
          f"\"{b.instruction.strip()[:120]}\" → {len(prog['steps'])} steps, {prog['cycle_s']} s cycle"
          + (f"; blocked: {', '.join(fails)}" if fails else "; all safety checks passed"),
          kind="agent", ref=prog["id"])
    return prog


@router.get("/api/robots/programs")
async def programs(request: Request):
    return {"programs": list(reversed(_programs(request.state.session.id).values()))}


class Approve(BaseModel):
    name: str = Field("", max_length=60)


@router.post("/api/robots/program/{prog_id}/approve")
async def approve(request: Request, prog_id: str, b: Approve):
    s = request.state.session
    prog = _programs(s.id).get(prog_id)
    if not prog:
        raise HTTPException(404, "unknown program")
    name = b.name.strip()
    if len(name) < 2:
        raise HTTPException(400, "Type your name to approve: a robot program is deployed only by a named person.")
    if not prog["ok"]:
        blocked = [c["label"] for c in prog["checks"] if c["status"] == "fail"]
        s.log("guardrail", f"Robot program {prog_id} blocked", f"{name} tried to deploy; failing checks: {', '.join(blocked)}", kind="guardrail", ref=prog_id)
        raise HTTPException(409, "This program failed safety checks (" + ", ".join(blocked) + "). Change the instruction and try again.")
    if prog["status"] == "approved":
        return prog
    prog.update(status="approved", approved_by=name, approved_at=time.time())
    s.log(name, f"Approved robot program {prog_id} for {prog['robot_id']}",
          f"{len(prog['steps'])} steps, {prog['cycle_s']} s cycle; deployed to the simulated controller", kind="human", ref=prog_id)
    return prog


class Rebalance(BaseModel):
    share: float = Field(0.2, ge=0.0, le=0.25)


@router.post("/api/robots/rebalance")
async def rebalance(request: Request, b: Rebalance):
    """What if RBT-702 runs slower and its twin RBT-703 takes the weld spots it drops? Nothing changes in the plant."""
    s = request.state.session

    def run():
        now = s.world.now()
        base = s.world
        alt = copy.deepcopy(s.world)
        if b.share > 0:
            alt.interventions.append(P.Intervention("slow", "RBT-702", now, round(1 - b.share, 3), by="what-if"))
        t24 = np.arange(now, now + 24 * H, 900.0)

        def summary(w):
            r702, r703 = P.parts_rate(w, "RBT-702", t24), P.parts_rate(w, "RBT-703", t24)
            sc = P.scrap_rates(w, "RBT-702", t24)
            weld = sc.get("weld_offset", np.zeros_like(t24))
            trays = float((r702 + r703).mean()) / 2
            defects = float((r702 * weld).mean() * 24)
            return {"hours_to_trip": hours_to_trip(w, "RBT-702", now), "trays_per_h": round(trays, 2),
                    "weld_defect_pct": round(float(weld.mean()) * 100, 2), "defect_trays_24h": round(defects / 2, 1),
                    "share_702": round(float(r702.mean() / max(1e-9, (r702 + r703).mean())), 3)}
        before, after = summary(base), summary(alt)
        price = PRODUCTS["BT-75"]["price"]
        saved = (before["defect_trays_24h"] - after["defect_trays_24h"]) * price
        lost = max(0.0, before["trays_per_h"] - after["trays_per_h"]) * 24 * price * 0.18   # contribution margin on trays not made
        gain = None if before["hours_to_trip"] is None or after["hours_to_trip"] is None else round(after["hours_to_trip"] - before["hours_to_trip"], 1)
        return {"share": b.share, "before": before, "after": after, "trip_gain_h": gain, "spare_eta_h": SPARES["RDC-RV80"]["transfer_h"]["PUN"],
                "net_usd_24h": round(saved - lost, 0), "scrap_saved_usd_24h": round(saved, 0), "output_cost_usd_24h": round(lost, 0),
                "explain": ("RBT-702 slows to {:.0f} % and RBT-703 takes the spots it drops. A slower J2 reducer wears more slowly "
                            "and drifts less, so fewer welds land off target.").format((1 - b.share) * 100)}
    return await asyncio.to_thread(run)


GLOSSARY = [
    {"term": "6-axis robot", "plain": "An arm with six joints, like shoulder, elbow and wrist. Six joints let it reach a point from any angle."},
    {"term": "J2 (the shoulder)", "plain": "The second joint from the base. It lifts the whole arm, so it carries the most load and wears first."},
    {"term": "RV reducer", "plain": "A compact gearbox inside a joint that turns a fast motor into a slow, strong movement. When it wears, the joint wobbles."},
    {"term": "Path accuracy", "plain": "How far the tool ends up from where it should be, in millimetres. A worn joint drifts; weld spots land off target."},
    {"term": "Payload", "plain": "The heaviest thing the robot may carry, tool included. Above it, motors overheat and stopping distances grow."},
    {"term": "Reach", "plain": "How far the arm can stretch from its shoulder. A place outside the reach cannot be programmed."},
    {"term": "TCP", "plain": "Tool centre point: the tip of the gripper or weld gun. Speeds and paths are measured there."},
    {"term": "Reduced speed (250 mm/s)", "plain": "Where a person may stand, the robot slows to a walking pace so a person can step away or the robot can stop in time."},
    {"term": "AMR", "plain": "Autonomous mobile robot: a small self-driving cart that carries parts between cells and charges itself."},
    {"term": "Teach pendant vs talk-to-program", "plain": "Today a specialist jogs the robot point by point with a handheld pendant. Here a person says the task; the controller checks it first."},
]
