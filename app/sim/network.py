"""Supply network of the fictional company: suppliers (tier 1 and tier 2), ports, customers, lanes, risk and drills.

Everything here is invented for the demo. Supplier and customer names are fictional; the cities, ports and highways
are real places so the map reads true. Numbers are plausible orders of magnitude, not quotes from any real firm.

Money is in US dollars like the rest of the simulator (the web app shows it in rupees). Freight emissions use typical
published intensity factors (kg CO2e per tonne-km), rounded from the UK DESNZ/DEFRA 2023 freight conversion factors:
road HGV (average laden) ≈ 0.105, rail freight ≈ 0.028, container ship ≈ 0.016, air freight (long haul, no RF) ≈ 0.60.
They are estimates for comparing options, not a carbon inventory.

Every disruption drill is deterministic: the same plant clock gives the same impact and the same recommended option.
The recommendation uses one transparent rule, shown in the app:
    expected cost = option cost + money still at risk after the option × 35 % (lost contribution and late penalties)
                    + CO2e × $0.10 per kg (internal carbon price)
and the option with the lowest expected cost is recommended.
"""
import math

from .catalog import CUSTOMERS, MACHINES, PLANTS, PRODUCTS, SPARES
from .plant import ANCHOR, H

DAY = 24 * H
CO2_KG_PER_TKM = {"road": 0.105, "rail": 0.028, "sea": 0.016, "air": 0.60}
CIRCUITY = {"road": 1.25, "rail": 1.3, "sea": 1.15, "air": 1.05}   # route length vs great-circle distance
PENALTY_SHARE = 0.35        # share of an at-risk order's value that is lost if it slips (contribution + penalties)
CARBON_PRICE = 0.10         # US$ per kg CO2e, internal shadow price used only to rank options
MODE_LABEL = {"road": "Road", "rail": "Rail", "sea": "Sea", "air": "Air"}

# ----------------------------------------------------------------------------------------------- places

PLANT_PLACES = {   # id: (city, lat, lon)
    "PUN": ("Pune, Maharashtra", 18.52, 73.86),
    "CHK": ("Chakan, Maharashtra", 18.76, 73.86),
    "PTH": ("Pithampur, Madhya Pradesh (near Indore)", 22.61, 75.68),
    "RAY": ("Rayong, Thailand", 12.68, 101.28),
}

