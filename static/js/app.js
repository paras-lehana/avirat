// App shell: hash router, live plant stream, header (clock, plant switch, model badge, theme), presenter controls.
import { api, store, h, $, localTime, toast, stream, rememberedName, rememberName } from "./core.js";
import { welcome, refreshTour, startTour } from "./tour.js";

const ROUTES = {
  "": () => import("./views/floor.js"), walk: () => import("./views/walk.js"), ask: () => import("./views/ask.js"),
  quality: () => import("./views/quality.js"), energy: () => import("./views/energy.js"), supply: () => import("./views/supply.js"),
  work: () => import("./views/work.js"), job: () => import("./views/job.js"), machine: () => import("./views/machine.js"),
  trust: () => import("./views/trust.js"), card: () => import("./views/card.js"), learn: () => import("./views/learn.js"),
  cad: () => import("./views/cad.js"), robots: () => import("./views/robots.js"), network: () => import("./views/network.js"),
  impact: () => import("./views/impact.js"), judges: () => import("./views/judges.js"),
};
const NAV = { "": "floor", machine: "floor", job: "work", card: "walk", cad: "floor", supply: "network" };
let cleanup = null;
let renderSeq = 0;

async function route() {
  const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const [name = "", ...params] = path.split("/").map(decodeURIComponent);
  const key = ROUTES[name] ? name : "";
  document.querySelectorAll(".rail a").forEach((a) => a.toggleAttribute("aria-current", a.dataset.route === (NAV[key] ?? key)));
  document.querySelectorAll(".rail a[aria-current]").forEach((a) => a.setAttribute("aria-current", "page"));
  const seq = ++renderSeq;
  if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; }
  const main = $("#main");
  main.innerHTML = "";
  main.scrollTop = 0;
  try {
    const mod = await ROUTES[key]();
    if (seq !== renderSeq) return;
    cleanup = (await mod.render(main, params, new URLSearchParams(query))) || null;
  } catch (e) {
    console.error(e);
    main.append(h("div", { class: "page" }, h("div", { class: "panel pad" }, h("h2", {}, "This view could not load"),
      h("p", { class: "dim" }, String(e.message || e)), h("button", { class: "btn", onclick: () => route() }, "Try again"))));
  }
  main.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ live stream
function connect() {
  const es = stream("/api/stream");
  es.addEventListener("tick", (e) => {
    store.tick = JSON.parse(e.data);
    if (!store.paused) store.view = store.tick;
    watchEvents(store.tick.watch || []);
    $("#clock").firstElementChild.className = "dot live";
    updateHeader();
    store.emit("tick");
  });
  es.onerror = () => { $("#clock").firstElementChild.className = "dot"; };
}

// ------------------------------------------------------------------ Gemba Watch notifications
let watchSeen = (() => { try { return +sessionStorage.getItem("gemba-watch-seen") || 0; } catch (e) { return 0; } })();
let watchPrimed = false;
function watchEvents(evs) {
  store.watch = evs;
  if (!watchPrimed) { watchPrimed = true; if (!watchSeen && evs.length) { watchSeen = evs[evs.length - 1].id; } }
  for (const ev of evs) {
    if (ev.id <= watchSeen) continue;
    watchSeen = ev.id;
    try { sessionStorage.setItem("gemba-watch-seen", String(watchSeen)); } catch (e) {}
    toast(ev.text, ev.kind === "plan" ? "ok" : "info", 9000, { href: "#/walk", label: ev.kind === "plan" ? "Review" : "Watch the agents" });
    notifyBrowser(ev.kind === "plan" ? "Avirat: new cards ready" : "Avirat Watch: calling the agents", ev.text);
    store.emit("watch");
    if (ev.kind === "plan") store.emit("changed");
  }
}

async function pollHealth() {
  try {
    const hl = await api.get("/api/health");
    store.health = hl;
    const b = $("#model-badge");
    const ok = hl.llm.available;
    b.classList.toggle("warn", !ok);
    b.classList.toggle("ok", ok);
    b.textContent = ok ? (hl.llm.models.agent || "Gemini") : "Gemini unreachable · rules engine";
    b.title = ok ? hl.llm.label : `The model provider is not answering right now. Avirat falls back to its rules engine (labelled) or a recorded Gemini walk.`;
    store.emit("health");
  } catch (e) {}
}

