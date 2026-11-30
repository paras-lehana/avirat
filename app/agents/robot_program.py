"""Talk to program: a person says a robot task in plain words (English, Hindi or Hinglish); Gemini writes a typed robot
program; a deterministic validator checks it against the cell before anyone can approve it.

Why the split: a language model is good at understanding "conveyor se tray uthao, fixture 2 pe rakho" and bad at
guaranteeing that a 210 kg robot never swings into a person at full speed. So Gemini only proposes steps over a fixed
vocabulary (operations, named stations, known parts), and plain code decides whether each step is allowed: known stations,
reach, payload, the right tool, gripper logic, reduced speed where people work (ISO 10218-1 style 250 mm/s), ending at
home. Some problems are fixed automatically and said so (speed clamped, home added); others block approval.

Coordinates are millimetres in each robot's base frame: x forward, y left, z up. Everything here is a simulation of a
fictional cell (Pithampur EV battery-tray line); no real robot is moved.
"""
import math
import re
import time

from . import llm

# ----------------------------------------------------------------------------------------------- the cell

TCP_MAX_MM_S = 2000.0           # tool-centre-point speed at 100 % override
SHARED_ZONE_MM_S = 250.0        # reduced speed where a person may stand (ISO 10218-1 "reduced speed" convention)
SHOULDER_Z = 450.0              # height of J2 above the base flange
MAX_STEPS = 24

ROBOTS = {
    "RBT-701": {"role": "Machine tending", "task": "Loads raw tray frames into VMC-711 and unloads machined frames",
                "axes": 6, "payload_kg": 20, "reach_mm": 1810, "tool": "gripper", "tool_label": "two-finger servo gripper",
                "controller": "6-axis servo controller, ISO 10218 safety-rated monitored speed", "cycle_s": 42,
                "default": ["conveyor_in:pick:tray_frame", "vmc_door:place", "vmc_door:wait:6", "vmc_door:pick:tray_frame",
                            "inspection:place", "home"]},
    "RBT-702": {"role": "Spot welding (A)", "task": "Welds cross-members onto the battery tray: 48 spots per tray",
                "axes": 6, "payload_kg": 210, "reach_mm": 2650, "tool": "spot_gun", "tool_label": "servo spot-weld gun",
                "controller": "6-axis servo controller, weld timer, safety-rated monitored speed", "cycle_s": 150,
                "default": ["weld_station:weld:12", "fixture_1:weld:12", "fixture_2:weld:12", "weld_station:weld:12", "home"]},
    "RBT-703": {"role": "Spot welding (B)", "task": "Twin of RBT-702 on the other side of the fixture; can take its spots",
                "axes": 6, "payload_kg": 210, "reach_mm": 2650, "tool": "spot_gun", "tool_label": "servo spot-weld gun",
                "controller": "6-axis servo controller, weld timer, safety-rated monitored speed", "cycle_s": 150,
                "default": ["fixture_2:weld:12", "weld_station:weld:12", "fixture_1:weld:12", "home"]},
    "RBT-704": {"role": "Palletising", "task": "Stacks inspected trays on the outgoing pallet, guided by a camera",
                "axes": 4, "payload_kg": 50, "reach_mm": 2050, "tool": "vacuum", "tool_label": "vacuum gripper",
                "controller": "4-axis palletising controller with vision guidance", "cycle_s": 9,
                "default": ["inspection:pick:battery_tray", "pallet:place", "home"]},
}

