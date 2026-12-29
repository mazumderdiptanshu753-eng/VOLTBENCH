import { LED_SPECS } from '../data/catalog';
import { getComponentPins, pointKey } from './geometry';
import type {
  CircuitComponent,
  CircuitData,
  ComponentReading,
  SimulationFault,
  SimulationSnapshot,
  Wire,
} from '../types/circuit';

const G_MIN = 1e-10;
const G_OPEN = 1e-8;
const G_LOGIC_IN = 1e-6;
const R_CLOSED_SWITCH = 0.05;
const R_AMMETER = 0.02;
const R_VOLTMETER = 1e8;
const R_FUSE_INTACT = 0.05;
const LOGIC_THRESHOLD = 2.2;
const LOGIC_OUT_R = 25;

export class SolverState {
  capacitorVoltages = new Map<string, number>();
  inductorCurrents = new Map<string, number>();
  lastNodeVoltages = new Map<string, number>();
  relayClosed = new Map<string, boolean>();
  scrLatched = new Map<string, boolean>();
  ffState = new Map<string, boolean>();
  ffPrevClk = new Map<string, boolean>();
  simTime = 0;

  reset(): void {
    this.capacitorVoltages.clear();
    this.inductorCurrents.clear();
    this.lastNodeVoltages.clear();
    this.relayClosed.clear();
    this.scrLatched.clear();
    this.ffState.clear();
    this.ffPrevClk.clear();
    this.simTime = 0;
  }
}

class UnionFind {
  parent = new Map<string, string>();

  add(k: string): void {
    if (!this.parent.has(k)) this.parent.set(k, k);
  }

  find(k: string): string {
    this.add(k);
    let r = k;
    while (this.parent.get(r) !== r) r = this.parent.get(r)!;
    let cur = k;
    while (cur !== r) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, r);
      cur = next;
    }
    return r;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

function pointOnOrthogonalSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): boolean {
  const eps = 1;
  if (Math.abs(x1 - x2) <= eps && Math.abs(px - x1) <= eps) {
    return py >= Math.min(y1, y2) - eps && py <= Math.max(y1, y2) + eps;
  }
  if (Math.abs(y1 - y2) <= eps && Math.abs(py - y1) <= eps) {
    return px >= Math.min(x1, x2) - eps && px <= Math.max(x1, x2) + eps;
  }
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1) <= eps;
  const t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < -0.001 || t > 1.001) return false;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)) <= eps;
}

function solveLinearSystem(A: Float64Array[], b: Float64Array): Float64Array | null {
  const n = b.length;
  if (n === 0) return new Float64Array(0);

  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    let maxVal = Math.abs(A[i][i]);
    for (let r = i + 1; r < n; r++) {
      const v = Math.abs(A[r][i]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-18 || !Number.isFinite(maxVal)) {
      A[i][i] = A[i][i] >= 0 ? 1e-12 : -1e-12;
    } else if (pivotRow !== i) {
      const tmpRow = A[i];
      A[i] = A[pivotRow];
      A[pivotRow] = tmpRow;
      const tmpB = b[i];
      b[i] = b[pivotRow];
      b[pivotRow] = tmpB;
    }
    const diag = A[i][i];
    for (let r = i + 1; r < n; r++) {
      const factor = A[r][i] / diag;
      if (factor === 0) continue;
      A[r][i] = 0;
      const rowR = A[r];
      const rowI = A[i];
      for (let c = i + 1; c < n; c++) rowR[c] -= factor * rowI[c];
      b[r] -= factor * b[i];
    }
  }

  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    const row = A[i];
    for (let c = i + 1; c < n; c++) sum -= row[c] * x[c];
    const val = sum / row[i];
    if (!Number.isFinite(val)) return null;
    x[i] = val;
  }
  return x;
}

function evalDiode(vd: number, vf: number, rOn: number): { id: number; gd: number } {
  const vt = 0.045;
  const knee = vf - 0.14;
  if (vd <= knee) {
    const arg = Math.max(-40, Math.min(20, (vd - knee) / vt));
    const iBase = 1e-4 * Math.exp(arg);
    const gBase = iBase / vt + G_OPEN;
    return { id: iBase + G_OPEN * vd, gd: gBase };
  }
  const iKnee = 1e-4;
  const gOn = 1 / rOn;
  return { id: iKnee + gOn * (vd - knee) + G_OPEN * vd, gd: gOn + G_OPEN };
}

function evalZener(vd: number, vz: number): { id: number; gd: number } {
  const fwd = evalDiode(vd, 0.7, 2.0);
  const rev = evalDiode(-vd, vz, 4.0);
  return { id: fwd.id - rev.id, gd: fwd.gd + rev.gd };
}

function evalMov(vd: number, vClamp: number): { id: number; gd: number } {
  const pos = evalDiode(vd, vClamp, 1.5);
  const neg = evalDiode(-vd, vClamp, 1.5);
  return { id: pos.id - neg.id, gd: pos.gd + neg.gd };
}

function isLogicGate2In(type: CircuitComponent['type']): boolean {
  return (
    type === 'and_gate' ||
    type === 'or_gate' ||
    type === 'nand_gate' ||
    type === 'nor_gate' ||
    type === 'xor_gate' ||
    type === 'xnor_gate'
  );
}

function evalLogicGate(type: CircuitComponent['type'], a: boolean, b: boolean): boolean {
  switch (type) {
    case 'and_gate':
      return a && b;
    case 'or_gate':
      return a || b;
    case 'nand_gate':
      return !(a && b);
    case 'nor_gate':
      return !(a || b);
    case 'xor_gate':
      return a !== b;
    case 'xnor_gate':
      return a === b;
    case 'not_gate':
      return !a;
    case 'buffer_gate':
      return a;
    default:
      return false;
  }
}

function getLdrResistance(c: CircuitComponent): number {
  const rDark = Math.max(100, c.value || 100000);
  const light = Math.max(0, Math.min(1, c.secondary ?? 0.35));
  const rBright = 180;
  // Exponential interpolation from dark to bright
  return rDark * Math.pow(rBright / rDark, light);
}

function getThermistorResistance(c: CircuitComponent): number {
  const r25 = Math.max(500, c.value || 10000);
  const tempC = c.secondary ?? 25;
  const beta = 3950;
  const tk = tempC + 273.15;
  const t0 = 298.15;
  return Math.max(20, r25 * Math.exp(beta * (1 / tk - 1 / t0)));
}

