import { COMPONENT_CATALOG, LED_SPECS } from '../data/catalog';
import {
  runAcBodeSweep,
  runDcSweep,
  runTransientAnalysis,
  type BodeResult,
  type DcSweepResult,
  type TransientResult,
} from './analysis';
import {
  buildOrthogonalWires,
  createComponentId,
  createWireId,
  getComponentPins,
  getNextLabel,
  pointKey,
  snapToGrid,
} from './geometry';
import type {
  CircuitComponent,
  CircuitData,
  ComponentType,
  Rotation,
  SimulationSnapshot,
  Wire,
} from '../types/circuit';

/* ============================================================
 * 1. E12 Standard Value Helper & One-Click Fault Auto-Fix
 * ============================================================ */

const E12_SERIES = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];

export function nextE12Value(targetOhms: number): number {
  if (!Number.isFinite(targetOhms) || targetOhms <= 1) return 1;
  const exp = Math.floor(Math.log10(targetOhms));
  const scaled = targetOhms / Math.pow(10, exp);
  for (const m of E12_SERIES) {
    if (m >= scaled - 1e-6) return Number((m * Math.pow(10, exp)).toPrecision(3));
  }
  return Number((1.0 * Math.pow(10, exp + 1)).toPrecision(3));
}

export interface FaultFix {
  id: string;
  faultId: string;
  componentId?: string;
  severity: 'error' | 'warning';
  title: string;
  detail: string;
  apply: (circuit: CircuitData) => CircuitData;
}

function buildNetUnion(circuit: CircuitData) {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    if (!parent.has(k)) parent.set(k, k);
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let cur = k;
    while (cur !== r) {
      const nxt = parent.get(cur)!;
      parent.set(cur, r);
      cur = nxt;
    }
    return r;
  };
  const unite = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const allPts: Array<{ key: string; x: number; y: number }> = [];
  const seen = new Set<string>();
  const addPt = (x: number, y: number) => {
    const k = pointKey(x, y);
    find(k);
    if (!seen.has(k)) {
      seen.add(k);
      allPts.push({ key: k, x: Math.round(x), y: Math.round(y) });
    }
    return k;
  };

  for (const c of circuit.components) {
    for (const p of getComponentPins(c)) addPt(p.x, p.y);
  }
  for (const w of circuit.wires) {
    unite(addPt(w.x1, w.y1), addPt(w.x2, w.y2));
  }
  // Merge pins/endpoints that land on axis-aligned wires
  for (const w of circuit.wires) {
    const minX = Math.min(w.x1, w.x2) - 1;
    const maxX = Math.max(w.x1, w.x2) + 1;
    const minY = Math.min(w.y1, w.y2) - 1;
    const maxY = Math.max(w.y1, w.y2) + 1;
    const anchor = pointKey(w.x1, w.y1);
    for (const pt of allPts) {
      if (
        (Math.abs(w.x1 - w.x2) <= 1 && Math.abs(pt.x - w.x1) <= 1 && pt.y >= minY && pt.y <= maxY) ||
        (Math.abs(w.y1 - w.y2) <= 1 && Math.abs(pt.y - w.y1) <= 1 && pt.x >= minX && pt.x <= maxX)
      ) {
        unite(pt.key, anchor);
      }
    }
  }
  return { find };
}

function estimateSourceVoltage(circuit: CircuitData): number {
  let maxV = 0;
  for (const c of circuit.components) {
    if (
      c.type === 'battery' ||
      c.type === 'vcc' ||
      c.type === 'ac_source' ||
      c.type === 'square_source' ||
      c.type === 'triangle_source'
    ) {
      maxV = Math.max(maxV, Math.abs(c.value));
    }
  }
  return maxV > 0 ? maxV : 9;
}