# Suppliers. tier 1 sells to our plants; tier 2 sells to a tier-1 supplier. on_time = share of deliveries on time
# over the last 90 days; region = 0..15 exposure (monsoon roads, a single port, a border); alt = qualified alternate.
SUPPLIERS = {
    "S01": {"name": "Deccan Precision Bearings", "city": "Bengaluru", "lat": 12.97, "lon": 77.59, "tier": 1,
            "supplies": "Spindle bearing sets (SPB-7014)", "part": "SPB-7014", "to": ["PUN", "CHK"], "lead_d": 2.5,
            "on_time": 0.92, "region": 3, "alt": "S02", "cover_d": 1.0,
            "note": "Distributor for a European bearing maker; holds 6 sets in Bengaluru."},
    "S02": {"name": "Hosur Anti-Friction Works", "city": "Hosur", "lat": 12.74, "lon": 77.83, "tier": 1,
            "supplies": "Spindle bearing sets (alternate)", "part": "SPB-7014", "to": ["PUN"], "lead_d": 4.0,
            "on_time": 0.84, "region": 3, "alt": "S01", "cover_d": 1.0,
            "note": "Qualified alternate since 2025; slower and dearer."},
    "S03": {"name": "Coromandel Robotics Spares", "city": "Chennai", "lat": 13.08, "lon": 80.27, "tier": 1,
            "supplies": "Robot J2 RV reducers (RDC-RV80)", "part": "RDC-RV80", "to": ["PTH"], "lead_d": 3.0,
            "on_time": 0.88, "region": 6, "alt": None, "cover_d": 0.0,
            "note": "Only Indian distributor of the reducer; imports from the Japanese maker through Chennai port."},
    "S04": {"name": "Kansai Drive Systems", "city": "Osaka, Japan", "lat": 34.69, "lon": 135.50, "tier": 2,
            "supplies": "RV reducers (maker)", "part": "RDC-RV80", "to": ["S03"], "lead_d": 14.0,
            "on_time": 0.97, "region": 8, "alt": None, "cover_d": 0.0, "offmap": "Japan",
            "note": "Maker of the reducer. Sea freight to Chennai about 12 days; air to Indore about 3 days."},
    "S05": {"name": "Chao Metals", "city": "Rayong, Thailand", "lat": 12.72, "lon": 101.14, "tier": 1,
            "supplies": "Aluminium gear-housing castings (lots AL-22xx)", "part": "AL-GH7", "to": ["RAY"], "lead_d": 1.0,
            "on_time": 0.90, "region": 4, "alt": "S06", "cover_d": 2.5, "quality_incidents": 1,
            "note": "Lot AL-2210 shows porosity in our casting cells."},
    "S06": {"name": "Narmada Diecast", "city": "Dewas (Indore cluster)", "lat": 22.97, "lon": 76.05, "tier": 1,
            "supplies": "Aluminium castings and battery-tray side members", "part": "AL-SIDE", "to": ["PTH", "RAY"],
            "lead_d": 1.0, "on_time": 0.89, "region": 6, "alt": None, "cover_d": 3.0,
            "note": "Supplies Pithampur by road; approved as alternate for Rayong castings (export by sea)."},
    "S07": {"name": "Singhbhum Steel Coil", "city": "Jamshedpur", "lat": 22.80, "lon": 86.20, "tier": 1,
            "supplies": "Cold-rolled steel coil", "part": "STL-CR", "to": ["CHK", "PTH"], "lead_d": 4.0,
            "on_time": 0.93, "region": 5, "alt": None, "cover_d": 8.0,
            "note": "Ships by rail; 8 days of coil on hand at Chakan, 6 at Pithampur."},
    "S08": {"name": "Sabarmati BMS Modules", "city": "Sanand, Gujarat", "lat": 22.99, "lon": 72.38, "tier": 1,
            "supplies": "Battery-management boards and cell-sense harness", "part": "BMS-H", "to": ["PTH"],
            "lead_d": 2.0, "on_time": 0.91, "region": 4, "alt": None, "cover_d": 6.0,
            "note": "Builds boards from imported cells and chips; 10 days of cells in its own store."},
    "S09": {"name": "Pacific Cell Materials", "city": "East Asia", "lat": 31.23, "lon": 121.47, "tier": 2,
            "supplies": "Reference cells and sense ICs", "part": "CELL", "to": ["S08"], "lead_d": 18.0,
            "on_time": 0.95, "region": 12, "alt": "S10", "cover_d": 10.0, "offmap": "East Asia",
            "note": "Overseas tier-2 maker; ships through Nhava Sheva."},
    "S10": {"name": "Telangana Cell Works", "city": "Hyderabad", "lat": 17.39, "lon": 78.49, "tier": 2,
            "supplies": "Cells (alternate, qualification in progress)", "part": "CELL", "to": ["S08"], "lead_d": 3.0,
            "on_time": 0.86, "region": 3, "alt": "S09", "cover_d": 10.0,
            "note": "Indian alternate; 14-day qualification run still needed."},
    "S11": {"name": "Malwa Weld Consumables", "city": "Indore", "lat": 22.72, "lon": 75.86, "tier": 1,
            "supplies": "Spot-weld caps and shanks", "part": "WLD-CAP", "to": ["PTH"], "lead_d": 0.5,
            "on_time": 0.96, "region": 2, "alt": None, "cover_d": 5.0,
            "note": "Local supplier, 20 minutes from the plant."},
    "S12": {"name": "Konkan Returnable Packaging", "city": "Bhiwandi (Mumbai)", "lat": 19.30, "lon": 73.06, "tier": 1,
            "supplies": "Returnable crates and dunnage", "part": "PKG-RT", "to": ["PUN", "CHK", "PTH"], "lead_d": 2.0,
            "on_time": 0.90, "region": 7, "alt": None, "cover_d": 1.5,
            "note": "Crates for battery trays come up the Mumbai–Indore highway (NH-52)."},
    "S13": {"name": "Sonbhadra Aluminium", "city": "Renukoot, Uttar Pradesh", "lat": 24.20, "lon": 83.03, "tier": 2,
            "supplies": "Aluminium ingot", "part": "AL-INGOT", "to": ["S06"], "lead_d": 3.0,
            "on_time": 0.94, "region": 4, "alt": None, "cover_d": 9.0,
            "note": "Tier-2 smelter feeding Narmada Diecast by rail."},
}

PORTS = {
    "P1": {"name": "Nhava Sheva (JNPA)", "city": "Navi Mumbai", "lat": 18.95, "lon": 72.95},
    "P2": {"name": "Chennai Port", "city": "Chennai", "lat": 13.10, "lon": 80.30},
    "P3": {"name": "Laem Chabang", "city": "Chonburi, Thailand", "lat": 13.08, "lon": 100.88},
}

