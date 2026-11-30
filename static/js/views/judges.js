// For judges (BUILD 2036): every phrase of the Frontier 04 brief mapped to what to click, what you will see and which
// Gemini capability does the work; a 3-minute guided path; what is simulated and what is real; submission links.
import { h } from "../core.js";

const BRIEF = [
  { phrase: "Smart factory intelligence", links: [["#/walk", "Agent walk"], ["#/", "Floor + 3D twin"]],
    see: "Six agents (Reliability, Quality, Supply, Energy, Flow, Robotics) check the plant at the same time, call real tools on live data, and a Lead links their findings into one plan. The twin can time-travel three days back or ahead.",
    gemini: "Gemini function calling over typed plant tools; the Lead writes plan cards through a schema", ico: "✦" },
  { phrase: "Industrial robotics", links: [["#/robots", "Robots"], ["#/machine/RBT-702", "RBT-702"]],
    see: "The Pithampur EV battery-tray line: four robot arms, two AMRs and a vision station. RBT-702's J2 reducer is wearing (vibration, current and path error rise, weld spots drift). Talk to program: say a task, Gemini writes the robot program, the simulator checks reach, payload and speed near people, a 3D arm runs it, a person approves.",
    gemini: "Gemini turns speech or text into a typed robot program; the Robotics agent re-balances weld points", ico: "⚙" },
  { phrase: "Computer-vision quality inspection", links: [["#/quality", "Vision QC"]],
    see: "Pick a part photo, upload one or use your camera: Gemini marks the defect with boxes and names the likely cause. The inline conveyor (VSN-721) inspects a stream of parts with pass/fail counts and links each defect to its machine.",
    gemini: "Gemini vision with box_2d output", ico: "◎" },
  { phrase: "Predictive maintenance", links: [["#/machine/VMC-204", "VMC-204"], ["#/machine/RBT-702", "RBT-702"]],
    see: "Health, vibration zones, time to trip with a range, anomaly score, spares by plant and the cost of waiting. A repair cannot be approved before its spare arrives; the technician gets lock-out steps on the phone and asks by voice in Hindi or Marathi.",
    gemini: "Classical maths for the forecast (wear curve + bootstrap, IsolationForest); Gemini explains, plans and answers by voice", ico: "⚕" },
  { phrase: "Next-generation supply chains", links: [["#/network", "Supply chain"], ["#/supply", "Orders and spares"]],
    see: "The supplier network on a map with a risk score per supplier and lane. Start a disruption drill (monsoon highway closure, a supplier lot failure, port congestion): orders at risk in rupees, then options (alternate supplier, re-route, air freight, inter-plant transfer) with cost, delay and CO2e.",
    gemini: "Gemini supply advisor over the computed options", ico: "⇄" },
  { phrase: "Working prototype", links: [["#/walk", "Run a live walk"], ["#/trust", "Audit log"]],
    see: "Everything on this site runs: start a walk and watch the tool calls stream; approve a card with your name and a work order appears; every step lands in the audit log.",
    gemini: "Live model badge in the header says which model answers (or that the labelled rules engine is used)", ico: "▶" },
  { phrase: "Architecture", links: [["#/trust", "Guardrails"]],
    see: "One FastAPI service: a plant simulator (a pure function of time), analytics, read-only DuckDB views, six agents and a Lead on Gemini, server-sent events to the browser. The architecture diagram is in the deck and the repository.",
    gemini: "Gemini on every agent, vision, voice and the tutor", ico: "◇" },
  { phrase: "Impact case", links: [["#/impact", "Impact"]],
    see: "An editable ROI calculator for a 40-machine MSME (≈ ₹93 lakh a year saved; on default assumptions the setup pays back in about a month and a full first year of Avirat in under three), India-scale numbers with sources, pricing, go-to-market and the road from L2 to a 2036 lights-sparse factory.",
    gemini: "", ico: "₹" },
];