export function computeFaultFixes(
  circuit: CircuitData,
  snapshot: SimulationSnapshot | null
): FaultFix[] {
  if (!snapshot) return [];
  const fixes: FaultFix[] = [];
  const seenKey = new Set<string>();
  const { find } = buildNetUnion(circuit);
  const compById = new Map(circuit.components.map((c) => [c.id, c]));

  const pushFix = (fix: FaultFix) => {
    const key = `${fix.componentId ?? 'global'}|${fix.title}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    fixes.push(fix);
  };

  for (const fault of snapshot.faults) {
    if (fault.severity === 'info') continue;
    const comp = fault.componentId ? compById.get(fault.componentId) : undefined;
    const reading = comp ? snapshot.components[comp.id] : undefined;
    const msg = fault.message.toLowerCase();

    // 1. Reverse-biased LED -> Rotate 180°
    if (comp && comp.type === 'led' && msg.includes('reverse')) {
      pushFix({
        id: `fix_rev_${comp.id}`,
        faultId: fault.id,
        componentId: comp.id,
        severity: fault.severity,
        title: `Flip ${comp.label} polarity (180°)`,
        detail: `Rotate ${comp.label} so current flows Anode → Cathode.`,
        apply: (prev) => ({
          ...prev,
          components: prev.components.map((c) =>
            c.id === comp.id ? { ...c, rotation: ((c.rotation + 180) % 360) as Rotation } : c
          ),
        }),
      });
      continue;
    }

    // 2. LED over-current -> raise series resistor OR splice a safe resistor in series
    if (comp && comp.type === 'led' && (msg.includes('over-current') || msg.includes('30 ma') || msg.includes('exceeds') || msg.includes('rating'))) {
      const vs = estimateSourceVoltage(circuit);
      const vf = LED_SPECS[comp.color ?? 'red']?.vf ?? 2.0;
      const safeR = Math.max(220, nextE12Value(Math.max(100, (vs - vf) / 0.015)));
      const ledPins = getComponentPins(comp);
      const ledNets = new Set(ledPins.map((p) => find(pointKey(p.x, p.y))));
      // Look for any resistor sharing a net with the LED
      const seriesRes = circuit.components.find((other) => {
        if (other.type !== 'resistor') return false;
        const rPins = getComponentPins(other);
        return rPins.some((p) => ledNets.has(find(pointKey(p.x, p.y))));
      });

      if (seriesRes && seriesRes.value < safeR) {
        pushFix({
          id: `fix_led_r_${comp.id}`,
          faultId: fault.id,
          componentId: comp.id,
          severity: fault.severity,
          title: `Set ${seriesRes.label} to ${safeR}Ω`,
          detail: `Limits ${comp.label} current to ~15 mA at ${vs.toFixed(1)}V supply.`,
          apply: (prev) => ({
            ...prev,
            components: prev.components.map((c) =>
              c.id === seriesRes.id ? { ...c, value: safeR } : c
            ),
          }),
        });
      } else {
        // Insert a safe series resistor connected directly to LED anode pin
        pushFix({
          id: `fix_led_ins_${comp.id}`,
          faultId: fault.id,
          componentId: comp.id,
          severity: fault.severity,
          title: `Add ${safeR}Ω series resistor`,
          detail: `Protects ${comp.label} by inserting a current-limiting resistor in series.`,
          apply: (prev) => {
            const target = prev.components.find((c) => c.id === comp.id);
            if (!target) return prev;
            const pins = getComponentPins(target);
            const anode = pins[0];
            if (!anode) return prev;
            const newResId = createComponentId();
            const newResLabel = getNextLabel('resistor', prev.components);
            const shiftX = anode.x < target.x ? -100 : 100;
            const shiftY = anode.y < target.y ? -100 : 100;
            const isHoriz = Math.abs(anode.x - target.x) >= Math.abs(anode.y - target.y);
            const rx = isHoriz ? snapToGrid(target.x + shiftX) : snapToGrid(target.x);
            const ry = isHoriz ? snapToGrid(target.y) : snapToGrid(target.y + shiftY);
            const rot: Rotation = isHoriz ? 0 : 90;
            const resComp: CircuitComponent = {
              id: newResId,
              type: 'resistor',
              label: newResLabel,
              x: rx,
              y: ry,
              rotation: rot,
              value: safeR,
            };
            const resPins = getComponentPins(resComp);
            // Redirect wires that previously touched `anode` to the far pin of the resistor
            const d0 = Math.hypot(resPins[0].x - anode.x, resPins[0].y - anode.y);
            const nearPin = d0 < Math.hypot(resPins[1].x - anode.x, resPins[1].y - anode.y) ? resPins[0] : resPins[1];
            const farPin = nearPin === resPins[0] ? resPins[1] : resPins[0];
            const updatedWires: Wire[] = prev.wires.map((w) => {
              const p1Match = pointKey(w.x1, w.y1) === pointKey(anode.x, anode.y);
              const p2Match = pointKey(w.x2, w.y2) === pointKey(anode.x, anode.y);
              if (!p1Match && !p2Match) return w;
              return {
                ...w,
                x1: p1Match ? farPin.x : w.x1,
                y1: p1Match ? farPin.y : w.y1,
                x2: p2Match ? farPin.x : w.x2,
                y2: p2Match ? farPin.y : w.y2,
              };
            });
            const bridge = buildOrthogonalWires(nearPin, anode, createWireId, true);
            return {
              components: [...prev.components, resComp],
              wires: [...updatedWires, ...bridge],
            };
          },
        });
      }
      continue;
    }

    // 3. Overheated resistor (> 0.25W) -> scale up to safe E12 value
    if (comp && comp.type === 'resistor' && (msg.includes('¼w') || msg.includes('0.25') || msg.includes('overheat') || msg.includes('power'))) {
      const vDrop = Math.abs(reading?.voltage ?? estimateSourceVoltage(circuit));
      const safeR = Math.max(comp.value * 2, nextE12Value((vDrop * vDrop) / 0.18));
      pushFix({
        id: `fix_res_pwr_${comp.id}`,
        faultId: fault.id,
        componentId: comp.id,
        severity: fault.severity,
        title: `Raise ${comp.label} to ${safeR >= 1000 ? `${(safeR / 1000).toFixed(1)}kΩ` : `${safeR}Ω`}`,
        detail: `Keeps dissipation safely below ¼W (0.25 W) rating.`,
        apply: (prev) => ({
          ...prev,
          components: prev.components.map((c) =>
            c.id === comp.id ? { ...c, value: safeR } : c
          ),
        }),
      });
      continue;
    }

    // 4. Blown fuse / tripped MCB -> reset
    if (comp && (comp.type === 'fuse' || comp.type === 'mcb') && (comp.isBlown || msg.includes('blown') || msg.includes('tripped'))) {
      pushFix({
        id: `fix_fuse_${comp.id}`,
        faultId: fault.id,
        componentId: comp.id,
        severity: fault.severity,
        title: `Reset ${comp.label}`,
        detail: `Restore the ${comp.type === 'mcb' ? 'circuit breaker' : 'fuse'} after fixing any downstream short.`,
        apply: (prev) => ({
          ...prev,
          components: prev.components.map((c) =>
            c.id === comp.id ? { ...c, isBlown: false } : c
          ),
        }),
      });
      continue;
    }

    // 5. Short circuit on battery/source -> insert safe 1kΩ load OR remove direct shorting wire
    if (
      comp &&
      (comp.type === 'battery' || comp.type === 'ac_source' || comp.type === 'square_source' || comp.type === 'triangle_source') &&
      msg.includes('short')
    ) {
      const pins = getComponentPins(comp);
      const p0k = pointKey(pins[0].x, pins[0].y);
      const p1k = pointKey(pins[1].x, pins[1].y);
      const directWire = circuit.wires.find((w) => {
        const a = pointKey(w.x1, w.y1);
        const b = pointKey(w.x2, w.y2);
        return (a === p0k && b === p1k) || (a === p1k && b === p0k);
      });
      if (directWire) {
        pushFix({
          id: `fix_short_wire_${comp.id}`,
          faultId: fault.id,
          componentId: comp.id,
          severity: 'error',
          title: `Remove short wire on ${comp.label}`,
          detail: `Deletes the wire directly shorting ${comp.label} terminals.`,
          apply: (prev) => ({
            ...prev,
            wires: prev.wires.filter((w) => w.id !== directWire.id),
          }),
        });
      } else {
        pushFix({
          id: `fix_short_load_${comp.id}`,
          faultId: fault.id,
          componentId: comp.id,
          severity: 'error',
          title: `Add 1kΩ limit resistor on ${comp.label}`,
          detail: `Replaces low-resistance path at ${comp.label}+ with a safe 1kΩ current limiter.`,
          apply: (prev) => {
            const target = prev.components.find((c) => c.id === comp.id);
            if (!target) return prev;
            const posPin = getComponentPins(target)[0];
            const resId = createComponentId();
            const resLabel = getNextLabel('resistor', prev.components);
            const rx = snapToGrid(posPin.x + 80);
            const ry = snapToGrid(posPin.y);
            const resComp: CircuitComponent = {
              id: resId,
              type: 'resistor',
              label: resLabel,
              x: rx,
              y: ry,
              rotation: 0,
              value: 1000,
            };
            const rPins = getComponentPins(resComp);
            const wires = prev.wires.map((w) => {
              const m1 = pointKey(w.x1, w.y1) === pointKey(posPin.x, posPin.y);
              const m2 = pointKey(w.x2, w.y2) === pointKey(posPin.x, posPin.y);
              if (!m1 && !m2) return w;
              return {
                ...w,
                x1: m1 ? rPins[1].x : w.x1,
                y1: m1 ? rPins[1].y : w.y1,
                x2: m2 ? rPins[1].x : w.x2,
                y2: m2 ? rPins[1].y : w.y2,
              };
            });
            return {
              components: [...prev.components, resComp],
              wires: [...wires, ...buildOrthogonalWires(posPin, rPins[0], createWireId, true)],
            };
          },
        });
      }
    }
  }

  return fixes;
}

/* ============================================================
 * 2. Auto-Arrange Layout & Clean Orthogonal Wire Routing
 * ============================================================ */

export function cleanWireRouting(circuit: CircuitData): CircuitData {
  const seenSeg = new Set<string>();
  const cleaned: Wire[] = [];
  for (const w of circuit.wires) {
    if (w.x1 === w.x2 && w.y1 === w.y2) continue;
    const segs = buildOrthogonalWires(
      { x: snapToGrid(w.x1), y: snapToGrid(w.y1) },
      { x: snapToGrid(w.x2), y: snapToGrid(w.y2) },
      createWireId,
      Math.abs(w.x2 - w.x1) >= Math.abs(w.y2 - w.y1)
    );
    for (const s of segs) {
      const k1 = pointKey(s.x1, s.y1);
      const k2 = pointKey(s.x2, s.y2);
      const canon = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      if (!seenSeg.has(canon)) {
        seenSeg.add(canon);
        cleaned.push(s);
      }
    }
  }
  return { ...circuit, wires: cleaned };
}

function getArrangeColumn(type: ComponentType): number {
  const cat = COMPONENT_CATALOG[type].category;
  if (type === 'ground') return 99;
  if (cat === 'Sources') return 0;
  if (cat === 'Switches' || type === 'fuse' || type === 'mcb') return 1;
  if (cat === 'Passive' || cat === 'Sensors') return 2;
  if (cat === 'Semiconductors' || cat === 'Digital Logic') return 3;
  return 4; // Loads & Meters
}

export function autoArrangeCircuit(circuit: CircuitData): CircuitData {
  if (circuit.components.length === 0) return circuit;

  // Record electrical net for every (compId, pinIndex) BEFORE moving components
  const { find } = buildNetUnion(circuit);
  const netMembers = new Map<string, Array<{ compId: string; pinIdx: number }>>();
  for (const c of circuit.components) {
    const pins = getComponentPins(c);
    pins.forEach((p, idx) => {
      const root = find(pointKey(p.x, p.y));
      const arr = netMembers.get(root) ?? [];
      arr.push({ compId: c.id, pinIdx: idx });
      netMembers.set(root, arr);
    });
  }

  // Group into neat schematic columns
  const cols = new Map<number, CircuitComponent[]>();
  const grounds: CircuitComponent[] = [];
  for (const c of circuit.components) {
    const col = getArrangeColumn(c.type);
    if (col === 99) {
      grounds.push(c);
    } else {
      const arr = cols.get(col) ?? [];
      arr.push(c);
      cols.set(col, arr);
    }
  }

  const orderedColKeys = Array.from(cols.keys()).sort((a, b) => a - b);
  const startX = 120;
  const startY = 120;
  const colSpacing = 180;
  const rowSpacing = 120;
  const newComps: CircuitComponent[] = [];
  const maxRows = Math.max(1, ...Array.from(cols.values()).map((a) => a.length));

  orderedColKeys.forEach((ck, ci) => {
    const list = cols.get(ck)!;
    const x = snapToGrid(startX + ci * colSpacing);
    list.forEach((c, ri) => {
      const y = snapToGrid(startY + ri * rowSpacing);
      newComps.push({ ...c, x, y });
    });
  });

  // Place grounds neatly along the bottom
  grounds.forEach((g, idx) => {
    newComps.push({
      ...g,
      x: snapToGrid(startX + idx * 140),
      y: snapToGrid(startY + maxRows * rowSpacing + 20),
    });
  });

  const newPinPos = new Map<string, { x: number; y: number }>();
  for (const c of newComps) {
    getComponentPins(c).forEach((p, idx) => {
      newPinPos.set(`${c.id}:${idx}`, p);
    });
  }

  // Rebuild clean minimum-spanning-tree orthogonal wires for each electrical net
  const newWires: Wire[] = [];
  const seenSeg = new Set<string>();
  const addWireSegs = (a: { x: number; y: number }, b: { x: number; y: number }, hFirst: boolean) => {
    const segs = buildOrthogonalWires(a, b, createWireId, hFirst);
    for (const s of segs) {
      const k1 = pointKey(s.x1, s.y1);
      const k2 = pointKey(s.x2, s.y2);
      const canon = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      if (!seenSeg.has(canon)) {
        seenSeg.add(canon);
        newWires.push(s);
      }
    }
  };

  for (const members of netMembers.values()) {
    if (members.length < 2) continue;
    const pts = members
      .map((m) => newPinPos.get(`${m.compId}:${m.pinIdx}`))
      .filter((p): p is { x: number; y: number } => Boolean(p));
    if (pts.length < 2) continue;

    // Prim's MST using Manhattan distance
    const connected = [pts[0]];
    const remaining = pts.slice(1);
    while (remaining.length > 0) {
      let bestI = 0;
      let bestC = 0;
      let bestD = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        for (let j = 0; j < connected.length; j++) {
          const d = Math.abs(remaining[i].x - connected[j].x) + Math.abs(remaining[i].y - connected[j].y);
          if (d < bestD) {
            bestD = d;
            bestI = i;
            bestC = j;
          }
        }
      }
      const nextPt = remaining.splice(bestI, 1)[0];
      const anchor = connected[bestC];
      addWireSegs(anchor, nextPt, nextPt.x >= anchor.x);
      connected.push(nextPt);
    }
  }

  return { components: newComps, wires: newWires };
}

/* ============================================================
 * 3. Live Thermal / Power Heatmap Helpers (2D & 3D)
 * ============================================================ */

export interface ThermalInfo {
  watts: number;
  ratingWatts: number;
  ratio: number; // 0 (cool) -> 1 (at rating) -> 1.5+ (overheating)
  estTempC: number;
  hex: number;
  css: string;
}

export function getThermalRatingWatts(type: ComponentType): number {
  if (type === 'lamp' || type === 'motor' || type === 'speaker') return 2.5;
  if (type === 'battery' || type === 'ac_source' || type === 'square_source' || type === 'triangle_source' || type === 'vreg') return 2.0;
  if (type === 'npn' || type === 'pnp' || type === 'nmos' || type === 'pmos' || type === 'scr') return 0.625;
  if (type === 'led') return 0.08;
  if (type === 'diode' || type === 'schottky' || type === 'zener') return 0.5;
  return 0.25; // Standard ¼W resistor/passive
}

export function getThermalInfo(type: ComponentType, powerW: number): ThermalInfo {
  const watts = Math.abs(powerW);
  const ratingWatts = getThermalRatingWatts(type);
  const ratio = Math.min(2.0, watts / Math.max(0.01, ratingWatts));
  const estTempC = Math.round(25 + Math.min(135, ratio * 72));

  // Smooth cool blue -> green -> amber -> red ramp
  let r: number;
  let g: number;
  let b: number;
  if (ratio < 0.35) {
    const t = ratio / 0.35;
    r = Math.round(56 + (34 - 56) * t);
    g = Math.round(189 + (197 - 189) * t);
    b = Math.round(248 + (94 - 248) * t);
  } else if (ratio < 0.75) {
    const t = (ratio - 0.35) / 0.4;
    r = Math.round(34 + (245 - 34) * t);
    g = Math.round(197 + (158 - 197) * t);
    b = Math.round(94 + (11 - 94) * t);
  } else {
    const t = Math.min(1, (ratio - 0.75) / 0.45);
    r = Math.round(245 + (239 - 245) * t);
    g = Math.round(158 + (68 - 158) * t);
    b = Math.round(11 + (68 - 11) * t);
  }
  const hex = (r << 16) | (g << 8) | b;
  const css = `rgb(${r},${g},${b})`;
  return { watts, ratingWatts, ratio, estTempC, hex, css };
}

/* ============================================================
 * 4. Custom Reusable Subcircuit Blocks
 * ============================================================ */

export interface SavedBlock {
  id: string;
  name: string;
  createdAt: number;
  data: CircuitData;
}

export function createBlockFromCircuit(name: string, circuit: CircuitData): SavedBlock | null {
  if (circuit.components.length === 0) return null;
  const minX = Math.min(...circuit.components.map((c) => c.x));
  const minY = Math.min(...circuit.components.map((c) => c.y));
  const ox = snapToGrid(minX);
  const oy = snapToGrid(minY);
  return {
    id: `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: name.trim(),
    createdAt: Date.now(),
    data: {
      components: circuit.components.map((c) => ({ ...c, x: c.x - ox, y: c.y - oy })),
      wires: circuit.wires.map((w) => ({
        ...w,
        x1: w.x1 - ox,
        y1: w.y1 - oy,
        x2: w.x2 - ox,
        y2: w.y2 - oy,
      })),
    },
  };
}

