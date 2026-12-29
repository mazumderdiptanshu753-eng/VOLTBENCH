import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { COMPONENT_CATALOG, GRID, LED_SPECS } from '../data/catalog';
import { formatComponentValue, formatCurrent, formatPower, formatVoltage } from '../engine/format';
import {
  buildOrthogonalWires,
  createWireId,
  getCircuitBounds,
  getComponentPins,
  hitTestComponent,
  hitTestWire,
  pointKey,
  snapToGrid,
} from '../engine/geometry';
import { getThermalInfo } from '../engine/smart';
import type {
  CircuitComponent,
  ComponentType,
  CurrentFlowMode,
  Point,
  Rotation,
  SimulationSnapshot,
  ToolMode,
  Wire,
} from '../types/circuit';

export interface CircuitCanvasHandle {
  fitToView: () => void;
  focusComponent: (id: string) => void;
  exportPng: () => void;
}

interface CircuitCanvasProps {
  components: CircuitComponent[];
  wires: Wire[];
  snapshot: SimulationSnapshot | null;
  selectedId: string | null;
  selectedKind: 'component' | 'wire' | null;
  toolMode: ToolMode;
  placingType: ComponentType | null;
  placingRotation: Rotation;
  currentFlow: CurrentFlowMode;
  showVoltageColors: boolean;
  showThermal?: boolean;
  showLabels: boolean;
  isDark: boolean;
  isRunning: boolean;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  onSelect: (kind: 'component' | 'wire' | null, id: string | null) => void;
  onPlaceComponent: (type: ComponentType, x: number, y: number, rotation: Rotation) => void;
  onMoveComponent: (id: string, x: number, y: number, commit?: boolean) => void;
  onAddWires: (newWires: Wire[]) => void;
  onDeleteElement: (kind: 'component' | 'wire', id: string) => void;
  onToggleSwitch: (id: string) => void;
  onSetButton: (id: string, pressed: boolean) => void;
  onResetFuse: (id: string) => void;
  onDropPaletteComponent: (type: ComponentType, x: number, y: number) => void;
}

function voltageToColor(v: number, isDark: boolean): string {
  const clamped = Math.max(-12, Math.min(12, v));
  if (Math.abs(clamped) < 0.15) {
    return isDark ? '#64748b' : '#475569';
  }
  const t = Math.abs(clamped) / 12;
  if (clamped > 0) {
    // 0V slate -> +12V bright emerald/cyan
    if (isDark) {
      const r = Math.round(100 - t * 66);
      const g = Math.round(116 + t * 95);
      const b = Math.round(139 + t * 99);
      return `rgb(${r},${g},${b})`;
    } else {
      const r = Math.round(71 - t * 65);
      const g = Math.round(85 + t * 60);
      const b = Math.round(105 + t * 75);
      return `rgb(${r},${g},${b})`;
    }
  } else {
    // 0V slate -> -12V amber/rose
    if (isDark) {
      const r = Math.round(100 + t * 144);
      const g = Math.round(116 - t * 53);
      const b = Math.round(139 - t * 45);
      return `rgb(${r},${g},${b})`;
    } else {
      const r = Math.round(71 + t * 150);
      const g = Math.round(85 - t * 55);
      const b = Math.round(105 - t * 50);
      return `rgb(${r},${g},${b})`;
    }
  }
}