CUSTOMER_PLACES = {   # fictional OEMs, real cities
    "DDM": ("Aurangabad", 19.88, 75.34),
    "AEV": ("Sriperumbudur (Chennai)", 12.97, 79.95),
    "NTR": ("Jabalpur", 23.18, 79.99),
    "MKM": ("Ayutthaya, Thailand", 14.35, 100.57),
    "MEV": ("Ujjain", 23.18, 75.78),
}

# Lanes: (id, from, to, mode, days, usd_per_kg, typical kg per shipment, on_time, corridor, what)
LANES = [
    ("L01", "S01", "PUN", "road", 2.0, 0.12, 40, 0.93, "NH-48", "bearings"),
    ("L02", "S01", "CHK", "road", 2.0, 0.12, 40, 0.93, "NH-48", "bearings"),
    ("L03", "S02", "PUN", "road", 3.0, 0.14, 40, 0.86, "NH-48", "bearings (alternate)"),
    ("L04", "S04", "P2", "sea", 12.0, 0.9, 120, 0.95, "", "reducers"),
    ("L05", "P2", "S03", "road", 0.5, 0.05, 120, 0.97, "", "reducers"),
    ("L06", "S03", "PTH", "road", 3.0, 0.16, 60, 0.88, "NH-44", "reducers"),
    ("L07", "S05", "RAY", "road", 0.3, 0.03, 9000, 0.91, "", "castings"),
    ("L08", "S06", "PTH", "road", 0.3, 0.03, 6000, 0.94, "", "side members"),
    ("L09", "S06", "P1", "road", 2.0, 0.06, 8000, 0.90, "NH-52", "castings for export"),
    ("L10", "P1", "P3", "sea", 9.0, 0.11, 8000, 0.88, "", "castings for export"),
    ("L11", "P3", "RAY", "road", 0.3, 0.03, 8000, 0.95, "", "castings for export"),
    ("L12", "S07", "CHK", "rail", 4.0, 0.04, 25000, 0.92, "", "steel coil"),
    ("L13", "S07", "PTH", "rail", 3.0, 0.04, 25000, 0.93, "", "steel coil"),
    ("L14", "S08", "PTH", "road", 2.0, 0.09, 400, 0.91, "NH-47", "BMS boards"),
    ("L15", "S09", "P1", "sea", 14.0, 0.7, 900, 0.93, "", "cells"),
    ("L16", "P1", "S08", "road", 2.0, 0.07, 900, 0.92, "NH-48", "cells"),
    ("L17", "S11", "PTH", "road", 0.1, 0.02, 200, 0.97, "", "weld caps"),
    ("L18", "S12", "PUN", "road", 0.5, 0.04, 1500, 0.92, "", "crates"),
    ("L19", "S12", "PTH", "road", 2.0, 0.06, 2500, 0.88, "NH-52", "crates"),
    ("L20", "S13", "S06", "rail", 3.0, 0.03, 30000, 0.94, "", "aluminium ingot"),
    ("L21", "PUN", "PTH", "road", 0.6, 0.10, 300, 0.92, "NH-52", "inter-plant transfers"),
    ("L22", "PUN", "DDM", "road", 0.5, 0.05, 6000, 0.95, "", "cylinder heads, gears"),
    ("L23", "PUN", "NTR", "road", 2.0, 0.06, 8000, 0.93, "", "crankshafts"),
    ("L24", "CHK", "AEV", "road", 3.0, 0.07, 5000, 0.90, "NH-48", "brackets"),
    ("L25", "PTH", "MEV", "road", 0.2, 0.02, 7000, 0.97, "", "battery trays"),
    ("L26", "PTH", "AEV", "road", 3.0, 0.08, 7000, 0.89, "NH-44", "battery trays"),
    ("L27", "RAY", "MKM", "road", 0.5, 0.04, 6000, 0.94, "", "gear housings"),
]

# Which product depends on which input (a supplier part), and how many days of that input sit at the plant.
DEPENDS = {
    "CH-15": [("SPB-7014", "S01", "maintenance spare: VMC-204 spindle repair"), ("PKG-RT", "S12", "crates")],
    "CRK-T4": [("PKG-RT", "S12", "crates")],
    "GR-6": [("PKG-RT", "S12", "crates")],
    "BRK-22": [("STL-CR", "S07", "steel coil"), ("PKG-RT", "S12", "crates")],
    "GH-7": [("AL-GH7", "S05", "castings")],
    "BT-75": [("RDC-RV80", "S03", "maintenance spare: RBT-702 J2 reducer"), ("AL-SIDE", "S06", "side members"),
              ("STL-CR", "S07", "steel coil"), ("BMS-H", "S08", "BMS boards"), ("WLD-CAP", "S11", "weld caps"),
              ("PKG-RT", "S12", "crates")],
}

