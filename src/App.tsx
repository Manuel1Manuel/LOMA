import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Maximize2,
  Minimize2,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Square,
  StepForward,
  X,
} from 'lucide-react';
import {
  type Bit,
  type ComponentId,
  type CpuState,
  type LogEntry,
  REGISTER_NAMES,
  type SignalFilter,
} from './cpu/types.ts';
import {
  createInitialCpuState,
  decodeMnemonic,
  evaluateSignals,
  stepFallingEdge,
  stepRisingEdge,
  toBin,
} from './cpu/engine.ts';
import { INSTRUCTION_PRESETS } from './cpu/data.ts';
import { SchematicSvg } from './components/SchematicSvg.tsx';
import { InspectorPanel } from './components/InspectorPanel.tsx';
import { RamListPanel } from './components/RamListPanel.tsx';
import { ExplanationView } from './components/ExplanationView.tsx';
import { OpcodesAndPartsView } from './components/OpcodesAndPartsView.tsx';
import { SimulatorView } from './components/SimulatorView.tsx';

type ViewTab = 'schematic' | 'explanation' | 'opcodes' | 'simulator';

interface ExecutedEntry {
  pc: number;
  byte: number;
  mnemonic: string;
}

const formatBin8Spaced = (byte: number) => {
  const b = toBin(byte, 8);
  return `${b.slice(0, 4)} ${b.slice(4)}`;
};

const FILTER_OPTIONS: { id: SignalFilter; label: string }[] = [
  { id: 'all', label: 'Alle Kabel' },
  { id: 'bus', label: 'Datenbus' },
  { id: 'io', label: 'Input/Output' },
  { id: 'alu', label: 'ALU & Z' },
  { id: 'const', label: 'Konstante' },
  { id: 'control', label: 'Erkenner' },
  { id: 'jump', label: 'Jump & PC' },
  { id: 'mem', label: 'RAM & ADR' },
  { id: 'clock', label: 'Takt & Flags' },
];

const BIT_META = [
  { label: 'B1', group: 'In', cls: 'text-indigo-700 border-indigo-200 bg-indigo-50/70' },
  { label: 'B2', group: 'In', cls: 'text-indigo-700 border-indigo-200 bg-indigo-50/70' },
  { label: 'B3', group: 'In/C8', cls: 'text-indigo-700 border-indigo-200 bg-indigo-50/70' },
  { label: 'B4', group: 'EI', cls: 'text-emerald-700 border-emerald-200 bg-emerald-50/70' },
  { label: 'B5', group: 'EO', cls: 'text-amber-700 border-amber-200 bg-amber-50/70' },
  { label: 'B6', group: 'Out/C4', cls: 'text-rose-700 border-rose-200 bg-rose-50/70' },
  { label: 'B7', group: 'Out/C2', cls: 'text-rose-700 border-rose-200 bg-rose-50/70' },
  { label: 'B8', group: 'Out/C1', cls: 'text-rose-700 border-rose-200 bg-rose-50/70' },
];

const MAX_STEPS_PER_SECOND = 275000;
const LOG_MAX_STEPS = Math.log10(MAX_STEPS_PER_SECOND);

function sliderToSteps(sliderVal: number): number {
  const clamped = Math.min(1000, Math.max(0, sliderVal));
  if (clamped <= 0) return 1;
  if (clamped >= 1000) return MAX_STEPS_PER_SECOND;
  const raw = Math.pow(10, (clamped / 1000) * LOG_MAX_STEPS); // 1 .. 275.000 logarithmisch
  if (raw <= 20) return Math.round(raw);
  if (raw <= 100) return Math.round(raw / 5) * 5;
  if (raw <= 1000) return Math.round(raw / 25) * 25;
  if (raw <= 10000) return Math.round(raw / 100) * 100;
  if (raw <= 100000) return Math.round(raw / 1000) * 1000;
  return Math.min(MAX_STEPS_PER_SECOND, Math.round(raw / 5000) * 5000);
}

function stepsToSlider(steps: number): number {
  const clamped = Math.min(MAX_STEPS_PER_SECOND, Math.max(1, steps));
  return Math.round((Math.log10(clamped) / LOG_MAX_STEPS) * 1000);
}

