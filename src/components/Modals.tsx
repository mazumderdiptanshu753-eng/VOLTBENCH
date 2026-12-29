import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FolderOpen, Printer, Save, Trash2, X } from 'lucide-react';
import { CIRCUIT_PRESETS } from '../data/presets';
import {
  buildBomRows,
  buildReadingsRows,
  csvEscape,
  downloadTextFile,
  generateSpiceNetlist,
} from '../engine/netlist';
import { estimateComponentCostUsd, formatCost } from '../engine/smart';
import type {
  CircuitData,
  CircuitPreset,
  SavedCircuit,
  SimulationSnapshot,
} from '../types/circuit';

interface PresetsModalProps {
  onClose: () => void;
  onSelectPreset: (preset: CircuitPreset) => void;
}

export function PresetsModal({ onClose, onSelectPreset }: PresetsModalProps) {
  const [category, setCategory] = useState<string>('All');
  const categories = [
    'All',
    'Basics',
    'Analog & RC',
    'AC & Power',
    'Semiconductors',
    'Digital Logic',
    'Protection & Wiring',
  ];
  const filtered =
    category === 'All'
      ? CIRCUIT_PRESETS
      : CIRCUIT_PRESETS.filter((p) => p.category === category);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111827]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Starter Circuit Presets
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Load any verified schematic to explore and simulate immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Close presets"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-5 py-2.5 dark:border-slate-800">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                category === cat
                  ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="lab-scroll grid grid-cols-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2">
          {filtered.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                onSelectPreset(preset);
                onClose();
              }}
              className="group flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50 p-4 text-left transition-colors hover:border-cyan-500/60 hover:bg-cyan-500/5 dark:border-slate-800 dark:bg-[#0b0f17] dark:hover:border-cyan-500/60"
            >
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {preset.category} · {preset.data.components.length} parts
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-900 group-hover:text-cyan-600 dark:text-slate-100 dark:group-hover:text-cyan-400">
                {preset.name}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {preset.summary}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface SavedModalProps {
  saved: SavedCircuit[];
  onClose: () => void;
  onSaveCurrent: (name: string) => void;
  onLoad: (circuit: SavedCircuit) => void;
  onDelete: (id: string) => void;
}

