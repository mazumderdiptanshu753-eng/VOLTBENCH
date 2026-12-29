import { COMPONENT_CATALOG } from '../data/catalog';
import { formatComponentValue, formatEng } from './format';
import { getComponentPins, pointKey } from './geometry';
import { SolverState, stepCircuitSimulation } from './solver';
import type { CircuitComponent, CircuitData, SimulationSnapshot } from '../types/circuit';

const G_MIN = 1e-10;
const G_OPEN = 1e-8;
const R_CLOSED_SWITCH = 0.05;
const R_AMMETER = 0.02;
const R_VOLTMETER = 1e8;
const R_FUSE_INTACT = 0.05;
const R_INDUCTOR_DCR = 0.05;

interface Complex {
  re: number;
  im: number;
}

const cAdd = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
const cSub = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
const cMul = (a: Complex, b: Complex): Complex => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
const cDiv = (a: Complex, b: Complex): Complex => {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-30) return { re: 0, im: 0 };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
};
const cAbs = (a: Complex): number => Math.hypot(a.re, a.im);
const cArgDeg = (a: Complex): number => (Math.atan2(a.im, a.re) * 180) / Math.PI;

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

function pointOnSeg(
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

function buildTopology(circuit: CircuitData, refSourceId?: string) {
  const uf = new UnionFind();
  const compPins = new Map<string, string[]>();
  const allPts: Array<{ key: string; x: number; y: number }> = [];
  const seen = new Set<string>();
  const addPt = (x: number, y: number) => {
    const k = pointKey(x, y);
    uf.add(k);
    if (!seen.has(k)) {
      seen.add(k);
      allPts.push({ key: k, x: Math.round(x), y: Math.round(y) });
    }
    return k;
  };

  for (const c of circuit.components) {
    compPins.set(c.id, getComponentPins(c).map((p) => addPt(p.x, p.y)));
  }
  for (const w of circuit.wires) {
    const a = addPt(w.x1, w.y1);
    const b = addPt(w.x2, w.y2);
    uf.union(a, b);
  }
  for (const w of circuit.wires) {
    const a = pointKey(w.x1, w.y1);
    for (const pt of allPts) {
      if (pointOnSeg(pt.x, pt.y, w.x1, w.y1, w.x2, w.y2)) {
        uf.union(pt.key, a);
      }
    }
  }

  let groundRoot: string | null = null;
  for (const c of circuit.components) {
    if (c.type === 'ground') {
      const pins = compPins.get(c.id);
      if (pins?.[0]) {
        groundRoot = uf.find(pins[0]);
        break;
      }
    }
  }
  if (!groundRoot) {
    const refSrc =
      circuit.components.find((c) => c.id === refSourceId) ??
      circuit.components.find(
        (c) =>
          c.type === 'battery' ||
          c.type === 'ac_source' ||
          c.type === 'square_source' ||
          c.type === 'triangle_source'
      );
    if (refSrc) {
      const pins = compPins.get(refSrc.id);
      if (pins && pins.length >= 2) groundRoot = uf.find(pins[1]);
    }
  }

  const rootToNode = new Map<string, number>();
  if (groundRoot) rootToNode.set(groundRoot, 0);
  let nextId = 1;
  for (const pt of allPts) {
    const r = uf.find(pt.key);
    if (!rootToNode.has(r)) rootToNode.set(r, nextId++);
  }

  const nodeOf = (k: string): number => rootToNode.get(uf.find(k)) ?? 0;
  const nodeCount = nextId - 1;
  return { uf, compPins, allPts, nodeOf, nodeCount, groundRoot };
}

function getLinearR(c: CircuitComponent): number {
  switch (c.type) {
    case 'resistor':
    case 'lamp':
    case 'motor':
    case 'buzzer':
    case 'speaker':
      return Math.max(0.5, c.value);
    case 'potentiometer':
      return Math.max(1, c.value * Math.max(0.01, Math.min(1, c.secondary ?? 0.5)));
    case 'ldr': {
      const rDark = Math.max(100, c.value || 100000);
      const light = Math.max(0, Math.min(1, c.secondary ?? 0.35));
      return rDark * Math.pow(180 / rDark, light);
    }
    case 'thermistor': {
      const r25 = Math.max(500, c.value || 10000);
      const tempC = c.secondary ?? 25;
      return Math.max(20, r25 * Math.exp(3950 * (1 / (tempC + 273.15) - 1 / 298.15)));
    }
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
}

function solveComplexLinearSystem(A: Complex[][], b: Complex[]): Complex[] | null {
  const n = b.length;
  if (n === 0) return [];

  for (let i = 0; i < n; i++) {
    let pivot = i;
    let maxMag = cAbs(A[i][i]);
    for (let r = i + 1; r < n; r++) {
      const m = cAbs(A[r][i]);
      if (m > maxMag) {
        maxMag = m;
        pivot = r;
      }
    }
    if (maxMag < 1e-18 || !Number.isFinite(maxMag)) {
      A[i][i] = { re: 1e-12, im: 0 };
    } else if (pivot !== i) {
      const tmpRow = A[i];
      A[i] = A[pivot];
      A[pivot] = tmpRow;
      const tmpB = b[i];
      b[i] = b[pivot];
      b[pivot] = tmpB;
    }
    const diag = A[i][i];
    for (let r = i + 1; r < n; r++) {
      const factor = cDiv(A[r][i], diag);
      if (Math.abs(factor.re) < 1e-30 && Math.abs(factor.im) < 1e-30) continue;
      A[r][i] = { re: 0, im: 0 };
      for (let col = i + 1; col < n; col++) {
        A[r][col] = cSub(A[r][col], cMul(factor, A[i][col]));
      }
      b[r] = cSub(b[r], cMul(factor, b[i]));
    }
  }

  const x: Complex[] = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let col = i + 1; col < n; col++) {
      sum = cSub(sum, cMul(A[i][col], x[col]));
    }
    const val = cDiv(sum, A[i][i]);
    if (!Number.isFinite(val.re) || !Number.isFinite(val.im)) return null;
    x[i] = val;
  }
  return x;
}