function updateHeader() {
  const t = store.tick;
  if (!t) return;
  const lvl = t.session.autonomy ?? 2;
  if (store.autonomyLevel !== lvl) {
    store.autonomyLevel = lvl;
    $("#autonomy-lvl").textContent = `L${lvl}`;
    $("#autonomy-name").textContent = AUTONOMY_NAMES[lvl] || "";
    $("#autonomy-btn").dataset.level = String(lvl);
  }
  const p = store.plantInfo();
  $("#clock-text").innerHTML = `<span class="plant-name">${p ? p.name.replace(" Plant", "") : ""} </span>${localTime(t.now, store.plant, true)}${t.session.offset_h ? ` <span class="faint">+${t.session.offset_h} h</span>` : ""}`;
  const bc = $("#badge-cards"), bw = $("#badge-wo");
  bc.hidden = !t.session.cards_open; bc.textContent = t.session.cards_open;
  bw.hidden = !t.session.work_orders_open; bw.textContent = t.session.work_orders_open;
}

function setPlant(p) {
  store.plant = p;
  try { localStorage.setItem("gemba-plant", p); } catch (e) {}
  document.querySelectorAll(".plants button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.plant === p)));
  document.querySelector(`.plants button[data-plant="${p}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  updateHeader();
  store.emit("plant");
}

// ------------------------------------------------------------------ presenter
const FAULTS = {
  bearing_wear_vmc202: { label: "Bearing wear on VMC-202", what: "A spindle bearing starts wearing: vibration rises, scrap follows." },
  air_leak_chk: { label: "Air leak at Chakan (CMP-951)", what: "Compressed air escapes; the compressor works harder for nothing." },
  sensor_stuck_hob301: { label: "Frozen sensor on HOB-301", what: "A vibration sensor stops moving. The machine is fine; the sensor is not." },
};
const DRILL_STEP = { pending: "Fault starts soon", injected: "Fault started · Avirat Watch looking", detected: "Agents investigating", planned: "Cards ready" };
function presenter() {
  const dlg = $("#presenter");
  const draw = () => {
    const sess = store.tick?.session || {};
    const injected = new Set(sess.injected || []);
    const ids = { bearing_wear_vmc202: "S-BRG-202", air_leak_chk: "S-LEAK-951", sensor_stuck_hob301: "S-STUCK-301" };
    const list = $("#inject-list");
    list.innerHTML = "";
    for (const k of Object.keys(store.catalog.injectable)) {
      const f = FAULTS[k] || { label: k, what: "" };
      const drill = (sess.drills || []).filter((d) => d.scenario === k).slice(-1)[0];
      const done = injected.has(ids[k]);
      const status = drill ? `${DRILL_STEP[drill.status] || drill.status}${drill.status === "pending" ? ` (in ${drill.due_in_s} s)` : ""}` : done ? "Fault started" : "";
      list.append(h("div", { class: "panel", style: "padding:10px 12px" },
        h("div", { class: "row gap wrap" }, h("b", {}, (done ? "✓ " : "") + f.label),
          status ? h("span", { class: `status ${drill?.status === "planned" ? "st-ok" : "st-repair"}` }, status) : null),
        h("div", { class: "tiny dim" }, f.what),
        h("div", { class: "row gap", style: "margin-top:6px" },
          h("button", { class: "btn small", disabled: done || !!drill, onclick: async () => {
            try { await api.post("/api/presenter/inject", { scenario: k }); toast(`${f.label}: fault started. Avirat Watch will notice it within seconds.`, "info", 7000, { href: "#/walk", label: "Watch" }); store.emit("changed"); }
            catch (e) { toast(e.message, "err"); }
          } }, "Start now"),
          h("button", { class: "btn small primary", disabled: done || !!drill, onclick: async () => {
            askNotify();
            try { const r = await api.post("/api/presenter/drill", { scenario: k, delay_s: 30 }); toast(`Drill: ${r.label} starts in ${r.due_in_s} s. Keep watching the floor.`, "info", 8000); }
            catch (e) { toast(e.message, "err"); }
          } }, "Drill in 30 s"),
          drill?.status === "planned" ? h("a", { class: "btn small", href: "#/walk", onclick: () => dlg.close() }, "See the cards") : null)));
    }
    const sp = $("#speed-list");
    sp.innerHTML = "";
    for (const v of [1, 10, 60]) sp.append(h("button", { class: `btn small ${sess.speed === v ? "primary" : ""}`, "aria-pressed": String(sess.speed === v), onclick: async () => {
      try { await api.post("/api/presenter/speed", { speed: v }); toast(v === 1 ? "Back to real time." : `Simulation running at ${v}×.`, "info"); }
      catch (e) { toast(e.message, "err"); }
    } }, `${v}×`));
    $("#presenter-state").textContent = `Clock offset +${sess.offset_h ?? 0} h · speed ${sess.speed ?? 1}×`;
    $("#notify-btn").textContent = "Notification" in window && Notification.permission === "granted" ? "🔔 Browser alerts on" : "🔔 Turn on browser alerts";
  };
  store.on((k) => { if (k === "tick" && dlg.open) draw(); });
  dlg.querySelectorAll("[data-jump]").forEach((b) => b.onclick = async () => {
    try { const r = await api.post("/api/presenter/jump", { hours: +b.dataset.jump }); toast(`Clock moved forward. Now +${r.offset_h} h.`); store.emit("changed"); }
    catch (e) { toast(e.message, "err"); }
  });
  $("#reset-btn").onclick = async () => {
    await api.post("/api/presenter/reset"); toast("Demo reset to the starting story."); dlg.close(); location.hash = "#/"; setTimeout(() => location.reload(), 300);
  };
  $("#notify-btn").onclick = () => askNotify(true);
  $("#presenter-btn").onclick = async () => {
    try {   // the phone probe joins this browser's plant through the session id
      const r = await fetch("/api/health", { credentials: "same-origin" });
      const sid = r.headers.get("X-Gemba-Session");
      if (sid) $("#probe-link").href = `/probe?sid=${sid}`;
    } catch (e) {}
    draw();
    dlg.showModal();
  };
}

function askNotify(explicit = false) {
  if (!("Notification" in window)) { if (explicit) toast("This browser does not support notifications.", "info"); return; }
  if (Notification.permission === "default") Notification.requestPermission().then(() => presenterRedraw());
  else if (explicit && Notification.permission === "denied") toast("Browser alerts are blocked for this site in your browser settings.", "info");
}
function presenterRedraw() { const d = $("#presenter"); if (d?.open) $("#presenter-btn").onclick(); }
function notifyBrowser(title, body) {
  try { if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body, icon: "/static/img/favicon.svg", tag: "gemba-watch" }); } catch (e) {}
}

// ------------------------------------------------------------------ autonomy dial
const AUTONOMY_NAMES = ["Dashboards", "Alert", "Approve", "Low-risk auto", "Self-driving", "2036"];
function autonomyDialog() {
  let dlg = $("#autonomy-dlg");
  if (!dlg) {
    dlg = h("dialog", { id: "autonomy-dlg", class: "sheet autonomy-sheet", "aria-labelledby": "autonomy-title" });
    document.body.append(dlg);
  }
  const draw = (st) => {
    const nameIn = h("input", { type: "text", class: "auto-name", placeholder: "Your name (you sign this change)", value: rememberedName(), maxlength: 60, "aria-label": "Your name" });
    const levels = h("div", { class: "auto-levels", role: "radiogroup", "aria-label": "Autonomy level" });
    let pick = st.level;
    const paint = () => levels.querySelectorAll(".auto-level").forEach((b) => b.setAttribute("aria-checked", String(+b.dataset.level === pick)));
    for (const L of st.levels) {
      levels.append(h("button", { class: `auto-level lv${L.level}${L.available ? "" : " roadmap"}`, role: "radio", "data-level": L.level,
        "aria-checked": String(L.level === st.level), disabled: !L.available, onclick: () => { pick = L.level; paint(); } },
        h("span", { class: "auto-num" }, `L${L.level}`),
        h("span", { class: "auto-body" }, h("b", {}, L.name, L.level === 2 ? h("span", { class: "chip tiny" }, "default") : null, !L.available ? h("span", { class: "chip tiny" }, "roadmap") : null),
          h("span", { class: "small dim" }, L.short),
          L.level >= 3 && L.available ? h("span", { class: "tiny" }, h("b", {}, "People keep: "), L.people) : null)));
    }
    const open = st.open_cards.length
      ? h("ul", { class: "auto-cards" }, ...st.open_cards.map((c) => h("li", {}, h("span", { class: `dot ${c.eligible_at_l3 ? "ok" : c.eligible_at_l4 ? "warn" : "bad"}` }),
          h("a", { href: `#/card/${encodeURIComponent(c.id)}`, onclick: () => dlg.close() }, c.title),
          h("span", { class: "tiny dim" }, c.eligible_at_l3 ? " · L3 would approve it" : c.eligible_at_l4 ? " · L4 would approve it" : " · always a person (repair)"))))
      : h("p", { class: "small dim" }, "No open plan cards right now. Run an agent walk to get some.");
    const recent = st.recent.length ? h("ul", { class: "auto-recent" }, ...st.recent.slice().reverse().map((a) => h("li", { class: "small" },
      h("b", {}, a.actor), " · ", a.action))) : null;
    const save = h("button", { class: "btn primary", onclick: async () => {
      const name = nameIn.value.trim();
      if (name.length < 2) { nameIn.focus(); toast("Type your name: a person signs every change of autonomy.", "err"); return; }
      rememberName(name);
      try {
        const r = await api.post("/api/autonomy", { level: pick, name });
        toast(`Autonomy set to L${r.level} (${AUTONOMY_NAMES[r.level]}).${r.auto_approved.length ? ` The policy approved ${r.auto_approved.length} low-risk card${r.auto_approved.length > 1 ? "s" : ""}.` : ""}`, "ok", 8000,
          r.auto_approved.length ? { href: "#/work", label: "See work orders" } : null);
        store.emit("changed");
        draw(r);
      } catch (e) { toast(e.message, "err", 7000); }
    } }, "Apply this level");
    dlg.replaceChildren(...[
      h("form", { method: "dialog", class: "sheet-head" }, h("h2", { id: "autonomy-title" }, "How much may Avirat do on its own?"), h("button", { class: "icon-btn", "aria-label": "Close" }, "✕")),
      h("p", { class: "small dim" }, "Like the levels of self-driving cars: each level hands a few more low-risk decisions to the policy, and the dangerous ones stay with people forever. Any repair that needs lock-out / tag-out always needs a named person. Every policy approval is in Trust."),
      levels,
      h("div", { class: "auto-apply" }, nameIn, save),
      h("h3", {}, "Open plan cards and who would approve them"), open,
      recent ? h("h3", {}, "Recent autonomy decisions") : null, recent].filter(Boolean));
  };
  api.get("/api/autonomy").then((st) => { draw(st); if (!dlg.open) dlg.showModal(); }).catch((e) => toast(e.message, "err"));
}