export function instantiateBlock(
  block: SavedBlock,
  existing: CircuitData,
  offsetX?: number,
  offsetY?: number
): CircuitData {
  const baseOx =
    offsetX !== undefined
      ? snapToGrid(offsetX)
      : existing.components.length > 0
      ? snapToGrid(Math.max(...existing.components.map((c) => c.x)) + 160)
      : 140;
  const baseOy =
    offsetY !== undefined
      ? snapToGrid(offsetY)
      : existing.components.length > 0
      ? snapToGrid(Math.min(...existing.components.map((c) => c.y)))
      : 140;

  const workingComps = [...existing.components];
  const addedComps: CircuitComponent[] = [];
  for (const c of block.data.components) {
    const label = getNextLabel(c.type, workingComps);
    const cloned: CircuitComponent = {
      ...c,
      id: createComponentId(),
      label,
      x: snapToGrid(c.x + baseOx),
      y: snapToGrid(c.y + baseOy),
      isBlown: false,
      probed: false,
    };
    workingComps.push(cloned);
    addedComps.push(cloned);
  }
  const addedWires: Wire[] = block.data.wires.map((w) => ({
    ...w,
    id: createWireId(),
    x1: snapToGrid(w.x1 + baseOx),
    y1: snapToGrid(w.y1 + baseOy),
    x2: snapToGrid(w.x2 + baseOx),
    y2: snapToGrid(w.y2 + baseOy),
  }));
  return {
    components: [...existing.components, ...addedComps],
    wires: [...existing.wires, ...addedWires],
  };
}

