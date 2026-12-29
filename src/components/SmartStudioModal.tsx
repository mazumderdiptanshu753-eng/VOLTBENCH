import React, { useMemo, useState } from 'react';
import {
  Blocks,
  CheckCircle2,
  Circle,
  Lightbulb,
  Plus,
  Trash2,
  Trophy,
  Wrench,
  X,
} from 'lucide-react';
import {
  CHALLENGES,
  type FaultFix,
  type SavedBlock,
} from '../engine/smart';
import type { CircuitData, SimulationSnapshot } from '../types/circuit';

interface SmartStudioModalProps {
  initialTab?: 'fix' | 'challenges' | 'blocks';
  circuit: CircuitData;
  snapshot: SimulationSnapshot | null;
  fixes: FaultFix[];
  blocks: SavedBlock[];
  onApplyFix: (fix: FaultFix) => void;
  onApplyAllFixes: () => void;
  onFocusComponent: (id: string) => void;
  onSaveBlock: (name: string) => void;
  onInsertBlock: (block: SavedBlock) => void;
  onDeleteBlock: (id: string) => void;
  onClose: () => void;
}

export function SmartStudioModal({
  initialTab = 'fix',
  circuit,
  snapshot,
  fixes,
  blocks,
  onApplyFix,
  onApplyAllFixes,
  onFocusComponent,
  onSaveBlock,
  onInsertBlock,
  onDeleteBlock,
  onClose,
}: SmartStudioModalProps) {
  const [tab, setTab] = useState<'fix' | 'challenges' | 'blocks'>(initialTab);
  const [blockName, setBlockName] = useState('');
  const [openHintId, setOpenHintId] = useState<string | null>(null);

  const challengeStates = useMemo(
    () =>
      CHALLENGES.map((ch) => {
        const checks = ch.evaluate(circuit, snapshot);
        const passedCount = checks.filter((c) => c.passed).length;
        return {
          def: ch,
          checks,
          passedCount,
          completed: passedCount === checks.length,
        };
      }),
    [circuit, snapshot]
  );

  const completedTotal = challengeStates.filter((c) => c.completed).length;

  const handleCreateBlock = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = blockName.trim();
    if (!trimmed || circuit.components.length === 0) return;
    onSaveBlock(trimmed);
    setBlockName('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2.5 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111827]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-5 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
              Smart Assistant Tools
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
              One-click fault repair, interactive learning challenges, and reusable circuit blocks.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close smart studio"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-3 py-2 sm:px-5 dark:border-slate-800 dark:bg-[#0e131e]">
          <button
            type="button"
            onClick={() => setTab('fix')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'fix'
                ? 'bg-cyan-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            Auto-Fix {fixes.length > 0 ? `(${fixes.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('challenges')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'challenges'
                ? 'bg-cyan-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Trophy className="h-3.5 w-3.5" />
            Challenges ({completedTotal}/{CHALLENGES.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('blocks')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'blocks'
                ? 'bg-cyan-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Blocks className="h-3.5 w-3.5" />
            Blocks ({blocks.length})
          </button>
        </div>

        {/* Content */}
        <div className="lab-scroll flex-1 overflow-y-auto p-4 sm:p-5">
          {/* TAB 1: AUTO-FIX */}
          {tab === 'fix' && (
            <div className="flex flex-col gap-3">
              {fixes.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/5 px-4 py-10 text-center">
                  <CheckCircle2 className="h-8 w-8 text-emerald-500" />
                  <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    No automatic repairs needed
                  </div>
                  <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                    When a fault occurs (reverse LED, LED over-current, overheated ¼W resistor, blown fuse, or direct short), one-click repairs will appear here.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {fixes.length} suggested repair{fixes.length > 1 ? 's' : ''} ready
                    </span>
                    {fixes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyAllFixes();
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        Fix All Issues
                      </button>
                    )}
                  </div>
                  {fixes.map((fix) => (
                    <div
                      key={fix.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 ${
                        fix.severity === 'error'
                          ? 'border-rose-500/35 bg-rose-500/5'
                          : 'border-amber-500/35 bg-amber-500/5'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {fix.title}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                          {fix.detail}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {fix.componentId && (
                          <button
                            type="button"
                            onClick={() => {
                              onFocusComponent(fix.componentId!);
                              onClose();
                            }}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            Locate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onApplyFix(fix)}
                          className="rounded-md bg-cyan-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-cyan-500"
                        >
                          Fix
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {/* TAB 2: INTERACTIVE CHALLENGES */}
          {tab === 'challenges' && (
            <div className="flex flex-col gap-3">
              {challengeStates.map(({ def, checks, passedCount, completed }) => {
                const hintOpen = openHintId === def.id;
                return (
                  <div
                    key={def.id}
                    className={`rounded-lg border p-3.5 transition-colors ${
                      completed
                        ? 'border-emerald-500/50 bg-emerald-500/5'
                        : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-[#0b0f17]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {def.title}
                          </span>
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {def.difficulty}
                          </span>
                          {completed && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" /> Passed
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                          {def.goal}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenHintId(hintOpen ? null : def.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-600 hover:text-amber-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        <Lightbulb className="h-3 w-3 text-amber-500" />
                        Hint
                      </button>
                    </div>

                    {hintOpen && (
                      <div className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                        {def.hint}
                      </div>
                    )}

                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full transition-all ${completed ? 'bg-emerald-500' : 'bg-cyan-500'}`}
                        style={{ width: `${(passedCount / checks.length) * 100}%` }}
                      />
                    </div>

                    <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {checks.map((ck) => (
                        <div key={ck.label} className="flex items-center gap-1.5 text-[11px]">
                          {ck.passed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          ) : (
                            <Circle className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <span className={ck.passed ? 'text-slate-800 dark:text-slate-200' : 'text-slate-500 dark:text-slate-400'}>
                            {ck.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB 3: REUSABLE BLOCKS */}
          {tab === 'blocks' && (
            <div className="flex flex-col gap-4">
              <form onSubmit={handleCreateBlock} className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  placeholder="Save current circuit as reusable block (e.g. LED Stage)..."
                  value={blockName}
                  onChange={(e) => setBlockName(e.target.value)}
                  className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-[#0b0f17] dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!blockName.trim() || circuit.components.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save Block
                </button>
              </form>

              {blocks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 px-4 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  No saved blocks yet. Build a handy subcircuit (like a voltage divider or LED stage), name it above, and stamp copies into any project!
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {blocks.map((blk) => (
                    <div
                      key={blk.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-[#0b0f17]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {blk.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {blk.data.components.length} parts · {blk.data.wires.length} wires
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onInsertBlock(blk);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300"
                        >
                          <Plus className="h-3 w-3" />
                          Insert
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteBlock(blk.id)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500"
                          aria-label={`Delete block ${blk.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
