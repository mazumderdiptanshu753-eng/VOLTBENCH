import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  Copy,
  Crosshair,
  Download,
  FileSpreadsheet,
  LineChart,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { COMPONENT_CATALOG, LED_SPECS } from '../data/catalog';
import { formatCurrent, formatEng, formatPower, formatVoltage } from '../engine/format';
import { getResistorColorBands } from '../engine/netlist';
import type { FaultFix } from '../engine/smart';
import type {
  CircuitComponent,
  LedColor,
  SimulationSnapshot,
  Wire,
} from '../types/circuit';

interface InspectorPanelProps {
  selectedComponent: CircuitComponent | null;
  selectedWire: Wire | null;
  snapshot: SimulationSnapshot | null;
  componentCount: number;
  wireCount: number;
  probedComponents: CircuitComponent[];
  onUpdateComponent: (id: string, patch: Partial<CircuitComponent>) => void;
  onRotateComponent: (id: string) => void;
  onDuplicateComponent: (id: string) => void;
  onDeleteSelected: () => void;
  onToggleProbe: (id: string) => void;
  onResetSimulation: () => void;
  onOpenSaveModal: () => void;
  onOpenReportModal: () => void;
  onOpenAnalysisModal?: () => void;
  onOpenSmartModal?: (tab: 'fix' | 'challenges' | 'blocks') => void;
  onAutoArrange?: () => void;
  fixes?: FaultFix[];
  onApplyFix?: (fix: FaultFix) => void;
  onFocusComponent?: (id: string) => void;
  onExportJson: () => void;
  onImportJson: () => void;
  onClose?: () => void;
}

const PIN_LABELS: Partial<Record<CircuitComponent['type'], string[]>> = {
  npn: ['B', 'C', 'E'],
  pnp: ['B', 'C', 'E'],
  nmos: ['G', 'D', 'S'],
  pmos: ['G', 'D', 'S'],
  scr: ['G', 'A', 'K'],
  opamp: ['IN−', 'IN+', 'OUT'],
  vreg: ['IN', 'GND', 'OUT'],
  spdt: ['COM', 'A', 'B'],
  dpst: ['1A', '1B', '2A', '2B'],
  relay: ['C+', 'C−', 'NO1', 'NO2'],
  transformer: ['P1', 'P2', 'S1', 'S2'],
  hex_display: ['D3', 'D2', 'D1', 'D0'],
  and_gate: ['A', 'B', 'Q'],
  or_gate: ['A', 'B', 'Q'],
  nand_gate: ['A', 'B', 'Q'],
  nor_gate: ['A', 'B', 'Q'],
  xor_gate: ['A', 'B', 'Q'],
  xnor_gate: ['A', 'B', 'Q'],
  d_flipflop: ['D', 'CLK', 'Q'],
  not_gate: ['IN', 'Q'],
  buffer_gate: ['IN', 'Q'],
};

const QUICK_VALUES: Partial<
  Record<CircuitComponent['type'], Array<{ label: string; value: number }>>
> = {
  resistor: [
    { label: '100Ω', value: 100 },
    { label: '220Ω', value: 220 },
    { label: '470Ω', value: 470 },
    { label: '1kΩ', value: 1000 },
    { label: '4.7kΩ', value: 4700 },
    { label: '10kΩ', value: 10000 },
  ],
  capacitor: [
    { label: '1μF', value: 1e-6 },
    { label: '10μF', value: 10e-6 },
    { label: '100μF', value: 100e-6 },
    { label: '470μF', value: 470e-6 },
    { label: '1mF', value: 1000e-6 },
  ],
  electrolytic_cap: [
    { label: '10μF', value: 10e-6 },
    { label: '47μF', value: 47e-6 },
    { label: '100μF', value: 100e-6 },
    { label: '470μF', value: 470e-6 },
    { label: '1mF', value: 1000e-6 },
  ],
  battery: [
    { label: '3.3V', value: 3.3 },
    { label: '5V', value: 5 },
    { label: '9V', value: 9 },
    { label: '12V', value: 12 },
    { label: '24V', value: 24 },
  ],
  vcc: [
    { label: '3.3V', value: 3.3 },
    { label: '5V', value: 5 },
    { label: '9V', value: 9 },
    { label: '12V', value: 12 },
    { label: '24V', value: 24 },
  ],
  vreg: [
    { label: '3.3V', value: 3.3 },
    { label: '5V', value: 5 },
    { label: '9V', value: 9 },
    { label: '12V', value: 12 },
  ],
};

