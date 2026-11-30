"""Autonomy levels: how much Avirat may do without a person, from L0 (watch only) to L4 (self-driving within guardrails).

Why levels: plant owners will not hand a factory to an AI in one step. Like the levels of driving automation, each level
adds a small, named set of actions the policy may approve by itself, and keeps the dangerous ones with people forever:
any repair that needs lock-out / tag-out, and anything that touches a machine before its spare part arrives, always needs
a named person. Every policy approval is written to the audit log with the level and who set it.

The default is L2 ("agents propose, a named person approves"), which is how Avirat works out of the box.
"""
from . import workorders

LEVELS = [
    {"level": 0, "key": "off", "name": "Dashboards", "short": "Dashboards only: no alerts; agents run only when a person "
     "starts a walk.", "may": [], "people": "Every decision", "available": True},
    {"level": 1, "key": "alert", "name": "Alert", "short": "Avirat Watch alerts on every new signal; agents run only when "
     "a person starts a walk.", "may": [], "people": "Every decision", "available": True},
    {"level": 2, "key": "approve", "name": "Approve", "short": "Avirat Watch calls the agents by itself; they write plan "
     "cards; a named person approves each one.", "may": [], "people": "Every card", "available": True},
    {"level": 3, "key": "act_low_risk", "name": "Act on low risk",
     "short": "The policy approves low-risk cards by itself: slow a machine or robot, check a sensor, move a spare part, "
              "inspect 100 %, change tool life, tell a customer, reschedule.",
     "may": ["slow", "recalibrate", "transfer_part", "inspect100", "adjust_tool_life", "notify_customer", "reschedule"],
     "people": "Repairs, lot quarantines, leak fixes", "available": True},
    {"level": 4, "key": "self_driving", "name": "Self-driving within guardrails",
     "short": "Also fixes air leaks and quarantines a bad material lot by itself. Repairs that need lock-out stay with people.",
     "may": ["slow", "recalibrate", "transfer_part", "inspect100", "adjust_tool_life", "notify_customer", "reschedule",
             "fix_leak", "quarantine_lot"],
     "people": "Any repair with lock-out / tag-out", "available": True},
    {"level": 5, "key": "lights_sparse", "name": "Lights-sparse factory (2036)",
     "short": "Robots carry out repairs and the plant runs a night shift with no people on the floor. Our 2036 roadmap; "
              "not available in this prototype.", "may": [], "people": "Policy, exceptions and safety", "available": False},
]
NEVER = {"repair"}          # lock-out / tag-out work: always a named person, at every level


def level(session) -> int:
    return int(getattr(session, "autonomy", 2))


def set_level(session, lvl: int, name: str) -> dict:
    if not 0 <= lvl <= 4:
        raise ValueError("Levels 0 to 4 are available; level 5 is the 2036 roadmap.")
    old = level(session)
    session.autonomy = lvl
    session.autonomy_by = name
    session.log(name, f"Set autonomy from L{old} to L{lvl} ({LEVELS[lvl]['name']})", LEVELS[lvl]["short"], kind="human")
    done = apply(session)
    return {"level": lvl, "auto_approved": done}


def eligible(card: dict, lvl: int) -> tuple[bool, str]:
    """Can the policy approve this card at this level? Returns (ok, reason in plain words)."""
    if lvl < 3:
        return False, "a person approves every card at this level"
    kinds = {a.get("kind") for a in card.get("actions") or []}
    if not kinds:
        return False, "the card has no actions"
    if kinds & NEVER:
        return False, "it includes a repair, which always needs a named person (lock-out / tag-out)"
    extra = kinds - set(LEVELS[lvl]["may"])
    if extra:
        return False, f"{', '.join(sorted(k.replace('_', ' ') for k in extra))} needs a person at L{lvl}"
    return True, f"only low-risk actions allowed at L{lvl}"


def apply(session) -> list:
    """Approve every open card the current level allows; return what was approved. Called after each walk and on change."""
    lvl = level(session)
    if lvl < 3:
        return []
    by = getattr(session, "autonomy_by", "") or "the plant manager"
    actor = f"Autonomy policy L{lvl} (set by {by})"
    out = []
    for card in list(session.cards.values()):
        if card.get("status") != "proposed":
            continue
        ok, why = eligible(card, lvl)
        if not ok:
            card["autonomy_note"] = f"Waiting for a person: {why}."
            continue
        try:
            wos = workorders.approve(session, card, actor, note=f"Approved by policy: {why}")
        except ValueError as e:     # e.g. a part that has not arrived yet: leave it to a person
            card["autonomy_note"] = f"Waiting for a person: {e}"
            continue
        card["auto_approved"] = {"level": lvl, "by": actor, "why": why}
        session.log(actor, f"Auto-approved card {card['id']}: {card['title']}", why, kind="agent", ref=card["id"])
        out.append({"card": card["id"], "title": card["title"], "work_orders": [w["id"] for w in wos]})
    return out
