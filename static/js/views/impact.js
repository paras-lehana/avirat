// Impact case (BUILD 2036): what Avirat saves one Indian MSME plant, an editable ROI calculator, the demo plant's own
// simulated numbers, India-scale impact with sources, the business model and the road to 2036.
// Calculator maths is in rupees (inputs are rupees); live plant numbers come from the API in US dollars and go through
// money() so they follow the app's currency setting.
import { api, h, money, num } from "../core.js";

// ------------------------------------------------------------------ sources (docs/research/03-build2036-numbers.md)
const SRC = {
  siemens: { label: "Siemens, True Cost of Downtime 2024", url: "https://assets.new.siemens.com/siemens/assets/api/uuid:1b43afb5-2d07-47f7-9eb7-893fe7d0bc59/TCOD-2024_original.pdf" },
  mckinsey: { label: "McKinsey, Digitally enabled reliability", url: "https://www.mckinsey.com/capabilities/operations/our-insights/digitally-enabled-reliability-beyond-predictive-maintenance" },
  doe: { label: "US DOE / Compressed Air Challenge, Fact Sheet 7", url: "https://www.compressedairchallenge.org/data/sites/1/media/library/factsheets2026/fact-sheet-7-compressed-air-system-leaks_updated2026.pdf" },
  cea: { label: "CEA CO2 Baseline Database v20", url: "https://cea.nic.in/wp-content/uploads/2021/03/User_Guide_Version_20.0.pdf" },
  pib: { label: "PIB backgrounder, Ministry of MSME, Jun 2026", url: "https://pib.gov.in/PressReleasePage.aspx?PRID=2278107" },
  nmm: { label: "PIB factsheet, National Manufacturing Mission", url: "https://www.pib.gov.in/FactsheetDetails.aspx?Id=149250" },
  acma: { label: "ACMA annual review FY26 (Autocar Pro)", url: "https://www.autocarpro.in/news/acma-indian-auto-component-industry-grows-127-percent-to-inr-76-lakh-crore-in-fy26-133454" },
  invest: { label: "Invest India, Madhya Pradesh automobile", url: "https://www.investindia.gov.in/state/madhya-pradesh/automobile-incentives" },
  ifr: { label: "IFR press release, 25 Sep 2025", url: "https://ifr.org/downloads/press_docs/2025-09-25-IFR_press_release_India_in_English.pdf" },
  ifrd: { label: "IFR World Robotics 2025, executive summary", url: "https://ifr.org/img/worldrobotics/Executive_Summary_WR_2025_Industrial_Robots.pdf" },
  oecd: { label: "OECD, India clean-energy roadmap (MSME chapter)", url: "https://oecd.org/en/publications/clean-energy-finance-and-investment-roadmap-of-india_21b6e411-en/full-report/component-6.html" },
};
const cite = (k) => h("a", { class: "cite", href: SRC[k].url, target: "_blank", rel: "noopener", title: SRC[k].label }, SRC[k].label);

// ------------------------------------------------------------------ rupees, Indian style (lakh / crore)
export function inr(v, digits) {
  if (v == null || !Number.isFinite(+v)) return "–";
  const sign = v < 0 ? "−" : "";
  const a = Math.abs(v);
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(digits ?? (a >= 1e9 ? 0 : 2))} crore`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(digits ?? 1)} lakh`;
  return `${sign}₹${Math.round(a).toLocaleString("en-IN")}`;
}

const TIERS = {
  starter: { name: "Starter", price: 1200, what: "Watch, predictive maintenance, alerts, phone jobs", lvl: "L0–L1" },
  growth: { name: "Growth", price: 2400, what: "+ six-agent walk, Vision QC, supplier network, approvals, voice in Hindi and Marathi", lvl: "L2–L3" },
  fleet: { name: "Fleet", price: 3600, what: "+ robot fleet, multi-plant, autonomy within budget, on-prem edge, SSO", lvl: "L3–L4" },
};
const SETUP_PER_ASSET = 15000;
const TARIFF = 8;            // ₹ per kWh, to turn the energy saving into kWh for CO2e
const GRID = 0.727;          // t CO2 per MWh (CEA v20, FY2023-24)