# Extra battery-tray orders seen by the supply network (the ERP holds SO-24140). Due hours from ANCHOR. An order the
# ERP already has is never added twice.
TRAY_ORDERS = [
    ("SO-24146", "AEV", "BT-75", 1500, 160.0, "second-source trays for the Chennai EV plant"),
]
TRAY_DAILY = 780          # trays the line ships on a normal day (both weld robots running)


def _hav_km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    x = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(x))


def place(node_id: str):
    if node_id in PLANT_PLACES:
        c, la, lo = PLANT_PLACES[node_id]
        return {"id": node_id, "type": "plant", "name": PLANTS[node_id].name, "city": c, "lat": la, "lon": lo}
    if node_id in SUPPLIERS:
        s = SUPPLIERS[node_id]
        return {"id": node_id, "type": f"supplier{s['tier']}", "name": s["name"], "city": s["city"], "lat": s["lat"],
                "lon": s["lon"], "offmap": s.get("offmap")}
    if node_id in PORTS:
        p = PORTS[node_id]
        return {"id": node_id, "type": "port", "name": p["name"], "city": p["city"], "lat": p["lat"], "lon": p["lon"]}
    if node_id in CUSTOMER_PLACES:
        c, la, lo = CUSTOMER_PLACES[node_id]
        return {"id": node_id, "type": "customer", "name": CUSTOMERS[node_id], "city": c, "lat": la, "lon": lo}
    raise KeyError(node_id)


def lane_dict(row) -> dict:
    lid, a, b, mode, days, usd_kg, kg, on_time, corridor, what = row
    pa, pb = place(a), place(b)
    km = _hav_km((pa["lat"], pa["lon"]), (pb["lat"], pb["lon"])) * CIRCUITY[mode]
    co2 = kg / 1000 * km * CO2_KG_PER_TKM[mode]
    return {"id": lid, "from": a, "to": b, "mode": mode, "days": days, "usd_per_kg": usd_kg, "kg": kg,
            "cost": round(kg * usd_kg, 2), "km": round(km), "co2_kg": round(co2, 1), "on_time": on_time,
            "corridor": corridor, "what": what}


def orders(now: float) -> list:
    """Open orders that are still in the future: the ERP orders plus the battery-tray orders."""
    from .erp import open_orders            # local import: erp imports the simulator, keep import order simple
    out = [o for o in open_orders()]
    have = {o["so"] for o in out}
    for so, cust, prod, qty, due_h, note in TRAY_ORDERS:
        if so in have:
            continue
        out.append({"so": so, "customer": CUSTOMERS[cust], "customer_code": cust, "product": prod,
                    "product_name": PRODUCTS[prod]["name"], "qty": qty, "due": ANCHOR + due_h * H,
                    "value": qty * PRODUCTS[prod]["price"], "line": PRODUCTS[prod]["line"], "note": note})
    res = []
    for o in out:
        if o["due"] > now:
            res.append({**o, "due_in_h": round((o["due"] - now) / H, 1)})
    return sorted(res, key=lambda o: o["due"])


# ----------------------------------------------------------------------------------------------- risk

def supplier_risk(sid: str) -> dict:
    """Risk 0-100 from six plain factors, each with its reason: single source (25), lead time (20), on-time record (20),
    route exposure (15), quality incidents (25) and stock cover vs lead time (20), capped at 100.
    Bands: low < 35 ≤ medium < 60 ≤ high."""
    s = SUPPLIERS[sid]
    parts, reasons = {}, []
    if s["alt"] is None:
        parts["single_source"] = 25
        reasons.append("Single source: no qualified alternate")
    elif s["alt"] and SUPPLIERS[s["alt"]]["on_time"] < 0.87:
        parts["single_source"] = 8
        reasons.append(f"Alternate ({SUPPLIERS[s['alt']]['name']}) is slower or not fully qualified")
    else:
        parts["single_source"] = 0
    parts["lead_time"] = round(min(20.0, s["lead_d"] * 1.2), 1)
    if s["lead_d"] >= 7:
        reasons.append(f"Long lead time: {s['lead_d']:g} days")
    parts["on_time"] = round(min(20.0, (1 - s["on_time"]) * 100 * 0.8), 1)
    if s["on_time"] < 0.9:
        reasons.append(f"On time only {round(s['on_time'] * 100)} % of deliveries")
    parts["region"] = s["region"]
    if s["region"] >= 6:
        reasons.append("Exposed route: " + ("overseas port and border" if s.get("offmap") else
                                            "monsoon-prone highway or a single port"))
    qi = s.get("quality_incidents", 0)
    parts["quality"] = min(25, 25 * qi)
    if qi:
        reasons.insert(0, f"{qi} quality incident in the last 90 days" if qi == 1 else f"{qi} quality incidents in 90 days")
    cover, lead = s["cover_d"], s["lead_d"]
    parts["cover"] = round(20 * max(0.0, 1 - cover / lead), 1) if lead > 0 else 0.0
    if cover < lead:
        reasons.append(f"Stock covers {cover:g} days but a new delivery takes {lead:g}")
    score = round(min(100.0, sum(parts.values())), 1)
    band = "high" if score >= 60 else "medium" if score >= 35 else "low"
    if not reasons:
        reasons.append("Reliable, close and well stocked")
    return {"score": score, "band": band, "parts": parts, "reasons": reasons}