export function InspectorPanel({
  selectedComponent,
  selectedWire,
  snapshot,
  componentCount,
  wireCount,
  probedComponents,
  onUpdateComponent,
  onRotateComponent,
  onDuplicateComponent,
  onDeleteSelected,
  onToggleProbe,
  onResetSimulation,
  onOpenSaveModal,
  onOpenReportModal,
  onOpenAnalysisModal,
  onOpenSmartModal,
  onAutoArrange,
  fixes = [],
  onApplyFix,
  onFocusComponent,
  onExportJson,
  onImportJson,
  onClose,
}: InspectorPanelProps) {
  const meta = selectedComponent ? COMPONENT_CATALOG[selectedComponent.type] : null;
  const reading = selectedComponent ? snapshot?.components[selectedComponent.id] : undefined;

  const activeUnit = useMemo(() => {
    if (!selectedComponent || !meta) return null;
    // Choose best matching unit factor for display
    const val = selectedComponent.value;
    let chosen = meta.units[0];
    for (const u of meta.units) {
      if (val >= u.factor * 0.999) chosen = u;
    }
    return chosen;
  }, [selectedComponent, meta]);

  const displayedPrimary =
    selectedComponent && activeUnit
      ? Number((selectedComponent.value / activeUnit.factor).toPrecision(4))
      : 0;

  return (
    <aside className="lab-scroll flex h-full w-full shrink-0 flex-col overflow-y-auto border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0e131e]">
      {onClose && (
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200 px-4 lg:hidden dark:border-slate-800">
          <span className="text-xs font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Inspector &amp; Multimeter
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {selectedComponent && meta ? (
        <div className="flex flex-col gap-5 p-4">
          {/* Header */}
          <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {meta.category} · {selectedComponent.label}
            </div>
            <h2 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100">
              {meta.name}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {meta.description}
            </p>
          </div>

          {/* Live Multimeter Readout */}
          {selectedComponent.type !== 'ground' && (
            <div className="grid grid-cols-2 gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedComponent.type === 'npn' ? 'Vce Drop' : 'Voltage'}
                </div>
                <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  {formatVoltage(reading?.voltage ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedComponent.type === 'npn' ? 'Collector I' : 'Current'}
                </div>
                <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-cyan-600 dark:text-cyan-400">
                  {formatCurrent(reading?.current ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Power</div>
                <div className="mt-0.5 font-mono text-sm font-medium tabular-nums text-slate-800 dark:text-slate-200">
                  {formatPower(Math.abs(reading?.power ?? 0))}
                </div>
              </div>
              {(selectedComponent.type === 'npn' || selectedComponent.type === 'pnp') && (
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Base I</div>
                  <div className="mt-0.5 font-mono text-sm font-medium tabular-nums text-slate-800 dark:text-slate-200">
                    {formatCurrent(reading?.baseCurrent ?? 0)}
                  </div>
                </div>
              )}
              {selectedComponent.type === 'relay' && (
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Contact</div>
                  <div
                    className={`mt-0.5 text-xs font-semibold ${
                      (reading?.extraNum ?? 0) > 0.5
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {(reading?.extraNum ?? 0) > 0.5 ? 'Energized (Closed)' : 'Idle (Open)'}
                  </div>
                </div>
              )}
              {selectedComponent.type === 'scr' && (
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Gate Latch</div>
                  <div
                    className={`mt-0.5 text-xs font-semibold ${
                      (reading?.extraNum ?? 0) > 0.5
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {(reading?.extraNum ?? 0) > 0.5 ? 'Latched ON' : 'Blocking'}
                  </div>
                </div>
              )}
              {selectedComponent.type === 'hex_display' && (
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Digit</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-cyan-600 dark:text-cyan-400">
                    0x{(reading?.extraNum ?? 0).toString(16).toUpperCase()} ({reading?.extraNum ?? 0})
                  </div>
                </div>
              )}
              {reading && reading.pinVoltages.length > 0 && (
                <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-[11px] font-mono tabular-nums dark:border-slate-800/80">
                  {reading.pinVoltages.map((pv, idx) => {
                    const labels = PIN_LABELS[selectedComponent.type];
                    const name = labels?.[idx] ?? `P${idx + 1}`;
                    return (
                      <span key={idx} className="text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">{name}:</span>{' '}
                        {formatVoltage(pv)}
                      </span>
                    );
                  })}
                </div>
              )}
              {reading?.warning && (() => {
                const isSevere = /short|blown|tripped|exceeds 5v|exceeds.*rating|over-current/i.test(reading.warning) && !/flip led|¼w/i.test(reading.warning);
                return (
                  <div
                    className={`col-span-2 flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-xs ${
                      isSevere
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400'
                        : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{reading.warning}</span>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Editable Label */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Label</label>
            <input
              type="text"
              maxLength={8}
              value={selectedComponent.label}
              onChange={(e) => onUpdateComponent(selectedComponent.id, { label: e.target.value })}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          {/* Interactive Switch / Button / SPDT / DPST / Logic Input State */}
          {(selectedComponent.type === 'switch' ||
            selectedComponent.type === 'button' ||
            selectedComponent.type === 'spdt' ||
            selectedComponent.type === 'dpst' ||
            selectedComponent.type === 'logic_in') && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {selectedComponent.type === 'logic_in'
                  ? 'Logic State'
                  : selectedComponent.type === 'spdt'
                  ? 'Switch Position'
                  : 'Contact State'}
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateComponent(selectedComponent.id, { isClosed: !selectedComponent.isClosed })
                }
                className={`w-full rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
                  selectedComponent.isClosed
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                }`}
              >
                {selectedComponent.type === 'logic_in'
                  ? selectedComponent.isClosed
                    ? 'HIGH · 1 (5V)'
                    : 'LOW · 0 (0V)'
                  : selectedComponent.type === 'spdt'
                  ? selectedComponent.isClosed !== false
                    ? 'Position A (Top Throw)'
                    : 'Position B (Bottom Throw)'
                  : selectedComponent.isClosed
                  ? 'Closed (Conducting)'
                  : 'Open (Disconnected)'}
              </button>
            </div>
          )}

          {(selectedComponent.type === 'fuse' || selectedComponent.type === 'mcb') &&
            selectedComponent.isBlown && (
              <button
                type="button"
                onClick={() => onUpdateComponent(selectedComponent.id, { isBlown: false })}
                className="w-full rounded-md bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
              >
                {selectedComponent.type === 'mcb' ? 'Reset Tripped MCB' : 'Replace Blown Fuse'}
              </button>
            )}

          {/* LED Color Selector */}
          {selectedComponent.type === 'led' && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                LED Color &amp; Forward Voltage
              </span>
              <div className="grid grid-cols-5 gap-1.5">
                {(Object.keys(LED_SPECS) as LedColor[]).map((col) => {
                  const spec = LED_SPECS[col];
                  const active = (selectedComponent.color ?? 'red') === col;
                  return (
                    <button
                      key={col}
                      type="button"
                      onClick={() =>
                        onUpdateComponent(selectedComponent.id, { color: col, value: spec.vf })
                      }
                      title={`${spec.label} (${spec.vf}V)`}
                      className={`flex flex-col items-center gap-1 rounded-md border py-1.5 text-[10px] transition-colors ${
                        active
                          ? 'border-cyan-500 bg-cyan-500/10 text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-slate-700 dark:text-slate-400'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-black/15"
                        style={{ backgroundColor: spec.hex }}
                      />
                      <span>{spec.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                Vf = {LED_SPECS[selectedComponent.color ?? 'red'].vf.toFixed(2)} V
              </div>
            </div>
          )}

          {/* Primary Numeric Value Control */}
          {meta.minValue !== undefined && meta.maxValue !== undefined && activeUnit && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {meta.valueLabel}
                </label>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {formatEng(selectedComponent.value, meta.units[0].label.replace(/^[mkμn]/, '')).num}{' '}
                  {formatEng(selectedComponent.value, meta.units[0].label.replace(/^[mkμn]/, '')).unit}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  step="any"
                  min={0.001}
                  value={displayedPrimary}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    if (Number.isFinite(num) && num > 0) {
                      onUpdateComponent(selectedComponent.id, {
                        value: Math.max(meta.minValue!, Math.min(meta.maxValue!, num * activeUnit.factor)),
                      });
                    }
                  }}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                {meta.units.length > 1 ? (
                  <select
                    value={activeUnit.label}
                    onChange={(e) => {
                      const nextUnit = meta.units.find((u) => u.label === e.target.value);
                      if (!nextUnit) return;
                      onUpdateComponent(selectedComponent.id, {
                        value: Math.max(
                          meta.minValue!,
                          Math.min(meta.maxValue!, displayedPrimary * nextUnit.factor)
                        ),
                      });
                    }}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {meta.units.map((u) => (
                      <option key={u.label} value={u.label}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">
                    {activeUnit.label}
                  </span>
                )}
              </div>
              {selectedComponent.type !== 'resistor' &&
                selectedComponent.type !== 'capacitor' &&
                selectedComponent.type !== 'electrolytic_cap' &&
                selectedComponent.type !== 'potentiometer' && (
                  <input
                    type="range"
                    className="lab-slider w-full"
                    min={meta.minValue}
                    max={selectedComponent.type === 'battery' || selectedComponent.type === 'ac_source' ? 48 : meta.maxValue}
                    step={meta.step ?? 0.1}
                    value={Math.min(
                      selectedComponent.type === 'battery' || selectedComponent.type === 'ac_source' ? 48 : meta.maxValue,
                      selectedComponent.value
                    )}
                    onChange={(e) =>
                      onUpdateComponent(selectedComponent.id, { value: Number(e.target.value) })
                    }
                  />
                )}

              {/* Quick standard value buttons */}
              {QUICK_VALUES[selectedComponent.type] && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {QUICK_VALUES[selectedComponent.type]!.map((preset) => {
                    const active = Math.abs(selectedComponent.value - preset.value) <= preset.value * 0.01;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          onUpdateComponent(selectedComponent.id, { value: preset.value })
                        }
                        className={`rounded border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                          active
                            ? 'border-cyan-500 bg-cyan-500/15 font-semibold text-cyan-700 dark:text-cyan-300'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* EIA 4-band resistor color code graphic */}
              {selectedComponent.type === 'resistor' && (() => {
                const bands = getResistorColorBands(selectedComponent.value);
                return (
                  <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0b0f17]">
                    <div className="mb-1.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      4-Band Color Code (±5%)
                    </div>
                    <div className="flex items-center justify-center">
                      <div className="h-0.5 w-5 bg-slate-400" />
                      <div className="flex h-6 w-28 items-center justify-between rounded-md bg-[#e8cfa6] px-3 shadow-inner ring-1 ring-amber-900/20">
                        {bands.map((b, i) => (
                          <div
                            key={i}
                            title={`${b.name} (${b.role})`}
                            className={`h-full w-2.5 ${i === 3 ? 'ml-3' : ''}`}
                            style={{ backgroundColor: b.hex }}
                          />
                        ))}
                      </div>
                      <div className="h-0.5 w-5 bg-slate-400" />
                    </div>
                    <div className="mt-1.5 flex items-center justify-center gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {bands.map((b, i) => (
                        <span key={i}>{b.name}</span>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Secondary Slider (AC/Square/Tri Freq, Potentiometer Wiper %, LDR Light %, Thermistor °C, Buzzer Pitch) */}
          {meta.secondaryLabel && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {meta.secondaryLabel}
                </label>
                <span className="font-mono text-xs tabular-nums text-cyan-600 dark:text-cyan-400">
                  {selectedComponent.type === 'potentiometer' || selectedComponent.type === 'ldr'
                    ? `${Math.round((selectedComponent.secondary ?? meta.defaultSecondary ?? 0.5) * 100)}%`
                    : selectedComponent.type === 'thermistor'
                    ? `${Math.round(selectedComponent.secondary ?? 25)} °C`
                    : `${(selectedComponent.secondary ?? meta.defaultSecondary ?? 1).toFixed(1)} ${
                        meta.secondaryUnit ?? ''
                      }`}
                </span>
              </div>
              <input
                type="range"
                className="lab-slider w-full"
                min={meta.secondaryMin ?? 1}
                max={meta.secondaryMax ?? 100}
                step={meta.secondaryStep ?? 1}
                value={
                  selectedComponent.type === 'potentiometer' || selectedComponent.type === 'ldr'
                    ? Math.round((selectedComponent.secondary ?? meta.defaultSecondary ?? 0.5) * 100)
                    : selectedComponent.secondary ?? meta.defaultSecondary ?? 1
                }
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateComponent(selectedComponent.id, {
                    secondary:
                      selectedComponent.type === 'potentiometer' ||
                      selectedComponent.type === 'ldr'
                        ? val / 100
                        : val,
                  });
                }}
              />
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            {selectedComponent.type !== 'ground' && (
              <button
                type="button"
                onClick={() => onToggleProbe(selectedComponent.id)}
                className={`flex w-full items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                  selectedComponent.probed
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                {selectedComponent.probed ? 'Probed in Oscilloscope' : 'Probe in Oscilloscope'}
              </button>
            )}

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onRotateComponent(selectedComponent.id)}
                title="Rotate 90° (R)"
                className="flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Rotate
              </button>
              <button
                type="button"
                onClick={() => onDuplicateComponent(selectedComponent.id)}
                title="Duplicate (Ctrl+D)"
                className="flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" />
                Clone
              </button>
              <button
                type="button"
                onClick={onDeleteSelected}
                title="Delete (Del)"
                className="flex items-center justify-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/5 px-2 py-1.5 text-[11px] font-medium text-rose-600 transition-colors hover:bg-rose-500/15 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Del
              </button>
            </div>
          </div>
        </div>
      ) : selectedWire ? (
        <div className="flex flex-col gap-4 p-4">
          <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Connection
            </div>
            <h2 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100">
              Wire Segment
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Node Voltage</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                {formatVoltage(snapshot?.nodeVoltages[`${selectedWire.x1},${selectedWire.y1}`] ?? 0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Wire Current</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-cyan-600 dark:text-cyan-400">
                {formatCurrent(snapshot?.wireCurrents[selectedWire.id] ?? 0)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onDeleteSelected}
            className="flex items-center justify-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/15 dark:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Wire
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4 p-3.5">
          {/* Circuit Summary Card */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#0b0f17]">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Circuit Overview
              </h2>
              <span className="text-[10px] font-medium text-slate-400">Live MNA</span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-slate-200/70 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-[#111827]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Source Power</div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  {formatPower(snapshot?.totalPower ?? 0)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/70 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-[#111827]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Active Nodes</div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {snapshot?.nodeCount ?? 0}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/70 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-[#111827]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Parts</div>
                <div className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {componentCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200/70 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-[#111827]">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Wires</div>
                <div className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {wireCount}
                </div>
              </div>
            </div>
            <p className="mt-2 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
              Tap any part or wire to inspect readings and edit parameters.
            </p>
          </div>

          {/* Alerts / Diagnostics */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-[#111827]/70">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Diagnostics
              </h3>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  snapshot && snapshot.faults.some((f) => f.severity === 'error' || f.severity === 'warning')
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {snapshot && snapshot.faults.some((f) => f.severity === 'error' || f.severity === 'warning')
                  ? 'Attention'
                  : 'Healthy'}
              </span>
            </div>
            {snapshot && snapshot.faults.length > 0 ? (
              <div className="mt-2.5 flex flex-col gap-2">
                {snapshot.faults.map((f) => {
                  const canLocate = Boolean(f.componentId && onFocusComponent);
                  const matchingFix = fixes.find((fx) => fx.faultId === f.id);
                  const cls = `w-full rounded-md border px-2.5 py-2 text-left text-[11px] leading-snug transition-colors ${
                    f.severity === 'error'
                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : f.severity === 'warning'
                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                  }`;
                  return (
                    <div key={f.id} className={cls}>
                      <div>
                        <span className="font-semibold">
                          {f.severity === 'error'
                            ? 'Fault: '
                            : f.severity === 'warning'
                            ? 'Warning: '
                            : 'Note: '}
                        </span>
                        {f.message}
                      </div>
                      {(canLocate || (matchingFix && onApplyFix)) && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {canLocate && (
                            <button
                              type="button"
                              onClick={() => onFocusComponent!(f.componentId!)}
                              className="inline-flex items-center gap-1 rounded bg-white/85 px-2 py-0.5 text-[10px] font-semibold text-slate-700 shadow-xs hover:bg-white dark:bg-slate-900/80 dark:text-slate-200"
                            >
                              <Crosshair className="h-3 w-3" />
                              Locate
                            </button>
                          )}
                          {matchingFix && onApplyFix && (
                            <button
                              type="button"
                              onClick={() => onApplyFix(matchingFix)}
                              className="inline-flex items-center gap-1 rounded bg-cyan-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-xs hover:bg-cyan-500"
                            >
                              <Wrench className="h-3 w-3" />
                              Fix
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-2 text-xs text-emerald-600 dark:text-emerald-400">
                Nominal · No faults detected
              </div>
            )}
          </div>

          {/* Active Scope Probes */}
          {probedComponents.length > 0 && (
            <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Active Probes
              </h3>
              <div className="mt-2 flex flex-col gap-1.5">
                {probedComponents.map((c) => {
                  const r = snapshot?.components[c.id];
                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: c.probeColor ?? '#06b6d4' }}
                        />
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {c.label}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatVoltage(r?.voltage ?? 0)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Organized Quick Actions */}
          <div className="flex flex-col gap-2">
            <h3 className="px-0.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Quick Tools
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              {onOpenSmartModal && (
                <button
                  type="button"
                  onClick={() => onOpenSmartModal(fixes.length > 0 ? 'fix' : 'challenges')}
                  className="flex flex-col items-start gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/8 p-2.5 text-left transition-colors hover:bg-emerald-500/15 dark:border-emerald-500/40 dark:bg-emerald-500/10"
                >
                  <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                    Smart Tools
                  </span>
                </button>
              )}
              {onOpenAnalysisModal && (
                <button
                  type="button"
                  onClick={onOpenAnalysisModal}
                  className="flex flex-col items-start gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/8 p-2.5 text-left transition-colors hover:bg-cyan-500/15 dark:border-cyan-500/40 dark:bg-cyan-500/10"
                >
                  <LineChart className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                  <span className="text-[11px] font-semibold text-cyan-800 dark:text-cyan-300">
                    Analysis
                  </span>
                </button>
              )}
              {onAutoArrange && (
                <button
                  type="button"
                  onClick={onAutoArrange}
                  disabled={componentCount === 0}
                  className="flex flex-col items-start gap-1 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-left transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                >
                  <Wand2 className="h-4 w-4 text-violet-500" />
                  <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                    Auto-Arrange
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onResetSimulation}
                className="flex flex-col items-start gap-1 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-left transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
              >
                <Zap className="h-4 w-4 text-amber-500" />
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                  Reset Fuses
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenReportModal}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-500" />
              Lab Report, BOM Cost &amp; Netlist
            </button>

            <h3 className="mt-1 px-0.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Project File
            </h3>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={onOpenSaveModal}
                className="flex flex-col items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 py-2 text-[10px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Save className="h-3.5 w-3.5 text-cyan-500" />
                Save
              </button>
              <button
                type="button"
                onClick={onExportJson}
                className="flex flex-col items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 py-2 text-[10px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Export
              </button>
              <button
                type="button"
                onClick={onImportJson}
                className="flex flex-col items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 py-2 text-[10px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" />
                Import
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
