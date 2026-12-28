import { COMPONENT_CATALOG } from '../data/catalog';
import { formatComponentValue, formatCurrent, formatPower, formatVoltage } from './format';
import { getComponentPins, pointKey } from './geometry';
import type { CircuitComponent, CircuitData, SimulationSnapshot } from '../types/circuit';

export interface BomRow {
  key: string;
  name: string;
  category: string;
  valueText: string;
  qty: number;
  labels: string[];
}

export function buildBomRows(components: CircuitComponent[]): BomRow[] {
  const map = new Map<string, BomRow>();
  for (const c of components) {
    if (c.type === 'ground') continue;
    const meta = COMPONENT_CATALOG[c.type];
    const valueText = formatComponentValue(c.type, c.value, c.secondary) || '—';
    const key = `${c.type}|${valueText}|${c.color ?? ''}`;
    const existing = map.get(key);
    if (existing) {
      existing.qty += 1;
      existing.labels.push(c.label);
    } else {
      map.set(key, {
        key,
        name: c.type === 'led' && c.color ? `${meta.name} (${c.color})` : meta.name,
        category: meta.category,
        valueText,
        qty: 1,
        labels: [c.label],
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function buildNodeIdMap(circuit: CircuitData): Map<string, number> {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    if (!parent.has(k)) parent.set(k, k);
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let cur = k;
    while (parent.get(cur) !== r) {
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

  for (const w of circuit.wires) {
    unite(pointKey(w.x1, w.y1), pointKey(w.x2, w.y2));
  }
  for (const c of circuit.components) {
    for (const p of getComponentPins(c)) {
      const pk = pointKey(p.x, p.y);
      find(pk);
      // Merge pins that land straight on an axis-aligned wire segment
      for (const w of circuit.wires) {
        const minX = Math.min(w.x1, w.x2);
        const maxX = Math.max(w.x1, w.x2);
        const minY = Math.min(w.y1, w.y2);
        const maxY = Math.max(w.y1, w.y2);
        if (w.x1 === w.x2 && p.x === w.x1 && p.y >= minY && p.y <= maxY) {
          unite(pk, pointKey(w.x1, w.y1));
        } else if (w.y1 === w.y2 && p.y === w.y1 && p.x >= minX && p.x <= maxX) {
          unite(pk, pointKey(w.x1, w.y1));
        }
      }
    }
  }

  const rootToNode = new Map<string, number>();
  // Force ground roots to node 0
  for (const c of circuit.components) {
    if (c.type === 'ground') {
      const pins = getComponentPins(c);
      if (pins[0]) rootToNode.set(find(pointKey(pins[0].x, pins[0].y)), 0);
    }
  }

  let nextId = 1;
  const result = new Map<string, number>();
  for (const key of parent.keys()) {
    const root = find(key);
    if (!rootToNode.has(root)) {
      rootToNode.set(root, nextId++);
    }
    result.set(key, rootToNode.get(root)!);
  }
  return result;
}

export function generateSpiceNetlist(
  circuit: CircuitData,
  snapshot: SimulationSnapshot | null
): string {
  const lines: string[] = [
    '* VoltBench Netlist',
    `* Components: ${circuit.components.length}  Wires: ${circuit.wires.length}  Nodes: ${snapshot?.nodeCount ?? 0}`,
    '',
  ];
  const nodeMap = buildNodeIdMap(circuit);
  for (const c of circuit.components) {
    if (c.type === 'ground') continue;
    const pins = getComponentPins(c);
    const nodes = pins.map((p) => {
      const nid = nodeMap.get(pointKey(p.x, p.y));
      return nid !== undefined ? String(nid) : '?';
    });
    const val = formatComponentValue(c.type, c.value, c.secondary) || String(c.value);
    const typeTag = c.type.toUpperCase();
    lines.push(`${c.label.padEnd(7)} ${nodes.join(' ').padEnd(12)} ${typeTag.padEnd(17)} ${val}`);
  }
  lines.push('');
  lines.push('.tran 0.005 2.5');
  lines.push('.end');
  return lines.join('\n');
}

export function buildReadingsRows(
  circuit: CircuitData,
  snapshot: SimulationSnapshot | null
) {
  return circuit.components
    .filter((c) => c.type !== 'ground')
    .map((c) => {
      const r = snapshot?.components[c.id];
      return {
        id: c.id,
        label: c.label,
        name: COMPONENT_CATALOG[c.type].name,
        valueText: formatComponentValue(c.type, c.value, c.secondary) || '—',
        voltage: formatVoltage(r?.voltage ?? 0),
        current: formatCurrent(r?.current ?? 0),
        power: formatPower(Math.abs(r?.power ?? 0)),
        rawV: r?.voltage ?? 0,
        rawI: r?.current ?? 0,
        rawP: Math.abs(r?.power ?? 0),
        warning: r?.warning ?? '',
      };
    });
}

export interface ColorBand {
  name: string;
  hex: string;
  role: string;
}

const DIGIT_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Black', hex: '#1e293b' },
  { name: 'Brown', hex: '#78350f' },
  { name: 'Red', hex: '#dc2626' },
  { name: 'Orange', hex: '#ea580c' },
  { name: 'Yellow', hex: '#eab308' },
  { name: 'Green', hex: '#16a34a' },
  { name: 'Blue', hex: '#2563eb' },
  { name: 'Violet', hex: '#7c3aed' },
  { name: 'Gray', hex: '#64748b' },
  { name: 'White', hex: '#f1f5f9' },
];

export function getResistorColorBands(ohms: number): ColorBand[] {
  if (!Number.isFinite(ohms) || ohms <= 0) {
    return [
      { name: 'Black', hex: '#1e293b', role: '0' },
      { name: 'Black', hex: '#1e293b', role: '0' },
      { name: 'Black', hex: '#1e293b', role: '×1' },
      { name: 'Gold', hex: '#d4af37', role: '±5%' },
    ];
  }
  const exp = Math.floor(Math.log10(ohms)) - 1;
  const sig = Math.round(ohms / Math.pow(10, exp));
  let d1 = Math.floor(sig / 10);
  let d2 = sig % 10;
  let multExp = exp;
  if (d1 >= 10) {
    d1 = 1;
    d2 = 0;
    multExp += 1;
  }
  const safeD1 = Math.max(0, Math.min(9, d1));
  const safeD2 = Math.max(0, Math.min(9, d2));

  let multBand: { name: string; hex: string; role: string };
  if (multExp === -1) {
    multBand = { name: 'Gold', hex: '#d4af37', role: '×0.1' };
  } else if (multExp <= -2) {
    multBand = { name: 'Silver', hex: '#94a3b8', role: '×0.01' };
  } else {
    const idx = Math.max(0, Math.min(9, multExp));
    const col = DIGIT_COLORS[idx];
    const multLabel =
      idx >= 6 ? `×${Math.pow(10, idx - 6)}M` : idx >= 3 ? `×${Math.pow(10, idx - 3)}k` : `×${Math.pow(10, idx)}`;
    multBand = { name: col.name, hex: col.hex, role: multLabel };
  }

  return [
    { name: DIGIT_COLORS[safeD1].name, hex: DIGIT_COLORS[safeD1].hex, role: String(safeD1) },
    { name: DIGIT_COLORS[safeD2].name, hex: DIGIT_COLORS[safeD2].hex, role: String(safeD2) },
    multBand,
    { name: 'Gold', hex: '#d4af37', role: '±5%' },
  ];
}

export function csvEscape(value: string | number): string {
  const s = String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