export const SWEEPABLE_SOURCE_TYPES = new Set<CircuitComponent['type']>([
  'battery',
  'ac_source',
  'square_source',
  'triangle_source',
  'vcc',
]);

export interface DcSweepPoint {
  xV: number;
  targetV: number;
  targetI: number;
  targetP: number;
}

export interface DcSweepResult {
  points: DcSweepPoint[];
  minV: number;
  maxV: number;
  maxI: number;
  maxP: number;
}

export function runDcSweep(
  circuit: CircuitData,
  sourceId: string,
  targetId: string,
  startV: number,
  stopV: number,
  steps = 48
): DcSweepResult {
  const safeSteps = Math.max(8, Math.min(200, Math.round(steps)));
  const points: DcSweepPoint[] = [];
  let minV = Infinity;
  let maxV = -Infinity;
  let maxI = -Infinity;
  let maxP = 0;

  for (let s = 0; s <= safeSteps; s++) {
    const xV = startV + ((stopV - startV) * s) / safeSteps;
    const cloned: CircuitData = {
      components: circuit.components.map((c) => {
        if (c.id === sourceId) {
          // Treat any swept source as clean DC voltage during DC sweep
          return { ...c, type: c.type === 'vcc' ? 'vcc' : 'battery', value: xV };
        }
        return { ...c };
      }),
      wires: circuit.wires.map((w) => ({ ...w })),
    };

    const st = new SolverState();
    // Settle a few small steps so steady-state operating point stabilizes
    let last = stepCircuitSimulation(cloned, st, 0.01);
    for (let k = 0; k < 3; k++) {
      last = stepCircuitSimulation(cloned, st, 0.01);
    }

    const r = last.snapshot.components[targetId];
    const targetV = r?.voltage ?? 0;
    const targetI = r?.current ?? 0;
    const targetP = Math.abs(r?.power ?? 0);
    if (Number.isFinite(targetV) && Number.isFinite(targetI)) {
      points.push({ xV, targetV, targetI, targetP });
      minV = Math.min(minV, targetV);
      maxV = Math.max(maxV, targetV);
      maxI = Math.max(maxI, targetI);
      maxP = Math.max(maxP, targetP);
    }
  }

  return {
    points,
    minV: Number.isFinite(minV) ? minV : 0,
    maxV: Number.isFinite(maxV) ? maxV : 0,
    maxI: Number.isFinite(maxI) ? maxI : 0,
    maxP,
  };
}