function computeWireCurrents(
  wires: Wire[],
  pinInjections: Map<string, number>
): Record<string, number> {
  const result: Record<string, number> = {};
  if (wires.length === 0) return result;

  const vertexSet = new Set<string>();
  const coords = new Map<string, { x: number; y: number }>();
  const register = (x: number, y: number): string => {
    const k = pointKey(x, y);
    if (!vertexSet.has(k)) {
      vertexSet.add(k);
      coords.set(k, { x: Math.round(x), y: Math.round(y) });
    }
    return k;
  };

  for (const w of wires) {
    register(w.x1, w.y1);
    register(w.x2, w.y2);
  }
  for (const k of pinInjections.keys()) {
    const [xs, ys] = k.split(',');
    register(Number(xs), Number(ys));
  }

  interface SubEdge {
    u: string;
    v: string;
    wireId: string;
    dir: number;
    weight: number;
  }

  const adj = new Map<string, SubEdge[]>();
  const addEdge = (u: string, v: string, wireId: string, dir: number, weight: number) => {
    if (!adj.has(u)) adj.set(u, []);
    adj.get(u)!.push({ u, v, wireId, dir, weight });
  };

  const allPts = Array.from(coords.entries());
  for (const w of wires) {
    const onSeg: Array<{ key: string; t: number }> = [];
    const dx = w.x2 - w.x1;
    const dy = w.y2 - w.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1) {
      result[w.id] = 0;
      continue;
    }
    for (const [k, p] of allPts) {
      if (pointOnOrthogonalSegment(p.x, p.y, w.x1, w.y1, w.x2, w.y2)) {
        const t = ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / lenSq;
        onSeg.push({ key: k, t });
      }
    }
    onSeg.sort((a, b) => a.t - b.t);
    for (let i = 0; i < onSeg.length - 1; i++) {
      const a = onSeg[i];
      const b = onSeg[i + 1];
      if (a.key === b.key) continue;
      const wLen = Math.max(0.01, b.t - a.t);
      addEdge(a.key, b.key, w.id, 1, wLen);
      addEdge(b.key, a.key, w.id, -1, wLen);
    }
  }

  const wireWeightedSum = new Map<string, number>();
  const wireWeightTotal = new Map<string, number>();
  const visited = new Set<string>();

  for (const startKey of vertexSet) {
    if (visited.has(startKey) || !adj.has(startKey)) continue;
    const order: string[] = [startKey];
    const parent = new Map<string, { node: string; edge: SubEdge } | null>();
    parent.set(startKey, null);
    visited.add(startKey);

    for (let qi = 0; qi < order.length; qi++) {
      const u = order[qi];
      for (const e of adj.get(u) ?? []) {
        if (!visited.has(e.v)) {
          visited.add(e.v);
          parent.set(e.v, { node: u, edge: e });
          order.push(e.v);
        }
      }
    }

    const subtreeCurrent = new Map<string, number>();
    for (let i = order.length - 1; i >= 0; i--) {
      const u = order[i];
      const inj = pinInjections.get(u) ?? 0;
      const net = (subtreeCurrent.get(u) ?? 0) + inj;
      const pInfo = parent.get(u);
      if (pInfo) {
        const flowParentToU = -net;
        const e = pInfo.edge;
        const alignedCurrent = flowParentToU * e.dir;
        wireWeightedSum.set(e.wireId, (wireWeightedSum.get(e.wireId) ?? 0) + alignedCurrent * e.weight);
        wireWeightTotal.set(e.wireId, (wireWeightTotal.get(e.wireId) ?? 0) + e.weight);
        subtreeCurrent.set(pInfo.node, (subtreeCurrent.get(pInfo.node) ?? 0) + net);
      }
    }
  }

  for (const w of wires) {
    const wt = wireWeightTotal.get(w.id) ?? 0;
    const raw = wt > 0 ? (wireWeightedSum.get(w.id) ?? 0) / wt : 0;
    result[w.id] = Math.abs(raw) < 1e-6 ? 0 : raw;
  }
  return result;
}

export interface SolveStepOutput {
  snapshot: SimulationSnapshot;
  newlyBlownFuseIds: string[];
}