// ------------------------------------------------------------------ boot
async function boot() {
  store.catalog = await api.get("/api/catalog");
  const llm = store.catalog.llm;
  const badge = $("#model-badge");
  badge.textContent = llm.provider === "mock" ? "Rules engine (no model)" : `${llm.models.agent}${llm.models.lead !== llm.models.agent ? ` · ${llm.models.lead}` : ""}`;
  badge.title = llm.label;
  badge.classList.toggle("warn", llm.provider === "mock");
  document.querySelectorAll(".plants button").forEach((b) => b.onclick = () => setPlant(b.dataset.plant));
  setPlant(store.plant);
  $("#theme-btn").onclick = () => {
    const t = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("gemba-theme", t); } catch (e) {}
    store.emit("theme");
  };
  presenter();
  $("#autonomy-btn").onclick = autonomyDialog;
  try { store.tick = await api.get("/api/state").then((s) => ({ now: s.now, machines: s.machines, plants: s.plants, counts: s.counts, session: s.session })); updateHeader(); } catch (e) {}
  connect();
  pollHealth();
  setInterval(pollHealth, 60000);
  addEventListener("hashchange", () => { route(); refreshTour(); });
  route();
  welcome();
  $("#tour-btn")?.addEventListener("click", startTour);
}
boot().catch((e) => { $("#main").innerHTML = `<div class="page"><div class="panel pad"><h2>Avirat could not start</h2><p class="dim">${e.message}</p></div></div>`; });