/* ============================================================
 * 5. BOM Estimated Cost
 * ============================================================ */

const COST_USD_MAP: Partial<Record<ComponentType, number>> = {
  battery: 1.5,
  ac_source: 4.5,
  current_source: 3.0,
  vcc: 0.0,
  square_source: 3.5,
  triangle_source: 3.5,
  logic_in: 0.25,
  clock: 1.2,
  resistor: 0.05,
  potentiometer: 0.65,
  capacitor: 0.12,
  electrolytic_cap: 0.25,
  inductor: 0.45,
  transformer: 3.8,
  ldr: 0.35,
  thermistor: 0.4,
  switch: 0.3,
  spdt: 0.45,
  dpst: 0.7,
  button: 0.18,
  relay: 1.85,
  fuse: 0.22,
  mcb: 4.2,
  mov: 0.35,
  diode: 0.08,
  schottky: 0.15,
  zener: 0.12,
  led: 0.1,
  npn: 0.12,
  pnp: 0.12,
  nmos: 0.45,
  pmos: 0.5,
  scr: 0.65,
  opamp: 0.55,
  vreg: 0.4,
  and_gate: 0.35,
  or_gate: 0.35,
  not_gate: 0.3,
  buffer_gate: 0.3,
  nand_gate: 0.35,
  nor_gate: 0.35,
  xor_gate: 0.4,
  xnor_gate: 0.4,
  d_flipflop: 0.55,
  hex_display: 1.1,
  logic_out: 0.15,
  lamp: 0.8,
  motor: 2.2,
  buzzer: 0.65,
  speaker: 1.9,
  voltmeter: 0.0,
  ammeter: 0.0,
  ground: 0.0,
};