export const CircuitCanvas = React.forwardRef<CircuitCanvasHandle, CircuitCanvasProps>(
  function CircuitCanvas(
    {
      components,
      wires,
      snapshot,
      selectedId,
      selectedKind,
      toolMode,
      placingType,
      placingRotation,
      currentFlow,
      showVoltageColors,
      showThermal = false,
      showLabels,
      isDark,
      isRunning,
      zoom,
      onZoomChange,
      onSelect,
      onPlaceComponent,
      onMoveComponent,
      onAddWires,
      onDeleteElement,
      onToggleSwitch,
      onSetButton,
      onResetFuse,
      onDropPaletteComponent,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const [pan, setPan] = useState<Point>({ x: 100, y: 50 });
    const [mouseWorld, setMouseWorld] = useState<Point>({ x: 0, y: 0 });
    const [mouseGrid, setMouseGrid] = useState<Point>({ x: 0, y: 0 });
    const [wireStart, setWireStart] = useState<Point | null>(null);
    const [horizontalFirst, setHorizontalFirst] = useState(true);
    const [hoverInfo, setHoverInfo] = useState<{
      kind: 'component' | 'wire' | 'pin';
      id: string;
      screenX: number;
      screenY: number;
    } | null>(null);

    const dragRef = useRef<{
      mode: 'pan' | 'move-comp' | 'button-press';
      startScreen: Point;
      startPan: Point;
      compId?: string;
      compOffset?: Point;
      moved: boolean;
    } | null>(null);

    const motorAngleRef = useRef<Map<string, number>>(new Map());
    const phaseRef = useRef(0);
    const lastFrameRef = useRef(performance.now());
    const [canvasSize, setCanvasSize] = useState({ width: 900, height: 500 });

    // Latest props ref for smooth animation frame loop
    const latestRef = useRef({
      components,
      wires,
      snapshot,
      selectedId,
      selectedKind,
      toolMode,
      placingType,
      placingRotation,
      currentFlow,
      showVoltageColors,
      showThermal,
      showLabels,
      isDark,
      isRunning,
      zoom,
      pan,
      mouseGrid,
      wireStart,
      horizontalFirst,
      hoverInfo,
    });
    latestRef.current = {
      components,
      wires,
      snapshot,
      selectedId,
      selectedKind,
      toolMode,
      placingType,
      placingRotation,
      currentFlow,
      showVoltageColors,
      showThermal,
      showLabels,
      isDark,
      isRunning,
      zoom,
      pan,
      mouseGrid,
      wireStart,
      horizontalFirst,
      hoverInfo,
    };

    const fitToView = useCallback(() => {
      const bounds = getCircuitBounds(components, wires);
      const cw = canvasSize.width || 900;
      const ch = canvasSize.height || 500;
      const pad = 90;
      const bw = Math.max(120, bounds.maxX - bounds.minX + pad * 2);
      const bh = Math.max(120, bounds.maxY - bounds.minY + pad * 2);
      const nextZoom = Math.max(0.55, Math.min(1.6, Math.min(cw / bw, ch / bh)));
      const centerX = (bounds.minX + bounds.maxX) / 2;
      const centerY = (bounds.minY + bounds.maxY) / 2;
      onZoomChange(Number(nextZoom.toFixed(2)));
      setPan({
        x: cw / 2 - centerX * nextZoom,
        y: ch / 2 - centerY * nextZoom,
      });
    }, [components, wires, canvasSize, onZoomChange]);

    const exportPng = useCallback(() => {
      const c = canvasRef.current;
      if (!c) return;
      const url = c.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = 'voltbench-circuit.png';
      a.click();
    }, []);

    const focusComponent = useCallback(
      (id: string) => {
        const comp = components.find((c) => c.id === id);
        if (!comp) return;
        const cw = canvasSize.width || 900;
        const ch = canvasSize.height || 500;
        const nextZoom = Math.max(1.15, zoom);
        onZoomChange(Number(nextZoom.toFixed(2)));
        setPan({
          x: cw / 2 - comp.x * nextZoom,
          y: ch / 2 - comp.y * nextZoom,
        });
      },
      [components, canvasSize, zoom, onZoomChange]
    );

    useImperativeHandle(
      ref,
      () => ({ fitToView, focusComponent, exportPng }),
      [fitToView, focusComponent, exportPng]
    );

    // Resize observer
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            setCanvasSize({ width, height });
          }
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    // Auto-fit once on initial mount when size is known
    const initialFitDone = useRef(false);
    useEffect(() => {
      if (!initialFitDone.current && canvasSize.width > 100 && canvasSize.height > 100) {
        initialFitDone.current = true;
        fitToView();
      }
    }, [canvasSize, fitToView]);

    // Cancel wire drawing when switching away from wire mode or pressing Escape
    useEffect(() => {
      if (toolMode !== 'wire' && wireStart) {
        // Keep wireStart if user started by clicking a pin in select mode
      }
    }, [toolMode, wireStart]);

    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setWireStart(null);
        } else if (e.key === 'Shift' && wireStart) {
          setHorizontalFirst((prev) => !prev);
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [wireStart]);

    const screenToWorld = useCallback(
      (sx: number, sy: number): Point => ({
        x: (sx - pan.x) / zoom,
        y: (sy - pan.y) / zoom,
      }),
      [pan, zoom]
    );

    const findPinAt = useCallback(
      (wx: number, wy: number): { compId: string; point: Point } | null => {
        for (const c of components) {
          const pins = getComponentPins(c);
          for (const p of pins) {
            if (Math.hypot(wx - p.x, wy - p.y) <= 10) {
              return { compId: c.id, point: p };
            }
          }
        }
        return null;
      },
      [components]
    );

    // Drawing loop
    useEffect(() => {
      let rafId = 0;

      const drawComponent = (
        ctx: CanvasRenderingContext2D,
        c: CircuitComponent,
        reading: SimulationSnapshot['components'][string] | undefined,
        isSelected: boolean,
        isHovered: boolean,
        isGhost: boolean,
        timeSec: number,
        state: typeof latestRef.current
      ) => {
        const dark = state.isDark;
        const strokeMain = isSelected
          ? '#06b6d4'
          : isHovered
          ? dark
            ? '#e2e8f0'
            : '#0f172a'
          : dark
          ? '#cbd5e1'
          : '#1e293b';
        const mutedText = dark ? '#94a3b8' : '#475569';
        const bgSurface = dark ? '#0b0f17' : '#f8fafc';

        ctx.save();
        ctx.translate(c.x, c.y);
        if (isGhost) ctx.globalAlpha = 0.55;

        // Selection ring
        if (isSelected && !isGhost) {
          ctx.save();
          ctx.strokeStyle = 'rgba(6, 182, 212, 0.7)';
          ctx.fillStyle = 'rgba(6, 182, 212, 0.08)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          if (c.type === 'ground' || c.type === 'vcc') {
            ctx.strokeRect(-22, -26, 44, 46);
            ctx.fillRect(-22, -26, 44, 46);
          } else if (
            c.type === 'npn' ||
            c.type === 'pnp' ||
            c.type === 'nmos' ||
            c.type === 'pmos' ||
            c.type === 'scr'
          ) {
            ctx.beginPath();
            ctx.arc(4, 0, 32, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          } else if (c.type === 'hex_display') {
            ctx.rotate((c.rotation * Math.PI) / 180);
            ctx.strokeRect(-42, -48, 80, 78);
            ctx.fillRect(-42, -48, 80, 78);
          } else if (
            c.type === 'transformer' ||
            c.type === 'opamp' ||
            c.type === 'relay' ||
            c.type === 'dpst' ||
            c.type === 'd_flipflop' ||
            c.type === 'and_gate' ||
            c.type === 'or_gate' ||
            c.type === 'nand_gate' ||
            c.type === 'nor_gate' ||
            c.type === 'xor_gate' ||
            c.type === 'xnor_gate' ||
            c.type === 'spdt' ||
            c.type === 'vreg'
          ) {
            ctx.rotate((c.rotation * Math.PI) / 180);
            ctx.strokeRect(-42, -30, 84, 60);
            ctx.fillRect(-42, -30, 84, 60);
          } else {
            ctx.rotate((c.rotation * Math.PI) / 180);
            ctx.strokeRect(-42, -24, 84, 48);
            ctx.fillRect(-42, -24, 84, 48);
          }
          ctx.restore();
        }

        // Probe indicator marker dot near component
        if (c.probed && !isGhost) {
          ctx.save();
          ctx.fillStyle = c.probeColor ?? '#06b6d4';
          ctx.beginPath();
          ctx.arc(28, -22, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.save();
        ctx.rotate((c.rotation * Math.PI) / 180);
        ctx.strokeStyle = strokeMain;
        ctx.fillStyle = strokeMain;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const current = reading?.current ?? 0;
        const absI = Math.abs(current);
        const power = Math.max(0, reading?.power ?? 0);

        switch (c.type) {
          case 'battery': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-7, 0);
            ctx.moveTo(7, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            // Positive plate (pin 0 side = left before rotation)
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(-7, -15);
            ctx.lineTo(-7, 15);
            ctx.stroke();
            // Negative plate (shorter, thicker)
            ctx.lineWidth = 4.2;
            ctx.beginPath();
            ctx.moveTo(7, -8);
            ctx.lineTo(7, 8);
            ctx.stroke();
            // Plus sign
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(-18, -12);
            ctx.lineTo(-12, -12);
            ctx.moveTo(-15, -15);
            ctx.lineTo(-15, -9);
            ctx.stroke();
            break;
          }
          case 'ac_source': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-16, 0);
            ctx.moveTo(16, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.arc(0, 0, 16, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            // Sine wave
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            for (let s = -9; s <= 9; s++) {
              const sy = -Math.sin((s / 9) * Math.PI) * 6;
              if (s === -9) ctx.moveTo(s, sy);
              else ctx.lineTo(s, sy);
            }
            ctx.stroke();
            break;
          }
          case 'ground': {
            ctx.beginPath();
            ctx.moveTo(0, -20);
            ctx.lineTo(0, -2);
            ctx.moveTo(-14, -2);
            ctx.lineTo(14, -2);
            ctx.moveTo(-9, 4);
            ctx.lineTo(9, 4);
            ctx.moveTo(-4, 10);
            ctx.lineTo(4, 10);
            ctx.stroke();
            break;
          }
          case 'resistor': {
            // Subtle heat glow at high power
            if (power > 0.5 && !isGhost) {
              const glowAlpha = Math.min(0.45, (power - 0.5) * 0.15);
              ctx.save();
              ctx.fillStyle = `rgba(249, 115, 22, ${glowAlpha})`;
              ctx.beginPath();
              ctx.ellipse(0, 0, 26, 13, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-22, 0);
            ctx.lineTo(-18, -9);
            ctx.lineTo(-11, 9);
            ctx.lineTo(-4, -9);
            ctx.lineTo(3, 9);
            ctx.lineTo(10, -9);
            ctx.lineTo(17, 9);
            ctx.lineTo(22, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            break;
          }
          case 'potentiometer': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-22, 0);
            ctx.lineTo(-18, -8);
            ctx.lineTo(-11, 8);
            ctx.lineTo(-4, -8);
            ctx.lineTo(3, 8);
            ctx.lineTo(10, -8);
            ctx.lineTo(17, 8);
            ctx.lineTo(22, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            // Wiper indicator
            const wiperX = -18 + (c.secondary ?? 0.5) * 36;
            ctx.strokeStyle = '#06b6d4';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(wiperX, -20);
            ctx.lineTo(wiperX, -9);
            ctx.moveTo(wiperX - 4, -13);
            ctx.lineTo(wiperX, -8);
            ctx.lineTo(wiperX + 4, -13);
            ctx.stroke();
            break;
          }
          case 'capacitor': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-5, 0);
            ctx.moveTo(5, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(-5, -14);
            ctx.lineTo(-5, 14);
            ctx.moveTo(5, -14);
            ctx.lineTo(5, 14);
            ctx.stroke();
            // Charge level indicator bars
            const capV = Math.abs(reading?.voltage ?? 0);
            if (capV > 0.2 && !isGhost) {
              const barH = Math.min(13, (capV / 12) * 13);
              ctx.fillStyle = (reading?.voltage ?? 0) >= 0 ? 'rgba(6,182,212,0.55)' : 'rgba(244,63,94,0.55)';
              ctx.fillRect(-10, -barH, 3, barH * 2);
            }
            break;
          }
          case 'inductor': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-22, 0);
            ctx.moveTo(22, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.beginPath();
            for (let k = 0; k < 4; k++) {
              const cx = -16.5 + k * 11;
              ctx.arc(cx, 0, 5.5, Math.PI, 0, false);
            }
            ctx.stroke();
            break;
          }
          case 'switch': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-14, 0);
            ctx.moveTo(14, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.strokeStyle = c.isClosed ? '#10b981' : '#f59e0b';
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.moveTo(-14, 0);
            if (c.isClosed) {
              ctx.lineTo(14, 0);
            } else {
              ctx.lineTo(12, -14);
            }
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.strokeStyle = strokeMain;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(-14, 0, 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(14, 0, 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            break;
          }
          case 'button': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-14, 0);
            ctx.moveTo(14, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            const dy = c.isClosed ? 0 : -8;
            ctx.strokeStyle = c.isClosed ? '#10b981' : strokeMain;
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(-16, dy);
            ctx.lineTo(16, dy);
            ctx.moveTo(0, dy);
            ctx.lineTo(0, dy - 10);
            ctx.stroke();
            ctx.fillStyle = c.isClosed ? '#10b981' : strokeMain;
            ctx.beginPath();
            ctx.arc(-14, 0, 3, 0, Math.PI * 2);
            ctx.arc(14, 0, 3, 0, Math.PI * 2);
            ctx.fill();
            break;
          }
          case 'fuse': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-18, 0);
            ctx.moveTo(18, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = c.isBlown ? 'rgba(244,63,94,0.12)' : bgSurface;
            ctx.strokeStyle = c.isBlown ? '#f43f5e' : strokeMain;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(-18, -8, 36, 16, 3);
            ctx.fill();
            ctx.stroke();
            if (c.isBlown) {
              ctx.strokeStyle = '#f43f5e';
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              ctx.moveTo(-16, 0);
              ctx.lineTo(-5, -3);
              ctx.moveTo(5, 3);
              ctx.lineTo(16, 0);
              ctx.stroke();
            } else {
              ctx.beginPath();
              ctx.moveTo(-16, 0);
              ctx.bezierCurveTo(-8, -6, -2, -6, 0, 0);
              ctx.bezierCurveTo(2, 6, 8, 6, 16, 0);
              ctx.stroke();
            }
            break;
          }
          case 'diode': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-10, 0);
            ctx.moveTo(10, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            const conducting = current > 0.001;
            ctx.fillStyle = conducting ? 'rgba(6, 182, 212, 0.38)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-10, -11);
            ctx.lineTo(10, 0);
            ctx.lineTo(-10, 11);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(10, -11);
            ctx.lineTo(10, 11);
            ctx.stroke();
            break;
          }
          case 'led': {
            const spec = LED_SPECS[c.color ?? 'red'];
            const brightness = isGhost ? 0 : Math.max(0, Math.min(1, current / 0.018));
            if (brightness > 0.03) {
              const rad = ctx.createRadialGradient(0, 0, 4, 0, 0, 22 + brightness * 24);
              rad.addColorStop(0, spec.glow);
              rad.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.save();
              ctx.globalAlpha = Math.min(0.95, 0.28 + brightness * 0.68);
              ctx.fillStyle = rad;
              ctx.beginPath();
              ctx.arc(0, 0, 22 + brightness * 24, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-10, 0);
            ctx.moveTo(10, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = brightness > 0.05 ? spec.hex : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-10, -10);
            ctx.lineTo(10, 0);
            ctx.lineTo(-10, 10);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.moveTo(10, -10);
            ctx.lineTo(10, 10);
            ctx.stroke();
            // Light arrows
            ctx.strokeStyle = brightness > 0.05 ? spec.hex : mutedText;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(1, -13);
            ctx.lineTo(8, -20);
            ctx.moveTo(5, -20);
            ctx.lineTo(8, -20);
            ctx.lineTo(8, -17);
            ctx.moveTo(9, -9);
            ctx.lineTo(16, -16);
            ctx.moveTo(13, -16);
            ctx.lineTo(16, -16);
            ctx.lineTo(16, -13);
            ctx.stroke();
            // Over-current warning ring
            if (current > 0.045 && !isGhost) {
              ctx.strokeStyle = '#f43f5e';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, 20, 0, Math.PI * 2);
              ctx.stroke();
            }
            break;
          }
          case 'npn': {
            // 3 pins: Base (-40,0), Collector (20,-40), Emitter (20,40)
            ctx.beginPath();
            ctx.arc(4, 0, 20, 0, Math.PI * 2);
            ctx.fillStyle = bgSurface;
            ctx.fill();
            ctx.stroke();
            // Base lead
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-5, 0);
            ctx.stroke();
            // Vertical bar
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(-5, -12);
            ctx.lineTo(-5, 12);
            ctx.stroke();
            ctx.lineWidth = 2;
            // Collector lead
            ctx.beginPath();
            ctx.moveTo(-5, -6);
            ctx.lineTo(20, -22);
            ctx.lineTo(20, -40);
            ctx.stroke();
            // Emitter lead
            ctx.beginPath();
            ctx.moveTo(-5, 6);
            ctx.lineTo(20, 22);
            ctx.lineTo(20, 40);
            ctx.stroke();
            // Emitter arrow
            ctx.fillStyle = strokeMain;
            ctx.beginPath();
            ctx.moveTo(12, 17);
            ctx.lineTo(4, 15);
            ctx.lineTo(8, 10);
            ctx.closePath();
            ctx.fill();
            break;
          }
          case 'lamp': {
            const bright = isGhost ? 0 : Math.max(0, Math.min(1, power / 2.2));
            if (bright > 0.02) {
              const rad = ctx.createRadialGradient(0, 0, 4, 0, 0, 24 + bright * 34);
              rad.addColorStop(0, `rgba(253, 224, 71, ${Math.min(0.95, 0.35 + bright * 0.6)})`);
              rad.addColorStop(0.5, `rgba(245, 158, 11, ${bright * 0.32})`);
              rad.addColorStop(1, 'rgba(245, 158, 11, 0)');
              ctx.save();
              ctx.fillStyle = rad;
              ctx.beginPath();
              ctx.arc(0, 0, 24 + bright * 34, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-16, 0);
            ctx.moveTo(16, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bright > 0.05 ? `rgba(254, 240, 138, ${0.2 + bright * 0.7})` : bgSurface;
            ctx.beginPath();
            ctx.arc(0, 0, 16, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            // Filament cross
            ctx.strokeStyle = bright > 0.1 ? '#fef08a' : strokeMain;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(-11, -11);
            ctx.lineTo(11, 11);
            ctx.moveTo(-11, 11);
            ctx.lineTo(11, -11);
            ctx.stroke();
            break;
          }
          case 'motor': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-18, 0);
            ctx.moveTo(18, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.arc(0, 0, 18, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            // Spinning rotor lines
            const angle = motorAngleRef.current.get(c.id) ?? 0;
            ctx.save();
            ctx.rotate(angle);
            ctx.strokeStyle = absI > 0.01 ? '#06b6d4' : mutedText;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-12, 0);
            ctx.lineTo(12, 0);
            ctx.moveTo(0, -12);
            ctx.lineTo(0, 12);
            ctx.stroke();
            ctx.restore();
            // M badge
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.arc(0, 0, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = strokeMain;
            ctx.font = '600 10px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('M', 0, 0.5);
            break;
          }
          case 'buzzer': {
            const active = absI > 0.005 && !isGhost;
            if (active) {
              const pulse = (timeSec * 3) % 1;
              ctx.save();
              ctx.strokeStyle = `rgba(6, 182, 212, ${1 - pulse})`;
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(0, 0, 16 + pulse * 18, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-14, 0);
            ctx.moveTo(14, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = active ? 'rgba(6,182,212,0.18)' : bgSurface;
            ctx.beginPath();
            ctx.roundRect(-14, -14, 28, 28, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = active ? '#06b6d4' : strokeMain;
            ctx.beginPath();
            ctx.moveTo(-6, -4);
            ctx.lineTo(-1, -4);
            ctx.lineTo(5, -9);
            ctx.lineTo(5, 9);
            ctx.lineTo(-1, 4);
            ctx.lineTo(-6, 4);
            ctx.closePath();
            ctx.fill();
            break;
          }
          case 'voltmeter':
          case 'ammeter': {
            const isVolt = c.type === 'voltmeter';
            const accent = isVolt ? '#f59e0b' : '#06b6d4';
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-18, 0);
            ctx.moveTo(18, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.strokeStyle = accent;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(0, 0, 18, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = accent;
            ctx.font = '600 10px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const text = isVolt
              ? formatVoltage(reading?.voltage ?? 0).replace(' ', '')
              : formatCurrent(reading?.current ?? 0).replace(' ', '');
            ctx.fillText(isVolt ? 'V' : 'A', 0, -5);
            ctx.fillStyle = strokeMain;
            ctx.font = '500 8.5px "IBM Plex Mono", monospace';
            ctx.fillText(text, 0, 6);
            break;
          }
          case 'current_source': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-16, 0);
            ctx.moveTo(16, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.arc(0, 0, 16, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = '#06b6d4';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(-9, 0);
            ctx.lineTo(8, 0);
            ctx.moveTo(3, -5);
            ctx.lineTo(9, 0);
            ctx.lineTo(3, 5);
            ctx.stroke();
            break;
          }
          case 'transformer': {
            ctx.beginPath();
            ctx.moveTo(-40, -20);
            ctx.lineTo(-14, -20);
            ctx.moveTo(-40, 20);
            ctx.lineTo(-14, 20);
            ctx.moveTo(40, -20);
            ctx.lineTo(14, -20);
            ctx.moveTo(40, 20);
            ctx.lineTo(14, 20);
            ctx.stroke();
            // Primary & secondary coils
            ctx.beginPath();
            for (let k = 0; k < 4; k++) {
              const cy = -15 + k * 10;
              ctx.arc(-14, cy, 5, -Math.PI / 2, Math.PI / 2, false);
            }
            ctx.stroke();
            ctx.beginPath();
            for (let k = 0; k < 4; k++) {
              const cy = -15 + k * 10;
              ctx.arc(14, cy, 5, Math.PI / 2, -Math.PI / 2, false);
            }
            ctx.stroke();
            // Iron core lines
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-2, -22);
            ctx.lineTo(-2, 22);
            ctx.moveTo(2, -22);
            ctx.lineTo(2, 22);
            ctx.stroke();
            break;
          }
          case 'spdt': {
            const toA = c.isClosed !== false;
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-14, 0);
            ctx.moveTo(14, -20);
            ctx.lineTo(40, -20);
            ctx.moveTo(14, 20);
            ctx.lineTo(40, 20);
            ctx.stroke();
            ctx.strokeStyle = '#10b981';
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.moveTo(-14, 0);
            ctx.lineTo(14, toA ? -20 : 20);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.strokeStyle = strokeMain;
            ctx.lineWidth = 2;
            for (const [px, py] of [
              [-14, 0],
              [14, -20],
              [14, 20],
            ]) {
              ctx.beginPath();
              ctx.arc(px, py, 3.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
            break;
          }
          case 'zener': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-10, 0);
            ctx.moveTo(10, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            const active = Math.abs(current) > 0.001;
            ctx.fillStyle = active ? 'rgba(245, 158, 11, 0.32)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-10, -11);
            ctx.lineTo(10, 0);
            ctx.lineTo(-10, 11);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.moveTo(5, -13);
            ctx.lineTo(10, -11);
            ctx.lineTo(10, 11);
            ctx.lineTo(15, 13);
            ctx.stroke();
            break;
          }
          case 'pnp': {
            ctx.beginPath();
            ctx.arc(4, 0, 20, 0, Math.PI * 2);
            ctx.fillStyle = bgSurface;
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-5, 0);
            ctx.stroke();
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(-5, -12);
            ctx.lineTo(-5, 12);
            ctx.stroke();
            ctx.lineWidth = 2;
            // Emitter (top)
            ctx.beginPath();
            ctx.moveTo(-5, -6);
            ctx.lineTo(20, -22);
            ctx.lineTo(20, -40);
            ctx.stroke();
            // Collector (bottom)
            ctx.beginPath();
            ctx.moveTo(-5, 6);
            ctx.lineTo(20, 22);
            ctx.lineTo(20, 40);
            ctx.stroke();
            // Arrow pointing INTO base from emitter
            ctx.fillStyle = strokeMain;
            ctx.beginPath();
            ctx.moveTo(-1, -9);
            ctx.lineTo(7, -11);
            ctx.lineTo(3, -17);
            ctx.closePath();
            ctx.fill();
            break;
          }
          case 'opamp': {
            ctx.beginPath();
            ctx.moveTo(-40, -20);
            ctx.lineTo(-20, -20);
            ctx.moveTo(-40, 20);
            ctx.lineTo(-20, 20);
            ctx.moveTo(22, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.moveTo(-20, -28);
            ctx.lineTo(22, 0);
            ctx.lineTo(-20, 28);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#10b981';
            ctx.font = '700 12px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('+', -12, -13);
            ctx.fillStyle = '#f43f5e';
            ctx.fillText('−', -12, 14);
            break;
          }
          case 'logic_in': {
            const high = Boolean(c.isClosed);
            ctx.beginPath();
            ctx.moveTo(18, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = high ? 'rgba(16, 185, 129, 0.22)' : bgSurface;
            ctx.strokeStyle = high ? '#10b981' : strokeMain;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.roundRect(-24, -15, 42, 30, 5);
            ctx.fill();
            ctx.stroke();
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = high ? '#10b981' : mutedText;
            ctx.font = '700 14px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(high ? '1' : '0', -3, 1);
            break;
          }
          case 'clock': {
            const high = Boolean(reading?.logicHigh);
            ctx.beginPath();
            ctx.moveTo(18, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = high ? 'rgba(6, 182, 212, 0.22)' : bgSurface;
            ctx.strokeStyle = high ? '#06b6d4' : strokeMain;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(-24, -15, 42, 30, 5);
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = high ? '#06b6d4' : strokeMain;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-18, 6);
            ctx.lineTo(-18, -6);
            ctx.lineTo(-8, -6);
            ctx.lineTo(-8, 6);
            ctx.lineTo(2, 6);
            ctx.lineTo(2, -6);
            ctx.lineTo(12, -6);
            ctx.lineTo(12, 6);
            ctx.stroke();
            break;
          }
          case 'logic_out': {
            const high = Boolean(reading?.logicHigh);
            if (high && !isGhost) {
              const rad = ctx.createRadialGradient(4, 0, 4, 4, 0, 28);
              rad.addColorStop(0, 'rgba(16, 185, 129, 0.65)');
              rad.addColorStop(1, 'rgba(16, 185, 129, 0)');
              ctx.save();
              ctx.fillStyle = rad;
              ctx.beginPath();
              ctx.arc(4, 0, 28, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-14, 0);
            ctx.stroke();
            ctx.fillStyle = high ? '#10b981' : bgSurface;
            ctx.strokeStyle = high ? '#34d399' : strokeMain;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(4, 0, 17, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = high ? '#022c22' : mutedText;
            ctx.font = '700 14px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(high ? '1' : '0', 4, 1);
            break;
          }
          case 'and_gate':
          case 'nand_gate': {
            const high = Boolean(reading?.logicHigh);
            ctx.beginPath();
            ctx.moveTo(-40, -20);
            ctx.lineTo(-20, -20);
            ctx.moveTo(-40, 20);
            ctx.lineTo(-20, 20);
            ctx.stroke();
            ctx.fillStyle = high ? 'rgba(16,185,129,0.16)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-20, -24);
            ctx.lineTo(0, -24);
            ctx.arc(0, 0, 24, -Math.PI / 2, Math.PI / 2, false);
            ctx.lineTo(-20, 24);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            if (c.type === 'nand_gate') {
              ctx.fillStyle = bgSurface;
              ctx.beginPath();
              ctx.arc(29, 0, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.beginPath();
              ctx.moveTo(34, 0);
              ctx.lineTo(40, 0);
              ctx.stroke();
            } else {
              ctx.beginPath();
              ctx.moveTo(24, 0);
              ctx.lineTo(40, 0);
              ctx.stroke();
            }
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = high ? '#10b981' : mutedText;
            ctx.font = '600 9px "IBM Plex Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(c.type === 'nand_gate' ? 'NAND' : 'AND', -2, 0.5);
            break;
          }
          case 'or_gate':
          case 'nor_gate':
          case 'xor_gate': {
            const high = Boolean(reading?.logicHigh);
            ctx.beginPath();
            ctx.moveTo(-40, -20);
            ctx.lineTo(-17, -20);
            ctx.moveTo(-40, 20);
            ctx.lineTo(-17, 20);
            ctx.stroke();
            if (c.type === 'xor_gate') {
              ctx.beginPath();
              ctx.moveTo(-26, -24);
              ctx.quadraticCurveTo(-14, 0, -26, 24);
              ctx.stroke();
            }
            ctx.fillStyle = high ? 'rgba(16,185,129,0.16)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-19, -24);
            ctx.quadraticCurveTo(-8, 0, -19, 24);
            ctx.quadraticCurveTo(6, 24, 24, 0);
            ctx.quadraticCurveTo(6, -24, -19, -24);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            if (c.type === 'nor_gate') {
              ctx.fillStyle = bgSurface;
              ctx.beginPath();
              ctx.arc(29, 0, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.beginPath();
              ctx.moveTo(34, 0);
              ctx.lineTo(40, 0);
              ctx.stroke();
            } else {
              ctx.beginPath();
              ctx.moveTo(24, 0);
              ctx.lineTo(40, 0);
              ctx.stroke();
            }
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = high ? '#10b981' : mutedText;
            ctx.font = '600 9px "IBM Plex Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              c.type === 'nor_gate' ? 'NOR' : c.type === 'xor_gate' ? 'XOR' : 'OR',
              0,
              0.5
            );
            break;
          }
          case 'not_gate': {
            const high = Boolean(reading?.logicHigh);
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-16, 0);
            ctx.moveTo(24, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = high ? 'rgba(16,185,129,0.16)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-16, -15);
            ctx.lineTo(14, 0);
            ctx.lineTo(-16, 15);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.arc(19, 0, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            break;
          }
          case 'buffer_gate': {
            const high = Boolean(reading?.logicHigh);
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-14, 0);
            ctx.moveTo(18, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = high ? 'rgba(16,185,129,0.16)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-14, -15);
            ctx.lineTo(18, 0);
            ctx.lineTo(-14, 15);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            break;
          }
          case 'xnor_gate': {
            const high = Boolean(reading?.logicHigh);
            ctx.beginPath();
            ctx.moveTo(-40, -20);
            ctx.lineTo(-17, -20);
            ctx.moveTo(-40, 20);
            ctx.lineTo(-17, 20);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-26, -24);
            ctx.quadraticCurveTo(-14, 0, -26, 24);
            ctx.stroke();
            ctx.fillStyle = high ? 'rgba(16,185,129,0.16)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-19, -24);
            ctx.quadraticCurveTo(-8, 0, -19, 24);
            ctx.quadraticCurveTo(6, 24, 24, 0);
            ctx.quadraticCurveTo(6, -24, -19, -24);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.arc(29, 0, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(34, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = high ? '#10b981' : mutedText;
            ctx.font = '600 8.5px "IBM Plex Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('XNOR', -1, 0.5);
            break;
          }
          case 'vcc': {
            ctx.strokeStyle = '#f59e0b';
            ctx.beginPath();
            ctx.moveTo(0, 20);
            ctx.lineTo(0, -2);
            ctx.lineWidth = 2.6;
            ctx.moveTo(-13, -2);
            ctx.lineTo(13, -2);
            ctx.stroke();
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = '#f59e0b';
            ctx.font = '700 10px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`+${c.value}V`, 0, -10);
            break;
          }
          case 'square_source':
          case 'triangle_source': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-16, 0);
            ctx.moveTo(16, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.arc(0, 0, 16, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            if (c.type === 'square_source') {
              ctx.moveTo(-9, 5);
              ctx.lineTo(-9, -5);
              ctx.lineTo(0, -5);
              ctx.lineTo(0, 5);
              ctx.lineTo(9, 5);
              ctx.lineTo(9, -5);
            } else {
              ctx.moveTo(-10, 4);
              ctx.lineTo(-4, -6);
              ctx.lineTo(4, 6);
              ctx.lineTo(10, -4);
            }
            ctx.stroke();
            break;
          }
          case 'electrolytic_cap': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-5, 0);
            ctx.moveTo(5, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(-5, -14);
            ctx.lineTo(-5, 14);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(8, -14);
            ctx.quadraticCurveTo(1, 0, 8, 14);
            ctx.stroke();
            ctx.fillStyle = '#f59e0b';
            ctx.font = '700 11px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText('+', -16, -9);
            if (reading?.warning && !isGhost) {
              ctx.strokeStyle = '#f43f5e';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(0, 0, 19, 0, Math.PI * 2);
              ctx.stroke();
            }
            break;
          }
          case 'ldr': {
            const light = Math.max(0, Math.min(1, c.secondary ?? 0.35));
            if (light > 0.1) {
              ctx.fillStyle = `rgba(250, 204, 21, ${light * 0.25})`;
              ctx.beginPath();
              ctx.arc(0, 0, 22, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-20, 0);
            ctx.lineTo(-16, -8);
            ctx.lineTo(-9, 8);
            ctx.lineTo(-2, -8);
            ctx.lineTo(5, 8);
            ctx.lineTo(12, -8);
            ctx.lineTo(18, 8);
            ctx.lineTo(20, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(-9, -20);
            ctx.lineTo(-2, -13);
            ctx.moveTo(-6, -13);
            ctx.lineTo(-2, -13);
            ctx.lineTo(-2, -17);
            ctx.moveTo(2, -20);
            ctx.lineTo(9, -13);
            ctx.moveTo(5, -13);
            ctx.lineTo(9, -13);
            ctx.lineTo(9, -17);
            ctx.stroke();
            break;
          }
          case 'thermistor': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-20, 0);
            ctx.moveTo(20, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.rect(-20, -8, 40, 16);
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = '#f97316';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(-16, 14);
            ctx.lineTo(12, -14);
            ctx.lineTo(19, -14);
            ctx.stroke();
            break;
          }
          case 'dpst': {
            ctx.beginPath();
            ctx.moveTo(-40, -20);
            ctx.lineTo(-14, -20);
            ctx.moveTo(14, -20);
            ctx.lineTo(40, -20);
            ctx.moveTo(-40, 20);
            ctx.lineTo(-14, 20);
            ctx.moveTo(14, 20);
            ctx.lineTo(40, 20);
            ctx.stroke();
            ctx.strokeStyle = c.isClosed ? '#10b981' : '#f59e0b';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(-14, -20);
            ctx.lineTo(c.isClosed ? 14 : 11, c.isClosed ? -20 : -32);
            ctx.moveTo(-14, 20);
            ctx.lineTo(c.isClosed ? 14 : 11, c.isClosed ? 20 : 8);
            ctx.stroke();
            ctx.strokeStyle = mutedText;
            ctx.lineWidth = 1.4;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(0, -24);
            ctx.lineTo(0, 14);
            ctx.stroke();
            ctx.setLineDash([]);
            break;
          }
          case 'relay': {
            const energized = Boolean(reading?.extraNum);
            ctx.fillStyle = energized ? 'rgba(6,182,212,0.12)' : bgSurface;
            ctx.strokeStyle = energized ? '#06b6d4' : strokeMain;
            ctx.beginPath();
            ctx.roundRect(-24, -26, 48, 52, 4);
            ctx.fill();
            ctx.stroke();
            // Coil left
            ctx.beginPath();
            ctx.moveTo(-40, -20);
            ctx.lineTo(-16, -20);
            ctx.lineTo(-16, -12);
            ctx.moveTo(-40, 20);
            ctx.lineTo(-16, 20);
            ctx.lineTo(-16, 12);
            ctx.stroke();
            ctx.fillStyle = energized ? 'rgba(245,158,11,0.3)' : bgSurface;
            ctx.fillRect(-20, -12, 8, 24);
            ctx.strokeRect(-20, -12, 8, 24);
            // Contact right
            ctx.beginPath();
            ctx.moveTo(40, -20);
            ctx.lineTo(14, -20);
            ctx.lineTo(14, -10);
            ctx.moveTo(40, 20);
            ctx.lineTo(14, 20);
            ctx.lineTo(14, 10);
            ctx.stroke();
            ctx.strokeStyle = energized ? '#10b981' : '#f59e0b';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(14, 10);
            ctx.lineTo(energized ? 14 : 4, -10);
            ctx.stroke();
            break;
          }
          case 'mcb': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-18, 0);
            ctx.moveTo(18, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = c.isBlown ? 'rgba(244,63,94,0.16)' : bgSurface;
            ctx.strokeStyle = c.isBlown ? '#f43f5e' : '#10b981';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(-18, -12, 36, 24, 3);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-10, 6);
            ctx.lineTo(10, -6);
            ctx.stroke();
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = c.isBlown ? '#f43f5e' : '#10b981';
            ctx.font = '700 8px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(c.isBlown ? 'TRIP' : 'ON', 0, 10);
            break;
          }
          case 'mov': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-18, 0);
            ctx.moveTo(18, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.fillRect(-18, -8, 36, 16);
            ctx.strokeRect(-18, -8, 36, 16);
            ctx.strokeStyle = '#06b6d4';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(-15, 13);
            ctx.lineTo(-9, 13);
            ctx.lineTo(11, -13);
            ctx.lineTo(16, -13);
            ctx.stroke();
            break;
          }
          case 'schottky': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-10, 0);
            ctx.moveTo(10, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = current > 0.001 ? 'rgba(6, 182, 212, 0.35)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-10, -11);
            ctx.lineTo(10, 0);
            ctx.lineTo(-10, 11);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(6, -7);
            ctx.lineTo(6, -12);
            ctx.lineTo(10, -12);
            ctx.lineTo(10, 12);
            ctx.lineTo(14, 12);
            ctx.lineTo(14, 7);
            ctx.stroke();
            break;
          }
          case 'nmos':
          case 'pmos': {
            ctx.beginPath();
            ctx.arc(4, 0, 20, 0, Math.PI * 2);
            ctx.fillStyle = bgSurface;
            ctx.fill();
            ctx.stroke();
            // Gate
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-8, 0);
            ctx.moveTo(-8, -11);
            ctx.lineTo(-8, 11);
            ctx.stroke();
            // Channel
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(-2, -12);
            ctx.lineTo(-2, 12);
            ctx.stroke();
            ctx.lineWidth = 2;
            // Drain/Source
            ctx.beginPath();
            ctx.moveTo(-2, -8);
            ctx.lineTo(20, -8);
            ctx.lineTo(20, -40);
            ctx.moveTo(-2, 8);
            ctx.lineTo(20, 8);
            ctx.lineTo(20, 40);
            ctx.stroke();
            if (c.type === 'pmos') {
              ctx.fillStyle = bgSurface;
              ctx.beginPath();
              ctx.arc(-11, 0, 3.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
            break;
          }
          case 'scr': {
            const latched = Boolean(reading?.extraNum);
            ctx.beginPath();
            ctx.arc(4, 0, 20, 0, Math.PI * 2);
            ctx.fillStyle = latched ? 'rgba(245, 158, 11, 0.14)' : bgSurface;
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(20, -40);
            ctx.lineTo(20, -10);
            ctx.moveTo(20, 10);
            ctx.lineTo(20, 40);
            ctx.moveTo(-40, 0);
            ctx.lineTo(12, 10);
            ctx.stroke();
            ctx.fillStyle = latched ? '#f59e0b' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(10, -10);
            ctx.lineTo(30, -10);
            ctx.lineTo(20, 10);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(10, 10);
            ctx.lineTo(30, 10);
            ctx.stroke();
            break;
          }
          case 'vreg': {
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-22, 0);
            ctx.moveTo(22, 0);
            ctx.lineTo(40, 0);
            ctx.moveTo(0, 18);
            ctx.lineTo(0, 40);
            ctx.stroke();
            ctx.fillStyle = bgSurface;
            ctx.beginPath();
            ctx.roundRect(-22, -16, 44, 34, 4);
            ctx.fill();
            ctx.stroke();
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = '#06b6d4';
            ctx.font = '700 9.5px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`78${Math.round(c.value).toString().padStart(2, '0')}`, 0, 1);
            break;
          }
          case 'd_flipflop': {
            const high = Boolean(reading?.logicHigh);
            ctx.beginPath();
            ctx.moveTo(-40, -20);
            ctx.lineTo(-22, -20);
            ctx.moveTo(-40, 20);
            ctx.lineTo(-22, 20);
            ctx.moveTo(22, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = high ? 'rgba(16,185,129,0.14)' : bgSurface;
            ctx.beginPath();
            ctx.roundRect(-22, -28, 44, 56, 4);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-22, 15);
            ctx.lineTo(-14, 20);
            ctx.lineTo(-22, 25);
            ctx.stroke();
            ctx.rotate((-c.rotation * Math.PI) / 180);
            ctx.fillStyle = strokeMain;
            ctx.font = '600 10px "IBM Plex Mono", monospace';
            ctx.textAlign = 'left';
            ctx.fillText('D', -16, -16);
            ctx.textAlign = 'right';
            ctx.fillStyle = high ? '#10b981' : mutedText;
            ctx.fillText(high ? 'Q=1' : 'Q=0', 18, 3);
            break;
          }
          case 'hex_display': {
            const hexVal = Math.max(0, Math.min(15, Math.round(reading?.extraNum ?? 0)));
            const hexChar = hexVal.toString(16).toUpperCase();
            ctx.beginPath();
            for (const py of [-40, -20, 0, 20]) {
              ctx.moveTo(-40, py);
              ctx.lineTo(-20, py);
            }
            ctx.stroke();
            ctx.fillStyle = dark ? '#090d14' : '#1e293b';
            ctx.strokeStyle = strokeMain;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.roundRect(-20, -46, 48, 72, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#22d3ee';
            ctx.font = '700 34px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(hexChar, 4, -8);
            break;
          }
          case 'speaker': {
            const active = absI > 0.005 && !isGhost;
            if (active) {
              const pulse = (timeSec * 4) % 1;
              ctx.save();
              ctx.strokeStyle = `rgba(245, 158, 11, ${1 - pulse})`;
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(4, 0, 14 + pulse * 14, -Math.PI / 3, Math.PI / 3);
              ctx.stroke();
              ctx.restore();
            }
            ctx.beginPath();
            ctx.moveTo(-40, 0);
            ctx.lineTo(-12, 0);
            ctx.moveTo(12, 0);
            ctx.lineTo(40, 0);
            ctx.stroke();
            ctx.fillStyle = active ? 'rgba(245, 158, 11, 0.2)' : bgSurface;
            ctx.beginPath();
            ctx.moveTo(-12, -8);
            ctx.lineTo(-2, -8);
            ctx.lineTo(12, -18);
            ctx.lineTo(12, 18);
            ctx.lineTo(-2, 8);
            ctx.lineTo(-12, 8);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            break;
          }
        }

        ctx.restore(); // undo rotation

        // Draw crisp un-rotated labels & values
        if (state.showLabels && !isGhost && c.type !== 'ground') {
          const valStr = formatComponentValue(c.type, c.value, c.secondary);
          const isVertical = c.rotation === 90 || c.rotation === 270;
          ctx.font = '600 10px "IBM Plex Sans", sans-serif';
          ctx.textBaseline = 'middle';

          let lx = 0;
          let ly = -24;
          if (
            c.type === 'npn' ||
            c.type === 'pnp' ||
            c.type === 'nmos' ||
            c.type === 'pmos' ||
            c.type === 'scr'
          ) {
            lx = -8;
            ly = -26;
            ctx.textAlign = 'center';
          } else if (c.type === 'hex_display') {
            lx = 4;
            ly = -54;
            ctx.textAlign = 'center';
          } else if (c.type === 'vcc') {
            lx = 0;
            ly = -22;
            ctx.textAlign = 'center';
          } else if (
            c.type === 'transformer' ||
            c.type === 'opamp' ||
            c.type === 'relay' ||
            c.type === 'dpst' ||
            c.type === 'd_flipflop' ||
            c.type === 'and_gate' ||
            c.type === 'or_gate' ||
            c.type === 'nand_gate' ||
            c.type === 'nor_gate' ||
            c.type === 'xor_gate' ||
            c.type === 'xnor_gate' ||
            c.type === 'vreg'
          ) {
            lx = 0;
            ly = -34;
            ctx.textAlign = 'center';
          } else if (isVertical) {
            lx = 24;
            ly = valStr ? -6 : 0;
            ctx.textAlign = 'left';
          } else {
            lx = 0;
            ly = valStr ? -25 : -22;
            ctx.textAlign = 'center';
          }

          ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a';
          ctx.fillText(c.label, lx, ly);

          if (valStr) {
            ctx.font = '500 9.5px "IBM Plex Mono", monospace';
            ctx.fillStyle = mutedText;
            ctx.fillText(valStr, lx, isVertical ? ly + 12 : ly + 11);
          }

          // Quick warning tag for blown fuse or LED over-current
          if (reading?.warning && !isGhost) {
            ctx.font = '600 9px "IBM Plex Sans", sans-serif';
            ctx.fillStyle = '#f43f5e';
            ctx.fillText(reading.warning, lx, isVertical ? ly + 23 : 25);
          }
        }

        ctx.restore(); // undo translate

        // Draw terminal pin pads (crisp snapping cues)
        if (!isGhost) {
          const pins = getComponentPins(c);
          for (const p of pins) {
            const hoverPin =
              state.hoverInfo?.kind === 'pin' &&
              state.toolMode === 'wire';
            ctx.fillStyle = dark ? '#0f172a' : '#ffffff';
            ctx.strokeStyle = hoverPin || state.toolMode === 'wire' ? '#06b6d4' : dark ? '#64748b' : '#475569';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(p.x, p.y, state.toolMode === 'wire' ? 4 : 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }
      };

      const render = (now: number) => {
        const dtReal = Math.min(0.05, (now - lastFrameRef.current) / 1000);
        lastFrameRef.current = now;
        const st = latestRef.current;

        if (st.isRunning) {
          phaseRef.current += dtReal;
          // Advance spinning motor rotors proportional to real current
          if (st.snapshot) {
            for (const c of st.components) {
              if (c.type === 'motor') {
                const i = st.snapshot.components[c.id]?.current ?? 0;
                const prev = motorAngleRef.current.get(c.id) ?? 0;
                motorAngleRef.current.set(c.id, prev + i * dtReal * 24);
              }
            }
          }
        }

        const canvas = canvasRef.current;
        if (!canvas) {
          rafId = requestAnimationFrame(render);
          return;
        }
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (w === 0 || h === 0) {
          rafId = requestAnimationFrame(render);
          return;
        }
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        // Background
        ctx.fillStyle = st.isDark ? '#0b0f17' : '#f8fafc';
        ctx.fillRect(0, 0, w, h);

        // Grid dots
        const gridStep = GRID * st.zoom;
        if (gridStep >= 8) {
          const ox = ((st.pan.x % gridStep) + gridStep) % gridStep;
          const oy = ((st.pan.y % gridStep) + gridStep) % gridStep;
          ctx.fillStyle = st.isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.13)';
          for (let x = ox; x < w; x += gridStep) {
            for (let y = oy; y < h; y += gridStep) {
              ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
            }
          }
        }

        ctx.save();
        ctx.translate(st.pan.x, st.pan.y);
        ctx.scale(st.zoom, st.zoom);

        // Draw wires
        const vertexDegree = new Map<string, number>();
        for (const wire of st.wires) {
          const k1 = pointKey(wire.x1, wire.y1);
          const k2 = pointKey(wire.x2, wire.y2);
          vertexDegree.set(k1, (vertexDegree.get(k1) ?? 0) + 1);
          vertexDegree.set(k2, (vertexDegree.get(k2) ?? 0) + 1);

          const isSelected = st.selectedKind === 'wire' && st.selectedId === wire.id;
          const isHovered = st.hoverInfo?.kind === 'wire' && st.hoverInfo.id === wire.id;
          const v1 = st.snapshot?.nodeVoltages[k1] ?? 0;

          ctx.save();
          if (isSelected) {
            ctx.strokeStyle = 'rgba(6, 182, 212, 0.35)';
            ctx.lineWidth = 7;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(wire.x1, wire.y1);
            ctx.lineTo(wire.x2, wire.y2);
            ctx.stroke();
          }

          ctx.strokeStyle = isSelected
            ? '#06b6d4'
            : isHovered
            ? st.isDark
              ? '#e2e8f0'
              : '#0f172a'
            : st.showVoltageColors && st.snapshot
            ? voltageToColor(v1, st.isDark)
            : st.isDark
            ? '#64748b'
            : '#475569';
          ctx.lineWidth = isSelected || isHovered ? 2.8 : 2.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(wire.x1, wire.y1);
          ctx.lineTo(wire.x2, wire.y2);
          ctx.stroke();
          ctx.restore();

          // Animated current flow dots along wire
          if (st.currentFlow !== 'off' && st.snapshot) {
            const rawI = st.snapshot.wireCurrents[wire.id] ?? 0;
            if (Math.abs(rawI) > 1e-4) {
              const dir = st.currentFlow === 'conventional' ? (rawI > 0 ? 1 : -1) : rawI > 0 ? -1 : 1;
              const speed = Math.min(85, Math.max(14, Math.log10(1 + Math.abs(rawI) * 200) * 48));
              const len = Math.hypot(wire.x2 - wire.x1, wire.y2 - wire.y1);
              if (len >= 12) {
                const spacing = 22;
                const offset = ((phaseRef.current * speed * dir) % spacing + spacing) % spacing;
                const ux = (wire.x2 - wire.x1) / len;
                const uy = (wire.y2 - wire.y1) / len;
                ctx.fillStyle = st.currentFlow === 'conventional' ? '#fbbf24' : '#38bdf8';
                for (let d = offset; d < len; d += spacing) {
                  ctx.beginPath();
                  ctx.arc(wire.x1 + ux * d, wire.y1 + uy * d, 2.6, 0, Math.PI * 2);
                  ctx.fill();
                }
              }
            }
          }
        }

        // Render solder junction dots (where >= 3 connections meet)
        for (const c of st.components) {
          for (const p of getComponentPins(c)) {
            const k = pointKey(p.x, p.y);
            vertexDegree.set(k, (vertexDegree.get(k) ?? 0) + 1);
          }
        }
        ctx.fillStyle = st.isDark ? '#94a3b8' : '#334155';
        for (const [k, deg] of vertexDegree.entries()) {
          if (deg >= 3) {
            const [xs, ys] = k.split(',');
            ctx.beginPath();
            ctx.arc(Number(xs), Number(ys), 3.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Build fault severity map for instant visual location markers
        const faultSeverity = new Map<string, 'error' | 'warning'>();
        if (st.snapshot) {
          for (const f of st.snapshot.faults) {
            if (!f.componentId || f.severity === 'info') continue;
            const prev = faultSeverity.get(f.componentId);
            if (!prev || f.severity === 'error') {
              faultSeverity.set(f.componentId, f.severity);
            }
          }
        }

        // Thermal power dissipation heatmap halos beneath components
        if (st.showThermal && st.snapshot) {
          for (const c of st.components) {
            if (c.type === 'ground') continue;
            const reading = st.snapshot.components[c.id];
            if (!reading) continue;
            const th = getThermalInfo(c.type, reading.power);
            const radius = 34 + Math.min(26, th.ratio * 20);
            const grad = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, radius);
            const alpha = Math.min(0.62, 0.16 + th.ratio * 0.34);
            grad.addColorStop(0, th.css.replace('rgb(', 'rgba(').replace(')', `,${alpha.toFixed(2)})`));
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.save();
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }

        // Draw components
        for (const c of st.components) {
          const isSelected = st.selectedKind === 'component' && st.selectedId === c.id;
          const isHovered = st.hoverInfo?.kind === 'component' && st.hoverInfo.id === c.id;
          drawComponent(
            ctx,
            c,
            st.snapshot?.components[c.id],
            isSelected,
            isHovered,
            false,
            phaseRef.current,
            st
          );

          if (st.showThermal && st.snapshot && c.type !== 'ground') {
            const reading = st.snapshot.components[c.id];
            if (reading) {
              const th = getThermalInfo(c.type, reading.power);
              ctx.save();
              ctx.fillStyle = st.isDark ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)';
              ctx.strokeStyle = th.css;
              ctx.lineWidth = 1.2;
              const txt = `${th.estTempC}°C`;
              ctx.font = 'bold 9.5px "IBM Plex Mono", monospace';
              const tw = ctx.measureText(txt).width + 8;
              ctx.beginPath();
              ctx.roundRect(c.x - tw / 2, c.y + 26, tw, 14, 4);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = th.ratio >= 0.8 ? '#dc2626' : st.isDark ? '#e2e8f0' : '#0f172a';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(txt, c.x, c.y + 33.5);
              ctx.restore();
            }
          }

          const sev = faultSeverity.get(c.id);
          if (sev) {
            const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
            const col = sev === 'error' ? '#ef4444' : '#f59e0b';
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = 2.2;
            ctx.globalAlpha = 0.45 + 0.5 * pulse;
            ctx.beginPath();
            ctx.arc(c.x, c.y, 30 + pulse * 8, 0, Math.PI * 2);
            ctx.stroke();

            // Solid compact '!' location badge at top-right
            ctx.globalAlpha = 1;
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.arc(c.x + 26, c.y - 24, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 11px "IBM Plex Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('!', c.x + 26, c.y - 23.5);
            ctx.restore();
          }
        }

        // Ghost component while placing
        if (st.toolMode === 'place' && st.placingType) {
          const ghost: CircuitComponent = {
            id: '__ghost',
            type: st.placingType,
            label: COMPONENT_CATALOG[st.placingType].prefix,
            x: st.mouseGrid.x,
            y: st.mouseGrid.y,
            rotation: st.placingRotation,
            value: COMPONENT_CATALOG[st.placingType].defaultValue,
            secondary: COMPONENT_CATALOG[st.placingType].defaultSecondary,
            isClosed: false,
            color: 'red',
          };
          drawComponent(ctx, ghost, undefined, false, false, true, phaseRef.current, st);
        }

        // Orthogonal wire preview while drawing
        if (st.wireStart) {
          const preview = buildOrthogonalWires(
            st.wireStart,
            st.mouseGrid,
            () => 'preview',
            st.horizontalFirst
          );
          ctx.save();
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([5, 4]);
          for (const seg of preview) {
            ctx.beginPath();
            ctx.moveTo(seg.x1, seg.y1);
            ctx.lineTo(seg.x2, seg.y2);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.fillStyle = '#06b6d4';
          ctx.beginPath();
          ctx.arc(st.wireStart.x, st.wireStart.y, 4, 0, Math.PI * 2);
          ctx.arc(st.mouseGrid.x, st.mouseGrid.y, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.restore();

        rafId = requestAnimationFrame(render);
      };

      rafId = requestAnimationFrame(render);
      return () => cancelAnimationFrame(rafId);
    }, []);

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const w = screenToWorld(sx, sy);
      const gx = snapToGrid(w.x);
      const gy = snapToGrid(w.y);

      // Middle click or right click pans canvas
      if (e.button === 1 || e.button === 2) {
        dragRef.current = { mode: 'pan', startScreen: { x: sx, y: sy }, startPan: pan, moved: false };
        return;
      }

      if (toolMode === 'place' && placingType) {
        onPlaceComponent(placingType, gx, gy, placingRotation);
        return;
      }

      if (toolMode === 'wire' || wireStart) {
        const pinHit = findPinAt(w.x, w.y);
        const pt = pinHit ? pinHit.point : { x: gx, y: gy };
        if (!wireStart) {
          setWireStart(pt);
        } else {
          const segs = buildOrthogonalWires(wireStart, pt, createWireId, horizontalFirst);
          if (segs.length > 0) onAddWires(segs);
          setWireStart(null);
        }
        return;
      }

      if (toolMode === 'delete') {
        const cHit = [...components].reverse().find((c) => hitTestComponent(c, w.x, w.y));
        if (cHit) {
          onDeleteElement('component', cHit.id);
          return;
        }
        const wHit = [...wires].reverse().find((wire) => hitTestWire(wire, w.x, w.y, 9));
        if (wHit) {
          onDeleteElement('wire', wHit.id);
        }
        return;
      }

      // Select mode: quick wire start when clicking directly on an exposed pin
      const pinHit = findPinAt(w.x, w.y);
      if (pinHit) {
        setWireStart(pinHit.point);
        return;
      }

      // Check component click
      const cHit = [...components].reverse().find((c) => hitTestComponent(c, w.x, w.y));
      if (cHit) {
        onSelect('component', cHit.id);
        if (cHit.type === 'button') {
          onSetButton(cHit.id, true);
          dragRef.current = {
            mode: 'button-press',
            startScreen: { x: sx, y: sy },
            startPan: pan,
            compId: cHit.id,
            compOffset: { x: w.x - cHit.x, y: w.y - cHit.y },
            moved: false,
          };
          return;
        }
        dragRef.current = {
          mode: 'move-comp',
          startScreen: { x: sx, y: sy },
          startPan: pan,
          compId: cHit.id,
          compOffset: { x: w.x - cHit.x, y: w.y - cHit.y },
          moved: false,
        };
        return;
      }

      // Check wire click
      const wHit = [...wires].reverse().find((wire) => hitTestWire(wire, w.x, w.y, 8));
      if (wHit) {
        onSelect('wire', wHit.id);
        return;
      }

      // Empty canvas click: clear selection and allow pan drag
      onSelect(null, null);
      dragRef.current = { mode: 'pan', startScreen: { x: sx, y: sy }, startPan: pan, moved: false };
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const w = screenToWorld(sx, sy);
      const gx = snapToGrid(w.x);
      const gy = snapToGrid(w.y);
      setMouseWorld(w);
      setMouseGrid({ x: gx, y: gy });

      const drag = dragRef.current;
      if (drag) {
        const dx = sx - drag.startScreen.x;
        const dy = sy - drag.startScreen.y;
        if (Math.hypot(dx, dy) > 4) drag.moved = true;

        if (drag.mode === 'pan') {
          setPan({ x: drag.startPan.x + dx, y: drag.startPan.y + dy });
          return;
        }
        if (drag.mode === 'move-comp' && drag.compId && drag.compOffset && drag.moved) {
          onMoveComponent(
            drag.compId,
            snapToGrid(w.x - drag.compOffset.x),
            snapToGrid(w.y - drag.compOffset.y),
            false
          );
          return;
        }
        return;
      }

      // Update hover target
      const pinHit = findPinAt(w.x, w.y);
      if (pinHit) {
        setHoverInfo({ kind: 'pin', id: pinHit.compId, screenX: sx, screenY: sy });
        return;
      }
      const cHit = [...components].reverse().find((c) => hitTestComponent(c, w.x, w.y));
      if (cHit) {
        setHoverInfo({ kind: 'component', id: cHit.id, screenX: sx, screenY: sy });
        return;
      }
      const wHit = [...wires].reverse().find((wire) => hitTestWire(wire, w.x, w.y, 8));
      if (wHit) {
        setHoverInfo({ kind: 'wire', id: wHit.id, screenX: sx, screenY: sy });
        return;
      }
      setHoverInfo(null);
    };

    const handlePointerUp = () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;

      if (drag.mode === 'button-press' && drag.compId) {
        onSetButton(drag.compId, false);
        return;
      }
      if (drag.mode === 'move-comp' && drag.compId) {
        if (!drag.moved) {
          const comp = components.find((c) => c.id === drag.compId);
          if (
            comp?.type === 'switch' ||
            comp?.type === 'spdt' ||
            comp?.type === 'dpst' ||
            comp?.type === 'logic_in'
          ) {
            onToggleSwitch(comp.id);
          } else if ((comp?.type === 'fuse' || comp?.type === 'mcb') && comp.isBlown) {
            onResetFuse(comp.id);
          }
        } else {
          const comp = components.find((c) => c.id === drag.compId);
          if (comp) onMoveComponent(comp.id, comp.x, comp.y, true);
        }
      }
    };

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const nextZoom = Math.max(0.45, Math.min(2.6, zoom * factor));
      const worldBefore = screenToWorld(sx, sy);
      onZoomChange(Number(nextZoom.toFixed(2)));
      setPan({
        x: sx - worldBefore.x * nextZoom,
        y: sy - worldBefore.y * nextZoom,
      });
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const type = e.dataTransfer.getData('application/voltbench-component') as ComponentType;
      if (!type || !COMPONENT_CATALOG[type]) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const w = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      onDropPaletteComponent(type, snapToGrid(w.x), snapToGrid(w.y));
    };

    // Build smart floating probe tooltip following cursor/finger
    let hoverTooltip: React.ReactNode = null;
    if (hoverInfo && !dragRef.current && (toolMode === 'select' || toolMode === 'wire')) {
      const tipLeft = Math.max(10, Math.min(canvasSize.width - 230, hoverInfo.screenX + 14));
      const tipTop = Math.max(10, Math.min(canvasSize.height - 64, hoverInfo.screenY - 46));
      const posStyle: React.CSSProperties = { left: tipLeft, top: tipTop };

      if (hoverInfo.kind === 'component' || hoverInfo.kind === 'pin') {
        const comp = components.find((c) => c.id === hoverInfo.id);
        const r = snapshot?.components[hoverInfo.id];
        if (comp && r && comp.type !== 'ground') {
          const th = getThermalInfo(comp.type, r.power);
          hoverTooltip = (
            <div
              style={posStyle}
              className="pointer-events-none absolute z-10 flex flex-col gap-0.5 rounded-lg border border-slate-300/90 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-md dark:border-slate-700/90 dark:bg-slate-900/95"
            >
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {hoverInfo.kind === 'pin' ? `${comp.label} Pin` : comp.label}
                </span>
                <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {formatVoltage(r.voltage)}
                </span>
                <span className="font-mono tabular-nums text-cyan-600 dark:text-cyan-400">
                  {formatCurrent(r.current)}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                <span>{formatPower(Math.abs(r.power))}</span>
                {showThermal && <span style={{ color: th.css }}>~{th.estTempC}°C</span>}
                {r.warning && <span className="text-rose-600 dark:text-rose-400">· Fault</span>}
              </div>
            </div>
          );
        }
      } else if (hoverInfo.kind === 'wire' && snapshot) {
        const wire = wires.find((w) => w.id === hoverInfo.id);
        if (wire) {
          const v = snapshot.nodeVoltages[pointKey(wire.x1, wire.y1)] ?? 0;
          const i = snapshot.wireCurrents[wire.id] ?? 0;
          hoverTooltip = (
            <div
              style={posStyle}
              className="pointer-events-none absolute z-10 flex items-center gap-2 rounded-lg border border-slate-300/90 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-md dark:border-slate-700/90 dark:bg-slate-900/95"
            >
              <span className="font-medium text-slate-600 dark:text-slate-300">Probe</span>
              <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {formatVoltage(v)}
              </span>
              <span className="font-mono tabular-nums text-cyan-600 dark:text-cyan-400">
                {formatCurrent(i)}
              </span>
            </div>
          );
        }
      }
    }

    const cursorClass =
      toolMode === 'wire' || wireStart || toolMode === 'place'
        ? 'cursor-crosshair'
        : toolMode === 'delete'
        ? 'cursor-not-allowed'
        : 'cursor-default';

    return (
      <div
        ref={containerRef}
        className="relative h-full w-full overflow-hidden select-none touch-none"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas
          ref={canvasRef}
          className={`block h-full w-full touch-none ${cursorClass}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onWheel={handleWheel}
        />

        {/* Subtle coordinate & active tool hint in bottom right */}
        <div className="pointer-events-none absolute right-2.5 bottom-2.5 flex items-center gap-2 text-[10px] font-mono tabular-nums text-slate-500 sm:right-3 sm:bottom-3 sm:gap-2.5 sm:text-[11px] dark:text-slate-400">
          {wireStart && (
            <span className="text-cyan-600 dark:text-cyan-400">
              <span className="hidden sm:inline">Click end point · Shift flips elbow · Esc cancels</span>
              <span className="sm:hidden">Tap end pin</span>
            </span>
          )}
          {toolMode === 'place' && placingType && (
            <span className="text-cyan-600 dark:text-cyan-400">
              <span className="hidden sm:inline">Click to place {COMPONENT_CATALOG[placingType].shortName} · R rotates</span>
              <span className="sm:hidden">Tap to place {COMPONENT_CATALOG[placingType].shortName}</span>
            </span>
          )}
          <span className="hidden sm:inline">
            X:{Math.round(mouseWorld.x)} Y:{Math.round(mouseWorld.y)}
          </span>
        </div>

        {showThermal && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-1.5 rounded-md border border-slate-300/80 bg-white/92 px-2 py-1 font-mono text-[10px] text-slate-600 shadow-xs sm:bottom-3 sm:left-3 dark:border-slate-700 dark:bg-slate-900/92 dark:text-slate-300">
            <span>25°C</span>
            <span className="h-2 w-16 rounded-full bg-gradient-to-r from-sky-400 via-emerald-500 via-amber-500 to-rose-500" />
            <span>120°C+</span>
          </div>
        )}

        {hoverTooltip}
      </div>
    );
  }
);