# Named places in the cell. zone "shared" = a person may stand there (operator table, the inspection window).
STATIONS = {
    "home":          {"label": "Home position", "xyz": (650, 0, 1250), "zone": "cell", "what": "Safe parking pose, arm up and clear"},
    "conveyor_in":   {"label": "In-feed conveyor", "xyz": (950, -950, 760), "zone": "cell", "what": "Where raw tray frames arrive"},
    "fixture_1":     {"label": "Weld fixture 1", "xyz": (1350, -380, 820), "zone": "cell", "what": "Clamps the tray for the first weld set"},
    "fixture_2":     {"label": "Weld fixture 2", "xyz": (1350, 420, 820), "zone": "cell", "what": "Clamps the tray for the second weld set"},
    "weld_station":  {"label": "Weld station", "xyz": (1550, 0, 980), "zone": "cell", "what": "Main spot-weld position over the tray"},
    "vmc_door":      {"label": "VMC-711 door", "xyz": (-250, 1350, 1000), "zone": "cell", "what": "Loading door of the machining centre"},
    "inspection":    {"label": "Vision station VSN-721", "xyz": (-900, -1100, 900), "zone": "shared", "what": "Camera check; an inspector can stand here"},
    "operator_table": {"label": "Operator table", "xyz": (-650, -1450, 850), "zone": "shared", "what": "A person loads or takes parts by hand here"},
    "pallet":        {"label": "Out-going pallet", "xyz": (-1300, 600, 320), "zone": "cell", "what": "Finished trays are stacked here"},
    "scrap_bin":     {"label": "Scrap bin", "xyz": (250, -1500, 520), "zone": "cell", "what": "Rejected parts go here"},
    "rework_rack":   {"label": "Rework rack (far wall)", "xyz": (2600, -950, 900), "zone": "cell", "what": "Far wall rack; outside most robots' reach"},
}
HUMAN_ZONE = {"label": "Shared with people", "stations": [k for k, v in STATIONS.items() if v["zone"] == "shared"],
              "max_mm_s": SHARED_ZONE_MM_S,
              "why": "Where a person may stand, the robot must slow to a speed a person can react to (250 mm/s)."}

PARTS = {"tray_frame": {"label": "Raw tray frame", "kg": 14}, "battery_tray": {"label": "Finished battery tray", "kg": 31},
         "bracket": {"label": "Mounting bracket", "kg": 1.2}, "lid": {"label": "Tray lid", "kg": 6.5},
         "cell_module": {"label": "Battery cell module", "kg": 24}}

OPS = ("move", "pick", "place", "weld", "inspect", "wait", "home", "gripper")
OP_SECONDS = {"pick": 1.4, "place": 1.1, "inspect": 2.2, "gripper": 0.6, "move": 0.0, "home": 0.0}
WELD_SPOT_S = 0.9
TOOL_OPS = {"gripper": {"pick", "place", "gripper"}, "vacuum": {"pick", "place", "gripper"}, "spot_gun": {"weld"}}


def cell() -> dict:
    """Everything the web app needs to draw the cell and explain the rules."""
    return {"stations": {k: {**v, "xyz": list(v["xyz"])} for k, v in STATIONS.items()}, "parts": PARTS,
            "human_zone": HUMAN_ZONE, "tcp_max_mm_s": TCP_MAX_MM_S, "shoulder_z": SHOULDER_Z, "ops": list(OPS)}


def reach_of(robot_id: str, xyz) -> float:
    """Straight-line distance from the J2 shoulder to a point (what the arm has to stretch)."""
    x, y, z = xyz
    return math.sqrt(x * x + y * y + (z - SHOULDER_Z) ** 2)


# ----------------------------------------------------------------------------------------------- Gemini

SCHEMA = {
    "type": "object",
    "properties": {
        "understood_as": {"type": "string", "description": "One plain English sentence: what the robot will do"},
        "language": {"type": "string", "description": "Language the person used: en, hi or hinglish"},
        "steps": {"type": "array", "items": {"type": "object", "properties": {
            "op": {"type": "string", "enum": list(OPS)},
            "target": {"type": "string", "description": "a station id from the list, or unknown:<words> if none fits"},
            "part": {"type": "string", "description": "part id for pick, else empty"},
            "speed_pct": {"type": "number", "description": "speed override 5-100"},
            "seconds": {"type": "number", "description": "wait time for wait, or number of weld spots for weld"},
            "note": {"type": "string"}}, "required": ["op", "target"]}},
    },
    "required": ["understood_as", "steps"],
}

PROMPT = """You turn a factory worker's spoken instruction into a robot program. The worker may speak English, Hindi
(Devanagari) or Hinglish. Robot: {rid}, {role}; tool: {tool_label}; payload {payload} kg.
Stations (use ONLY these ids as target): {stations}
Parts (use ONLY these ids as part): {parts}
Operations: move (go to target), pick (take part at target), place (put the held part at target), weld (spot-weld at
target, seconds = number of spots), inspect (show the part to the camera at target), wait (seconds), home (target "home"),
gripper (open/close at target).
Rules: keep the worker's order; one step per action; default speed_pct 60 unless they say slow/dheere (30) or fast/jaldi
(85); if the worker names a place that is not in the list, use target "unknown:<their words>" (never guess a different
station); do not add safety steps yourself (the cell controller does that); end with home only if they ask.
Return JSON only, exactly this shape: {schema}
Instruction: "{text}"
"""