def dependents(sid: str) -> list:
    """Products that need this supplier, directly or through a tier-1 supplier it feeds."""
    feeds = {sid} | {k for k, v in SUPPLIERS.items() if sid in v["to"]}            # itself, or the tier-1 it feeds
    feeds |= {x for x in SUPPLIERS[sid]["to"] if x in SUPPLIERS}
    return sorted({p for p, deps in DEPENDS.items() for _, s, _ in deps if s in feeds or s == sid})


def network(now: float) -> dict:
    nodes = [place(p) for p in PLANT_PLACES] + [place(s) for s in SUPPLIERS] + [place(p) for p in PORTS] + \
            [place(c) for c in CUSTOMER_PLACES]
    risk = {sid: supplier_risk(sid) for sid in SUPPLIERS}
    for n in nodes:
        if n["id"] in risk:
            s = SUPPLIERS[n["id"]]
            n.update({"risk": risk[n["id"]], "supplies": s["supplies"], "lead_d": s["lead_d"], "on_time": s["on_time"],
                      "cover_d": s["cover_d"], "tier": s["tier"], "alt": s["alt"], "note": s["note"],
                      "feeds": s["to"], "products": dependents(n["id"])})
    lanes = [lane_dict(r) for r in LANES]
    ords = orders(now)
    high = {sid for sid, r in risk.items() if r["band"] == "high"}
    at_risk_orders = [o for o in ords if any(s in high for _, s, _ in DEPENDS.get(o["product"], []))]
    t1 = [s for s in SUPPLIERS.values() if s["tier"] == 1]
    weekly_co2 = sum(l["co2_kg"] * (7 / max(1.0, l["days"])) for l in lanes if l["from"] in SUPPLIERS or l["from"] in PORTS)
    kpis = {
        "suppliers": len(SUPPLIERS), "tier1": len(t1), "tier2": len(SUPPLIERS) - len(t1),
        "single_source": sum(1 for s in t1 if s["alt"] is None),
        "cover_days": round(sum(s["cover_d"] for s in t1) / len(t1), 1),
        "high_risk": len(high),
        "value_exposed": round(sum(o["value"] for o in at_risk_orders), 0),
        "orders_exposed": len(at_risk_orders),
        "inbound_co2_t_week": round(weekly_co2 / 1000, 1),
        "lanes": len(lanes),
    }
    return {"now": now, "nodes": nodes, "lanes": lanes, "orders": ords, "kpis": kpis,
            "depends": {p: [{"part": a, "supplier": s, "what": w} for a, s, w in d] for p, d in DEPENDS.items()},
            "co2_factors": CO2_KG_PER_TKM, "rule": RULE_TEXT}


RULE_TEXT = ("Expected cost = option cost + money still at risk after the option × 35 % (lost contribution and late "
             "penalties) + CO2e × US$0.10 per kg. Lowest expected cost is recommended.")


# ----------------------------------------------------------------------------------------------- drills

SCENARIOS = {
    "monsoon_nh52": {"title": "Monsoon flood closes the Mumbai–Indore highway (NH-52) for 3 days", "icon": "🌧",
                     "short": "Highway closed near Sendhwa ghat", "days": 3.0},
    "reducer_stockout": {"title": "Chennai reducer distributor is out of stock", "icon": "⚙",
                         "short": "No RV-80E reducer in India", "days": 12.0},
    "lot_al2210": {"title": "Casting lot AL-2210 fails (porosity) at Chao Metals", "icon": "◎",
                   "short": "Bad casting lot in Rayong", "days": 2.0},
    "port_nhava": {"title": "Nhava Sheva port congestion adds 5 days", "icon": "⚓",
                   "short": "Port backlog at JNPA", "days": 5.0},
    "cell_export": {"title": "Overseas cell maker halts exports for 30 days", "icon": "🔋",
                    "short": "Tier-2 export restriction", "days": 30.0},
}


