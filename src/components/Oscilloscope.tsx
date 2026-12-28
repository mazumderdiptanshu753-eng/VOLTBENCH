import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Download, Pause, Play, Trash2, X } from 'lucide-react';
import { formatCurrent, formatPower, formatVoltage } from '../engine/format';
import { csvEscape, downloadTextFile } from '../engine/netlist';
import type { CircuitComponent, ScopeChannelMode, ScopeSample } from '../types/circuit';

interface OscilloscopeProps {
  samples: ScopeSample[];
  probedComponents: CircuitComponent[];
  timebaseMs: number;
  onTimebaseChange: (ms: number) => void;
  channelMode: ScopeChannelMode;
  onChannelModeChange: (mode: ScopeChannelMode) => void;
  isPaused: boolean;
  onTogglePause: () => void;
  onClear: () => void;
  onRemoveProbe: (componentId: string) => void;
  isOpen: boolean;
  onToggleOpen: () => void;
  isDark: boolean;
}

const TIMEBASE_OPTIONS = [
  { label: '0.5 s', ms: 500 },
  { label: '1 s', ms: 1000 },
  { label: '2.5 s', ms: 2500 },
  { label: '5 s', ms: 5000 },
  { label: '10 s', ms: 10000 },
];

function getSampleVal(s: ScopeSample, id: string, mode: ScopeChannelMode): number | undefined {
  if (mode === 'current') return s.currents?.[id];
  if (mode === 'power') return s.powers?.[id];
  return s.values[id];
}

function formatMetric(val: number, mode: ScopeChannelMode): string {
  if (mode === 'current') return formatCurrent(val);
  if (mode === 'power') return formatPower(Math.abs(val));
  return formatVoltage(val);
}

function formatAxisTick(val: number, mode: ScopeChannelMode): string {
  if (mode === 'current') {
    if (Math.abs(val) < 1) return `${(val * 1000).toFixed(1)}mA`;
    return `${val.toFixed(2)}A`;
  }
  if (mode === 'power') {
    if (Math.abs(val) < 1) return `${(val * 1000).toFixed(0)}mW`;
    return `${val.toFixed(2)}W`;
  }
  return `${val.toFixed(1)}V`;
}

