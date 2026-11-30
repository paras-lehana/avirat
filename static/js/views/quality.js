// Vision QC: Gemini vision inspects a part photo (sample, upload, phone or laptop camera) and marks the defect; an inline
// conveyor (the VSN-721 vision station) inspects a stream of parts; scrap by machine against each machine's own normal;
// material lots.
import { api, h, num, money, toast, localTime, apiUrl } from "../core.js";
import { term, explain } from "../learn.js";

const DEFECT_TERM = { chatter_marks: "chatter", chatter: "chatter", porosity: "porosity" };

export async function render(main) {
  const cleanups = [];
  const page = h("div", { class: "page" });
  page.append(h("div", { class: "page-head" }, h("div", { class: "grow" }, h("h1", {}, "Vision QC"),
    h("p", {}, "Pick a part photo, upload one or point your camera at a part. Gemini looks at it, marks the defect (such as ", term("chatter", "chatter marks"), " or ", term("porosity", "porosity"), ") and names the likely cause. The conveyor below is the inline station: ", h("b", {}, "VSN-721 at Pithampur"), " inspects every part as it passes. Further down: ", term("scrap", "scrap"), " on every machine against its own normal, and the ", term("casting_lot", "casting lots"), " behind porosity."))));
  const view = h("div", { class: "inspect-view", style: "min-height:240px;display:grid;place-items:center" }, h("p", { class: "dim pad", style: "color:#cfd5e2" }, "Choose a sample or upload a photo"));
  const result = h("div", { class: "grid", style: "gap:8px" });
  const file = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true });
  const samples = h("div", { class: "samples" });
  const cam = cameraPanel((blob) => { const fd = new FormData(); fd.append("file", blob, "camera.jpg"); inspect(URL.createObjectURL(blob), fd); });
  cleanups.push(cam.stop);
  const left = h("section", { class: "panel" }, h("div", { class: "panel-head wrap" }, h("h2", {}, "Inspect a part"),
    h("div", { class: "row gap right" },
      h("button", { class: "btn small primary", onclick: () => cam.start() }, "◉ Use camera"),
      h("button", { class: "btn small", onclick: () => file.click() }, "📷 Upload photo"))), h("div", { class: "panel-body grid" }, cam.el, samples, file));
  const right = h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", {}, "Gemini vision result")), h("div", { class: "panel-body grid" }, view, result));
  page.append(h("div", { class: "grid qc-top" }, left, right));
  const belt = conveyor();
  cleanups.push(belt.stop);
  page.append(belt.el);
  let scrapCtx = "Scrap table: scrap % in the last 24 h, each machine's normal %, times normal, defects and cost.";
  const scrapBox = h("section", { class: "panel", style: "margin-top:16px" }, h("div", { class: "panel-head" }, h("h2", {}, "Scrap rate by machine: last 24 hours compared with each machine's normal rate")),
    h("div", { class: "scrap-explain" },
      h("p", {}, h("b", {}, "How to read this: "), term("scrap", "Scrap"), " is parts thrown away. ", h("b", {}, "Normal"), " is the machine's own usual scrap rate over past weeks. ",
        h("b", {}, "× normal"), " compares the two: 1× is a usual day, 2× or more means twice the usual waste. ", h("b", {}, "Signal"), " comes from a ", term("p_chart", "control chart"),
        ": it lights up only when the rise is too big to be everyday chance."),
      explain("Scrap rate against a machine's own normal", () => scrapCtx)),
    h("div", { class: "skeleton", style: "margin:16px;height:120px" }));
  const lotsBox = h("section", { class: "panel", style: "margin-top:16px" });
  page.append(scrapBox, lotsBox);
  main.append(page);

  async function inspect(src, body) {
    view.innerHTML = "";
    const img = h("img", { src, alt: "Part photo under inspection" });
    view.append(img, h("div", { class: "scan", "aria-hidden": "true" }));
    view.style.display = "block";
    const wait = h("p", { class: "dim" }, "Gemini is inspecting the photo…");
    result.replaceChildren(wait);
    const t0 = Date.now();
    const tick = setInterval(() => { wait.textContent = `Gemini is inspecting the photo… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
    try {
      const r = body instanceof FormData ? await api.post("/api/inspect", body) : await api.post(`/api/inspect?sample=${encodeURIComponent(body)}`, {});
      clearInterval(tick);
      view.querySelector(".scan")?.remove();
      for (const b of r.boxes || []) {
        const [y0, x0, y1, x1] = b.box_2d;
        view.append(h("div", { class: "box", style: `top:${y0 / 10}%;left:${x0 / 10}%;width:${(x1 - x0) / 10}%;height:${(y1 - y0) / 10}%` }, h("span", {}, b.label)));
      }
      const sev = r.severity === "reject" ? "alarm" : r.severity === "minor" ? "watch" : "ok";
      result.replaceChildren(...[      // filter: replaceChildren would print "null" for the empty slots
        h("div", { class: "row gap wrap" }, h("span", { class: `status st-${sev}` }, r.severity === "ok" ? "Good part" : r.severity === "reject" ? "Reject" : "Minor"),
          h("b", {}, !r.defect || r.defect === "none" ? "No defect found" : r.defect.replace(/_/g, " ")), h("span", { class: "num dim" }, `${Math.round((r.confidence || 0) * 100)} % confident`)),
        r.part ? h("p", { class: "small dim" }, r.part) : null,
        h("p", {}, r.description),
        r.likely_cause ? h("p", { class: "small" }, h("b", {}, "Likely cause: "), r.likely_cause) : null,
        h("p", { class: "tiny faint" }, `${r.fallback ? "Rules fallback (model unavailable)" : r.model}${r.took_ms ? ` · ${(r.took_ms / 1000).toFixed(1)} s` : ""}${r.cached ? " · cached" : ""} · sample photos are AI-generated by the team`),
        r.defect === "chatter_marks" ? h("a", { class: "btn small", href: "#/machine/VMC-204" }, "Open VMC-204: chatter marks usually mean vibration") : null,
        r.defect === "porosity" ? h("a", { class: "btn small", href: "#/ask?q=" + encodeURIComponent("Which material lot is linked to porosity scrap in Rayong?") }, "Ask which lot causes porosity") : null].filter(Boolean));
    } catch (e) {
      clearInterval(tick);
      view.querySelector(".scan")?.remove();
      result.replaceChildren(h("p", { class: "status st-alarm" }, "Inspection failed"), h("p", { class: "small" }, e.message));
    }
  }

  file.onchange = () => {
    const f = file.files[0]; if (!f) return;
    if (f.size > 6 * 1024 * 1024) { toast("Photo too large (max 6 MB).", "err"); return; }
    const fd = new FormData(); fd.append("file", f);
    inspect(URL.createObjectURL(f), fd);
    file.value = "";
  };

  const q = await api.get("/api/quality");
  belt.start(q.samples);
  for (const s of q.samples) samples.append(h("button", { class: "sample", onclick: () => inspect(apiUrl(s.url), s.name) }, h("img", { src: apiUrl(s.url), alt: s.label, loading: "lazy" }), h("span", {}, s.label)));
  const rows = q.scrap.machines;
  scrapCtx = "Scrap in the last 24 hours against each machine's normal: " + rows.slice(0, 6).map((r) => `${r.machine_id} ${r.scrap_24h_pct} % vs normal ${r.baseline_pct} % (${r.times_baseline}×${r.signal ? ", control-chart signal" : ""}), cost ${money(r.scrap_cost_24h_usd ?? r.scrap_cost_24h_inr)}`).join("; ");
  scrapBox.querySelector(".skeleton").replaceWith(h("div", { class: "table-wrap" }, h("table", { class: "data" },
    h("thead", {}, h("tr", {}, h("th", {}, "Machine"), h("th", { class: "n" }, "Scrap 24 h"), h("th", { class: "n" }, "Normal"), h("th", { class: "n" }, "× normal"), h("th", {}, "Defects (parts)"), h("th", { class: "n" }, "Cost 24 h"), h("th", {}, "Signal"))),
    h("tbody", {}, ...rows.map((r) => h("tr", { class: "click", onclick: () => (location.hash = `#/machine/${r.machine_id}`) },
      h("td", {}, h("b", {}, r.machine_id)), h("td", { class: "n" }, `${r.scrap_24h_pct} %`), h("td", { class: "n" }, `${r.baseline_pct} %`),
      h("td", { class: "n" }, r.times_baseline >= 2 ? h("span", { class: "status st-watch" }, `${r.times_baseline}×`) : `${r.times_baseline}×`),
      h("td", { class: "small" }, ...Object.entries(r.by_defect_parts).flatMap(([k, v], i) => [i ? " · " : null, DEFECT_TERM[k] ? term(DEFECT_TERM[k], k.replace(/_/g, " ")) : k.replace(/_/g, " "), ` ${num(v, 0)}`])),
      h("td", { class: "n" }, money(r.scrap_cost_24h_usd ?? r.scrap_cost_24h_inr)), h("td", {}, r.signal ? h("span", { class: "status st-watch" }, r.signal) : h("span", { class: "dim small" }, "in control"))))))));
  lotsBox.append(h("div", { class: "panel-head" }, h("h2", {}, term("casting_lot", "Casting lots"), " — Rayong gear housings")),
    h("p", { class: "scrap-explain" }, "Each lot is one batch of aluminium castings from a supplier. If one lot has ", term("porosity", "porosity"), " (gas holes), its parts fail; a ", term("quarantine", "quarantined"), " lot is set aside so nobody uses it."),
    h("div", { class: "table-wrap" }, h("table", { class: "data" }, h("thead", {}, h("tr", {}, h("th", {}, "Lot"), h("th", {}, "Supplier"), h("th", {}, "State"), h("th", { class: "n" }, "Porosity scrap"))),
      h("tbody", {}, ...q.lots.map((l) => h("tr", {}, h("td", { class: "mono" }, l.lot), h("td", {}, l.supplier),
        h("td", {}, l.quarantined ? h("span", { class: "status st-sensor" }, "quarantined") : l.in_use ? h("span", { class: "status st-watch" }, `in use ${num(l.since_hours)} h`) : l.in_stock ? "in store" : "used up"),
        h("td", { class: "n" }, l.porosity_scrap_pct != null ? `${l.porosity_scrap_pct} %` : "–")))))));
  return () => cleanups.forEach((f) => { try { f(); } catch (e) {} });
}

