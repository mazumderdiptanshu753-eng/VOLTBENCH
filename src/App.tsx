import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Eraser,
  Flame,
  LayoutGrid,
  LineChart,
  Maximize2,
  Moon,
  MoreHorizontal,
  MousePointer2,
  Pause,
  Play,
  Redo2,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Spline,
  StepForward,
  Sun,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Circuit3DView } from './components/Circuit3DView';
import { CircuitCanvas, type CircuitCanvasHandle } from './components/CircuitCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { AnalysisModal } from './components/AnalysisModal';
import { GuideModal, LabReportModal, PresetsModal, SavedModal } from './components/Modals';
import { SmartStudioModal } from './components/SmartStudioModal';
import { Oscilloscope } from './components/Oscilloscope';
import { SymbolSvg } from './components/SymbolSvg';
import { WelcomeScreen } from './components/WelcomeScreen';
import { VoltBenchLogo } from './components/VoltBenchLogo';
import {
  COMPONENT_CATALOG,
  PALETTE_CATEGORIES,
  SCOPE_COLORS,
} from './data/catalog';
import { formatPower } from './engine/format';
import { createComponentId, getNextLabel } from './engine/geometry';
import {
  autoArrangeCircuit,
  cleanWireRouting,
  computeFaultFixes,
  createBlockFromCircuit,
  instantiateBlock,
  type FaultFix,
  type SavedBlock,
} from './engine/smart';
import { checkCircuitComplete, SolverState, stepCircuitSimulation } from './engine/solver';
import type {
  CircuitComponent,
  CircuitData,
  CircuitPreset,
  ComponentType,
  CurrentFlowMode,
  Rotation,
  SavedCircuit,
  ScopeChannelMode,
  ScopeSample,
  SimulationSnapshot,
  ToolMode,
  Wire,
} from './types/circuit';

const DRAFT_KEY = 'voltbench_draft_v2';
const SAVED_KEY = 'voltbench_saved_v1';
const BLOCKS_KEY = 'voltbench_blocks_v1';
const THEME_KEY = 'voltbench_theme_v2';

function sanitizeCircuit(data: CircuitData): CircuitData {
  return {
    components: Array.isArray(data?.components)
      ? data.components.filter((c) => Boolean(c && COMPONENT_CATALOG[c.type]))
      : [],
    wires: Array.isArray(data?.wires) ? data.wires : [],
  };
}

function cloneCircuit(data: CircuitData): CircuitData {
  const clean = sanitizeCircuit(data);
  return {
    components: clean.components.map((c) => ({ ...c })),
    wires: clean.wires.map((w) => ({ ...w })),
  };
}

function loadInitialCircuit(): CircuitData {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CircuitData;
      if (Array.isArray(parsed.components) && Array.isArray(parsed.wires)) {
        return sanitizeCircuit(parsed);
      }
    }
  } catch {
    // ignore corrupt localStorage
  }
  return { components: [], wires: [] };
}

function loadSavedCircuits(): SavedCircuit[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && s.data)
      .map((s) => ({ ...s, data: sanitizeCircuit(s.data) }));
  } catch {
    return [];
  }
}

