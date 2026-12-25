import { useState } from 'react';
import {
  Play,
  RotateCcw,
  StepForward,
  Upload,
} from 'lucide-react';
import {
  ALU_OP_NAMES,
  type CpuState,
  type EvaluatedSignals,
  type LogEntry,
  REGISTER_NAMES,
} from '../cpu/types.ts';
import { EXAMPLE_PROGRAMS } from '../cpu/data.ts';
import { assembleProgram, decodeMnemonic, formatByte, toBin } from '../cpu/engine.ts';

interface SimulatorViewProps {
  state: CpuState;
  signals: EvaluatedSignals;
  log: LogEntry[];
  onLoadProgram: (bytes: number[]) => void;
  onStep: () => void;
  onReset: () => void;
  onJumpToSchematic: () => void;
}

export function SimulatorView({
  state,
  signals,
  log,
  onLoadProgram,
  onStep,
  onReset,
  onJumpToSchematic,
}: SimulatorViewProps) {
  const [source, setSource] = useState(EXAMPLE_PROGRAMS[0].source);
  const [error, setError] = useState<string | null>(null);
  const [loadedInfo, setLoadedInfo] = useState<string | null>(null);

  const handleLoad = (textToLoad = source) => {
    const res = assembleProgram(textToLoad);
    if (res.error) {
      setError(res.error);
      setLoadedInfo(null);
      return;
    }
    setError(null);
    onLoadProgram(res.bytes);
    setLoadedInfo(`${res.bytes.length} Befehle in RAM (Adresse 0–${Math.max(0, res.bytes.length - 1)}) geladen.`);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Program Editor */}
      <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Programm-Editor (6116 RAM)
          </h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Schreibe Befehle (<span className="font-mono">KONST 5</span>, <span className="font-mono">KONSTH 10</span>, <span className="font-mono">ZALL A</span>, <span className="font-mono">ADR B</span>, <span className="font-mono">INC ADR</span>, <span className="font-mono">DEC ADR</span>, <span className="font-mono">LOAD</span>, <span className="font-mono">STORE</span>, <span className="font-mono">SHR8 B</span>, <span className="font-mono">GETZ C</span>, <span className="font-mono">MOV H, B</span>, <span className="font-mono">ALU B</span>, <span className="font-mono">JNZ 8</span>, <span className="font-mono">JNC 8</span>, <span className="font-mono">JMP 12</span>, <span className="font-mono">OUT C</span>, <span className="font-mono">HALT</span>) oder 8-Bit-Binärwerte wie <span className="font-mono">1111 1001</span>.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLE_PROGRAMS.map((ex) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => {
                setSource(ex.source);
                handleLoad(ex.source);
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            >
              {ex.title}
            </button>
          ))}
        </div>

        <textarea
          value={source}
          onChange={(e) => setSource(e.target.value)}
          spellCheck={false}
          rows={14}
          aria-label="Programmcode"
          className="w-full font-mono text-xs leading-6 bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 resize-y"
        />

        {error && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {error}
          </p>
        )}
        {loadedInfo && !error && (
          <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
            {loadedInfo}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleLoad()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Laden
          </button>
          <button
            type="button"
            onClick={onStep}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors cursor-pointer"
          >
            <StepForward className="w-3.5 h-3.5" />
            Eine Flanke ↑
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={onJumpToSchematic}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 hover:underline cursor-pointer ml-auto"
          >
            <Play className="w-3.5 h-3.5" />
            Im Schaltplan ansehen
          </button>
        </div>
      </section>

      {/* Right: RAM View + Registers + Step Log */}
      <section className="lg:col-span-7 space-y-6">
        {/* Live CPU snapshot */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Aktueller Zustand
              </h3>
              <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                PC = {state.pc} · Befehl: {formatByte(signals.instruction)} · {signals.mnemonic}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
              <span className="text-slate-600">Z = <strong className="text-slate-900">{state.zReg}</strong></span>
              <span className="text-cyan-800">ADR = <strong>{state.adrReg}</strong></span>
              <span className="text-slate-600">OUT = <strong className="text-slate-900">{state.outReg}</strong></span>
              <span className={state.carryFlag ? 'text-red-700 font-semibold' : 'text-slate-500'}>
                Carry = {state.carryFlag}
              </span>
              <span className={state.zeroFlag ? 'text-sky-700 font-semibold' : 'text-slate-500'}>
                Zero = {state.zeroFlag}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
            {REGISTER_NAMES.map((r, i) => (
              <div
                key={r}
                className="border border-slate-200 bg-slate-50/70 rounded-md py-2 px-2 text-center font-mono tabular-nums"
              >
                <div className="text-[10px] text-slate-500">
                  {r}
                  {i === 6 ? ` (${ALU_OP_NAMES[state.regs[i] & 7]})` : ''}
                </div>
                <div className="text-sm font-semibold text-slate-900">
                  {state.regs[i]}
                </div>
                <div className="text-[9px] text-slate-400">
                  {toBin(state.regs[i], 4)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* RAM Contents (first 24 addresses) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-base font-semibold text-slate-900 mb-3">
            RAM-Inhalt (Adressen 0 bis 23)
          </h3>
          <div className="max-h-56 overflow-y-auto border border-slate-100 rounded-lg divide-y divide-slate-100">
            {state.ram.slice(0, 24).map((byte, addr) => {
              const isCurrent = addr === state.pc;
              const dec = decodeMnemonic(byte, state.regs[6]);
              return (
                <div
                  key={addr}
                  className={`flex items-center justify-between gap-4 px-3 py-1.5 text-xs font-mono tabular-nums ${
                    isCurrent ? 'bg-teal-50 text-teal-950 font-semibold' : 'text-slate-700'
                  }`}
                >
                  <span className="w-10 text-slate-400">
                    {isCurrent ? '►' : ' '} {String(addr).padStart(2, '0')}
                  </span>
                  <span className="w-24">{formatByte(byte)}</span>
                  <span className="flex-1 truncate text-slate-600">{dec.mnemonic}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Clock edge execution log */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-base font-semibold text-slate-900 mb-3">
            Takt-Protokoll
          </h3>
          {log.length === 0 ? (
            <p className="text-sm text-slate-500">
              Drücke „Eine Flanke ↑“, um zu sehen, was vor und bei jeder steigenden Taktflanke passiert.
            </p>
          ) : (
            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {log.map((entry) => (
                <div
                  key={entry.tick}
                  className="text-xs border border-slate-100 bg-slate-50/70 rounded-lg p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                    <span className="font-semibold text-slate-900">
                      Flanke {entry.tick} · Adr. {entry.pcBefore} · {entry.mnemonic}
                    </span>
                    <span className="text-slate-400">{formatByte(entry.instruction)}</span>
                  </div>
                  <p className="text-slate-600">
                    <strong className="font-medium text-slate-800">Vor der Flanke:</strong> {entry.beforeEdge}
                  </p>
                  <p className="text-teal-800">
                    <strong className="font-medium">Bei der Flanke ↑:</strong> {entry.onEdge}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