// ------------------------------------------------------------------ camera: live preview, capture a frame, inspect it
function cameraPanel(onCapture) {
  const video = h("video", { playsinline: true, muted: true, autoplay: true, "aria-label": "Camera preview" });
  const msg = h("p", { class: "small dim qc-cam-msg" }, "Point the camera at a part, fill the frame, then press Capture.");
  let stream = null;
  const el = h("div", { class: "qc-cam", hidden: true },
    h("div", { class: "qc-cam-view" }, video, h("div", { class: "qc-cam-frame", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i")), h("span", { class: "qc-cam-live" }, "● LIVE")),
    msg,
    h("div", { class: "row gap wrap" },
      h("button", { class: "btn small primary", onclick: capture }, "Capture and inspect"),
      h("button", { class: "btn small", onclick: stop }, "Close camera")));
  async function start() {
    el.hidden = false;
    if (stream) return;
    if (!navigator.mediaDevices?.getUserMedia) { msg.textContent = "This browser cannot open a camera here. Use Upload photo instead (on a phone it opens the camera)."; return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      video.srcObject = stream;
      await video.play().catch(() => {});
      msg.textContent = "Point the camera at a part, fill the frame, then press Capture.";
    } catch (e) {
      msg.textContent = e.name === "NotAllowedError" ? "Camera permission was refused. Allow the camera for this site, or use Upload photo." : `No camera available (${e.name || e.message}). Use Upload photo or a sample.`;
    }
  }
  function capture() {
    if (!stream || !video.videoWidth) { toast("The camera is not ready yet.", "info"); return; }
    const c = document.createElement("canvas");
    const scale = Math.min(1, 960 / video.videoWidth);     // a smaller frame uploads and inspects faster
    c.width = Math.round(video.videoWidth * scale); c.height = Math.round(video.videoHeight * scale);
    c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
    c.toBlob((b) => { if (b) onCapture(b); }, "image/jpeg", 0.8);
  }
  function stop() {
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    video.srcObject = null;
    el.hidden = true;
  }
  return { el, start, stop };
}

// ------------------------------------------------------------------ inline conveyor: parts pass under the VSN-721 camera
// Each sample photo is inspected once through /api/inspect (results cached here) and every later part of that kind
// reuses the answer, so the belt never spams the model. Defects appear more often than in real life so the demo shows them.
const MACHINE_OF = (name) => { const m = /^([a-z]+)(\d+)/i.exec(name || ""); return m ? `${m[1].toUpperCase()}-${m[2]}` : ""; };
function conveyor() {
  const cache = new Map();              // sample name -> Promise<result>
  const belt = h("div", { class: "qc-belt", "aria-hidden": "true" }, h("div", { class: "qc-belt-surface" }), h("div", { class: "qc-gantry" }, h("span", {}, "VSN-721"), h("i")));
  const stats = { n: 0, pass: 0, fail: 0 };
  const counters = h("div", { class: "qc-counters" });
  const last = h("div", { class: "qc-last" }, h("p", { class: "small dim" }, "Waiting for the first part…"));
  const toggle = h("button", { class: "btn small", onclick: () => (running ? pause() : resume()) }, "Pause line");
  const el = h("section", { class: "panel qc-line", style: "margin-top:16px" },
    h("div", { class: "panel-head wrap" }, h("h2", {}, "Inline inspection conveyor"), h("span", { class: "chip" }, "VSN-721 · Pithampur"), h("div", { class: "right" }, toggle)),
    h("p", { class: "scrap-explain" }, "Parts move along the line and pass under the camera gantry. Gemini inspects each kind of part once; good parts go on, rejects are pulled off and traced to the machine that made them. Demo stream: defects show up more often than in real life."),
    belt, h("div", { class: "qc-line-foot" }, counters, last));
  const note = h("p", { class: "tiny dim", style: "padding:0 16px 12px" });
  el.append(note);
  let samples = [], seq = 0, timer = null, running = false;
  const ORDER = [1, 3, 0, 1, 3, 1, 2, 3, 1, 3];   // indexes into the sample list: mostly good parts, some defects
  function drawCounters() {
    const rate = stats.n ? (stats.fail / stats.n) * 100 : 0;
    counters.replaceChildren(
      h("div", {}, h("span", { class: "tiny dim" }, "Inspected"), h("b", { class: "num" }, num(stats.n))),
      h("div", { class: "ok" }, h("span", { class: "tiny dim" }, "Passed"), h("b", { class: "num" }, num(stats.pass))),
      h("div", { class: "bad" }, h("span", { class: "tiny dim" }, "Rejected"), h("b", { class: "num" }, num(stats.fail))),
      h("div", {}, h("span", { class: "tiny dim" }, "Reject rate"), h("b", { class: "num" }, `${rate.toFixed(0)} %`)));
  }
  // Results survive page changes for this browser session, so revisiting Vision QC does not use up the visitor's
  // inspection allowance (the server limits model calls per visitor); camera and upload inspections stay available.
  const KEY = "avirat-belt-";
  let blockedUntil = 0;                 // after a "too many requests" answer the belt stops asking for a while
  function inspectSample(s) {
    if (!cache.has(s.name) && Date.now() < blockedUntil) return Promise.reject(Object.assign(new Error("limit"), { status: 429 }));
    if (!cache.has(s.name)) {
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(KEY + s.name) || "null"); } catch (e) {}
      cache.set(s.name, saved ? Promise.resolve(saved) : api.post(`/api/inspect?sample=${encodeURIComponent(s.name)}`, {}).then((r) => {
        try { if (!r.fallback) sessionStorage.setItem(KEY + s.name, JSON.stringify(r)); } catch (e) {}
        return r;
      }).catch((e) => {
        cache.delete(s.name);
        if (e.status === 429) { blockedUntil = Date.now() + 120000; note.textContent = "Demo limit reached for now: parts already inspected keep their results; new kinds wait a couple of minutes."; }
        throw e;
      }));
    }
    return cache.get(s.name);
  }
  function spawn() {
    if (!samples.length) return;
    const s = samples[ORDER[seq % ORDER.length] % samples.length];
    seq++;
    const part = h("div", { class: "qc-part" }, h("img", { src: apiUrl(s.url), alt: "" }), h("span", { class: "qc-tag" }));
    belt.append(part);
    // the part reaches the gantry half way through its 8 s ride
    setTimeout(async () => {
      if (!part.isConnected) return;
      part.classList.add("scanning");
      belt.classList.add("flash");
      setTimeout(() => belt.classList.remove("flash"), 450);
      const tag = part.querySelector(".qc-tag");
      tag.textContent = "…";
      try {
        const r = await inspectSample(s);
        if (!part.isConnected) return;
        const bad = r.severity && r.severity !== "ok";
        part.classList.remove("scanning");
        part.classList.add(bad ? "reject" : "pass");
        tag.textContent = bad ? "✕ " + (r.defect || "defect").replace(/_/g, " ") : "✓ good";
        stats.n++; bad ? stats.fail++ : stats.pass++;
        drawCounters();
        if (bad) showLast(s, r);
        else if (!stats.fail) last.replaceChildren(h("p", { class: "small dim" }, "No rejects yet: every part so far passed."));
      } catch (e) {
        part.classList.remove("scanning");
        tag.textContent = e.status === 429 ? "waiting" : "not inspected";
      }
    }, 4000);
    setTimeout(() => part.remove(), 8200);
  }
  function showLast(s, r) {
    const mid = MACHINE_OF(s.name);
    const img = h("div", { class: "inspect-view qc-last-img" }, h("img", { src: apiUrl(s.url), alt: `Rejected part: ${s.label}` }));
    for (const b of r.boxes || []) {
      const [y0, x0, y1, x1] = b.box_2d;
      img.append(h("div", { class: "box", style: `top:${y0 / 10}%;left:${x0 / 10}%;width:${(x1 - x0) / 10}%;height:${(y1 - y0) / 10}%` }));
    }
    last.replaceChildren(img, h("div", { class: "grid", style: "gap:4px;min-width:0" },
      h("span", { class: "tiny dim" }, "Last reject"),
      h("b", {}, (r.defect || "defect").replace(/_/g, " "), ` · ${Math.round((r.confidence || 0) * 100)} %`),
      r.likely_cause ? h("p", { class: "small" }, r.likely_cause) : null,
      mid ? h("a", { class: "btn small", href: `#/machine/${mid}` }, `Trace to ${mid} →`) : null));
  }
  function resume() { if (running || !samples.length) return; running = true; toggle.textContent = "Pause line"; belt.classList.remove("paused"); spawn(); timer = setInterval(spawn, 2000); }
  function pause() { running = false; clearInterval(timer); timer = null; toggle.textContent = "Run line"; belt.classList.add("paused"); }
  const onVis = () => (document.hidden ? pause() : resume());
  drawCounters();
  return {
    el,
    start(list) {
      samples = list || [];
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) { toggle.textContent = "Run line"; belt.classList.add("paused"); return; }
      resume();
      document.addEventListener("visibilitychange", onVis);
    },
    stop() { pause(); document.removeEventListener("visibilitychange", onVis); },
  };
}
