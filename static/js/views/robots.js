// Robots (BUILD 2036, "industrial robotics"): the Pithampur robotic EV battery-tray line.
// - A 3D 6-axis arm (built from primitives, forward + inverse kinematics) that runs its everyday cycle and plays back
//   any program written by "Talk to program".
// - Talk to program: say a task in English or Hindi; Gemini writes typed steps; the cell controller checks reach,
//   payload, tool, gripper logic and people zones before a named person can deploy it (simulated).
// - Robot health: J2 reducer vibration, motor current and path accuracy against their limits; time to trip.
// - Weld-point sharing: what if RBT-702 slows and its twin RBT-703 takes the spots it drops? (simulator what-if)
import { api, h, $, toast, store, money, num, hours, statusChip, rememberedName, rememberName, glow } from "../core.js";

const tok = (n, fb = "#888") => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || fb;
const OP = {
  move: { ico: "➝", word: "Go to" }, pick: { ico: "✊", word: "Pick up at" }, place: { ico: "⤓", word: "Put down at" },
  weld: { ico: "✺", word: "Spot-weld at" }, inspect: { ico: "◉", word: "Show to camera at" }, wait: { ico: "⏸", word: "Wait at" },
  home: { ico: "⌂", word: "Return home" }, gripper: { ico: "✋", word: "Gripper at" },
};
const ROLE_ICO = { "RBT-701": "⚙", "RBT-702": "✺", "RBT-703": "✺", "RBT-704": "▦" };

// ===================================================================================================== 3D stage
class RobotStage {
  static async create(el, cell, onStep) {
    try {
      if (!document.createElement("canvas").getContext("webgl2")) throw new Error("no webgl");
      const THREE = await import("three");
      const { OrbitControls } = await import("three/addons/controls/OrbitControls.js");
      const { CSS2DRenderer, CSS2DObject } = await import("three/addons/renderers/CSS2DRenderer.js");
      return new RobotStage(el, cell, onStep, THREE, OrbitControls, CSS2DRenderer, CSS2DObject);
    } catch (e) {
      console.warn("3D robot view unavailable", e);
      el.append(h("div", { class: "rb-no3d dim small" }, "The 3D robot view needs WebGL. The program steps and safety checks still work below."));
      return null;
    }
  }