export function estimateComponentCostUsd(type: ComponentType): number {
  return COST_USD_MAP[type] ?? 0.25;
}

export function formatCost(usd: number, currency: 'USD' | 'INR'): string {
  if (currency === 'INR') {
    const inr = usd * 84;
    return `₹${inr.toFixed(inr >= 100 ? 0 : 1)}`;
  }
  return `$${usd.toFixed(2)}`;
}

/* ============================================================
 * 6. Interactive Circuit Challenges (Live-Checked)
 * ============================================================ */

export interface ChallengeCheck {
  label: string;
  passed: boolean;
}

export interface ChallengeDef {
  id: string;
  title: string;
  difficulty: 'Beginner' | 'Intermediate';
  goal: string;
  hint: string;
  evaluate: (circuit: CircuitData, snapshot: SimulationSnapshot | null) => ChallengeCheck[];
}

export const CHALLENGES: ChallengeDef[] = [
  {
    id: 'safe_led',
    title: 'Safe 9V LED Indicator',
    difficulty: 'Beginner',
    goal: 'Power an LED from a 9V (or 5–12V) battery with a safe current between 8 mA and 25 mA and zero faults.',
    hint: 'Connect Battery (+) → Resistor (330Ω–470Ω) → LED (Anode to Cathode) → Battery (−).',
    evaluate: (circuit, snap) => {
      const hasBat = circuit.components.some((c) => c.type === 'battery' && c.value >= 5);
      const hasRes = circuit.components.some((c) => c.type === 'resistor');
      const led = circuit.components.find((c) => c.type === 'led');
      const ledI = led ? Math.abs(snap?.components[led.id]?.current ?? 0) : 0;
      const hasFault = (snap?.faults ?? []).some((f) => f.severity === 'error' || f.severity === 'warning');
      return [
        { label: 'DC Battery (5V–12V+) placed', passed: hasBat },
        { label: 'Current-limiting resistor placed', passed: hasRes },
        { label: 'LED lit safely (8–25 mA)', passed: Boolean(led) && ledI >= 0.008 && ledI <= 0.025 },
        { label: 'Zero circuit faults/warnings', passed: Boolean(snap) && !hasFault },
      ];
    },
  },
  {
    id: 'voltage_divider',
    title: 'Half-Voltage Divider',
    difficulty: 'Beginner',
    goal: 'Use a DC source and at least 2 resistors to drop roughly half the supply voltage (±10%) across a resistor.',
    hint: 'Put two equal resistors (e.g. two 1kΩ) in series across a battery.',
    evaluate: (circuit, snap) => {
      const bat = circuit.components.find((c) => c.type === 'battery' || c.type === 'vcc');
      const resistors = circuit.components.filter((c) => c.type === 'resistor');
      const vs = bat ? Math.abs(bat.value) : 0;
      const halfHit =
        vs > 0 &&
        resistors.some((r) => {
          const v = Math.abs(snap?.components[r.id]?.voltage ?? 0);
          return Math.abs(v - vs / 2) <= vs * 0.1;
        });
      const hasFault = (snap?.faults ?? []).some((f) => f.severity === 'error');
      return [
        { label: 'DC source placed', passed: Boolean(bat) },
        { label: 'At least 2 resistors used', passed: resistors.length >= 2 },
        { label: 'Resistor drop ≈ ½ Supply (±10%)', passed: halfHit },
        { label: 'No short/error faults', passed: Boolean(snap) && !hasFault },
      ];
    },
  },
  {
    id: 'switched_lamp',
    title: 'Switched Lamp Circuit',
    difficulty: 'Beginner',
    goal: 'Control a Lamp with a Switch so the lamp turns ON cleanly when the switch is closed.',
    hint: 'Connect Battery → Switch → Lamp → Battery. Click the switch to close it!',
    evaluate: (circuit, snap) => {
      const hasSrc = circuit.components.some((c) => c.type === 'battery' || c.type === 'ac_source');
      const sw = circuit.components.find((c) => c.type === 'switch' || c.type === 'spdt' || c.type === 'button');
      const lamp = circuit.components.find((c) => c.type === 'lamp');
      const lampI = lamp ? Math.abs(snap?.components[lamp.id]?.current ?? 0) : 0;
      return [
        { label: 'Power source placed', passed: hasSrc },
        { label: 'Switch / Button placed', passed: Boolean(sw) },
        { label: 'Lamp placed & energized (>10 mA)', passed: Boolean(lamp) && lampI > 0.01 },
        { label: 'Switch closed cleanly', passed: Boolean(sw?.isClosed) },
      ];
    },
  },
  {
    id: 'rc_timer',
    title: 'RC Charging Network',
    difficulty: 'Intermediate',
    goal: 'Build a Resistor + Capacitor charging network driven by a DC/Square source with voltage on the capacitor.',
    hint: 'Wire Battery → Resistor (1kΩ–10kΩ) → Capacitor (100μF) → Ground/Battery (−).',
    evaluate: (circuit, snap) => {
      const hasSrc = circuit.components.some(
        (c) => c.type === 'battery' || c.type === 'square_source' || c.type === 'vcc'
      );
      const hasRes = circuit.components.some((c) => c.type === 'resistor');
      const cap = circuit.components.find(
        (c) => c.type === 'capacitor' || c.type === 'electrolytic_cap'
      );
      const capV = cap ? Math.abs(snap?.components[cap.id]?.voltage ?? 0) : 0;
      return [
        { label: 'Source (Battery / Square) placed', passed: hasSrc },
        { label: 'Series resistor placed', passed: hasRes },
        { label: 'Capacitor placed', passed: Boolean(cap) },
        { label: 'Capacitor charging (>0.5V)', passed: capV > 0.5 },
      ];
    },
  },
  {
    id: 'protected_load',
    title: 'Fuse-Protected Load',
    difficulty: 'Intermediate',
    goal: 'Protect a working Lamp/Motor/LED load using an intact Fuse or MCB in series.',
    hint: 'Add a Fuse or MCB between the source and your load; verify current flows without tripping.',
    evaluate: (circuit, snap) => {
      const fuse = circuit.components.find((c) => c.type === 'fuse' || c.type === 'mcb');
      const load = circuit.components.find(
        (c) => c.type === 'lamp' || c.type === 'motor' || c.type === 'led' || c.type === 'buzzer'
      );
      const fuseI = fuse ? Math.abs(snap?.components[fuse.id]?.current ?? 0) : 0;
      const loadI = load ? Math.abs(snap?.components[load.id]?.current ?? 0) : 0;
      return [
        { label: 'Fuse or MCB installed', passed: Boolean(fuse) },
        { label: 'Fuse intact (not blown)', passed: Boolean(fuse && !fuse.isBlown) },
        { label: 'Load running (>5 mA)', passed: loadI > 0.005 },
        { label: 'Current passing through fuse', passed: fuseI > 0.005 },
      ];
    },
  },
];