export default function App() {
  const [lightMode, setLightMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [stepsPerSecond, setStepsPerSecond] = useState(10);
  const [tab, setTab] = useState<ViewTab>('schematic');
  const [sidePanel, setSidePanel] = useState<'ram' | 'info'>('ram');
  const [cpu, setCpu] = useState<CpuState>(() => createInitialCpuState());
  const [filter, setFilter] = useState<SignalFilter>('all');
  const [selectedId, setSelectedId] = useState<ComponentId | null>(null);
  const [edgeFlashKey, setEdgeFlashKey] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [resetViewKey, setResetViewKey] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [lastExecuted, setLastExecuted] = useState<ExecutedEntry | null>(null);
  const [lastEdgeBanner, setLastEdgeBanner] = useState<string | null>(null);

  const cpuRef = useRef<CpuState>(cpu);
  const nativeFsActiveRef = useRef(false);
  useEffect(() => {
    cpuRef.current = cpu;
  }, [cpu]);

  const signals = useMemo(() => evaluateSignals(cpu), [cpu]);

  // HALT stoppt auch den Auto-Takt
  useEffect(() => {
    if (signals.haltHit === 1) setIsPlaying(false);
  }, [signals.haltHit, isPlaying]);

  // Predict the real next step (respecting 2-byte Jump Next, JMP H, and 2-cycle LOAD/STORE)
  const nextStepPreview = useMemo(() => {
    const isNextAddrByte = signals.jmpNextHit_n === 0;
    const isNextLoad2 = signals.loadHit === 1;
    const isNextStore2 = signals.storeHit === 1;
    const nextPc =
      signals.pcLoad_n === 0
        ? signals.busValue & 0xff
        : signals.pcCountEn === 0
        ? cpu.pc
        : (cpu.pc + (signals.haltHit === 1 ? 0 : 1)) & 0xff;
    const nextByte = cpu.ram[nextPc] ?? 0;
    return {
      pc: nextPc,
      byte: nextByte,
      mnemonic: isNextAddrByte
        ? `ADDR ${nextByte} (${signals.jmpCondY === 1 ? 'Sprung!' : 'überspr.'})`
        : isNextLoad2
        ? `LOAD Takt 2 (RAM[${cpu.adrReg}] → Z)`
        : isNextStore2
        ? `STORE Takt 2 (Z → RAM[${cpu.adrReg}])`
        : decodeMnemonic(nextByte, cpu.regs[6]).mnemonic,
      isJump: signals.pcLoad_n === 0 || (isNextAddrByte && signals.jmpCondY === 1),
    };
  }, [cpu.pc, cpu.adrReg, cpu.ram, cpu.regs, signals.pcLoad_n, signals.pcCountEn, signals.busValue, signals.jmpNextHit_n, signals.jmpCondY, signals.haltHit, signals.loadHit, signals.storeHit]);

  const executeRisingEdge = useCallback((current: CpuState) => {
    const res = stepRisingEdge(current);
    setCpu(res.nextState);
    setEdgeFlashKey((k) => k + 1);
    setLastEdgeBanner(res.onEdge);
    setLastExecuted({
      pc: current.pc,
      byte: res.signalsBefore.instruction,
      mnemonic: res.signalsBefore.mnemonic,
    });
    setLog((prev) => [
      {
        tick: res.nextState.tickCount,
        pcBefore: current.pc,
        pcAfter: res.nextState.pc,
        instruction: res.signalsBefore.instruction,
        mnemonic: res.signalsBefore.mnemonic,
        beforeEdge: res.beforeEdge,
        onEdge: res.onEdge,
      },
      ...prev.slice(0, 49),
    ]);
  }, []);

  // Auto-clock loop: execute all due clock phases in real time (up to 275,000 steps/s),
  // throttling React re-renders at high speeds so schematic SVG painting never drops steps.
  useEffect(() => {
    if (!isPlaying) return;

    let frameId = 0;
    let lastTime = performance.now();
    let lastUiCommit = lastTime;
    let phaseAccumulator = 0;
    const phasesPerSecond = stepsPerSecond * 2;
    const uiIntervalMs = stepsPerSecond >= 50000 ? 100 : stepsPerSecond >= 250 ? 50 : 0;
    const workBudgetMs = stepsPerSecond >= 50000 ? 14 : 12;
    const maxPhasesPerFrame = Math.max(1000, Math.ceil(phasesPerSecond * 0.12));

    let pendingBanner: string | null = null;
    let pendingExecuted: ExecutedEntry | null = null;
    let pendingEdgeCount = 0;
    let pendingEntries: LogEntry[] = [];
    let dirtyUi = false;

    const commitUi = (current: CpuState, now: number) => {
      if (dirtyUi) {
        setCpu(current);
        dirtyUi = false;
      }
      if (pendingEdgeCount > 0) {
        if (stepsPerSecond <= 200) {
          setEdgeFlashKey((value) => value + pendingEdgeCount);
        }
        setLastEdgeBanner(pendingBanner);
        setLastExecuted(pendingExecuted);
        if (pendingEntries.length > 0) {
          const reversed = pendingEntries.reverse();
          setLog((previous) => [...reversed, ...previous].slice(0, 50));
          pendingEntries = [];
        }
        pendingEdgeCount = 0;
      }
      lastUiCommit = now;
    };

    const frame = (now: number) => {
      // Clamp elapsed to 100 ms so returning from a background tab doesn't stall the UI.
      const elapsed = Math.min(100, Math.max(0, now - lastTime));
      lastTime = now;
      phaseAccumulator += (elapsed * phasesPerSecond) / 1000;

      let current = cpuRef.current;
      let hitHalt = false;
      let phases = Math.min(maxPhasesPerFrame, Math.floor(phaseAccumulator));
      phaseAccumulator -= phases;

      // Guard against runaway frames on slower devices while preserving target wall-clock rate.
      const workDeadline = performance.now() + workBudgetMs;

      while (phases > 0) {
        if (current.clock === 1) {
          current = stepFallingEdge(current);
        } else {
          const res = stepRisingEdge(current);
          pendingBanner = res.onEdge;
          pendingExecuted = {
            pc: current.pc,
            byte: res.signalsBefore.instruction,
            mnemonic: res.signalsBefore.mnemonic,
          };
          if (phases <= 100 || pendingEntries.length < 50) {
            pendingEntries.push({
              tick: res.nextState.tickCount,
              pcBefore: current.pc,
              pcAfter: res.nextState.pc,
              instruction: res.signalsBefore.instruction,
              mnemonic: res.signalsBefore.mnemonic,
              beforeEdge: res.beforeEdge,
              onEdge: res.onEdge,
            });
            if (pendingEntries.length > 50) {
              pendingEntries.shift();
            }
          }
          current = res.nextState;
          pendingEdgeCount += 1;

          if (res.signalsBefore.haltHit === 1) {
            hitHalt = true;
            dirtyUi = true;
            break;
          }
        }
        dirtyUi = true;
        phases -= 1;

        if ((pendingEdgeCount & 255) === 0 && performance.now() >= workDeadline) {
          // Put remaining phases back so we keep exact step count across frames.
          phaseAccumulator = Math.min(maxPhasesPerFrame, phaseAccumulator + phases);
          break;
        }
      }

      cpuRef.current = current;

      if (hitHalt || uiIntervalMs === 0 || now - lastUiCommit >= uiIntervalMs) {
        commitUi(current, now);
      }

      if (hitHalt) {
        setIsPlaying(false);
        return;
      }

      frameId = window.requestAnimationFrame(frame);
    };

    frameId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(frameId);
      commitUi(cpuRef.current, performance.now());
    };
  }, [isPlaying, stepsPerSecond]);

  const handleRisingEdge = useCallback(() => {
    setIsPlaying(false);
    executeRisingEdge(cpuRef.current);
  }, [executeRisingEdge]);

  const handleWeiter = useCallback(() => {
    setIsPlaying(false);
    const nextState = stepRisingEdge({ ...cpuRef.current, clock: 0 }, true).nextState;
    cpuRef.current = nextState;
    setCpu(nextState);
  }, []);

  const handleResetView = useCallback(() => {
    setZoom(1);
    setResetViewKey((k) => k + 1);
  }, []);

  const enterFullscreen = useCallback(() => {
    setIsFullscreen(true);
    setResetViewKey((k) => k + 1);
    setZoom(1);
    const el = document.documentElement;
    if (el.requestFullscreen) {
      el.requestFullscreen()
        .then(() => {
          nativeFsActiveRef.current = true;
        })
        .catch(() => {
          // Safe fallback: CSS fixed 100dvh fullscreen still works inside iframes and iPadOS Safari
          nativeFsActiveRef.current = false;
        });
    }
  }, []);

  const exitFullscreen = useCallback(() => {
    setIsFullscreen(false);
    if (document.fullscreenElement && document.exitFullscreen) {
      nativeFsActiveRef.current = false;
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && nativeFsActiveRef.current) {
        nativeFsActiveRef.current = false;
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Global keyboard shortcuts: Enter triggers next rising edge, Escape exits fullscreen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      const isEditable =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        exitFullscreen();
        return;
      }

      if (e.key === 'Enter' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditable) {
        if (lightMode || isFullscreen || tab === 'schematic' || tab === 'simulator') {
          e.preventDefault();
          handleRisingEdge();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, lightMode, tab, exitFullscreen, handleRisingEdge]);

  const handleTogglePlay = () => {
    setIsPlaying((p) => !p);
  };

  const speedControl = (
    <label className="flex w-40 sm:w-52 flex-col gap-0.5 px-2 shrink-0">
      <span className="flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-600 whitespace-nowrap">
        <span>Tempo</span>
        <span className="font-mono tabular-nums">{stepsPerSecond.toLocaleString('de-DE')} Schritte/s</span>
      </span>
      <input
        type="range"
        min={0}
        max={1000}
        step={1}
        value={stepsToSlider(stepsPerSecond)}
        onChange={(event) => setStepsPerSecond(sliderToSteps(Number(event.target.value)))}
        aria-label="Ausführungsgeschwindigkeit in Schritten pro Sekunde"
        className="w-full h-2 accent-teal-700 cursor-pointer"
      />
    </label>
  );

  const handleToggleClock = () => {
    setIsPlaying(false);
    if (cpu.clock === 0) {
      executeRisingEdge(cpu);
    } else {
      setCpu((prev) => stepFallingEdge(prev));
    }
  };

  const handleToggleBit = (bitIndex0To7: number) => {
    setIsPlaying(false);
    const mask = 1 << (7 - bitIndex0To7);
    const nextByte = signals.instruction ^ mask;
    setCpu((prev) => ({
      ...prev,
      clock: 0,
      manualByte: nextByte,
    }));
    setLastEdgeBanner(null);
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = INSTRUCTION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setIsPlaying(false);
    setCpu((prev) => {
      const nextRegs = [...prev.regs] as CpuState['regs'];
      if (preset.suggestedRegs) {
        for (const [k, v] of Object.entries(preset.suggestedRegs)) {
          const idx = REGISTER_NAMES.indexOf(k as (typeof REGISTER_NAMES)[number]);
          if (idx >= 0 && typeof v === 'number') {
            nextRegs[idx] = v;
          }
        }
      }
      return {
        ...prev,
        regs: nextRegs,
        carryFlag: preset.suggestedCarry ?? prev.carryFlag,
        zeroFlag: preset.suggestedZero ?? prev.zeroFlag,
        clock: 0,
        manualByte: preset.byte,
      };
    });
    setLastEdgeBanner(null);
  };

  // Resets all phase flip-flops (Power-On Reset /POR -> /CLR of FF A, J, L, S, S2)
  const handlePowerReset = useCallback(() => {
    setIsPlaying(false);
    setCpu((prev) => ({
      ...prev,
      clock: 0,
      fetchAddr: 0,
      pendingJump: 0,
      loadPhase: 0,
      storePhase: 0,
      storeWrite: 0,
      manualByte: null,
    }));
    setLastEdgeBanner('Power-On Reset (/POR): Alle Phasen-FFs = 0');
  }, []);

  // Resets CPU registers, PC, Z, ADR, OUT, Carry, Zero, phase FFs, and Clock to 0 while keeping the user's RAM program.
  const handleResetAll = () => {
    setIsPlaying(false);
    setCpu((prev) => ({
      ...prev,
      pc: 0,
      regs: [0, 0, 0, 0, 0, 0, 0, 0],
      adrReg: 0,
      zReg: 0,
      outReg: 0,
      carryFlag: 0,
      zeroFlag: 0,
      clock: 0,
      fetchAddr: 0,
      pendingJump: 0,
      loadPhase: 0,
      storePhase: 0,
      storeWrite: 0,
      manualByte: null,
      tickCount: 0,
    }));
    setLog([]);
    setLastExecuted(null);
    setLastEdgeBanner(null);
  };

  const handleResetFactory = () => {
    setIsPlaying(false);
    setCpu(createInitialCpuState());
    setLog([]);
    setLastExecuted(null);
    setLastEdgeBanner(null);
    setSelectedId(null);
  };

  const handleSetPc = (addr: number) => {
    setIsPlaying(false);
    setCpu((prev) => ({
      ...prev,
      pc: addr & 0xff,
      clock: 0,
      fetchAddr: 0,
      pendingJump: 0,
      loadPhase: 0,
      storePhase: 0,
      storeWrite: 0,
      manualByte: null,
    }));
    setLastEdgeBanner(null);
  };

  const handleUpdateRamByte = (addr: number, byte: number) => {
    setCpu((prev) => {
      const nextRam = [...prev.ram];
      nextRam[addr & 0xff] = byte & 0xff;
      return {
        ...prev,
        ram: nextRam,
        manualByte: null,
      };
    });
    setLastEdgeBanner(null);
  };

  const handleImportRamBytes = (bytes: number[]) => {
    setIsPlaying(false);
    setCpu((prev) => {
      const nextRam = [...prev.ram];
      for (let i = 0; i < Math.min(256, bytes.length); i++) {
        nextRam[i] = bytes[i] & 0xff;
      }
      return {
        ...prev,
        ram: nextRam,
        manualByte: null,
      };
    });
    setLastEdgeBanner(null);
  };

  const handleClearRam = () => {
    setIsPlaying(false);
    setCpu((prev) => ({
      ...prev,
      ram: new Array<number>(256).fill(0),
      pc: 0,
      clock: 0,
      fetchAddr: 0,
      pendingJump: 0,
      loadPhase: 0,
      storePhase: 0,
      storeWrite: 0,
      manualByte: null,
    }));
    setLastExecuted(null);
    setLastEdgeBanner(null);
  };

  const handleLoadProgram = (bytes: number[]) => {
    setIsPlaying(false);
    const nextRam = new Array<number>(256).fill(0);
    for (let i = 0; i < Math.min(256, bytes.length); i++) {
      nextRam[i] = bytes[i] & 0xff;
    }
    setCpu({
      pc: 0,
      regs: [0, 0, 0, 0, 0, 0, 0, 0],
      adrReg: 0,
      zReg: 0,
      outReg: 0,
      carryFlag: 0,
      zeroFlag: 0,
      clock: 0,
      fetchAddr: 0,
      pendingJump: 0,
      loadPhase: 0,
      storePhase: 0,
      storeWrite: 0,
      ram: nextRam,
      manualByte: null,
      tickCount: 0,
    });
    setLog([]);
    setLastExecuted(null);
    setLastEdgeBanner(null);
  };

  const handleUpdateReg = (index: number, value: number) => {
    setCpu((prev) => {
      const nextRegs = [...prev.regs] as CpuState['regs'];
      nextRegs[index] = value & 0xff;
      return { ...prev, regs: nextRegs };
    });
  };

  const toggleCarry = () =>
    setCpu((prev) => ({ ...prev, carryFlag: (prev.carryFlag === 1 ? 0 : 1) as Bit }));
  const toggleZero = () =>
    setCpu((prev) => ({ ...prev, zeroFlag: (prev.zeroFlag === 1 ? 0 : 1) as Bit }));

  // Fullscreen Schematic Mode (iPad-friendly touch pinch/pan + WASD/Arrow + Enter + Prev/Curr/Next instruction bar)
  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-[#F4F6F9] text-[#0F172A] h-dvh w-screen overflow-hidden select-none">
        <header className="bg-white/95 backdrop-blur-sm border-b border-slate-200 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 font-mono text-xs tabular-nums shrink-0">
            <span className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 text-slate-700 font-semibold whitespace-nowrap">
              PC {String(cpu.pc).padStart(3, '0')}
            </span>
            <span
              className={`px-2 py-1 rounded-md border font-semibold whitespace-nowrap ${
                cpu.clock === 1
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              CLK {cpu.clock}
            </span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            {speedControl}
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isPlaying
                  ? 'bg-amber-600 border-amber-600 text-white hover:bg-amber-700'
                  : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Stop' : 'Play'}
            </button>
            <button
              type="button"
              onClick={handleRisingEdge}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <StepForward className="w-3.5 h-3.5" />
              Flanke ↑
            </button>
            <button
              type="button"
              onClick={() => handleSetPc(0)}
              className="min-h-[38px] px-3 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              PC=0
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              aria-label="0-Reset"
              className="inline-flex items-center gap-1 min-h-[38px] px-3 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              0
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z * 0.85).toFixed(3))))}
              aria-label="Verkleinern"
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="hidden sm:inline-block w-12 text-center text-xs font-mono tabular-nums text-slate-600">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(6, Number((z * 1.18).toFixed(3))))}
              aria-label="Vergrößern"
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Einpassen"
              title="Ansicht einpassen"
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={exitFullscreen}
              className="ml-1 inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-semibold rounded-lg border border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Schließen</span>
            </button>
          </div>
        </header>

        {/* Full-viewport interactive Schematic */}
        <div className="flex-1 min-h-0 flex">
          <SchematicSvg
            onWeiter={handleWeiter}
            onPowerReset={handlePowerReset}
            state={cpu}
            signals={signals}
            filter={lightMode ? 'all' : filter}
            selectedId={selectedId}
            onSelect={setSelectedId}
            edgeFlashKey={edgeFlashKey}
            zoom={zoom}
            onZoomChange={setZoom}
            minimal={lightMode}
            fullscreen
            resetSignal={resetViewKey}
          />
        </div>

        {/* Bottom Instruction Strip: Previous · Current · Next */}
        <footer className="bg-white/95 backdrop-blur-sm border-t border-slate-200 px-3 sm:px-5 py-2.5 shrink-0">
          <div className="max-w-[1680px] mx-auto flex flex-col lg:flex-row lg:items-center gap-2.5 lg:gap-4">
            <div className="grid grid-cols-3 gap-2 sm:gap-3 flex-1 min-w-0">
              {/* Vorher */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 sm:px-3.5 py-2 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <span>Vorher</span>
                  <span className="font-mono tabular-nums">
                    {lastExecuted ? String(lastExecuted.pc).padStart(3, '0') : '---'}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-xs sm:text-sm font-semibold tabular-nums text-slate-600 truncate">
                  {lastExecuted ? formatBin8Spaced(lastExecuted.byte) : '---- ----'}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {lastExecuted ? lastExecuted.mnemonic : '—'}
                </div>
              </div>

              {/* Aktuell */}
              <div className="rounded-lg border border-teal-400 bg-teal-50/80 px-2.5 sm:px-3.5 py-2 min-w-0">
                <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-teal-800">
                  <span>Aktuell</span>
                  <span className="font-mono tabular-nums">
                    {String(cpu.pc).padStart(3, '0')}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold tabular-nums text-teal-950 truncate">
                  {formatBin8Spaced(signals.instruction)}
                </div>
                <div className="text-[11px] font-medium text-teal-900 truncate">
                  {signals.mnemonic}
                </div>
              </div>

              {/* Nächster */}
              <div
                className={`rounded-lg border px-2.5 sm:px-3.5 py-2 min-w-0 ${
                  nextStepPreview.isJump
                    ? 'border-rose-300 bg-rose-50/80'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div
                  className={`flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider ${
                    nextStepPreview.isJump ? 'text-rose-800' : 'text-slate-500'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 truncate">
                    Nächster
                    {nextStepPreview.isJump && <ArrowRight className="w-3 h-3 shrink-0" />}
                  </span>
                  <span className="font-mono tabular-nums">
                    {String(nextStepPreview.pc).padStart(3, '0')}
                  </span>
                </div>
                <div
                  className={`mt-0.5 font-mono text-xs sm:text-sm font-semibold tabular-nums truncate ${
                    nextStepPreview.isJump ? 'text-rose-950' : 'text-slate-800'
                  }`}
                >
                  {formatBin8Spaced(nextStepPreview.byte)}
                </div>
                <div
                  className={`text-[11px] truncate ${
                    nextStepPreview.isJump ? 'text-rose-900 font-medium' : 'text-slate-600'
                  }`}
                >
                  {nextStepPreview.mnemonic}
                </div>
              </div>
            </div>

            <div className="hidden lg:flex items-center gap-2 text-[11px] text-slate-500 font-mono whitespace-nowrap shrink-0">
              <span className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700">WASD</span>
              <span className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700">↑↓</span>
              <span className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700">Enter</span>
              <span className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700">Esc</span>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  if (lightMode) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#0F172A]">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-3 sm:px-5 h-12 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 font-mono text-xs tabular-nums shrink-0">
            <span className="font-semibold text-slate-900 whitespace-nowrap">0/1</span>
            <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700 whitespace-nowrap">
              {toBin(cpu.pc, 8)}
            </span>
            <span
              className={`px-2 py-0.5 rounded border font-semibold whitespace-nowrap ${
                cpu.clock === 1
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {cpu.clock}
            </span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            {speedControl}
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isPlaying
                  ? 'bg-amber-600 border-amber-600 text-white hover:bg-amber-700'
                  : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Stop' : 'Play'}
            </button>
            <button
              type="button"
              onClick={handleRisingEdge}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <StepForward className="w-3.5 h-3.5" />
              Flanke ↑
            </button>
            <button
              type="button"
              onClick={() => handleSetPc(0)}
              className="px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              PC=0
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              aria-label="0-Reset"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              0
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z * 0.85).toFixed(3))))}
              aria-label="Verkleinern"
              className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="hidden md:inline-block w-11 text-center text-[11px] font-mono tabular-nums text-slate-600">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(6, Number((z * 1.18).toFixed(3))))}
              aria-label="Vergrößern"
              className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={enterFullscreen}
              className="ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-teal-700 bg-teal-50 text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Vollbild</span>
            </button>
            <button
              type="button"
              onClick={() => setLightMode(false)}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Vollansicht
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1720px] mx-auto px-3 sm:px-4 py-3">
          <div className="grid grid-cols-1 xl:grid-cols-[1fr_296px] gap-3 items-stretch">
            <SchematicSvg
              onWeiter={handleWeiter}
              onPowerReset={handlePowerReset}
              state={cpu}
              signals={signals}
              filter="all"
              selectedId={selectedId}
              onSelect={setSelectedId}
              edgeFlashKey={edgeFlashKey}
              zoom={zoom}
              onZoomChange={setZoom}
              minimal
              resetSignal={resetViewKey}
            />
            <RamListPanel
              ram={cpu.ram}
              pc={cpu.pc}
              minimal
              onUpdateByte={handleUpdateRamByte}
              onImportBytes={handleImportRamBytes}
              onSetPc={handleSetPc}
              onClearRam={handleClearRam}
            />
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4 sm:gap-6">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setTab('schematic');
          }}
          className="font-display text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          8-Bit Schaltplan
        </a>

        <nav className="flex items-center gap-5 sm:gap-7 text-sm font-medium overflow-x-auto no-scrollbar">
          {(
            [
              ['schematic', 'Schaltplan'],
              ['explanation', 'Erklärung'],
              ['opcodes', 'Befehle'],
              ['simulator', 'Simulator'],
            ] as [ViewTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === id
                  ? 'text-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {label}
              {tab === id && (
                <span className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-teal-700" />
              )}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {speedControl}
          <button
            type="button"
            onClick={enterFullscreen}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-teal-700 bg-teal-50 text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Vollbild</span>
          </button>
          <button
            type="button"
            onClick={() => setLightMode(true)}
            className="px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Nur 0/1
          </button>
          <button
            type="button"
            onClick={handleTogglePlay}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isPlaying
                ? 'bg-amber-600 border-amber-600 text-white hover:bg-amber-700'
                : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Stop' : 'Play'}
          </button>
          <button
            type="button"
            onClick={handleRisingEdge}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <StepForward className="w-3.5 h-3.5" />
            Flanke ↑
          </button>
        </div>
      </header>

      <main id="top" className="flex-1 w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {tab === 'schematic' && (
          <div className="space-y-6">
            {/* Compact interactive control strip */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                {/* 8 interactive instruction bit toggles */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1">
                    {signals.bits.map((val, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => handleToggleBit(i)}
                        title={`${BIT_META[i].label} (${BIT_META[i].group}) umschalten`}
                        className={`w-10 sm:w-11 py-1 rounded-md border text-center transition-colors cursor-pointer ${
                          val === 1
                            ? `${BIT_META[i].cls} font-bold`
                            : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-[9px] leading-none opacity-80 font-mono">
                          {BIT_META[i].label}
                        </div>
                        <div className="text-sm font-mono tabular-nums mt-0.5 leading-none">
                          {val}
                        </div>
                      </button>
                    ))}
                  </div>
                  <div className="pl-2 border-l border-slate-200 min-w-0">
                    <div className="text-xs font-mono font-semibold text-teal-800 truncate">
                      {signals.mnemonic}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate max-w-[260px]">
                      {cpu.manualByte !== null
                        ? 'Manuell eingestellt (RAM bleibt unverändert)'
                        : `Aus RAM-Adresse ${cpu.pc}`}
                    </div>
                  </div>
                </div>

                {/* Clock & Reset controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleClock}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      cpu.clock === 0
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100'
                        : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    Takt: {cpu.clock === 0 ? 'LOW (bereit)' : 'HIGH'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetPc(0)}
                    className="px-3 py-2 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    PC=0
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAll}
                    title="PC, Register A–H, Z, Carry und Zero auf 0 setzen (RAM behalten)"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Alles = 0
                  </button>
                </div>
              </div>

              {/* Second row: Example instructions + Zoom */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500 mr-1">
                    Beispiele:
                  </span>
                  {INSTRUCTION_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleApplyPreset(p.id)}
                      title={p.hint}
                      className={`px-2.5 py-1 text-[11px] font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                        signals.instruction === p.byte
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.4, Number((z * 0.85).toFixed(3))))}
                    aria-label="Verkleinern"
                    className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-12 text-center text-[11px] font-mono tabular-nums text-slate-600">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(6, Number((z * 1.18).toFixed(3))))}
                    aria-label="Vergrößern"
                    className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetView}
                    aria-label="Einpassen"
                    title="Zoom & Position zurücksetzen"
                    className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Cable group highlight filter bar */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                <span className="text-[11px] font-medium text-slate-500 mr-1">
                  Kabel hervorheben:
                </span>
                <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  {FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFilter(opt.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        filter === opt.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {lastEdgeBanner && (
                  <span className="ml-auto text-[11px] font-mono text-teal-800 truncate max-w-md">
                    Letzte Flanke ↑: {lastEdgeBanner}
                  </span>
                )}
              </div>
            </div>

            {/* Main 2-Zone Stage: Connected SVG Schematic + RAM/Inspector Sidebar */}
            <div className="grid grid-cols-1 xl:grid-cols-[1fr_308px] gap-5 items-stretch">
              <SchematicSvg
                onWeiter={handleWeiter}
                onPowerReset={handlePowerReset}
                state={cpu}
                signals={signals}
                filter={filter}
                selectedId={selectedId}
                onSelect={(id) => {
                  setSelectedId(id);
                  setSidePanel('info');
                }}
                edgeFlashKey={edgeFlashKey}
                zoom={zoom}
                onZoomChange={setZoom}
                resetSignal={resetViewKey}
              />
              <div className="flex flex-col gap-2 min-h-0">
                <div className="grid grid-cols-2 p-0.5 bg-slate-200/80 rounded-lg text-xs font-medium shrink-0">
                  <button
                    type="button"
                    onClick={() => setSidePanel('ram')}
                    className={`py-1.5 rounded-md transition-colors cursor-pointer ${
                      sidePanel === 'ram'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    RAM-Liste
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidePanel('info')}
                    className={`py-1.5 rounded-md transition-colors cursor-pointer ${
                      sidePanel === 'info'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Bauteil-Info
                  </button>
                </div>
                {sidePanel === 'ram' ? (
                  <RamListPanel
                    ram={cpu.ram}
                    pc={cpu.pc}
                    onUpdateByte={handleUpdateRamByte}
                    onImportBytes={handleImportRamBytes}
                    onSetPc={handleSetPc}
                    onClearRam={handleClearRam}
                  />
                ) : (
                  <InspectorPanel
                    selectedId={selectedId}
                    onClose={() => setSelectedId(null)}
                    state={cpu}
                    signals={signals}
                    onUpdateReg={handleUpdateReg}
                    onToggleCarry={toggleCarry}
                    onToggleZero={toggleZero}
                  />
                )}
              </div>
            </div>

            {/* Complete Plain-Text Explanation directly below the schematic */}
            <ExplanationView compact />
          </div>
        )}

        {tab === 'explanation' && <ExplanationView />}

        {tab === 'opcodes' && <OpcodesAndPartsView />}

        {tab === 'simulator' && (
          <SimulatorView
            state={cpu}
            signals={signals}
            log={log}
            onLoadProgram={handleLoadProgram}
            onStep={handleRisingEdge}
            onReset={handleResetFactory}
            onJumpToSchematic={() => setTab('schematic')}
          />
        )}
      </main>
    </div>
  );
}
