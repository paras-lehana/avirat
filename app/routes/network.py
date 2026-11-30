"""Supply network API (BUILD 2036): suppliers, lanes, risk, disruption drills and options, Gemini advisor, approval.

GET  /api/network                      nodes (plants, tier-1/2 suppliers, ports, customers), lanes, risk, KPIs, orders
GET  /api/network/scenarios            the disruption drills
POST /api/network/disrupt {scenario}   deterministic impact: lanes and nodes hit, parts short, orders at risk, options
POST /api/network/advise {scenario, option?}  Gemini supply advisor note (labelled rules fallback when the model is down)
POST /api/network/act {scenario, option, name} a named person approves one option; written to the audit log

The numbers (impact, options, expected cost, recommendation) always come from app/sim/network.py, never from the
model; Gemini only explains them and may disagree in words, which the page shows next to the rule's pick.
"""
import time

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from ..agents import llm
from ..agents.money import rupeeize
from ..sim import network as N
from ..store import limits

router = APIRouter()

_ADVICE: dict = {}        # (scenario, option, clock bucket) -> advice, so repeat clicks cost nothing
_ADVICE_MAX = 200

SYSTEM = (
    "You are the Supply agent of Avirat, an AI operations team for a fictional Indian auto-components and EV-parts "
    "maker (plants in Pune, Chakan, Pithampur near Indore, and Rayong in Thailand). You advise a plant manager during a "
    "supply disruption. Use ONLY the facts in the JSON you are given: never invent suppliers, prices, dates or numbers. "
    "Money in the JSON is US dollars; when you mention money, say it in rupees using ₹88 per US$ and Indian units "
    "(lakh, crore). Answer with JSON only: {\"note\": string, \"pick\": option id, \"agree\": boolean, "
    "\"watch\": string}. note = 3 to 5 short plain-English sentences: what breaks, which customer order is hurt and by "
    "how much, what you would do and why, one risk of that choice. pick = the option id you recommend. agree = whether "
    "you agree with the rule's recommended option. watch = one thing to check in the next 24 hours."
)


class Disrupt(BaseModel):
    scenario: str = Field(..., max_length=40)


class Advise(BaseModel):
    scenario: str = Field(..., max_length=40)
    option: str = Field("", max_length=40)


class Act(BaseModel):
    scenario: str = Field(..., max_length=40)
    option: str = Field(..., max_length=40)
    name: str = Field("", max_length=60)


def _session(request: Request):
    return request.state.session


def _impact(request: Request, scenario: str) -> dict:
    s = _session(request)
    try:
        return N.disrupt(scenario, s.world, s.world.now())
    except KeyError:
        raise HTTPException(404, f"Unknown drill '{scenario}'. Choose one of: {', '.join(N.SCENARIOS)}.")


@router.get("/api/network")
async def get_network(request: Request):
    s = _session(request)
    out = N.network(s.world.now())
    out["scenarios"] = N.scenarios()
    out["decisions"] = [a for a in s.audit if a.get("ref", "").startswith("network:")][-6:]
    return out


@router.get("/api/network/scenarios")
async def get_scenarios():
    return {"scenarios": N.scenarios(), "rule": N.RULE_TEXT}


@router.post("/api/network/disrupt")
async def post_disrupt(body: Disrupt, request: Request):
    d = _impact(request, body.scenario)
    s = _session(request)
    s.log("Supply agent", f"Drill: {d['title']}", d["summary"], kind="agent", ref=f"network:{body.scenario}")
    return d


def _brief(d: dict, option: str) -> dict:
    """The facts the advisor may use: compact, numbers only from the simulator."""
    return {"disruption": d["title"], "days": d["days"], "notes": d["notes"], "parts_short": d["parts_short"],
            "orders_at_risk": [{k: o[k] for k in ("so", "customer", "product_name", "qty", "due_in_h", "value", "delay_days", "why")}
                               for o in d["orders_at_risk"]],
            "value_at_risk_usd": d["value_at_risk"],
            "options": [{"id": o["id"], "label": o["label"], "cost_usd": o["cost"], "delay_days": o["delay_days"],
                         "co2_kg": o["co2_kg"], "recovers_share": o["recovers"], "note": o["note"],
                         "expected_cost_usd": o["expected"]["total"]} for o in d["options"]],
            "rule": d["rule"], "rule_pick": d["recommended"], "manager_is_looking_at": option or d["recommended"]}