export function Oscilloscope({
  samples,
  probedComponents,
  timebaseMs,
  onTimebaseChange,
  channelMode,
  onChannelModeChange,
  isPaused,
  onTogglePause,
  onClear,
  onRemoveProbe,
  isOpen,
  onToggleOpen,
  isDark,
}: OscilloscopeProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);

  const width = 920;
  const height = 148;
  const padL = 56;
  const padR = 14;
  const padT = 10;
  const padB = 20;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { visibleSamples, minV, maxV, tEnd, tStart, stats } = useMemo(() => {
    const emptyStats: Record<
      string,
      { min: number; max: number; pp: number; rms: number; last: number; freqHz: number | null }
    > = {};
    if (samples.length === 0) {
      return {
        visibleSamples: [] as ScopeSample[],
        minV: channelMode === 'power' ? 0 : -1,
        maxV: channelMode === 'voltage' ? 12 : channelMode === 'current' ? 0.05 : 1,
        tEnd: 1,
        tStart: 0,
        stats: emptyStats,
      };
    }
    const lastT = samples[samples.length - 1].time;
    const windowSec = timebaseMs / 1000;
    const startT = Math.max(0, lastT - windowSec);
    const vis = samples.filter((s) => s.time >= startT);

    let lo = Infinity;
    let hi = -Infinity;
    for (const c of probedComponents) {
      let cMin = Infinity;
      let cMax = -Infinity;
      let sumSq = 0;
      let count = 0;
      let lastVal = 0;
      const pts: Array<{ t: number; v: number }> = [];

      for (const s of vis) {
        const v = getSampleVal(s, c.id, channelMode);
        if (v === undefined || !Number.isFinite(v)) continue;
        cMin = Math.min(cMin, v);
        cMax = Math.max(cMax, v);
        sumSq += v * v;
        count++;
        lastVal = v;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
        pts.push({ t: s.time, v });
      }

      if (count > 0) {
        // Estimate frequency from rising midpoint crossings
        let freqHz: number | null = null;
        const pp = cMax - cMin;
        if (pts.length >= 6 && pp > (channelMode === 'voltage' ? 0.25 : 0.002)) {
          const mid = (cMax + cMin) / 2;
          const hyst = pp * 0.08;
          let armed = pts[0].v < mid - hyst;
          const crossings: number[] = [];
          for (let i = 1; i < pts.length; i++) {
            const p = pts[i];
            if (p.v < mid - hyst) armed = true;
            else if (armed && p.v >= mid) {
              crossings.push(p.t);
              armed = false;
            }
          }
          if (crossings.length >= 2) {
            const avgPeriod =
              (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
            if (avgPeriod > 0.001) {
              freqHz = 1 / avgPeriod;
            }
          }
        }
        emptyStats[c.id] = {
          min: cMin,
          max: cMax,
          pp,
          rms: Math.sqrt(sumSq / count),
          last: lastVal,
          freqHz,
        };
      }
    }

    const minSpan = channelMode === 'voltage' ? 0.8 : channelMode === 'current' ? 0.01 : 0.05;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = channelMode === 'power' ? 0 : -1;
      hi = channelMode === 'voltage' ? 10 : channelMode === 'current' ? 0.05 : 1;
    } else if (Math.abs(hi - lo) < minSpan) {
      const mid = (hi + lo) / 2;
      lo = channelMode === 'power' ? Math.max(0, mid - minSpan) : mid - minSpan * 1.5;
      hi = mid + minSpan * 1.5;
    } else {
      const margin = (hi - lo) * 0.12;
      lo = channelMode === 'power' ? Math.max(0, lo - margin) : lo - margin;
      hi += margin;
    }

    return {
      visibleSamples: vis,
      minV: lo,
      maxV: hi,
      tEnd: Math.max(startT + windowSec, lastT),
      tStart: startT,
      stats: emptyStats,
    };
  }, [samples, probedComponents, timebaseMs, channelMode]);

  const toX = (t: number) => padL + ((t - tStart) / Math.max(0.001, tEnd - tStart)) * plotW;
  const toY = (v: number) => padT + (1 - (v - minV) / Math.max(0.0001, maxV - minV)) * plotH;

  const hoverSample = useMemo(() => {
    if (hoverX === null || visibleSamples.length === 0) return null;
    const targetT = tStart + ((hoverX - padL) / plotW) * (tEnd - tStart);
    let closest = visibleSamples[0];
    let best = Math.abs(closest.time - targetT);
    for (const s of visibleSamples) {
      const d = Math.abs(s.time - targetT);
      if (d < best) {
        best = d;
        closest = s;
      }
    }
    return closest;
  }, [hoverX, visibleSamples, tStart, tEnd, plotW]);

  const updateHoverAtClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const normX = ((clientX - rect.left) / rect.width) * width;
    if (normX >= padL && normX <= width - padR) {
      setHoverX(normX);
    } else {
      setHoverX(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    updateHoverAtClientX(e.clientX);
  };

  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    const t = e.touches[0];
    if (t) updateHoverAtClientX(t.clientX);
  };

  const handleExportCsv = () => {
    if (samples.length === 0 || probedComponents.length === 0) return;
    const headers = ['time_s'];
    for (const c of probedComponents) {
      headers.push(`${c.label}_V`, `${c.label}_A`, `${c.label}_W`);
    }
    const rows = [headers.map(csvEscape).join(',')];
    for (const s of samples) {
      const cols: Array<string | number> = [s.time.toFixed(4)];
      for (const c of probedComponents) {
        cols.push(
          (s.values[c.id] ?? 0).toFixed(5),
          (s.currents?.[c.id] ?? 0).toFixed(6),
          (s.powers?.[c.id] ?? 0).toFixed(6)
        );
      }
      rows.push(cols.map(csvEscape).join(','));
    }
    downloadTextFile('voltbench-scope.csv', rows.join('\n'), 'text/csv;charset=utf-8');
  };

  return (
    <div className="shrink-0 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0e131e]">
      {/* Header ribbon */}
      <div className="no-scrollbar flex h-9 items-center justify-between gap-2 overflow-x-auto border-b border-slate-200/80 px-2.5 sm:gap-3 sm:px-3 dark:border-slate-800/80">
        <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onToggleOpen}
            className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-800 transition-colors hover:text-cyan-600 dark:text-slate-200 dark:hover:text-cyan-400 whitespace-nowrap"
          >
            {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            Oscilloscope
          </button>

          <span className="text-slate-300 dark:text-slate-700">|</span>

          {probedComponents.length === 0 ? (
            <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              <span className="hidden sm:inline">
                Select a component and press <kbd className="font-mono">P</kbd> or click &ldquo;Probe in Oscilloscope&rdquo; to trace live waveforms.
              </span>
              <span className="sm:hidden">No active probes</span>
            </span>
          ) : (
            <div className="flex items-center gap-3.5">
              {probedComponents.map((c) => {
                const st = stats[c.id];
                const col = c.probeColor ?? '#06b6d4';
                return (
                  <div
                    key={c.id}
                    className="flex shrink-0 items-center gap-1.5 text-[11px] whitespace-nowrap"
                  >
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: col }}
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{c.label}</span>
                    {st && (
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatMetric(st.last, channelMode)}
                        <span className="hidden xl:inline">
                          {' '}
                          · pp {formatMetric(st.pp, channelMode)} · rms {formatMetric(st.rms, channelMode)}
                          {st.freqHz !== null ? ` · ${st.freqHz.toFixed(1)}Hz` : ''}
                        </span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveProbe(c.id)}
                      className="text-slate-400 hover:text-rose-500"
                      title={`Remove ${c.label} probe`}
                      aria-label={`Remove ${c.label} probe`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isOpen && (
            <>
              {/* Channel mode: V / I / P */}
              <div className="flex items-center rounded-md bg-slate-100 p-0.5 dark:bg-slate-800/80">
                {(
                  [
                    ['voltage', 'V'],
                    ['current', 'I'],
                    ['power', 'P'],
                  ] as Array<[ScopeChannelMode, string]>
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChannelModeChange(m)}
                    title={`Plot ${m} waveform`}
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                      channelMode === m
                        ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Timebase */}
              <div className="flex items-center rounded-md bg-slate-100 p-0.5 dark:bg-slate-800/80">
                {TIMEBASE_OPTIONS.map((opt) => (
                  <button
                    key={opt.ms}
                    type="button"
                    onClick={() => onTimebaseChange(opt.ms)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                      timebaseMs === opt.ms
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onTogglePause}
                className="inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap"
                title={isPaused ? 'Resume capture' : 'Freeze capture'}
              >
                {isPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                {isPaused ? 'Resume' : 'Hold'}
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={samples.length === 0 || probedComponents.length === 0}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-100 hover:text-cyan-600 disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-400"
                title="Export waveform CSV"
                aria-label="Export waveform CSV"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onClear}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-100 hover:text-rose-500 dark:text-slate-400 dark:hover:bg-slate-800"
                title="Clear traces"
                aria-label="Clear traces"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Waveform plot */}
      {isOpen && (
        <div className="relative h-[126px] w-full px-1.5 py-1 sm:h-[156px] sm:px-2">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            className="h-full w-full cursor-crosshair touch-none"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverX(null)}
            onTouchMove={handleTouchMove}
            onTouchEnd={() => setHoverX(null)}
          >
            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padT + frac * plotH;
              const vLabel = maxV - frac * (maxV - minV);
              return (
                <g key={frac}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={y}
                    y2={y}
                    stroke={isDark ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.1)'}
                    strokeWidth={1}
                    strokeDasharray={frac === 0 || frac === 1 ? undefined : '3 3'}
                  />
                  <text
                    x={padL - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill={isDark ? '#94a3b8' : '#64748b'}
                    fontSize={9.5}
                    fontFamily='"IBM Plex Mono", monospace'
                  >
                    {formatAxisTick(vLabel, channelMode)}
                  </text>
                </g>
              );
            })}

            {/* Zero reference axis if inside range */}
            {minV < 0 && maxV > 0 && (
              <line
                x1={padL}
                x2={width - padR}
                y1={toY(0)}
                y2={toY(0)}
                stroke={isDark ? 'rgba(148,163,184,0.4)' : 'rgba(15,23,42,0.3)'}
                strokeWidth={1}
              />
            )}

            {/* Vertical time grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const x = padL + frac * plotW;
              const tLabel = tStart + frac * (tEnd - tStart);
              return (
                <g key={frac}>
                  <line
                    x1={x}
                    x2={x}
                    y1={padT}
                    y2={height - padB}
                    stroke={isDark ? 'rgba(148,163,184,0.1)' : 'rgba(15,23,42,0.08)'}
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={height - 5}
                    textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                    fill={isDark ? '#64748b' : '#64748b'}
                    fontSize={9.5}
                    fontFamily='"IBM Plex Mono", monospace'
                  >
                    {tLabel.toFixed(2)}s
                  </text>
                </g>
              );
            })}

            {/* Channel traces */}
            {probedComponents.map((c) => {
              if (visibleSamples.length < 2) return null;
              const pts: string[] = [];
              for (const s of visibleSamples) {
                const v = getSampleVal(s, c.id, channelMode);
                if (v === undefined || !Number.isFinite(v)) continue;
                pts.push(`${toX(s.time).toFixed(1)},${toY(v).toFixed(1)}`);
              }
              if (pts.length < 2) return null;
              return (
                <polyline
                  key={c.id}
                  fill="none"
                  stroke={c.probeColor ?? '#06b6d4'}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  points={pts.join(' ')}
                />
              );
            })}

            {/* Hover crosshair */}
            {hoverX !== null && (
              <line
                x1={hoverX}
                x2={hoverX}
                y1={padT}
                y2={height - padB}
                stroke={isDark ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.35)'}
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            )}
          </svg>

          {hoverSample && (
            <div className="pointer-events-none absolute top-2 right-4 flex items-center gap-3 rounded-md border border-slate-300/70 bg-white/95 px-2.5 py-1 text-[11px] font-mono tabular-nums shadow-xs dark:border-slate-700/70 dark:bg-slate-900/95">
              <span className="text-slate-500 dark:text-slate-400">t={hoverSample.time.toFixed(2)}s</span>
              {probedComponents.map((c) => {
                const v = getSampleVal(hoverSample, c.id, channelMode);
                if (v === undefined) return null;
                return (
                  <span key={c.id} style={{ color: c.probeColor ?? '#06b6d4' }}>
                    {c.label}: {formatMetric(v, channelMode)}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