def scenarios() -> list:
    return [{"id": k, **v} for k, v in SCENARIOS.items()]


def _robot_trip_h(world, now: float) -> float:
    """Hours until RBT-702 trips on reducer wear, from the live condition model (p50); 999 if it is not wearing."""
    try:
        from ..analytics.snapshot import machine_state
        st = machine_state(world, "RBT-702", now)
        ttf = (st.get("ttf") or {}).get("to_trip_h") or {}
        return float(ttf.get("p50") or 999.0)
    except Exception:                         # the drill must never fail because of the condition model
        return 60.0


def _at_risk(ords, products, cover_h, gap_h, why, catchup_h=96.0):
    """Orders for these products that need production after the stock runs out and before the line can catch up."""
    out = []
    for o in ords:
        if o["product"] not in products or gap_h <= 0:
            continue
        due = o["due_in_h"]
        if due <= cover_h or due > cover_h + gap_h + catchup_h:
            continue
        # The order slips by the production time lost before its due time (the part of the gap that falls before it).
        overlap = min(due, cover_h + gap_h) - cover_h
        delay = round(max(0.5, overlap / 24), 1)
        out.append({"so": o["so"], "customer": o["customer"], "product": o["product"], "product_name": o["product_name"],
                    "qty": o["qty"], "due": o["due"], "due_in_h": due, "value": o["value"], "delay_days": delay, "why": why})
    return out


def _opt(oid, label, kind, cost, delay_days, co2_kg, recovers, note, value_at_risk, mode=None):
    residual = value_at_risk * (1 - recovers) * PENALTY_SHARE
    expected = cost + residual + co2_kg * CARBON_PRICE
    return {"id": oid, "label": label, "kind": kind, "mode": mode, "cost": round(cost), "delay_days": delay_days,
            "co2_kg": round(co2_kg), "recovers": recovers, "note": note,
            "expected": {"option_cost": round(cost), "residual_risk": round(residual), "carbon": round(co2_kg * CARBON_PRICE),
                         "total": round(expected)}}


def _co2(mode, kg, km):
    return kg / 1000 * km * CO2_KG_PER_TKM[mode]