export interface BodePoint {
  freqHz: number;
  magDb: number;
  phaseDeg: number;
  vOutMag: number;
}

export interface BodeResult {
  points: BodePoint[];
  peakDb: number;
  peakFreqHz: number;
  cutoffHz: number | null;
  bandwidthHz: number | null;
  dcGainDb: number;
}

export function runAcBodeSweep(
  circuit: CircuitData,
  sourceId: string,
  targetId: string,
  fStartHz: number,
  fStopHz: number,
  pointsPerDecade = 18
): BodeResult {
  const safeStart = Math.max(0.01, fStartHz);
  const safeStop = Math.max(safeStart * 1.5, fStopHz);
  const logStart = Math.log10(safeStart);
  const logStop = Math.log10(safeStop);
  const totalPts = Math.max(24, Math.min(240, Math.round((logStop - logStart) * pointsPerDecade)));

  const { compPins, nodeOf, nodeCount } = buildTopology(circuit, sourceId);

  // Estimate DC diode/LED operating slope for realistic small-signal AC response
  const dcState = new SolverState();
  const dcRes = stepCircuitSimulation(circuit, dcState, 0.01);

  const vSources = circuit.components.filter(
    (c) =>
      c.type === 'battery' ||
      c.type === 'ac_source' ||
      c.type === 'square_source' ||
      c.type === 'triangle_source' ||
      c.type === 'vcc' ||
      c.type === 'clock' ||
      c.type === 'logic_in'
  );
  const transformers = circuit.components.filter((c) => c.type === 'transformer');
  const matSize = nodeCount + vSources.length + transformers.length;

  const targetComp = circuit.components.find((c) => c.id === targetId);
  const targetPins = targetComp ? compPins.get(targetComp.id) ?? [] : [];

  const points: BodePoint[] = [];
  let prevPhase: number | null = null;
  let peakDb = -Infinity;
  let peakFreqHz = safeStart;

  for (let i = 0; i <= totalPts; i++) {
    const freqHz = Math.pow(10, logStart + ((logStop - logStart) * i) / totalPts);
    const omega = 2 * Math.PI * freqHz;

    const A: Complex[][] = Array.from({ length: matSize }, () =>
      Array.from({ length: matSize }, () => ({ re: 0, im: 0 }))
    );
    const b: Complex[] = Array.from({ length: matSize }, () => ({ re: 0, im: 0 }));

    const stampY = (n1: number, n2: number, y: Complex) => {
      if (n1 > 0) A[n1 - 1][n1 - 1] = cAdd(A[n1 - 1][n1 - 1], y);
      if (n2 > 0) A[n2 - 1][n2 - 1] = cAdd(A[n2 - 1][n2 - 1], y);
      if (n1 > 0 && n2 > 0) {
        A[n1 - 1][n2 - 1] = cSub(A[n1 - 1][n2 - 1], y);
        A[n2 - 1][n1 - 1] = cSub(A[n2 - 1][n1 - 1], y);
      }
    };

    // Tiny Gmin to ground for numerical conditioning
    for (let n = 0; n < nodeCount; n++) {
      A[n][n] = cAdd(A[n][n], { re: G_MIN, im: 0 });
    }

    for (const c of circuit.components) {
      if (c.type === 'ground' || c.type === 'current_source') continue;
      const pins = compPins.get(c.id) ?? [];
      if (pins.length < 2) continue;
      const n0 = nodeOf(pins[0]);
      const n1 = nodeOf(pins[1]);

      if (c.type === 'capacitor' || c.type === 'electrolytic_cap') {
        const cap = Math.max(1e-12, c.value);
        stampY(n0, n1, { re: G_OPEN, im: omega * cap });
      } else if (c.type === 'inductor') {
        const ind = Math.max(1e-9, c.value);
        const y = cDiv({ re: 1, im: 0 }, { re: R_INDUCTOR_DCR, im: omega * ind });
        stampY(n0, n1, y);
      } else if (c.type === 'spdt' && pins.length >= 3) {
        const n2 = nodeOf(pins[2]);
        const toA = c.isClosed !== false;
        stampY(n0, n1, { re: toA ? 1 / R_CLOSED_SWITCH : G_OPEN, im: 0 });
        stampY(n0, n2, { re: toA ? G_OPEN : 1 / R_CLOSED_SWITCH, im: 0 });
      } else if (c.type === 'dpst' && pins.length >= 4) {
        const g = c.isClosed ? 1 / R_CLOSED_SWITCH : G_OPEN;
        stampY(n0, n1, { re: g, im: 0 });
        stampY(nodeOf(pins[2]), nodeOf(pins[3]), { re: g, im: 0 });
      } else if (c.type === 'diode' || c.type === 'schottky' || c.type === 'led') {
        const idBias = Math.abs(dcRes.snapshot.components[c.id]?.current ?? 0);
        const rDyn = idBias > 1e-4 ? Math.max(10, 0.045 / idBias) : 1 / G_OPEN;
        stampY(n0, n1, { re: 1 / rDyn, im: 0 });
      } else if (
        c.type === 'battery' ||
        c.type === 'ac_source' ||
        c.type === 'square_source' ||
        c.type === 'triangle_source' ||
        c.type === 'vcc' ||
        c.type === 'clock' ||
        c.type === 'logic_in' ||
        c.type === 'transformer'
      ) {
        // stamped below
      } else {
        const r = getLinearR(c);
        stampY(n0, n1, { re: 1 / Math.max(1e-3, r), im: 0 });
      }
    }

    // Stamp voltage sources (driven source = 1∠0° V phasor; others = 0 V AC short)
    vSources.forEach((vs, k) => {
      const row = nodeCount + k;
      const pins = compPins.get(vs.id) ?? [];
      const np = nodeOf(pins[0]);
      const nn = pins.length >= 2 ? nodeOf(pins[1]) : 0;
      if (np > 0) {
        A[np - 1][row] = cAdd(A[np - 1][row], { re: 1, im: 0 });
        A[row][np - 1] = cAdd(A[row][np - 1], { re: 1, im: 0 });
      }
      if (nn > 0) {
        A[nn - 1][row] = cSub(A[nn - 1][row], { re: 1, im: 0 });
        A[row][nn - 1] = cSub(A[row][nn - 1], { re: 1, im: 0 });
      }
      // 10 mΩ internal resistance for conditioning
      A[row][row] = cSub(A[row][row], { re: 0.01, im: 0 });
      b[row] = vs.id === sourceId ? { re: 1, im: 0 } : { re: 0, im: 0 };
    });

    // Stamp ideal transformers
    transformers.forEach((tf, k) => {
      const row = nodeCount + vSources.length + k;
      const pins = compPins.get(tf.id) ?? [];
      if (pins.length < 4) return;
      const ratio = Math.max(0.05, tf.value || 0.5);
      const np1 = nodeOf(pins[0]);
      const np2 = nodeOf(pins[1]);
      const ns1 = nodeOf(pins[2]);
      const ns2 = nodeOf(pins[3]);
      if (np1 > 0) {
        A[row][np1 - 1] = cSub(A[row][np1 - 1], { re: ratio, im: 0 });
        A[np1 - 1][row] = cAdd(A[np1 - 1][row], { re: ratio, im: 0 });
      }
      if (np2 > 0) {
        A[row][np2 - 1] = cAdd(A[row][np2 - 1], { re: ratio, im: 0 });
        A[np2 - 1][row] = cSub(A[np2 - 1][row], { re: ratio, im: 0 });
      }
      if (ns1 > 0) {
        A[row][ns1 - 1] = cAdd(A[row][ns1 - 1], { re: 1, im: 0 });
        A[ns1 - 1][row] = cSub(A[ns1 - 1][row], { re: 1, im: 0 });
      }
      if (ns2 > 0) {
        A[row][ns2 - 1] = cSub(A[row][ns2 - 1], { re: 1, im: 0 });
        A[ns2 - 1][row] = cAdd(A[ns2 - 1][row], { re: 1, im: 0 });
      }
    });

    const sol = solveComplexLinearSystem(A, b);
    if (!sol) continue;

    const getV = (n: number): Complex => (n === 0 ? { re: 0, im: 0 } : sol[n - 1]);
    let vOut: Complex = { re: 0, im: 0 };
    if (targetPins.length >= 2) {
      vOut = cSub(getV(nodeOf(targetPins[0])), getV(nodeOf(targetPins[1])));
    } else if (targetPins.length === 1) {
      vOut = getV(nodeOf(targetPins[0]));
    }

    const vOutMag = cAbs(vOut);
    const magDb = 20 * Math.log10(Math.max(1e-7, vOutMag));
    let phaseDeg = cArgDeg(vOut);
    if (prevPhase !== null) {
      while (phaseDeg - prevPhase > 180) phaseDeg -= 360;
      while (phaseDeg - prevPhase < -180) phaseDeg += 360;
    }
    prevPhase = phaseDeg;

    if (magDb > peakDb) {
      peakDb = magDb;
      peakFreqHz = freqHz;
    }

    points.push({ freqHz, magDb, phaseDeg, vOutMag });
  }

  // Detect -3 dB cutoff frequency & bandwidth
  const targetDb = peakDb - 3.01;
  const crossings: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const p = points[i];
    if ((a.magDb >= targetDb && p.magDb < targetDb) || (a.magDb <= targetDb && p.magDb > targetDb)) {
      const delta = p.magDb - a.magDb;
      const frac = Math.abs(delta) > 1e-12 ? (targetDb - a.magDb) / delta : 0;
      const logF = Math.log10(a.freqHz) + frac * (Math.log10(p.freqHz) - Math.log10(a.freqHz));
      crossings.push(Math.pow(10, logF));
    }
  }

  return {
    points,
    peakDb: Number.isFinite(peakDb) ? peakDb : 0,
    peakFreqHz,
    cutoffHz: crossings.length > 0 ? crossings[0] : null,
    bandwidthHz: crossings.length >= 2 ? crossings[crossings.length - 1] - crossings[0] : null,
    dcGainDb: points[0]?.magDb ?? 0,
  };
}