const PATH = [
  ["#/", "Floor", "Pick Pithampur in the header. RBT-702 glows: its reducer is wearing. Tap it for the robot's health and time to trip."],
  ["#/walk", "Agent walk", "Start a walk. Six lanes stream real tool calls; in about 40 s the Lead links scrap ← wear and writes plan cards."],
  ["#/walk", "Approve", "Type your name and approve a card. A work order appears; with the dial at L3, low-risk cards approve themselves and say so."],
  ["#/robots", "Robots", "Talk to program: \"Pick the tray from the AMR, place it on fixture 2, then send it to the vision station.\" Watch the arm run the checked program."],
  ["#/quality", "Vision QC", "Press Use camera (or pick a sample). Boxes appear on the defect; the conveyor below keeps inspecting."],
  ["#/network", "Supply chain", "Start the monsoon drill. See which orders are at risk and compare the options."],
  ["#/impact", "Impact", "Change the numbers to your own plant; payback and savings update."],
];

export async function render(main) {
  const host = window.GEMBA_HOSTING || {};
  const links = [
    host.video_url || (host.video_id && host.brand === "avirat") ? ["▶ Demo video", host.video_url || `https://youtu.be/${host.video_id}`] : null,
    host.deck_url ? ["▤ Deck (PDF)", host.deck_url] : null,
    host.github && host.brand === "avirat" ? ["⌥ Source code", host.github] : null,
  ].filter(Boolean);

  const page = h("div", { class: "page judges" });
  page.append(h("section", { class: "jd-hero" },
    h("p", { class: "im-eyebrow" }, "BUILD 2036 · Frontier 04 · Manufacturing Renaissance"),
    h("h1", {}, "For judges: every word of the brief, one click each"),
    h("p", { class: "dim" }, "“Reimagine industrial production with smart factory intelligence, industrial robotics, computer-vision quality inspection, predictive maintenance, and next-generation supply chains.”"),
    links.length ? h("div", { class: "row wrap gap", style: "margin-top:12px" }, ...links.map(([l, u]) => h("a", { class: "btn small", href: u, target: "_blank", rel: "noopener" }, l))) : null));

  page.append(h("section", { class: "jd-grid" }, ...BRIEF.map((b) => h("article", { class: "jd-card" },
    h("div", { class: "jd-card-head" }, h("span", { class: "jd-ico", "aria-hidden": "true" }, b.ico), h("h2", {}, b.phrase)),
    h("p", { class: "small" }, b.see),
    b.gemini ? h("p", { class: "tiny dim jd-gem" }, h("b", {}, "Gemini: "), b.gemini) : h("p", { class: "tiny dim jd-gem" }, "Plain arithmetic you can check; every outside number has its source."),
    h("div", { class: "row wrap gap jd-links" }, ...b.links.map(([href, label]) => h("a", { class: "btn small", href }, `${label} →`)))))));

  page.append(h("section", { class: "panel jd-path" }, h("div", { class: "panel-head" }, h("h2", {}, "A 3-minute guided path"), h("span", { class: "chip right" }, "Works on a phone too")),
    h("ol", {}, ...PATH.map(([href, title, text], i) => h("li", {}, h("span", { class: "jd-step num" }, String(i + 1)),
      h("div", {}, h("a", { href }, h("b", {}, title)), h("p", { class: "small dim" }, text)))))));

  page.append(h("section", { class: "jd-honest" },
    h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "Real")),
      h("ul", { class: "small" },
        h("li", {}, "Gemini calls: agents, the Lead, vision boxes, robot programs, the supply advisor, voice answers and the tutor (the header badge shows the model)."),
        h("li", {}, "The simulator's physics, the analytics (wear forecasts, anomaly model, control charts, OEE) and every number on a plan card."),
        h("li", {}, "Guardrails: named approvals, parts before repairs, frozen sensors never send a crew, read-only SQL, robot safety checks, the audit log."),
        h("li", {}, "Your camera photo is inspected live and not stored."))),
    h("div", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "Simulated")),
      h("ul", { class: "small" },
        h("li", {}, "The company (Meridian Precision Components), its four plants, machines, robots, customers and suppliers are fictional."),
        h("li", {}, "Sensor data comes from the simulator, not a real plant; a phone can join as a live sensor (presenter ⏱ → Use a phone as a sensor)."),
        h("li", {}, "Sample part photos were generated by the team with a Gemini image model."),
        h("li", {}, "Autonomy L4 and L5 are roadmap; L2 and L3 run in this app."),
        h("li", {}, "Avirat builds on our own earlier prototypes, Nirantar and Gemba (Oct 2026); robotics, live vision, the supplier network, autonomy levels and the impact case are new for BUILD 2036.")))));
  main.append(page);
}