async def from_gemini(robot_id: str, text: str) -> tuple:
    r = ROBOTS[robot_id]
    import json
    prompt = PROMPT.format(rid=robot_id, role=r["role"], tool_label=r["tool_label"], payload=r["payload_kg"],
                           stations="; ".join(f"{k} = {v['label']}" for k, v in STATIONS.items()),
                           parts="; ".join(f"{k} = {v['label']} ({v['kg']} kg)" for k, v in PARTS.items()),
                           schema=json.dumps(SCHEMA), text=text.replace('"', "'"))
    res = await llm.chat([{"role": "user", "content": prompt}], role="agent", temperature=0.1, json_schema=SCHEMA)
    out = llm.parse_json(res.content)
    if not isinstance(out, dict) or not isinstance(out.get("steps"), list):
        raise llm.LLMError("model returned no steps")
    return out, res


# ----------------------------------------------------------------------------------------------- rules fallback

# Words people use for each station / action (English, Hindi, Hinglish). Order matters: longer phrases first.
SYN_STATIONS = [
    ("operator_table", r"operator|table|टेबल|मेज|haath|hath"), ("conveyor_in", r"conveyor|कन्वेयर|belt|बेल्ट|in-?feed"),
    ("fixture_1", r"fixture\s*(1|one|ek)|फिक्स्चर\s*(1|एक)|jig\s*1"), ("fixture_2", r"fixture\s*(2|two|do)|फिक्स्चर\s*(2|दो)|jig\s*2"),
    ("weld_station", r"weld\s*station|welding station|वेल्ड स्टेशन"), ("vmc_door", r"vmc|machine|मशीन|cnc"),
    ("inspection", r"inspect|inspection|camera|vision|जांच|जाँच|janch|jaanch|check"), ("pallet", r"pallet|पैलेट|stack"),
    ("scrap_bin", r"scrap|reject|कबाड़|kachra|bin"), ("rework_rack", r"rework|rack|far wall"), ("home", r"\bhome\b|होम|ghar|wapas|वापस"),
]
SYN_OPS = [("pick", r"pick|uthao|utha|उठा|lo\b|le lo|grab|take"), ("place", r"place|put|rakho|rakh|रख|drop|chhod|छोड़"),
           ("weld", r"weld|वेल्ड|joint"), ("inspect", r"inspect|check|jaanch|janch|जांच|जाँच|dikhao|show"),
           ("wait", r"wait|ruko|रुको|intezaar|pause"), ("home", r"\bhome\b|होम|wapas|वापस")]
SYN_PARTS = [("battery_tray", r"battery tray|finished|tayyar|तैयार"), ("tray_frame", r"tray|frame|ट्रे"), ("bracket", r"bracket|ब्रैकेट"),
             ("lid", r"lid|cover|ढक्कन"), ("cell_module", r"module|cell|मॉड्यूल")]