export function stepCircuitSimulation(
  circuit: CircuitData,
  state: SolverState,
  dt: number
): SolveStepOutput {
  const safeDt = Math.max(1e-5, Math.min(0.05, dt));
  state.simTime += safeDt;

  const { components, wires } = circuit;
  const uf = new UnionFind();

  const compPins = new Map<string, string[]>();
  const allPoints: Array<{ key: string; x: number; y: number }> = [];
  const seenKeys = new Set<string>();
  const addPoint = (x: number, y: number): string => {
    const k = pointKey(x, y);
    uf.add(k);
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      allPoints.push({ key: k, x: Math.round(x), y: Math.round(y) });
    }
    return k;
  };

  for (const c of components) {
    compPins.set(c.id, getComponentPins(c).map((p) => addPoint(p.x, p.y)));
  }
  for (const w of wires) {
    uf.union(addPoint(w.x1, w.y1), addPoint(w.x2, w.y2));
  }
  for (const w of wires) {
    const wk = pointKey(w.x1, w.y1);
    for (const pt of allPoints) {
      if (pointOnOrthogonalSegment(pt.x, pt.y, w.x1, w.y1, w.x2, w.y2)) {
        uf.union(wk, pt.key);
      }
    }
  }

  const groundRoots = new Set<string>();
  for (const c of components) {
    if (c.type === 'ground') groundRoots.add(uf.find(compPins.get(c.id)![0]));
  }

  let autoGround = false;
  const hasImplicitGroundSource = components.some(
    (c) => c.type === 'logic_in' || c.type === 'clock' || c.type === 'vcc'
  );
  if (groundRoots.size === 0 && !hasImplicitGroundSource) {
    const firstSource = components.find(
      (c) =>
        c.type === 'battery' ||
        c.type === 'ac_source' ||
        c.type === 'square_source' ||
        c.type === 'triangle_source'
    );
    if (firstSource) {
      groundRoots.add(uf.find(compPins.get(firstSource.id)![1]));
      autoGround = true;
    } else if (allPoints.length > 0) {
      groundRoots.add(uf.find(allPoints[0].key));
      autoGround = true;
    }
  }

  const rootToIndex = new Map<string, number>();
  let nextIdx = 1;
  for (const pt of allPoints) {
    const r = uf.find(pt.key);
    if (groundRoots.has(r)) rootToIndex.set(r, 0);
    else if (!rootToIndex.has(r)) rootToIndex.set(r, nextIdx++);
  }

  const nodeCount = nextIdx - 1;
  const getNode = (key: string): number => rootToIndex.get(uf.find(key)) ?? 0;

  const vSources = components.filter(
    (c) =>
      c.type === 'battery' ||
      c.type === 'ac_source' ||
      c.type === 'square_source' ||
      c.type === 'triangle_source'
  );
  const transformers = components.filter((c) => c.type === 'transformer');
  const mnaSize = nodeCount + vSources.length + transformers.length;

  let xVec = new Float64Array(mnaSize);
  for (const [root, idx] of rootToIndex.entries()) {
    if (idx > 0) {
      const prev = state.lastNodeVoltages.get(root);
      if (prev !== undefined && Number.isFinite(prev)) xVec[idx - 1] = prev;
    }
  }

  const hasNonlinear = components.some(
    (c) =>
      c.type === 'diode' ||
      c.type === 'schottky' ||
      c.type === 'zener' ||
      c.type === 'mov' ||
      c.type === 'led' ||
      c.type === 'npn' ||
      c.type === 'pnp' ||
      c.type === 'nmos' ||
      c.type === 'pmos' ||
      c.type === 'scr' ||
      c.type === 'opamp' ||
      c.type === 'vreg' ||
      c.type === 'not_gate' ||
      c.type === 'buffer_gate' ||
      isLogicGate2In(c.type)
  );
  const hasDiodeLike = components.some(
    (c) =>
      c.type === 'diode' ||
      c.type === 'schottky' ||
      c.type === 'zener' ||
      c.type === 'mov' ||
      c.type === 'led' ||
      c.type === 'npn' ||
      c.type === 'pnp' ||
      c.type === 'nmos' ||
      c.type === 'pmos'
  );
  const maxIter = hasNonlinear ? 36 : 1;
  let converged = true;

  const stampG = (A: Float64Array[], n1: number, n2: number, g: number) => {
    if (n1 > 0) A[n1 - 1][n1 - 1] += g;
    if (n2 > 0) A[n2 - 1][n2 - 1] += g;
    if (n1 > 0 && n2 > 0) {
      A[n1 - 1][n2 - 1] -= g;
      A[n2 - 1][n1 - 1] -= g;
    }
  };

  const stampI = (b: Float64Array, n1: number, n2: number, iFrom1To2: number) => {
    if (n1 > 0) b[n1 - 1] -= iFrom1To2;
    if (n2 > 0) b[n2 - 1] += iFrom1To2;
  };

  const nodeV = (vec: Float64Array, n: number): number => (n === 0 ? 0 : vec[n - 1]);

  const getLinearR = (c: CircuitComponent): number => {
    switch (c.type) {
      case 'resistor':
      case 'lamp':
      case 'motor':
      case 'buzzer':
      case 'speaker':
        return Math.max(0.5, c.value);
      case 'potentiometer':
        return Math.max(1, c.value * Math.max(0.01, Math.min(1, c.secondary ?? 0.5)));
      case 'ldr':
        return getLdrResistance(c);
      case 'thermistor':
        return getThermistorResistance(c);
      case 'switch':
      case 'button':
        return c.isClosed ? R_CLOSED_SWITCH : 1 / G_OPEN;
      case 'fuse':
      case 'mcb':
        return c.isBlown ? 1 / G_OPEN : R_FUSE_INTACT;
      case 'ammeter':
        return R_AMMETER;
      case 'voltmeter':
        return R_VOLTMETER;
      default:
        return 1 / G_OPEN;
    }
  };

  const getSourceVoltage = (c: CircuitComponent): number => {
    if (c.type === 'battery') return c.value;
    const freq = Math.max(0.05, c.secondary ?? 2);
    const phase = (state.simTime * freq) % 1;
    if (c.type === 'ac_source') return c.value * Math.sin(2 * Math.PI * phase);
    if (c.type === 'square_source') return phase < 0.5 ? c.value : -c.value;
    // triangle_source
    return phase < 0.5 ? c.value * (phase * 4 - 1) : c.value * (3 - phase * 4);
  };

  const getClockHigh = (c: CircuitComponent): boolean => {
    const freq = Math.max(0.1, c.secondary ?? 1);
    return (state.simTime * freq) % 1 < 0.5;
  };

  const gateHighState = new Map<string, boolean>();
  const updateGateStates = (vec: Float64Array) => {
    for (const c of components) {
      const pins = compPins.get(c.id)!;
      if (isLogicGate2In(c.type)) {
        gateHighState.set(
          c.id,
          evalLogicGate(
            c.type,
            nodeV(vec, getNode(pins[0])) >= LOGIC_THRESHOLD,
            nodeV(vec, getNode(pins[1])) >= LOGIC_THRESHOLD
          )
        );
      } else if (c.type === 'not_gate' || c.type === 'buffer_gate') {
        gateHighState.set(
          c.id,
          evalLogicGate(c.type, nodeV(vec, getNode(pins[0])) >= LOGIC_THRESHOLD, false)
        );
      }
    }
  };
  updateGateStates(xVec);

  let lastSolved = xVec;

  for (let iter = 0; iter < maxIter; iter++) {
    const A: Float64Array[] = Array.from({ length: mnaSize }, () => new Float64Array(mnaSize));
    const b = new Float64Array(mnaSize);
    for (let i = 0; i < nodeCount; i++) A[i][i] += G_MIN;

    for (const c of components) {
      const pins = compPins.get(c.id)!;
      if (
        c.type === 'ground' ||
        c.type === 'battery' ||
        c.type === 'ac_source' ||
        c.type === 'square_source' ||
        c.type === 'triangle_source' ||
        c.type === 'transformer'
      ) {
        continue;
      }

      if (c.type === 'vcc') {
        const n = getNode(pins[0]);
        const g = 1 / 0.1;
        stampG(A, n, 0, g);
        if (n > 0) b[n - 1] += g * c.value;
        continue;
      }

      if (c.type === 'current_source') {
        stampI(b, getNode(pins[0]), getNode(pins[1]), c.value);
        continue;
      }

      if (c.type === 'capacitor' || c.type === 'electrolytic_cap') {
        const n1 = getNode(pins[0]);
        const n2 = getNode(pins[1]);
        const gc = Math.max(1e-12, c.value) / safeDt;
        const ieq = gc * (state.capacitorVoltages.get(c.id) ?? 0);
        stampG(A, n1, n2, gc);
        stampI(b, n1, n2, -ieq);
        continue;
      }

      if (c.type === 'inductor') {
        const n1 = getNode(pins[0]);
        const n2 = getNode(pins[1]);
        const gl = safeDt / Math.max(1e-6, c.value);
        stampG(A, n1, n2, gl);
        stampI(b, n1, n2, state.inductorCurrents.get(c.id) ?? 0);
        continue;
      }

      if (c.type === 'spdt') {
        const toA = c.isClosed !== false;
        stampG(A, getNode(pins[0]), getNode(pins[1]), toA ? 1 / R_CLOSED_SWITCH : G_OPEN);
        stampG(A, getNode(pins[0]), getNode(pins[2]), toA ? G_OPEN : 1 / R_CLOSED_SWITCH);
        continue;
      }

      if (c.type === 'dpst') {
        const g = c.isClosed ? 1 / R_CLOSED_SWITCH : G_OPEN;
        stampG(A, getNode(pins[0]), getNode(pins[1]), g);
        stampG(A, getNode(pins[2]), getNode(pins[3]), g);
        continue;
      }

      if (c.type === 'relay') {
        const coilG = 1 / Math.max(10, c.value || 120);
        stampG(A, getNode(pins[0]), getNode(pins[1]), coilG);
        const closed = state.relayClosed.get(c.id) ?? false;
        stampG(A, getNode(pins[2]), getNode(pins[3]), closed ? 1 / R_CLOSED_SWITCH : G_OPEN);
        continue;
      }

      if (c.type === 'diode' || c.type === 'schottky' || c.type === 'led') {
        const n1 = getNode(pins[0]);
        const n2 = getNode(pins[1]);
        const vd = nodeV(xVec, n1) - nodeV(xVec, n2);
        const vf =
          c.type === 'led'
            ? LED_SPECS[c.color ?? 'red'].vf
            : c.type === 'schottky'
            ? Math.max(0.15, c.value || 0.3)
            : Math.max(0.2, c.value || 0.7);
        const rOn = c.type === 'led' ? 12 : c.type === 'schottky' ? 1.0 : 1.5;
        const { id, gd } = evalDiode(vd, vf, rOn);
        stampG(A, n1, n2, gd);
        stampI(b, n1, n2, id - gd * vd);
        continue;
      }

      if (c.type === 'zener') {
        const n1 = getNode(pins[0]);
        const n2 = getNode(pins[1]);
        const vd = nodeV(xVec, n1) - nodeV(xVec, n2);
        const { id, gd } = evalZener(vd, Math.max(1.8, c.value || 5.1));
        stampG(A, n1, n2, gd);
        stampI(b, n1, n2, id - gd * vd);
        continue;
      }

      if (c.type === 'mov') {
        const n1 = getNode(pins[0]);
        const n2 = getNode(pins[1]);
        const vd = nodeV(xVec, n1) - nodeV(xVec, n2);
        const { id, gd } = evalMov(vd, Math.max(3, c.value || 15));
        stampG(A, n1, n2, gd);
        stampI(b, n1, n2, id - gd * vd);
        continue;
      }

      if (c.type === 'npn') {
        const nb = getNode(pins[0]);
        const nc = getNode(pins[1]);
        const ne = getNode(pins[2]);
        const vbe = nodeV(xVec, nb) - nodeV(xVec, ne);
        const vce = nodeV(xVec, nc) - nodeV(xVec, ne);
        const beta = Math.max(5, c.value || 100);
        const be = evalDiode(vbe, 0.7, 15);
        stampG(A, nb, ne, be.gd);
        stampI(b, nb, ne, be.id - be.gd * vbe);

        const vSat = 0.2;
        const sat = vce > 0 ? Math.tanh(vce / vSat) : 0;
        const dSat = vce > 0 ? (1 - sat * sat) / vSat : 0;
        const ic = beta * Math.max(0, be.id - G_OPEN * vbe) * sat + G_OPEN * vce;
        const gce = beta * Math.max(0, be.id) * dSat + G_OPEN;
        const gm = beta * be.gd * sat;
        if (nc > 0) {
          if (nb > 0) A[nc - 1][nb - 1] += gm;
          if (ne > 0) A[nc - 1][ne - 1] -= gm;
        }
        if (ne > 0) {
          if (nb > 0) A[ne - 1][nb - 1] -= gm;
          if (ne > 0) A[ne - 1][ne - 1] += gm;
        }
        stampG(A, nc, ne, gce);
        stampI(b, nc, ne, ic - gm * vbe - gce * vce);
        continue;
      }

      if (c.type === 'pnp') {
        const nb = getNode(pins[0]);
        const ne = getNode(pins[1]);
        const nc = getNode(pins[2]);
        const veb = nodeV(xVec, ne) - nodeV(xVec, nb);
        const vec = nodeV(xVec, ne) - nodeV(xVec, nc);
        const beta = Math.max(5, c.value || 100);
        const eb = evalDiode(veb, 0.7, 15);
        stampG(A, ne, nb, eb.gd);
        stampI(b, ne, nb, eb.id - eb.gd * veb);

        const vSat = 0.2;
        const sat = vec > 0 ? Math.tanh(vec / vSat) : 0;
        const dSat = vec > 0 ? (1 - sat * sat) / vSat : 0;
        const ic = beta * Math.max(0, eb.id - G_OPEN * veb) * sat + G_OPEN * vec;
        const gec = beta * Math.max(0, eb.id) * dSat + G_OPEN;
        const gm = beta * eb.gd * sat;
        if (ne > 0) {
          if (ne > 0) A[ne - 1][ne - 1] += gm;
          if (nb > 0) A[ne - 1][nb - 1] -= gm;
        }
        if (nc > 0) {
          if (ne > 0) A[nc - 1][ne - 1] -= gm;
          if (nb > 0) A[nc - 1][nb - 1] += gm;
        }
        stampG(A, ne, nc, gec);
        stampI(b, ne, nc, ic - gm * veb - gec * vec);
        continue;
      }

      if (c.type === 'nmos' || c.type === 'pmos') {
        const ng = getNode(pins[0]);
        const n1 = getNode(pins[1]); // Drain (nmos) or Source (pmos)
        const n2 = getNode(pins[2]); // Source (nmos) or Drain (pmos)
        stampG(A, ng, 0, G_MIN * 10);
        const vg = nodeV(xVec, ng);
        const vth = Math.max(0.4, c.value || 2.0);
        const vCtrl = c.type === 'nmos' ? vg - nodeV(xVec, n2) : nodeV(xVec, n1) - vg;
        const over = Math.max(0, vCtrl - vth);
        const rds = over > 0.05 ? Math.max(0.25, 2.0 / (over * over + 0.05)) : 1 / G_OPEN;
        stampG(A, n1, n2, 1 / rds);
        continue;
      }

      if (c.type === 'scr') {
        const ng = getNode(pins[0]);
        const na = getNode(pins[1]);
        const nk = getNode(pins[2]);
        stampG(A, ng, nk, 1 / 1000); // gate input resistance
        const latched = state.scrLatched.get(c.id) ?? false;
        if (latched) {
          const vDrop = nodeV(xVec, na) - nodeV(xVec, nk);
          const { id, gd } = evalDiode(vDrop, 0.9, 1.0);
          stampG(A, na, nk, gd);
          stampI(b, na, nk, id - gd * vDrop);
        } else {
          stampG(A, na, nk, G_OPEN);
        }
        continue;
      }

      if (c.type === 'vreg') {
        const nIn = getNode(pins[0]);
        const nGnd = getNode(pins[1]);
        const nOut = getNode(pins[2]);
        const vIn = nodeV(xVec, nIn) - nodeV(xVec, nGnd);
        const vSet = Math.max(1.2, c.value || 5);
        const vTarget = vIn > 1.0 ? Math.min(vSet, Math.max(0, vIn - 1.2)) : 0;
        stampG(A, nIn, nGnd, 1e-4);
        const gOut = 1 / 2;
        stampG(A, nOut, nGnd, gOut);
        stampI(b, nOut, nGnd, -gOut * vTarget);
        continue;
      }

      if (c.type === 'opamp') {
        const nP = getNode(pins[0]);
        const nM = getNode(pins[1]);
        const nOut = getNode(pins[2]);
        const vp = nodeV(xVec, nP);
        const vm = nodeV(xVec, nM);
        const vRail = Math.max(3, c.value || 15);
        const aol = 400;
        const t = Math.tanh(Math.max(-18, Math.min(18, (aol * (vp - vm)) / vRail)));
        const vTarget = vRail * t;
        const dVdVp = aol * (1 - t * t);
        const dVdVm = -dVdVp;
        const gOut = 1 / 10;
        stampG(A, nP, 0, G_LOGIC_IN);
        stampG(A, nM, 0, G_LOGIC_IN);
        if (nOut > 0) {
          A[nOut - 1][nOut - 1] += gOut;
          if (nP > 0) A[nOut - 1][nP - 1] -= gOut * dVdVp;
          if (nM > 0) A[nOut - 1][nM - 1] -= gOut * dVdVm;
          b[nOut - 1] += gOut * (vTarget - dVdVp * vp - dVdVm * vm);
        }
        continue;
      }

      if (c.type === 'logic_in' || c.type === 'clock') {
        const nOut = getNode(pins[0]);
        const high = c.type === 'logic_in' ? Boolean(c.isClosed) : getClockHigh(c);
        const gOut = 1 / LOGIC_OUT_R;
        stampG(A, nOut, 0, gOut);
        if (nOut > 0) b[nOut - 1] += gOut * (high ? c.value || 5 : 0);
        continue;
      }

      if (c.type === 'logic_out') {
        stampG(A, getNode(pins[0]), 0, G_LOGIC_IN);
        continue;
      }

      if (c.type === 'hex_display') {
        for (let p = 0; p < 4; p++) stampG(A, getNode(pins[p]), 0, G_LOGIC_IN);
        continue;
      }

      if (c.type === 'd_flipflop') {
        stampG(A, getNode(pins[0]), 0, G_LOGIC_IN);
        stampG(A, getNode(pins[1]), 0, G_LOGIC_IN);
        const nOut = getNode(pins[2]);
        const q = state.ffState.get(c.id) ?? false;
        const gOut = 1 / LOGIC_OUT_R;
        stampG(A, nOut, 0, gOut);
        if (nOut > 0) b[nOut - 1] += gOut * (q ? c.value || 5 : 0);
        continue;
      }

      if (isLogicGate2In(c.type)) {
        stampG(A, getNode(pins[0]), 0, G_LOGIC_IN);
        stampG(A, getNode(pins[1]), 0, G_LOGIC_IN);
        const nOut = getNode(pins[2]);
        const gOut = 1 / LOGIC_OUT_R;
        stampG(A, nOut, 0, gOut);
        if (nOut > 0) b[nOut - 1] += gOut * (gateHighState.get(c.id) ? c.value || 5 : 0);
        continue;
      }

      if (c.type === 'not_gate' || c.type === 'buffer_gate') {
        stampG(A, getNode(pins[0]), 0, G_LOGIC_IN);
        const nOut = getNode(pins[1]);
        const gOut = 1 / LOGIC_OUT_R;
        stampG(A, nOut, 0, gOut);
        if (nOut > 0) b[nOut - 1] += gOut * (gateHighState.get(c.id) ? c.value || 5 : 0);
        continue;
      }

      stampG(A, getNode(pins[0]), getNode(pins[1]), 1 / getLinearR(c));
    }

    for (let k = 0; k < vSources.length; k++) {
      const vs = vSources[k];
      const pins = compPins.get(vs.id)!;
      const np = getNode(pins[0]);
      const nn = getNode(pins[1]);
      const row = nodeCount + k;
      if (np > 0) {
        A[row][np - 1] += 1;
        A[np - 1][row] += 1;
      }
      if (nn > 0) {
        A[row][nn - 1] -= 1;
        A[nn - 1][row] -= 1;
      }
      // Small realistic internal resistance (10 mΩ) prevents singular matrices on shorts/parallel sources
      A[row][row] -= 0.01;
      b[row] = getSourceVoltage(vs);
    }

    for (let k = 0; k < transformers.length; k++) {
      const tf = transformers[k];
      const pins = compPins.get(tf.id)!;
      const np1 = getNode(pins[0]);
      const np2 = getNode(pins[1]);
      const ns1 = getNode(pins[2]);
      const ns2 = getNode(pins[3]);
      const n = Math.max(0.05, tf.value || 0.5);
      const row = nodeCount + vSources.length + k;
      stampG(A, np1, np2, 1e-6);
      stampG(A, ns1, ns2, 1e-6);
      if (ns1 > 0) A[row][ns1 - 1] += 1;
      if (ns2 > 0) A[row][ns2 - 1] -= 1;
      if (np1 > 0) A[row][np1 - 1] -= n;
      if (np2 > 0) A[row][np2 - 1] += n;
      if (ns1 > 0) A[ns1 - 1][row] -= 1;
      if (ns2 > 0) A[ns2 - 1][row] += 1;
      if (np1 > 0) A[np1 - 1][row] += n;
      if (np2 > 0) A[np2 - 1][row] -= n;
    }

    const sol = solveLinearSystem(A, b);
    if (!sol) {
      converged = false;
      break;
    }

    let maxDelta = 0;
    const damped = new Float64Array(mnaSize);
    for (let i = 0; i < mnaSize; i++) {
      let delta = sol[i] - xVec[i];
      if (hasDiodeLike && i < nodeCount) {
        if (delta > 0.85) delta = 0.85;
        if (delta < -0.85) delta = -0.85;
      }
      damped[i] = xVec[i] + delta;
      maxDelta = Math.max(maxDelta, Math.abs(delta));
    }
    xVec = damped;
    lastSolved = xVec;

    const prevGates = new Map(gateHighState);
    updateGateStates(xVec);
    let gateChanged = false;
    for (const [gid, val] of gateHighState.entries()) {
      if (prevGates.get(gid) !== val) gateChanged = true;
    }
    if (!hasNonlinear || (!gateChanged && maxDelta < 1e-4)) {
      converged = true;
      break;
    }
  }

  state.lastNodeVoltages.clear();
  for (const [root, idx] of rootToIndex.entries()) {
    state.lastNodeVoltages.set(root, idx === 0 ? 0 : lastSolved[idx - 1]);
  }

  const nodeVoltages: Record<string, number> = {};
  for (const pt of allPoints) {
    const idx = getNode(pt.key);
    nodeVoltages[pt.key] = idx === 0 ? 0 : lastSolved[idx - 1];
  }

  const readings: Record<string, ComponentReading> = {};
  const faults: SimulationFault[] = [];
  const pinInjections = new Map<string, number>();
  const addPinCurrent = (pinKey: string, val: number) => {
    pinInjections.set(pinKey, (pinInjections.get(pinKey) ?? 0) + val);
  };

  let totalPower = 0;
  const newlyBlownFuseIds: string[] = [];
  const sourceIdxMap = new Map<string, number>();
  vSources.forEach((vs, i) => sourceIdxMap.set(vs.id, i));
  const tfIdxMap = new Map<string, number>();
  transformers.forEach((tf, i) => tfIdxMap.set(tf.id, i));

  for (const c of components) {
    const pins = compPins.get(c.id)!;
    const pinV = pins.map((pk) => nodeVoltages[pk] ?? 0);

    if (c.type === 'ground') {
      readings[c.id] = { voltage: 0, current: 0, power: 0, pinVoltages: [0] };
      continue;
    }

    if (c.type === 'vcc') {
      const iOut = (c.value - pinV[0]) / 0.1;
      if (iOut > 0) totalPower += c.value * iOut;
      addPinCurrent(pins[0], iOut);
      readings[c.id] = { voltage: pinV[0], current: iOut, power: -c.value * iOut, pinVoltages: pinV };
      continue;
    }

    if (
      c.type === 'battery' ||
      c.type === 'ac_source' ||
      c.type === 'square_source' ||
      c.type === 'triangle_source'
    ) {
      const k = sourceIdxMap.get(c.id)!;
      const iOut = -lastSolved[nodeCount + k];
      const vDrop = pinV[0] - pinV[1];
      const pSupplied = vDrop * iOut;
      if (pSupplied > 0) totalPower += pSupplied;
      addPinCurrent(pins[0], iOut);
      addPinCurrent(pins[1], -iOut);
      let warning: string | undefined;
      if (Math.abs(iOut) > 15) {
        warning = 'Short circuit detected';
        faults.push({
          id: `short-${c.id}`,
          severity: 'error',
          componentId: c.id,
          message: `${c.label}: Short circuit (${iOut.toFixed(1)} A). Add load resistance.`,
        });
      }
      readings[c.id] = { voltage: vDrop, current: iOut, power: -pSupplied, pinVoltages: pinV, warning };
      continue;
    }

    if (c.type === 'current_source') {
      const vDrop = pinV[0] - pinV[1];
      const iOut = c.value;
      const pSupplied = -vDrop * iOut;
      if (pSupplied > 0) totalPower += pSupplied;
      addPinCurrent(pins[0], -iOut);
      addPinCurrent(pins[1], iOut);
      readings[c.id] = { voltage: vDrop, current: iOut, power: -pSupplied, pinVoltages: pinV };
      continue;
    }

    if (c.type === 'transformer') {
      const k = tfIdxMap.get(c.id)!;
      const n = Math.max(0.05, c.value || 0.5);
      const iSec = lastSolved[nodeCount + vSources.length + k];
      const iPrim = n * iSec;
      const vSec = pinV[2] - pinV[3];
      addPinCurrent(pins[0], -iPrim);
      addPinCurrent(pins[1], iPrim);
      addPinCurrent(pins[2], iSec);
      addPinCurrent(pins[3], -iSec);
      readings[c.id] = { voltage: vSec, current: iSec, power: vSec * iSec, pinVoltages: pinV };
      continue;
    }

    if (c.type === 'capacitor' || c.type === 'electrolytic_cap') {
      const vDrop = pinV[0] - pinV[1];
      const current = (Math.max(1e-12, c.value) * (vDrop - (state.capacitorVoltages.get(c.id) ?? 0))) / safeDt;
      state.capacitorVoltages.set(c.id, vDrop);
      addPinCurrent(pins[0], -current);
      addPinCurrent(pins[1], current);
      let warning: string | undefined;
      if (c.type === 'electrolytic_cap' && vDrop < -1.0) {
        warning = 'Reverse polarity!';
        faults.push({
          id: `pol-${c.id}`,
          severity: 'warning',
          componentId: c.id,
          message: `${c.label}: Electrolytic capacitor reverse-biased (${vDrop.toFixed(1)}V).`,
        });
      }
      readings[c.id] = { voltage: vDrop, current, power: vDrop * current, pinVoltages: pinV, warning };
      continue;
    }

    if (c.type === 'inductor') {
      const vDrop = pinV[0] - pinV[1];
      const current = (state.inductorCurrents.get(c.id) ?? 0) + (safeDt / Math.max(1e-6, c.value)) * vDrop;
      state.inductorCurrents.set(c.id, current);
      addPinCurrent(pins[0], -current);
      addPinCurrent(pins[1], current);
      readings[c.id] = { voltage: vDrop, current, power: vDrop * current, pinVoltages: pinV };
      continue;
    }

    if (c.type === 'spdt') {
      const toA = c.isClosed !== false;
      const iA = (pinV[0] - pinV[1]) / (toA ? R_CLOSED_SWITCH : 1 / G_OPEN);
      const iB = (pinV[0] - pinV[2]) / (toA ? 1 / G_OPEN : R_CLOSED_SWITCH);
      const activeI = toA ? iA : iB;
      addPinCurrent(pins[0], -(iA + iB));
      addPinCurrent(pins[1], iA);
      addPinCurrent(pins[2], iB);
      readings[c.id] = {
        voltage: toA ? pinV[0] - pinV[1] : pinV[0] - pinV[2],
        current: activeI,
        power: Math.abs(activeI * (toA ? pinV[0] - pinV[1] : pinV[0] - pinV[2])),
        pinVoltages: pinV,
      };
      continue;
    }

    if (c.type === 'dpst') {
      const r = c.isClosed ? R_CLOSED_SWITCH : 1 / G_OPEN;
      const i1 = (pinV[0] - pinV[1]) / r;
      const i2 = (pinV[2] - pinV[3]) / r;
      addPinCurrent(pins[0], -i1);
      addPinCurrent(pins[1], i1);
      addPinCurrent(pins[2], -i2);
      addPinCurrent(pins[3], i2);
      readings[c.id] = { voltage: pinV[0] - pinV[1], current: i1, power: Math.abs((pinV[0] - pinV[1]) * i1), pinVoltages: pinV };
      continue;
    }

    if (c.type === 'relay') {
      const coilV = pinV[0] - pinV[1];
      const coilI = coilV / Math.max(10, c.value || 120);
      const energized = Math.abs(coilI) >= 0.025;
      state.relayClosed.set(c.id, energized);
      const loadI = (pinV[2] - pinV[3]) / (energized ? R_CLOSED_SWITCH : 1 / G_OPEN);
      addPinCurrent(pins[0], -coilI);
      addPinCurrent(pins[1], coilI);
      addPinCurrent(pins[2], -loadI);
      addPinCurrent(pins[3], loadI);
      readings[c.id] = {
        voltage: coilV,
        current: coilI,
        power: Math.abs(coilV * coilI),
        pinVoltages: pinV,
        extraNum: energized ? 1 : 0,
      };
      continue;
    }

    if (c.type === 'diode' || c.type === 'schottky' || c.type === 'led') {
      const vDrop = pinV[0] - pinV[1];
      const vf =
        c.type === 'led'
          ? LED_SPECS[c.color ?? 'red'].vf
          : c.type === 'schottky'
          ? Math.max(0.15, c.value || 0.3)
          : Math.max(0.2, c.value || 0.7);
      const rOn = c.type === 'led' ? 12 : c.type === 'schottky' ? 1.0 : 1.5;
      const current = evalDiode(vDrop, vf, rOn).id;
      addPinCurrent(pins[0], -current);
      addPinCurrent(pins[1], current);
      let warning: string | undefined;
      if (c.type === 'led') {
        if (current > 0.03) {
          warning = `Over-current (${(current * 1000).toFixed(0)} mA)`;
          faults.push({
            id: `led-${c.id}`,
            severity: current > 0.12 ? 'error' : 'warning',
            componentId: c.id,
            message: `${c.label}: Current ${(current * 1000).toFixed(0)} mA exceeds typical 20 mA rating.`,
          });
        } else if (vDrop < -5.0) {
          warning = `Reverse voltage (${vDrop.toFixed(1)} V) — exceeds 5V rating`;
          faults.push({
            id: `led-rev-${c.id}`,
            severity: 'error',
            componentId: c.id,
            message: `${c.label}: Reverse voltage ${vDrop.toFixed(1)} V exceeds typical 5 V LED rating. Flip LED polarity.`,
          });
        } else if (vDrop < -0.5) {
          warning = 'Reverse biased — flip LED polarity';
          faults.push({
            id: `led-rev-${c.id}`,
            severity: 'warning',
            componentId: c.id,
            message: `${c.label}: Reverse biased (${vDrop.toFixed(1)} V). Flip LED polarity to light it.`,
          });
        }
      }
      readings[c.id] = { voltage: vDrop, current, power: vDrop * current, pinVoltages: pinV, warning };
      continue;
    }

    if (c.type === 'zener') {
      const vDrop = pinV[0] - pinV[1];
      const current = evalZener(vDrop, Math.max(1.8, c.value || 5.1)).id;
      addPinCurrent(pins[0], -current);
      addPinCurrent(pins[1], current);
      readings[c.id] = { voltage: vDrop, current, power: Math.abs(vDrop * current), pinVoltages: pinV };
      continue;
    }

    if (c.type === 'mov') {
      const vDrop = pinV[0] - pinV[1];
      const current = evalMov(vDrop, Math.max(3, c.value || 15)).id;
      addPinCurrent(pins[0], -current);
      addPinCurrent(pins[1], current);
      readings[c.id] = { voltage: vDrop, current, power: Math.abs(vDrop * current), pinVoltages: pinV };
      continue;
    }

    if (c.type === 'npn') {
      const [vb, vc, ve] = pinV;
      const vbe = vb - ve;
      const vce = vc - ve;
      const beta = Math.max(5, c.value || 100);
      const ib = evalDiode(vbe, 0.7, 15).id;
      const sat = vce > 0 ? Math.tanh(vce / 0.2) : 0;
      const ic = beta * Math.max(0, ib - G_OPEN * vbe) * sat + G_OPEN * vce;
      addPinCurrent(pins[0], -ib);
      addPinCurrent(pins[1], -ic);
      addPinCurrent(pins[2], ib + ic);
      readings[c.id] = { voltage: vce, current: ic, power: vce * ic + vbe * ib, pinVoltages: pinV, baseCurrent: ib, vbe };
      continue;
    }

    if (c.type === 'pnp') {
      const [vb, ve, vc] = pinV;
      const veb = ve - vb;
      const vec = ve - vc;
      const beta = Math.max(5, c.value || 100);
      const ib = evalDiode(veb, 0.7, 15).id;
      const sat = vec > 0 ? Math.tanh(vec / 0.2) : 0;
      const ic = beta * Math.max(0, ib - G_OPEN * veb) * sat + G_OPEN * vec;
      addPinCurrent(pins[0], ib);
      addPinCurrent(pins[1], -(ib + ic));
      addPinCurrent(pins[2], ic);
      readings[c.id] = { voltage: vec, current: ic, power: vec * ic + veb * ib, pinVoltages: pinV, baseCurrent: ib, vbe: veb };
      continue;
    }

    if (c.type === 'nmos' || c.type === 'pmos') {
      const [vg, v1, v2] = pinV;
      const vth = Math.max(0.4, c.value || 2.0);
      const vCtrl = c.type === 'nmos' ? vg - v2 : v1 - vg;
      const over = Math.max(0, vCtrl - vth);
      const rds = over > 0.05 ? Math.max(0.25, 2.0 / (over * over + 0.05)) : 1 / G_OPEN;
      const i = (v1 - v2) / rds;
      addPinCurrent(pins[1], -i);
      addPinCurrent(pins[2], i);
      readings[c.id] = { voltage: v1 - v2, current: i, power: Math.abs((v1 - v2) * i), pinVoltages: pinV };
      continue;
    }

    if (c.type === 'scr') {
      const [vg, va, vk] = pinV;
      const vgk = vg - vk;
      const vak = va - vk;
      let latched = state.scrLatched.get(c.id) ?? false;
      if (vgk >= (c.value || 1.0) && vak > 0.9) latched = true;
      const current = latched ? evalDiode(vak, 0.9, 1.0).id : vak * G_OPEN;
      if (latched && current < 0.002) latched = false;
      state.scrLatched.set(c.id, latched);
      addPinCurrent(pins[1], -current);
      addPinCurrent(pins[2], current);
      readings[c.id] = { voltage: vak, current, power: Math.abs(vak * current), pinVoltages: pinV, extraNum: latched ? 1 : 0 };
      continue;
    }

    if (c.type === 'vreg') {
      const [vIn, vGnd, vOut] = pinV;
      const vSet = Math.max(1.2, c.value || 5);
      const vTarget = vIn - vGnd > 1.0 ? Math.min(vSet, Math.max(0, vIn - vGnd - 1.2)) : 0;
      const iOut = (vTarget - (vOut - vGnd)) / 2;
      addPinCurrent(pins[2], iOut);
      readings[c.id] = { voltage: vOut - vGnd, current: iOut, power: Math.abs((vOut - vGnd) * iOut), pinVoltages: pinV };
      continue;
    }

    if (c.type === 'opamp') {
      const [vp, vm, vOut] = pinV;
      const vRail = Math.max(3, c.value || 15);
      const vTarget = vRail * Math.tanh((400 * (vp - vm)) / vRail);
      const iOut = (vTarget - vOut) / 10;
      addPinCurrent(pins[2], iOut);
      readings[c.id] = { voltage: vOut, current: iOut, power: Math.abs(vOut * iOut), pinVoltages: pinV };
      continue;
    }

    if (c.type === 'logic_in' || c.type === 'clock') {
      const high = c.type === 'logic_in' ? Boolean(c.isClosed) : getClockHigh(c);
      const target = high ? c.value || 5 : 0;
      const iOut = (target - pinV[0]) / LOGIC_OUT_R;
      addPinCurrent(pins[0], iOut);
      readings[c.id] = { voltage: pinV[0], current: iOut, power: Math.abs(pinV[0] * iOut), pinVoltages: pinV, logicHigh: high };
      continue;
    }

    if (c.type === 'logic_out') {
      const high = pinV[0] >= LOGIC_THRESHOLD;
      readings[c.id] = { voltage: pinV[0], current: pinV[0] * G_LOGIC_IN, power: 0, pinVoltages: pinV, logicHigh: high };
      continue;
    }

    if (c.type === 'hex_display') {
      const d3 = pinV[0] >= LOGIC_THRESHOLD ? 8 : 0;
      const d2 = pinV[1] >= LOGIC_THRESHOLD ? 4 : 0;
      const d1 = pinV[2] >= LOGIC_THRESHOLD ? 2 : 0;
      const d0 = pinV[3] >= LOGIC_THRESHOLD ? 1 : 0;
      const hexVal = d3 + d2 + d1 + d0;
      readings[c.id] = { voltage: hexVal, current: 0, power: 0, pinVoltages: pinV, extraNum: hexVal, logicHigh: hexVal > 0 };
      continue;
    }

    if (c.type === 'd_flipflop') {
      const dHigh = pinV[0] >= LOGIC_THRESHOLD;
      const clkHigh = pinV[1] >= LOGIC_THRESHOLD;
      const prevClk = state.ffPrevClk.get(c.id) ?? false;
      let q = state.ffState.get(c.id) ?? false;
      if (clkHigh && !prevClk) q = dHigh; // rising edge trigger
      state.ffPrevClk.set(c.id, clkHigh);
      state.ffState.set(c.id, q);
      const target = q ? c.value || 5 : 0;
      const iOut = (target - pinV[2]) / LOGIC_OUT_R;
      addPinCurrent(pins[2], iOut);
      readings[c.id] = { voltage: pinV[2], current: iOut, power: Math.abs(pinV[2] * iOut), pinVoltages: pinV, logicHigh: q };
      continue;
    }

    if (isLogicGate2In(c.type)) {
      const high = gateHighState.get(c.id) ?? false;
      const target = high ? c.value || 5 : 0;
      const iOut = (target - pinV[2]) / LOGIC_OUT_R;
      addPinCurrent(pins[2], iOut);
      readings[c.id] = { voltage: pinV[2], current: iOut, power: Math.abs(pinV[2] * iOut), pinVoltages: pinV, logicHigh: high };
      continue;
    }

    if (c.type === 'not_gate' || c.type === 'buffer_gate') {
      const high = gateHighState.get(c.id) ?? false;
      const target = high ? c.value || 5 : 0;
      const iOut = (target - pinV[1]) / LOGIC_OUT_R;
      addPinCurrent(pins[1], iOut);
      readings[c.id] = { voltage: pinV[1], current: iOut, power: Math.abs(pinV[1] * iOut), pinVoltages: pinV, logicHigh: high };
      continue;
    }

    // Linear 2-pin component
    const vDrop = pinV[0] - pinV[1];
    const current = vDrop / getLinearR(c);
    addPinCurrent(pins[0], -current);
    addPinCurrent(pins[1], current);

    let warning: string | undefined;
    if (c.type === 'fuse' || c.type === 'mcb') {
      const name = c.type === 'mcb' ? 'MCB tripped' : 'Fuse blown';
      if (c.isBlown) {
        warning = `${name} — click to reset`;
        faults.push({
          id: `trip-${c.id}`,
          severity: 'error',
          componentId: c.id,
          message: `${c.label}: ${name} (open circuit). Click to reset.`,
        });
      } else if (Math.abs(current) > c.value) {
        newlyBlownFuseIds.push(c.id);
        warning = 'Tripping!';
      }
    }

    const power = vDrop * current;
    if (c.type === 'resistor' && Math.abs(power) > 0.25) {
      const mw = Math.abs(power) >= 1 ? `${Math.abs(power).toFixed(2)} W` : `${(Math.abs(power) * 1000).toFixed(0)} mW`;
      warning = `High power (${mw}) — exceeds ¼W rating`;
      faults.push({
        id: `pwr-${c.id}`,
        severity: Math.abs(power) > 0.5 ? 'error' : 'warning',
        componentId: c.id,
        message: `${c.label}: Dissipating ${mw} (exceeds standard ¼W resistor rating).`,
      });
    }

    readings[c.id] = { voltage: vDrop, current, power, pinVoltages: pinV, warning };
  }

  if (autoGround && vSources.length > 0) {
    faults.push({
      id: 'auto-ground',
      severity: 'info',
      message: 'Using negative source terminal as automatic 0V reference.',
    });
  }

  return {
    snapshot: {
      time: state.simTime,
      nodeVoltages,
      components: readings,
      wireCurrents: computeWireCurrents(wires, pinInjections),
      totalPower,
      nodeCount,
      autoGround,
      faults,
      converged,
    },
    newlyBlownFuseIds,
  };
}