export interface TransientPoint {
  t: number;
  v: Record<string, number>;
  i: Record<string, number>;
  p: Record<string, number>;
}

export interface TransientStats {
  min: number;
  max: number;
  rms: number;
  final: number;
  riseTimeSec: number | null;
  overshootPct: number | null;
}

export interface TransientResult {
  points: TransientPoint[];
  stats: Record<string, TransientStats>;
  dt: number;
  stopTimeSec: number;
}

export function runTransientAnalysis(
  circuit: CircuitData,
  targetIds: string[],
  stopTimeSec: number,
  steps = 200
): TransientResult {
  const safeStop = Math.max(0.01, Math.min(30, stopTimeSec));
  const safeSteps = Math.max(40, Math.min(500, Math.round(steps)));
  const dt = safeStop / safeSteps;
  const subSteps = Math.max(1, Math.min(8, Math.ceil(dt / 0.005)));
  const subDt = dt / subSteps;

  const st = new SolverState();
  const points: TransientPoint[] = [];

  for (let s = 0; s < safeSteps; s++) {
    let last = stepCircuitSimulation(circuit, st, subDt);
    for (let k = 1; k < subSteps; k++) {
      last = stepCircuitSimulation(circuit, st, subDt);
    }
    const v: Record<string, number> = {};
    const i: Record<string, number> = {};
    const p: Record<string, number> = {};
    for (const id of targetIds) {
      const r = last.snapshot.components[id];
      v[id] = r?.voltage ?? 0;
      i[id] = r?.current ?? 0;
      p[id] = Math.abs(r?.power ?? 0);
    }
    points.push({ t: last.snapshot.time, v, i, p });
  }

  const stats: Record<string, TransientStats> = {};
  for (const id of targetIds) {
    let min = Infinity;
    let max = -Infinity;
    let sumSq = 0;
    for (const pt of points) {
      const val = pt.v[id] ?? 0;
      min = Math.min(min, val);
      max = Math.max(max, val);
      sumSq += val * val;
    }
    const final = points[points.length - 1]?.v[id] ?? 0;
    const span = final - (points[0]?.v[id] ?? 0);
    let riseTimeSec: number | null = null;
    if (Math.abs(span) > 0.2) {
      const v10 = (points[0]?.v[id] ?? 0) + 0.1 * span;
      const v90 = (points[0]?.v[id] ?? 0) + 0.9 * span;
      let t10: number | null = null;
      let t90: number | null = null;
      for (const pt of points) {
        const val = pt.v[id] ?? 0;
        if (t10 === null && (span > 0 ? val >= v10 : val <= v10)) t10 = pt.t;
        if (t10 !== null && t90 === null && (span > 0 ? val >= v90 : val <= v90)) {
          t90 = pt.t;
          break;
        }
      }
      if (t10 !== null && t90 !== null && t90 >= t10) {
        riseTimeSec = t90 - t10;
      }
    }
    const overshootPct =
      Math.abs(final) > 0.05 && max > Math.abs(final)
        ? ((max - Math.abs(final)) / Math.abs(final)) * 100
        : 0;

    stats[id] = {
      min: Number.isFinite(min) ? min : 0,
      max: Number.isFinite(max) ? max : 0,
      rms: points.length > 0 ? Math.sqrt(sumSq / points.length) : 0,
      final,
      riseTimeSec,
      overshootPct: overshootPct > 0.5 ? overshootPct : null,
    };
  }

  return { points, stats, dt, stopTimeSec: safeStop };
}