// Each input: [key, label, default, unit, step, note, source]
const PLANT = [
  ["machines", "Machines (CNC, presses, furnaces…)", 40, "", 1, "A tier-2 auto-component supplier"],
  ["robots", "Robots and AMRs", 6, "", 1, "Weld, tending, palletising"],
  ["revenue", "Monthly revenue", 40000000, "₹", 100000, "₹4 crore a month"],
  ["downtime", "Unplanned downtime", 27, "h / month", 1, "Average large plant: 27 h a month", "siemens"],
  ["perhour", "Contribution lost per downtime hour", 48000, "₹", 1000, "Our simulated Cylinder Head Line"],
  ["scrap", "Scrap rate today", 2.5, "%", 0.1, "Enter your own"],
  ["energy", "Energy bill", 2500000, "₹ / month", 50000, "≈ 3 GWh a year at ₹8/kWh"],
  ["freight", "Express freight and late-delivery penalties", 300000, "₹ / month", 10000, "Shipments rushed to save an order"],
];
const LEVERS = [
  ["d_down", "Unplanned downtime avoided", 30, "%", 1, "Vendors report up to 50 %; McKinsey: +5–15 % availability", "mckinsey"],
  ["d_scrap", "Scrap avoided", 20, "%", 1, "Half of what reports suggest for AI inspection"],
  ["d_energy", "Energy saved", 5, "%", 0.5, "Air leaks alone can waste 20–30 % of compressed air", "doe"],
  ["d_freight", "Express freight avoided", 40, "%", 1, "Fewer late orders when the plan protects the order"],
];
const PARTS = [
  { key: "down", label: "Downtime avoided", color: "var(--rel)" },
  { key: "scrap", label: "Scrap avoided", color: "var(--qual)" },
  { key: "energy", label: "Energy saved", color: "var(--ene)" },
  { key: "freight", label: "Freight avoided", color: "var(--sup)" },
];

function compute(v, tier) {
  const down = v.downtime * 12 * v.perhour * v.d_down / 100;
  const scrap = v.revenue * 12 * (v.scrap / 100) * 0.7 * v.d_scrap / 100;
  const energy = v.energy * 12 * v.d_energy / 100;
  const freight = v.freight * 12 * v.d_freight / 100;
  const total = down + scrap + energy + freight;
  const assets = Math.max(0, v.machines) + Math.max(0, v.robots);
  const sub = assets * TIERS[tier].price * 12;
  const setup = assets * SETUP_PER_ASSET;
  const monthlyNet = (total - sub) / 12;
  const payback = monthlyNet > 0 ? setup / monthlyNet : null;
  const kwh = energy / TARIFF;
  return { down, scrap, energy, freight, total, assets, sub, setup, payback, roi: sub ? total / sub : 0,
    co2t: kwh * GRID / 1000, hoursSaved: v.downtime * 12 * v.d_down / 100, shareOfRevenue: v.revenue ? total / (v.revenue * 12) : 0 };
}

