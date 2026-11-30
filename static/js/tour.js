// First-visit welcome and an eight-step guided tour (judges have three minutes; every step says what to press).
import { h, $ } from "./core.js";

const STEPS = [
  { href: "#/", text: "The plant floor of a simulated maker of auto and EV parts. You start at Pithampur (near Indore), a robotic EV battery-tray line: weld robot RBT-702 glows red because its shoulder gearbox is wearing. Drag Time travel to +72 h and pick “If we do nothing” to see it stop. Pune's VMC-204 tells the same story for a machining centre." },
  { href: "#/walk?start=1", text: "The agent walk: six Gemini agents (maintenance, vision quality, supply chain, energy, flow, robotics) investigate at the same time with real tools; the Lead links what they found into one plan. It takes about two minutes; watch the lanes fill." },
  { href: "#/walk", text: "Each card compares doing nothing with acting, computed by the plant simulator, not guessed. Type your name and approve a card; work orders follow." },
  { href: "#/robots", text: "Industrial robotics at Pithampur: weld robot RBT-702's J2 reducer is wearing, so welds drift off target. Rebalance its weld points to its twin, or tell a robot a new task in Hindi or English and watch Gemini write a program the safety checker verifies." },
  { href: "#/quality", text: "Computer-vision quality: Gemini vision boxes defects on part photos, from your camera, or on the inline conveyor at the vision station." },
  { href: "#/network", text: "Next-generation supply chain: suppliers, lanes and risk on one map. Start a disruption drill (a monsoon highway closure) and compare re-routing options in rupees, days and CO2e." },
  { href: "#/impact", text: "The impact case: what Avirat saves one Indian MSME plant a year, with every assumption editable and sourced, and the road from today's L2 to a 2036 self-driving factory." },
  { href: "#/", text: "Last: the L2 button (top right) is the autonomy dial. Set L3 with your name and the policy approves low-risk cards by itself; repairs always wait for a person. ⏱ injects faults for Avirat Watch." },
];
const KEY = "gemba-tour";
const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };

let bar = null;
const MIN = "gemba-tour-min";      // minimised like a call's side panel: the tour waits, nothing is lost (tester 30 Nov)
function draw() {
  const i = +(get(KEY) ?? -1);
  bar?.remove(); bar = null;
  if (i < 0 || i >= STEPS.length) return;
  const st = STEPS[i];
  if (get(MIN) === "1") {
    bar = h("button", { class: "tour-pill", type: "button", "aria-label": `Open the guided tour, step ${i + 1} of ${STEPS.length}`,
      onclick: () => { set(MIN, null); draw(); } },
      h("span", { class: "tour-pill-dot", "aria-hidden": "true" }), `Tour · step ${i + 1} of ${STEPS.length}`, h("span", { "aria-hidden": "true" }, " ▴"));
    document.body.append(bar);
    return;
  }
  bar = h("aside", { class: "tour", role: "dialog", "aria-label": "Guided tour" },
    h("div", { class: "row gap" }, h("b", {}, `Tour · step ${i + 1} of ${STEPS.length}`),
      h("div", { class: "tour-dots", "aria-hidden": "true" }, ...STEPS.map((_, j) => h("i", { class: j <= i ? "on" : "" }))),
      h("button", { class: "icon-btn right", "aria-label": "Minimise the tour", title: "Minimise (the tour stays here)", onclick: () => { set(MIN, "1"); draw(); } }, "▁")),
    h("p", {}, st.text),
    h("div", { class: "row gap" },
      i > 0 ? h("button", { class: "btn small", onclick: () => go(i - 1) }, "← Back") : null,
      h("button", { class: "btn small primary right", onclick: () => (i + 1 < STEPS.length ? go(i + 1) : (set(KEY, null), set(MIN, null), draw())) }, i + 1 < STEPS.length ? "Next →" : "Finish")));
  document.body.append(bar);
}
function go(i) {
  set(KEY, String(i));
  const target = STEPS[i].href;
  if (location.hash !== target) location.hash = target;
  draw();
}
export function startTour() { set(MIN, null); go(0); }

export function welcome() {
  if (get("gemba-welcomed")) { draw(); return; }
  const dlg = h("dialog", { class: "sheet", "aria-labelledby": "welcome-title" },
    h("h2", { id: "welcome-title" }, "Avirat (अविरत): the factory that never stops"),
    h("ol", { class: "welcome-list" },
      h("li", {}, "A simulated maker of auto and EV parts with plants in Pune, Chakan, Pithampur (near Indore) and Rayong, with a robotic EV battery-tray line. All data is synthetic."),
      h("li", {}, "Six Gemini agents watch machines, robots, vision cameras and suppliers at once, link problems across departments (a worn robot → off-target welds → a late EV order) and test every fix on a digital twin."),
      h("li", {}, "You decide how much Avirat may do on its own (autonomy L0 to L4). Repairs always wait for a named person.")),
    h("p", { class: "small dim" }, "Built for BUILD 2036 (TiE Global Summit 2026), Frontier 04: Manufacturing Renaissance."),
    h("div", { class: "row gap wrap", style: "margin-top:14px" },
      h("button", { class: "btn primary", onclick: () => { set("gemba-welcomed", "1"); dlg.close(); startTour(); } }, "Start the 3-minute tour"),
      h("button", { class: "btn", onclick: () => { set("gemba-welcomed", "1"); dlg.close(); } }, "Explore on my own")));
  dlg.addEventListener("cancel", () => set("gemba-welcomed", "1"));
  document.body.append(dlg);
  dlg.showModal();
}
export function refreshTour() { draw(); }