/* ============================================================
 * 7. Tolerance (Monte Carlo) & Two-Value Compare Helpers
 * ============================================================ */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function applyComponentTolerance(
  circuit: CircuitData,
  tolerancePct: number,
  seed: number
): CircuitData {
  const rnd = mulberry32(seed);
  const f = Math.max(0, tolerancePct) / 100;
  return {
    ...circuit,
    components: circuit.components.map((c) => {
      if (
        c.type === 'resistor' ||
        c.type === 'capacitor' ||
        c.type === 'electrolytic_cap' ||
        c.type === 'inductor'
      ) {
        const delta = (rnd() * 2 - 1) * f;
        return { ...c, value: Math.max(1e-12, c.value * (1 + delta)) };
      }
      return c;
    }),
  };
}

export function overrideComponentValue(
  circuit: CircuitData,
  compId: string,
  value: number
): CircuitData {
  return {
    ...circuit,
    components: circuit.components.map((c) =>
      c.id === compId ? { ...c, value: Math.max(1e-12, value) } : c
    ),
  };
}

export interface CompareDcResult {
  nominal: DcSweepResult;
  valA: DcSweepResult;
  valB: DcSweepResult;
}

export function runCompareDc(
  circuit: CircuitData,
  srcId: string,
  targetId: string,
  paramCompId: string,
  valueA: number,
  valueB: number,
  startV: number,
  stopV: number,
  steps = 40
): CompareDcResult {
  return {
    nominal: runDcSweep(circuit, srcId, targetId, startV, stopV, steps),
    valA: runDcSweep(overrideComponentValue(circuit, paramCompId, valueA), srcId, targetId, startV, stopV, steps),
    valB: runDcSweep(overrideComponentValue(circuit, paramCompId, valueB), srcId, targetId, startV, stopV, steps),
  };
}