// ------------------------------------------------------------------ render
export async function render(main) {
  const vals = Object.fromEntries([...PLANT, ...LEVERS].map((r) => [r[0], r[2]]));
  let tier = "growth";

  const page = h("div", { class: "page impact" });
  const heroNum = h("div", { class: "im-hero-num num" }, "–");
  const heroSub = h("p", { class: "im-hero-sub" });
  const heroKpis = h("div", { class: "im-hero-kpis" });
  page.append(h("section", { class: "im-hero" },
    h("div", { class: "im-hero-copy" },
      h("p", { class: "im-eyebrow" }, "Impact case · BUILD 2036 · Manufacturing Renaissance"),
      h("h1", {}, "What Avirat saves one Indian factory"),
      h("p", { class: "dim" }, "A 40-machine auto-component supplier with six robots, using conservative assumptions you can change below. Every outside number has its source next to it.")),
    h("div", { class: "im-hero-figure" }, h("span", { class: "im-hero-label" }, "Saved every year"), heroNum, heroSub, heroKpis)));

  // ---- calculator
  const inputsPlant = h("div", { class: "im-inputs" });
  const inputsLevers = h("div", { class: "im-inputs" });
  const tierRow = h("div", { class: "im-tiers", role: "radiogroup", "aria-label": "Price tier" });
  const out = h("div", { class: "im-out" });
  const field = (r) => {
    const [key, label, def, unit, step, note, src] = r;
    const id = `im-${key}`;
    const inp = h("input", { id, type: "number", inputmode: "decimal", min: 0, step, value: def, "aria-describedby": `${id}-n` });
    inp.addEventListener("input", () => { const x = parseFloat(inp.value); vals[key] = Number.isFinite(x) ? Math.max(0, x) : 0; update(); });
    const hint = h("span", { class: "im-hint" }, unit === "₹" || unit.startsWith("₹ ") ? inr(def) : "");
    if (unit === "₹" || unit.startsWith("₹ ")) inp.addEventListener("input", () => { hint.textContent = inr(vals[key]); });
    return h("div", { class: "im-field" },
      h("label", { for: id }, label),
      h("div", { class: "im-input-row" }, inp, unit.replace(/^₹\s?/, "") ? h("span", { class: "im-unit" }, unit.replace(/^₹\s?/, "")) : null, hint),
      h("p", { class: "im-note", id: `${id}-n` }, note, src ? [" · ", cite(src)] : null));
  };
  PLANT.forEach((r) => inputsPlant.append(field(r)));
  LEVERS.forEach((r) => inputsLevers.append(field(r)));
  for (const [k, t] of Object.entries(TIERS)) {
    const b = h("button", { class: "im-tier", role: "radio", "aria-checked": String(k === tier), onclick: () => {
      tier = k; tierRow.querySelectorAll(".im-tier").forEach((x) => x.setAttribute("aria-checked", String(x === b))); update();
    } }, h("b", {}, t.name), h("span", { class: "num" }, `${inr(t.price)} / machine / month`), h("span", { class: "tiny dim" }, `${t.lvl} · ${t.what}`));
    tierRow.append(b);
  }
  page.append(h("section", { class: "panel im-calc" },
    h("div", { class: "panel-head" }, h("h2", {}, "ROI calculator"), h("span", { class: "chip right" }, "Your numbers · nothing is sent anywhere")),
    h("div", { class: "im-calc-grid" },
      h("div", { class: "im-col" }, h("h3", {}, "Your plant"), inputsPlant),
      h("div", { class: "im-col" }, h("h3", {}, "What Avirat changes"), inputsLevers, h("h3", { style: "margin-top:14px" }, "Price"), tierRow,
        h("p", { class: "im-note" }, `One-time setup ${inr(SETUP_PER_ASSET)} per machine (retrofit vibration and current sensors, share of an edge gateway). Robots and AMRs are priced as machines.`)),
      h("div", { class: "im-col im-col-out" }, h("h3", {}, "Result"), out))));

  function update() {
    const r = compute(vals, tier);
    heroNum.textContent = inr(r.total);
    heroSub.textContent = `${(r.shareOfRevenue * 100).toFixed(1)} % of revenue, for ${inr(r.sub)} a year of Avirat (${TIERS[tier].name} tier)`;
    heroKpis.replaceChildren(
      kpi("Payback", r.payback == null ? "never" : `${r.payback < 1 ? "<1" : r.payback.toFixed(1)} months`),
      kpi("Savings ÷ subscription", `${r.roi.toFixed(1)}×`),
      kpi("CO2e avoided", `${num(r.co2t, 0)} t / yr`),
      kpi("Machine-hours back", `${num(r.hoursSaved, 0)} h / yr`));
    out.replaceChildren(
      stackBar(r),
      h("ul", { class: "im-legend" }, ...PARTS.map((p) => h("li", {}, h("i", { style: `background:${p.color}` }), h("span", {}, p.label), h("b", { class: "num" }, inr(r[p.key]))))),
      h("div", { class: "im-sum" },
        row("Savings a year", inr(r.total), "ok"),
        row(`Avirat subscription (${r.assets} assets)`, `− ${inr(r.sub)}`),
        row("Net gain, year 1 (after setup)", inr(r.total - r.sub - r.setup), r.total - r.sub - r.setup > 0 ? "ok" : "alarm"),
        row("One-time setup", inr(r.setup))),
      paybackChart(r),
      h("p", { class: "im-note" }, "Scrap is valued at 70 % of the part's price (material and machine time already spent). CO2e uses ₹8/kWh and India's grid factor 0.727 t/MWh · ", cite("cea")));
  }
  const kpi = (label, value) => h("div", { class: "im-kpi" }, h("span", {}, label), h("b", { class: "num" }, value));
  const row = (label, value, cls = "") => h("div", { class: `im-row ${cls}` }, h("span", {}, label), h("b", { class: "num" }, value));

  // ---- the demo plant, live and simulated
  const live = h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "Seen in the demo plant right now"),
    h("span", { class: "chip right" }, "Simulated plant · live")), h("div", { class: "panel-body" }, h("div", { class: "skeleton", style: "height:120px" })));
  page.append(live);

  // ---- India scale
  page.append(h("section", { class: "im-scale" },
    h("h2", {}, "Why this matters for India"),
    h("div", { class: "im-stats" },
      stat("8.7 crore", "MSMEs registered on Udyam (June 2026)", "pib"),
      stat("35.4 %", "of manufacturing output comes from MSMEs; 48.58 % of exports", "pib"),
      stat("25 % of GDP", "manufacturing target for 2035, National Manufacturing Mission", "nmm"),
      stat("₹7.6 lakh crore", "auto-component industry turnover, FY2025-26", "acma"),
      stat("120 + 450", "large + MSME auto units in Pithampur, next to Indore", "invest"),
      stat("9,120", "industrial robots installed in India in 2024, 6th in the world", "ifr"),
      stat("27 h / month", "unplanned downtime in an average large plant", "siemens"),
      stat("≈ 25 %", "of Indian industry's energy is used by MSMEs (about 50 Mtoe a year)", "oecd")),
    scaleLine()));

  // ---- business model + go-to-market
  page.append(h("section", { class: "im-biz" },
    h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "Business model")),
      h("div", { class: "panel-body grid", style: "gap:10px" },
        ...Object.values(TIERS).map((t) => h("div", { class: `im-plan ${t.name === "Growth" ? "featured" : ""}` },
          h("div", { class: "row gap" }, h("b", {}, t.name), h("span", { class: "chip" }, t.lvl), h("span", { class: "num right" }, `${inr(t.price)} / machine / month`)),
          h("p", { class: "small dim" }, t.what))),
        h("p", { class: "im-note" }, "Land with one line and one problem (the machine that keeps stopping); expand plant-wide after the first payback. Gross margin stays high because the plant simulator, analytics and agents share one small container per plant."))),
    h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "Go-to-market, cluster by cluster")),
      h("div", { class: "panel-body" },
        h("ol", { class: "im-gtm" },
          h("li", {}, h("b", {}, "Pithampur–Indore"), h("span", {}, "EV and auto components; 450 MSME auto units; our robotic demo line lives here")),
          h("li", {}, h("b", {}, "Pune–Chakan"), h("span", {}, "India's machining belt; the demo company's first two plants")),
          h("li", {}, h("b", {}, "Chennai"), h("span", {}, "Auto, EV and electronics exporters")),
          h("li", {}, h("b", {}, "NCR"), h("span", {}, "Two-wheeler and tractor supply chains"))),
        h("p", { class: "small", style: "margin-top:10px" }, h("b", {}, "Channels: "), "machine-tool dealers and robot integrators who already visit these plants; cluster associations; OEMs asking their tier-2 suppliers to join (ten plants at once); TiE charter members for introductions and the first pilots.")))));

  // ---- road to 2036
  const ROAD = [
    ["2026", "L2", "Approve", "Agents find and link problems and test fixes on the twin; a named person approves every action.", "live"],
    ["2026", "L3", "Low-risk autonomy", "Slow-downs, weld-point rebalancing, sensor checks, part transfers and 100 % inspection run by policy, all audited.", "live"],
    ["2026", "L4", "First form", "Also fixes air leaks and quarantines a bad material lot by policy; lock-out repairs still wait for a person.", "live"],
    ["2028", "L3+", "Talk to real robots", "Every cluster plant on L3; talk-to-program (live here on a simulated cell) drives real robot controllers after a simulator check.", "road"],
    ["2031", "L4", "Self-driving within budget", "The plant re-plans production, maintenance and suppliers inside a rupee budget; people approve exceptions and lock-out work.", "road"],
    ["2036", "L5", "Lights-sparse factory", "Robots, cameras and agents run the night shift; people design, improve and decide.", "road"],
  ];
  page.append(h("section", { class: "panel im-road" }, h("div", { class: "panel-head" }, h("h2", {}, "Road to 2036"), h("span", { class: "chip right" }, "L0–L4 are live in a first form (header dial); budget-based re-planning and L5 are our roadmap")),
    h("ol", { class: "im-road-list" }, ...ROAD.map(([y, l, name, what, st]) => h("li", { class: st },
      h("span", { class: "im-road-year num" }, y), h("span", { class: "im-road-lvl" }, l), h("b", {}, name), h("p", { class: "small dim" }, what),
      h("span", { class: `status ${st === "live" ? "st-ok" : "st-idle"}` }, st === "live" ? "Live now" : "Roadmap"))))));

  page.append(h("p", { class: "im-foot tiny dim" }, "Sources and every assumption: docs/IMPACT.md and docs/research/03-build2036-numbers.md in the repository. Plant figures are from Avirat's simulator, not from a customer."));
  main.append(page);
  update();

  // live numbers (each call may fail on its own; the page stays useful)
  const [lines, quality, energy] = await Promise.all([api.get("/api/lines").catch(() => null), api.get("/api/quality").catch(() => null), api.get("/api/energy").catch(() => null)]);
  const cards = [];
  const sm = (id) => quality?.scrap?.machines?.find((m) => m.machine_id === id);
  const en = (id) => energy?.machines?.find((m) => m.machine_id === id);
  const v204 = sm("VMC-204"), r702 = sm("RBT-702"), leak = energy?.compressors?.slice().sort((a, b) => b.extra_kw - a.extra_kw)[0];
  if (v204) cards.push(liveCard("VMC-204 · Pune", `${v204.times_baseline}× normal scrap`, `Chatter marks from a worn spindle bearing; ${en("VMC-204") ? `${en("VMC-204").kwh_per_good_change_pct} % more kWh per good part` : "more energy per part"}; scrap cost ${money(v204.scrap_cost_24h_usd)} in 24 h.`, "#/machine/VMC-204", "alarm"));
  if (r702) cards.push(liveCard("RBT-702 · Pithampur", `${r702.times_baseline}× normal scrap`, `Weld spots land off target as the J2 reducer wears; scrap cost ${money(r702.scrap_cost_24h_usd)} in 24 h. The Robotics agent moves weld points to RBT-703.`, "#/machine/RBT-702", "alarm"));
  if (leak && leak.extra_kw > 0) cards.push(liveCard(`${leak.machine_id} · compressor`, `${num(leak.extra_kw, 1)} kW extra at night`, `An air leak: about ${money(leak.extra_cost_per_year)} a year and ${num(leak.co2e_kg_per_day * 365 / 1000, 0)} t CO2e a year.`, `#/machine/${leak.machine_id}`, "watch"));
  const oeeRows = (lines || []).filter((l) => l.oee != null);
  const body = live.querySelector(".panel-body");
  body.replaceChildren(
    cards.length ? h("div", { class: "im-live-cards" }, ...cards) : h("p", { class: "dim" }, "Live numbers are not available right now."),
    oeeRows.length ? h("div", { class: "im-oee" }, h("h3", {}, "OEE by line (last 24 h)"),
      h("div", { class: "im-oee-bars" }, ...oeeRows.map((l) => h("a", { class: "im-oee-row", href: `#/` },
        h("span", { class: "small" }, `${l.name} `, h("span", { class: "faint" }, l.plant)),
        h("span", { class: "im-oee-track" }, h("i", { style: `width:${Math.round(l.oee * 100)}%` })),
        h("b", { class: "num small" }, `${Math.round(l.oee * 100)} %`))))) : "",
    h("p", { class: "im-note" }, "OEE = availability × performance × quality. These lines are simulated; open the Floor to see why each one loses time."));
}