function loadSavedBlocks(): SavedBlock[] {
  try {
    const raw = localStorage.getItem(BLOCKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((b) => b && b.data)
      .map((b) => ({ ...b, data: sanitizeCircuit(b.data) }));
  } catch {
    return [];
  }
}

export default function App() {
  const [circuit, setCircuit] = useState<CircuitData>(loadInitialCircuit);
  const [history, setHistory] = useState<CircuitData[]>([]);
  const [future, setFuture] = useState<CircuitData[]>([]);

  const [isRunning, setIsRunning] = useState<boolean>(
    () => checkCircuitComplete(loadInitialCircuit()).ready
  );
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const [scopeSamples, setScopeSamples] = useState<ScopeSample[]>([]);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [scopePaused, setScopePaused] = useState(false);
  const [scopeChannelMode, setScopeChannelMode] = useState<ScopeChannelMode>('voltage');
  const [timebaseMs, setTimebaseMs] = useState<number>(2500);
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d');

  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [placingType, setPlacingType] = useState<ComponentType | null>(null);
  const [placingRotation, setPlacingRotation] = useState<Rotation>(0);

  const [selectedKind, setSelectedKind] = useState<'component' | 'wire' | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [currentFlow, setCurrentFlow] = useState<CurrentFlowMode>('conventional');
  const [showVoltageColors, setShowVoltageColors] = useState(true);
  const [showThermal, setShowThermal] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  const [isDark, setIsDark] = useState<boolean>(() => {
    const stored = localStorage.getItem(THEME_KEY);
    return stored ? stored === 'dark' : false;
  });

  const [activeModal, setActiveModal] = useState<'presets' | 'saved' | 'guide' | 'report' | 'analysis' | 'smart' | null>(null);
  const [smartTab, setSmartTab] = useState<'fix' | 'challenges' | 'blocks'>('fix');
  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'parts' | 'inspector'>('none');
  const [showWelcome, setShowWelcome] = useState(true);
  const [hideQuickStart, setHideQuickStart] = useState(false);
  const handleWelcomeDone = useCallback(() => setShowWelcome(false), []);
  const [focusTarget, setFocusTarget] = useState<{ id: string; tick: number } | null>(null);
  const [savedCircuits, setSavedCircuits] = useState<SavedCircuit[]>(loadSavedCircuits);
  const [savedBlocks, setSavedBlocks] = useState<SavedBlock[]>(loadSavedBlocks);
  const [toast, setToast] = useState<string | null>(null);

  const canvasRef = useRef<CircuitCanvasHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const solverStateRef = useRef<SolverState>(new SolverState());
  const circuitRef = useRef<CircuitData>(circuit);
  const isRunningRef = useRef(isRunning);
  const simSpeedRef = useRef(simSpeed);
  const scopePausedRef = useRef(scopePaused);
  const lastSampleTimeRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  const circuitStatus = useMemo(() => checkCircuitComplete(circuit), [circuit]);
  const circuitReadyRef = useRef(circuitStatus.ready);
  const circuitReasonRef = useRef(circuitStatus.reason);

  circuitRef.current = circuit;
  isRunningRef.current = isRunning;
  simSpeedRef.current = simSpeed;
  scopePausedRef.current = scopePaused;
  circuitReadyRef.current = circuitStatus.ready;
  circuitReasonRef.current = circuitStatus.reason;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  // Auto-stop simulation whenever the circuit is blank or incomplete
  useEffect(() => {
    if (!circuitStatus.ready && isRunning) {
      setIsRunning(false);
    }
    if (circuit.components.length === 0 && circuit.wires.length === 0) {
      setSnapshot(null);
    }
  }, [circuitStatus.ready, isRunning, circuit.components.length, circuit.wires.length]);

  const handleToggleRun = useCallback(() => {
    if (isRunningRef.current) {
      setIsRunning(false);
      return;
    }
    const status = checkCircuitComplete(circuitRef.current);
    if (!status.ready) {
      setIsRunning(false);
      showToast(status.reason);
      return;
    }
    setIsRunning(true);
  }, [showToast]);

  const handleFocusComponent = useCallback(
    (id: string) => {
      setSelectedKind('component');
      setSelectedId(id);
      setMobileDrawer('none');
      setFocusTarget((prev) => ({ id, tick: (prev?.tick ?? 0) + 1 }));
      window.setTimeout(() => canvasRef.current?.focusComponent(id), 40);
      const comp = circuitRef.current.components.find((c) => c.id === id);
      if (comp) showToast(`Located fault at ${comp.label}`);
    },
    [showToast]
  );

  // Sync Tailwind v4 dark class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
  }, [isDark]);

  // Persist active draft to localStorage
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(circuit));
      } catch {
        // ignore quota errors
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [circuit]);

  // Persist saved circuits
  useEffect(() => {
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(savedCircuits));
    } catch {
      // ignore
    }
  }, [savedCircuits]);

  // Persist reusable blocks
  useEffect(() => {
    try {
      localStorage.setItem(BLOCKS_KEY, JSON.stringify(savedBlocks));
    } catch {
      // ignore
    }
  }, [savedBlocks]);

  const commitChange = useCallback(
    (updater: (prev: CircuitData) => CircuitData, pushUndo = true) => {
      setCircuit((prev) => {
        if (pushUndo) {
          setHistory((h) => [...h.slice(-49), cloneCircuit(prev)]);
          setFuture([]);
        }
        return updater(prev);
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [cloneCircuit(circuitRef.current), ...f.slice(0, 49)]);
      setCircuit(previous);
      return h.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-49), cloneCircuit(circuitRef.current)]);
      setCircuit(next);
      return f.slice(1);
    });
  }, []);

  // Live simulation loop (real-time MNA + Backward Euler sub-stepping)
  useEffect(() => {
    let rafId = 0;
    let lastNow = performance.now();
    let lastUiUpdate = 0;

    // Immediate initial solve only when circuit is complete
    if (checkCircuitComplete(circuitRef.current).ready) {
      const init = stepCircuitSimulation(circuitRef.current, solverStateRef.current, 0.002);
      setSnapshot(init.snapshot);
    } else {
      setSnapshot(null);
    }

    const tick = (now: number) => {
      const elapsed = Math.min(0.04, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (isRunningRef.current && circuitReadyRef.current) {
        const scaledElapsed = elapsed * simSpeedRef.current;
        const substeps = 4;
        const subDt = scaledElapsed / substeps;
        let out = null as ReturnType<typeof stepCircuitSimulation> | null;
        const blownAccumulator = new Set<string>();

        for (let s = 0; s < substeps; s++) {
          out = stepCircuitSimulation(circuitRef.current, solverStateRef.current, subDt);
          for (const fid of out.newlyBlownFuseIds) blownAccumulator.add(fid);
        }

        if (blownAccumulator.size > 0) {
          setCircuit((prev) => ({
            ...prev,
            components: prev.components.map((c) =>
              blownAccumulator.has(c.id) ? { ...c, isBlown: true } : c
            ),
          }));
          showToast('Fuse or MCB tripped due to over-current');
        }

        if (out && now - lastUiUpdate >= 33) {
          lastUiUpdate = now;
          setSnapshot(out.snapshot);

          const sampleInterval = Math.min(0.025, 0.025 * Math.max(0.25, simSpeedRef.current));
          if (!scopePausedRef.current && out.snapshot.time - lastSampleTimeRef.current >= sampleInterval) {
            lastSampleTimeRef.current = out.snapshot.time;
            const values: Record<string, number> = {};
            const currents: Record<string, number> = {};
            const powers: Record<string, number> = {};
            for (const c of circuitRef.current.components) {
              if (c.probed) {
                const r = out.snapshot.components[c.id];
                values[c.id] = r?.voltage ?? 0;
                currents[c.id] = r?.current ?? 0;
                powers[c.id] = Math.abs(r?.power ?? 0);
              }
            }
            if (Object.keys(values).length > 0) {
              setScopeSamples((prev) => {
                const next = [...prev, { time: out!.snapshot.time, values, currents, powers }];
                return next.length > 640 ? next.slice(next.length - 640) : next;
              });
            }
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [showToast]);

  // Also recompute instantly when paused & user edits circuit
  useEffect(() => {
    if (!isRunning) {
      const out = stepCircuitSimulation(circuit, solverStateRef.current, 0.001);
      setSnapshot(out.snapshot);
    }
  }, [circuit, isRunning]);

  // Optional Web Audio tone for energized buzzer components
  useEffect(() => {
    if (!soundEnabled || !isRunning || !snapshot) {
      if (gainRef.current && audioCtxRef.current) {
        gainRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.02);
      }
      return;
    }

    const activeBuzzer = circuit.components.find(
      (c) =>
        (c.type === 'buzzer' && Math.abs(snapshot.components[c.id]?.current ?? 0) > 0.005) ||
        (c.type === 'speaker' && Math.abs(snapshot.components[c.id]?.current ?? 0) > 0.02)
    );

    if (!activeBuzzer) {
      if (gainRef.current && audioCtxRef.current) {
        gainRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.02);
      }
      return;
    }

    try {
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        gain.gain.value = 0;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        audioCtxRef.current = ctx;
        oscRef.current = osc;
        gainRef.current = gain;
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      const freq =
        activeBuzzer.type === 'speaker'
          ? 440
          : Math.max(200, Math.min(2600, activeBuzzer.secondary ?? 880));
      oscRef.current!.frequency.setTargetAtTime(freq, audioCtxRef.current.currentTime, 0.015);
      gainRef.current!.gain.setTargetAtTime(0.06, audioCtxRef.current.currentTime, 0.02);
    } catch {
      // ignore Web Audio blocks
    }
  }, [soundEnabled, isRunning, snapshot, circuit.components]);

  useEffect(() => {
    return () => {
      try {
        oscRef.current?.stop();
        audioCtxRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  // Component handlers
  const handlePlaceComponent = useCallback(
    (type: ComponentType, x: number, y: number, rotation: Rotation) => {
      const meta = COMPONENT_CATALOG[type];
      const newComp: CircuitComponent = {
        id: createComponentId(),
        type,
        label: getNextLabel(type, circuitRef.current.components),
        x,
        y,
        rotation,
        value: meta.defaultValue,
        secondary: meta.defaultSecondary,
        isClosed: type === 'spdt' ? true : false,
        isBlown: false,
        color: type === 'led' ? 'red' : undefined,
      };
      commitChange((prev) => ({
        ...prev,
        components: [...prev.components, newComp],
      }));
      setSelectedKind('component');
      setSelectedId(newComp.id);
    },
    [commitChange]
  );

  const handleDropPaletteComponent = useCallback(
    (type: ComponentType, x: number, y: number) => {
      handlePlaceComponent(type, x, y, placingRotation);
      setToolMode('select');
      setPlacingType(null);
    },
    [handlePlaceComponent, placingRotation]
  );

  const handleMoveComponent = useCallback((id: string, x: number, y: number, commit = false) => {
    if (commit) {
      setHistory((h) => [...h.slice(-49), cloneCircuit(circuitRef.current)]);
      setFuture([]);
    }
    setCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) => (c.id === id ? { ...c, x, y } : c)),
    }));
  }, []);

  const handleAddWires = useCallback(
    (newWires: Wire[]) => {
      commitChange((prev) => ({
        ...prev,
        wires: [...prev.wires, ...newWires],
      }));
    },
    [commitChange]
  );

  const handleDeleteElement = useCallback(
    (kind: 'component' | 'wire', id: string) => {
      commitChange((prev) => ({
        components: kind === 'component' ? prev.components.filter((c) => c.id !== id) : prev.components,
        wires: kind === 'wire' ? prev.wires.filter((w) => w.id !== id) : prev.wires,
      }));
      if (selectedId === id) {
        setSelectedId(null);
        setSelectedKind(null);
      }
    },
    [commitChange, selectedId]
  );

  const handleUpdateComponent = useCallback((id: string, patch: Partial<CircuitComponent>) => {
    setCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  }, []);

  const handleRotateComponent = useCallback(
    (id: string) => {
      commitChange((prev) => ({
        ...prev,
        components: prev.components.map((c) =>
          c.id === id ? { ...c, rotation: ((c.rotation + 90) % 360) as Rotation } : c
        ),
      }));
    },
    [commitChange]
  );

  const handleDuplicateComponent = useCallback(
    (id: string) => {
      const source = circuitRef.current.components.find((c) => c.id === id);
      if (!source) return;
      const clone: CircuitComponent = {
        ...source,
        id: createComponentId(),
        label: getNextLabel(source.type, circuitRef.current.components),
        x: source.x + 40,
        y: source.y + 40,
        isBlown: false,
        probed: false,
      };
      commitChange((prev) => ({
        ...prev,
        components: [...prev.components, clone],
      }));
      setSelectedKind('component');
      setSelectedId(clone.id);
      showToast(`Duplicated ${source.label} → ${clone.label}`);
    },
    [commitChange, showToast]
  );

  const handleStepOnce = useCallback(() => {
    setIsRunning(false);
    const status = checkCircuitComplete(circuitRef.current);
    if (!status.ready) {
      showToast(status.reason);
      return;
    }
    const stepDt = 0.02 * Math.max(0.25, simSpeedRef.current);
    const out = stepCircuitSimulation(circuitRef.current, solverStateRef.current, stepDt);
    setSnapshot(out.snapshot);
    if (out.newlyBlownFuseIds.length > 0) {
      setCircuit((prev) => ({
        ...prev,
        components: prev.components.map((c) =>
          out.newlyBlownFuseIds.includes(c.id) ? { ...c, isBlown: true } : c
        ),
      }));
      showToast('Fuse or MCB tripped due to over-current');
    }
    const values: Record<string, number> = {};
    const currents: Record<string, number> = {};
    const powers: Record<string, number> = {};
    for (const c of circuitRef.current.components) {
      if (c.probed) {
        const r = out.snapshot.components[c.id];
        values[c.id] = r?.voltage ?? 0;
        currents[c.id] = r?.current ?? 0;
        powers[c.id] = Math.abs(r?.power ?? 0);
      }
    }
    if (Object.keys(values).length > 0) {
      setScopeSamples((prev) => {
        const next = [...prev, { time: out.snapshot.time, values, currents, powers }];
        return next.length > 640 ? next.slice(next.length - 640) : next;
      });
    }
  }, [showToast]);

  const handleToggleSwitch = useCallback((id: string) => {
    setCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.id === id ? { ...c, isClosed: !c.isClosed } : c
      ),
    }));
  }, []);

  const handleSetButton = useCallback((id: string, pressed: boolean) => {
    setCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.id === id ? { ...c, isClosed: pressed } : c
      ),
    }));
  }, []);

  const handleResetFuse = useCallback((id: string) => {
    setCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.id === id ? { ...c, isBlown: false } : c
      ),
    }));
    showToast('Fuse / MCB reset');
  }, [showToast]);

  const handleToggleProbe = useCallback((id: string) => {
    setCircuit((prev) => {
      const usedColors = new Set(
        prev.components.filter((c) => c.probed && c.probeColor).map((c) => c.probeColor!)
      );
      const nextColor = SCOPE_COLORS.find((col) => !usedColors.has(col)) ?? SCOPE_COLORS[0];
      return {
        ...prev,
        components: prev.components.map((c) =>
          c.id === id
            ? {
                ...c,
                probed: !c.probed,
                probeColor: c.probeColor ?? nextColor,
              }
            : c
        ),
      };
    });
    setScopeOpen(true);
  }, []);

  const handleResetSimulation = useCallback(() => {
    solverStateRef.current.reset();
    lastSampleTimeRef.current = 0;
    setScopeSamples([]);
    setCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) => (c.isBlown ? { ...c, isBlown: false } : c)),
    }));
    if (checkCircuitComplete(circuitRef.current).ready) {
      const out = stepCircuitSimulation(circuitRef.current, solverStateRef.current, 0.002);
      setSnapshot(out.snapshot);
    } else {
      setSnapshot(null);
      setIsRunning(false);
    }
    showToast('Simulation reset');
  }, [showToast]);

  const handleLoadPreset = useCallback(
    (preset: CircuitPreset) => {
      setHistory((h) => [...h.slice(-49), cloneCircuit(circuitRef.current)]);
      setFuture([]);
      solverStateRef.current.reset();
      lastSampleTimeRef.current = 0;
      setScopeSamples([]);
      setTimebaseMs(preset.timebaseMs ?? 2500);
      setCircuit(cloneCircuit(preset.data));
      setSelectedId(null);
      setSelectedKind(null);
      setToolMode('select');
      setPlacingType(null);
      setIsRunning(true);
      window.setTimeout(() => canvasRef.current?.fitToView(), 60);
      showToast(`Loaded "${preset.name}"`);
    },
    [showToast]
  );

  const handleSaveSnapshot = useCallback(
    (name: string) => {
      const entry: SavedCircuit = {
        id: `sav_${Date.now().toString(36)}`,
        name,
        updatedAt: Date.now(),
        data: cloneCircuit(circuitRef.current),
      };
      setSavedCircuits((prev) => [entry, ...prev]);
      showToast(`Saved "${name}"`);
    },
    [showToast]
  );

  const handleLoadSaved = useCallback(
    (saved: SavedCircuit) => {
      setHistory((h) => [...h.slice(-49), cloneCircuit(circuitRef.current)]);
      setFuture([]);
      solverStateRef.current.reset();
      lastSampleTimeRef.current = 0;
      setScopeSamples([]);
      setCircuit(cloneCircuit(saved.data));
      setSelectedId(null);
      setSelectedKind(null);
      setIsRunning(checkCircuitComplete(saved.data).ready);
      window.setTimeout(() => canvasRef.current?.fitToView(), 60);
      showToast(`Opened "${saved.name}"`);
    },
    [showToast]
  );

  const handleDeleteSaved = useCallback((id: string) => {
    setSavedCircuits((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleExportJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(circuitRef.current, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'voltbench-circuit.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported circuit JSON');
  }, [showToast]);

  const handleImportJson = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const onFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as CircuitData;
        if (Array.isArray(parsed.components) && Array.isArray(parsed.wires)) {
          const clean = sanitizeCircuit(parsed);
          setHistory((h) => [...h.slice(-49), cloneCircuit(circuitRef.current)]);
          setFuture([]);
          solverStateRef.current.reset();
          lastSampleTimeRef.current = 0;
          setScopeSamples([]);
          setCircuit(clean);
          setIsRunning(checkCircuitComplete(clean).ready);
          setSelectedId(null);
          setSelectedKind(null);
          window.setTimeout(() => canvasRef.current?.fitToView(), 60);
          showToast('Circuit imported');
        } else {
          showToast('Invalid circuit file');
        }
      } catch {
        showToast('Could not read JSON file');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleClearCanvas = useCallback(() => {
    if (circuitRef.current.components.length === 0 && circuitRef.current.wires.length === 0) return;
    commitChange(() => ({ components: [], wires: [] }));
    solverStateRef.current.reset();
    lastSampleTimeRef.current = 0;
    setScopeSamples([]);
    setSnapshot(null);
    setIsRunning(false);
    setSelectedId(null);
    setSelectedKind(null);
    showToast('Canvas cleared');
  }, [commitChange, showToast]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        if (selectedKind === 'component' && selectedId) {
          e.preventDefault();
          handleDuplicateComponent(selectedId);
        }
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleToggleRun();
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'v' || e.key === 'Escape') {
        setToolMode('select');
        setPlacingType(null);
      } else if (key === 'w') {
        setToolMode('wire');
        setPlacingType(null);
      } else if (key === 's') {
        e.preventDefault();
        handleStepOnce();
      } else if (key === 'p' && selectedKind === 'component' && selectedId) {
        handleToggleProbe(selectedId);
      } else if (key === 'r') {
        if (toolMode === 'place') {
          setPlacingRotation((rot) => ((rot + 90) % 360) as Rotation);
        } else if (selectedKind === 'component' && selectedId) {
          handleRotateComponent(selectedId);
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedKind && selectedId) {
        e.preventDefault();
        handleDeleteElement(selectedKind, selectedId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleRotateComponent,
    handleDuplicateComponent,
    handleDeleteElement,
    handleStepOnce,
    handleToggleProbe,
    handleToggleRun,
    toolMode,
    selectedKind,
    selectedId,
  ]);

  const selectedComponent = useMemo(
    () =>
      selectedKind === 'component'
        ? circuit.components.find((c) => c.id === selectedId) ?? null
        : null,
    [circuit.components, selectedKind, selectedId]
  );

  const selectedWire = useMemo(
    () =>
      selectedKind === 'wire'
        ? circuit.wires.find((w) => w.id === selectedId) ?? null
        : null,
    [circuit.wires, selectedKind, selectedId]
  );

  const probedComponents = useMemo(
    () => circuit.components.filter((c) => c.probed && c.type !== 'ground'),
    [circuit.components]
  );

  const filteredPaletteByCategory = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    return PALETTE_CATEGORIES.map((category) => ({
      category,
      items: Object.values(COMPONENT_CATALOG).filter(
        (m) =>
          m.category === category &&
          (!q ||
            m.name.toLowerCase().includes(q) ||
            m.shortName.toLowerCase().includes(q) ||
            m.type.toLowerCase().includes(q))
      ),
    })).filter((group) => group.items.length > 0);
  }, [paletteQuery]);

  const alertFaults = useMemo(
    () => snapshot?.faults.filter((f) => f.severity === 'error' || f.severity === 'warning') ?? [],
    [snapshot]
  );
  const hasErrorFault = alertFaults.some((f) => f.severity === 'error');
  const faultFixes = useMemo(() => computeFaultFixes(circuit, snapshot), [circuit, snapshot]);

  const handleApplyFix = useCallback(
    (fix: FaultFix) => {
      commitChange((prev) => fix.apply(prev));
      showToast(`Applied fix: ${fix.title}`);
    },
    [commitChange, showToast]
  );

  const handleApplyAllFixes = useCallback(() => {
    if (faultFixes.length === 0) return;
    commitChange((prev) => {
      let next = prev;
      for (const fx of faultFixes) next = fx.apply(next);
      return next;
    });
    showToast(`Applied ${faultFixes.length} auto-repair${faultFixes.length > 1 ? 's' : ''}`);
  }, [faultFixes, commitChange, showToast]);

  const handleAutoArrange = useCallback(() => {
    if (circuitRef.current.components.length === 0) return;
    commitChange((prev) => autoArrangeCircuit(prev));
    window.setTimeout(() => canvasRef.current?.fitToView(), 60);
    showToast('Circuit auto-arranged cleanly');
  }, [commitChange, showToast]);

  const handleCleanWires = useCallback(() => {
    if (circuitRef.current.wires.length === 0) return;
    commitChange((prev) => cleanWireRouting(prev));
    showToast('Wires cleaned to 90° orthogonal paths');
  }, [commitChange, showToast]);

  const handleSaveBlock = useCallback(
    (name: string) => {
      const blk = createBlockFromCircuit(name, circuitRef.current);
      if (!blk) return;
      setSavedBlocks((prev) => [blk, ...prev]);
      showToast(`Saved block "${blk.name}"`);
    },
    [showToast]
  );

  const handleInsertBlock = useCallback(
    (block: SavedBlock) => {
      commitChange((prev) => instantiateBlock(block, prev));
      window.setTimeout(() => canvasRef.current?.fitToView(), 60);
      showToast(`Inserted block "${block.name}"`);
    },
    [commitChange, showToast]
  );

  const handleDeleteBlock = useCallback((id: string) => {
    setSavedBlocks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const openSmartStudio = useCallback((tab: 'fix' | 'challenges' | 'blocks') => {
    setSmartTab(tab);
    setActiveModal('smart');
    setMobileDrawer('none');
    setDisplayMenuOpen(false);
  }, []);

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0b0f17] dark:text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={onFileSelected}
      />

      {/* Clean Organized Top Bar */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-slate-200/90 bg-white px-3 sm:gap-4 sm:px-5 dark:border-slate-800 dark:bg-[#0d121d]">
        {/* Brand Zone */}
        <button
          type="button"
          onClick={() => {
            setActiveModal(null);
            setMobileDrawer('none');
          }}
          className="flex shrink-0 items-center gap-2 whitespace-nowrap"
        >
          <VoltBenchLogo size={30} />
          <span className="font-display text-[15px] font-semibold tracking-tight text-slate-900 sm:text-base dark:text-white">
            VoltBench
          </span>
        </button>

        {/* Centered Segmented Navigation */}
        <nav className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg bg-slate-100/90 p-1 text-[11px] font-medium text-slate-600 sm:text-xs dark:bg-slate-800/80 dark:text-slate-300">
          {(
            [
              ['workbench', 'Workbench', activeModal === null, () => { setActiveModal(null); setMobileDrawer('none'); }],
              ['presets', 'Presets', activeModal === 'presets', () => setActiveModal('presets')],
              ['saved', 'Saved', activeModal === 'saved', () => setActiveModal('saved')],
              ['challenges', 'Challenges', activeModal === 'smart' && smartTab === 'challenges', () => openSmartStudio('challenges')],
              ['report', 'BOM & Report', activeModal === 'report', () => setActiveModal('report')],
              ['guide', 'Guide', activeModal === 'guide', () => setActiveModal('guide')],
            ] as const
          ).map(([key, label, isActive, onClick]) => (
            <button
              key={key}
              type="button"
              onClick={onClick}
              className={`shrink-0 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors sm:px-3 ${
                key === 'workbench' || key === 'report' ? 'hidden md:inline-flex' : 'inline-flex'
              } ${
                isActive
                  ? 'bg-white font-semibold text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                  : 'hover:bg-white/60 hover:text-slate-900 dark:hover:bg-slate-700/60 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Right Primary Controls */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {snapshot && circuit.components.length > 0 && (
            <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 md:flex dark:border-slate-700 dark:bg-slate-900">
              <span
                title="Total active source power"
                className="font-mono text-[11px] font-semibold tabular-nums text-amber-700 dark:text-amber-400"
              >
                {formatPower(snapshot.totalPower)}
              </span>
              {alertFaults.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const firstCompId = alertFaults.find((f) => f.componentId)?.componentId;
                    if (firstCompId) {
                      handleFocusComponent(firstCompId);
                    } else {
                      setSelectedId(null);
                      setSelectedKind(null);
                      setMobileDrawer('inspector');
                    }
                  }}
                  title="Jump to fault location"
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                    hasErrorFault
                      ? 'bg-rose-500/15 text-rose-700 hover:bg-rose-500/25 dark:text-rose-300'
                      : 'bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-300'
                  }`}
                >
                  <AlertTriangle className="h-3 w-3" />
                  {alertFaults.length}
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle theme"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={handleToggleRun}
            aria-disabled={!circuitStatus.ready && !isRunning}
            title={
              isRunning
                ? 'Pause simulation (Space)'
                : circuitStatus.ready
                ? 'Run simulation (Space)'
                : circuitStatus.reason
            }
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold text-white shadow-xs transition-colors sm:px-4 sm:text-xs whitespace-nowrap ${
              isRunning
                ? 'bg-amber-600 hover:bg-amber-500'
                : circuitStatus.ready
                ? 'bg-cyan-600 hover:bg-cyan-500'
                : 'cursor-not-allowed bg-slate-400 hover:bg-slate-400 dark:bg-slate-700 dark:hover:bg-slate-700'
            }`}
          >
            {isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isRunning ? 'Pause' : 'Run'}
          </button>
        </div>
      </header>

      {/* Main Split Console (Mobile slide-over drawers + Desktop docked sidebars) */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Mobile Backdrop */}
        {mobileDrawer !== 'none' && (
          <button
            type="button"
            aria-label="Close side panel"
            onClick={() => setMobileDrawer('none')}
            className="fixed inset-0 z-30 bg-slate-950/45 lg:hidden"
          />
        )}

        {/* Left Component Palette */}
        <aside
          className={`${
            mobileDrawer === 'parts'
              ? 'fixed inset-y-0 left-0 z-40 flex w-[min(86vw,296px)] shadow-2xl'
              : 'hidden'
          } h-full shrink-0 flex-col border-r border-slate-200/90 bg-white lg:static lg:z-auto lg:flex lg:w-[244px] lg:shadow-none dark:border-slate-800 dark:bg-[#0d121d]`}
        >
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-200/80 px-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Parts Library
              </span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {Object.keys(COMPONENT_CATALOG).length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileDrawer('none')}
              aria-label="Close components"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="border-b border-slate-200/80 p-3 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Find resistor, LED, gate..."
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0b0f17] dark:text-slate-100 dark:focus:bg-[#0b0f17]"
              />
              {paletteQuery && (
                <button
                  type="button"
                  onClick={() => setPaletteQuery('')}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            {!paletteQuery.trim() && (
              <div className="mt-2 flex items-center justify-between px-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                <span>Tap or drag onto board</span>
                <button
                  type="button"
                  onClick={() => {
                    const allCollapsed = PALETTE_CATEGORIES.every((c) => collapsedCategories[c]);
                    if (allCollapsed) {
                      setCollapsedCategories({});
                    } else {
                      const next: Record<string, boolean> = {};
                      for (const c of PALETTE_CATEGORIES) next[c] = true;
                      setCollapsedCategories(next);
                    }
                  }}
                  className="font-semibold text-cyan-600 hover:text-cyan-500 dark:text-cyan-400"
                >
                  {PALETTE_CATEGORIES.every((c) => collapsedCategories[c])
                    ? 'Expand all'
                    : 'Collapse all'}
                </button>
              </div>
            )}
          </div>

          <div className="lab-scroll flex-1 overflow-y-auto px-2.5 py-2.5">
            {filteredPaletteByCategory.length === 0 ? (
              <div className="px-2 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No matching components
              </div>
            ) : (
              filteredPaletteByCategory.map((group) => {
                const isSearching = paletteQuery.trim().length > 0;
                const isCollapsed = !isSearching && Boolean(collapsedCategories[group.category]);
                return (
                  <div key={group.category} className="mb-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedCategories((prev) => ({
                          ...prev,
                          [group.category]: !prev[group.category],
                        }))
                      }
                      className="flex w-full items-center justify-between rounded-md px-1.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800/60"
                    >
                      <span className="flex items-center gap-1.5">
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                        )}
                        {group.category}
                      </span>
                      <span className="font-mono text-[10px] font-normal tabular-nums text-slate-400">
                        {group.items.length}
                      </span>
                    </button>
                    {!isCollapsed && (
                      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                        {group.items.map((item) => {
                          const active = toolMode === 'place' && placingType === item.type;
                          return (
                            <button
                              key={item.type}
                              type="button"
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData('application/voltbench-component', item.type);
                              }}
                              onClick={() => {
                                if (active) {
                                  setToolMode('select');
                                  setPlacingType(null);
                                } else {
                                  setToolMode('place');
                                  setPlacingType(item.type);
                                  setSelectedId(null);
                                  setSelectedKind(null);
                                  setMobileDrawer('none');
                                }
                              }}
                              title={item.description}
                              className={`flex flex-col items-center gap-1 rounded-lg border px-1.5 py-2 text-center transition-all ${
                                active
                                  ? 'border-cyan-500 bg-cyan-500/12 text-cyan-800 shadow-xs ring-1 ring-cyan-500/30 dark:text-cyan-300'
                                  : 'border-slate-200/75 bg-slate-50/60 text-slate-700 hover:border-cyan-400/70 hover:bg-white hover:shadow-xs dark:border-slate-800 dark:bg-[#0b0f17]/80 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800/80'
                              }`}
                            >
                              <SymbolSvg type={item.type} className="h-5 w-9" />
                              <span className="w-full truncate text-[10px] font-medium">
                                {item.shortName}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Center Viewport (Toolbar + Canvas + Oscilloscope) */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Clean, Airy Canvas Workspace Toolbar */}
          <div className="no-scrollbar flex h-11 shrink-0 items-center justify-between gap-3 overflow-x-auto border-b border-slate-200/90 bg-slate-50/90 px-3 dark:border-slate-800 dark:bg-[#0b0f17]">
            {/* Left tools */}
            <div className="flex shrink-0 items-center gap-1.5">
              {/* 3D / 2D View Switch */}
              <div className="flex items-center rounded-md bg-slate-200/80 p-0.5 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode('3d')}
                  title="3D Physical Workbench View"
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    viewMode === '3d'
                      ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Box className="h-3.5 w-3.5" />
                  3D Lab
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('2d')}
                  title="2D Schematic Drafting View"
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    viewMode === '2d'
                      ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  2D
                </button>
              </div>

              <span className="mx-0.5 h-4 w-px bg-slate-300 dark:bg-slate-700" />

              <div className="flex items-center rounded-md bg-slate-200/70 p-0.5 dark:bg-slate-800/80">
                <button
                  type="button"
                  onClick={() => {
                    setToolMode('select');
                    setPlacingType(null);
                  }}
                  title="Select & Move (V)"
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    toolMode === 'select'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                  Select
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolMode('wire');
                    setPlacingType(null);
                  }}
                  title="Draw Wire (W) — works in 3D Lab & 2D"
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    toolMode === 'wire'
                      ? 'bg-white text-cyan-700 shadow-xs dark:bg-slate-700 dark:text-cyan-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Spline className="h-3.5 w-3.5" />
                  Wire
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolMode('delete');
                    setPlacingType(null);
                  }}
                  title="Eraser Tool"
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    toolMode === 'delete'
                      ? 'bg-white text-rose-600 shadow-xs dark:bg-slate-700 dark:text-rose-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Erase
                </button>
              </div>

              <span className="mx-1 h-4 w-px bg-slate-300 dark:bg-slate-700" />

              <button
                type="button"
                onClick={() => {
                  if (toolMode === 'place') {
                    setPlacingRotation((rot) => ((rot + 90) % 360) as Rotation);
                  } else if (selectedKind === 'component' && selectedId) {
                    handleRotateComponent(selectedId);
                  }
                }}
                disabled={toolMode !== 'place' && selectedKind !== 'component'}
                title="Rotate 90° (R)"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors hover:bg-slate-200 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={history.length === 0}
                title="Undo (Ctrl+Z)"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors hover:bg-slate-200 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={future.length === 0}
                title="Redo (Ctrl+Y)"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors hover:bg-slate-200 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClearCanvas}
                title="Clear Canvas"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-600 transition-colors hover:bg-rose-500/10 hover:text-rose-500 dark:text-slate-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>

              <span className="mx-0.5 hidden h-4 w-px bg-slate-300 sm:inline-block dark:bg-slate-700" />
              <button
                type="button"
                onClick={() => setShowThermal((t) => !t)}
                title="Toggle live Thermal / Power Heatmap (2D & 3D)"
                className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  showThermal
                    ? 'bg-orange-500/15 text-orange-700 ring-1 ring-orange-500/40 dark:text-orange-300'
                    : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Thermal</span>
              </button>
              <button
                type="button"
                onClick={handleAutoArrange}
                disabled={circuit.components.length === 0}
                title="Auto-arrange schematic layout & clean wires"
                className="inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium text-slate-600 whitespace-nowrap transition-colors hover:bg-slate-200 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Wand2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Arrange</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('analysis')}
                title="Engineering Analysis Studio (DC Sweep, AC Bode, Transient, Compare/Tolerance, Node Matrix, MATLAB .m)"
                className="inline-flex h-7 items-center gap-1 rounded border border-cyan-500/35 bg-cyan-500/10 px-2 text-[11px] font-semibold text-cyan-800 transition-colors hover:bg-cyan-500/20 dark:border-cyan-500/40 dark:text-cyan-300 whitespace-nowrap"
              >
                <LineChart className="h-3.5 w-3.5" />
                Analysis
              </button>
              <button
                type="button"
                onClick={() => openSmartStudio(faultFixes.length > 0 ? 'fix' : 'challenges')}
                title="Smart Assistant (Auto-Fix, Learning Challenges, Reusable Blocks)"
                className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  faultFixes.length > 0
                    ? 'border-rose-500/45 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300'
                    : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Smart</span>
                {faultFixes.length > 0 && (
                  <span className="ml-0.5 rounded bg-rose-600 px-1 font-mono text-[10px] text-white">
                    {faultFixes.length}
                  </span>
                )}
              </button>
            </div>

            {/* Right visual & view controls */}
            <div className="flex shrink-0 items-center gap-1.5">
              {/* Clean Display & More Options Dropdown (keeps EVERY option accessible) */}
              <button
                type="button"
                onClick={() => setDisplayMenuOpen((o) => !o)}
                title="Display, simulation & view options"
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  displayMenuOpen
                    ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                    : 'border-slate-300/80 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Options</span>
              </button>
            </div>
          </div>

          {/* Popover Menu rendered cleanly below toolbar (outside overflow-x-auto) */}
          {displayMenuOpen && (
            <div className="relative z-40">
              <div
                className="fixed inset-0"
                onClick={() => setDisplayMenuOpen(false)}
              />
              <div className="absolute top-1 right-2.5 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-xl sm:right-3 dark:border-slate-700 dark:bg-[#111827]">
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  <span>Display &amp; Sim Options</span>
                  <button
                    type="button"
                    onClick={() => setDisplayMenuOpen(false)}
                    className="rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Current Flow */}
                <div className="mb-2.5">
                  <div className="mb-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Current Flow Direction
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-0.5 text-[11px] dark:bg-slate-800">
                    {(
                      [
                        ['conventional', 'Conv I'],
                        ['electron', 'e⁻'],
                        ['off', 'Off'],
                      ] as Array<[CurrentFlowMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setCurrentFlow(mode)}
                        className={`rounded py-1 font-medium transition-colors ${
                          currentFlow === mode
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Toggles */}
                <div className="mb-2.5 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowVoltageColors((v) => !v)}
                    className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                      showVoltageColors
                        ? 'border-cyan-500/40 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Voltage Colors
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowThermal((t) => !t)}
                    className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                      showThermal
                        ? 'border-orange-500/40 bg-orange-500/12 text-orange-700 dark:text-orange-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Thermal Map
                  </button>
                </div>

                {/* Sim speed & Step */}
                <div className="mb-2.5 flex items-center gap-1.5">
                  <select
                    value={simSpeed}
                    onChange={(e) => setSimSpeed(Number(e.target.value))}
                    aria-label="Simulation speed"
                    className="h-8 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <option value={0.1}>Speed 0.1×</option>
                    <option value={0.25}>Speed 0.25×</option>
                    <option value={0.5}>Speed 0.5×</option>
                    <option value={1}>Speed 1×</option>
                    <option value={2}>Speed 2×</option>
                    <option value={4}>Speed 4×</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      handleStepOnce();
                      setDisplayMenuOpen(false);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <StepForward className="h-3.5 w-3.5" />
                    Step
                  </button>
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((s) => !s)}
                    title={soundEnabled ? 'Mute buzzer sound' : 'Enable buzzer sound'}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${
                      soundEnabled
                        ? 'border-cyan-500/40 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300'
                        : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {/* Zoom Controls */}
                <div className="mb-2.5 flex items-center justify-between gap-1 rounded-md border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
                    className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-800"
                    title="Zoom Out"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
                    className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-slate-200 dark:hover:bg-slate-800"
                    title="Zoom In"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      canvasRef.current?.fitToView();
                      setDisplayMenuOpen(false);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium hover:bg-slate-200 dark:hover:bg-slate-800"
                    title="Fit Circuit to View"
                  >
                    <Maximize2 className="h-3 w-3" />
                    Fit
                  </button>
                </div>

                {/* Quick Utility Actions */}
                <div className="grid grid-cols-2 gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      handleCleanWires();
                      setDisplayMenuOpen(false);
                    }}
                    className="rounded-md border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Clean Wires
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      canvasRef.current?.exportPng();
                      setDisplayMenuOpen(false);
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Camera className="h-3 w-3" />
                    Export PNG
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Interactive 3D Lab / 2D Schematic Canvas */}
          <main className="relative min-h-0 flex-1 overflow-hidden">
            {viewMode === '3d' ? (
              showWelcome ? (
                <div className="h-full w-full bg-[#f4f1ea] dark:bg-[#0b0f17]" />
              ) : (
                <Circuit3DView
                components={circuit.components}
                wires={circuit.wires}
                snapshot={snapshot}
                selectedId={selectedId}
                toolMode={toolMode}
                placingType={placingType}
                placingRotation={placingRotation}
                currentFlow={currentFlow}
                showVoltageColors={showVoltageColors}
                showThermal={showThermal}
                isDark={isDark}
                isRunning={isRunning}
                onSelect={(kind, id) => {
                  setSelectedKind(kind);
                  setSelectedId(id);
                }}
                onPlaceComponent={handlePlaceComponent}
                onAddWires={handleAddWires}
                onDeleteElement={handleDeleteElement}
                onToggleSwitch={handleToggleSwitch}
                onResetFuse={handleResetFuse}
                focusTarget={focusTarget}
              />
              )
            ) : (
              <CircuitCanvas
                ref={canvasRef}
                components={circuit.components}
                wires={circuit.wires}
                snapshot={snapshot}
                selectedId={selectedId}
                selectedKind={selectedKind}
                toolMode={toolMode}
                placingType={placingType}
                placingRotation={placingRotation}
                currentFlow={currentFlow}
                showVoltageColors={showVoltageColors}
                showThermal={showThermal}
                showLabels={true}
                isDark={isDark}
                isRunning={isRunning}
                zoom={zoom}
                onZoomChange={setZoom}
                onSelect={(kind, id) => {
                  setSelectedKind(kind);
                  setSelectedId(id);
                }}
                onPlaceComponent={handlePlaceComponent}
                onMoveComponent={handleMoveComponent}
                onAddWires={handleAddWires}
                onDeleteElement={handleDeleteElement}
                onToggleSwitch={handleToggleSwitch}
                onSetButton={handleSetButton}
                onResetFuse={handleResetFuse}
                onDropPaletteComponent={handleDropPaletteComponent}
              />
            )}

            {circuit.components.length === 0 &&
              circuit.wires.length === 0 &&
              toolMode !== 'place' &&
              !hideQuickStart && (
                <div className="absolute top-3 left-1/2 z-10 w-[min(92vw,420px)] -translate-x-1/2 rounded-xl border border-slate-200 bg-white/96 p-3.5 shadow-lg sm:top-4 dark:border-slate-700 dark:bg-slate-900/96">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Ready to build your circuit
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        1. Pick a part · 2. Wire pins (W) · 3. Press Run
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setHideQuickStart(true)}
                      aria-label="Hide quick start card"
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActiveModal('presets')}
                      className="rounded-md bg-cyan-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-cyan-500"
                    >
                      Load a Preset
                    </button>
                    <button
                      type="button"
                      onClick={() => openSmartStudio('challenges')}
                      className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                    >
                      Start Challenge
                    </button>
                    {savedBlocks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openSmartStudio('blocks')}
                        className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                      >
                        Insert Block
                      </button>
                    )}
                  </div>
                </div>
              )}

            {toast && (
              <div className="pointer-events-none absolute top-3 left-1/2 z-20 max-w-[90vw] -translate-x-1/2 truncate rounded-md border border-cyan-500/40 bg-slate-900/95 px-3.5 py-1.5 text-xs font-medium text-slate-100 shadow-lg dark:bg-slate-800">
                {toast}
              </div>
            )}
          </main>

          {/* Bottom Oscilloscope Tray */}
          <Oscilloscope
            samples={scopeSamples}
            probedComponents={probedComponents}
            timebaseMs={timebaseMs}
            onTimebaseChange={setTimebaseMs}
            channelMode={scopeChannelMode}
            onChannelModeChange={setScopeChannelMode}
            isPaused={scopePaused}
            onTogglePause={() => setScopePaused((p) => !p)}
            onClear={() => setScopeSamples([])}
            onRemoveProbe={handleToggleProbe}
            isOpen={scopeOpen}
            onToggleOpen={() => setScopeOpen((o) => !o)}
            isDark={isDark}
          />
        </div>

        {/* Right Parameter Inspector & Multimeter */}
        <div
          className={`${
            mobileDrawer === 'inspector'
              ? 'fixed inset-y-0 right-0 z-40 flex w-[min(88vw,310px)] shadow-2xl'
              : 'hidden'
          } h-full shrink-0 lg:static lg:z-auto lg:flex lg:w-[268px] lg:shadow-none`}
        >
          <InspectorPanel
            selectedComponent={selectedComponent}
            selectedWire={selectedWire}
            snapshot={snapshot}
            componentCount={circuit.components.length}
            wireCount={circuit.wires.length}
            probedComponents={probedComponents}
            onUpdateComponent={handleUpdateComponent}
            onRotateComponent={handleRotateComponent}
            onDuplicateComponent={handleDuplicateComponent}
            onDeleteSelected={() => {
              if (selectedKind && selectedId) handleDeleteElement(selectedKind, selectedId);
            }}
            onToggleProbe={handleToggleProbe}
            onResetSimulation={handleResetSimulation}
            onOpenSaveModal={() => {
              setMobileDrawer('none');
              setActiveModal('saved');
            }}
            onOpenReportModal={() => {
              setMobileDrawer('none');
              setActiveModal('report');
            }}
            onOpenAnalysisModal={() => {
              setMobileDrawer('none');
              setActiveModal('analysis');
            }}
            onOpenSmartModal={openSmartStudio}
            onAutoArrange={handleAutoArrange}
            fixes={faultFixes}
            onApplyFix={handleApplyFix}
            onFocusComponent={handleFocusComponent}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
            onClose={() => setMobileDrawer('none')}
          />
        </div>
      </div>

      {/* Mobile Bottom Thumb Dock */}
      <nav
        aria-label="Mobile workbench tools"
        className="grid shrink-0 grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden dark:border-slate-800 dark:bg-[#0e131e]"
      >
        <button
          type="button"
          onClick={() => setMobileDrawer((d) => (d === 'parts' ? 'none' : 'parts'))}
          className={`flex h-13 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            mobileDrawer === 'parts'
              ? 'text-cyan-700 dark:text-cyan-400'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
          Parts
        </button>
        <button
          type="button"
          onClick={() => {
            setToolMode('select');
            setPlacingType(null);
            setMobileDrawer('none');
          }}
          className={`flex h-13 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            toolMode === 'select' && mobileDrawer === 'none'
              ? 'text-cyan-700 dark:text-cyan-400'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <MousePointer2 className="h-4 w-4" />
          Select
        </button>
        <button
          type="button"
          onClick={() => {
            setToolMode('wire');
            setPlacingType(null);
            setMobileDrawer('none');
          }}
          className={`flex h-13 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            toolMode === 'wire' && mobileDrawer === 'none'
              ? 'text-cyan-700 dark:text-cyan-400'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Spline className="h-4 w-4" />
          Wire
        </button>
        <button
          type="button"
          onClick={() => {
            setScopeOpen((o) => !o);
            setMobileDrawer('none');
          }}
          className={`flex h-13 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            scopeOpen
              ? 'text-cyan-700 dark:text-cyan-400'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Activity className="h-4 w-4" />
          Scope
        </button>
        <button
          type="button"
          onClick={() => setMobileDrawer((d) => (d === 'inspector' ? 'none' : 'inspector'))}
          className={`relative flex h-13 flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            mobileDrawer === 'inspector'
              ? 'text-cyan-700 dark:text-cyan-400'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <span className="relative">
            <SlidersHorizontal className="h-4 w-4" />
            {(alertFaults.length > 0 || selectedId) && (
              <span
                className={`absolute -top-0.5 -right-1.5 h-2 w-2 rounded-full ${
                  hasErrorFault
                    ? 'bg-rose-500'
                    : alertFaults.length > 0
                    ? 'bg-amber-500'
                    : 'bg-cyan-500'
                }`}
              />
            )}
          </span>
          Inspect
        </button>
      </nav>

      {/* Modals */}
      {activeModal === 'presets' && (
        <PresetsModal
          onClose={() => setActiveModal(null)}
          onSelectPreset={handleLoadPreset}
        />
      )}
      {activeModal === 'saved' && (
        <SavedModal
          saved={savedCircuits}
          onClose={() => setActiveModal(null)}
          onSaveCurrent={handleSaveSnapshot}
          onLoad={handleLoadSaved}
          onDelete={handleDeleteSaved}
        />
      )}
      {activeModal === 'report' && (
        <LabReportModal
          circuit={circuit}
          snapshot={snapshot}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal === 'analysis' && (
        <AnalysisModal
          circuit={circuit}
          snapshot={snapshot}
          isDark={isDark}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal === 'smart' && (
        <SmartStudioModal
          initialTab={smartTab}
          circuit={circuit}
          snapshot={snapshot}
          fixes={faultFixes}
          blocks={savedBlocks}
          onApplyFix={handleApplyFix}
          onApplyAllFixes={handleApplyAllFixes}
          onFocusComponent={handleFocusComponent}
          onSaveBlock={handleSaveBlock}
          onInsertBlock={handleInsertBlock}
          onDeleteBlock={handleDeleteBlock}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal === 'guide' && <GuideModal onClose={() => setActiveModal(null)} />}
      {showWelcome && <WelcomeScreen isDark={isDark} onDone={handleWelcomeDone} />}
    </div>
  );
}
