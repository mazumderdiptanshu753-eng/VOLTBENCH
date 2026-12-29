import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  FileCode2,
  GitCompare,
  LineChart,
  Play,
  Table2,
  TrendingUp,
  X,
} from 'lucide-react';
import { SCOPE_COLORS } from '../data/catalog';
import {
  buildNodeMatrix,
  generateMatlabScript,
  runAcBodeSweep,
  runDcSweep,
  runTransientAnalysis,
  SWEEPABLE_SOURCE_TYPES,
  type BodeResult,
  type DcSweepResult,
  type TransientResult,
} from '../engine/analysis';
import { formatCurrent, formatPower, formatVoltage } from '../engine/format';
import { csvEscape, downloadTextFile } from '../engine/netlist';
import {
  runCompareDc,
  runCompareTransient,
  runToleranceEnvelope,
  type CompareDcResult,
  type CompareTransientResult,
  type ToleranceBandResult,
} from '../engine/smart';
import type { CircuitData, ScopeChannelMode, SimulationSnapshot } from '../types/circuit';

interface AnalysisModalProps {
  circuit: CircuitData;
  snapshot: SimulationSnapshot | null;
  isDark: boolean;
  onClose: () => void;
}

type AnalysisTab = 'dc' | 'bode' | 'transient' | 'compare' | 'matrix' | 'matlab';