function liveCard(title, big, text, href, st) {
  return h("a", { class: `im-live st-${st}`, href }, h("span", { class: "small dim" }, title), h("b", { class: "num" }, big), h("p", { class: "small" }, text), h("span", { class: "tiny im-open" }, "Open →"));
}
function stat(big, text, src) {
  return h("div", { class: "im-stat" }, h("b", {}, big), h("p", { class: "small" }, text), cite(src));
}
function scaleLine() {
  const r = compute(Object.fromEntries([...PLANT, ...LEVERS].map((x) => [x[0], x[2]])), "growth");
  return h("div", { class: "im-scale-line" },
    h("p", {}, "Every ", h("b", {}, "1,000 plants"), " of the default size on the Growth tier ≈ ",
      h("b", { class: "num" }, inr(r.sub * 1000, 0)), " a year of subscription for Avirat, ",
      h("b", { class: "num" }, inr(r.total * 1000, 0)), " a year saved by those plants and about ",
      h("b", { class: "num" }, `${num(r.co2t * 1000 / 1e5, 1)} lakh t`), " of CO2e avoided."),
    h("p", { class: "tiny dim" }, "Our arithmetic on the default plant above, not a forecast."));
}

// Stacked horizontal bar: savings by source, with the subscription marked underneath.
function stackBar(r) {
  const W = innerWidth < 760 ? 380 : 600, H = 74, total = Math.max(r.total, r.sub, 1);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "im-stack");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Savings ${inr(r.total)} a year against a subscription of ${inr(r.sub)}`);
  let x = 0;
  let inner = "";
  for (const p of PARTS) {
    const w = (r[p.key] / total) * W;
    if (w > 0.5) inner += `<rect x="${x.toFixed(1)}" y="4" width="${Math.max(0, w - 2).toFixed(1)}" height="30" rx="5" fill="${p.color}"><title>${p.label}: ${inr(r[p.key])}</title></rect>`;
    x += w;
  }
  const sw = (r.sub / total) * W;
  inner += `<rect x="0" y="44" width="${Math.max(2, sw).toFixed(1)}" height="14" rx="4" fill="var(--text-faint)" opacity=".7"><title>Avirat subscription: ${inr(r.sub)}</title></rect>`;
  inner += `<text x="${Math.min(W - 4, sw + 8).toFixed(1)}" y="55" fill="var(--text-dim)" font-size="12" ${sw + 8 > W - 120 ? 'text-anchor="end"' : ""}>Avirat costs ${inr(r.sub)}</text>`;
  svg.innerHTML = inner;
  return svg;
}

// Cumulative cash over 12 months: starts at minus the setup cost, climbs by the monthly net saving.
function paybackChart(r) {
  const W = innerWidth < 760 ? 380 : 600, H = innerWidth < 760 ? 170 : 150, P = { l: 8, r: 8, t: 14, b: 22 };
  const net = (r.total - r.sub) / 12;
  const pts = Array.from({ length: 13 }, (_, m) => -r.setup + net * m);
  const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = hi - lo || 1;
  const X = (m) => P.l + (m / 12) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - lo) / span) * (H - P.t - P.b);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "im-payback");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", r.payback == null ? "Avirat does not pay back with these numbers" : `Cumulative cash turns positive after ${r.payback.toFixed(1)} months`);
  const path = pts.map((v, m) => `${m ? "L" : "M"}${X(m).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const area = `${path} L${X(12).toFixed(1)},${Y(0).toFixed(1)} L${X(0).toFixed(1)},${Y(0).toFixed(1)} Z`;
  let s = `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="var(--border-2)" stroke-dasharray="4 4"/>`;
  s += `<path d="${area}" fill="var(--ok)" opacity=".12"/><path d="${path}" fill="none" stroke="var(--ok)" stroke-width="2.5" stroke-linejoin="round"/>`;
  for (const m of W < 500 ? [0, 6, 12] : [0, 3, 6, 9, 12]) s += `<text x="${X(m).toFixed(1)}" y="${H - 5}" font-size="11" fill="var(--text-faint)" text-anchor="${m === 0 ? "start" : m === 12 ? "end" : "middle"}">${m === 0 ? "start" : `month ${m}`}</text>`;
  if (r.payback != null && r.payback <= 12) {
    const px = X(r.payback);
    s += `<circle cx="${px.toFixed(1)}" cy="${Y(0).toFixed(1)}" r="5" fill="var(--ok)"/><text x="${Math.min(W - 130, px + 8).toFixed(1)}" y="${(Y(0) - 8).toFixed(1)}" font-size="12" fill="var(--text)">paid back · month ${r.payback.toFixed(1)}</text>`;
  }
  s += `<text x="${W - P.r}" y="${Math.max(12, Y(pts[12]) - 6).toFixed(1)}" font-size="12" fill="var(--text-dim)" text-anchor="end">${inr(pts[12])} by month 12</text>`;
  svg.innerHTML = s;
  return h("figure", { class: "im-fig" }, svg, h("figcaption", { class: "tiny dim" }, "Cumulative cash in year 1: setup first, then monthly savings minus the subscription."));
}