  constructor(el, cell, onStep, T, OrbitControls, CSS2DRenderer, CSS2DObject) {
    Object.assign(this, { el, cell, onStep, T, CSS2DObject, queue: [], segIdx: 0, segT: 0, holding: null, robot: null, sparks: [], loopProgram: null });
    const w = el.clientWidth || 600, hh = el.clientHeight || 420;
    this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));   // sharp enough, and smooth on laptops
    this.renderer.setSize(w, hh);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute("role", "img");
    this.renderer.domElement.setAttribute("aria-label", "3D view of the robot cell: the arm, its stations and the area shared with people");
    el.append(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.setSize(w, hh);
    Object.assign(this.labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none", zIndex: "1" });
    el.append(this.labels.domElement);
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(38, w / hh, 0.05, 80);
    this.camera.position.set(3.7, 4.3, 2.3);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, maxPolarAngle: Math.PI * 0.47, minDistance: 2.5, maxDistance: 11, enablePan: false });
    this.controls.target.set(-0.1, 0.75, 0.05);
    this.scene.add(new T.HemisphereLight(0xe6edff, 0x1a1d26, 1.15));
    const sun = new T.DirectionalLight(0xffffff, 1.5);
    sun.position.set(4, 8, 3); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
    this.scene.add(sun);
    this.world = new T.Group(); this.scene.add(this.world);
    this.clock = new T.Clock();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    this.io = new IntersectionObserver(([en]) => { this.visible = en.isIntersecting; }); this.io.observe(el);
    this.visible = true;
    this.buildCell();
    this.frame();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  // station mm (x forward, y left, z up) → three metres (X, Y up, Z)
  v(xyz) { return new this.T.Vector3(xyz[0] / 1000, xyz[2] / 1000, -xyz[1] / 1000); }

  label(text, cls, pos) {
    const o = new this.CSS2DObject(h("div", { class: `rb3-label ${cls || ""}` }, text));
    o.position.copy(pos); this.world.add(o); return o;
  }

  buildCell() {
    const T = this.T, dark = document.documentElement.dataset.theme !== "light";
    this.dark = dark;
    this.world.clear();
    for (const l of [...this.labels.domElement.children]) l.remove();
    const floor = new T.Mesh(new T.CircleGeometry(3.6, 64), new T.MeshStandardMaterial({ color: dark ? 0x121827 : 0xe6eaf1, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.world.add(floor);
    const grid = new T.PolarGridHelper(3.5, 16, 7, 64, dark ? 0x26304a : 0xc9d0dc, dark ? 0x1c2335 : 0xd7dde6);
    grid.position.y = 0.003; this.world.add(grid);
    // reach circle of the selected robot is drawn in setRobot()
    const metal = new T.MeshStandardMaterial({ color: dark ? 0x7f8aa3 : 0xaab3c2, metalness: 0.5, roughness: 0.4 });
    const darkMetal = new T.MeshStandardMaterial({ color: dark ? 0x2b3448 : 0x5a6478, metalness: 0.4, roughness: 0.5 });
    const amber = new T.MeshBasicMaterial({ color: dark ? 0xffb547 : 0xd99a2b, transparent: true, opacity: dark ? 0.16 : 0.22, side: T.DoubleSide });
    const st = this.cell.stations;
    this.stationPos = {};
    for (const [id, s] of Object.entries(st)) {
      const p = this.v(s.xyz);
      this.stationPos[id] = p;
      if (id === "home") continue;
      const g = new T.Group(); g.position.set(p.x, 0, p.z); this.world.add(g);
      const top = Math.max(0.05, p.y - 0.06);
      if (id === "conveyor_in") {
        const belt = new T.Mesh(new T.BoxGeometry(1.3, 0.08, 0.5), darkMetal); belt.position.y = top; belt.castShadow = true; g.add(belt);
        for (const dx of [-0.55, 0.55]) { const leg = new T.Mesh(new T.BoxGeometry(0.06, top, 0.45), metal); leg.position.set(dx, top / 2, 0); g.add(leg); }
        g.rotation.y = Math.atan2(-p.z, p.x) + Math.PI / 2;
      } else if (id === "vmc_door") {
        const vmc = new T.Mesh(new T.BoxGeometry(1.2, 1.7, 0.9), metal); vmc.position.y = 0.85; vmc.castShadow = true; g.add(vmc);
        const door = new T.Mesh(new T.BoxGeometry(0.7, 0.8, 0.03), new T.MeshStandardMaterial({ color: 0x223049, transparent: true, opacity: 0.85, roughness: 0.2 }));
        door.position.set(0, 1.0, 0.46); g.add(door);
        g.lookAt(0, 0, 0); g.position.add(new T.Vector3(p.x, 0, p.z).normalize().multiplyScalar(0.5));
      } else if (id === "inspection") {
        for (const dx of [-0.45, 0.45]) { const post = new T.Mesh(new T.BoxGeometry(0.06, 1.7, 0.06), metal); post.position.set(dx, 0.85, -0.2); g.add(post); }
        const beam = new T.Mesh(new T.BoxGeometry(1.0, 0.08, 0.08), metal); beam.position.set(0, 1.7, -0.2); g.add(beam);
        const cam = new T.Mesh(new T.BoxGeometry(0.16, 0.14, 0.22), darkMetal); cam.position.set(0, 1.58, 0); g.add(cam);
        this.flash = new T.PointLight(0x9fd0ff, 0, 2.2); this.flash.position.set(0, 1.45, 0); g.add(this.flash);
        const table = new T.Mesh(new T.BoxGeometry(0.8, 0.06, 0.6), metal); table.position.y = top; g.add(table);
        g.rotation.y = Math.atan2(-p.z, p.x) + Math.PI / 2;
      } else if (id === "pallet") {
        const pal = new T.Mesh(new T.BoxGeometry(1.0, 0.14, 0.9), new T.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.9 })); pal.position.y = 0.07; pal.castShadow = true; g.add(pal);
        for (let i = 0; i < 2; i++) { const tr = this.trayMesh(); tr.position.y = 0.2 + i * 0.12; g.add(tr); }
      } else if (id === "scrap_bin") {
        const bin = new T.Mesh(new T.CylinderGeometry(0.32, 0.28, 0.5, 20, 1, true), new T.MeshStandardMaterial({ color: 0x5a2b2b, side: T.DoubleSide, roughness: 0.8 }));
        bin.position.y = 0.25; g.add(bin);
      } else if (id === "rework_rack") {
        const rack = new T.Mesh(new T.BoxGeometry(0.35, 1.1, 0.8), metal); rack.position.y = 0.55; rack.castShadow = true; g.add(rack);
      } else {   // fixtures, weld station, operator table
        const tbl = new T.Mesh(new T.BoxGeometry(0.75, 0.08, 0.6), id.startsWith("fixture") || id === "weld_station" ? darkMetal : metal);
        tbl.position.y = top; tbl.castShadow = true; tbl.receiveShadow = true; g.add(tbl);
        const leg = new T.Mesh(new T.BoxGeometry(0.5, top, 0.4), metal); leg.position.y = top / 2; g.add(leg);
        if (id.startsWith("fixture") || id === "weld_station") {
          const tr = this.trayMesh(); tr.position.y = top + 0.08; g.add(tr);
          for (const dx of [-0.3, 0.3]) { const clamp = new T.Mesh(new T.BoxGeometry(0.05, 0.12, 0.5), new T.MeshStandardMaterial({ color: 0x3a7bd5 })); clamp.position.set(dx, top + 0.1, 0); g.add(clamp); }
        }
        g.rotation.y = Math.atan2(-p.z, p.x) + Math.PI / 2;
      }
      if (s.zone === "shared") {
        const zone = new T.Mesh(new T.CircleGeometry(0.75, 40), amber); zone.rotation.x = -Math.PI / 2; zone.position.set(p.x, 0.006, p.z); this.world.add(zone);
        const ring = new T.Mesh(new T.RingGeometry(0.73, 0.78, 48), new T.MeshBasicMaterial({ color: dark ? 0xffb547 : 0xc48a1f, side: T.DoubleSide }));
        ring.rotation.x = -Math.PI / 2; ring.position.set(p.x, 0.008, p.z); this.world.add(ring);
        // a simple person marker: where the inspector / operator stands
        const person = new T.Group();      // a see-through figure: where a person may stand
        const ghost = new T.MeshStandardMaterial({ color: 0x59b7ff, transparent: true, opacity: 0.38, roughness: 0.6, depthWrite: false });
        const body = new T.Mesh(new T.CapsuleGeometry(0.12, 0.8, 4, 10), ghost); body.position.y = 0.55; person.add(body);
        const head = new T.Mesh(new T.SphereGeometry(0.11, 16, 12), ghost); head.position.y = 1.18; person.add(head);
        const away = new T.Vector3(p.x, 0, p.z).normalize().multiplyScalar(0.85);
        person.position.set(p.x + away.x, 0, p.z + away.z); this.world.add(person);
      }
      this.label(s.label, s.zone === "shared" ? "shared" : "", new T.Vector3(p.x, Math.max(p.y, 0.4) + 0.35, p.z));
    }
    this.target = new T.Mesh(new T.TorusGeometry(0.12, 0.018, 8, 32), new T.MeshBasicMaterial({ color: 0x3ddc97 }));
    this.target.rotation.x = -Math.PI / 2; this.target.visible = false; this.world.add(this.target);
    if (this.robotInfo) this.setRobot(this.robotInfo, true);
  }

  trayMesh() {
    const T = this.T;
    const g = new T.Group();
    const mat = new T.MeshStandardMaterial({ color: 0xc9ced8, metalness: 0.75, roughness: 0.3 });
    const base = new T.Mesh(new T.BoxGeometry(0.62, 0.03, 0.42), mat); g.add(base);
    for (const [w, d, x, z] of [[0.62, 0.02, 0, 0.2], [0.62, 0.02, 0, -0.2], [0.02, 0.42, 0.3, 0], [0.02, 0.42, -0.3, 0], [0.02, 0.42, 0, 0]]) {
      const wall = new T.Mesh(new T.BoxGeometry(w, 0.07, d), mat); wall.position.set(x, 0.04, z); g.add(wall);
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }

  /** Build the arm for one robot: link lengths from its reach, tool by type, J2 glows when its reducer is wearing. */
  setRobot(info, keepQueue = false) {
    const T = this.T;
    this.robotInfo = info;
    if (this.robot) this.world.remove(this.robot.root);
    if (this.reachRing) this.world.remove(this.reachRing);
    if (this.j2Label) { this.j2Label.element.remove(); this.j2Label.removeFromParent(); this.j2Label = null; }
    const R = info.reach_mm / 1000, L1 = R * 0.5, L2 = R * 0.44, SH = 0.45, TOOL = info.tool === "spot_gun" ? 0.3 : 0.2;
    const orange = new T.MeshStandardMaterial({ color: info.id === "RBT-704" ? 0xe9edf3 : 0xf28c28, metalness: 0.25, roughness: 0.42 });
    const graphite = new T.MeshStandardMaterial({ color: this.dark ? 0x2a2f3b : 0x3b4250, metalness: 0.5, roughness: 0.45 });
    const steel = new T.MeshStandardMaterial({ color: 0xb8c0cc, metalness: 0.8, roughness: 0.25 });
    const s = info.payload_kg > 100 ? 1.35 : 1;
    const root = new T.Group(); this.world.add(root);
    const base = new T.Mesh(new T.CylinderGeometry(0.3 * s, 0.36 * s, 0.22, 32), graphite); base.position.y = 0.11; root.add(base);
    const j1 = new T.Group(); j1.position.y = 0.22; root.add(j1);
    const turret = new T.Mesh(new T.CylinderGeometry(0.24 * s, 0.28 * s, SH - 0.22, 28), orange); turret.position.y = (SH - 0.22) / 2; j1.add(turret);
    const j2 = new T.Group(); j2.position.set(0.08 * s, SH - 0.22, 0); j1.add(j2);
    const j2Mat = new T.MeshStandardMaterial({ color: this.dark ? 0x2a2f3b : 0x3b4250, metalness: 0.5, roughness: 0.4, emissive: 0x000000 });
    const j2hub = new T.Mesh(new T.CylinderGeometry(0.19 * s, 0.19 * s, 0.38 * s, 28), j2Mat); j2hub.rotation.x = Math.PI / 2; j2.add(j2hub);
    const upper = new T.Mesh(new T.BoxGeometry(L1, 0.22 * s, 0.24 * s), orange); upper.position.x = L1 / 2; upper.castShadow = true; j2.add(upper);
    const j3 = new T.Group(); j3.position.x = L1; j2.add(j3);
    const j3hub = new T.Mesh(new T.CylinderGeometry(0.13 * s, 0.13 * s, 0.28 * s, 24), graphite); j3hub.rotation.x = Math.PI / 2; j3.add(j3hub);
    const j4 = new T.Group(); j3.add(j4);
    const fore = new T.Mesh(new T.CylinderGeometry(0.09 * s, 0.11 * s, L2, 20), orange); fore.rotation.z = -Math.PI / 2; fore.position.x = L2 / 2; fore.castShadow = true; j4.add(fore);
    const j5 = new T.Group(); j5.position.x = L2; j4.add(j5);
    const wrist = new T.Mesh(new T.SphereGeometry(0.075 * s, 20, 14), graphite); j5.add(wrist);
    const j6 = new T.Group(); j5.add(j6);
    const flange = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 0.05, 16), steel); flange.rotation.z = -Math.PI / 2; flange.position.x = 0.06; j6.add(flange);
    const tcp = new T.Group(); tcp.position.x = TOOL; j6.add(tcp);
    const fingers = [];
    if (info.tool === "spot_gun") {
      const arm = new T.Mesh(new T.TorusGeometry(0.11, 0.022, 10, 24, Math.PI * 1.3), steel); arm.position.x = 0.17; arm.rotation.z = Math.PI * 0.85; j6.add(arm);
      const tip = new T.Mesh(new T.ConeGeometry(0.025, 0.08, 10), new T.MeshStandardMaterial({ color: 0xb87333, metalness: 0.7, roughness: 0.3 }));
      tip.rotation.z = -Math.PI / 2; tip.position.x = TOOL - 0.04; j6.add(tip);
    } else if (info.tool === "vacuum") {
      const plate = new T.Mesh(new T.BoxGeometry(0.04, 0.34, 0.26), graphite); plate.position.x = TOOL - 0.03; j6.add(plate);
      for (const [y, z] of [[0.12, 0.09], [-0.12, 0.09], [0.12, -0.09], [-0.12, -0.09]]) {
        const cup = new T.Mesh(new T.CylinderGeometry(0.035, 0.025, 0.03, 12), new T.MeshStandardMaterial({ color: 0x222222 }));
        cup.rotation.z = -Math.PI / 2; cup.position.set(TOOL - 0.005, y, z); j6.add(cup);
      }
    } else {
      const palm = new T.Mesh(new T.BoxGeometry(0.06, 0.16, 0.1), graphite); palm.position.x = 0.11; j6.add(palm);
      for (const sgn of [1, -1]) {
        const f = new T.Mesh(new T.BoxGeometry(0.11, 0.025, 0.06), steel); f.position.set(0.18, sgn * 0.06, 0); j6.add(f); fingers.push({ f, sgn });
      }
    }
    root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const ring = new T.Mesh(new T.RingGeometry(R + 0.12, R + 0.14, 96), new T.MeshBasicMaterial({ color: this.dark ? 0x6ea8ff : 0x2560c9, transparent: true, opacity: 0.45, side: T.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; this.world.add(ring); this.reachRing = ring;
    this.robot = { root, j1, j2, j3, j4, j5, j6, tcp, j2Mat, fingers, L1, L2, SH, TOOL, q: { a: 0.3, b: 0.9, c: -1.6, roll: 0 } };
    const bad = info.status === "alarm" || info.status === "down" || info.status === "watch";
    if (bad) {
      const v = info.readings?.vib?.value;
      this.j2Label = new this.CSS2DObject(h("div", { class: "rb3-label alarm" }, `J2 reducer · ${v != null ? num(v, 2) + " mm/s" : "wearing"}`));
      this.j2Label.position.set(0, 0.28, 0); j2.add(this.j2Label);
    }
    this.j2Bad = bad;
    this.pose(this.ik(this.stationPos.home || new T.Vector3(0.6, 1.2, 0)));
    if (!keepQueue) this.queue = [];
  }

  /** Inverse kinematics for yaw + shoulder + elbow; the wrist keeps the tool pointing straight down. */
  ik(p, lift = 0) {
    const r = this.robot;
    const yaw = Math.atan2(-p.z, p.x);
    const rad = Math.hypot(p.x, p.z) - 0.08;
    const hgt = p.y + lift + r.TOOL + 0.06 - r.SH;
    let d = Math.hypot(rad, hgt);
    d = Math.min(Math.max(d, Math.abs(r.L1 - r.L2) + 0.02), r.L1 + r.L2 - 0.002);
    const c = (d * d - r.L1 * r.L1 - r.L2 * r.L2) / (2 * r.L1 * r.L2);
    const q = Math.acos(Math.max(-1, Math.min(1, c)));
    const b = Math.atan2(hgt, rad) + Math.atan2(r.L2 * Math.sin(q), r.L1 + r.L2 * Math.cos(q));
    return { a: yaw, b, c: -q, reachable: Math.hypot(rad, hgt) <= r.L1 + r.L2 };
  }

  pose(q, roll = 0) {
    const r = this.robot;
    r.q = { ...q, roll };
    r.j1.rotation.y = q.a; r.j2.rotation.z = q.b; r.j3.rotation.z = q.c;
    r.j5.rotation.z = -Math.PI / 2 - q.b - q.c;
    r.j6.rotation.x = roll;
  }

  /** Queue a program: each step becomes travel (above the station) → approach → operation → retreat segments. */
  play(steps, { loop = false, onDone } = {}) {
    if (!this.robot) return;
    this.loopProgram = loop ? steps : null;
    this.onDone = onDone;
    this.queue = []; this.segIdx = 0; this.segT = 0;
    let cur = this.robot.q;
    const scale = 0.55;          // play a little faster than real time so a demo does not drag
    const add = (to, dur, step, kind) => { this.queue.push({ from: cur, to, dur: Math.max(0.2, dur), step, kind }); cur = to; };
    for (const s of steps) {
      const pos = this.stationPos[s.target];
      if (!pos) { add(cur, 0.6, s, "skip"); continue; }
      const above = this.ik(pos, s.op === "home" || s.op === "move" ? 0 : 0.28);
      add(above, Math.max(0.5, (s.move_s || 1) * scale), s, "travel");
      if (["pick", "place", "weld", "inspect", "gripper"].includes(s.op)) {
        const at = this.ik(pos, s.op === "inspect" ? 0.12 : 0);
        add(at, 0.45, s, "approach");
        add(at, Math.min(3, Math.max(0.6, (s.op_s || 1) * scale)), s, s.op);
        add(above, 0.4, s, "retreat");
      } else if (s.op === "wait") {
        add(above, Math.min(2.5, Math.max(0.5, (s.seconds || 1) * scale)), s, "wait");
      }
    }
  }

  stop() { this.queue = []; this.loopProgram = null; }

  ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  tick(dt, t) {
    const r = this.robot;
    if (!r) return;
    if (this.j2Bad) r.j2Mat.emissive.setRGB(0.55 + 0.45 * Math.sin(t * 5), 0.05, 0.05);
    const seg = this.queue[this.segIdx];
    if (!seg) {
      if (this.loopProgram) { this.play(this.loopProgram, { loop: true }); return; }
      this.pose(r.q, r.q.roll); return;
    }
    if (this.segT === 0) {
      this.onStep?.(seg.step, seg.kind);
      const pos = this.stationPos[seg.step.target];
      if (pos) { this.target.visible = true; this.target.position.set(pos.x, Math.max(0.02, pos.y + 0.01), pos.z); }
      if (seg.kind === "pick" && !this.holding) {
        this.holding = this.trayMesh(); this.holding.scale.setScalar(this.robotInfo.tool === "gripper" ? 0.55 : 0.9);
        this.holding.rotation.z = Math.PI / 2; this.holding.position.x = 0.04; r.tcp.add(this.holding);
      }
      if (seg.kind === "place" && this.holding) {
        const wp = new this.T.Vector3(); this.holding.getWorldPosition(wp);
        r.tcp.remove(this.holding);
        const dropped = this.holding; this.holding = null;
        dropped.rotation.set(0, 0, 0); dropped.scale.setScalar(0.55); dropped.position.copy(wp); dropped.position.y -= 0.02;
        this.world.add(dropped); setTimeout(() => this.world.remove(dropped), 2500);
      }
    }
    this.segT += dt;
    const k = Math.min(1, this.segT / seg.dur), e = this.ease(k);
    const q = { a: seg.from.a + (seg.to.a - seg.from.a) * e, b: seg.from.b + (seg.to.b - seg.from.b) * e, c: seg.from.c + (seg.to.c - seg.from.c) * e };
    let roll = 0;
    if (seg.kind === "weld") { roll = Math.sin(t * 18) * 0.04; this.spark(t); }
    if (seg.kind === "inspect" && this.flash) this.flash.intensity = 6 * (0.5 + 0.5 * Math.sin(t * 22));
    else if (this.flash) this.flash.intensity = 0;
    for (const { f, sgn } of r.fingers) f.position.y = sgn * (seg.kind === "approach" && seg.step.op === "pick" ? 0.075 : this.holding ? 0.045 : 0.06);
    this.pose(q, roll);
    if (k >= 1) {
      this.segIdx++; this.segT = 0;
      if (this.segIdx >= this.queue.length) {
        this.target.visible = false;
        const done = this.onDone; this.onDone = null; done?.();
        this.onStep?.(null, "done");
      }
    }
  }

  spark(t) {
    const T = this.T;
    if (this.sparks.length > 40) return;
    const p = new T.Vector3(); this.robot.tcp.getWorldPosition(p);
    for (let i = 0; i < 2; i++) {
      const m = new T.Mesh(new T.SphereGeometry(0.012, 6, 4), new T.MeshBasicMaterial({ color: Math.random() > 0.4 ? 0xffd27a : 0xffffff }));
      m.position.copy(p);
      m.userData.v = new T.Vector3((Math.random() - 0.5) * 2.2, Math.random() * 1.6, (Math.random() - 0.5) * 2.2);
      m.userData.life = 0.5 + Math.random() * 0.3;
      this.world.add(m); this.sparks.push(m);
    }
  }

  resize() {
    const w = this.el.clientWidth, hh = this.el.clientHeight;
    if (!w || !hh) return;
    this.renderer.setSize(w, hh); this.labels.setSize(w, hh);
    this.camera.aspect = w / hh; this.camera.updateProjectionMatrix();
    this.frame();
  }

  /** Narrow screens (phones) see the cell from further back so every station stays in view. */
  frame() {
    const k = this.camera.aspect < 0.8 ? 1.55 : this.camera.aspect < 1.25 ? 1.25 : 1;
    if (this.frameK === k) return;
    this.frameK = k;
    const tgt = this.controls.target;
    this.camera.position.set(tgt.x + 3.8 * k, tgt.y + 3.55 * k, tgt.z + 2.25 * k);
    this.controls.update();
  }

  loop() {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.visible || document.hidden) { this.clock.getDelta(); return; }
    const dt = Math.min(0.05, this.clock.getDelta()), t = this.clock.elapsedTime;
    this.controls.update();
    this.tick(dt, t);
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.userData.life -= dt; s.userData.v.y -= 4.5 * dt;
      s.position.addScaledVector(s.userData.v, dt);
      if (s.userData.life <= 0) { this.world.remove(s); s.geometry.dispose(); this.sparks.splice(i, 1); }
    }
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.raf); this.ro.disconnect(); this.io.disconnect();
    this.renderer.dispose(); this.el.innerHTML = "";
  }
}