export interface CompareTransientResult {
  nominal: TransientResult;
  valA: TransientResult;
  valB: TransientResult;
}

export function runCompareTransient(
  circuit: CircuitData,
  targetId: string,
  paramCompId: string,
  valueA: number,
  valueB: number,
  stopTimeSec = 2.5,
  steps = 120
): CompareTransientResult {
  return {
    nominal: runTransientAnalysis(circuit, [targetId], stopTimeSec, steps),
    valA: runTransientAnalysis(overrideComponentValue(circuit, paramCompId, valueA), [targetId], stopTimeSec, steps),
    valB: runTransientAnalysis(overrideComponentValue(circuit, paramCompId, valueB), [targetId], stopTimeSec, steps),
  };
}

export interface ToleranceBandPoint {
  t: number;
  nom: number;
  min: number;
  max: number;
}

export interface ToleranceBandResult {
  mode: 'transient' | 'bode';
  points: ToleranceBandPoint[];
  trials: number;
  tolerancePct: number;
  spreadMax: number;
}

export function runToleranceEnvelope(
  circuit: CircuitData,
  targetId: string,
  tolerancePct: number,
  trials = 10,
  mode: 'transient' | 'bode' = 'transient',
  srcId?: string
): ToleranceBandResult | null {
  if (!targetId) return null;
  if (mode === 'bode') {
    if (!srcId) return null;
    const nom: BodeResult = runAcBodeSweep(circuit, srcId, targetId, 1, 10000);
    if (nom.points.length === 0) return null;
    const mins = nom.points.map((p) => p.magDb);
    const maxs = nom.points.map((p) => p.magDb);
    for (let k = 0; k < trials; k++) {
      const jittered = applyComponentTolerance(circuit, tolerancePct, 101 + k * 37);
      const res = runAcBodeSweep(jittered, srcId, targetId, 1, 10000);
      res.points.forEach((p, idx) => {
        if (idx < mins.length) {
          mins[idx] = Math.min(mins[idx], p.magDb);
          maxs[idx] = Math.max(maxs[idx], p.magDb);
        }
      });
    }
    let spreadMax = 0;
    const points: ToleranceBandPoint[] = nom.points.map((p, idx) => {
      spreadMax = Math.max(spreadMax, maxs[idx] - mins[idx]);
      return { t: p.freqHz, nom: p.magDb, min: mins[idx], max: maxs[idx] };
    });
    return { mode: 'bode', points, trials, tolerancePct, spreadMax };
  }

  const nom = runTransientAnalysis(circuit, [targetId], 2.5, 100);
  if (nom.points.length === 0) return null;
  const mins = nom.points.map((p) => p.v[targetId] ?? 0);
  const maxs = nom.points.map((p) => p.v[targetId] ?? 0);
  for (let k = 0; k < trials; k++) {
    const jittered = applyComponentTolerance(circuit, tolerancePct, 101 + k * 37);
    const res = runTransientAnalysis(jittered, [targetId], 2.5, 100);
    res.points.forEach((p, idx) => {
      if (idx < mins.length) {
        const v = p.v[targetId] ?? 0;
        mins[idx] = Math.min(mins[idx], v);
        maxs[idx] = Math.max(maxs[idx], v);
      }
    });
  }
  let spreadMax = 0;
  const points: ToleranceBandPoint[] = nom.points.map((p, idx) => {
    spreadMax = Math.max(spreadMax, maxs[idx] - mins[idx]);
    return { t: p.t, nom: p.v[targetId] ?? 0, min: mins[idx], max: maxs[idx] };
  });
  return { mode: 'transient', points, trials, tolerancePct, spreadMax };
}