export function SavedModal({
  saved,
  onClose,
  onSaveCurrent,
  onLoad,
  onDelete,
}: SavedModalProps) {
  const [name, setName] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSaveCurrent(trimmed);
    setName('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111827]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Saved Circuits
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Stored locally in your browser — free with no account required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Close saved circuits"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800"
        >
          <input
            type="text"
            placeholder="Name current circuit (e.g. 5V LED Blinker)..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0b0f17] dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!name.trim()}
            className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 disabled:opacity-40 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            Save
          </button>
        </form>

        <div className="lab-scroll flex-1 overflow-y-auto p-5">
          {saved.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No saved snapshots yet. Enter a name above to save your current design.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {saved.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-[#0b0f17]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {item.data.components.length} parts · {item.data.wires.length} wires ·{' '}
                      {new Date(item.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onLoad(item);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-cyan-500 hover:text-cyan-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:text-cyan-400"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                      aria-label={`Delete ${item.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface GuideModalProps {
  onClose: () => void;
}

export function GuideModal({ onClose }: GuideModalProps) {
  const shortcuts = [
    ['Space', 'Run or pause live simulation'],
    ['S', 'Single-step simulation (when paused)'],
    ['V / Esc', 'Select tool (or cancel wire drawing)'],
    ['W', 'Wire drawing tool (auto 90° routing)'],
    ['Shift', 'Flip horizontal / vertical wire elbow'],
    ['R', 'Rotate selected or placing component 90°'],
    ['Ctrl + D', 'Duplicate selected component'],
    ['P', 'Toggle oscilloscope probe on selection'],
    ['Delete / Backspace', 'Remove selected component or wire'],
    ['Ctrl + Z / Ctrl + Y', 'Undo / Redo edit history'],
    ['Scroll Wheel', 'Zoom smoothly toward cursor'],
    ['Right-Drag / Drag Empty', 'Pan around the schematic canvas'],
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="lab-scroll max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111827]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Quick Guide &amp; Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Close guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          <div className="space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>Build fast:</strong> Drag any part from the left panel onto the grid, or click a part and click the canvas to place it. Click any terminal pin to draw wires instantly.
            </p>
            <p>
              <strong>Interact live:</strong> Click switches directly to flip them on/off, hold push buttons, drag potentiometer sliders, and watch LEDs, lamps, motors, and the oscilloscope react in real time.
            </p>
          </div>

          <div className="mt-5 divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {shortcuts.map(([key, desc]) => (
              <div key={key} className="flex items-center justify-between py-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300">{desc}</span>
                <kbd className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap">
                  {key}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

interface LabReportModalProps {
  circuit: CircuitData;
  snapshot: SimulationSnapshot | null;
  onClose: () => void;
}

export function LabReportModal({ circuit, snapshot, onClose }: LabReportModalProps) {
  const [tab, setTab] = useState<'bom' | 'netlist' | 'readings'>('bom');
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');
  const [copied, setCopied] = useState(false);

  const bomRows = useMemo(() => buildBomRows(circuit.components), [circuit.components]);
  const bomUnitCosts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of circuit.components) {
      if (c.type === 'ground') continue;
      for (const r of bomRows) {
        if (r.labels.includes(c.label)) {
          map.set(r.key, estimateComponentCostUsd(c.type));
        }
      }
    }
    return map;
  }, [circuit.components, bomRows]);
  const bomTotalUsd = useMemo(
    () => bomRows.reduce((sum, r) => sum + (bomUnitCosts.get(r.key) ?? 0) * r.qty, 0),
    [bomRows, bomUnitCosts]
  );
  const netlist = useMemo(() => generateSpiceNetlist(circuit, snapshot), [circuit, snapshot]);
  const readings = useMemo(() => buildReadingsRows(circuit, snapshot), [circuit, snapshot]);

  const handleCopyNetlist = () => {
    navigator.clipboard?.writeText(netlist).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  const handleExportBomCsv = () => {
    const lines = [`Component,Category,Value,Quantity,Est_Unit_${currency},Est_Total_${currency},Designators`];
    for (const r of bomRows) {
      const unitUsd = bomUnitCosts.get(r.key) ?? 0;
      const mult = currency === 'INR' ? 84 : 1;
      lines.push(
        [
          r.name,
          r.category,
          r.valueText,
          r.qty,
          (unitUsd * mult).toFixed(2),
          (unitUsd * r.qty * mult).toFixed(2),
          r.labels.join(' '),
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    downloadTextFile('voltbench-bom.csv', lines.join('\n'), 'text/csv;charset=utf-8');
  };

  const handleExportReadingsCsv = () => {
    const lines = ['Label,Component,Value,Voltage_V,Current_A,Power_W,Warning'];
    for (const r of readings) {
      lines.push(
        [
          r.label,
          r.name,
          r.valueText,
          r.rawV.toFixed(5),
          r.rawI.toFixed(6),
          r.rawP.toFixed(6),
          r.warning,
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    downloadTextFile('voltbench-readings.csv', lines.join('\n'), 'text/csv;charset=utf-8');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111827]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-5 sm:py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Lab Report, BOM &amp; Netlist
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Export parts list, live nodal measurements, and SPICE-style connectivity for reports.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Close lab report"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 sm:px-5 dark:border-slate-800">
          <div className="flex items-center gap-1">
            {(
              [
                ['bom', `BOM (${bomRows.length})`],
                ['readings', `Readings (${readings.length})`],
                ['netlist', 'SPICE Netlist'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === key
                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {tab === 'bom' && (
              <>
                <div className="flex items-center rounded-md bg-slate-100 p-0.5 text-[11px] dark:bg-slate-800">
                  {(['INR', 'USD'] as const).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setCurrency(cur)}
                      className={`rounded px-2 py-0.5 font-medium ${
                        currency === cur
                          ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                          : 'text-slate-500'
                      }`}
                    >
                      {cur === 'INR' ? '₹' : '$'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={handleExportBomCsv}
                  disabled={bomRows.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </>
            )}
            {tab === 'readings' && (
              <button
                type="button"
                onClick={handleExportReadingsCsv}
                disabled={readings.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            )}
            {tab === 'netlist' && (
              <>
                <button
                  type="button"
                  onClick={handleCopyNetlist}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('voltbench-circuit.cir', netlist)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .cir
                </button>
              </>
            )}
          </div>
        </div>

        <div className="lab-scroll flex-1 overflow-auto p-4 sm:p-5">
          {tab === 'bom' && (
            bomRows.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Canvas is empty. Add components to generate a Bill of Materials.
              </div>
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full min-w-[460px] text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="pb-2 pr-3">Component</th>
                    <th className="pb-2 pr-3">Value</th>
                    <th className="pb-2 pr-3 text-right">Qty</th>
                    <th className="pb-2 pr-3 text-right">Est. Cost</th>
                    <th className="pb-2">Designators</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {bomRows.map((row) => {
                    const rowTotalUsd = (bomUnitCosts.get(row.key) ?? 0) * row.qty;
                    return (
                      <tr key={row.key}>
                        <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                          {row.name}
                          <div className="text-[10px] font-normal text-slate-400">{row.category}</div>
                        </td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">{row.valueText}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums font-semibold text-cyan-600 dark:text-cyan-400">{row.qty}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatCost(rowTotalUsd, currency)}</td>
                        <td className="py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">{row.labels.join(', ')}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t border-slate-200 dark:border-slate-700">
                  <tr>
                    <td colSpan={3} className="pt-2.5 text-right text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Estimated Total Parts Cost
                    </td>
                    <td className="pt-2.5 pr-3 text-right font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatCost(bomTotalUsd, currency)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
              </div>
            )
          )}

          {tab === 'readings' && (
            readings.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Canvas is empty. Add components to inspect live readings.
              </div>
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="pb-2 pr-3">Label</th>
                    <th className="pb-2 pr-3">Part</th>
                    <th className="pb-2 pr-3">Value</th>
                    <th className="pb-2 pr-3 text-right">Voltage</th>
                    <th className="pb-2 pr-3 text-right">Current</th>
                    <th className="pb-2 text-right">Power</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {readings.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{r.label}</td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{r.name}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">{r.valueText}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">{r.voltage}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-cyan-600 dark:text-cyan-400">{r.current}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{r.power}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )
          )}

          {tab === 'netlist' && (
            <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-[#0b0f17] dark:text-slate-200">
              {netlist}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
