"""Autonomy dial (BUILD 2036): how much Avirat may do by itself, L0 Dashboards … L4 Self-driving within guardrails.

GET  /api/autonomy               -> {level, levels, set_by, open_cards: [{id, title, eligible, why}], recent: [audit rows]}
POST /api/autonomy {level, name} -> {level, auto_approved: [...]}; a named person sets the level (recorded in the audit)
The policy itself lives in app/store/autonomy.py; repairs with lock-out always stay with people.
"""
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from ..store import autonomy

router = APIRouter()


class Level(BaseModel):
    level: int = Field(ge=0, le=5)
    name: str = Field(default="", max_length=60)


def _state(s) -> dict:
    lvl = autonomy.level(s)
    cards = []
    for c in s.cards.values():
        if c.get("status") != "proposed":
            continue
        ok, why = autonomy.eligible(c, max(lvl, 3))
        cards.append({"id": c["id"], "title": c["title"], "eligible_at_l3": autonomy.eligible(c, 3)[0],
                      "eligible_at_l4": autonomy.eligible(c, 4)[0], "why": why})
    recent = [a for a in s.audit if str(a.get("actor", "")).startswith("Autonomy policy") or "autonomy" in a.get("action", "")][-8:]
    return {"level": lvl, "levels": autonomy.LEVELS, "set_by": getattr(s, "autonomy_by", ""), "never": sorted(autonomy.NEVER),
            "open_cards": cards, "recent": recent}


@router.get("/api/autonomy")
async def get_autonomy(request: Request):
    return _state(request.state.session)


@router.post("/api/autonomy")
async def set_autonomy(request: Request, b: Level):
    s = request.state.session
    name = " ".join(b.name.split())[:60]
    if len(name) < 2:
        raise HTTPException(400, "Type your name: changing how much Avirat may do on its own is a decision a person signs.")
    try:
        r = autonomy.set_level(s, b.level, name)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {**_state(s), "auto_approved": r["auto_approved"]}