// ===================================================================================================== small widgets
function ring(health, status) {
  const v = Math.max(0, Math.min(100, health ?? 0)), c = 2 * Math.PI * 20;
  const color = { ok: "var(--ok)", watch: "var(--watch)", alarm: "var(--alarm)", down: "var(--down)", sensor: "var(--sensor)" }[status] || "var(--idle)";
  const el = h("div", { class: "rb-ring", role: "img", "aria-label": `Health ${Math.round(v)} out of 100` });
  el.innerHTML = `<svg viewBox="0 0 48 48" width="52" height="52"><circle cx="24" cy="24" r="20" fill="none" stroke="var(--panel-3)" stroke-width="5"/>
    <circle cx="24" cy="24" r="20" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(c * v / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 24 24)"/></svg>
    <b class="num">${Math.round(v)}</b>`;
  return el;
}

function meter(label, r, spec) {
  if (!r || !spec) return null;
  const hi = spec.trip * 1.1, p = (x) => Math.max(0, Math.min(100, (x / hi) * 100));
  const lvl = r.value >= spec.alarm ? "alarm" : r.value >= spec.nominal + (spec.alarm - spec.nominal) * 0.6 ? "watch" : "ok";
  return h("div", { class: "rb-meter", title: `Normal ${spec.nominal} ${spec.unit} · alarm ${spec.alarm} · trip ${spec.trip}` },
    h("div", { class: "row" }, h("span", { class: "tiny dim" }, label), h("span", { class: `num small right lv-${lvl}` }, `${num(r.value, r.value < 1 ? 2 : 1)} ${spec.unit}`)),
    h("div", { class: "rb-bar" }, h("i", { class: `lv-${lvl}`, style: `width:${p(r.value)}%` }),
      h("u", { style: `left:${p(spec.alarm)}%`, title: "alarm" }), h("u", { class: "trip", style: `left:${p(spec.trip)}%`, title: "trip" })));
}