export interface CircuitReadiness {
  ready: boolean;
  reason: string;
}

const POWER_SOURCE_TYPES = new Set<CircuitComponent['type']>([
  'battery',
  'ac_source',
  'square_source',
  'triangle_source',
  'current_source',
  'vcc',
  'clock',
  'logic_in',
]);

const SINGLE_PIN_SOURCE_TYPES = new Set<CircuitComponent['type']>([
  'vcc',
  'clock',
  'logic_in',
]);

export function checkCircuitComplete(circuit: CircuitData): CircuitReadiness {
  const { components, wires } = circuit;
  if (components.length === 0) {
    return {
      ready: false,
      reason: 'Blank canvas: add components and wire a complete circuit before running.',
    };
  }
  const sources = components.filter((c) => POWER_SOURCE_TYPES.has(c.type));
  if (sources.length === 0) {
    return {
      ready: false,
      reason: 'Add a power source (Battery, AC, VCC, etc.) to run simulation.',
    };
  }
  const loads = components.filter((c) => !POWER_SOURCE_TYPES.has(c.type) && c.type !== 'ground');
  if (loads.length === 0) {
    return {
      ready: false,
      reason: 'Add a load component (Resistor, LED, Lamp, etc.) to complete the circuit.',
    };
  }
  if (wires.length === 0) {
    return {
      ready: false,
      reason: 'Connect components with wires to form a complete loop before running.',
    };
  }

  // Build wire-only UnionFind so we check real closed paths through load components
  const uf = new UnionFind();
  const compPins = new Map<string, string[]>();
  const allPts: Array<{ key: string; x: number; y: number }> = [];
  const seen = new Set<string>();
  const addPt = (x: number, y: number): string => {
    const k = pointKey(x, y);
    uf.add(k);
    if (!seen.has(k)) {
      seen.add(k);
      allPts.push({ key: k, x: Math.round(x), y: Math.round(y) });
    }
    return k;
  };

  for (const c of components) {
    compPins.set(c.id, getComponentPins(c).map((p) => addPt(p.x, p.y)));
  }
  for (const w of wires) {
    const a = addPt(w.x1, w.y1);
    const b = addPt(w.x2, w.y2);
    uf.union(a, b);
  }
  for (const w of wires) {
    const a = pointKey(w.x1, w.y1);
    for (const pt of allPts) {
      if (pointOnOrthogonalSegment(pt.x, pt.y, w.x1, w.y1, w.x2, w.y2)) {
        uf.union(pt.key, a);
      }
    }
  }

  // Build adjacency of wire-nets via non-source components (ignoring switch open state
  // so users can start a complete circuit and flip switches live).
  const adj = new Map<string, Set<string>>();
  const connectNets = (a: string, b: string) => {
    if (a === b) return;
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };

  const loadNets = new Set<string>();
  for (const c of loads) {
    const nets = (compPins.get(c.id) ?? []).map((pk) => uf.find(pk));
    nets.forEach((n) => loadNets.add(n));
    if (c.type === 'transformer' && nets.length >= 4) {
      connectNets(nets[0], nets[1]);
      connectNets(nets[2], nets[3]);
    } else if (c.type === 'relay' && nets.length >= 4) {
      connectNets(nets[0], nets[1]);
      connectNets(nets[2], nets[3]);
    } else if (c.type === 'dpst' && nets.length >= 4) {
      connectNets(nets[0], nets[1]);
      connectNets(nets[2], nets[3]);
    } else {
      for (let i = 0; i < nets.length; i++) {
        for (let j = i + 1; j < nets.length; j++) {
          connectNets(nets[i], nets[j]);
        }
      }
    }
  }

  // Check 2-pin power sources for a closed path from (+) to (-) passing through at least one load
  for (const src of sources) {
    if (SINGLE_PIN_SOURCE_TYPES.has(src.type)) continue;
    const pins = compPins.get(src.id) ?? [];
    if (pins.length < 2) continue;
    const startNet = uf.find(pins[0]);
    const endNet = uf.find(pins[1]);
    if (startNet === endNet) continue; // direct short across source without load path

    const visited = new Set<string>([startNet]);
    const queue: Array<{ net: string; touchedLoad: boolean }> = [
      { net: startNet, touchedLoad: loadNets.has(startNet) },
    ];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const neighbors = adj.get(cur.net);
      if (!neighbors) continue;
      for (const nxt of neighbors) {
        if (nxt === endNet && cur.touchedLoad) {
          return { ready: true, reason: '' };
        }
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push({ net: nxt, touchedLoad: cur.touchedLoad || loadNets.has(nxt) });
        }
      }
    }
  }

  // Check single-pin sources (logic_in, vcc, clock) connected to at least one load component
  for (const src of sources) {
    if (!SINGLE_PIN_SOURCE_TYPES.has(src.type)) continue;
    const pins = compPins.get(src.id) ?? [];
    if (pins[0] && loadNets.has(uf.find(pins[0]))) {
      return { ready: true, reason: '' };
    }
  }

  return {
    ready: false,
    reason: 'Incomplete circuit: connect a closed path from source (+) back to (−) to run.',
  };
}