def from_rules(robot_id: str, text: str) -> dict:
    """A small keyword parser so the feature still works (clearly labelled) when no model answers."""
    clauses = [c.strip() for c in re.split(r",|;|\bthen\b|\bphir\b|फिर|\band\b|\baur\b|और|\.|\n", text, flags=re.I) if c.strip()]
    steps, holding = [], False
    for c in clauses:
        low = c.lower()
        st = next((k for k, pat in SYN_STATIONS if re.search(pat, low)), None)
        op = next((k for k, pat in SYN_OPS if re.search(pat, low)), None)
        part = next((k for k, pat in SYN_PARTS if re.search(pat, low)), "")
        speed = 30 if re.search(r"slow|dheere|धीरे|aaram", low) else 85 if re.search(r"fast|jaldi|जल्दी|tez", low) else 60
        if op == "home" or (st == "home" and op is None):
            steps.append({"op": "home", "target": "home", "speed_pct": speed})
            continue
        if op is None:
            op = "place" if holding and st else "move"
        if st is None:      # "weld 6 spots" after "go to the fixture" means: at the same place
            st = steps[-1]["target"] if steps and op in ("weld", "inspect", "pick", "place", "wait", "gripper") else "unknown:" + c[:30]
        n = re.search(r"(\d+)\s*(s|sec|second|seconds|sekand|spots?)?\b", low)
        seconds = float(n.group(1)) if n and op in ("wait", "weld") and not re.search(r"fixture", low) else (6.0 if op == "wait" else 12.0 if op == "weld" else 0)
        if op == "pick":
            holding = True
            part = part or ("tray_frame" if ROBOTS[robot_id]["tool"] != "vacuum" else "battery_tray")
        if op == "place":
            holding = False
        steps.append({"op": op, "target": st if op != "wait" else (steps[-1]["target"] if steps else "home"), "part": part if op == "pick" else "",
                      "speed_pct": speed, "seconds": seconds})
    words = {"pick": "pick up a part at", "place": "put it down at", "weld": "weld at", "inspect": "show it to the camera at", "move": "go to", "wait": "wait", "home": "return home"}
    said = ", then ".join(f"{words.get(s['op'], s['op'])} {STATIONS.get(s['target'], {}).get('label', s['target']) if s['op'] not in ('home', 'wait') else ''}".strip()
                         for s in steps)
    return {"understood_as": (said[:1].upper() + said[1:] + ".") if said else "Nothing recognisable.", "steps": steps}


def default_program(robot_id: str) -> list:
    """The robot's everyday cycle, used by the 3D view while idle."""
    out = []
    for spec in ROBOTS[robot_id]["default"]:
        bits = spec.split(":")
        if bits[0] == "home":
            out.append({"op": "home", "target": "home", "speed_pct": 70})
            continue
        st, op = bits[0], bits[1]
        step = {"op": op, "target": st, "speed_pct": 70}
        if op == "pick":
            step["part"] = bits[2]
        if op in ("wait", "weld"):
            step["seconds"] = float(bits[2])
        out.append(step)
    return validate(robot_id, out)["steps"]


# ----------------------------------------------------------------------------------------------- validator

