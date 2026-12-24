import {
  ALU_OP_NAMES,
  type Bit,
  type ComponentId,
  type CpuState,
  type EvaluatedSignals,
  REGISTER_NAMES,
} from '../cpu/types.ts';
import { COMPONENT_INFO } from '../cpu/data.ts';
import { toBin } from '../cpu/engine.ts';
import { X } from 'lucide-react';

interface InspectorPanelProps {
  selectedId: ComponentId | null;
  onClose: () => void;
  state: CpuState;
  signals: EvaluatedSignals;
  onUpdateReg: (index: number, value: number) => void;
  onToggleCarry: () => void;
  onToggleZero: () => void;
}

export function InspectorPanel({
  selectedId,
  onClose,
  state,
  signals,
  onUpdateReg,
  onToggleCarry,
  onToggleZero,
}: InspectorPanelProps) {
  const info = selectedId ? COMPONENT_INFO[selectedId] : null;

  return (
    <aside className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-5 h-full">
      {info ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-mono text-slate-500">{info.chip}</p>
              <h3 className="text-lg font-semibold text-slate-900 leading-tight mt-0.5">
                {info.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Auswahl schließen"
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">{info.summary}</p>
          <ul className="space-y-2 text-[13px] text-slate-600 leading-relaxed pt-1 border-t border-slate-100">
            {info.details.map((line, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-teal-700 font-mono shrink-0">{i + 1}.</span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <LivePinSummary id={info.id} state={state} signals={signals} />
        </div>
      ) : (
        <div className="flex flex-col gap-2 pb-4 border-b border-slate-100">
          <h3 className="text-base font-semibold text-slate-900">
            Aktiver Befehl
          </h3>
          <p className="font-mono text-sm font-semibold text-teal-800">
            {signals.mnemonic}
          </p>
          <p className="text-[13px] text-slate-600 leading-relaxed">
            {signals.summary}
          </p>
          <p className="text-xs text-slate-400 pt-1">
            Tipp: Klicke im Schaltplan auf ein Bauteil oder Gatter, um seine Pin-Signale und Funktion zu sehen.
          </p>
        </div>
      )}

      {/* Editable Register & Flag state */}
      <div className="flex flex-col gap-3 pt-1">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-slate-500">
            Register A–H (klicken zum Ändern)
          </h4>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            PC = {state.pc}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {REGISTER_NAMES.map((name, i) => {
            const val = state.regs[i];
            const isTarget = signals.inDecTargetIdx === i;
            const isSrc = signals.outDecTargetIdx === i;
            return (
              <label
                key={name}
                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-xs transition-colors ${
                  isTarget
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : isSrc
                    ? 'border-amber-300 bg-amber-50/70'
                    : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <span className="font-mono font-semibold text-slate-700">
                  {name}
                  {i === 6 && (
                    <span className="ml-1 font-normal text-[10px] text-violet-700">
                      {ALU_OP_NAMES[val & 7]}
                    </span>
                  )}
                </span>
                <input
                  type="number"
                  min={0}
                  max={255}
                  value={val}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    onUpdateReg(i, Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(255, parsed)));
                  }}
                  aria-label={`Register ${name}`}
                  className="w-12 text-right font-mono tabular-nums text-xs bg-white border border-slate-200 rounded px-1 py-0.5 text-slate-900 focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
              </label>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-1.5 pt-1">
          <div className="px-2 py-2 rounded-md border border-slate-200 bg-slate-50/60 text-center">
            <div className="text-[10px] text-slate-500">Z (8 Bit)</div>
            <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {state.zReg}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleCarry}
            className={`px-2.5 py-2 rounded-md border text-center transition-colors cursor-pointer ${
              state.carryFlag === 1
                ? 'border-red-300 bg-red-50 text-red-900'
                : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <div className="text-[10px] opacity-80">Carry Q</div>
            <div className="font-mono text-sm font-semibold tabular-nums">
              {state.carryFlag}
            </div>
          </button>
          <button
            type="button"
            onClick={onToggleZero}
            className={`px-2.5 py-2 rounded-md border text-center transition-colors cursor-pointer ${
              state.zeroFlag === 1
                ? 'border-sky-300 bg-sky-50 text-sky-900'
                : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <div className="text-[10px] opacity-80">Zero Q</div>
            <div className="font-mono text-sm font-semibold tabular-nums">
              {state.zeroFlag}
            </div>
          </button>
        </div>
      </div>

      {/* Live key gate readouts */}
      <div className="pt-3 border-t border-slate-100 text-[12px] font-mono space-y-1 text-slate-600 tabular-nums">
        <div className="flex justify-between">
          <span>ALU-Treffer (aktiv Low):</span>
          <span className={signals.aluHit_n === 0 ? 'font-bold text-violet-700' : ''}>
            {signals.aluHit_n}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Konst LO / S (11x00):</span>
          <span className={signals.constHit_n === 0 ? 'font-bold text-orange-700' : ''}>
            {signals.constHit_n} / {signals.muxS}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Konst HI / S_HI (10x00):</span>
          <span className={signals.constHiHit_n === 0 ? 'font-bold text-amber-700' : ''}>
            {signals.constHiHit_n} / {signals.muxHiS}
          </span>
        </div>
        <div className="flex justify-between">
          <span>ZHH (01001 → Z[7:4]):</span>
          <span className={signals.zhhHit_n === 0 ? 'font-bold text-teal-700' : ''}>
            {signals.zhhHit_n}
          </span>
        </div>
        <div className="flex justify-between">
          <span>/OE Z (Z auf Bus):</span>
          <span className={signals.zOe_n === 0 ? 'font-bold text-teal-700' : ''}>
            {signals.zOe_n}
          </span>
        </div>
        <div className="flex justify-between">
          <span>/LOAD (Zähler-Sprung):</span>
          <span className={signals.pcLoad_n === 0 ? 'font-bold text-pink-800' : ''}>
            {signals.pcLoad_n}
          </span>
        </div>
        <div className="flex justify-between">
          <span>ADDR-Phase / Sprung:</span>
          <span className={signals.isAddrByte ? 'font-bold text-pink-800' : ''}>
            {state.fetchAddr} / {state.pendingJump}
          </span>
        </div>
      </div>
    </aside>
  );
}

function LivePinSummary({
  id,
  state,
  signals,
}: {
  id: ComponentId;
  state: CpuState;
  signals: EvaluatedSignals;
}) {
  let rows: [string, string][] = [];
  switch (id) {
    case 'pc':
      rows = [
        ['PC (A0–A7)', `${state.pc} (${toBin(state.pc, 8)})`],
        ['/LOAD', `${signals.pcLoad_n}${signals.pcLoad_n === 0 ? ' (aktiv)' : ''}`],
        ['Datenbus D0–D7', signals.busDriven ? `${signals.busValue}` : 'Hi-Z'],
      ];
      break;
    case 'ram':
      rows = [
        ['Adresse', `${state.pc}`],
        ['Byte', `${toBin(signals.instruction, 8)}`],
        ['EI / EO', `${signals.bit4} / ${signals.bit5}`],
      ];
      break;
    case 'inputDecoder':
      rows = [
        ['Eingang xxx', `${toBin(signals.inIdx, 3)} (${REGISTER_NAMES[signals.inIdx]})`],
        ['G1 (Bit 4)', `${signals.bit4}`],
        ['/G2A (Takt)', `${state.clock}`],
      ];
      break;
    case 'outputDecoder':
      rows = [
        ['Eingang zzz', `${toBin(signals.outIdx, 3)} (${REGISTER_NAMES[signals.outIdx]})`],
        ['G1 (Bit 5)', `${signals.bit5}`],
        ['Aktiv', signals.outDecEnabled ? `Y${signals.outIdx}=0` : 'alle High'],
      ];
      break;
    case 'alu':
      rows = [
        ['A (Bit 0–3)', `${signals.aluA} (${toBin(signals.aluA, 4)})`],
        ['Bus (Bit 0–3)', `${signals.aluB} (${toBin(signals.aluB, 4)})`],
        ['OP (G 0–2)', `${ALU_OP_NAMES[signals.aluOp]} (${toBin(signals.aluOp, 3)})`],
        ['Ergebnis / Cout', `${signals.aluResult} / ${signals.aluCout}`],
      ];
      break;
    case 'mux157':
      rows = [
        ['Wahl: Bus[3:0] / Bus[7:4]', `${signals.busValue & 0x0f} / ${signals.busValue >>> 4}`],
        ['S (ZHH/ZLH) → Ausgang', `${signals.selHiS} → ${signals.aluB}`],
        ['S_DIR (ZLH/ZLL): ALU / direkt', `${signals.muxDirS}: ${signals.aluResult} / ${signals.aluB}`],
        ['LO: Quelle / Konst', `${signals.muxDirS === 1 ? signals.aluB : signals.aluResult} / ${signals.constVal}`],
        ['S_LO → Z[3:0]', `${signals.muxS} → ${signals.muxOut}`],
        ['HI: Wahl / KonstH', `${signals.aluB} / ${signals.constVal}`],
        ['S_HI → Z[7:4]', `${signals.muxHiS} → ${signals.muxHiOut}`],
      ];
      break;
    case 'zReg': {
      const zb = toBin(state.zReg, 8);
      rows = [
        ['Speicher Z', `${state.zReg} (${zb.slice(0, 4)} ${zb.slice(4)})`],
        ['/OE Z', `${signals.zOe_n}`],
        ['CLK LO / HI', `${signals.clkZ} / ${signals.clkZHi}`],
      ];
      break;
    }
    case 'jumpLogic':
      rows = [
        ['Typ (Bit 7–8)', `${toBin(signals.jmpCondSel, 2)} (Y=${signals.jmpCondY})`],
        ['/JMP next / /JMP H', `${signals.jmpNextHit_n} / ${signals.jmpHHit_n}`],
        ['ADDR-FF / Take', `${state.fetchAddr} / ${state.pendingJump}`],
        ['/LOAD', `${signals.pcLoad_n}`],
      ];
      break;
    case 'detZ':
      rows = [
        ['NOR4(B5–B8)', `${signals.nor5678}`],
        ['Bit 4 (EI)', `${signals.bit4}`],
        ['/OE Z', `${signals.zOe_n}`],
      ];
      break;
    case 'detAlu':
      rows = [
        ['NOR4(B1–B4)', `${signals.nor1234}`],
        ['Bit 5 (EO)', `${signals.bit5}`],
        ['ALU-Treffer', `${signals.aluHit_n}`],
      ];
      break;
    case 'detConst':
      rows = [
        ['NOR(B4, B5)', `${signals.nor45}`],
        ['Bit 1, Bit 2', `${signals.bit1}, ${signals.bit2}`],
        ['LO / S_LO (11x00)', `${signals.constHit_n} / ${signals.muxS}`],
        ['HI / S_HI (10x00)', `${signals.constHiHit_n} / ${signals.muxHiS}`],
      ];
      break;
    case 'detZHi':
      rows = [
        ['Bit 1–5', `${signals.bit1}${signals.bit2}${signals.bit3}${signals.bit4}${signals.bit5}`],
        ['/ZHI (00101)', `${signals.zHiBusHit_n}`],
        ['Bus[3:0] → Z[7:4]', `${toBin(signals.busValue & 0x0f, 4)}`],
      ];
      break;
    case 'clockLogic':
      rows = [
        ['Takt', `${state.clock}`],
        ['UND LO / UND HI', `${signals.zClkEnable_n} / ${signals.zHiClkEnable_n}`],
        ['CLK Z_LO / Z_HI', `${signals.clkZ} / ${signals.clkZHi}`],
        ['CLK Flags', `${signals.clkFlags}`],
      ];
      break;
    case 'carryFF':
    case 'zeroFF':
    case 'zeroNor':
      rows = [
        ['Carry D / Q', `${signals.aluCout} / ${state.carryFlag}`],
        ['Zero D / Q', `${signals.aluZeroNow} / ${state.zeroFlag}`],
        ['CLK Flags', `${signals.clkFlags}`],
      ];
      break;
    case 'bufferA':
      rows = [
        ['Eingang (A)', `${state.regs[0]}`],
        ['/OE (Y0)', `${signals.outDecY[0]}`],
      ];
      break;
    case 'bufferG':
      rows = [
        ['Eingang (G)', `${state.regs[6]}`],
        ['/OE (Y6)', `${signals.outDecY[6]}`],
      ];
      break;
    default:
      rows = [['Datenbus', signals.busDriven ? `${signals.busValue} (${signals.busSource})` : 'Hi-Z']];
  }

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs font-mono tabular-nums space-y-1">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-2">
          <span className="text-slate-500">{k}</span>
          <span className="font-semibold text-slate-900">{v}</span>
        </div>
      ))}
    </div>
  );
}