export interface NodeBranchRow {
  label: string;
  name: string;
  nodePos: string;
  nodeNeg: string;
  valueText: string;
  voltage: number;
  current: number;
  power: number;
}

export function buildNodeMatrix(circuit: CircuitData, snapshot: SimulationSnapshot | null) {
  const { compPins, nodeOf, nodeCount } = buildTopology(circuit);
  const nodeVoltages: Array<{ node: number; voltage: number }> = [];
  const seenNodes = new Set<number>();

  // Match each topological node ID to its solved voltage from snapshot
  const topoMap = new Map<number, number>();
  for (const c of circuit.components) {
    const pins = compPins.get(c.id) ?? [];
    const r = snapshot?.components[c.id];
    pins.forEach((pk, idx) => {
      const nid = nodeOf(pk);
      if (nid === 0) {
        topoMap.set(0, 0);
      } else if (!topoMap.has(nid)) {
        const pv = r?.pinVoltages[idx] ?? snapshot?.nodeVoltages[pk] ?? 0;
        topoMap.set(nid, pv);
      }
    });
  }

  for (let n = 0; n <= nodeCount; n++) {
    if (!seenNodes.has(n)) {
      seenNodes.add(n);
      nodeVoltages.push({ node: n, voltage: topoMap.get(n) ?? 0 });
    }
  }

  const branches: NodeBranchRow[] = circuit.components
    .filter((c) => c.type !== 'ground')
    .map((c) => {
      const pins = compPins.get(c.id) ?? [];
      const r = snapshot?.components[c.id];
      return {
        label: c.label,
        name: COMPONENT_CATALOG[c.type].name,
        nodePos: pins[0] ? `N${nodeOf(pins[0])}` : '—',
        nodeNeg: pins[1] ? `N${nodeOf(pins[1])}` : '—',
        valueText: formatComponentValue(c.type, c.value, c.secondary) || '—',
        voltage: r?.voltage ?? 0,
        current: r?.current ?? 0,
        power: Math.abs(r?.power ?? 0),
      };
    });

  return { nodeVoltages, branches, nodeCount };
}