def _num(v, default):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def validate(robot_id: str, raw_steps: list) -> dict:
    """Check a proposed program against the cell. Returns the cleaned steps, checks and cycle time.

    check.status: pass | fixed (changed automatically, said so) | fail (blocks approval)."""
    r = ROBOTS[robot_id]
    checks, steps = [], []
    fails = {"stations": [], "reach": [], "payload": [], "tool": [], "gripper": []}
    fixed_speed, holding, held_part = [], None, ""
    raw_steps = [s for s in (raw_steps or []) if isinstance(s, dict)]
    too_many = len(raw_steps) > MAX_STEPS
    for i, s in enumerate(raw_steps[:MAX_STEPS], start=1):
        op = str(s.get("op") or "move").lower().strip()
        op = op if op in OPS else "move"
        target = str(s.get("target") or ("home" if op == "home" else "")).strip()
        target = target.lower().replace(" ", "_") if not target.lower().startswith("unknown:") else target
        if op == "home":
            target = "home"
        speed = max(5.0, min(100.0, _num(s.get("speed_pct"), 60.0)))
        step = {"n": i, "op": op, "target": target, "part": "", "speed_pct": speed, "seconds": max(0.0, min(_num(s.get("seconds"), 0.0), 120.0)),
                "note": str(s.get("note") or "")[:120], "flags": []}
        st = STATIONS.get(target)
        if st is None:
            fails["stations"].append(f"step {i}: '{target.replace('unknown:', '')}'")
            step["flags"].append("unknown station")
            step["label"] = target.replace("unknown:", "").strip() or "?"
        else:
            step["label"], step["xyz"], step["zone"] = st["label"], list(st["xyz"]), st["zone"]
            d = reach_of(robot_id, st["xyz"])
            step["reach_mm"] = round(d)
            if d > r["reach_mm"]:
                fails["reach"].append(f"step {i}: {st['label']} is {d / 1000:.2f} m away, reach {r['reach_mm'] / 1000:.2f} m")
                step["flags"].append("out of reach")
            if st["zone"] == "shared" and speed / 100 * TCP_MAX_MM_S > SHARED_ZONE_MM_S:
                new = math.floor(SHARED_ZONE_MM_S / TCP_MAX_MM_S * 1000) / 10
                fixed_speed.append(f"step {i} ({st['label']}): {speed:.0f} % → {new:.1f} %")
                step["speed_pct"] = new
                step["flags"].append("slowed for people")
        if op in ("pick", "place", "weld", "gripper") and op not in TOOL_OPS[r["tool"]]:
            fails["tool"].append(f"step {i}: {op} needs a {'spot-weld gun' if op == 'weld' else 'gripper'}, {robot_id} has a {r['tool_label']}")
            step["flags"].append("wrong tool")
        if op == "pick":
            part = str(s.get("part") or "").strip().lower().replace(" ", "_") or "tray_frame"
            part = part if part in PARTS else "tray_frame"
            step["part"] = part
            kg = PARTS[part]["kg"]
            if holding:
                fails["gripper"].append(f"step {i}: picks {PARTS[part]['label']} while still holding {PARTS[held_part]['label']}")
                step["flags"].append("hands full")
            if kg > r["payload_kg"]:
                fails["payload"].append(f"step {i}: {PARTS[part]['label']} weighs {kg} kg, {robot_id} can lift {r['payload_kg']} kg")
                step["flags"].append("too heavy")
            holding, held_part = True, part
        elif op == "place":
            if not holding:
                fails["gripper"].append(f"step {i}: puts down a part it never picked up")
                step["flags"].append("nothing to place")
            else:
                step["part"] = held_part
            holding, held_part = False, ""
        elif op == "weld" and step["seconds"] <= 0:
            step["seconds"] = 12.0
        elif op == "wait" and step["seconds"] <= 0:
            step["seconds"] = 3.0
        steps.append(step)

    added_home = False
    if not steps or steps[-1]["op"] != "home":
        st = STATIONS["home"]
        steps.append({"n": len(steps) + 1, "op": "home", "target": "home", "part": "", "speed_pct": 60.0, "seconds": 0.0, "note": "added by the cell controller",
                      "flags": ["added"], "label": st["label"], "xyz": list(st["xyz"]), "zone": "cell", "reach_mm": round(reach_of(robot_id, st["xyz"]))})
        added_home = True

    def add(rule, label, status, detail):
        checks.append({"rule": rule, "label": label, "status": status, "ok": status != "fail", "detail": detail})

    add("steps", "Program length", "fail" if not raw_steps or too_many else "pass",
        "No steps understood." if not raw_steps else f"{len(raw_steps)} steps, more than the {MAX_STEPS} allowed." if too_many else f"{len(steps)} steps.")
    add("stations", "Only known places", "fail" if fails["stations"] else "pass",
        ("Unknown place: " + "; ".join(fails["stations"]) + ". Say one of the station names.") if fails["stations"] else "Every step goes to a named station of this cell.")
    add("reach", "Within reach", "fail" if fails["reach"] else "pass",
        "; ".join(fails["reach"]) if fails["reach"] else f"Every point is within the arm's {r['reach_mm'] / 1000:.2f} m reach.")
    add("tool", "Right tool for the job", "fail" if fails["tool"] else "pass",
        "; ".join(fails["tool"]) if fails["tool"] else f"Uses the {r['tool_label']} it carries.")
    add("payload", "Weight within payload", "fail" if fails["payload"] else "pass",
        "; ".join(fails["payload"]) if fails["payload"] else f"Every part is lighter than the {r['payload_kg']} kg rating.")
    add("gripper", "Pick before place", "fail" if fails["gripper"] or holding else "pass",
        "; ".join(fails["gripper"] + ([f"The program ends still holding {PARTS[held_part]['label']}."] if holding else []))
        if fails["gripper"] or holding else "Every part picked up is put down again.")
    add("people", "Slow where people work", "fixed" if fixed_speed else "pass",
        ("Speed lowered to 250 mm/s near people: " + "; ".join(fixed_speed)) if fixed_speed else "No fast moves in the area shared with people.")
    add("home", "Ends at home", "fixed" if added_home else "pass",
        "A return-to-home step was added at the end." if added_home else "Finishes in the safe home pose.")

    # cycle time: straight-line moves between points at the commanded speed, plus a fixed time per operation
    pos, total = STATIONS["home"]["xyz"], 0.0
    for s in steps:
        xyz = tuple(s["xyz"]) if s.get("xyz") else pos
        dist = math.dist(pos, xyz)
        v = max(1.0, s["speed_pct"] / 100 * TCP_MAX_MM_S)
        move_s = (dist / v + (0.35 if dist > 1 else 0)) if dist else 0.0
        op_s = WELD_SPOT_S * s["seconds"] if s["op"] == "weld" else s["seconds"] if s["op"] == "wait" else OP_SECONDS.get(s["op"], 0)
        s["move_s"], s["op_s"], s["dist_mm"] = round(move_s, 2), round(op_s, 2), round(dist)
        s["speed_mm_s"] = round(v)
        total += move_s + op_s
        pos = xyz
    ok = not any(c["status"] == "fail" for c in checks)
    return {"steps": steps, "checks": checks, "ok": ok, "cycle_s": round(total, 1)}