def disrupt(scenario: str, world, now: float) -> dict:
    if scenario not in SCENARIOS:
        raise KeyError(scenario)
    sc = SCENARIOS[scenario]
    ords = orders(now)
    lanes = {r[0]: lane_dict(r) for r in LANES}
    gap_h = sc["days"] * 24
    affected_lanes, affected_nodes, parts_short, at_risk, notes = [], [], [], [], []

    if scenario == "monsoon_nh52":
        affected_lanes = [l for l, d in lanes.items() if d["corridor"] == "NH-52"]
        affected_nodes = ["S12", "S06", "PTH"]
        crates = SUPPLIERS["S12"]["cover_d"] * 24
        parts_short.append({"part": "PKG-RT", "name": "Returnable crates for battery trays", "plant": "PTH",
                            "cover_days": SUPPLIERS["S12"]["cover_d"], "need_days": sc["days"],
                            "short_days": round(sc["days"] - SUPPLIERS["S12"]["cover_d"], 1)})
        trip = _robot_trip_h(world, now)
        notes.append(f"The spare J2 reducer for RBT-702 was to come from Pune on this highway; RBT-702 has about "
                     f"{trip:.0f} h before it trips.")
        if trip < gap_h + 14:
            parts_short.append({"part": "RDC-RV80", "name": "J2 RV reducer for RBT-702 (transfer from Pune)", "plant": "PTH",
                                "cover_days": round(trip / 24, 1), "need_days": round((gap_h + 14) / 24, 1),
                                "short_days": round((gap_h + 14 - trip) / 24, 1)})
        at_risk = _at_risk(ords, {"BT-75"}, crates, gap_h - crates, "No crates to ship finished battery trays")
        var = sum(o["value"] for o in at_risk)
        km_alt = lanes["L19"]["km"] * 1.35
        options = [
            _opt("reroute_nh47", "Re-route crates and the reducer via Ahmedabad–Godhra (NH-47)", "re-route", 1450, 1.0,
                 _co2("road", 2800, km_alt), 0.92, "One extra day by road; avoids the flooded ghat.", var, "road"),
            _opt("local_packaging", "Buy one-way packaging in Indore for 3 days, air-courier the reducer", "local buy",
                 3100 + 900, 0.0, _co2("road", 2500, 30) + _co2("air", 60, 520) + 1300, 1.0,
                 "Ships on time; one-way cardboard adds waste (counted as CO2e).", var),
            _opt("rail_bhopal", "Send crates by rail via Bhopal", "re-route", 900, 2.5,
                 _co2("rail", 2800, lanes["L19"]["km"] * 1.5), 0.55, "Cheapest, but crates arrive after day 2.", var, "rail"),
            _opt("wait", "Wait for the road to reopen", "wait", 0, sc["days"], 0, 0.0,
                 "Trays pile up; RBT-702 keeps wearing without its spare.", var),
        ]
    elif scenario == "reducer_stockout":
        affected_lanes, affected_nodes = ["L04", "L05", "L06"], ["S03", "S04", "PTH"]
        trip = _robot_trip_h(world, now)
        need = lanes["L04"]["days"] + lanes["L05"]["days"] + lanes["L06"]["days"]
        parts_short.append({"part": "RDC-RV80", "name": "J2 RV reducer RV-80E (robot)", "plant": "PTH",
                            "cover_days": round(trip / 24, 1), "need_days": need, "short_days": round(need - trip / 24, 1)})
        notes.append(f"RBT-702 trips in about {trip:.0f} h (condition model, p50). A reducer by sea takes {need:g} days. "
                     f"Pune holds one spare ({SPARES['RDC-RV80']['transfer_h']['PUN']} h away by road).")
        lost_days = max(0.0, need - trip / 24)
        # one weld robot down halves the line until the reducer arrives
        at_risk = _at_risk(ords, {"BT-75"}, trip, lost_days * 24, "Weld robot RBT-702 down: line at half speed", catchup_h=240)
        var = sum(o["value"] for o in at_risk)
        options = [
            _opt("transfer_pune", "Transfer Pune's spare reducer by road (14 h), repair in the off-peak window", "inter-plant transfer",
                 SPARES["RDC-RV80"]["price"] * 0.0 + 260, 0.6, _co2("road", 60, lanes["L21"]["km"]), 1.0,
                 "Pune then orders a replacement by sea for its own shelf.", var, "road"),
            _opt("air_japan", "Air-freight a new reducer from Japan to Indore", "air freight", 2350 + 1650, 3.0,
                 _co2("air", 60, 5900), 0.95, "Fast but expensive and carbon-heavy.", var, "air"),
            _opt("slow_rebalance", "Slow RBT-702 to 80 % and move weld points to RBT-703 until sea freight lands",
                 "safety measure", 640, 0.0, 0, 0.6, "Buys about 40 % more life; output drops about 10 %.", var),
            _opt("cannibalise", "Borrow the J2 reducer from palletising robot RBT-704; palletise by hand for 2 shifts",
                 "cannibalise", 420, 0.3, 0, 0.9, "Uses 6 extra people for two shifts; RBT-704 waits for sea freight.", var),
        ]
    elif scenario == "lot_al2210":
        affected_lanes, affected_nodes = ["L07"], ["S05", "RAY"]
        cover_h = 0.4 * 24          # good castings left after quarantining the lot
        parts_short.append({"part": "AL-GH7", "name": "Gear-housing castings (lot AL-2210 quarantined)", "plant": "RAY",
                            "cover_days": 0.4, "need_days": 2.0, "short_days": 1.6})
        notes.append("Porosity scrap at 3.4 % on DIE-501/502 traced to lot AL-2210 (Quality agent, Gemini vision).")
        at_risk = _at_risk(ords, {"GH-7"}, cover_h, 2.0 * 24, "Castings quarantined; export sea cut-off", catchup_h=120)
        var = sum(o["value"] for o in at_risk)
        options = [
            _opt("lot_al2214", "Switch to lot AL-2214 from the same supplier (released today)", "next lot", 300, 0.5,
                 _co2("road", 9000, 22), 0.95, "Same supplier: ask for its porosity X-ray report first.", var, "road"),
            _opt("xray_sort", "100 % X-ray sort lot AL-2210 and use the good castings", "inspection", 1900, 0.8, 0, 0.85,
                 "About 96.6 % of the lot is usable; costs inspection hours.", var),
            _opt("air_narmada", "Air-freight castings from Narmada Diecast (Dewas)", "alternate supplier", 9800, 2.0,
                 _co2("air", 3000, 2900), 0.7, "Approved alternate; air freight is costly.", var, "air"),
            _opt("sea_narmada", "Ship castings from Narmada Diecast by sea", "alternate supplier", 1100, 12.0,
                 _co2("sea", 8000, lanes["L10"]["km"]) + _co2("road", 8000, lanes["L09"]["km"]), 0.1,
                 "Too slow for this order; fine for building safety stock.", var, "sea"),
        ]
    elif scenario == "port_nhava":
        affected_lanes = [l for l, d in lanes.items() if "P1" in (d["from"], d["to"])]
        affected_nodes = ["P1", "S08", "S09", "PTH"]
        cells_cover = SUPPLIERS["S08"]["cover_d"] + SUPPLIERS["S09"]["cover_d"] * 0.4   # in-transit + S08 store
        parts_short.append({"part": "CELL", "name": "Cells for BMS boards (container held at JNPA)", "plant": "S08",
                            "cover_days": round(cells_cover, 1), "need_days": 5.0, "short_days": round(max(0, 5 - cells_cover), 1)})
        notes.append("Sabarmati BMS holds enough cells to keep building for "
                     f"{cells_cover:.0f} days, so the 5-day delay is absorbed if nothing else slips.")
        at_risk = _at_risk(ords, {"BT-75"}, cells_cover * 24 + SUPPLIERS["S08"]["cover_d"] * 24, 5 * 24, "BMS boards late")
        var = max(sum(o["value"] for o in at_risk), TRAY_DAILY * PRODUCTS["BT-75"]["price"] * 1.0)
        options = [
            _opt("mundra", "Re-route the next cell container through Mundra port", "re-route", 1200, 1.5,
                 _co2("road", 900, 420), 0.9, "Gujarat port closer to Sanand; one extra day of paperwork.", var, "sea"),
            _opt("buffer", "Draw down safety stock and pre-build boards at Sabarmati", "safety stock", 350, 0.0, 0, 0.8,
                 "Uses 4 days of buffer that must be rebuilt next month.", var),
            _opt("air_cells", "Air-freight a cell top-up to Ahmedabad", "air freight", 5200, 0.5,
                 _co2("air", 900, 4900), 1.0, "Expensive; only if the port slips further.", var, "air"),
        ]
    else:   # cell_export
        affected_lanes, affected_nodes = ["L15", "L16"], ["S09", "S08", "PTH"]
        cover = SUPPLIERS["S08"]["cover_d"] + SUPPLIERS["S09"]["cover_d"]      # boards at PTH + cells at S08
        parts_short.append({"part": "CELL", "name": "Cells for BMS boards (tier-2 export halt)", "plant": "S08",
                            "cover_days": cover, "need_days": 30.0, "short_days": round(30 - cover, 1)})
        notes.append(f"Boards at Pithampur plus cells at Sabarmati cover {cover:g} days; after that BT-75 output stops. "
                     "Open orders are safe; the next month's schedule is not.")
        at_risk = _at_risk(ords, {"BT-75"}, cover * 24, (30 - cover) * 24, "BMS boards run out after day 16")
        var = round(TRAY_DAILY * PRODUCTS["BT-75"]["price"] * (30 - cover))       # forward schedule beyond cover
        options = [
            _opt("qualify_t10", "Fast-track Telangana Cell Works (Hyderabad): 14-day qualification run now", "alternate supplier",
                 18000, 0.0, _co2("road", 900, 600) * 4, 0.95, "Indian tier-2 source; cells cost about 6 % more.", var, "road"),
            _opt("spot_trader", "Spot-buy cells from a trader at +22 %", "spot buy", 61000, 0.0, _co2("sea", 900, 6800), 0.85,
                 "Quality and traceability risk; needs incoming inspection.", var, "sea"),
            _opt("prioritise", "Cut the BT-75 rate to 60 % and keep MEV launch orders first", "re-plan", 4000, 0.0, 0, 0.55,
                 "Protects the launch customer; others slip.", var),
            _opt("redesign", "Redesign the BMS board for a second cell chemistry", "redesign", 42000, 60.0, 0, 0.2,
                 "Right long-term answer, too slow for this event.", var),
        ]

    value_at_risk = sum(o["value"] for o in at_risk)
    if scenario in ("cell_export", "port_nhava"):
        value_at_risk = max(value_at_risk, var)
    best = min(options, key=lambda o: o["expected"]["total"])
    for o in options:
        o["recommended"] = o is best
    delay = max([p["short_days"] for p in parts_short] + [0.0])
    summary = (f"{sc['title']}. {len(at_risk)} open order(s) at risk"
               + (f" ({', '.join(o['so'] for o in at_risk)})" if at_risk else "")
               + f"; recommended: {best['label']}.")
    return {"scenario": scenario, "title": sc["title"], "icon": sc["icon"], "days": sc["days"], "now": now,
            "affected_lanes": affected_lanes, "affected_nodes": affected_nodes, "parts_short": parts_short,
            "orders_at_risk": at_risk, "value_at_risk": round(value_at_risk), "delay_days": round(max(0.0, delay), 1),
            "options": options, "recommended": best["id"], "notes": notes, "rule": RULE_TEXT, "summary": summary}
