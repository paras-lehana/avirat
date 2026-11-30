# Avirat (अविरत): the factory that never stops

> **BUILD 2036** · TiE Global Summit 2026 hackathon · **Frontier 04: Manufacturing Renaissance** · team **Aidhunik Labs**.
> All data is synthetic; the company, plants, customers and suppliers are fictional.

**Live prototype (no login): https://avirat.aidhunik.com** · For judges, every part of the brief one click each:
**https://avirat.aidhunik.com/#/judges** · Deck: [`/deck`](https://avirat.aidhunik.com/deck) ·
Impact case: [`docs/IMPACT.md`](docs/IMPACT.md) and [`/#/impact`](https://avirat.aidhunik.com/#/impact)

Indian factories run on screens that never talk to each other: machines, robots, the quality sheet, the ERP and the
supplier's phone calls. The expensive problems cross those lines. A worn robot joint puts welds off target, the weld
scrap eats the EV order's margin, the order goes late, and nobody connects them until the line stops.

**Avirat sends six Gemini agents through the plant at the same time**: Reliability (predictive maintenance), Quality
(computer vision), Supply (supply chain), Energy, Flow (smart factory) and **Robotics**. They use real tools on live
plant data, a Lead agent links what they find, tests every option on a digital twin, and hands a person **one plan with
the cost of doing nothing next to the cost of acting**. How much Avirat may do on its own is set on an **autonomy dial**,
from L0 (dashboards) to L4 (self-driving within guardrails). Repairs that need lock-out always wait for a named person.

## The brief, word by word

| Manufacturing Renaissance asks for | Avirat | Try it |
|---|---|---|
| **smart factory intelligence** | 6 agents + Lead with function calling over 20+ typed tools; Avirat Watch reacts to new signals by itself; 3D digital twin of four plants with time travel (3 days back, 3 ahead, with or without the plan); autonomy dial L0–L4 | [Agent walk](https://avirat.aidhunik.com/#/walk), header **L2** button |
| **industrial robotics** | Pithampur robotic EV battery-tray line: 4 robot arms, 2 AMRs, a vision station. Robot health from J2 reducer vibration, motor current and path accuracy; weld-point rebalancing between twin robots; **talk to program**: say a task in Hindi or English, Gemini writes a robot program, a deterministic checker verifies reach, payload, gripper logic and speed near people, a 3D arm plays it, a person approves | [Robots](https://avirat.aidhunik.com/#/robots) |
| **computer-vision quality inspection** | Gemini vision returns defect class, boxes and likely cause on part photos, a live camera, and an inline conveyor at vision station VSN-721; defects link to the machine or robot that made them | [Vision QC](https://avirat.aidhunik.com/#/quality) |
| **predictive maintenance** | Wear-curve time-to-trip with a bootstrap range, IsolationForest anomaly score, ISO-style vibration zones, "what does waiting cost?", a repair never starts before its spare part arrives, technician jobs with lock-out first and voice help in Hindi / Marathi | [VMC-204](https://avirat.aidhunik.com/#/machine/VMC-204), [RBT-702](https://avirat.aidhunik.com/#/machine/RBT-702) |
| **next-generation supply chains** | Multi-tier supplier network on a map with risk scores; disruption drills (monsoon highway closure, supplier stock-out, lot failure, port congestion, export restriction) → orders at risk in ₹ → options with cost, delay and CO2e → Gemini supply advisor → approval | [Supply chain](https://avirat.aidhunik.com/#/network) |

## What a judge sees in three minutes

1. **Floor → Pithampur:** weld robot RBT-702 glows red; its J2 reducer will trip in about 2–3 days (range shown).
2. **Agent walk:** six lanes stream real tool calls (a live run on 30 Nov: 42 tool calls, 0 fallbacks); the Lead links
   RBT-702's wear → off-target welds → the EV battery-tray order for an Indore customer, and VMC-204's spindle → chatter
   scrap → a Pune order. Cards show do-nothing vs act, computed by the simulator, not written by the model.
3. **Autonomy L3:** with your name, the policy approves the low-risk cards (slow the robot, move the reducer from Pune)
   by itself; the reducer swap waits for a person and cannot start before the part arrives.
4. **Robots → talk to program**, **Vision QC → camera**, **Supply chain → monsoon drill**, **Impact → ROI**.

## Guardrails

Agents propose, people approve (with a name, recorded) · autonomy levels hand over only named low-risk actions, and
lock-out repairs never · numbers come from tools and the simulator, not the model · a frozen sensor never sends a repair
crew · repairs wait for the spare part · robot programs pass a deterministic safety check before anyone can approve
them · read-only SQL · non-Gemini model replies are rejected · every step is in the audit log (Trust).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Floor + 3D twin · Agent walk · Robots · Vision QC · Supply chain · Energy · Ask · Work · Impact · Trust]
  end
  subgraph Server[Avirat service: one FastAPI container]
    SIM[Plant simulator<br/>4 plants · 40 machines and robots · orders · stock]
    AN[Analytics<br/>health · time to trip · anomaly · SPC · OEE · energy]
    NET[Supplier network<br/>risk · disruption drills · options]
    DB[(DuckDB views<br/>read-only)]
    AG[Agent walk<br/>6 agents + Lead]
    RP[Robot programs<br/>Gemini → safety checker]
    AUT[Autonomy policy<br/>L0–L4]
    ST[Cards · work orders · audit]
  end
  GEM[Gemini<br/>agents · Lead · vision · voice · robot programs · advisor]
  EDGE[Edge: MTConnect / phone sensors] --> SIM
  UI -- SSE ticks and agent events --> Server
  SIM --> AN --> AG
  SIM --> DB --> AG
  NET --> AG
  AG <--> GEM
  RP <--> GEM
  AG --> ST
  AUT --> ST
  UI -- approve with a name --> ST --> SIM
```

The simulator stands in for the plant connectivity layer (PLC / historian / MTConnect, ERP, CMMS); the same tools would
read a real historian, an ERP export or a data warehouse. The container is Cloud Run-ready; the prototype runs on our
own server behind Traefik, with Gemini through our model gateway.

## Built on our earlier work (disclosed)

Avirat is the third prototype on the same problem: **Nirantar** (Snowflake CoCo hackathon, Oct 2026: predictive
maintenance and work orders on Snowflake) → **Gemba** (AI Builder Cup, Oct 2026: five Gemini agents, digital twin,
vision, voice) → **Avirat** (this entry). New for BUILD 2036: the Pithampur robotic line and the Robotics agent, robot
talk-to-program with a safety checker, weld-point rebalancing, the supplier network with disruption drills, live camera
and inline conveyor inspection, the autonomy dial, the impact case with an ROI calculator, rupee pricing, the judges
page, and the deck.

## Run it

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
GEMBA_LLM=mock .venv/bin/uvicorn app.main:app --port 8411        # rules engine, no model (labelled)
GEMINI_API_KEY=... .venv/bin/uvicorn app.main:app --port 8411    # Gemini API
.venv/bin/python -m pytest -q
```

Presenter controls (⏱ in the header) move the plant clock, run at 10× or 60×, inject faults and reset the story.

## Repository map

| Path | What |
|---|---|
| `app/sim/` | Plant catalog (4 plants, robots, AMRs), physics-style simulator, ERP and maintenance records, supplier network |
| `app/analytics/` | Condition, anomaly, quality, energy, OEE, snapshot, what-if |
| `app/agents/` | Gemini client, tools, agent walk, Watch, Ask, vision, voice |
| `app/routes/` | Robots, network, autonomy, cards, machine extras, tutor, edge / MTConnect |
| `app/store/` | Sessions, work orders, autonomy policy, rate limits |
| `static/` | The web app (ES modules, Three.js, SVG charts; no build step) |
| `docs/` | Brief, plan, impact case, research, deck sources |
| `tests/` | Unit and API tests; `tests/browser/routes.py` browser sweep |

Credits: map outline from Natural Earth 1:10m admin-0, India point of view (public domain). CO2e factors per tonne-km
from UK DESNZ/DEFRA 2023 conversion factors (rounded). Sample part photos generated by the team with a Gemini image model.