# Example instructions shown as one-click chips (per tool). The web app reads them from GET /api/robots, and they are
# warmed in the background once per process so a judge's first click answers at once.
EXAMPLES = {
    "gripper": [{"lang": "hi", "text": "conveyor se tray uthao, fixture 2 pe rakho, phir inspection bhejo"},
                {"lang": "en", "text": "Pick a bracket from the operator table, show it to the camera, then drop it in the scrap bin"},
                {"lang": "en", "text": "Pick the finished battery tray at the vision station and put it on the pallet", "note": "too heavy for this robot"}],
    "spot_gun": [{"lang": "en", "text": "Weld 8 spots at fixture 1 and 8 at fixture 2, slowly"},
                 {"lang": "hi", "text": "फिक्स्चर 1 पर 10 वेल्ड करो, फिर होम जाओ"},
                 {"lang": "en", "text": "Go to the rework rack and weld 6 spots", "note": "out of reach"}],
    "vacuum": [{"lang": "hi", "text": "inspection se finished tray uthao aur pallet pe rakho"},
               {"lang": "en", "text": "Take a lid from the operator table and stack it on the pallet, fast"},
               {"lang": "en", "text": "Put the tray on the pallet", "note": "nothing picked up"}],
}
_WARMED = False


async def warm():
    """Write the example programs once (RBT-702 first: the page opens on the robot that needs attention). Best effort."""
    global _WARMED
    if _WARMED or llm.provider() == "mock":
        return
    _WARMED = True
    # Only the robot the page opens on: the model budget is shared (about 30 calls a minute), so warm-up stays small.
    for rid, tool in (("RBT-702", "spot_gun"),):
        for ex in EXAMPLES[tool]:
            try:
                await build(rid, ex["text"])
            except Exception:       # noqa: BLE001 - warming is best effort
                pass


_CACHE: dict = {}          # (robot, instruction) -> (time, Gemini output, model): repeat demo clicks answer at once


async def build(robot_id: str, text: str) -> dict:
    """Gemini first (cached 6 h per robot + instruction); the keyword parser when no model answers (labelled)."""
    t = time.time()
    key = (robot_id, " ".join(text.lower().split()))
    hit = _CACHE.get(key)
    try:
        if hit and t - hit[0] < 6 * 3600:
            out, model, cached = hit[1], hit[2], True
        else:
            out, res = await from_gemini(robot_id, text)
            model, cached = res.model, False
            _CACHE[key] = (t, out, model)
            if len(_CACHE) > 300:
                _CACHE.pop(next(iter(_CACHE)))
        source, err = "gemini", ""
    except (llm.LLMError, ValueError, KeyError, TypeError) as e:
        out, source, model, err, cached = from_rules(robot_id, text), "rules", "rules engine", str(e)[:160], False
    v = validate(robot_id, out.get("steps") or [])
    return {"robot_id": robot_id, "instruction": text, "understood_as": str(out.get("understood_as") or "")[:300],
            "language": str(out.get("language") or "")[:12], "source": source, "model": model, "error": err, "cached": cached,
            "took_ms": int((time.time() - t) * 1000), **v}
