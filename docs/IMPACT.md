# Avirat impact case (BUILD 2036 · Frontier 04, Manufacturing Renaissance)

> Every external number has a source in [`research/03-build2036-numbers.md`](research/03-build2036-numbers.md).
> Plant numbers marked *simulated* come from Avirat's own plant simulator; nothing here is a customer result.
> The same model runs live and editable at **#/impact** in the app.

## 1. The problem, in rupees

India wants manufacturing at **25 % of GDP by 2035** (National Manufacturing Mission). MSMEs already make
**35.4 % of manufacturing output** and **48.58 % of exports**, and **8.7 crore** of them are registered on Udyam
(PIB, June 2026). The auto-component industry alone turned over **₹7.60 lakh crore in FY2025-26** (ACMA).

Yet a typical supplier runs on four screens that never talk: machines, the ERP, the maintenance register and a quality
sheet. The costly problems cross those lines: a worn spindle or robot reducer makes scrap, slows the line, wastes
energy and puts a customer order at risk, and nobody connects them until the line stops. Large plants lose about
**27 hours a month** to unplanned downtime (Siemens, 2024). For a small supplier the sharper pain is losing supplier
status on late deliveries and paying for express freight to save an order.

## 2. What Avirat saves one mid-size plant (default calculator, editable)

A 40-machine auto-component supplier with 6 robots, ₹4 crore monthly revenue, 27 h/month unplanned downtime at
₹48,000 per hour, 2.5 % scrap, a ₹25 lakh monthly energy bill and ₹3 lakh/month of expedited freight:

| Saving | How Avirat gets it | Assumption | Per year |
|---|---|---|---|
| Downtime avoided | Wear predicted days ahead; repair placed in an off-peak window with the spare already on site | 30 % of unplanned downtime (vendors report up to 50 %) | **₹46.7 lakh** (≈ 97 machine-hours) |
| Scrap avoided | Vision QC + linking scrap to the machine or robot causing it | 20 % of scrap (reports suggest AI inspection can halve defects) | **₹16.8 lakh** |
| Energy saved | kWh per good part, night-time compressor leaks, worn machines | 5 % of the energy bill (leaks alone can waste 20–30 % of compressed air) | **₹15.0 lakh** · **136 t CO2e** |
| Expedited freight avoided | Supply agent protects the order: spare transfers, re-routing, alternate suppliers | 40 % of express freight and penalties | **₹14.4 lakh** |
| **Total** | | | **≈ ₹92.9 lakh a year** (≈ 1.9 % of revenue) |

**Cost:** Growth tier ₹2,400 per machine or robot per month → ₹13.2 lakh a year for 46 assets, plus ₹6.9 lakh one-time
setup (retrofit sensors + edge gateway). **The setup pays back in about 1 month (setup ÷ monthly net saving); a whole
first year of Avirat, ₹20.1 lakh with setup, pays back in under 3 months. Savings ≈ 7× the subscription; net gain in
year 1 ≈ ₹72.7 lakh.**

## 3. Seen in the demo plant (simulated, live in the app)

- **VMC-204 (Pune):** spindle bearing wear → chatter-mark scrap at **4.3× its normal**, 25 % more kWh per good part;
  the plan repairs it off-peak and avoids about **32 machine-hours** of downtime in four days.
- **RBT-702 (Pithampur):** J2 reducer wear → path error → weld-offset scrap at **3.6× normal**, about **57 h** to trip;
  the Robotics agent moves weld points to its twin robot RBT-703 and slows RBT-702 until the reducer arrives.
- **CMP-901 (Pune):** a night-time air leak draws **11.4 kW extra** → about **$8.8k (≈ ₹7.7 lakh) a year**.
- **Rayong castings:** porosity traced to one supplier lot (AL-2210) and quarantined.

## 4. India-scale impact

- Pithampur alone has **120+ large and 450 MSME auto units** (Invest India): the first cluster we would serve.
- At the Growth tier, every **1,000 plants of this size ≈ ₹132 crore a year of subscription** and **≈ ₹929 crore a year
  of savings** for those plants, plus about **1.4 lakh t CO2e** avoided (our arithmetic on the default plant).
- India installed **9,120 industrial robots in 2024** (IFR, 6th largest market). Robots are arriving in MSMEs; their
  reducers wear like spindles do, and nobody in a 40-machine plant has a robot reliability engineer.

## 5. Business model and go-to-market

| Tier | Price | What it includes | Autonomy |
|---|---|---|---|
| Starter | ₹1,200 / machine / month | Watch, predictive maintenance, alerts, phone jobs | L0–L1 |
| **Growth** | **₹2,400 / machine / month** | + six-agent walk, Vision QC, supplier network, approvals, voice in Hindi/Marathi | L2–L3 |
| Fleet | ₹3,600 / machine / month | + robot fleet, multi-plant, autonomy within budget, on-prem edge, SSO | L3–L4 |

One-time setup ₹15,000 per machine (retrofit sensor kit + edge gateway); robots and AMRs are priced as machines.

**Go-to-market, cluster by cluster:** Pithampur–Indore and Pune–Chakan first (auto components, EV parts), then Chennai and
NCR. Channels: machine-tool dealers and robot integrators who already visit these plants, cluster associations, and
TiE mentors and charter members for OEM introductions (an OEM asking its tier-2 suppliers to join brings ten plants at
once). Land with one line and one problem (the machine that keeps stopping), expand plant-wide after the first payback.

## 6. Road to 2036 (L0–L4 live in a first form in the header dial; budget re-planning and L5 are roadmap)

| Year | Level | What the factory does on its own |
|---|---|---|
| 2026 (today, live) | **L2 Approve** | Agents find and link problems, test fixes on the twin; a named person approves every action |
| 2026 (live, opt-in) | **L3 Low-risk autonomy** | Slow-downs, weld-point rebalancing, sensor checks, part transfers and 100 % inspection run by policy and are audited |
| 2026 (live, opt-in) | **L4 first form** | Also fixes air leaks and quarantines a bad material lot by policy; lock-out repairs still need a person |
| 2028 | L3 at scale | Every cluster plant on L3; talk-to-program (live here on a simulated cell) drives real robot controllers after a simulator check |
| 2031 | **L4 Self-driving within budget** | The plant re-plans production, maintenance and suppliers inside a ₹ budget; people approve exceptions and lock-out work |
| 2036 | **L5 Lights-sparse factory** | Robots, cameras and agents run night shifts; people design, improve and decide |