export function generateMatlabScript(
  circuit: CircuitData,
  snapshot: SimulationSnapshot | null,
  bode?: BodeResult | null
): string {
  const { compPins, nodeOf, nodeCount } = buildTopology(circuit);
  const vSources = circuit.components.filter(
    (c) =>
      c.type === 'battery' ||
      c.type === 'ac_source' ||
      c.type === 'square_source' ||
      c.type === 'triangle_source' ||
      c.type === 'vcc'
  );
  const matSize = Math.max(1, nodeCount + vSources.length);

  const lines: string[] = [
    '%% VoltBench -> MATLAB / GNU Octave Export',
    `% Auto-generated nodal analysis & plotting script`,
    `% Nodes (excluding GND=0): ${nodeCount}  |  Components: ${circuit.components.length}  |  Wires: ${circuit.wires.length}`,
    '',
    'clear; clc; close all;',
    '',
    '%% 1. Component Parameters (SI Units)',
  ];

  const sanitize = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, '_');

  for (const c of circuit.components) {
    if (c.type === 'ground') continue;
    const varName = sanitize(c.label);
    const valStr = Number.isFinite(c.value) ? c.value.toPrecision(4) : '0';
    const desc = `${COMPONENT_CATALOG[c.type].name} (${formatComponentValue(c.type, c.value, c.secondary) || '—'})`;
    lines.push(`${varName.padEnd(8)} = ${valStr.padEnd(12)};  % ${desc}`);
  }

  lines.push('');
  lines.push('%% 2. Modified Nodal Analysis (MNA) System: A * x = b');
  lines.push(`N = ${nodeCount};  % Non-reference nodes`);
  lines.push(`M = ${vSources.length};  % Voltage sources`);
  lines.push(`A = zeros(${matSize}, ${matSize});`);
  lines.push(`b = zeros(${matSize}, 1);`);
  lines.push('');

  for (const c of circuit.components) {
    if (c.type === 'ground') continue;
    const pins = compPins.get(c.id) ?? [];
    if (pins.length < 2) continue;
    const n1 = nodeOf(pins[0]);
    const n2 = nodeOf(pins[1]);
    const varName = sanitize(c.label);
    if (
      c.type === 'resistor' ||
      c.type === 'lamp' ||
      c.type === 'motor' ||
      c.type === 'potentiometer' ||
      c.type === 'ldr' ||
      c.type === 'thermistor'
    ) {
      const rVal = getLinearR(c).toPrecision(4);
      lines.push(`% ${c.label}: N${n1} <-> N${n2} (${rVal} Ohm)`);
      lines.push(`g = 1 / ${rVal};`);
      if (n1 > 0) lines.push(`A(${n1},${n1}) = A(${n1},${n1}) + g;`);
      if (n2 > 0) lines.push(`A(${n2},${n2}) = A(${n2},${n2}) + g;`);
      if (n1 > 0 && n2 > 0) {
        lines.push(`A(${n1},${n2}) = A(${n1},${n2}) - g; A(${n2},${n1}) = A(${n2},${n1}) - g;`);
      }
    } else if (c.type === 'current_source') {
      if (n1 > 0) lines.push(`b(${n1}) = b(${n1}) - ${varName};`);
      if (n2 > 0) lines.push(`b(${n2}) = b(${n2}) + ${varName};`);
    }
  }

  vSources.forEach((vs, idx) => {
    const row = nodeCount + idx + 1;
    const pins = compPins.get(vs.id) ?? [];
    const np = nodeOf(pins[0]);
    const nn = pins.length >= 2 ? nodeOf(pins[1]) : 0;
    lines.push(`% Voltage source ${vs.label}: N${np}(+) - N${nn}(-)`);
    if (np > 0) lines.push(`A(${np},${row}) = A(${np},${row}) + 1; A(${row},${np}) = A(${row},${np}) + 1;`);
    if (nn > 0) lines.push(`A(${nn},${row}) = A(${nn},${row}) - 1; A(${row},${nn}) = A(${row},${nn}) - 1;`);
    lines.push(`A(${row},${row}) = A(${row},${row}) - 0.01;  % 10 mOhm internal resistance`);
    lines.push(`b(${row}) = ${sanitize(vs.label)};`);
  });

  lines.push('');
  lines.push('% Solve nodal voltages and branch currents');
  lines.push('if cond(A) < 1e12');
  lines.push('  x = A \\ b;');
  lines.push('  disp("Solved Node Voltages (V):");');
  lines.push('  disp(x(1:N));');
  lines.push('else');
  lines.push('  warning("Circuit matrix is ill-conditioned (check ground/open nodes).");');
  lines.push('end');

  if (snapshot) {
    lines.push('');
    lines.push('%% 3. VoltBench Reference Measurements');
    for (const c of circuit.components) {
      if (c.type === 'ground') continue;
      const r = snapshot.components[c.id];
      if (!r) continue;
      const pv = formatEng(r.voltage, 'V');
      const pi = formatEng(r.current, 'A');
      lines.push(`% ${c.label.padEnd(7)}: V = ${pv.num} ${pv.unit}, I = ${pi.num} ${pi.unit}`);
    }
  }

  // Add Bode plot template using detected R/C or swept results
  const firstR = circuit.components.find((c) => c.type === 'resistor');
  const firstC = circuit.components.find(
    (c) => c.type === 'capacitor' || c.type === 'electrolytic_cap'
  );
  if (bode && bode.points.length > 0) {
    const fArr = bode.points
      .filter((_, i) => i % Math.max(1, Math.floor(bode.points.length / 25)) === 0)
      .map((p) => p.freqHz.toExponential(2));
    const mArr = bode.points
      .filter((_, i) => i % Math.max(1, Math.floor(bode.points.length / 25)) === 0)
      .map((p) => p.magDb.toFixed(2));
    const phArr = bode.points
      .filter((_, i) => i % Math.max(1, Math.floor(bode.points.length / 25)) === 0)
      .map((p) => p.phaseDeg.toFixed(1));
    lines.push('');
    lines.push('%% 4. AC Bode Plot Data (from VoltBench Complex Phasor Solver)');
    lines.push(`f_Hz   = [${fArr.join(' ')}];`);
    lines.push(`mag_dB = [${mArr.join(' ')}];`);
    lines.push(`ph_deg = [${phArr.join(' ')}];`);
    lines.push('figure("Name", "VoltBench Bode Plot");');
    lines.push('subplot(2,1,1); semilogx(f_Hz, mag_dB, "LineWidth", 1.8); grid on; ylabel("Magnitude (dB)"); title("AC Frequency Response");');
    lines.push('subplot(2,1,2); semilogx(f_Hz, ph_deg, "LineWidth", 1.8); grid on; ylabel("Phase (deg)"); xlabel("Frequency (Hz)");');
  } else if (firstR && firstC) {
    lines.push('');
    lines.push('%% 4. Analytical RC Frequency Response Example');
    lines.push(`fc = 1 / (2 * pi * ${sanitize(firstR.label)} * ${sanitize(firstC.label)});`);
    lines.push('fprintf("Estimated RC cutoff fc = %.2f Hz\\n", fc);');
    lines.push('f = logspace(0, 5, 250);');
    lines.push(`H = 1 ./ (1 + 1j * 2 * pi * f * ${sanitize(firstR.label)} * ${sanitize(firstC.label)});`);
    lines.push('subplot(2,1,1); semilogx(f, 20*log10(abs(H)), "LineWidth", 1.8); grid on; ylabel("Gain (dB)");');
    lines.push('subplot(2,1,2); semilogx(f, angle(H)*180/pi, "LineWidth", 1.8); grid on; ylabel("Phase (deg)"); xlabel("Frequency (Hz)");');
  }

  return lines.join('\n');
}