function formatFreq(hz: number): string {
  if (!Number.isFinite(hz)) return '—';
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(2)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(2)} kHz`;
  if (hz >= 1) return `${hz.toFixed(1)} Hz`;
  return `${(hz * 1000).toFixed(0)} mHz`;
}

function formatFreqTick(hz: number): string {
  if (hz >= 1e6) return `${Number((hz / 1e6).toPrecision(2))}M`;
  if (hz >= 1e3) return `${Number((hz / 1e3).toPrecision(2))}k`;
  if (hz >= 1) return `${Number(hz.toPrecision(2))}`;
  return hz.toFixed(2);
}

export function AnalysisModal({ circuit, snapshot, isDark, onClose }: AnalysisModalProps) {
  const [tab, setTab] = useState<AnalysisTab>('dc');

  const sources = useMemo(
    () => circuit.components.filter((c) => SWEEPABLE_SOURCE_TYPES.has(c.type)),
    [circuit.components]
  );
  const measurable = useMemo(
    () => circuit.components.filter((c) => c.type !== 'ground'),
    [circuit.components]
  );
  const defaultSourceId = sources[0]?.id ?? '';
  const defaultTargetId = useMemo(() => {
    const nonSrc = measurable.find((c) => c.id !== defaultSourceId && !SWEEPABLE_SOURCE_TYPES.has(c.type));
    return nonSrc?.id ?? measurable[0]?.id ?? '';
  }, [measurable, defaultSourceId]);

  // DC Sweep state
  const [dcSrcId, setDcSrcId] = useState(defaultSourceId);
  const [dcTargetId, setDcTargetId] = useState(defaultTargetId);
  const [dcStartV, setDcStartV] = useState(0);
  const [dcStopV, setDcStopV] = useState(12);
  const [dcSteps, setDcSteps] = useState(48);
  const [dcMetric, setDcMetric] = useState<ScopeChannelMode>('current');
  const [dcHoverIdx, setDcHoverIdx] = useState<number | null>(null);
  const [dcResult, setDcResult] = useState<DcSweepResult | null>(null);

  // AC Bode state
  const [bodeSrcId, setBodeSrcId] = useState(defaultSourceId);
  const [bodeTargetId, setBodeTargetId] = useState(() => {
    const cap = circuit.components.find((c) => c.type === 'capacitor' || c.type === 'electrolytic_cap');
    return cap?.id ?? defaultTargetId;
  });
  const [fStart, setFStart] = useState(1);
  const [fStop, setFStop] = useState(10000);
  const [bodeHoverIdx, setBodeHoverIdx] = useState<number | null>(null);
  const [bodeResult, setBodeResult] = useState<BodeResult | null>(null);

  // Transient state
  const [tranStop, setTranStop] = useState(2.5);
  const [tranSteps, setTranSteps] = useState(180);
  const [tranMetric, setTranMetric] = useState<ScopeChannelMode>('voltage');
  const [tranSelectedIds, setTranSelectedIds] = useState<string[]>(() => {
    const probed = measurable.filter((c) => c.probed).map((c) => c.id);
    if (probed.length > 0) return probed.slice(0, 4);
    return defaultTargetId ? [defaultTargetId] : [];
  });
  const [tranHoverIdx, setTranHoverIdx] = useState<number | null>(null);
  const [tranResult, setTranResult] = useState<TransientResult | null>(null);

  // MATLAB copy state
  const [copiedMatlab, setCopiedMatlab] = useState(false);

  // Compare & Tolerance state
  const tunableParts = useMemo(
    () =>
      circuit.components.filter(
        (c) =>
          c.type === 'resistor' ||
          c.type === 'capacitor' ||
          c.type === 'electrolytic_cap' ||
          c.type === 'inductor' ||
          c.type === 'battery'
      ),
    [circuit.components]
  );
  const [cmpSubMode, setCmpSubMode] = useState<'compare' | 'tolerance'>('compare');
  const [cmpDomain, setCmpDomain] = useState<'transient' | 'dc'>('transient');
  const [cmpParamId, setCmpParamId] = useState(() => tunableParts[0]?.id ?? '');
  const [cmpTargetId, setCmpTargetId] = useState(defaultTargetId);
  const [cmpValA, setCmpValA] = useState(() => Number(((tunableParts[0]?.value ?? 1000) * 0.5).toPrecision(3)));
  const [cmpValB, setCmpValB] = useState(() => Number(((tunableParts[0]?.value ?? 1000) * 2).toPrecision(3)));
  const [cmpDcRes, setCmpDcRes] = useState<CompareDcResult | null>(null);
  const [cmpTranRes, setCmpTranRes] = useState<CompareTransientResult | null>(null);
  const [tolPct, setTolPct] = useState(10);
  const [tolTrials, setTolTrials] = useState(12);
  const [tolMode, setTolMode] = useState<'transient' | 'bode'>('transient');
  const [tolRes, setTolRes] = useState<ToleranceBandResult | null>(null);

  // Auto-run initial analyses on open when circuit has components
  useEffect(() => {
    if (dcSrcId && dcTargetId) {
      setDcResult(runDcSweep(circuit, dcSrcId, dcTargetId, dcStartV, dcStopV, dcSteps));
    }
    if (bodeSrcId && bodeTargetId) {
      setBodeResult(runAcBodeSweep(circuit, bodeSrcId, bodeTargetId, fStart, fStop));
    }
    if (tranSelectedIds.length > 0) {
      setTranResult(runTransientAnalysis(circuit, tranSelectedIds, tranStop, tranSteps));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nodeMatrix = useMemo(() => buildNodeMatrix(circuit, snapshot), [circuit, snapshot]);
  const matlabScript = useMemo(
    () => generateMatlabScript(circuit, snapshot, bodeResult),
    [circuit, snapshot, bodeResult]
  );

  const compById = useMemo(() => {
    const m = new Map(circuit.components.map((c) => [c.id, c]));
    return m;
  }, [circuit.components]);

  const handleRunDc = () => {
    if (!dcSrcId || !dcTargetId) return;
    setDcHoverIdx(null);
    setDcResult(runDcSweep(circuit, dcSrcId, dcTargetId, dcStartV, dcStopV, dcSteps));
  };

  const handleRunBode = () => {
    if (!bodeSrcId || !bodeTargetId) return;
    setBodeHoverIdx(null);
    setBodeResult(runAcBodeSweep(circuit, bodeSrcId, bodeTargetId, fStart, fStop));
  };

  const handleRunTransient = () => {
    if (tranSelectedIds.length === 0) return;
    setTranHoverIdx(null);
    setTranResult(runTransientAnalysis(circuit, tranSelectedIds, tranStop, tranSteps));
  };

  const handleRunCompare = () => {
    if (!cmpTargetId) return;
    if (cmpSubMode === 'tolerance') {
      setTolRes(
        runToleranceEnvelope(circuit, cmpTargetId, tolPct, tolTrials, tolMode, defaultSourceId || undefined)
      );
      return;
    }
    if (!cmpParamId) return;
    if (cmpDomain === 'dc') {
      if (!defaultSourceId) return;
      setCmpDcRes(runCompareDc(circuit, defaultSourceId, cmpTargetId, cmpParamId, cmpValA, cmpValB, dcStartV, dcStopV, 40));
    } else {
      setCmpTranRes(runCompareTransient(circuit, cmpTargetId, cmpParamId, cmpValA, cmpValB, tranStop, 120));
    }
  };

  const toggleTranId = (id: string) => {
    setTranSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const handleExportDcCsv = () => {
    if (!dcResult || dcResult.points.length === 0) return;
    const rows = ['Source_V,Target_V,Target_A,Target_W'];
    for (const p of dcResult.points) {
      rows.push([p.xV.toFixed(4), p.targetV.toFixed(5), p.targetI.toFixed(6), p.targetP.toFixed(6)].map(csvEscape).join(','));
    }
    downloadTextFile('voltbench-dc-sweep.csv', rows.join('\n'), 'text/csv;charset=utf-8');
  };

  const handleExportBodeCsv = () => {
    if (!bodeResult || bodeResult.points.length === 0) return;
    const rows = ['Freq_Hz,Magnitude_dB,Phase_deg,Gain_Linear'];
    for (const p of bodeResult.points) {
      rows.push([p.freqHz.toFixed(4), p.magDb.toFixed(4), p.phaseDeg.toFixed(3), p.vOutMag.toFixed(6)].map(csvEscape).join(','));
    }
    downloadTextFile('voltbench-bode.csv', rows.join('\n'), 'text/csv;charset=utf-8');
  };

  const handleExportTranCsv = () => {
    if (!tranResult || tranResult.points.length === 0) return;
    const headers = ['time_s'];
    for (const id of tranSelectedIds) {
      const lbl = compById.get(id)?.label ?? id;
      headers.push(`${lbl}_V`, `${lbl}_A`, `${lbl}_W`);
    }
    const rows = [headers.map(csvEscape).join(',')];
    for (const pt of tranResult.points) {
      const cols: Array<string | number> = [pt.t.toFixed(5)];
      for (const id of tranSelectedIds) {
        cols.push((pt.v[id] ?? 0).toFixed(5), (pt.i[id] ?? 0).toFixed(6), (pt.p[id] ?? 0).toFixed(6));
      }
      rows.push(cols.map(csvEscape).join(','));
    }
    downloadTextFile('voltbench-transient.csv', rows.join('\n'), 'text/csv;charset=utf-8');
  };

  const handleCopyMatlab = () => {
    navigator.clipboard?.writeText(matlabScript).then(() => {
      setCopiedMatlab(true);
      window.setTimeout(() => setCopiedMatlab(false), 1800);
    }).catch(() => {});
  };

  const gridLine = isDark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.1)';
  const tickFill = isDark ? '#94a3b8' : '#64748b';
  const crossStroke = isDark ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.35)';

  // Helper to format metric
  const fmtVal = (v: number, m: ScopeChannelMode) =>
    m === 'current' ? formatCurrent(v) : m === 'power' ? formatPower(v) : formatVoltage(v);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2.5 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111827]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
              Engineering Analysis Studio
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
              DC Sweep, Complex AC Bode Plot, Transient Solver, Node Matrix &amp; MATLAB (.m) Export
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close analysis studio"
            className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-3 py-2 sm:px-5 dark:border-slate-800 dark:bg-[#0e131e]">
          {(
            [
              ['dc', 'DC Sweep', TrendingUp],
              ['bode', 'Bode (AC)', LineChart],
              ['transient', 'Transient', Activity],
              ['compare', 'Compare / Tol', GitCompare],
              ['matrix', 'Node Matrix', Table2],
              ['matlab', 'MATLAB .m', FileCode2],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === key
                  ? 'bg-cyan-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="lab-scroll flex-1 overflow-y-auto p-3.5 sm:p-5">
          {circuit.components.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 py-14 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Your workbench is empty. Build a circuit or load a preset (like RC Charging or LED &amp; Resistor) to run analysis.
            </div>
          ) : (
            <>
              {/* 1. DC SWEEP */}
              {tab === 'dc' && (
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Source
                      <select
                        value={dcSrcId}
                        onChange={(e) => setDcSrcId(e.target.value)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {sources.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Measure
                      <select
                        value={dcTargetId}
                        onChange={(e) => setDcTargetId(e.target.value)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {measurable.map((c) => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Start (V)
                      <input
                        type="number"
                        step="any"
                        value={dcStartV}
                        onChange={(e) => setDcStartV(Number(e.target.value))}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Stop (V)
                      <input
                        type="number"
                        step="any"
                        value={dcStopV}
                        onChange={(e) => setDcStopV(Number(e.target.value))}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Steps
                      <input
                        type="number"
                        min={10}
                        max={200}
                        value={dcSteps}
                        onChange={(e) => setDcSteps(Number(e.target.value))}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={handleRunDc}
                        disabled={!dcSrcId || !dcTargetId}
                        className="inline-flex h-[34px] w-full items-center justify-center gap-1.5 rounded-md bg-cyan-600 px-3 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Run Sweep
                      </button>
                    </div>
                  </div>

                  {/* Metric Switch + Export */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
                      {(['voltage', 'current', 'power'] as ScopeChannelMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDcMetric(m)}
                          className={`rounded px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                            dcMetric === m
                              ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleExportDcCsv}
                      disabled={!dcResult || dcResult.points.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export CSV
                    </button>
                  </div>

                  {sources.length === 0 ? (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                      Add a voltage source (Battery, VCC, AC, Square, or Triangle) to run a DC Sweep.
                    </div>
                  ) : dcResult && dcResult.points.length > 1 ? (() => {
                    const pts = dcResult.points;
                    const yVals = pts.map((p) =>
                      dcMetric === 'current' ? p.targetI : dcMetric === 'power' ? p.targetP : p.targetV
                    );
                    const minX = Math.min(...pts.map((p) => p.xV));
                    const maxX = Math.max(...pts.map((p) => p.xV));
                    let minY = Math.min(...yVals);
                    let maxY = Math.max(...yVals);
                    if (Math.abs(maxY - minY) < 1e-6) {
                      minY -= 0.5;
                      maxY += 0.5;
                    } else {
                      const pad = (maxY - minY) * 0.1;
                      minY -= pad;
                      maxY += pad;
                    }
                    const W = 760, H = 260, pL = 62, pR = 18, pT = 16, pB = 34;
                    const plotW = W - pL - pR;
                    const plotH = H - pT - pB;
                    const toX = (x: number) => pL + ((x - minX) / Math.max(1e-6, maxX - minX)) * plotW;
                    const toY = (y: number) => pT + (1 - (y - minY) / Math.max(1e-9, maxY - minY)) * plotH;
                    const poly = pts.map((p, idx) => `${toX(p.xV).toFixed(1)},${toY(yVals[idx]).toFixed(1)}`).join(' ');
                    const hp = dcHoverIdx !== null ? pts[dcHoverIdx] : null;
                    const hv = dcHoverIdx !== null ? yVals[dcHoverIdx] : 0;

                    const onScrub = (clientX: number, el: SVGSVGElement) => {
                      const rect = el.getBoundingClientRect();
                      const nx = ((clientX - rect.left) / rect.width) * W;
                      if (nx < pL || nx > W - pR) return setDcHoverIdx(null);
                      const frac = (nx - pL) / plotW;
                      setDcHoverIdx(Math.min(pts.length - 1, Math.max(0, Math.round(frac * (pts.length - 1)))));
                    };

                    return (
                      <>
                        <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-[#0b0f17]">
                          <svg
                            viewBox={`0 0 ${W} ${H}`}
                            className="h-[230px] w-full cursor-crosshair touch-none sm:h-[260px]"
                            onMouseMove={(e) => onScrub(e.clientX, e.currentTarget)}
                            onMouseLeave={() => setDcHoverIdx(null)}
                            onTouchMove={(e) => e.touches[0] && onScrub(e.touches[0].clientX, e.currentTarget)}
                            onTouchEnd={() => setDcHoverIdx(null)}
                          >
                            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                              const y = pT + f * plotH;
                              const val = maxY - f * (maxY - minY);
                              return (
                                <g key={f}>
                                  <line x1={pL} x2={W - pR} y1={y} y2={y} stroke={gridLine} strokeDasharray={f === 0 || f === 1 ? undefined : '3 3'} />
                                  <text x={pL - 7} y={y + 3} textAnchor="end" fill={tickFill} fontSize={10} fontFamily='"IBM Plex Mono", monospace'>
                                    {fmtVal(val, dcMetric)}
                                  </text>
                                </g>
                              );
                            })}
                            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                              const x = pL + f * plotW;
                              const vx = minX + f * (maxX - minX);
                              return (
                                <g key={f}>
                                  <line x1={x} x2={x} y1={pT} y2={H - pB} stroke={gridLine} />
                                  <text x={x} y={H - 14} textAnchor="middle" fill={tickFill} fontSize={10} fontFamily='"IBM Plex Mono", monospace'>
                                    {vx.toFixed(1)}V
                                  </text>
                                </g>
                              );
                            })}
                            <text x={pL + plotW / 2} y={H - 2} textAnchor="middle" fill={tickFill} fontSize={10}>
                              Swept Source Voltage ({compById.get(dcSrcId)?.label ?? 'V'})
                            </text>
                            <polyline fill="none" stroke="#0891b2" strokeWidth={2.5} strokeLinejoin="round" points={poly} />
                            {hp && (
                              <>
                                <line x1={toX(hp.xV)} x2={toX(hp.xV)} y1={pT} y2={H - pB} stroke={crossStroke} strokeDasharray="3 3" />
                                <circle cx={toX(hp.xV)} cy={toY(hv)} r={4.5} fill="#0891b2" stroke="#fff" strokeWidth={1.5} />
                              </>
                            )}
                          </svg>
                          {hp && (
                            <div className="pointer-events-none absolute top-3 right-3 rounded border border-slate-300/80 bg-white/95 px-2.5 py-1 font-mono text-[11px] tabular-nums shadow-xs dark:border-slate-700 dark:bg-slate-900/95">
                              Vin: {hp.xV.toFixed(2)}V · {fmtVal(hv, dcMetric)}
                            </div>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-2.5">
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">V Range</div>
                            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                              {formatVoltage(dcResult.minV)} → {formatVoltage(dcResult.maxV)}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">Peak Current</div>
                            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-cyan-700 dark:text-cyan-400">
                              {formatCurrent(dcResult.maxI)}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">Peak Power</div>
                            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatPower(dcResult.maxP)}
                            </div>
                          </div>
                        </div>
                      </>
                    );
                  })() : null}
                </div>
              )}

              {/* 2. AC BODE PLOT */}
              {tab === 'bode' && (
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Input Source
                      <select
                        value={bodeSrcId}
                        onChange={(e) => setBodeSrcId(e.target.value)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {sources.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Output Part
                      <select
                        value={bodeTargetId}
                        onChange={(e) => setBodeTargetId(e.target.value)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {measurable.map((c) => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Start (Hz)
                      <input
                        type="number"
                        min={0.01}
                        step="any"
                        value={fStart}
                        onChange={(e) => setFStart(Number(e.target.value))}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Stop (Hz)
                      <input
                        type="number"
                        min={1}
                        step="any"
                        value={fStop}
                        onChange={(e) => setFStop(Number(e.target.value))}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <div className="col-span-2 flex items-end gap-2 sm:col-span-1">
                      <button
                        type="button"
                        onClick={handleRunBode}
                        disabled={!bodeSrcId || !bodeTargetId}
                        className="inline-flex h-[34px] flex-1 items-center justify-center gap-1.5 rounded-md bg-cyan-600 px-3 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Run
                      </button>
                      <button
                        type="button"
                        onClick={handleExportBodeCsv}
                        disabled={!bodeResult || bodeResult.points.length === 0}
                        title="Export Bode CSV"
                        className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {bodeResult && bodeResult.points.length > 1 && (() => {
                    const pts = bodeResult.points;
                    const logMin = Math.log10(pts[0].freqHz);
                    const logMax = Math.log10(pts[pts.length - 1].freqHz);
                    const W = 760, pL = 56, pR = 16, pT = 12, pB = 22;
                    const H1 = 152, H2 = 132;
                    const plotW = W - pL - pR;
                    const toX = (f: number) => pL + ((Math.log10(f) - logMin) / Math.max(1e-6, logMax - logMin)) * plotW;

                    let minDb = Math.min(...pts.map((p) => p.magDb));
                    let maxDb = Math.max(...pts.map((p) => p.magDb));
                    if (Math.abs(maxDb - minDb) < 2) { minDb -= 3; maxDb += 3; } else { minDb -= 3; maxDb += 3; }
                    const toYDb = (d: number) => pT + (1 - (d - minDb) / (maxDb - minDb)) * (H1 - pT - pB);

                    let minPh = Math.min(...pts.map((p) => p.phaseDeg));
                    let maxPh = Math.max(...pts.map((p) => p.phaseDeg));
                    if (Math.abs(maxPh - minPh) < 10) { minPh -= 15; maxPh += 15; } else { minPh -= 10; maxPh += 10; }
                    const toYPh = (ph: number) => pT + (1 - (ph - minPh) / (maxPh - minPh)) * (H2 - pT - pB);

                    const dbPoly = pts.map((p) => `${toX(p.freqHz).toFixed(1)},${toYDb(p.magDb).toFixed(1)}`).join(' ');
                    const phPoly = pts.map((p) => `${toX(p.freqHz).toFixed(1)},${toYPh(p.phaseDeg).toFixed(1)}`).join(' ');

                    const decades: number[] = [];
                    for (let d = Math.ceil(logMin); d <= Math.floor(logMax); d++) decades.push(Math.pow(10, d));

                    const hp = bodeHoverIdx !== null ? pts[bodeHoverIdx] : null;
                    const onScrub = (clientX: number, el: SVGSVGElement) => {
                      const rect = el.getBoundingClientRect();
                      const nx = ((clientX - rect.left) / rect.width) * W;
                      if (nx < pL || nx > W - pR) return setBodeHoverIdx(null);
                      const targetLog = logMin + ((nx - pL) / plotW) * (logMax - logMin);
                      let best = 0, bestD = Infinity;
                      pts.forEach((p, idx) => {
                        const dd = Math.abs(Math.log10(p.freqHz) - targetLog);
                        if (dd < bestD) { bestD = dd; best = idx; }
                      });
                      setBodeHoverIdx(best);
                    };

                    return (
                      <>
                        {/* Summary KPI strip */}
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">Peak Gain</div>
                            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-cyan-700 dark:text-cyan-400">
                              {bodeResult.peakDb.toFixed(2)} dB @ {formatFreq(bodeResult.peakFreqHz)}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">Cutoff (−3 dB)</div>
                            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                              {bodeResult.cutoffHz ? formatFreq(bodeResult.cutoffHz) : 'None in range'}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">Bandwidth</div>
                            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {bodeResult.bandwidthHz ? formatFreq(bodeResult.bandwidthHz) : '—'}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">Low-Freq Gain</div>
                            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {bodeResult.dcGainDb.toFixed(2)} dB
                            </div>
                          </div>
                        </div>

                        <div className="relative flex flex-col gap-2 overflow-hidden rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-[#0b0f17]">
                          {hp && (
                            <div className="pointer-events-none absolute top-2.5 right-3 z-10 rounded border border-slate-300/80 bg-white/95 px-2.5 py-1 font-mono text-[10px] tabular-nums shadow-xs dark:border-slate-700 dark:bg-slate-900/95">
                              {formatFreq(hp.freqHz)} · {hp.magDb.toFixed(2)} dB · {hp.phaseDeg.toFixed(1)}°
                            </div>
                          )}
                          {/* Magnitude (dB) */}
                          <svg
                            viewBox={`0 0 ${W} ${H1}`}
                            className="h-[140px] w-full cursor-crosshair touch-none sm:h-[152px]"
                            onMouseMove={(e) => onScrub(e.clientX, e.currentTarget)}
                            onMouseLeave={() => setBodeHoverIdx(null)}
                            onTouchMove={(e) => e.touches[0] && onScrub(e.touches[0].clientX, e.currentTarget)}
                            onTouchEnd={() => setBodeHoverIdx(null)}
                          >
                            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                              const y = pT + f * (H1 - pT - pB);
                              const val = maxDb - f * (maxDb - minDb);
                              return (
                                <g key={f}>
                                  <line x1={pL} x2={W - pR} y1={y} y2={y} stroke={gridLine} strokeDasharray="3 3" />
                                  <text x={pL - 6} y={y + 3} textAnchor="end" fill={tickFill} fontSize={9.5} fontFamily='"IBM Plex Mono", monospace'>
                                    {val.toFixed(1)}dB
                                  </text>
                                </g>
                              );
                            })}
                            {decades.map((df) => (
                              <line key={df} x1={toX(df)} x2={toX(df)} y1={pT} y2={H1 - pB} stroke={gridLine} />
                            ))}
                            {bodeResult.cutoffHz && (
                              <line
                                x1={toX(bodeResult.cutoffHz)}
                                x2={toX(bodeResult.cutoffHz)}
                                y1={pT}
                                y2={H1 - pB}
                                stroke="#f59e0b"
                                strokeWidth={1.3}
                                strokeDasharray="4 3"
                              />
                            )}
                            <polyline fill="none" stroke="#0891b2" strokeWidth={2.2} points={dbPoly} />
                            {hp && (
                              <>
                                <line x1={toX(hp.freqHz)} x2={toX(hp.freqHz)} y1={pT} y2={H1 - pB} stroke={crossStroke} strokeDasharray="3 3" />
                                <circle cx={toX(hp.freqHz)} cy={toYDb(hp.magDb)} r={4} fill="#0891b2" stroke="#fff" strokeWidth={1.5} />
                              </>
                            )}
                            <text x={pL + 6} y={pT + 10} fill={tickFill} fontSize={9.5} fontWeight={600}>
                              Magnitude (dB)
                            </text>
                          </svg>

                          {/* Phase (deg) */}
                          <svg
                            viewBox={`0 0 ${W} ${H2}`}
                            className="h-[120px] w-full cursor-crosshair touch-none sm:h-[132px]"
                            onMouseMove={(e) => onScrub(e.clientX, e.currentTarget)}
                            onMouseLeave={() => setBodeHoverIdx(null)}
                            onTouchMove={(e) => e.touches[0] && onScrub(e.touches[0].clientX, e.currentTarget)}
                            onTouchEnd={() => setBodeHoverIdx(null)}
                          >
                            {[0, 0.5, 1].map((f) => {
                              const y = pT + f * (H2 - pT - pB);
                              const val = maxPh - f * (maxPh - minPh);
                              return (
                                <g key={f}>
                                  <line x1={pL} x2={W - pR} y1={y} y2={y} stroke={gridLine} strokeDasharray="3 3" />
                                  <text x={pL - 6} y={y + 3} textAnchor="end" fill={tickFill} fontSize={9.5} fontFamily='"IBM Plex Mono", monospace'>
                                    {val.toFixed(0)}°
                                  </text>
                                </g>
                              );
                            })}
                            {decades.map((df) => (
                              <g key={df}>
                                <line x1={toX(df)} x2={toX(df)} y1={pT} y2={H2 - pB} stroke={gridLine} />
                                <text x={toX(df)} y={H2 - 6} textAnchor="middle" fill={tickFill} fontSize={9.5} fontFamily='"IBM Plex Mono", monospace'>
                                  {formatFreqTick(df)}Hz
                                </text>
                              </g>
                            ))}
                            <polyline fill="none" stroke="#d97706" strokeWidth={2.2} points={phPoly} />
                            {hp && (
                              <>
                                <line x1={toX(hp.freqHz)} x2={toX(hp.freqHz)} y1={pT} y2={H2 - pB} stroke={crossStroke} strokeDasharray="3 3" />
                                <circle cx={toX(hp.freqHz)} cy={toYPh(hp.phaseDeg)} r={4} fill="#d97706" stroke="#fff" strokeWidth={1.5} />
                              </>
                            )}
                            <text x={pL + 6} y={pT + 10} fill={tickFill} fontSize={9.5} fontWeight={600}>
                              Phase (°)
                            </text>
                          </svg>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {/* 3. TRANSIENT RESPONSE */}
              {tab === 'transient' && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-end gap-2.5">
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Stop Time (s)
                      <input
                        type="number"
                        min={0.05}
                        max={30}
                        step="any"
                        value={tranStop}
                        onChange={(e) => setTranStop(Number(e.target.value))}
                        className="w-24 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Samples
                      <input
                        type="number"
                        min={40}
                        max={500}
                        value={tranSteps}
                        onChange={(e) => setTranSteps(Number(e.target.value))}
                        className="w-24 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <div className="flex items-center rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
                      {(['voltage', 'current', 'power'] as ScopeChannelMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setTranMetric(m)}
                          className={`rounded px-2.5 py-1.5 text-[11px] font-medium capitalize ${
                            tranMetric === m
                              ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleRunTransient}
                      disabled={tranSelectedIds.length === 0}
                      className="inline-flex h-[34px] items-center gap-1.5 rounded-md bg-cyan-600 px-3.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Simulate
                    </button>
                    <button
                      type="button"
                      onClick={handleExportTranCsv}
                      disabled={!tranResult || tranResult.points.length === 0}
                      className="inline-flex h-[34px] items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </button>
                  </div>

                  {/* Signal selection pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {measurable.map((c) => {
                      const idx = tranSelectedIds.indexOf(c.id);
                      const active = idx >= 0;
                      const col = active ? SCOPE_COLORS[idx % SCOPE_COLORS.length] : undefined;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleTranId(c.id)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                            active
                              ? 'border-cyan-500/60 bg-cyan-500/10 font-semibold text-slate-900 dark:text-slate-100'
                              : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                          }`}
                        >
                          {col && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col }} />}
                          {c.label}
                        </button>
                      );
                    })}
                  </div>

                  {tranResult && tranResult.points.length > 1 && (() => {
                    const pts = tranResult.points;
                    let lo = Infinity, hi = -Infinity;
                    const getY = (pt: typeof pts[0], id: string) =>
                      tranMetric === 'current' ? pt.i[id] ?? 0 : tranMetric === 'power' ? pt.p[id] ?? 0 : pt.v[id] ?? 0;
                    for (const pt of pts) {
                      for (const id of tranSelectedIds) {
                        const val = getY(pt, id);
                        lo = Math.min(lo, val);
                        hi = Math.max(hi, val);
                      }
                    }
                    if (!Number.isFinite(lo) || Math.abs(hi - lo) < 1e-5) { lo = -1; hi = 1; } else {
                      const pad = (hi - lo) * 0.1;
                      lo = tranMetric === 'power' ? Math.max(0, lo - pad) : lo - pad;
                      hi += pad;
                    }
                    const W = 760, H = 220, pL = 58, pR = 16, pT = 14, pB = 26;
                    const plotW = W - pL - pR;
                    const plotH = H - pT - pB;
                    const toX = (t: number) => pL + (t / Math.max(1e-6, tranResult.stopTimeSec)) * plotW;
                    const toY = (v: number) => pT + (1 - (v - lo) / (hi - lo)) * plotH;
                    const hp = tranHoverIdx !== null ? pts[tranHoverIdx] : null;
                    const onScrub = (clientX: number, el: SVGSVGElement) => {
                      const rect = el.getBoundingClientRect();
                      const nx = ((clientX - rect.left) / rect.width) * W;
                      if (nx < pL || nx > W - pR) return setTranHoverIdx(null);
                      setTranHoverIdx(Math.min(pts.length - 1, Math.max(0, Math.round(((nx - pL) / plotW) * (pts.length - 1)))));
                    };

                    return (
                      <>
                        <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-[#0b0f17]">
                          <svg
                            viewBox={`0 0 ${W} ${H}`}
                            className="h-[200px] w-full cursor-crosshair touch-none sm:h-[220px]"
                            onMouseMove={(e) => onScrub(e.clientX, e.currentTarget)}
                            onMouseLeave={() => setTranHoverIdx(null)}
                            onTouchMove={(e) => e.touches[0] && onScrub(e.touches[0].clientX, e.currentTarget)}
                            onTouchEnd={() => setTranHoverIdx(null)}
                          >
                            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                              const y = pT + f * plotH;
                              return (
                                <g key={f}>
                                  <line x1={pL} x2={W - pR} y1={y} y2={y} stroke={gridLine} strokeDasharray="3 3" />
                                  <text x={pL - 6} y={y + 3} textAnchor="end" fill={tickFill} fontSize={9.5} fontFamily='"IBM Plex Mono", monospace'>
                                    {fmtVal(hi - f * (hi - lo), tranMetric)}
                                  </text>
                                </g>
                              );
                            })}
                            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                              const t = f * tranResult.stopTimeSec;
                              return (
                                <g key={f}>
                                  <line x1={toX(t)} x2={toX(t)} y1={pT} y2={H - pB} stroke={gridLine} />
                                  <text x={toX(t)} y={H - 8} textAnchor="middle" fill={tickFill} fontSize={9.5} fontFamily='"IBM Plex Mono", monospace'>
                                    {t.toFixed(2)}s
                                  </text>
                                </g>
                              );
                            })}
                            {tranSelectedIds.map((id, idx) => (
                              <polyline
                                key={id}
                                fill="none"
                                stroke={SCOPE_COLORS[idx % SCOPE_COLORS.length]}
                                strokeWidth={2.2}
                                strokeLinejoin="round"
                                points={pts.map((pt) => `${toX(pt.t).toFixed(1)},${toY(getY(pt, id)).toFixed(1)}`).join(' ')}
                              />
                            ))}
                            {hp && (
                              <line x1={toX(hp.t)} x2={toX(hp.t)} y1={pT} y2={H - pB} stroke={crossStroke} strokeDasharray="3 3" />
                            )}
                          </svg>
                          {hp && (
                            <div className="pointer-events-none absolute top-2.5 right-3 flex flex-wrap items-center gap-2 rounded border border-slate-300/80 bg-white/95 px-2.5 py-1 font-mono text-[10px] tabular-nums shadow-xs dark:border-slate-700 dark:bg-slate-900/95">
                              <span className="text-slate-500">t={hp.t.toFixed(2)}s</span>
                              {tranSelectedIds.map((id, idx) => (
                                <span key={id} style={{ color: SCOPE_COLORS[idx % SCOPE_COLORS.length] }}>
                                  {compById.get(id)?.label}: {fmtVal(getY(hp, id), tranMetric)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[520px] text-left text-xs">
                            <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                              <tr>
                                <th className="pb-2 pr-3">Signal (V)</th>
                                <th className="pb-2 pr-3 text-right">Final</th>
                                <th className="pb-2 pr-3 text-right">Min</th>
                                <th className="pb-2 pr-3 text-right">Max</th>
                                <th className="pb-2 pr-3 text-right">RMS</th>
                                <th className="pb-2 pr-3 text-right">Rise (10–90%)</th>
                                <th className="pb-2 text-right">Overshoot</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums dark:divide-slate-800/70">
                              {tranSelectedIds.map((id, idx) => {
                                const st = tranResult.stats[id];
                                if (!st) return null;
                                return (
                                  <tr key={id}>
                                    <td className="py-2 pr-3 font-semibold" style={{ color: SCOPE_COLORS[idx % SCOPE_COLORS.length] }}>
                                      {compById.get(id)?.label ?? id}
                                    </td>
                                    <td className="py-2 pr-3 text-right">{formatVoltage(st.final)}</td>
                                    <td className="py-2 pr-3 text-right">{formatVoltage(st.min)}</td>
                                    <td className="py-2 pr-3 text-right">{formatVoltage(st.max)}</td>
                                    <td className="py-2 pr-3 text-right">{formatVoltage(st.rms)}</td>
                                    <td className="py-2 pr-3 text-right">
                                      {st.riseTimeSec !== null ? `${(st.riseTimeSec * 1000).toFixed(1)} ms` : '—'}
                                    </td>
                                    <td className="py-2 text-right">
                                      {st.overshootPct !== null ? `${st.overshootPct.toFixed(1)}%` : '0%'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {/* 4. COMPARE & TOLERANCE (Monte Carlo) */}
              {tab === 'compare' && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setCmpSubMode('compare')}
                        className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                          cmpSubMode === 'compare'
                            ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                        }`}
                      >
                        Value A vs B
                      </button>
                      <button
                        type="button"
                        onClick={() => setCmpSubMode('tolerance')}
                        className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                          cmpSubMode === 'tolerance'
                            ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                        }`}
                      >
                        Tolerance Band (±%)
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {cmpSubMode === 'compare'
                        ? 'Overlay two different component values against your nominal circuit.'
                        : 'Simulate real-world manufacturing tolerance spread (Monte Carlo).'}
                    </p>
                  </div>

                  {cmpSubMode === 'compare' ? (
                    <>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Sweep Part
                          <select
                            value={cmpParamId}
                            onChange={(e) => {
                              const id = e.target.value;
                              setCmpParamId(id);
                              const part = tunableParts.find((p) => p.id === id);
                              if (part) {
                                setCmpValA(Number((part.value * 0.5).toPrecision(3)));
                                setCmpValB(Number((part.value * 2).toPrecision(3)));
                              }
                            }}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {tunableParts.map((p) => (
                              <option key={p.id} value={p.id}>{p.label} ({p.value})</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Measure
                          <select
                            value={cmpTargetId}
                            onChange={(e) => setCmpTargetId(e.target.value)}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {measurable.map((c) => (
                              <option key={c.id} value={c.id}>{c.label}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Value A (base unit)
                          <input
                            type="number"
                            step="any"
                            value={cmpValA}
                            onChange={(e) => setCmpValA(Number(e.target.value))}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Value B (base unit)
                          <input
                            type="number"
                            step="any"
                            value={cmpValB}
                            onChange={(e) => setCmpValB(Number(e.target.value))}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Plot Type
                          <select
                            value={cmpDomain}
                            onChange={(e) => setCmpDomain(e.target.value as 'transient' | 'dc')}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="transient">Transient (V vs t)</option>
                            <option value="dc">DC Sweep (V vs Vin)</option>
                          </select>
                        </label>
                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={handleRunCompare}
                            disabled={tunableParts.length === 0 || !cmpTargetId}
                            className="inline-flex h-[34px] w-full items-center justify-center gap-1.5 rounded-md bg-cyan-600 px-3 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Compare
                          </button>
                        </div>
                      </div>

                      {cmpDomain === 'transient' && cmpTranRes && cmpTranRes.nominal.points.length > 1 && (() => {
                        const nomPts = cmpTranRes.nominal.points;
                        const aPts = cmpTranRes.valA.points;
                        const bPts = cmpTranRes.valB.points;
                        const getV = (pt: typeof nomPts[0]) => pt.v[cmpTargetId] ?? 0;
                        const allY = [...nomPts.map(getV), ...aPts.map(getV), ...bPts.map(getV)];
                        let lo = Math.min(...allY);
                        let hi = Math.max(...allY);
                        if (Math.abs(hi - lo) < 1e-4) { lo -= 0.5; hi += 0.5; } else { const pad = (hi - lo) * 0.1; lo -= pad; hi += pad; }
                        const W = 760, H = 240, pL = 58, pR = 18, pT = 16, pB = 28;
                        const toX = (t: number) => pL + (t / Math.max(1e-6, cmpTranRes.nominal.stopTimeSec)) * (W - pL - pR);
                        const toY = (v: number) => pT + (1 - (v - lo) / (hi - lo)) * (H - pT - pB);
                        const toPoly = (arr: typeof nomPts) => arr.map((p) => `${toX(p.t).toFixed(1)},${toY(getV(p)).toFixed(1)}`).join(' ');
                        return (
                          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="mb-1.5 flex flex-wrap items-center gap-4 px-2 text-[11px] font-mono">
                              <span className="text-slate-600 dark:text-slate-300">── Nominal</span>
                              <span className="text-cyan-600 dark:text-cyan-400">── Value A ({cmpValA})</span>
                              <span className="text-amber-600 dark:text-amber-400">── Value B ({cmpValB})</span>
                            </div>
                            <svg viewBox={`0 0 ${W} ${H}`} className="h-[220px] w-full">
                              {[0, 0.5, 1].map((f) => {
                                const y = pT + f * (H - pT - pB);
                                return (
                                  <g key={f}>
                                    <line x1={pL} x2={W - pR} y1={y} y2={y} stroke={gridLine} strokeDasharray="3 3" />
                                    <text x={pL - 6} y={y + 3} textAnchor="end" fill={tickFill} fontSize={9.5} fontFamily='"IBM Plex Mono", monospace'>
                                      {formatVoltage(hi - f * (hi - lo))}
                                    </text>
                                  </g>
                                );
                              })}
                              <polyline fill="none" stroke="#64748b" strokeWidth={1.8} strokeDasharray="4 3" points={toPoly(nomPts)} />
                              <polyline fill="none" stroke="#0891b2" strokeWidth={2.4} points={toPoly(aPts)} />
                              <polyline fill="none" stroke="#d97706" strokeWidth={2.4} points={toPoly(bPts)} />
                            </svg>
                          </div>
                        );
                      })()}

                      {cmpDomain === 'dc' && cmpDcRes && cmpDcRes.nominal.points.length > 1 && (() => {
                        const nomPts = cmpDcRes.nominal.points;
                        const aPts = cmpDcRes.valA.points;
                        const bPts = cmpDcRes.valB.points;
                        const allY = [...nomPts.map((p) => p.targetV), ...aPts.map((p) => p.targetV), ...bPts.map((p) => p.targetV)];
                        const minX = Math.min(...nomPts.map((p) => p.xV));
                        const maxX = Math.max(...nomPts.map((p) => p.xV));
                        let lo = Math.min(...allY);
                        let hi = Math.max(...allY);
                        if (Math.abs(hi - lo) < 1e-4) { lo -= 0.5; hi += 0.5; } else { const pad = (hi - lo) * 0.1; lo -= pad; hi += pad; }
                        const W = 760, H = 240, pL = 58, pR = 18, pT = 16, pB = 28;
                        const toX = (x: number) => pL + ((x - minX) / Math.max(1e-6, maxX - minX)) * (W - pL - pR);
                        const toY = (v: number) => pT + (1 - (v - lo) / (hi - lo)) * (H - pT - pB);
                        const toPoly = (arr: typeof nomPts) => arr.map((p) => `${toX(p.xV).toFixed(1)},${toY(p.targetV).toFixed(1)}`).join(' ');
                        return (
                          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                            <div className="mb-1.5 flex flex-wrap items-center gap-4 px-2 text-[11px] font-mono">
                              <span className="text-slate-600 dark:text-slate-300">── Nominal</span>
                              <span className="text-cyan-600 dark:text-cyan-400">── Value A ({cmpValA})</span>
                              <span className="text-amber-600 dark:text-amber-400">── Value B ({cmpValB})</span>
                            </div>
                            <svg viewBox={`0 0 ${W} ${H}`} className="h-[220px] w-full">
                              {[0, 0.5, 1].map((f) => {
                                const y = pT + f * (H - pT - pB);
                                return (
                                  <g key={f}>
                                    <line x1={pL} x2={W - pR} y1={y} y2={y} stroke={gridLine} strokeDasharray="3 3" />
                                    <text x={pL - 6} y={y + 3} textAnchor="end" fill={tickFill} fontSize={9.5} fontFamily='"IBM Plex Mono", monospace'>
                                      {formatVoltage(hi - f * (hi - lo))}
                                    </text>
                                  </g>
                                );
                              })}
                              <polyline fill="none" stroke="#64748b" strokeWidth={1.8} strokeDasharray="4 3" points={toPoly(nomPts)} />
                              <polyline fill="none" stroke="#0891b2" strokeWidth={2.4} points={toPoly(aPts)} />
                              <polyline fill="none" stroke="#d97706" strokeWidth={2.4} points={toPoly(bPts)} />
                            </svg>
                          </div>
                        );
                      })()}

                      {!cmpTranRes && !cmpDcRes && (
                        <div className="rounded-lg border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                          Choose a part, enter Value A &amp; Value B, then click <strong>Compare</strong> to overlay curves.
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Measure Part
                          <select
                            value={cmpTargetId}
                            onChange={(e) => setCmpTargetId(e.target.value)}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {measurable.map((c) => (
                              <option key={c.id} value={c.id}>{c.label}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Tolerance
                          <select
                            value={tolPct}
                            onChange={(e) => setTolPct(Number(e.target.value))}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value={1}>±1% (Precision)</option>
                            <option value={5}>±5% (Gold Band)</option>
                            <option value={10}>±10% (Silver Band)</option>
                            <option value={20}>±20% (Cap / Wide)</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Runs
                          <input
                            type="number"
                            min={4}
                            max={30}
                            value={tolTrials}
                            onChange={(e) => setTolTrials(Number(e.target.value))}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          Domain
                          <select
                            value={tolMode}
                            onChange={(e) => setTolMode(e.target.value as 'transient' | 'bode')}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="transient">Transient (V)</option>
                            <option value="bode">Bode Gain (dB)</option>
                          </select>
                        </label>
                        <div className="col-span-2 flex items-end sm:col-span-1">
                          <button
                            type="button"
                            onClick={handleRunCompare}
                            disabled={!cmpTargetId}
                            className="inline-flex h-[34px] w-full items-center justify-center gap-1.5 rounded-md bg-cyan-600 px-3 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Run Band
                          </button>
                        </div>
                      </div>

                      {tolRes && tolRes.points.length > 1 ? (() => {
                        const pts = tolRes.points;
                        const lo0 = Math.min(...pts.map((p) => p.min));
                        const hi0 = Math.max(...pts.map((p) => p.max));
                        const pad = Math.max(0.2, (hi0 - lo0) * 0.12);
                        const lo = lo0 - pad;
                        const hi = hi0 + pad;
                        const W = 760, H = 240, pL = 58, pR = 18, pT = 16, pB = 28;
                        const logMin = Math.log10(Math.max(1e-3, pts[0].t));
                        const logMax = Math.log10(Math.max(1e-2, pts[pts.length - 1].t));
                        const toX = (x: number) =>
                          tolRes.mode === 'bode'
                            ? pL + ((Math.log10(Math.max(1e-3, x)) - logMin) / Math.max(1e-6, logMax - logMin)) * (W - pL - pR)
                            : pL + (x / Math.max(1e-6, pts[pts.length - 1].t)) * (W - pL - pR);
                        const toY = (v: number) => pT + (1 - (v - lo) / (hi - lo)) * (H - pT - pB);
                        const upper = pts.map((p) => `${toX(p.t).toFixed(1)},${toY(p.max).toFixed(1)}`).join(' ');
                        const lower = [...pts].reverse().map((p) => `${toX(p.t).toFixed(1)},${toY(p.min).toFixed(1)}`).join(' ');
                        const nomPoly = pts.map((p) => `${toX(p.t).toFixed(1)},${toY(p.nom).toFixed(1)}`).join(' ');
                        return (
                          <div className="flex flex-col gap-2.5">
                            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                              <div className="mb-1.5 flex items-center justify-between px-2 text-[11px] font-mono">
                                <span className="text-cyan-700 dark:text-cyan-400">
                                  Nominal ±{tolRes.tolerancePct}% Envelope ({tolRes.trials} Monte Carlo runs)
                                </span>
                                <span className="text-amber-600 dark:text-amber-400">
                                  Max Spread: {tolRes.mode === 'bode' ? `${tolRes.spreadMax.toFixed(2)} dB` : formatVoltage(tolRes.spreadMax)}
                                </span>
                              </div>
                              <svg viewBox={`0 0 ${W} ${H}`} className="h-[220px] w-full">
                                {[0, 0.5, 1].map((f) => {
                                  const y = pT + f * (H - pT - pB);
                                  const v = hi - f * (hi - lo);
                                  return (
                                    <g key={f}>
                                      <line x1={pL} x2={W - pR} y1={y} y2={y} stroke={gridLine} strokeDasharray="3 3" />
                                      <text x={pL - 6} y={y + 3} textAnchor="end" fill={tickFill} fontSize={9.5} fontFamily='"IBM Plex Mono", monospace'>
                                        {tolRes.mode === 'bode' ? `${v.toFixed(1)}dB` : formatVoltage(v)}
                                      </text>
                                    </g>
                                  );
                                })}
                                <polygon points={`${upper} ${lower}`} fill="rgba(6, 182, 212, 0.22)" stroke="none" />
                                <polyline fill="none" stroke="#0891b2" strokeWidth={2.2} points={nomPoly} />
                              </svg>
                            </div>
                          </div>
                        );
                      })() : (
                        <div className="rounded-lg border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                          Click <strong>Run Band</strong> to test how ±{tolPct}% resistor, capacitor &amp; inductor tolerance affects output.
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* 5. NODE MATRIX (MATLAB Workspace) */}
              {tab === 'matrix' && (
                <div className="flex flex-col gap-5">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Node Voltage Vector V (Ref: N0 = GND)
                    </h3>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5">
                      {nodeMatrix.nodeVoltages.map((nv) => (
                        <div
                          key={nv.node}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-[#0b0f17]"
                        >
                          <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {nv.node === 0 ? 'N0 (GND)' : `Node N${nv.node}`}
                          </div>
                          <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                            {formatVoltage(nv.voltage)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Branch Connectivity &amp; Live Measurements
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[540px] text-left text-xs">
                        <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="pb-2 pr-3">Label</th>
                            <th className="pb-2 pr-3">Component</th>
                            <th className="pb-2 pr-3">Nodes</th>
                            <th className="pb-2 pr-3">Value</th>
                            <th className="pb-2 pr-3 text-right">Voltage</th>
                            <th className="pb-2 pr-3 text-right">Current</th>
                            <th className="pb-2 text-right">Power</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums dark:divide-slate-800/70">
                          {nodeMatrix.branches.map((br) => (
                            <tr key={br.label}>
                              <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-slate-100">{br.label}</td>
                              <td className="py-2 pr-3 font-sans text-slate-600 dark:text-slate-300">{br.name}</td>
                              <td className="py-2 pr-3 text-slate-500 dark:text-slate-400">{br.nodePos} → {br.nodeNeg}</td>
                              <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{br.valueText}</td>
                              <td className="py-2 pr-3 text-right text-amber-600 dark:text-amber-400">{formatVoltage(br.voltage)}</td>
                              <td className="py-2 pr-3 text-right text-cyan-700 dark:text-cyan-400">{formatCurrent(br.current)}</td>
                              <td className="py-2 text-right text-slate-700 dark:text-slate-300">{formatPower(br.power)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* 5. MATLAB .m SCRIPT */}
              {tab === 'matlab' && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Ready-to-run MATLAB / GNU Octave script containing MNA matrices (<code className="font-mono">A\b</code>) and Bode plotting commands.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyMatlab}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        {copiedMatlab ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedMatlab ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadTextFile('voltbench_analysis.m', matlabScript)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download .m
                      </button>
                    </div>
                  </div>
                  <pre className="lab-scroll max-h-[52vh] overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-[#0b0f17] dark:text-slate-200">
                    {matlabScript}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
