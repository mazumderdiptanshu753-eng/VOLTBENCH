import { COMPONENT_CATALOG, GRID } from '../data/catalog';
import type { CircuitComponent, Point, Rotation, Wire } from '../types/circuit';

export function snapToGrid(value: number): number {
  return Math.round(value / GRID) * GRID;
}

export function pointKey(x: number, y: number): string {
  return `${Math.round(x)},${Math.round(y)}`;
}

export function rotateLocalPoint(p: Point, rotation: Rotation): Point {
  switch (rotation) {
    case 90:
      return { x: -p.y, y: p.x };
    case 180:
      return { x: -p.x, y: -p.y };
    case 270:
      return { x: p.y, y: -p.x };
    default:
      return { x: p.x, y: p.y };
  }
}

export function getComponentPins(comp: Pick<CircuitComponent, 'type' | 'x' | 'y' | 'rotation'>): Point[] {
  const meta = COMPONENT_CATALOG[comp.type];
  if (!meta) return [];
  return meta.pins.map((local) => {
    const rot = rotateLocalPoint(local, comp.rotation);
    return {
      x: Math.round(comp.x + rot.x),
      y: Math.round(comp.y + rot.y),
    };
  });
}

export function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitTestComponent(comp: CircuitComponent, worldX: number, worldY: number): boolean {
  if (comp.type === 'ground' || comp.type === 'vcc') {
    return Math.abs(worldX - comp.x) <= 22 && Math.abs(worldY - comp.y) <= 22;
  }
  if (
    comp.type === 'npn' ||
    comp.type === 'pnp' ||
    comp.type === 'nmos' ||
    comp.type === 'pmos' ||
    comp.type === 'scr'
  ) {
    return Math.hypot(worldX - comp.x, worldY - comp.y) <= 34;
  }
  if (comp.type === 'hex_display') {
    const rot = rotateLocalPoint(
      { x: worldX - comp.x, y: worldY - comp.y },
      ((360 - comp.rotation) % 360) as Rotation
    );
    return Math.abs(rot.x) <= 36 && rot.y >= -48 && rot.y <= 32;
  }
  if (
    comp.type === 'transformer' ||
    comp.type === 'opamp' ||
    comp.type === 'relay' ||
    comp.type === 'dpst' ||
    comp.type === 'd_flipflop' ||
    comp.type === 'and_gate' ||
    comp.type === 'or_gate' ||
    comp.type === 'nand_gate' ||
    comp.type === 'nor_gate' ||
    comp.type === 'xor_gate' ||
    comp.type === 'xnor_gate' ||
    comp.type === 'spdt' ||
    comp.type === 'vreg'
  ) {
    const rot = rotateLocalPoint(
      { x: worldX - comp.x, y: worldY - comp.y },
      ((360 - comp.rotation) % 360) as Rotation
    );
    return Math.abs(rot.x) <= 36 && Math.abs(rot.y) <= 30;
  }
  const rot = rotateLocalPoint(
    { x: worldX - comp.x, y: worldY - comp.y },
    ((360 - comp.rotation) % 360) as Rotation
  );
  return Math.abs(rot.x) <= 36 && Math.abs(rot.y) <= 22;
}

export function hitTestWire(wire: Wire, worldX: number, worldY: number, tolerance = 8): boolean {
  return distToSegment(worldX, worldY, wire.x1, wire.y1, wire.x2, wire.y2) <= tolerance;
}

export function getCircuitBounds(components: CircuitComponent[], wires: Wire[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const c of components) {
    minX = Math.min(minX, c.x - 50);
    maxX = Math.max(maxX, c.x + 50);
    minY = Math.min(minY, c.y - 50);
    maxY = Math.max(maxY, c.y + 50);
  }
  for (const w of wires) {
    minX = Math.min(minX, w.x1, w.x2);
    maxX = Math.max(maxX, w.x1, w.x2);
    minY = Math.min(minY, w.y1, w.y2);
    maxY = Math.max(maxY, w.y1, w.y2);
  }

  if (!Number.isFinite(minX)) {
    return { minX: -200, minY: -140, maxX: 200, maxY: 140 };
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Generates clean orthogonal (90-degree) wire segments between two grid points.
 * Returns 1 segment if already axis-aligned, or 2 segments with an elbow.
 */
export function buildOrthogonalWires(
  start: Point,
  end: Point,
  idFactory: () => string,
  horizontalFirst = true
): Wire[] {
  if (start.x === end.x && start.y === end.y) return [];
  if (start.x === end.x || start.y === end.y) {
    return [{ id: idFactory(), x1: start.x, y1: start.y, x2: end.x, y2: end.y }];
  }
  const elbow = horizontalFirst ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
  return [
    { id: idFactory(), x1: start.x, y1: start.y, x2: elbow.x, y2: elbow.y },
    { id: idFactory(), x1: elbow.x, y1: elbow.y, x2: end.x, y2: end.y },
  ];
}

export function getNextLabel(type: CircuitComponent['type'], existing: CircuitComponent[]): string {
  const prefix = COMPONENT_CATALOG[type].prefix;
  const used = new Set(
    existing
      .filter((c) => c.type === type)
      .map((c) => c.label)
  );
  for (let i = 1; i <= 999; i++) {
    const candidate = `${prefix}${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${prefix}${existing.length + 1}`;
}

export function createComponentId(): string {
  return `c_${Math.random().toString(36).slice(2, 9)}`;
}

export function createWireId(): string {
  return `w_${Math.random().toString(36).slice(2, 9)}`;
}