def _rules_note(d: dict, option: str) -> dict:
    pick = next(o for o in d["options"] if o["id"] == d["recommended"])
    looked = next((o for o in d["options"] if o["id"] == option), pick)
    orders = ", ".join(f"{o['so']} for {o['customer']}" for o in d["orders_at_risk"]) or "no open order"
    inr = d["value_at_risk"] * 88
    amount = f"₹{inr / 1e7:.2f} crore" if inr >= 1e7 else f"₹{inr / 1e5:.1f} lakh"
    note = (f"{d['title']}. This puts {orders} at risk, about {amount} of business. "
            f"The option with the lowest expected cost: {pick['label']}. {pick['note']}")
    if looked is not pick:
        note += f" The option you are looking at ({looked['label']}) costs more once the risk left over is counted."
    return {"note": note, "pick": pick["id"], "agree": True, "watch": "Confirm the supplier's dispatch time in writing today.",
            "source": "rules", "model": ""}


@router.post("/api/network/advise")
async def post_advise(body: Advise, request: Request):
    d = _impact(request, body.scenario)
    bucket = int(d["now"] // 900)
    ck = (body.scenario, body.option, bucket)
    if ck in _ADVICE:
        return {**_ADVICE[ck], "cached": True, "impact_summary": d["summary"]}
    msg = limits.check(request, "ask")
    if msg:
        raise HTTPException(429, msg)
    t0 = time.time()
    ids = {o["id"] for o in d["options"]}
    try:
        import json
        r = await llm.chat([{"role": "system", "content": SYSTEM},
                            {"role": "user", "content": json.dumps(_brief(d, body.option), ensure_ascii=False)}],
                           role="agent", temperature=0.2, retries=0,
                           json_schema={"type": "object", "properties": {"note": {"type": "string"}, "pick": {"type": "string"},
                                                                         "agree": {"type": "boolean"}, "watch": {"type": "string"}},
                                        "required": ["note", "pick"]})
        data = llm.parse_json(r.content)
        note = str(data.get("note") or "").replace("**", "").strip()
        if not note:
            raise llm.LLMError("empty advice")
        pick = data.get("pick") if data.get("pick") in ids else d["recommended"]
        out = {"note": rupeeize(note[:1200]), "pick": pick, "agree": pick == d["recommended"],
               "watch": str(data.get("watch") or "")[:300], "source": "gemini", "model": r.model}
    except (llm.LLMError, ValueError, TypeError, AttributeError):
        out = _rules_note(d, body.option)
    out["ms"] = int((time.time() - t0) * 1000)
    s = _session(request)
    s.log("Supply agent", f"Advice on: {d['title']}",
          f"{'Gemini' if out['source'] == 'gemini' else 'Rules fallback'} recommends {out['pick']}", kind="agent",
          ref=f"network:{body.scenario}")
    if len(_ADVICE) >= _ADVICE_MAX:
        _ADVICE.pop(next(iter(_ADVICE)))
    _ADVICE[ck] = out
    return {**out, "impact_summary": d["summary"]}


@router.post("/api/network/act")
async def post_act(body: Act, request: Request):
    name = body.name.strip()
    if len(name) < 2:
        raise HTTPException(422, "Type your name to approve. Avirat proposes; a named person decides.")
    d = _impact(request, body.scenario)
    opt = next((o for o in d["options"] if o["id"] == body.option), None)
    if opt is None:
        raise HTTPException(404, "That option is not part of this drill.")
    s = _session(request)
    s.log(name, f"Approved supply option: {opt['label']}",
          f"{d['title']} · cost {opt['cost']} USD · delay {opt['delay_days']} d · CO2e {opt['co2_kg']} kg"
          + ("" if opt["recommended"] else " · differs from the recommended option"),
          kind="human", ref=f"network:{body.scenario}")
    return {"ok": True, "approved_by": name, "at": s.world.now(), "scenario": d["scenario"], "title": d["title"],
            "option": opt, "recommended": opt["recommended"],
            "orders_protected": [o["so"] for o in d["orders_at_risk"]] if opt["recovers"] >= 0.9 else [],
            "next": [f"Purchase / logistics: execute '{opt['label']}'",
                     "Supply agent re-checks the orders at risk on the next agent walk",
                     "Decision recorded in Trust → audit log"]}