function ttfText(rb) {
  const t = rb.ttf?.to_trip_h;
  if (!t || t.p50 == null) return rb.status === "ok" ? "No wear trend" : "";
  return `${hours(t.p50)} to trip (${hours(t.p10)}–${hours(t.p90)})`;
}

// ===================================================================================================== view
export async function render(main) {
  if (store.plant !== "PTH") document.querySelector('.plants button[data-plant="PTH"]')?.click();
  const page = h("div", { class: "page rb-page" });
  main.append(page);
  page.append(h("div", { class: "panel pad rb-loading dim" }, "Loading the Pithampur robot cell…"));
  let data;
  try { data = await api.get("/api/robots?plant=PTH"); }
  catch (e) { page.innerHTML = ""; page.append(h("div", { class: "panel pad" }, h("h2", {}, "Robots could not load"), h("p", { class: "dim" }, e.message))); return; }
  page.innerHTML = "";

  const state = { robot: "RBT-701", program: null, playing: false, lang: "en" };
  const byId = (id) => data.robots.find((r) => r.id === id);
  const worst = data.robots.find((r) => r.status === "alarm" || r.status === "down") || data.robots.find((r) => r.status === "watch");
  const okCount = data.robots.filter((r) => r.status === "ok").length;
  const weldDef = data.robots.filter((r) => r.scrap_24h_pct != null && r.id.match(/70[23]/)).map((r) => r.scrap_24h_pct);

  // ---------------------------------------------------------------- hero
  page.append(h("header", { class: "rb-hero" },
    h("div", { class: "rb-hero-text" },
      h("p", { class: "rb-eyebrow" }, "Industrial robotics · Pithampur, near Indore (Madhya Pradesh)"),
      h("h1", {}, "Pithampur robotic EV battery-tray line"),
      h("p", { class: "dim" }, "Four robot arms and two self-driving carts build battery trays for electric cars. Avirat watches every robot joint, moves work between robots before one fails, and lets anyone program a robot by simply saying the task. The cell checks every program for safety before a named person can deploy it.")),
    h("div", { class: "rb-hero-side" },
      h("p", { class: "rb-look" }, h("i", { class: "rb-live-dot", "aria-hidden": "true" }), "Live status · look here first"),
      h("div", { class: "rb-hero-kpis" },
        kpi("Next robot risk", worst ? hours(worst.ttf?.to_trip_h?.p50) : "none", worst ? `${worst.id} J2 reducer will trip · open it →` : "no wear trend",
          worst ? "alarm" : "ok", worst ? `#/machine/${worst.id}` : null),
        kpi("Weld defects (24 h)", weldDef.length ? `${num(Math.max(...weldDef), 1)} %` : "–", "spots off target on the worst weld robot →",
          weldDef.length && Math.max(...weldDef) > 2 ? "alarm" : "ok", worst ? `#/machine/${worst.id}` : null),
        kpi("Robots healthy", `${okCount} / ${data.robots.length}`, worst ? `${worst.id} needs attention · see all →` : "all fine",
          okCount < data.robots.length ? "watch" : "ok", () => document.querySelector(".rb-fleet")?.scrollIntoView({ behavior: "smooth", block: "start" })),
        kpi("Trays per hour", num(data.weld_share.trays_per_h, 1), "both weld robots · share welds →", "ok",
          () => document.querySelector(".rb-alloc")?.closest("section")?.scrollIntoView({ behavior: "smooth", block: "center" }))))));

  // ---------------------------------------------------------------- alert strip
  if (worst) {
    const sp = data.spare;
    page.append(h("div", { class: "rb-alert" },
      h("span", { class: "rb-alert-ico", "aria-hidden": "true" }, "!"),
      h("div", { class: "grow" },
        h("b", {}, `${worst.id} · ${worst.role}: the J2 reducer is wearing`),
        h("div", { class: "small dim" }, `Shoulder vibration ${num(worst.readings.vib?.value, 2)} mm/s (alarm ${worst.sensors.vib.alarm}), path error ${num(worst.readings.perr?.value, 2)} mm, weld spots off target on ${num(worst.scrap_24h_pct, 1)} % of trays. ${ttfText(worst)}. Spare reducer: ${sp.stock.PTH} at Pithampur, ${sp.stock.PUN} at Pune (${sp.transfer_h.PUN} h by road, ${money(sp.price_usd)}).`)),
      h("div", { class: "row gap wrap" },
        h("button", { class: "btn small primary", onclick: () => glow($("#rb-share")) }, "Share its welds with RBT-703"),
        h("a", { class: "btn small", href: `#/machine/${worst.id}` }, "Machine page"),
        h("a", { class: "btn small", href: "#/walk" }, "Ask the agents"))));
  }

  // ---------------------------------------------------------------- stage + talk
  const robotTabs = h("div", { class: "rb-tabs", role: "tablist", "aria-label": "Choose a robot" });
  const stageEl = h("div", { class: "rb-stage-3d" });
  const caption = h("div", { class: "rb-caption", "aria-live": "polite" }, "Everyday cycle");
  // Visible playback state: which step of the person's program the arm is on, with a progress bar.
  const progBar = h("i");
  const progText = h("span", {}, "");
  const progress = h("div", { class: "rb-progress", hidden: true }, h("b", {}, "▶ Playing your program"), progText, h("div", { class: "rb-progress-bar" }, progBar));
  const watchBtns = new Set();
  let filterFleet = null;               // set once the health cards exist; follows the robot tabs          // every "Watch it in 3D" button, so all of them show the playing state
  const playBtn = h("button", { class: "btn small", disabled: true, title: "Play the program you wrote", onclick: () => playProgram() }, "▶ Play");
  const idleBtn = h("button", { class: "btn small", onclick: () => playIdle() }, "↺ Everyday cycle");
  const spec = h("div", { class: "rb-spec tiny dim" });
  const stage = h("section", { class: "panel rb-stage", "aria-label": "3D robot cell" },
    h("div", { class: "rb-stage-head" }, robotTabs, h("div", { class: "row gap right" }, playBtn, idleBtn)),
    h("div", { class: "rb-stage-wrap" }, stageEl, caption, progress,
      h("div", { class: "rb-legend tiny" }, h("span", {}, h("i", { class: "lg-zone" }), "shared with people: max 250 mm/s"), h("span", {}, h("i", { class: "lg-reach" }), "how far the arm can reach"))),
    spec);

  const talk = buildTalk();
  page.append(h("div", { class: "rb-main" }, stage, talk.el));

  const stage3d = await RobotStage.create(stageEl, data.cell, onStep);
  function onStep(step, kind) {
    if (!step) { caption.textContent = state.playing ? "Program finished: the arm is home" : caption.textContent; state.playing = false; talk.highlight(-1); showPlaying(false); return; }
    const o = OP[step.op] || OP.move;
    const where = step.op === "home" ? "" : ` ${step.label || step.target}`;
    caption.innerHTML = "";
    caption.append(...[h("b", {}, `${o.ico} ${o.word}${where}`), step.part ? h("span", { class: "dim" }, ` · ${step.part.replace("_", " ")}`) : null,
      h("span", { class: "dim" }, ` · ${num(step.speed_mm_s || 0)} mm/s`), step.zone === "shared" ? h("span", { class: "chip rb-chip-zone" }, "slowed for people") : null].filter(Boolean));
    if (state.playing) {
      talk.highlight(step.n - 1);
      const total = state.program?.steps?.length || 1;
      progText.textContent = ` · step ${Math.min(step.n || 1, total)} of ${total}`;
      progBar.style.width = `${Math.round(100 * Math.min(step.n || 1, total) / total)}%`;
    }
  }
  function showPlaying(on) {
    progress.hidden = !on;
    stage.classList.toggle("rb-playing", on);
    for (const b of watchBtns) { b.disabled = on; b.textContent = on ? "Playing in 3D…" : "↻ Replay in 3D"; }
  }

  function selectRobot(id) {
    state.robot = id;
    for (const b of robotTabs.children) b.setAttribute("aria-selected", String(b.dataset.id === id));
    const rb = byId(id);
    spec.textContent = `${rb.id} · ${rb.role} · ${rb.axes} axes · payload ${rb.payload_kg} kg · reach ${(rb.reach_mm / 1000).toFixed(2)} m · tool: ${rb.tool_label} · ${rb.controller}`;
    stage3d?.setRobot(rb);
    talk.setRobot(rb);
    filterFleet?.();
    playIdle();
  }
  for (const rb of data.robots) {
    robotTabs.append(h("button", { role: "tab", class: "rb-tab", "data-st": rb.status, "data-id": rb.id, "aria-selected": "false", onclick: () => selectRobot(rb.id) },
      h("span", { "aria-hidden": "true" }, ROLE_ICO[rb.id] || "⚙"), h("b", {}, rb.id), h("span", { class: "rb-tab-role tiny dim" }, rb.role)));
  }
  function watchBtn() {
    const b = h("button", { class: "btn rb-watch", onclick: () => playProgram() }, state.playing ? "Playing in 3D…" : "▶ Watch it in 3D");
    b.disabled = state.playing;
    watchBtns.add(b);
    return b;
  }
  async function playIdle() {
    state.playing = false;
    caption.textContent = "Everyday cycle";
    try {
      const d = await api.get(`/api/robots/${state.robot}/default`);
      stage3d?.play(d.steps, { loop: true });
    } catch (e) {}
  }
  function playProgram() {
    if (!state.program) return;
    state.playing = true;
    progText.textContent = ` · step 1 of ${state.program.steps.length}`; progBar.style.width = "0%";
    showPlaying(true);
    stage3d?.play(state.program.steps, { onDone: () => { state.playing = false; showPlaying(false); setTimeout(() => { if (!state.playing) playIdle(); }, 2500); } });
    stage.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // ---------------------------------------------------------------- fleet
  const fleet = h("section", { class: "rb-fleet", "aria-label": "Robot health" });
  for (const rb of data.robots) {
    fleet.append(h("article", { class: "panel rb-card", "data-st": rb.status, "data-id": rb.id },
      h("div", { class: "row gap" }, ring(rb.health, rb.status),
        h("div", { class: "grow", style: "min-width:0" }, h("div", { class: "row gap wrap" }, h("b", {}, rb.id), statusChip(rb.status)),
          h("div", { class: "tiny dim rb-ellipsis" }, rb.role), h("div", { class: "tiny dim" }, `${rb.payload_kg} kg · ${(rb.reach_mm / 1000).toFixed(2)} m reach`))),
      meter("J2 vibration", rb.readings.vib, rb.sensors.vib),
      meter("J2 motor current", rb.readings.amps, rb.sensors.amps),
      meter("Path accuracy error", rb.readings.perr, rb.sensors.perr),
      h("div", { class: "tiny rb-ttf" }, rb.status === "ok" ? h("span", { class: "dim" }, "Joints healthy, no wear trend") : h("b", { class: "lv-alarm" }, ttfText(rb))),
      h("div", { class: "row gap" },
        h("button", { class: "btn small", onclick: () => { selectRobot(rb.id); stage.scrollIntoView({ behavior: "smooth", block: "start" }); } }, "Program it"),
        h("a", { class: "btn small", href: `#/machine/${rb.id}` }, "Details"))));
  }
  // Health shows the robot chosen in the tabs above (less to read); "All robots" shows the whole fleet (tester 30 Nov).
  let showAll = false;
  const allBtn = h("button", { class: "btn small", type: "button", "aria-pressed": "false" }, "Show all 4 robots");
  const fleetTitle = h("span", {}, "");
  filterFleet = () => {
    for (const card of fleet.children) card.hidden = !showAll && card.dataset.id !== state.robot;
    fleet.classList.toggle("rb-fleet-one", !showAll);
    fleetTitle.textContent = showAll ? "all robots" : state.robot || "";
    allBtn.textContent = showAll ? `Show only ${state.robot}` : `Show all ${data.robots.length} robots`;
    allBtn.setAttribute("aria-pressed", String(showAll));
  };
  allBtn.onclick = () => { showAll = !showAll; filterFleet(); };
  page.append(h("div", { class: "rb-h2 row gap wrap" }, h("h2", { style: "margin:0" }, "Robot health · ", fleetTitle),
    h("span", { class: "dim small grow" }, "the robot chosen above; J2 (the shoulder) carries the most load"), allBtn), fleet);
  filterFleet();

  // ---------------------------------------------------------------- weld sharing (what-if)
  const ws = data.weld_share;
  const allocBar = h("div", { class: "rb-alloc", role: "img" });
  const drawAlloc = (a) => {
    allocBar.innerHTML = "";
    allocBar.setAttribute("aria-label", `RBT-702 does ${Math.round(a * 100)} % of the weld spots, RBT-703 ${Math.round((1 - a) * 100)} %`);
    allocBar.append(h("i", { class: "a", style: `width:${a * 100}%` }, `RBT-702 · ${Math.round(a * 100)} %`), h("i", { class: "b", style: `width:${(1 - a) * 100}%` }, `RBT-703 · ${Math.round((1 - a) * 100)} %`));
  };
  drawAlloc(ws["RBT-702"]);
  const slider = h("input", { type: "range", min: 0, max: 25, step: 5, value: 20, "aria-label": "Share of RBT-702's weld spots to move to RBT-703 (percent)" });
  const sliderOut = h("output", { class: "num" }, "20 %");
  const wsOut = h("div", { class: "rb-ws-out" });
  let wsTimer;
  const runWs = async () => {
    const share = +slider.value / 100;
    sliderOut.textContent = `${slider.value} %`;
    wsOut.classList.add("busy");
    try {
      const r = await api.post("/api/robots/rebalance", { share });
      drawAlloc(r.after.share_702);
      wsOut.innerHTML = "";
      const cmp = (label, a, b, fmt, better) => h("div", { class: "rb-cmp" }, h("span", { class: "tiny dim" }, label),
        h("div", { class: "num" }, h("s", { class: "dim" }, fmt(a)), " → ", h("b", { class: better(a, b) ? "lv-ok" : "" }, fmt(b))));
      wsOut.append(
        cmp("Weld spots off target", r.before.weld_defect_pct, r.after.weld_defect_pct, (v) => `${num(v, 2)} %`, (a, b) => b < a),
        cmp("Faulty trays per day", r.before.defect_trays_24h, r.after.defect_trays_24h, (v) => num(v, 1), (a, b) => b < a),
        cmp("Trays per hour (line)", r.before.trays_per_h, r.after.trays_per_h, (v) => num(v, 1), (a, b) => b >= a - 0.05),
        h("div", { class: "rb-cmp" }, h("span", { class: "tiny dim" }, "Time before J2 trips"), h("div", { class: "num" }, h("b", { class: r.trip_gain_h > 0 ? "lv-ok" : "" }, r.trip_gain_h != null ? `+${num(r.trip_gain_h, 1)} h more` : "–"))),
        h("div", { class: "rb-cmp" }, h("span", { class: "tiny dim" }, "Money per day"), h("div", { class: "num" }, h("b", { class: r.net_usd_24h > 0 ? "lv-ok" : "" }, `${r.net_usd_24h >= 0 ? "+" : ""}${money(r.net_usd_24h)}`))),
        h("p", { class: "small dim rb-ws-explain" }, `${r.explain} The new reducer can be here in ${r.spare_eta_h} h, so this buys time to repair it in a planned stop instead of a breakdown.`));
    } catch (e) { wsOut.textContent = e.message; }
    wsOut.classList.remove("busy");
  };
  slider.addEventListener("input", () => { sliderOut.textContent = `${slider.value} %`; clearTimeout(wsTimer); wsTimer = setTimeout(runWs, 250); });
  page.append(h("section", { class: "panel rb-share", id: "rb-share", tabindex: "-1" },
    h("div", { class: "rb-share-head" },
      h("div", {}, h("h2", {}, "Share weld spots between twin robots"),
        h("p", { class: "small dim" }, "RBT-702 and RBT-703 weld the same tray from both sides, so either can take some of the other's spots. Move spots away from the worn robot and the simulator shows what happens. This is a what-if: nothing in the plant changes until a person approves a plan in the Agent walk.")),
      h("label", { class: "rb-slider" }, h("span", { class: "small" }, "Move from RBT-702 to RBT-703"), slider, sliderOut)),
    allocBar, wsOut,
    h("a", { class: "btn small", href: "#/walk" }, "Make it a plan: open the Agent walk")));
  runWs();

  // ---------------------------------------------------------------- AMRs
  const amrs = h("section", { class: "rb-amrs" });
  for (const a of data.amrs) {
    const lvl = a.battery_pct < 25 ? "alarm" : a.battery_pct < 40 ? "watch" : "ok";
    amrs.append(h("div", { class: "panel rb-amr" },
      h("div", { class: "rb-amr-ico", "aria-hidden": "true" }, "▭"),
      h("div", { class: "grow", style: "min-width:0" }, h("div", { class: "row gap" }, h("b", {}, a.id), h("span", { class: "tiny dim" }, a.charging ? "charging" : a.state === "to-charger" ? "going to charge" : "on a mission")),
        h("div", { class: "small rb-ellipsis" }, a.mission)),
      h("div", { class: "rb-batt", title: `Battery ${a.battery_pct} %` }, h("i", { class: `lv-${lvl}`, style: `width:${a.battery_pct}%` }), h("span", { class: "num tiny" }, `${Math.round(a.battery_pct)} %`))));
  }
  page.append(h("h2", { class: "rb-h2" }, "Self-driving carts (AMRs) ", h("span", { class: "dim small" }, "carry trays between cells and charge themselves")), amrs);

  // ---------------------------------------------------------------- deployed programs + glossary
  const hist = h("section", { class: "panel pad rb-hist" });
  const drawHist = async () => {
    try {
      const d = await api.get("/api/robots/programs");
      hist.innerHTML = "";
      hist.append(h("h2", {}, "Programs written here"));
      if (!d.programs.length) { hist.append(h("p", { class: "small dim" }, "None yet. Write one above: each draft and each approval is saved in the audit log (Trust).")); return; }
      for (const p of d.programs.slice(0, 8)) {
        hist.append(h("div", { class: "rb-hist-row" },
          h("span", { class: `status ${p.status === "approved" ? "st-ok" : p.ok ? "st-watch" : "st-alarm"}` }, p.status === "approved" ? `Deployed by ${p.approved_by}` : p.ok ? "Draft" : "Blocked"),
          h("b", { class: "num" }, p.robot_id), h("span", { class: "grow small rb-ellipsis" }, `“${p.instruction}”`),
          h("span", { class: "tiny dim num" }, `${p.steps.length} steps · ${p.cycle_s} s`)));
      }
    } catch (e) {}
  };
  drawHist();
  const gl = h("section", { class: "panel pad rb-gloss" }, h("h2", {}, "Robotics in plain words"),
    h("dl", {}, ...data.glossary.flatMap((g) => [h("dt", {}, g.term), h("dd", { class: "small dim" }, g.plain)])));
  page.append(h("div", { class: "rb-foot" }, hist, gl));

  // ---------------------------------------------------------------- Talk to program panel
  function buildTalk() {
    const ta = h("textarea", { rows: 3, maxlength: 500, placeholder: "Say or type what the robot should do…", "aria-label": "Robot task in plain words (English or Hindi)" });
    const chips = h("div", { class: "rb-examples" });
    const robotLbl = h("b", {});
    const mic = h("button", { class: "btn small rb-mic", type: "button", title: "Speak the task", "aria-label": "Speak the task" }, "🎤");
    const langBtn = h("button", { class: "btn small", type: "button", "aria-label": "Speech language", onclick: () => { state.lang = state.lang === "en" ? "hi" : "en"; langBtn.textContent = state.lang === "en" ? "EN" : "हिं"; } }, "EN");
    const go = h("button", { class: "btn primary", type: "submit" }, "Write the program");
    const out = h("div", { class: "rb-out", "aria-live": "polite" });
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { mic.disabled = true; mic.title = "Speech input is not available in this browser"; }
    else {
      mic.onclick = () => {
        const rec = new SR(); rec.lang = state.lang === "hi" ? "hi-IN" : "en-IN"; rec.interimResults = true;
        mic.classList.add("rec"); mic.textContent = "● Listening";
        rec.onresult = (e) => { ta.value = [...e.results].map((r) => r[0].transcript).join(" "); };
        rec.onend = () => { mic.classList.remove("rec"); mic.textContent = "🎤"; };
        rec.onerror = (e) => toast(`Microphone: ${e.error}`, "info");
        rec.start();
      };
    }
    const form = h("form", { class: "rb-talk-form", onsubmit: (e) => { e.preventDefault(); write(); } },
      ta, h("div", { class: "row gap wrap" }, mic, langBtn, h("span", { class: "grow" }), go));
    const el = h("section", { class: "panel rb-talk", "aria-label": "Talk to program" },
      h("div", { class: "rb-talk-head" }, h("h2", {}, "Talk to program"), h("span", { class: "chip" }, "Gemini + safety checks")),
      h("p", { class: "small dim" }, "Today a specialist programs a robot point by point with a handheld pendant. Here you say the task for ", robotLbl, " in English or Hindi. Gemini writes the steps; the cell controller checks reach, weight, tool and people before anyone can deploy it."),
      form, chips, out);

    function setRobot(rb) {
      robotLbl.textContent = `${rb.id} · ${rb.role}`;
      chips.innerHTML = "";
      for (const ex of data.examples?.[rb.tool] || data.examples?.gripper || []) {
        chips.append(h("button", { type: "button", class: "rb-ex", onclick: () => { ta.value = ex.text; write(); } },
          h("span", { class: "chip" }, ex.lang === "hi" ? "हिं" : "EN"), h("span", {}, ex.text), ex.note ? h("em", { class: "tiny dim" }, ` (${ex.note})`) : null));
      }
    }

    let busy = false;
    async function write() {
      const text = ta.value.trim();
      if (text.length < 3) { glow(ta); toast("Say or type a task first.", "info"); return; }
      if (busy) return;
      busy = true; go.disabled = true;
      out.innerHTML = "";
      const stages = ["Understanding the instruction (Gemini, usually 10–30 s)", "Writing typed robot steps", "Checking reach, weight, tool and people zones"];
      const prog = h("ol", { class: "rb-progress" }, ...stages.map((s) => h("li", {}, s)));
      out.append(prog);
      let i = 0;
      const tm = setInterval(() => { if (i < stages.length - 1) { prog.children[i]?.classList.add("done"); i++; prog.children[i]?.classList.add("now"); } }, 6000);
      prog.children[0].classList.add("now");
      try {
        const p = await api.post("/api/robots/program", { robot_id: state.robot, instruction: text, lang: state.lang });
        clearInterval(tm);
        state.program = p;
        playBtn.disabled = false;
        show(p);
        playProgram();
        drawHist();
      } catch (e) { clearInterval(tm); out.innerHTML = ""; out.append(h("p", { class: "rb-err" }, e.message)); }
      busy = false; go.disabled = false;
    }

    function show(p) {
      out.innerHTML = "";
      const src = p.source === "gemini"
        ? h("span", { class: "chip rb-chip-gem" }, `✦ ${p.model} · ${p.cached ? "same instruction earlier, reused" : `${(p.took_ms / 1000).toFixed(1)} s`}`)
        : h("span", { class: "chip rb-chip-rules", title: p.error || "" }, "Rules engine (Gemini unreachable)");
      out.append(h("div", { class: "rb-understood" }, h("span", { class: "tiny dim" }, "Understood as"), h("p", {}, p.understood_as || "–"), h("div", { class: "row gap wrap" }, src,
        h("span", { class: "chip num" }, `cycle ${num(p.cycle_s, 1)} s`), h("span", { class: "chip num" }, `${p.steps.length} steps`))));
      const ol = h("ol", { class: "rb-steps" });
      for (const s of p.steps) {
        const o = OP[s.op] || OP.move;
        ol.append(h("li", { class: s.flags.some((f) => ["unknown station", "out of reach", "too heavy", "wrong tool", "nothing to place", "hands full"].includes(f)) ? "bad" : "" },
          h("span", { class: "rb-op", "aria-hidden": "true" }, o.ico),
          h("div", { class: "grow", style: "min-width:0" },
            h("div", {}, h("b", {}, o.word), s.op !== "home" ? ` ${s.label || s.target}` : "", s.part ? h("span", { class: "dim" }, ` · ${s.part.replace("_", " ")}`) : null,
              s.op === "weld" ? h("span", { class: "dim" }, ` · ${num(s.seconds)} spots`) : s.op === "wait" ? h("span", { class: "dim" }, ` · ${num(s.seconds)} s`) : null),
            h("div", { class: "tiny dim num" }, `${num(s.speed_pct, s.speed_pct % 1 ? 1 : 0)} % · ${num(s.speed_mm_s)} mm/s${s.dist_mm ? ` · ${num(s.dist_mm / 1000, 2)} m` : ""}`),
            s.flags.length ? h("div", { class: "row gap wrap" }, ...s.flags.map((f) => h("span", { class: `chip rb-flag ${f === "slowed for people" || f === "added" ? "fix" : "bad"}` }, f))) : null)));
      }
      out.append(h("h3", { class: "rb-h3" }, "Program"), ol);
      const ck = h("ul", { class: "rb-checks" });
      for (const c of p.checks) {
        ck.append(h("li", { class: `ck-${c.status}` }, h("span", { class: "rb-ck-ico", "aria-hidden": "true" }, c.status === "pass" ? "✓" : c.status === "fixed" ? "↻" : "✕"),
          h("div", {}, h("b", {}, c.label), h("span", { class: "tiny dim" }, c.status === "fixed" ? " · fixed automatically" : c.status === "fail" ? " · blocks deployment" : ""), h("div", { class: "tiny dim" }, c.detail))));
      }
      out.append(h("h3", { class: "rb-h3" }, "Safety checks by the cell controller"), ck);
      const name = h("input", { type: "text", placeholder: "Your name", value: rememberedName(), maxlength: 60, "aria-label": "Your name, to approve" });
      const appr = h("button", { class: "btn primary", disabled: !p.ok || p.status === "approved" }, p.status === "approved" ? `Deployed by ${p.approved_by}` : "Approve and deploy");
      appr.onclick = async () => {
        if (name.value.trim().length < 2) { glow(name); toast("Type your name: a person approves every robot program.", "info"); return; }
        rememberName(name.value.trim());
        try {
          const r = await api.post(`/api/robots/program/${p.id}/approve`, { name: name.value.trim() });
          state.program = r; appr.disabled = true; appr.textContent = `Deployed by ${r.approved_by}`;
          toast(`${r.robot_id}: program deployed to the (simulated) controller. Recorded in the audit log.`, "ok", 6000, { href: "#/trust", label: "Audit log" });
          drawHist();
        } catch (e) { toast(e.message, "err", 7000); }
      };
      out.append(h("div", { class: `rb-approve ${p.ok ? "" : "blocked"}` },
        p.ok ? h("p", { class: "small" }, "All checks pass. A person must still approve: the robot runs the program only after a named approval.")
          : h("p", { class: "small" }, h("b", {}, "Blocked: "), "fix the instruction and write it again. Unsafe programs can never be deployed, whoever asks."),
        h("div", { class: "row gap wrap" }, name, appr, watchBtn())));
    }

    function highlight(i) {
      const lis = out.querySelectorAll(".rb-steps li");
      lis.forEach((li, k) => li.classList.toggle("now", k === i));
    }
    return { el, setRobot, highlight };
  }

  selectRobot(worst?.id || "RBT-701");      // open on the robot that needs attention: the problem is the first thing seen

  const onTheme = store.on((k) => { if (k === "theme") stage3d?.buildCell(); });
  return () => { onTheme(); stage3d?.dispose(); };
}

function kpi(label, value, sub, tone = "", go = null) {
  const kids = [h("div", { class: "label" }, label), h("div", { class: "value" }, value), h("div", { class: "sub" }, sub)];
  const cls = `kpi rb-kpi${tone ? ` tone-${tone}` : ""}`;
  if (typeof go === "string") return h("a", { class: cls, href: go }, ...kids);
  if (typeof go === "function") return h("button", { class: cls, type: "button", onclick: go }, ...kids);
  return h("div", { class: cls }, ...kids);
}
