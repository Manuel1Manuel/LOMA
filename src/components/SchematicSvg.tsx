import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  type ComponentId,
  type CpuState,
  type EvaluatedSignals,
  REGISTER_NAMES,
  type SignalFilter,
  ALU_OP_NAMES,
} from '../cpu/types.ts';
import { toBin } from '../cpu/engine.ts';

interface WireDetails {
  id: string;
  title: string;
  fn: string;
  bits: number;
  value: string;
  stateLabel: string;
  stateTone: 'on' | 'off' | 'activeLow' | 'bus';
  color: string;
}

interface SchematicSvgProps {
  state: CpuState;
  signals: EvaluatedSignals;
  filter: SignalFilter;
  selectedId: ComponentId | null;
  onSelect: (id: ComponentId) => void;
  edgeFlashKey: number;
  zoom: number;
  onZoomChange: (z: number) => void;
  minimal?: boolean;
  fullscreen?: boolean;
  resetSignal?: number;
  onWeiter?: () => void;
}

const BASE_W = 2320;
const BASE_H = 1180;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 6.0;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z.toFixed(3))));

// Color palette for wires (consistent, dual-coded with text values 0/1)
const COLORS = {
  bit1: '#4F46E5',
  bit2: '#4F46E5',
  bit3: '#4F46E5',
  bit4: '#059669',
  bit5: '#B45309',
  bit6: '#BE123C',
  bit7: '#BE123C',
  bit8: '#BE123C',
  bus: '#0F766E',
  addr: '#0E7490',
  alu: '#7C3AED',
  constWire: '#C2410C',
  constHi: '#D97706',
  clk: '#0F172A',
  carry: '#DC2626',
  zero: '#0284C7',
  jump: '#9D174D',
  muted: '#CBD5E1',
};

const RAIL_Y = [562, 578, 594, 610, 626, 642, 658, 674] as const;
const RAIL_LABELS = [
  'Bit 1 (I7)',
  'Bit 2 (I6)',
  'Bit 3 (I5/C8)',
  'Bit 4 (EI)',
  'Bit 5 (EO)',
  'Bit 6 (I2/C4)',
  'Bit 7 (I1/C2)',
  'Bit 8 (I0/C1)',
];
const RAIL_COLORS = [
  COLORS.bit1,
  COLORS.bit2,
  COLORS.bit3,
  COLORS.bit4,
  COLORS.bit5,
  COLORS.bit6,
  COLORS.bit7,
  COLORS.bit8,
];

function groupOpacity(filter: SignalFilter, groups: SignalFilter[]): number {
  if (filter === 'all') return 1;
  return groups.includes(filter) ? 1 : 0.14;
}

function binSpaced8(v: number): string {
  const b = toBin(v & 0xff, 8);
  return `${b.slice(0, 4)} ${b.slice(4)}`;
}

// Compute live description, bit width, and exact bit values for any tapped wire segment
function describeWire(id: string, state: CpuState, s: EvaluatedSignals): WireDetails | null {
  const bitTone = (b: number): 'on' | 'off' => (b === 1 ? 'on' : 'off');
  const bitState = (b: number) => (b === 1 ? 'HIGH (1)' : 'LOW (0)');
  const lowActiveState = (b: number) => (b === 0 ? 'AKTIV (LOW=0)' : 'inaktiv (HIGH=1)');
  const lowActiveTone = (b: number): 'activeLow' | 'off' => (b === 0 ? 'activeLow' : 'off');
  const busBin = s.busDriven ? `${binSpaced8(s.busValue)} (${s.busValue})` : 'Hi-Z (offen)';

  if (id === 'bus-trunk') {
    return { id, title: '8-Bit Datenbus (Hauptleitung)', fn: 'Verbindet alle Register-Eingänge und -Ausgänge, Z, ALU-Eingang B und das Sprungziel am PC.', bits: 8, value: busBin, stateLabel: s.busDriven ? `Aktiv: ${s.busSource}` : 'Hi-Z', stateTone: s.busDriven ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id === 'bus-to-pc') {
    return { id, title: 'Datenbus → Zähler PC (D0–D7)', fn: 'Liefert die Zieladresse für Sprungbefehle (JMP, JZ, JC), wenn /LOAD auf 0 geht.', bits: 8, value: busBin, stateLabel: s.pcLoad_n === 0 ? 'Wird bei ↑ geladen' : 'wartet (/LOAD=1)', stateTone: s.pcLoad_n === 0 ? 'activeLow' : 'off', color: COLORS.bus };
  }
  if (id === 'bus-to-regs') {
    return { id, title: 'Datenbus → Register A–H (D0–D7)', fn: 'Führt die aktuellen 8 Datenbus-Bits parallel an alle 8 Register-Eingänge.', bits: 8, value: busBin, stateLabel: s.busDriven ? `Aktiv: ${s.busSource}` : 'Hi-Z', stateTone: s.busDriven ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id.startsWith('bus-reg-d-')) {
    const i = Number(id.slice(10));
    const r = REGISTER_NAMES[i];
    return { id, title: `Datenbus → Register ${r} (D0–D7)`, fn: `Übergibt den Buswert an den Eingang von Register ${r}. Gespeichert wird nur bei Taktflanke und aktivem Eingang.`, bits: 8, value: busBin, stateLabel: s.inDecTargetIdx === i ? 'Ziel ausgewählt' : 'nicht ausgewählt', stateTone: s.inDecTargetIdx === i ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id === 'bus-from-regs') {
    return { id, title: 'Register A–H (Q0–Q7) → Datenbus', fn: 'Sammelt die Tri-State-Ausgänge der Register (A und G über 74HC244-Puffer) auf den Datenbus.', bits: 8, value: busBin, stateLabel: s.outDecEnabled ? `Ausgabe: ${s.busSource}` : 'Hi-Z', stateTone: s.outDecEnabled ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id.startsWith('bus-reg-q-')) {
    const i = Number(id.slice(10));
    const r = REGISTER_NAMES[i];
    const active = s.outDecTargetIdx === i || (i === 7 && s.jmpHHit_n === 0);
    return { id, title: `Register ${r} (Q0–Q7) → Datenbus`, fn: i === 7 ? 'Legt bei /OE=0 oder beim Sonder-Sprung JMP H (001 00100) den Inhalt von Register H auf den Datenbus.' : `Legt bei aktivem Ausgangs-Enable (/OE=0) den Inhalt von Register ${r} auf den Datenbus.`, bits: 8, value: active ? `${binSpaced8(state.regs[i])} (${state.regs[i]})` : 'Hi-Z (getrennt)', stateLabel: i === 7 && s.jmpHHit_n === 0 ? 'JMP H → Bus' : active ? 'Treibt Bus' : `gesperrt (Wert: ${binSpaced8(state.regs[i])})`, stateTone: active ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id === 'bus-to-alu') {
    return { id, title: 'Datenbus → Umschalter → ALU Eingang B', fn: 'Der zusätzliche 74HC157 gibt die unteren 4 Bus-Bits weiter, beim Befehl 010 01 zzz (ZHH) die oberen 4 Bits.', bits: 4, value: `${toBin(s.aluB, 4)} (${s.aluB})`, stateLabel: s.zhhHit_n === 0 ? 'ZHH: obere 4 Bit' : s.busDriven ? `untere 4 Bit (${s.busSource})` : 'Hi-Z / 0', stateTone: s.busDriven ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id === 'z-to-bus') {
    const on = s.zOe_n === 0;
    return { id, title: 'Zwischenregister Z → Datenbus', fn: 'Gibt den gespeicherten 8-Bit-Wert aus Z (High-Nibble 10x00 + Low-Nibble ALU/11x00) auf den Datenbus aus, wenn /OE=0.', bits: 8, value: on ? `${binSpaced8(state.zReg)} (${state.zReg})` : `Hi-Z (Z=${binSpaced8(state.zReg)})`, stateLabel: lowActiveState(s.zOe_n), stateTone: lowActiveTone(s.zOe_n), color: COLORS.bus };
  }
  if (id === 'addr-gate') {
    const rawBin = binSpaced8(s.instruction);
    const cmdBin = s.isAddrByte ? '0000 0000' : rawBin;
    return {
      id,
      title: 'Befehlsbus-Sperre: 8× UND (2× 74HC08) mit /A',
      fn: 'Zieht bei A=1 (8-Bit-Sprungadresse nach JZ/JC/JMP next) alle 8 Leitungen zum Befehlsbus auf 0000 0000 (NOP). Der zweite Eingang aller 8 UND-Gatter ist /A = NOT(ADDR-FF).',
      bits: 8,
      value: `${rawBin} → ${cmdBin}`,
      stateLabel: s.isAddrByte ? 'GESPERRT (/A=0 → NOP)' : 'Durchlass (/A=1)',
      stateTone: s.isAddrByte ? 'activeLow' : 'on',
      color: COLORS.jump,
    };
  }
  if (id === 'ram-buf-244') {
    const rawBin = binSpaced8(s.instruction);
    return {
      id,
      title: 'Puffer 74HC244 (RAM → Datenbus, /OE = /A)',
      fn: 'Schaltet in der Adress-Phase (A=1, also /A=0) die rohe 8-Bit-Sprungadresse direkt vom RAM auf den Datenbus zum Zähler PC (D0–D7). Im normalen Befehlsschritt ist der Puffer hochohmig (Hi-Z).',
      bits: 8,
      value: s.isAddrByte ? `${rawBin} (${s.instruction})` : 'Hi-Z (getrennt)',
      stateLabel: s.isAddrByte ? 'OFFEN (/OE=0 → PC D0–D7)' : 'gesperrt (/OE=1)',
      stateTone: s.isAddrByte ? 'activeLow' : 'off',
      color: COLORS.jump,
    };
  }
  if (id === 'addr-ff-a') {
    return {
      id,
      title: 'ADDR-Phase FF (A) → NOT-Gatter',
      fn: 'Steuert die 8× UND-Sperre (nicht /LOAD!): Auch wenn JZ oder JC nicht springen (/LOAD=1), muss das übersprungene Adress-Byte trotzdem mit A=1 gesperrt werden.',
      bits: 1,
      value: `${state.fetchAddr}`,
      stateLabel: bitState(state.fetchAddr),
      stateTone: bitTone(state.fetchAddr),
      color: COLORS.jump,
    };
  }
  if (id === 'addr-not-to-and') {
    const invA = s.isAddrByte ? 0 : 1;
    return {
      id,
      title: 'NOT(A) = /A → 8× UND (2. Eingang)',
      fn: 'Zweiter Eingang aller 8 UND-Gatter: Bei /A=1 gehen die RAM-Befehle durch, bei /A=0 liegen am Befehlsbus 0000 0000 (NOP) an.',
      bits: 1,
      value: `${invA}`,
      stateLabel: invA === 1 ? 'HIGH (1) → Befehle durch' : 'LOW (0) → NOP-Sperre',
      stateTone: invA === 1 ? 'on' : 'activeLow',
      color: '#059669',
    };
  }
  if (id === 'jmp-next-to-ffa') {
    const v = s.jmpNextHit_n === 0 ? 1 : 0;
    return {
      id,
      title: 'Erkenner (next) → FF A (D) & UND',
      fn: 'Ist 1 bei 001 000 01/10/11 (JZ/JC/JMP next). Liegt am D-Eingang von FF A an und wird erst bei der Taktflanke (CLK ↑) für den nächsten Takt gespeichert.',
      bits: 1,
      value: `${v}`,
      stateLabel: v === 1 ? 'HIGH (1) → speichert A=1 bei ↑' : 'LOW (0) → speichert A=0 bei ↑',
      stateTone: bitTone(v),
      color: COLORS.jump,
    };
  }
  if (id === 'jmp-and-cond') {
    const v = s.jmpNextHit_n === 0 && s.jmpCondY === 1 ? 1 : 0;
    return {
      id,
      title: 'UND (next & Y) → FF J (D)',
      fn: 'Speichert die Sprungbedingung (Zero/Carry/Immer) nur bei einem 2-Byte-Sprungbefehl in FF J für den nächsten Takt.',
      bits: 1,
      value: `${v}`,
      stateLabel: v === 1 ? 'HIGH (1) → speichert J=1 bei ↑' : 'LOW (0) → speichert J=0 bei ↑',
      stateTone: bitTone(v),
      color: COLORS.jump,
    };
  }
  if (id === 'clk-to-addr-ff') {
    return {
      id,
      title: 'Takt (CLK) → FF J & FF A (CLK ↑)',
      fn: 'Speichert bei jeder steigenden Flanke (0→1) die Werte von D in FF A (nächstes Byte ist Adresse) und FF J (Sprung ausführen).',
      bits: 1,
      value: `${state.clock}`,
      stateLabel: bitState(state.clock),
      stateTone: bitTone(state.clock),
      color: COLORS.clk,
    };
  }
  if (id === 'ff-j-q') {
    return {
      id,
      title: 'FF J (Q) → UND (A & J)',
      fn: 'Der gespeicherte Sprung-Entscheid aus dem vorherigen Takt. Zusammen mit A=1 wird im Adress-Byte /LOAD=0 ausgelöst.',
      bits: 1,
      value: `${state.pendingJump}`,
      stateLabel: bitState(state.pendingJump),
      stateTone: bitTone(state.pendingJump),
      color: COLORS.jump,
    };
  }
  if (id === 'ff-a-and-j') {
    const v = s.isAddrByte && state.pendingJump === 1 ? 1 : 0;
    return {
      id,
      title: 'UND (A & J) → NOR (/LOAD)',
      fn: 'Ist 1 genau dann, wenn wir gerade im Adress-Byte sind (A=1) UND im Takt davor die Sprungbedingung wahr war (J=1).',
      bits: 1,
      value: `${v}`,
      stateLabel: v === 1 ? 'HIGH (1) → /LOAD=0!' : 'LOW (0)',
      stateTone: bitTone(v),
      color: COLORS.jump,
    };
  }
  if (id === 'jmp-h-to-nor') {
    const v = s.jmpHHit_n === 0 ? 1 : 0;
    return {
      id,
      title: 'Erkenner (JMP H) → NOR (/LOAD)',
      fn: 'Sonder-Sprung 001 001 00: Springt sofort (ohne Adress-Byte, A bleibt 0) auf die 8-Bit-Adresse in Register H.',
      bits: 1,
      value: `${v}`,
      stateLabel: v === 1 ? 'HIGH (1) → /LOAD=0 (JMP H)!' : 'LOW (0)',
      stateTone: bitTone(v),
      color: COLORS.jump,
    };
  }
  if (id.startsWith('rail-')) {
    const i = Number(id.slice(5));
    const b = s.bits[i];
    const roles = [
      'Input-Bit MSB (In2), Sprung-Auswahl S2, Konstanten-Erkenner.',
      'Input-Bit Mitte (In1), Sprung-Auswahl S1, Konstanten-Erkenner.',
      'Input-Bit LSB (In0), Sprung-Auswahl S0, Konstanten-Bit 8 (MSB).',
      'Input-Enable (EI): Schaltet Input-Decoder ein und steuert Z→Bus / Sprung / Konstante.',
      'Output-Enable (EO): Schaltet Output-Decoder ein und steuert ALU / Sprung / Konstante.',
      'Output-Bit MSB (Out2) oder Konstanten-Bit 4.',
      'Output-Bit Mitte (Out1) oder Konstanten-Bit 2.',
      'Output-Bit LSB (Out0) oder Konstanten-Bit 1.',
    ];
    const suffix = s.isAddrByte ? ' (durch 8× UND /A=0 auf 0 gezogen — RAM-Byte ist Sprungadresse!)' : '';
    return { id, title: `Befehlsbus ${RAIL_LABELS[i]}`, fn: roles[i] + suffix, bits: 1, value: `${b}`, stateLabel: s.isAddrByte ? '0 (GESPERRT)' : bitState(b), stateTone: s.isAddrByte ? 'activeLow' : bitTone(b), color: RAIL_COLORS[i] };
  }
  if (id.startsWith('indec-tap-')) {
    const i = Number(id.slice(10));
    const b = s.bits[i];
    const pin = ['In2 / C', 'In1 / B', 'In0 / A', 'Enable G1'][i];
    return { id, title: `Bit ${i + 1} → Input-Decoder (${pin})`, fn: i === 3 ? 'Aktiviert den Input-Decoder (bei 1 werden die Ziel-Leitungen Y0–Y7 freigegeben).' : 'Wählt gemeinsam mit den anderen Input-Bits das Zielregister A–H.', bits: 1, value: `${b}`, stateLabel: bitState(b), stateTone: bitTone(b), color: RAIL_COLORS[i] };
  }
  if (id === 'clk-to-indec') {
    return { id, title: 'Takt (CLK) → Input-Decoder (/G2A)', fn: 'Sperrt den Decoder bei CLK=HIGH, damit das Zielregister exakt bei der steigenden Flanke speichert.', bits: 1, value: `${state.clock}`, stateLabel: bitState(state.clock), stateTone: bitTone(state.clock), color: COLORS.clk };
  }
  if (id.startsWith('indec-y-')) {
    const i = Number(id.slice(8));
    const y = s.inDecY[i];
    return { id, title: `Input-Decoder Y${i} → Register ${REGISTER_NAMES[i]} CLK`, fn: `Active-LOW-Taktleitung zum Laden von Register ${REGISTER_NAMES[i]} aus dem Datenbus.`, bits: 1, value: `${y}`, stateLabel: lowActiveState(y), stateTone: lowActiveTone(y), color: COLORS.bit4 };
  }
  if (id.startsWith('outdec-tap-')) {
    const i = Number(id.slice(11));
    const b = s.bits[i];
    const pin = ['Enable G1', 'Out2 / C', 'Out1 / B', 'Out0 / A'][i - 4];
    return { id, title: `Bit ${i + 1} → Output-Decoder (${pin})`, fn: i === 4 ? 'Aktiviert den Output-Decoder (bei 1 legt ein Quellregister seinen Wert auf den Bus).' : 'Wählt gemeinsam mit den anderen Output-Bits das Quellregister A–H.', bits: 1, value: `${b}`, stateLabel: bitState(b), stateTone: bitTone(b), color: RAIL_COLORS[i] };
  }
  if (id.startsWith('outdec-y-')) {
    const i = Number(id.slice(9));
    const y = s.outDecY[i];
    const buf = i === 0 || i === 6 ? ' (über 74HC244-Puffer)' : '';
    return { id, title: `Output-Decoder Y${i} → ${REGISTER_NAMES[i]} /OE${buf}`, fn: `Schaltet bei 0 den Ausgang von Register ${REGISTER_NAMES[i]} auf den Datenbus.`, bits: 1, value: `${y}`, stateLabel: lowActiveState(y), stateTone: lowActiveTone(y), color: COLORS.bit5 };
  }
  if (id === 'buf-a-stub') {
    return { id, title: 'Register A → Puffer 74HC244', fn: 'Register A liegt immer direkt an der ALU und gibt seinen Wert nur über diesen Puffer auf den Datenbus.', bits: 8, value: `${binSpaced8(state.regs[0])} (${state.regs[0]})`, stateLabel: lowActiveState(s.outDecY[0]), stateTone: lowActiveTone(s.outDecY[0]), color: COLORS.alu };
  }
  if (id === 'buf-g-stub') {
    return { id, title: 'Register G → Puffer 74HC244', fn: 'Register G liefert immer OP0–OP2 an die ALU und gibt seinen Wert nur über diesen Puffer auf den Bus.', bits: 8, value: `${binSpaced8(state.regs[6])} (${state.regs[6]})`, stateLabel: lowActiveState(s.outDecY[6]), stateTone: lowActiveTone(s.outDecY[6]), color: COLORS.alu };
  }
  if (id === 'a-to-alu') {
    return { id, title: 'Register A (Bit 0–3) → ALU Eingang A', fn: 'Feste Dauerverbindung: Die unteren 4 Bits von Register A liegen immer als Operand A an der ALU.', bits: 4, value: `${toBin(s.aluA, 4)} (${s.aluA})`, stateLabel: 'dauerhaft verbunden', stateTone: 'on', color: COLORS.alu };
  }
  if (id === 'g-to-alu') {
    return { id, title: 'Register G (Bit 0–2) → ALU OP0–OP2', fn: 'Wählt dauerhaft die Rechenoperation der ALU aus (z. B. ADD, SUB, AND, OR, XOR).', bits: 3, value: `${toBin(s.aluOp, 3)} (${ALU_OP_NAMES[s.aluOp]})`, stateLabel: 'dauerhaft verbunden', stateTone: 'on', color: COLORS.alu };
  }
  if (id === 'alu-to-157') {
    return { id, title: 'ALU Ergebnis (R0–R3) → 74HC157 InA', fn: 'Leitet das 4-Bit-Rechenergebnis der ALU an den Eingang A des Umschalters vor Register Z.', bits: 4, value: `${toBin(s.aluResult, 4)} (${s.aluResult})`, stateLabel: s.muxS === 0 ? 'ausgewählt (Sel=0)' : 'nicht gewählt (Sel=1)', stateTone: s.muxS === 0 ? 'on' : 'off', color: COLORS.alu };
  }
  if (id === 'alu-to-zero-nor') {
    return { id, title: 'ALU Ergebnis (R0–R3) → Zero-NOR4', fn: 'Vier Leitungen (4×): Prüft, ob alle 4 Ergebnis-Bits der ALU gleich 0 sind.', bits: 4, value: `${toBin(s.aluResult, 4)} (${s.aluResult})`, stateLabel: s.aluZeroNow === 1 ? 'Alle 0 → Zero=1' : 'nicht 0 → Zero=0', stateTone: s.aluZeroNow === 1 ? 'on' : 'off', color: COLORS.zero };
  }
  if (id === 'alu-cout-to-ff') {
    return { id, title: 'ALU Cout → Carry-FF Eingang D', fn: 'Überträgt das Übertragsbit (Carry-out) der aktuellen ALU-Rechnung in das Carry-Flip-Flop.', bits: 1, value: `${s.aluCout}`, stateLabel: bitState(s.aluCout), stateTone: bitTone(s.aluCout), color: COLORS.carry };
  }
  if (id === 'carry-to-cin') {
    return { id, title: 'Carry-FF Q → ALU Cin', fn: 'Speichert den Übertrag für mehrstellige 8-Bit-Rechnungen und führt ihn zurück in die ALU.', bits: 1, value: `${state.carryFlag}`, stateLabel: bitState(state.carryFlag), stateTone: bitTone(state.carryFlag), color: COLORS.carry };
  }
  if (id === 'carry-to-151') {
    return { id, title: 'Carry-FF Q (OUT) → 4:1 Mux (10)', fn: 'Bedingung für JC (Jump if Carry): Löst bei 001 000 10 und Carry=1 einen 2-Byte-Sprung aus.', bits: 1, value: `${state.carryFlag}`, stateLabel: bitState(state.carryFlag), stateTone: bitTone(state.carryFlag), color: COLORS.carry };
  }
  if (id === 'zero-nor-to-ff') {
    return { id, title: 'Zero-NOR4 → Zero-FF Eingang D (IN)', fn: 'Ist 1 genau dann, wenn alle 4 ALU-Ergebnisbits 0 sind (0000).', bits: 1, value: `${s.aluZeroNow}`, stateLabel: bitState(s.aluZeroNow), stateTone: bitTone(s.aluZeroNow), color: COLORS.zero };
  }
  if (id === 'zero-to-151') {
    return { id, title: 'Zero-FF Q (OUT) → 4:1 Mux (01)', fn: 'Bedingung für JZ (Jump if Zero): Löst bei 001 000 01 und Zero=1 einen 2-Byte-Sprung aus.', bits: 1, value: `${state.zeroFlag}`, stateLabel: bitState(state.zeroFlag), stateTone: bitTone(state.zeroFlag), color: COLORS.zero };
  }
  if (id === 'mux157-to-z') {
    return { id, title: '74HC157 LO Ausgang Y → Z (D0–D3)', fn: 'Übergibt entweder das ALU-Ergebnis (S_LO=0) oder die 4-Bit-Konstante LO (S_LO=1) in die unteren 4 Bit von Z.', bits: 4, value: `${toBin(s.muxOut, 4)} (${s.muxOut})`, stateLabel: s.muxS === 1 ? 'Quelle: Konstante LO' : 'Quelle: ALU', stateTone: 'on', color: s.muxS === 1 ? COLORS.constWire : COLORS.alu };
  }
  if (id === 'mux157-hi-to-z') {
    return { id, title: '74HC157 HI Ausgang Y → Z (D4–D7)', fn: 'Übergibt entweder die unteren 4 Bit vom Datenbus (S_HI=0, Befehl 001 01 zzz) oder die 4-Bit-Konstante HI (S_HI=1, 10x00xxx) in die oberen 4 Bit von Z.', bits: 4, value: `${toBin(s.muxHiOut, 4)} (${s.muxHiOut} → +${s.muxHiOut << 4})`, stateLabel: s.muxHiS === 1 ? 'Quelle: Konstante HI' : 'Quelle: Bus (untere 4 Bit)', stateTone: s.zHiClkEnable_n === 0 ? 'on' : 'off', color: s.muxHiS === 1 ? COLORS.constHi : COLORS.bus };
  }
  if (id === 'bus-to-157-hi') {
    return { id, title: 'Datenbus (untere 4 Bit) → 74HC157 HI InA', fn: 'Erlaubt mit Befehl 001 01 zzz (ZHI Quelle), die unteren 4 Bit jedes Registers in die oberen 4 Bit von Z zu kopieren — ohne die untere Hälfte von Z zu verändern.', bits: 4, value: `${toBin(s.aluB, 4)} (${s.aluB})`, stateLabel: s.zHiBusHit_n === 0 ? 'AKTIV (ZHI)' : s.busDriven ? `vom Bus (${s.busSource})` : 'Hi-Z / 0', stateTone: s.zHiBusHit_n === 0 ? 'on' : s.busDriven ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id.startsWith('const-b-')) {
    const idx = Number(id.slice(8));
    const railMap = [2, 5, 6, 7];
    const weights = [8, 4, 2, 1];
    const r = railMap[idx];
    const b = s.bits[r];
    return { id, title: `Konstante Bit ${weights[idx]} (von Bit ${r + 1}) → 74HC157 LO & HI`, fn: `Trägt das Bit mit Wertigkeit ${weights[idx]} der 4-Bit-Konstanten (${toBin(s.constVal, 4)} = ${s.constVal}) in Eingang B beider Umschalter (LO und HI).`, bits: 1, value: `${b}`, stateLabel: bitState(b), stateTone: bitTone(b), color: COLORS.constWire };
  }
  if (id === 'jmp-s-0') {
    return { id, title: 'Bit 7 → 4:1-Mux Auswahl S1 (Sprung-Typ)', fn: `Bit 7–8 (${toBin(s.jmpCondSel, 2)}) wählen den Sprung: 00=frei, 01=JZ, 10=JC, 11=JMP next.`, bits: 1, value: `${s.bit7}`, stateLabel: bitState(s.bit7), stateTone: bitTone(s.bit7), color: COLORS.bit7 };
  }
  if (id === 'jmp-s-1') {
    return { id, title: 'Bit 8 → 4:1-Mux Auswahl S0 (Sprung-Typ)', fn: `Bit 7–8 (${toBin(s.jmpCondSel, 2)}) wählen den Sprung: 00=frei, 01=JZ, 10=JC, 11=JMP next.`, bits: 1, value: `${s.bit8}`, stateLabel: bitState(s.bit8), stateTone: bitTone(s.bit8), color: COLORS.bit8 };
  }
  if (id === 'jmp-cond-to-ff') {
    return { id, title: '4:1-Mux Ausgang Y → ADDR-Phase-FF', fn: 'Ergebnis der Sprungbedingung (01=Zero, 10=Carry, 11=immer). Wird beim 2-Byte-Sprung für das nächste Byte gespeichert.', bits: 1, value: `${s.jmpCondY}`, stateLabel: s.jmpCondY === 1 ? '1 (springen)' : '0 (überspr.)', stateTone: bitTone(s.jmpCondY), color: COLORS.jump };
  }
  if (id === 'jmp-prefix-in') {
    return { id, title: 'Prefix 001 00 → Sprung-Erkenner', fn: 'Aktiv bei 001 000 xx (JZ/JC/JMP next) und 001 001 00 (JMP H).', bits: 1, value: `${s.jmpPrefix_n}`, stateLabel: lowActiveState(s.jmpPrefix_n), stateTone: lowActiveTone(s.jmpPrefix_n), color: COLORS.jump };
  }
  if (id === 'pc-load') return { id, title: '/LOAD → Zähler PC /LOAD', fn: 'Active-LOW: Bei 0 übernimmt der PC bei der nächsten Taktflanke die 8-Bit-Adresse (aus dem Adress-Byte nach 001000xx oder aus Register H bei 00100100).', bits: 1, value: `${s.pcLoad_n}`, stateLabel: lowActiveState(s.pcLoad_n), stateTone: lowActiveTone(s.pcLoad_n), color: COLORS.jump };
  if (id.startsWith('alu-det-') && id !== 'alu-det-b5') {
    const i = Number(id.slice(8));
    const b = s.bits[i];
    return { id, title: `Bit ${i + 1} → NOR4 (Erkenner ALU)`, fn: 'Teil der Prüfung auf 00001 zzz: Alle Bits 1–4 müssen 0 sein.', bits: 1, value: `${b}`, stateLabel: bitState(b), stateTone: bitTone(b), color: RAIL_COLORS[i] };
  }
  if (id === 'alu-det-b5') return { id, title: 'Bit 5 → NAND (Erkenner ALU)', fn: 'Teil der Prüfung auf 00001 zzz: Bit 5 muss 1 sein.', bits: 1, value: `${s.bit5}`, stateLabel: bitState(s.bit5), stateTone: bitTone(s.bit5), color: COLORS.bit5 };
  if (id === 'alu-nor-to-nand') return { id, title: 'NOR4 → NAND (Erkenner ALU)', fn: 'Ist 1 genau dann, wenn Bit 1, 2, 3 und 4 alle 0 sind.', bits: 1, value: `${s.nor1234}`, stateLabel: bitState(s.nor1234), stateTone: bitTone(s.nor1234), color: COLORS.alu };
  if (id === 'alu-hit-to-ff' || id === 'alu-hit-to-und') {
    return { id, title: '/ALU (NAND) → Takt-Logik', fn: 'Active-LOW: Ist 0 bei einem ALU-Befehl (00001 zzz). Gibt dann den Takt für Z und die Flags frei.', bits: 1, value: `${s.aluHit_n}`, stateLabel: lowActiveState(s.aluHit_n), stateTone: lowActiveTone(s.aluHit_n), color: COLORS.alu };
  }
  if (id === 'clk-trunk' || id === 'clk-to-or-ff' || id === 'clk-to-or-z' || id === 'clk-to-pc') {
    return { id, title: 'Taktleitung (CLK)', fn: 'Haupttakt des Computers. Steigende Flanke (0→1) übernimmt Werte in PC, Register, Z und Flags.', bits: 1, value: `${state.clock}`, stateLabel: bitState(state.clock), stateTone: bitTone(state.clock), color: COLORS.clk };
  }
  if (id === 'und-to-or-z') return { id, title: 'UND LO → OR (Freigabe CLK Z_LO)', fn: 'Ist 0, sobald ein ALU-Befehl (/ALU=0) ODER ein Konst-LO-Befehl (11x00xxx) aktiv ist.', bits: 1, value: `${s.zClkEnable_n}`, stateLabel: lowActiveState(s.zClkEnable_n), stateTone: lowActiveTone(s.zClkEnable_n), color: '#059669' };
  if (id === 'und-hi-to-or-z') return { id, title: 'UND HI → OR (Freigabe CLK Z_HI)', fn: 'Ist 0, sobald ein Konst-HI-Befehl (/HI=0, 10x00xxx) ODER ein ZHI-Befehl (/ZHI=0, 00101zzz) aktiv ist.', bits: 1, value: `${s.zHiClkEnable_n}`, stateLabel: lowActiveState(s.zHiClkEnable_n), stateTone: lowActiveTone(s.zHiClkEnable_n), color: COLORS.constHi };
  if (id === 'clk-flags') return { id, title: 'CLK FF → Carry-FF & Zero-FF', fn: 'Speichert Carry und Zero nur bei ALU-Befehlen (bei Konstanten & ZHI bleiben die Flags unverändert).', bits: 1, value: `${s.clkFlags}`, stateLabel: bitState(s.clkFlags), stateTone: bitTone(s.clkFlags), color: COLORS.carry };
  if (id === 'clk-z') return { id, title: 'CLK Z_LO → Z (untere 4 Bit)', fn: 'Taktet die unteren 4 Bit von Z bei ALU- und 11x00xxx-Befehlen; sonst blockiert (dauerhaft HIGH).', bits: 1, value: `${s.clkZ}`, stateLabel: bitState(s.clkZ), stateTone: bitTone(s.clkZ), color: '#059669' };
  if (id === 'clk-z-hi') return { id, title: 'CLK Z_HI → Z (obere 4 Bit)', fn: 'Taktet die oberen 4 Bit von Z bei 10x00xxx (Konstante HI) und 00101zzz (ZHI Quelle); sonst blockiert (dauerhaft HIGH).', bits: 1, value: `${s.clkZHi}`, stateLabel: bitState(s.clkZHi), stateTone: bitTone(s.clkZHi), color: COLORS.constHi };
  if (id === 'zhi-det-in') return { id, title: 'Bit 1–5 → Erkenner 00101 (ZHI)', fn: 'Prüft auf 001 01 zzz. Bit 5 = 1 legt das Quellregister automatisch über den Output-Decoder auf den Bus.', bits: 5, value: `${s.bit1}${s.bit2}${s.bit3}${s.bit4}${s.bit5}`, stateLabel: s.zHiBusHit_n === 0 ? 'TREFFER (00101)' : 'kein Treffer', stateTone: s.zHiBusHit_n === 0 ? 'on' : 'off', color: COLORS.bus };
  if (id === 'zhi-hit-to-und') return { id, title: '/ZHI (NAND3) → UND HI', fn: 'Active-LOW: Ist 0 bei Befehl 001 01 zzz. Gibt dann CLK Z_HI für die oberen 4 Bit von Z frei.', bits: 1, value: `${s.zHiBusHit_n}`, stateLabel: lowActiveState(s.zHiBusHit_n), stateTone: lowActiveTone(s.zHiBusHit_n), color: COLORS.bus };
  if (id === 'const-det-b4') return { id, title: 'Bit 4 → NOR (Erkenner Konstante)', fn: 'Gemeinsame Prüfung für 11x00xxx und 10x00xxx: Bit 4 muss 0 sein.', bits: 1, value: `${s.bit4}`, stateLabel: bitState(s.bit4), stateTone: bitTone(s.bit4), color: COLORS.bit4 };
  if (id === 'const-det-b5') return { id, title: 'Bit 5 → NOR (Erkenner Konstante)', fn: 'Gemeinsame Prüfung für 11x00xxx und 10x00xxx: Bit 5 muss 0 sein.', bits: 1, value: `${s.bit5}`, stateLabel: bitState(s.bit5), stateTone: bitTone(s.bit5), color: COLORS.bit5 };
  if (id === 'const-det-b1') return { id, title: 'Bit 1 → NAND3 (Konst LO)', fn: 'Teil der Prüfung auf 11x00xxx: Bit 1 muss 1 sein.', bits: 1, value: `${s.bit1}`, stateLabel: bitState(s.bit1), stateTone: bitTone(s.bit1), color: COLORS.bit1 };
  if (id === 'const-det-b2') return { id, title: 'Bit 2 → NAND3 (Konst LO)', fn: 'Teil der Prüfung auf 11x00xxx: Bit 2 muss 1 sein.', bits: 1, value: `${s.bit2}`, stateLabel: bitState(s.bit2), stateTone: bitTone(s.bit2), color: COLORS.bit2 };
  if (id === 'const-nor-to-nand') return { id, title: 'NOR(4,5) → NAND3 (Konst LO)', fn: 'Ist 1 genau dann, wenn Bit 4 und Bit 5 beide 0 sind.', bits: 1, value: `${s.nor45}`, stateLabel: bitState(s.nor45), stateTone: bitTone(s.nor45), color: COLORS.constWire };
  if (id === 'const-hit-to-und' || id === 'const-hit-to-not') {
    return { id, title: '/LO (NAND3) → Takt-Logik & NOT', fn: 'Active-LOW: Ist 0 bei Konstanten-LO-Befehlen (11x00xxx, schreibt in die unteren 4 Bit von Z).', bits: 1, value: `${s.constHit_n}`, stateLabel: lowActiveState(s.constHit_n), stateTone: lowActiveTone(s.constHit_n), color: COLORS.constWire };
  }
  if (id === 'const-hi-b2-to-not') return { id, title: 'Bit 2 → NOT (Konst HI)', fn: 'Für 10x00xxx muss Bit 2 gleich 0 sein, daher wird es invertiert.', bits: 1, value: `${s.bit2}`, stateLabel: bitState(s.bit2), stateTone: bitTone(s.bit2), color: COLORS.bit2 };
  if (id === 'const-hi-notb2-to-nand') return { id, title: 'NOT(Bit 2) → NAND3 (Konst HI)', fn: 'Ist 1 genau dann, wenn Bit 2 gleich 0 ist (Unterscheidung zu 11x00xxx).', bits: 1, value: `${s.notBit2}`, stateLabel: bitState(s.notBit2), stateTone: bitTone(s.notBit2), color: COLORS.constHi };
  if (id === 'const-hi-b1-to-nand') return { id, title: 'Bit 1 → NAND3 (Konst HI)', fn: 'Teil der Prüfung auf 10x00xxx: Bit 1 muss 1 sein.', bits: 1, value: `${s.bit1}`, stateLabel: bitState(s.bit1), stateTone: bitTone(s.bit1), color: COLORS.bit1 };
  if (id === 'const-hi-nor-to-nand') return { id, title: 'NOR(4,5) → NAND3 (Konst HI)', fn: 'Reused von oben: Ist 1, wenn Bit 4 und Bit 5 beide 0 sind.', bits: 1, value: `${s.nor45}`, stateLabel: bitState(s.nor45), stateTone: bitTone(s.nor45), color: COLORS.constHi };
  if (id === 'const-hi-hit-to-or') return { id, title: '/HI (NAND3) → UND HI & NOT', fn: 'Active-LOW: Ist 0 bei 10x00xxx. Schaltet S_HI=1 (Konstante HI) und gibt CLK Z_HI frei.', bits: 1, value: `${s.constHiHit_n}`, stateLabel: lowActiveState(s.constHiHit_n), stateTone: lowActiveTone(s.constHiHit_n), color: COLORS.constHi };
  if (id === 'const-s-to-157') return { id, title: 'S_LO (NOT) → Umschalter 74HC157 LO', fn: 'Wählt die Quelle für die unteren 4 Bit von Z: 0 = ALU-Ergebnis, 1 = Konstante LO (11x00xxx).', bits: 1, value: `${s.muxS}`, stateLabel: s.muxS === 1 ? '1 → Konstante LO' : '0 → ALU', stateTone: bitTone(s.muxS), color: COLORS.constWire };
  if (id === 'const-hi-s-to-157') return { id, title: 'S_HI (NOT) → Umschalter 74HC157 HI', fn: 'Wählt die Quelle für die oberen 4 Bit von Z: 0 = untere 4 Bit vom Datenbus (00101zzz), 1 = Konstante HI (10x00xxx).', bits: 1, value: `${s.muxHiS}`, stateLabel: s.muxHiS === 1 ? '1 → Konstante HI' : '0 → Bus (unten)', stateTone: bitTone(s.muxHiS), color: COLORS.constHi };
  if (id.startsWith('z-det-') && id !== 'z-det-b4') {
    const i = Number(id.slice(6));
    const b = s.bits[i];
    return { id, title: `Bit ${i + 1} → NOR4 (Erkenner Z→Bus)`, fn: 'Teil der Prüfung auf xxx1 0000: Bits 5–8 müssen alle 0 sein.', bits: 1, value: `${b}`, stateLabel: bitState(b), stateTone: bitTone(b), color: RAIL_COLORS[i] };
  }
  if (id === 'z-det-b4') return { id, title: 'Bit 4 → NAND (Erkenner Z→Bus)', fn: 'Teil der Prüfung auf xxx1 0000: Bit 4 muss 1 sein.', bits: 1, value: `${s.bit4}`, stateLabel: bitState(s.bit4), stateTone: bitTone(s.bit4), color: COLORS.bit4 };
  if (id === 'z-nor-to-nand') return { id, title: 'NOR4 → NAND (Erkenner Z→Bus)', fn: 'Ist 1 genau dann, wenn Bit 5, 6, 7 und 8 alle 0 sind.', bits: 1, value: `${s.nor5678}`, stateLabel: bitState(s.nor5678), stateTone: bitTone(s.nor5678), color: COLORS.bus };
  if (id === 'z-oe') return { id, title: '/OE (NAND) → Zwischenregister Z', fn: 'Active-LOW: Bei 0 legt Zwischenregister Z seinen Wert auf den Datenbus (xxx1 0000).', bits: 1, value: `${s.zOe_n}`, stateLabel: lowActiveState(s.zOe_n), stateTone: lowActiveTone(s.zOe_n), color: COLORS.bus };
  if (id === 'pc-addr') return { id, title: 'Adressbus A0–A7 (PC → RAM)', fn: '8-Bit-Adresse aus dem Programmzähler PC, die bestimmt, welcher RAM-Befehl gerade ausgelesen wird.', bits: 8, value: `${binSpaced8(state.pc)} (${state.pc})`, stateLabel: 'dauerhaft aktiv', stateTone: 'bus', color: COLORS.addr };
  return null;
}

// Reusable crisp SVG logic gate symbol (oriented left->right, origin at top-left of body)
function GateSymbol({
  type,
  x,
  y,
  w = 48,
  h = 34,
  active,
  activeColor = '#059669',
  label,
}: {
  type: 'AND' | 'NAND' | 'OR' | 'NOR' | 'NOT';
  x: number;
  y: number;
  w?: number;
  h?: number;
  active: boolean;
  activeColor?: string;
  label?: string;
}) {
  const stroke = active ? activeColor : '#64748B';
  const fill = active ? `${activeColor}1F` : '#F8FAFC';
  const sw = active ? 2.4 : 1.5;

  let path = '';
  let bubbleX = x + w + 4;
  if (type === 'AND' || type === 'NAND') {
    path = `M ${x} ${y} L ${x + w * 0.52} ${y} A ${h / 2} ${h / 2} 0 0 1 ${x + w * 0.52} ${y + h} L ${x} ${y + h} Z`;
    bubbleX = x + w + 4;
  } else if (type === 'OR' || type === 'NOR') {
    path = `M ${x} ${y} Q ${x + w * 0.62} ${y} ${x + w} ${y + h / 2} Q ${x + w * 0.62} ${y + h} ${x} ${y + h} Q ${x + w * 0.22} ${y + h / 2} ${x} ${y} Z`;
    bubbleX = x + w + 4;
  } else {
    path = `M ${x} ${y + 3} L ${x + w - 4} ${y + h / 2} L ${x} ${y + h - 3} Z`;
    bubbleX = x + w;
  }

  const hasBubble = type === 'NAND' || type === 'NOR' || type === 'NOT';
  const defaultLabel = type === 'AND' ? 'UND' : type === 'OR' ? 'OR' : type === 'NOT' ? 'NOT' : type;
  const shownLabel = label ?? defaultLabel;

  return (
    <g>
      {active && (
        <path
          d={path}
          fill="none"
          stroke={activeColor}
          strokeOpacity={0.28}
          strokeWidth={7}
          strokeLinejoin="round"
        />
      )}
      <path d={path} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
      {hasBubble && (
        <circle
          cx={bubbleX}
          cy={y + h / 2}
          r={4}
          fill={active ? activeColor : '#FFFFFF'}
          stroke={stroke}
          strokeWidth={sw}
        />
      )}
      <text
        x={type === 'NOT' ? x + (w - 4) * 0.34 : x + w * 0.44}
        y={y + h / 2 + 3}
        textAnchor="middle"
        fontSize={type === 'NOT' ? '7.5' : '8.2'}
        fontWeight="700"
        fill={active ? activeColor : '#334155'}
        style={{ fontFamily: 'var(--font-mono)' }}
      >
        {shownLabel}
      </text>
    </g>
  );
}

// Wire path with high-contrast ON/OFF styling AND generous invisible tap target for inspecting segments
function Wire({
  id,
  onPick,
  selected,
  d,
  color,
  width = 2,
  opacity = 1,
  dashed = false,
  active,
  halo = false,
}: {
  id?: string;
  onPick?: (id: string) => void;
  selected?: boolean;
  d: string;
  color: string;
  width?: number;
  opacity?: number;
  dashed?: boolean;
  active?: boolean;
  halo?: boolean;
}) {
  const isOn = active === true;
  const isOff = active === false;
  const strokeColor = isOff ? '#CBD5E1' : color;
  const strokeW = isOn ? Math.max(width + 1.1, 3.0) : isOff ? Math.max(width * 0.72, 1.2) : width;

  return (
    <g
      style={{ opacity, transition: 'opacity 180ms ease' }}
      className={id && onPick ? 'cursor-pointer' : undefined}
      onClick={
        id && onPick
          ? (e) => {
              e.stopPropagation();
              onPick(id);
            }
          : undefined
      }
    >
      {halo && (
        <path
          d={d}
          fill="none"
          stroke="#FAFBFD"
          strokeWidth={strokeW + 4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {selected && (
        <path
          d={d}
          fill="none"
          stroke="#0F766E"
          strokeOpacity={0.35}
          strokeWidth={strokeW + 8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {isOn && !selected && (
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeOpacity={0.28}
          strokeWidth={strokeW + 4.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      <path
        d={d}
        fill="none"
        stroke={strokeColor}
        strokeWidth={strokeW}
        strokeDasharray={dashed ? '5 4' : undefined}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {id && onPick && (
        <path
          d={d}
          fill="none"
          stroke="transparent"
          strokeWidth={14}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ pointerEvents: 'stroke' }}
        />
      )}
    </g>
  );
}

function Dot({
  x,
  y,
  color,
  r = 3.2,
  opacity = 1,
  active,
}: {
  x: number;
  y: number;
  color: string;
  r?: number;
  opacity?: number;
  active?: boolean;
}) {
  const fill = active === false ? '#CBD5E1' : color;
  return (
    <circle
      cx={x}
      cy={y}
      r={active === true ? r + 0.6 : r}
      fill={fill}
      style={{ opacity, transition: 'opacity 180ms ease' }}
    />
  );
}

function StateTag({
  x,
  y,
  text,
  bg,
  fg = '#FFFFFF',
  opacity = 1,
}: {
  x: number;
  y: number;
  text: string;
  bg: string;
  fg?: string;
  opacity?: number;
}) {
  const w = Math.max(text.length * 6.2 + 8, 22);
  return (
    <g style={{ opacity, transition: 'opacity 180ms ease' }} pointerEvents="none">
      <rect x={x - w / 2} y={y - 8} width={w} height={15} rx={3} fill={bg} />
      <text
        x={x}
        y={y + 3}
        textAnchor="middle"
        fontSize="9"
        fontWeight="600"
        fill={fg}
        style={{ fontFamily: 'var(--font-mono)' }}
      >
        {text}
      </text>
    </g>
  );
}

export function SchematicSvg({
  state,
  signals,
  filter,
  selectedId,
  onSelect,
  edgeFlashKey,
  zoom,
  onZoomChange,
  minimal = false,
  fullscreen = false,
  resetSignal = 0,
  onWeiter,
}: SchematicSvgProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // True SVG vector camera center in SVG viewBox units (zero CSS transform scaling -> always crisp Retina vectors!)
  const [center, setCenter] = useState({ x: BASE_W / 2, y: BASE_H / 2 });
  const [isInteracting, setIsInteracting] = useState(false);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);

  const zoomRef = useRef(zoom);
  const centerRef = useRef(center);
  const onZoomChangeRef = useRef(onZoomChange);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    centerRef.current = center;
  }, [center]);
  useEffect(() => {
    onZoomChangeRef.current = onZoomChange;
  }, [onZoomChange]);

  // Screen pixels per SVG unit under preserveAspectRatio="xMidYMid meet"
  const getPxPerUnit = (el: HTMLElement, z: number) => {
    const rect = el.getBoundingClientRect();
    return Math.min(rect.width / (BASE_W / z), rect.height / (BASE_H / z)) || 1;
  };

  const activePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const singleDragStart = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const pinchStart = useRef<{
    dist: number;
    zoom: number;
    anchorSvgX: number;
    anchorSvgY: number;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const resetView = useCallback(() => {
    const nextCenter = { x: BASE_W / 2, y: BASE_H / 2 };
    centerRef.current = nextCenter;
    setCenter(nextCenter);
    zoomRef.current = 1;
    onZoomChangeRef.current(1);
  }, []);

  const firstResetMount = useRef(true);
  useEffect(() => {
    if (firstResetMount.current) {
      firstResetMount.current = false;
      return;
    }
    const nextCenter = { x: BASE_W / 2, y: BASE_H / 2 };
    centerRef.current = nextCenter;
    setCenter(nextCenter);
  }, [resetSignal]);

  // Non-passive wheel & Safari WebKit gesture listeners:
  // - Trackpad/keyboard two-finger pinch -> true viewBox ZOOM around cursor
  // - Trackpad two-finger swipe -> smooth viewBox PAN
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let gestureBaseZoom = 1;
    let gestureAnchorX = BASE_W / 2;
    let gestureAnchorY = BASE_H / 2;
    let gestureMidRelX = 0;
    let gestureMidRelY = 0;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const relX = e.clientX - rect.left - rect.width / 2;
        const relY = e.clientY - rect.top - rect.height / 2;
        const oldZoom = zoomRef.current;
        const nextZoom = clampZoom(oldZoom * Math.exp(-e.deltaY * 0.012));
        if (nextZoom === oldZoom) return;
        const oldScale = getPxPerUnit(el, oldZoom);
        const newScale = getPxPerUnit(el, nextZoom);
        const anchorX = centerRef.current.x + relX / oldScale;
        const anchorY = centerRef.current.y + relY / oldScale;
        const nextCenter = {
          x: anchorX - relX / newScale,
          y: anchorY - relY / newScale,
        };
        zoomRef.current = nextZoom;
        centerRef.current = nextCenter;
        setCenter(nextCenter);
        onZoomChangeRef.current(nextZoom);
      } else {
        const scale = getPxPerUnit(el, zoomRef.current);
        const nextCenter = {
          x: centerRef.current.x + e.deltaX / scale,
          y: centerRef.current.y + e.deltaY / scale,
        };
        centerRef.current = nextCenter;
        setCenter(nextCenter);
      }
    };

    const onGestureStart = (e: Event) => {
      const ge = e as Event & { clientX?: number; clientY?: number };
      if (activePointers.current.size >= 2) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      gestureBaseZoom = zoomRef.current;
      gestureMidRelX = (ge.clientX ?? rect.left + rect.width / 2) - rect.left - rect.width / 2;
      gestureMidRelY = (ge.clientY ?? rect.top + rect.height / 2) - rect.top - rect.height / 2;
      const oldScale = getPxPerUnit(el, gestureBaseZoom);
      gestureAnchorX = centerRef.current.x + gestureMidRelX / oldScale;
      gestureAnchorY = centerRef.current.y + gestureMidRelY / oldScale;
      setIsInteracting(true);
    };

    const onGestureChange = (e: Event) => {
      const ge = e as Event & { scale?: number };
      if (activePointers.current.size >= 2 || typeof ge.scale !== 'number') return;
      e.preventDefault();
      const nextZoom = clampZoom(gestureBaseZoom * ge.scale);
      const newScale = getPxPerUnit(el, nextZoom);
      const nextCenter = {
        x: gestureAnchorX - gestureMidRelX / newScale,
        y: gestureAnchorY - gestureMidRelY / newScale,
      };
      zoomRef.current = nextZoom;
      centerRef.current = nextCenter;
      setCenter(nextCenter);
      onZoomChangeRef.current(nextZoom);
    };

    const onGestureEnd = () => {
      setIsInteracting(false);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart, { passive: false });
    el.addEventListener('gesturechange', onGestureChange, { passive: false });
    el.addEventListener('gestureend', onGestureEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('gestureend', onGestureEnd);
    };
  }, []);

  const beginPinch = (el: HTMLElement) => {
    const pts = Array.from(activePointers.current.values());
    if (pts.length < 2) return;
    const [p1, p2] = pts;
    const rect = el.getBoundingClientRect();
    const midRelX = (p1.x + p2.x) / 2 - rect.left - rect.width / 2;
    const midRelY = (p1.y + p2.y) / 2 - rect.top - rect.height / 2;
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    const oldScale = getPxPerUnit(el, zoomRef.current);
    pinchStart.current = {
      dist,
      zoom: zoomRef.current,
      anchorSvgX: centerRef.current.x + midRelX / oldScale,
      anchorSvgY: centerRef.current.y + midRelY / oldScale,
    };
    singleDragStart.current = null;
    suppressClickRef.current = true;
    setIsInteracting(true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size >= 2) {
      beginPinch(el);
      return;
    }

    singleDragStart.current = {
      x: e.clientX,
      y: e.clientY,
      cx: centerRef.current.x,
      cy: centerRef.current.y,
      moved: false,
    };
    suppressClickRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointers.current.has(e.pointerId)) return;
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size >= 2 && pinchStart.current) {
      const pts = Array.from(activePointers.current.values());
      const [p1, p2] = pts;
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      const midRelX = (p1.x + p2.x) / 2 - rect.left - rect.width / 2;
      const midRelY = (p1.y + p2.y) / 2 - rect.top - rect.height / 2;
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      const nextZoom = clampZoom(pinchStart.current.zoom * (dist / pinchStart.current.dist));
      const newScale = getPxPerUnit(el, nextZoom);
      const nextCenter = {
        x: pinchStart.current.anchorSvgX - midRelX / newScale,
        y: pinchStart.current.anchorSvgY - midRelY / newScale,
      };
      zoomRef.current = nextZoom;
      centerRef.current = nextCenter;
      setCenter(nextCenter);
      onZoomChangeRef.current(nextZoom);
      return;
    }

    const start = singleDragStart.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) > 5) {
      start.moved = true;
      suppressClickRef.current = true;
      setIsInteracting(true);
    }
    if (start.moved) {
      const scale = getPxPerUnit(e.currentTarget, zoomRef.current);
      const nextCenter = {
        x: start.cx - dx / scale,
        y: start.cy - dy / scale,
      };
      centerRef.current = nextCenter;
      setCenter(nextCenter);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointers.current.delete(e.pointerId);
    if (activePointers.current.size === 1) {
      const remaining = Array.from(activePointers.current.values())[0];
      pinchStart.current = null;
      singleDragStart.current = {
        x: remaining.x,
        y: remaining.y,
        cx: centerRef.current.x,
        cy: centerRef.current.y,
        moved: true,
      };
      return;
    }
    if (activePointers.current.size === 0) {
      pinchStart.current = null;
      singleDragStart.current = null;
      setIsInteracting(false);
    }
  };

  const handleClickCapture = (e: React.MouseEvent) => {
    if (suppressClickRef.current) {
      e.stopPropagation();
      e.preventDefault();
      suppressClickRef.current = false;
    }
  };

  // Smooth keyboard navigation: WASD to pan, Arrow keys (+ / -) to zoom in/out
  useEffect(() => {
    const pressed = new Set<string>();
    let rafId: number | null = null;
    let lastTime = 0;

    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const normalize = (key: string) => key.toLowerCase();
    const TRACKED = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '+', '=', '-', '_']);

    const tick = (now: number) => {
      if (pressed.size === 0) {
        rafId = null;
        setIsInteracting(false);
        return;
      }
      const el = containerRef.current;
      const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
      lastTime = now;

      const scale = el ? getPxPerUnit(el, zoomRef.current) : 1;
      const panSpeedSvg = (680 / scale) * dt;
      const zoomSpeed = 1.45 * dt;

      let dcx = 0;
      let dcy = 0;
      let zoomDelta = 0;

      if (pressed.has('w')) dcy -= panSpeedSvg;
      if (pressed.has('s')) dcy += panSpeedSvg;
      if (pressed.has('a')) dcx -= panSpeedSvg;
      if (pressed.has('d')) dcx += panSpeedSvg;

      if (pressed.has('arrowup') || pressed.has('arrowright') || pressed.has('+') || pressed.has('=')) {
        zoomDelta += zoomSpeed;
      }
      if (pressed.has('arrowdown') || pressed.has('arrowleft') || pressed.has('-') || pressed.has('_')) {
        zoomDelta -= zoomSpeed;
      }

      if (dcx !== 0 || dcy !== 0) {
        const nextCenter = { x: centerRef.current.x + dcx, y: centerRef.current.y + dcy };
        centerRef.current = nextCenter;
        setCenter(nextCenter);
      }
      if (zoomDelta !== 0) {
        const nextZoom = clampZoom(zoomRef.current * Math.exp(zoomDelta));
        if (nextZoom !== zoomRef.current) {
          zoomRef.current = nextZoom;
          onZoomChangeRef.current(nextZoom);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.key === '0' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        resetView();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = normalize(e.key);
      if (!TRACKED.has(k)) return;
      e.preventDefault();
      pressed.add(k);
      if (rafId === null) {
        lastTime = 0;
        setIsInteracting(true);
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      pressed.delete(normalize(e.key));
    };

    const onBlur = () => {
      pressed.clear();
      setIsInteracting(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [resetView]);

  const handlePickWire = useCallback((wireId: string) => {
    setSelectedWireId((prev) => (prev === wireId ? null : wireId));
  }, []);

  const selectedWire = selectedWireId ? describeWire(selectedWireId, state, signals) : null;

  const vw = BASE_W / zoom;
  const vh = BASE_H / zoom;
  const vx = center.x - vw / 2;
  const vy = center.y - vh / 2;

  const regRowY = (i: number) => 94 + i * 52;
  const regH = 40;
  const regX = 568;
  const regW = 148;

  const isSelected = (id: ComponentId) => selectedId === id;
  const boxStroke = (id: ComponentId, base = '#94A3B8') => (isSelected(id) ? '#0F766E' : base);
  const boxSw = (id: ComponentId) => (isSelected(id) ? 2.6 : 1.4);

  const busLabel = signals.busDriven ? `${signals.busValue} (${signals.busSource})` : 'Hi-Z';
  const systemClock = (state.clock | signals.haltHit) as Bit;
  const outClock = (state.clock | signals.outHit_n) as Bit;
  const outNorActive = signals.bit1 === 1 && signals.bit2 === 0 && signals.bit3 === 1 && signals.bit4 === 0;
  const haltNorAActive = (signals.bit1 | signals.bit2 | signals.bit3 | signals.bit4) === 0;
  const haltNorBActive = signals.bit5 === 0 && signals.bit6 === 0 && signals.bit7 === 0 && signals.bit8 === 1;

  const opBus = groupOpacity(filter, ['bus']);
  const opIO = groupOpacity(filter, ['io']);
  const opAlu = groupOpacity(filter, ['alu']);
  const opConst = groupOpacity(filter, ['const']);
  const opJump = groupOpacity(filter, ['jump']);
  const opClk = groupOpacity(filter, ['clock']);
  const opRam = groupOpacity(filter, ['io', 'const', 'control', 'jump', 'alu']);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClickCapture={handleClickCapture}
      onClick={() => setSelectedWireId(null)}
      onDoubleClick={resetView}
      className={`schematic-grid relative w-full touch-none select-none overflow-hidden ${
        fullscreen
          ? 'h-full flex-1 min-h-0 border-0 rounded-none'
          : `${minimal ? 'h-[76vh]' : 'h-[68vh]'} min-h-[540px] max-h-[820px] border border-slate-200 rounded-xl`
      } ${isInteracting ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* Pure vector SVG: zoom & pan directly via viewBox -> crisp Retina sharpness at any zoom */}
      <svg
        key={edgeFlashKey}
        viewBox={`${vx} ${vy} ${vw} ${vh}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block edge-flash"
        role="img"
        aria-label="Vollständiger Schaltplan des 8-Bit Breadboard-Computers"
      >
        <defs>
          <marker id="arrowBus" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1 L 7 4 L 0 7 Z" fill={COLORS.bus} />
          </marker>
          <marker id="arrowAlu" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1 L 7 4 L 0 7 Z" fill={COLORS.alu} />
          </marker>
          <marker id="arrowAddr" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1 L 7 4 L 0 7 Z" fill={COLORS.addr} />
          </marker>
        </defs>

        {!minimal && (
          <>
            <text x="58" y="30" fontSize="11" fontWeight="600" fill="#64748B">
              8-Bit Datenbus (alle Register D0–D7, Ausgänge, Z, ALU-Eingang 2, Zähler-Sprungziel)
            </text>
            <text x="1332" y="1088" fontSize="10.5" fontWeight="600" fill="#64748B">
              Steuerlogik — über 8× UND (/A) an den RAM-Leitungen (Bit 1–8)
            </text>
          </>
        )}

        {/* 1. DATENBUS */}
        <Wire id="bus-trunk" onPick={handlePickWire} selected={selectedWireId === 'bus-trunk'} d="M 52 50 L 2180 50" color={COLORS.bus} width={4} active={signals.busDriven} opacity={opBus} />
        <Wire id="bus-to-out-register" onPick={handlePickWire} selected={selectedWireId === 'bus-to-out-register'} d="M 2180 50 L 2180 674" color={COLORS.bus} width={2.8} active={signals.busDriven} opacity={groupOpacity(filter, ['bus', 'io'])} />
        <StateTag x={875} y={32} text={minimal ? (signals.busDriven ? toBin(signals.busValue, 8) : '--------') : `DATENBUS: ${busLabel}`} bg={signals.busDriven ? COLORS.bus : '#64748B'} opacity={opBus} />

        <Wire id="bus-to-pc" onPick={handlePickWire} selected={selectedWireId === 'bus-to-pc'} d="M 52 50 L 52 996 L 178 996" color={COLORS.bus} width={3.2} active={signals.pcLoad_n === 0} opacity={groupOpacity(filter, ['bus', 'jump'])} />
        <Dot x={52} y={50} color={COLORS.bus} r={3.6} opacity={opBus} />
        {!minimal && (
          <text x="60" y="988" fontSize="9.5" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus', 'jump']) }}>
            D0–D7 (Jump-Ziel)
          </text>
        )}

        <Wire id="bus-to-regs" onPick={handlePickWire} selected={selectedWireId === 'bus-to-regs'} d="M 538 50 L 538 478" color={COLORS.bus} width={2.6} active={signals.busDriven} opacity={opBus} />
        <Dot x={538} y={50} color={COLORS.bus} r={3.4} opacity={opBus} />
        {REGISTER_NAMES.map((_, i) => {
          const ry = regRowY(i) + 13;
          const wid = `bus-reg-d-${i}`;
          return (
            <g key={`reg-d-${i}`}>
              <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M 538 ${ry} L ${regX} ${ry}`} color={COLORS.bus} width={1.8} active={signals.inDecTargetIdx === i} opacity={opBus} />
              {i < 7 && <Dot x={538} y={ry} color={COLORS.bus} r={2.5} opacity={opBus} />}
            </g>
          );
        })}

        <Wire id="bus-from-regs" onPick={handlePickWire} selected={selectedWireId === 'bus-from-regs'} d="M 862 50 L 862 478" color={COLORS.bus} width={2.6} active={signals.outDecEnabled} opacity={opBus} />
        <Dot x={862} y={50} color={COLORS.bus} r={3.4} opacity={opBus} />
        {REGISTER_NAMES.map((_, i) => {
          const ry = regRowY(i) + 13;
          const isBuffered = i === 0 || i === 6;
          const startX = isBuffered ? 830 : regX + regW;
          const activeSrc = signals.outDecTargetIdx === i || (i === 7 && signals.jmpHHit_n === 0);
          const wid = `bus-reg-q-${i}`;
          return (
            <g key={`reg-q-${i}`}>
              <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${startX} ${ry} L 862 ${ry}`} color={COLORS.bus} width={isBuffered ? 2 : 1.8} active={activeSrc} opacity={opBus} />
              <Dot x={862} y={ry} color={COLORS.bus} r={2.5} active={activeSrc} opacity={opBus} />
            </g>
          );
        })}

        <Wire id="bus-to-alu" onPick={handlePickWire} selected={selectedWireId === 'bus-to-alu'} d="M 1278 50 L 1278 92 M 1278 126 L 1278 148" color={COLORS.bus} width={2.8} active={signals.busDriven} opacity={groupOpacity(filter, ['bus', 'alu'])} />
        {/* Zusätzlicher 74HC157: untere (A) oder obere (B) 4 Bus-Bits, S = NOT /ZHH */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('mux157'); }} className="cursor-pointer">
          <rect x="1214" y="92" width="128" height="34" rx="6" fill={signals.zhhHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('mux157', signals.zhhHit_n === 0 ? COLORS.bus : '#94A3B8')} strokeWidth={boxSw('mux157')} />
          <text x="1278" y="106" textAnchor="middle" fontSize="8.8" fontWeight="700" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>74HC157 (WAHL)</text>
          <text x="1278" y="119" textAnchor="middle" fontSize="8" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>{signals.selHiS === 1 ? 'S=1 · Bus 4–7' : 'S=0 · Bus 0–3'}</text>
        </g>
        <Dot x={1278} y={50} color={COLORS.bus} r={3.4} opacity={groupOpacity(filter, ['bus', 'alu'])} />
        <text x="1286" y="142" fontSize="9.5" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus', 'alu']) }}>
          {minimal ? toBin(signals.aluB, 4) : `B (${signals.aluB})`}
        </text>

        <Wire id="z-to-bus" onPick={handlePickWire} selected={selectedWireId === 'z-to-bus'} d="M 1690 50 L 1690 156" color={COLORS.bus} width={2.8} active={signals.zOe_n === 0} opacity={groupOpacity(filter, ['bus', 'alu'])} />
        <text x="1698" y="112" fontSize="9.5" fontWeight="600" fill={signals.zOe_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus', 'alu']) }}>
          {minimal ? (signals.zOe_n === 0 ? binSpaced8(state.zReg) : '---- ----') : `Z Q0–Q7 (${signals.zOe_n === 0 ? state.zReg : 'Hi-Z'})`}
        </text>

        {/* 2. RAM RAW OUTPUTS -> 8× UND (/A) GATE -> 8-BIT INSTRUCTION BUS */}
        {RAIL_Y.map((ry, i) => {
          const rawVal = (signals.instruction >> (7 - i)) & 1;
          const bitVal = signals.bits[i];
          const ramX = 200 + i * 27;
          const c = RAIL_COLORS[i];
          const isRawOn = rawVal === 1;
          const isOn = bitVal === 1;
          const wid = `rail-${i}`;
          const sel = selectedWireId === wid;
          const rawPath = `M ${ramX} 796 L ${ramX} 716`;
          const gatedPath = `M ${ramX} 692 L ${ramX} ${ry} L 2170 ${ry}`;
          return (
            <g key={wid} style={{ opacity: opRam, transition: 'opacity 180ms ease' }}>
              {/* Raw RAM bit (stays live even during ADDR-Phase!) */}
              <path d={rawPath} fill="none" stroke={isRawOn ? (signals.isAddrByte ? COLORS.jump : c) : '#CBD5E1'} strokeWidth={isRawOn ? 2.6 : 1.25} strokeLinecap="round" />
              {/* Gated command-bus bit (0000 0000 during ADDR-Phase!) */}
              <g
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePickWire(wid);
                }}
              >
                {sel && (
                  <path d={gatedPath} fill="none" stroke="#0F766E" strokeOpacity={0.35} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" />
                )}
                {isOn && !sel && (
                  <path d={gatedPath} fill="none" stroke={c} strokeOpacity={0.24} strokeWidth={6.8} strokeLinecap="round" strokeLinejoin="round" />
                )}
                <path d={gatedPath} fill="none" stroke={isOn ? c : '#CBD5E1'} strokeWidth={isOn ? 2.9 : 1.25} strokeLinecap="round" strokeLinejoin="round" />
                <path d={gatedPath} fill="none" stroke="transparent" strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'stroke' }} />
                <Dot x={ramX} y={ry} color={c} r={3} active={isOn} />
                <text x={190} y={ry + 3} textAnchor="end" fontSize="9.5" fontWeight={isOn ? '700' : '500'} fill={isOn ? c : '#94A3B8'} style={{ fontFamily: 'var(--font-mono)' }}>
                  {minimal ? `B${i + 1}: ${bitVal}` : `${RAIL_LABELS[i]} = ${bitVal}`}
                </text>
              </g>
            </g>
          );
        })}

        {/* 8× UND (/A) Command-Bus Mask (2× 74HC08) */}
        <g
          className="cursor-pointer"
          style={{ opacity: opRam, transition: 'opacity 180ms ease' }}
          onClick={(e) => {
            e.stopPropagation();
            handlePickWire('addr-gate');
          }}
        >
          <rect
            x="184"
            y="692"
            width="220"
            height="24"
            rx="5"
            fill={signals.isAddrByte ? '#FCE7F3' : '#F8FAFC'}
            stroke={selectedWireId === 'addr-gate' ? '#0F766E' : signals.isAddrByte ? COLORS.jump : '#64748B'}
            strokeWidth={signals.isAddrByte || selectedWireId === 'addr-gate' ? 2.2 : 1.4}
          />
          <text
            x="294"
            y="707.5"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fill={signals.isAddrByte ? COLORS.jump : '#334155'}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {signals.isAddrByte ? '8× UND (/A=0) → 0000 0000 (NOP)' : '8× UND (/A=1) · 2× 74HC08'}
          </text>
        </g>

        {/* 74HC244 Buffer (Raw RAM 8-Bit Address -> Datenbus -> PC D0-D7, /OE = /A) */}
        <g
          className="cursor-pointer"
          style={{ opacity: groupOpacity(filter, ['jump', 'bus', 'control']), transition: 'opacity 180ms ease' }}
          onClick={(e) => {
            e.stopPropagation();
            handlePickWire('ram-buf-244');
          }}
        >
          {/* Raw 8-bit tap from RAM outputs (before 8× UND!) into 74HC244 */}
          <Wire id="ram-buf-244" onPick={handlePickWire} selected={selectedWireId === 'ram-buf-244'} d="M 389 756 L 154 756" color={COLORS.jump} width={2.4} active={signals.isAddrByte} halo opacity={groupOpacity(filter, ['jump', 'bus', 'control'])} />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <Dot key={`raw-tap-${i}`} x={200 + i * 27} y={756} color={signals.isAddrByte ? COLORS.jump : '#94A3B8'} r={2.2} active={signals.isAddrByte} />
          ))}
          {/* Output to bus-to-pc */}
          <Wire id="ram-buf-244" onPick={handlePickWire} selected={selectedWireId === 'ram-buf-244'} d="M 70 756 L 52 756" color={COLORS.jump} width={2.8} active={signals.isAddrByte} opacity={groupOpacity(filter, ['jump', 'bus', 'control'])} />
          <Dot x={52} y={756} color={COLORS.jump} r={3.1} active={signals.isAddrByte} opacity={groupOpacity(filter, ['jump', 'bus', 'control'])} />
          {/* /OE = /A control wire */}
          <Wire id="ram-buf-244" onPick={handlePickWire} selected={selectedWireId === 'ram-buf-244'} d="M 416 704 L 416 724 L 112 724 L 112 734" color="#059669" width={1.5} active={signals.isAddrByte} dashed halo opacity={groupOpacity(filter, ['jump', 'control'])} />
          <Dot x={416} y={704} color="#059669" r={2.3} active={!signals.isAddrByte} />
          <rect
            x="70"
            y="734"
            width="84"
            height="44"
            rx="5"
            fill={signals.isAddrByte ? '#FCE7F3' : '#FFFFFF'}
            stroke={selectedWireId === 'ram-buf-244' ? '#0F766E' : signals.isAddrByte ? COLORS.jump : '#64748B'}
            strokeWidth={signals.isAddrByte || selectedWireId === 'ram-buf-244' ? 2.2 : 1.4}
          />
          <text x="112" y="751" textAnchor="middle" fontSize="8.3" fontWeight="700" fill={signals.isAddrByte ? COLORS.jump : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>
            74HC244
          </text>
          <text x="112" y="763" textAnchor="middle" fontSize="7" fontWeight="600" fill={signals.isAddrByte ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
            RAM→Bus
          </text>
          <text x="112" y="773" textAnchor="middle" fontSize="6.9" fontWeight="700" fill={signals.isAddrByte ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
            {`/OE=/A=${signals.isAddrByte ? 0 : 1}`}
          </text>
        </g>

        {/* 3. INPUT-DECODER WIRES */}
        {[0, 1, 2, 3].map((i) => {
          const tapX = 226 + i * 16;
          const targetY = 175 + i * 22;
          const wid = `indec-tap-${i}`;
          return (
            <g key={wid}>
              <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${tapX} ${RAIL_Y[i]} L ${tapX} ${targetY} L 298 ${targetY}`} color={RAIL_COLORS[i]} width={1.7} active={signals.bits[i] === 1} opacity={opIO} />
              <Dot x={tapX} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.8} active={signals.bits[i] === 1} opacity={opIO} />
            </g>
          );
        })}
        <Wire id="clk-to-indec" onPick={handlePickWire} selected={selectedWireId === 'clk-to-indec'} d="M 152 1084 L 152 288 L 298 288" color={COLORS.clk} width={1.9} active={systemClock === 1} opacity={groupOpacity(filter, ['clock', 'io'])} />
        <Dot x={152} y={1084} color={COLORS.clk} r={3} active={systemClock === 1} opacity={groupOpacity(filter, ['clock', 'io'])} />

        {REGISTER_NAMES.map((_, i) => {
          const yOut = 148 + i * 24;
          const laneX = 446 + i * 8;
          const regClkY = regRowY(i) + 29;
          const isLow = signals.inDecY[i] === 0;
          const isTarget = signals.inDecTargetIdx === i;
          const wid = `indec-y-${i}`;
          return (
            <Wire key={wid} id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M 426 ${yOut} L ${laneX} ${yOut} L ${laneX} ${regClkY} L ${regX} ${regClkY}`} color={isLow ? COLORS.bit4 : isTarget ? '#6366F1' : '#94A3B8'} width={isLow ? 2.4 : isTarget ? 1.8 : 1.2} active={isLow} opacity={opIO} />
          );
        })}

        {/* 4. OUTPUT-DECODER WIRES */}
        {[4, 5, 6, 7].map((i) => {
          const tapX = 1106 + (i - 4) * 14;
          const targetY = 185 + (i - 4) * 24;
          const wid = `outdec-tap-${i}`;
          return (
            <g key={wid}>
              <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${tapX} ${RAIL_Y[i]} L ${tapX} ${targetY} L 1084 ${targetY}`} color={RAIL_COLORS[i]} width={1.7} active={signals.bits[i] === 1} opacity={opIO} />
              <Dot x={tapX} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.8} active={signals.bits[i] === 1} opacity={opIO} />
            </g>
          );
        })}

        {REGISTER_NAMES.map((_, i) => {
          const yOut = 148 + i * 24;
          const laneX = 946 - i * 8;
          const isBuffered = i === 0 || i === 6;
          const destX = isBuffered ? 798 : regX + regW;
          const destY = isBuffered ? regRowY(i) + 33 : regRowY(i) + 29;
          const isLow = signals.outDecY[i] === 0;
          const wid = `outdec-y-${i}`;
          return (
            <Wire key={wid} id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M 956 ${yOut} L ${laneX} ${yOut} L ${laneX} ${destY} L ${destX} ${destY}`} color={isLow ? COLORS.bit5 : '#94A3B8'} width={isLow ? 2.4 : 1.15} active={isLow} halo={isLow} opacity={opIO} />
          );
        })}

        {/* 5. PERMANENT CONNECTIONS */}
        <Wire id="a-to-alu" onPick={handlePickWire} selected={selectedWireId === 'a-to-alu'} d="M 716 112 L 738 112 L 738 78 L 1166 78 L 1166 188 L 1196 188" color={COLORS.alu} width={2.3} active={signals.aluHit_n === 0 || signals.aluA !== 0} halo opacity={opAlu} />
        <text x="960" y="72" textAnchor="middle" fontSize="9.5" fontWeight="600" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)', opacity: opAlu }}>
          {minimal ? `A: ${toBin(signals.aluA, 4)}` : `A (Bit 0–3 = ${signals.aluA}) immer an ALU`}
        </text>

        <Wire id="g-to-alu" onPick={handlePickWire} selected={selectedWireId === 'g-to-alu'} d="M 716 424 L 742 424 L 742 496 L 1154 496 L 1154 274 L 1196 274" color={COLORS.alu} width={2.1} active={signals.aluHit_n === 0} dashed halo opacity={opAlu} />
        <text x="962" y="490" textAnchor="middle" fontSize="9.5" fontWeight="600" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)', opacity: opAlu }}>
          {minimal ? `OP: ${toBin(signals.aluOp, 3)}` : `G (OP0–OP2 = ${toBin(signals.aluOp, 3)} / ${ALU_OP_NAMES[signals.aluOp]}) immer an ALU`}
        </text>

        <Wire id="alu-to-157" onPick={handlePickWire} selected={selectedWireId === 'alu-to-157'} d="M 1356 210 L 1384 210 L 1384 158 L 1388 158 M 1434 166 L 1442 166" color={COLORS.alu} width={2.6} active={signals.aluHit_n === 0} opacity={opAlu} />
        <text x="1413" y="158" textAnchor="middle" fontSize="8.5" fontWeight="600" fill={signals.aluHit_n === 0 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)', opacity: opAlu }}>
          {minimal ? `R:${toBin(signals.aluResult, 4)}` : `R0–3 (${signals.aluResult})`}
        </text>
        {/* 74HC157 DIR: A = ALU-Ergebnis, B = Ausgang des ersten Umschalters (ZLH, ZLL) */}
        <path d="M 1370 180 L 1388 180" fill="none" stroke={signals.muxDirS === 1 ? COLORS.bus : '#94A3B8'} strokeWidth="2" />
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('mux157'); }} className="cursor-pointer">
          <rect x="1388" y="146" width="46" height="42" rx="5" fill={signals.muxDirS === 1 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('mux157', signals.muxDirS === 1 ? COLORS.bus : '#94A3B8')} strokeWidth={boxSw('mux157')} />
          <text x="1411" y="162" textAnchor="middle" fontSize="8" fontWeight="700" fill="#334155">157 DIR</text>
          <text x="1411" y="178" textAnchor="middle" fontSize="8" fontWeight="700" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>S={signals.muxDirS}</text>
        </g>

        {/* Erkenner ZHH 010 01: NOR4(B1, NOT B2, B3, B4) -> NAND mit B5 -> /ZHH; NOT /ZHH -> S */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('mux157'); }} className="cursor-pointer">
          <rect x="1384" y="66" width="190" height="46" rx="6" fill={signals.zhhHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={signals.zhhHit_n === 0 ? COLORS.bus : '#94A3B8'} />
          <text x="1479" y="80" textAnchor="middle" fontSize="8.8" fontWeight="700" fill="#1E293B">Erkenner ZHH · ZLH · ZLL</text>
          <text x="1479" y="93" textAnchor="middle" fontSize="7.4" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>01001 · 01101 · 10001 (Bit 1–5)</text>
          <text x="1479" y="105" textAnchor="middle" fontSize="8" fontWeight="700" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>{`/ZHH=${signals.zhhHit_n} /ZLH=${signals.zlhHit_n} /ZLL=${signals.zllHit_n}`}</text>
        </g>
        <path d="M 1384 109 L 1342 109" fill="none" stroke={signals.zhhHit_n === 0 ? COLORS.bus : '#94A3B8'} strokeWidth="1.8" />
        {/* Datenbus (untere 4 Bit) directly into 74HC157 HI InA (for 001 01 zzz -> ZHI) */}
        {/* Datenbus (untere 4 Bit) directly into 74HC157 HI InA (for 001 01 zzz -> ZHI) */}
        <Wire id="bus-to-157-hi" onPick={handlePickWire} selected={selectedWireId === 'bus-to-157-hi'} d="M 1278 138 L 1370 138 L 1370 290 L 1442 290" color={COLORS.bus} width={2.2} active={signals.zHiBusHit_n === 0 || signals.zhhHit_n === 0} halo opacity={groupOpacity(filter, ['bus', 'const'])} />
        <Dot x={1278} y={138} color={COLORS.bus} r={3.2} active={signals.zHiBusHit_n === 0 || signals.zhhHit_n === 0} opacity={groupOpacity(filter, ['bus', 'const'])} />
        <text x="1376" y="160" fontSize="8.4" fontWeight="600" fill={signals.zHiBusHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus', 'const']) }}>
          {minimal ? toBin(signals.aluB, 4) : `→ HI (${signals.aluB})`}
        </text>

        <Wire id="alu-to-zero-nor" onPick={handlePickWire} selected={selectedWireId === 'alu-to-zero-nor'} d="M 1384 210 L 1384 338 L 1226 338 L 1226 406 L 1244 406" color={COLORS.zero} width={1.9} active={signals.aluZeroNow === 1 || signals.aluHit_n === 0} halo opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />
        <Dot x={1384} y={210} color={COLORS.zero} r={3} active={signals.aluZeroNow === 1 || signals.aluHit_n === 0} opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />

        <Wire id="alu-cout-to-ff" onPick={handlePickWire} selected={selectedWireId === 'alu-cout-to-ff'} d="M 1356 266 L 1396 266 L 1396 364 L 1364 364 L 1364 388" color={COLORS.carry} width={2} active={signals.aluCout === 1} halo opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />
        <polygon points="1364,388 1360,381 1368,381" fill={signals.aluCout === 1 ? COLORS.carry : '#CBD5E1'} pointerEvents="none" />
        <text x="1364" y="356" textAnchor="middle" fontSize="8.2" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['alu', 'clock', 'jump']) }}>
          {minimal ? `${signals.aluCout}` : `Cout=${signals.aluCout}`}
        </text>

        {/* Carry-FF Q OUT strictly at x=1384 (CLK IN is at x=1344) */}
        <Wire id="carry-to-cin" onPick={handlePickWire} selected={selectedWireId === 'carry-to-cin'} d="M 1384 468 L 1384 484 L 1172 484 L 1172 246 L 1196 246" color={COLORS.carry} width={2} active={state.carryFlag === 1} halo opacity={groupOpacity(filter, ['alu', 'clock'])} />
        <polygon points="1384,477 1380,470 1388,470" fill={state.carryFlag === 1 ? COLORS.carry : '#CBD5E1'} pointerEvents="none" />
        {!minimal && (
          <text x="1182" y="240" fontSize="8.5" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['alu', 'clock']) }}>
            Cin
          </text>
        )}

        <Wire id="carry-to-151" onPick={handlePickWire} selected={selectedWireId === 'carry-to-151'} d="M 1384 484 L 1384 522 L 502 522 L 502 868 L 534 868" color={COLORS.carry} width={1.7} active={state.carryFlag === 1} halo opacity={groupOpacity(filter, ['jump', 'clock'])} />
        <Dot x={1384} y={484} color={COLORS.carry} r={3} active={state.carryFlag === 1} opacity={groupOpacity(filter, ['jump', 'clock'])} />
        <text x="920" y="517" fontSize="8.5" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['jump', 'clock']) }}>
          {minimal ? `${state.carryFlag}` : `Carry Q (${state.carryFlag}) → 4:1 Mux (10)`}
        </text>

        <Wire id="zero-nor-to-ff" onPick={handlePickWire} selected={selectedWireId === 'zero-nor-to-ff'} d="M 1296 406 L 1468 406" color={COLORS.zero} width={1.8} active={signals.aluZeroNow === 1} opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />
        <polygon points="1468,406 1461,402 1461,410" fill={signals.aluZeroNow === 1 ? COLORS.zero : '#CBD5E1'} pointerEvents="none" />

        {/* Zero-FF Q OUT strictly at x=1532 (40px away from CLK IN at x=1492!) */}
        <Wire id="zero-to-151" onPick={handlePickWire} selected={selectedWireId === 'zero-to-151'} d="M 1532 468 L 1532 538 L 484 538 L 484 850 L 534 850" color={COLORS.zero} width={1.7} active={state.zeroFlag === 1} halo opacity={groupOpacity(filter, ['jump', 'clock'])} />
        <polygon points="1532,477 1528,470 1536,470" fill={state.zeroFlag === 1 ? COLORS.zero : '#CBD5E1'} pointerEvents="none" />
        <text x="920" y="533" fontSize="8.5" fontWeight="600" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['jump', 'clock']) }}>
          {minimal ? `${state.zeroFlag}` : `Zero Q (${state.zeroFlag}) → 4:1 Mux (01)`}
        </text>

        {/* 74HC157 LO -> Z D0-D3 */}
        <Wire id="mux157-to-z" onPick={handlePickWire} selected={selectedWireId === 'mux157-to-z'} d="M 1554 182 L 1616 182" color={signals.muxS === 1 ? COLORS.constWire : COLORS.alu} width={2.8} active={signals.zClkEnable_n === 0} opacity={groupOpacity(filter, ['alu', 'const'])} />
        <text x="1585" y="174" textAnchor="middle" fontSize="9" fontWeight="600" fill={signals.muxS === 1 ? COLORS.constWire : COLORS.alu} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['alu', 'const']) }}>
          {minimal ? toBin(signals.muxOut, 4) : `${signals.muxOut}`}
        </text>

        {/* 74HC157 HI -> Z D4-D7 */}
        <Wire id="mux157-hi-to-z" onPick={handlePickWire} selected={selectedWireId === 'mux157-hi-to-z'} d="M 1554 296 L 1616 296" color={signals.muxHiS === 1 ? COLORS.constHi : COLORS.bus} width={2.8} active={signals.zHiClkEnable_n === 0} halo opacity={groupOpacity(filter, ['bus', 'const'])} />
        <text x="1585" y="288" textAnchor="middle" fontSize="9" fontWeight="600" fill={signals.muxHiS === 1 ? COLORS.constHi : COLORS.bus} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus', 'const']) }}>
          {minimal ? toBin(signals.muxHiOut, 4) : `${signals.muxHiOut}`}
        </text>

        {/* 4-bit Constant wires (Bit 3, 6, 7, 8) feeding BOTH 74HC157 LO and 74HC157 HI */}
        {[
          { rail: 2, yLo: 184, yHi: 310, dx: 0 },
          { rail: 5, yLo: 190, yHi: 316, dx: 8 },
          { rail: 6, yLo: 196, yHi: 322, dx: 16 },
          { rail: 7, yLo: 202, yHi: 328, dx: 24 },
        ].map(({ rail, yLo, yHi, dx }, idx) => {
          const wid = `const-b-${idx}`;
          const rx = 1404 + dx;
          return (
            <g key={wid}>
              <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${rx} ${RAIL_Y[rail]} L ${rx} ${yLo} L 1442 ${yLo}`} color={COLORS.constWire} width={1.45} active={signals.bits[rail] === 1} opacity={opConst} />
              <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${rx} ${yHi} L 1442 ${yHi}`} color={COLORS.constHi} width={1.45} active={signals.bits[rail] === 1} opacity={opConst} />
              <Dot x={rx} y={RAIL_Y[rail]} color={COLORS.constWire} r={2.5} active={signals.bits[rail] === 1} opacity={opConst} />
              <Dot x={rx} y={yHi} color={COLORS.constHi} r={2.1} active={signals.bits[rail] === 1} opacity={opConst} />
            </g>
          );
        })}
        <text x="1438" y="360" textAnchor="middle" fontSize="7.8" fontWeight="600" fill={COLORS.constWire} style={{ fontFamily: 'var(--font-mono)', opacity: opConst }}>
          {minimal ? toBin(signals.constVal, 4) : `B3,6,7,8 (${signals.constVal})`}
        </text>

        {/* 6. BOTTOM CONTROL LOGIC BACKGROUNDS (BEHIND ALL WIRES) */}
        <g pointerEvents="none">
          <rect x="476" y="742" width="334" height={minimal ? '216' : '282'} rx="10" fill={signals.pcLoad_n === 0 ? '#FDF2F8' : '#FFFFFF'} stroke={boxStroke('jumpLogic', signals.pcLoad_n === 0 ? COLORS.jump : '#CBD5E1')} strokeWidth={boxSw('jumpLogic')} />
          <rect x="840" y="742" width="230" height={minimal ? '138' : '162'} rx="10" fill={signals.aluHit_n === 0 ? '#F5F3FF' : '#FFFFFF'} stroke={boxStroke('detAlu', signals.aluHit_n === 0 ? COLORS.alu : '#CBD5E1')} strokeWidth={boxSw('detAlu')} />
          <rect x="840" y="928" width="230" height="128" rx="10" fill={signals.zHiBusHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('detZHi', signals.zHiBusHit_n === 0 ? COLORS.bus : '#CBD5E1')} strokeWidth={boxSw('detZHi')} />
          <rect x="1102" y="842" width="184" height="214" rx="10" fill="#FFFFFF" stroke={boxStroke('clockLogic', '#94A3B8')} strokeWidth={boxSw('clockLogic')} />
          <rect x="1332" y="742" width="212" height={minimal ? '138' : '162'} rx="10" fill={signals.constHit_n === 0 ? '#FFF7ED' : '#FFFFFF'} stroke={boxStroke('detConst', signals.constHit_n === 0 ? COLORS.constWire : '#CBD5E1')} strokeWidth={boxSw('detConst')} />
          <rect x="1332" y="928" width="212" height="128" rx="10" fill={signals.constHiHit_n === 0 ? '#FFFBEB' : '#FFFFFF'} stroke={boxStroke('detConst', signals.constHiHit_n === 0 ? COLORS.constHi : '#CBD5E1')} strokeWidth={boxSw('detConst')} />
          <rect x="1564" y="742" width="234" height={minimal ? '138' : '162'} rx="10" fill={signals.zOe_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('detZ', signals.zOe_n === 0 ? COLORS.bus : '#CBD5E1')} strokeWidth={boxSw('detZ')} />
        </g>

        {/* --- BLOCK A WIRES (New 001000xx 2-Byte Jump Next + 00100100 JMP H) --- */}
        <Wire id="jmp-s-0" onPick={handlePickWire} selected={selectedWireId === 'jmp-s-0'} d={`M 566 ${RAIL_Y[6]} L 566 772`} color={COLORS.bit7} width={1.6} active={signals.bit7 === 1} opacity={opJump} />
        <Dot x={566} y={RAIL_Y[6]} color={COLORS.bit7} r={2.7} active={signals.bit7 === 1} opacity={opJump} />
        <Wire id="jmp-s-1" onPick={handlePickWire} selected={selectedWireId === 'jmp-s-1'} d={`M 594 ${RAIL_Y[7]} L 594 772`} color={COLORS.bit8} width={1.6} active={signals.bit8 === 1} opacity={opJump} />
        <Dot x={594} y={RAIL_Y[7]} color={COLORS.bit8} r={2.7} active={signals.bit8 === 1} opacity={opJump} />
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const tx = 664 + i * 16;
          return (
            <g key={`jmp-p-${i}`}>
              <Wire id="jmp-prefix-in" onPick={handlePickWire} selected={selectedWireId === 'jmp-prefix-in'} d={`M ${tx} ${RAIL_Y[i]} L ${tx} 772`} color={RAIL_COLORS[i]} width={1.3} active={signals.bits[i] === 1} opacity={opJump} />
              <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.2} active={signals.bits[i] === 1} opacity={opJump} />
            </g>
          );
        })}
        {/* Block A internal wires (FF J, FF A, CLK, UND, NOR, /LOAD, A -> NOT -> 8x UND) are rendered on top inside Foreground Group A below */}

        {/* --- BLOCK B WIRES --- */}
        {[0, 1, 2, 3].map((i) => {
          const tx = 860 + i * 16;
          const gy = 796 + i * 9;
          const wid = `alu-det-${i}`;
          return (
            <g key={wid}>
              <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${tx} ${RAIL_Y[i]} L ${tx} ${gy} L 928 ${gy}`} color={RAIL_COLORS[i]} width={1.5} active={signals.bits[i] === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
              <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.6} active={signals.bits[i] === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
            </g>
          );
        })}
        <Wire id="alu-det-b5" onPick={handlePickWire} selected={selectedWireId === 'alu-det-b5'} d={`M 992 ${RAIL_Y[4]} L 992 830 L 1004 830`} color={COLORS.bit5} width={1.5} active={signals.bit5 === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
        <Dot x={992} y={RAIL_Y[4]} color={COLORS.bit5} r={2.6} active={signals.bit5 === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
        <Wire id="alu-nor-to-nand" onPick={handlePickWire} selected={selectedWireId === 'alu-nor-to-nand'} d="M 980 809 L 1004 809" color={COLORS.alu} width={1.8} active={signals.nor1234 === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
        <Wire id="alu-hit-to-ff" onPick={handlePickWire} selected={selectedWireId === 'alu-hit-to-ff'} d="M 1056 820 L 1094 820 L 1094 942 L 1168 942" color={COLORS.alu} width={2.0} active={signals.aluHit_n === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
        <Wire id="alu-hit-to-und" onPick={handlePickWire} selected={selectedWireId === 'alu-hit-to-und'} d="M 1094 868 L 1118 868" color={COLORS.alu} width={2.0} active={signals.aluHit_n === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
        <Dot x={1094} y={868} color={COLORS.alu} r={3} active={signals.aluHit_n === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />

        {/* --- BLOCK B2 WIRES (Erkenner 00101: Bus[3:0] -> Z[7:4]) --- */}
        {[
          { rail: 0, x: 850, y: 971 },
          { rail: 1, x: 866, y: 980 },
          { rail: 3, x: 882, y: 989 },
        ].map(({ rail, x, y }) => (
          <g key={`zhi-nor-${rail}`}>
            <Wire id="zhi-det-in" onPick={handlePickWire} selected={selectedWireId === 'zhi-det-in'} d={`M ${x} ${RAIL_Y[rail]} L ${x} ${y} L 928 ${y}`} color={RAIL_COLORS[rail]} width={1.35} active={signals.bits[rail] === 1} opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />
            <Dot x={x} y={RAIL_Y[rail]} color={RAIL_COLORS[rail]} r={2.3} active={signals.bits[rail] === 1} opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />
          </g>
        ))}
        <Wire id="zhi-det-in" onPick={handlePickWire} selected={selectedWireId === 'zhi-det-in'} d={`M 898 ${RAIL_Y[2]} L 898 1004 L 1004 1004`} color={COLORS.bit3} width={1.35} active={signals.bit3 === 1} halo opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />
        <Dot x={898} y={RAIL_Y[2]} color={COLORS.bit3} r={2.3} active={signals.bit3 === 1} opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />
        <Wire id="zhi-det-in" onPick={handlePickWire} selected={selectedWireId === 'zhi-det-in'} d="M 992 830 L 992 994 L 1004 994" color={COLORS.bit5} width={1.35} active={signals.bit5 === 1} halo opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />
        <Dot x={992} y={830} color={COLORS.bit5} r={2.4} active={signals.bit5 === 1} opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />
        <Wire id="zhi-det-in" onPick={handlePickWire} selected={selectedWireId === 'zhi-det-in'} d="M 976 980 L 1004 980" color={COLORS.bus} width={1.7} active={(signals.bit1 | signals.bit2 | signals.bit4) === 0} opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />
        <Wire id="zhi-hit-to-und" onPick={handlePickWire} selected={selectedWireId === 'zhi-hit-to-und'} d="M 1054 994 L 1118 994" color={COLORS.bus} width={1.9} active={signals.zHiBusHit_n === 1} opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />

        {/* --- BLOCK C WIRES --- */}
        <Wire id="clk-trunk" onPick={handlePickWire} selected={selectedWireId === 'clk-trunk'} d="M 140 1084 L 1220 1084" color={COLORS.clk} width={2.2} active={systemClock === 1} opacity={opClk} />
        <Wire id="clk-to-or-ff" onPick={handlePickWire} selected={selectedWireId === 'clk-to-or-ff'} d="M 1156 1084 L 1156 962 L 1168 962" color={COLORS.clk} width={2.0} active={systemClock === 1} opacity={opClk} />
        <Dot x={1156} y={1084} color={COLORS.clk} r={3} active={systemClock === 1} opacity={opClk} />
        <Wire id="clk-to-or-z" onPick={handlePickWire} selected={selectedWireId === 'clk-to-or-z'} d="M 1220 1084 L 1220 894 L 1228 894" color={COLORS.clk} width={2.0} active={systemClock === 1} halo opacity={opClk} />
        <Wire id="clk-to-or-z-hi" onPick={handlePickWire} selected={selectedWireId === 'clk-to-or-z-hi'} d="M 1220 1022 L 1228 1022" color={COLORS.clk} width={2.0} active={systemClock === 1} opacity={opClk} />
        <Dot x={1220} y={1022} color={COLORS.clk} r={2.8} active={systemClock === 1} opacity={opClk} />
        <Wire id="clk-to-pc" onPick={handlePickWire} selected={selectedWireId === 'clk-to-pc'} d="M 178 1038 L 152 1038" color={COLORS.clk} width={1.9} active={systemClock === 1} opacity={opClk} />
        <Dot x={152} y={1038} color={COLORS.clk} r={2.8} active={systemClock === 1} opacity={opClk} />
        <Wire id="und-to-or-z" onPick={handlePickWire} selected={selectedWireId === 'und-to-or-z'} d="M 1160 877 L 1228 877" color="#059669" width={2.0} active={signals.zClkEnable_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'alu', 'const'])} />
        <Wire id="und-hi-to-or-z" onPick={handlePickWire} selected={selectedWireId === 'und-hi-to-or-z'} d="M 1160 1006 L 1228 1006" color={COLORS.constHi} width={2.0} active={signals.zHiClkEnable_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'const', 'bus'])} />
        {/* Gated Flag Clock (CLK FF) strictly enters Carry-FF CLK (x=1344) and Zero-FF CLK (x=1492) */}
        <Wire id="clk-flags" onPick={handlePickWire} selected={selectedWireId === 'clk-flags'} d="M 1210 952 L 1296 952 L 1296 476 L 1492 476 L 1492 468" color={COLORS.carry} width={2.0} active={signals.clkFlags === 1} halo opacity={groupOpacity(filter, ['clock', 'alu'])} />
        <Wire id="clk-flags" onPick={handlePickWire} selected={selectedWireId === 'clk-flags'} d="M 1344 476 L 1344 468" color={COLORS.carry} width={2.0} active={signals.clkFlags === 1} opacity={groupOpacity(filter, ['clock', 'alu'])} />
        <polygon points="1344,468 1340,474 1348,474" fill={signals.clkFlags === 1 ? COLORS.carry : '#CBD5E1'} pointerEvents="none" />
        <polygon points="1492,468 1488,474 1496,474" fill={signals.clkFlags === 1 ? COLORS.carry : '#CBD5E1'} pointerEvents="none" />
        <Dot x={1344} y={476} color={COLORS.carry} r={2.8} active={signals.clkFlags === 1} opacity={groupOpacity(filter, ['clock', 'alu'])} />
        <Wire id="clk-z" onPick={handlePickWire} selected={selectedWireId === 'clk-z'} d="M 1270 886 L 1312 886 L 1312 508 L 1694 508 L 1694 336" color="#059669" width={2.0} active={signals.clkZ === 1} halo opacity={groupOpacity(filter, ['clock', 'alu', 'const'])} />
        <StateTag x={1694} y={362} text={minimal ? `${signals.clkZ}` : `LO=${signals.clkZ}`} bg={signals.clkZ === 0 ? '#059669' : '#64748B'} opacity={groupOpacity(filter, ['clock', 'alu', 'const'])} />
        <Wire id="clk-z-hi" onPick={handlePickWire} selected={selectedWireId === 'clk-z-hi'} d="M 1270 1014 L 1322 1014 L 1322 496 L 1742 496 L 1742 336" color={COLORS.constHi} width={2.0} active={signals.clkZHi === 1} halo opacity={groupOpacity(filter, ['clock', 'const', 'bus'])} />
        <StateTag x={1742} y={362} text={minimal ? `${signals.clkZHi}` : `HI=${signals.clkZHi}`} bg={signals.clkZHi === 0 ? COLORS.constHi : '#64748B'} opacity={groupOpacity(filter, ['clock', 'const', 'bus'])} />

        {/* --- BLOCK D WIRES (Konst LO 11x00) --- */}
        <Wire id="const-det-b4" onPick={handlePickWire} selected={selectedWireId === 'const-det-b4'} d={`M 1348 ${RAIL_Y[3]} L 1348 806 L 1368 806`} color={COLORS.bit4} width={1.5} active={signals.bit4 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1348} y={RAIL_Y[3]} color={COLORS.bit4} r={2.6} active={signals.bit4 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-det-b5" onPick={handlePickWire} selected={selectedWireId === 'const-det-b5'} d={`M 1358 ${RAIL_Y[4]} L 1358 824 L 1368 824`} color={COLORS.bit5} width={1.5} active={signals.bit5 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1358} y={RAIL_Y[4]} color={COLORS.bit5} r={2.6} active={signals.bit5 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-det-b1" onPick={handlePickWire} selected={selectedWireId === 'const-det-b1'} d={`M 1430 ${RAIL_Y[0]} L 1430 804 L 1442 804`} color={COLORS.bit1} width={1.5} active={signals.bit1 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1430} y={RAIL_Y[0]} color={COLORS.bit1} r={2.6} active={signals.bit1 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-det-b2" onPick={handlePickWire} selected={selectedWireId === 'const-det-b2'} d={`M 1438 ${RAIL_Y[1]} L 1438 816 L 1442 816`} color={COLORS.bit2} width={1.5} active={signals.bit2 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1438} y={RAIL_Y[1]} color={COLORS.bit2} r={2.6} active={signals.bit2 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-nor-to-nand" onPick={handlePickWire} selected={selectedWireId === 'const-nor-to-nand'} d="M 1418 815 L 1422 815 L 1422 828 L 1442 828" color={COLORS.constWire} width={1.8} active={signals.nor45 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hit-to-und" onPick={handlePickWire} selected={selectedWireId === 'const-hit-to-und'} d="M 1496 816 L 1506 816 L 1506 916 L 1108 916 L 1108 884 L 1118 884" color={COLORS.constWire} width={1.9} active={signals.constHit_n === 1} halo opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hit-to-not" onPick={handlePickWire} selected={selectedWireId === 'const-hit-to-not'} d="M 1506 816 L 1516 816 L 1516 780" color={COLORS.constWire} width={1.8} active={signals.constHit_n === 1} opacity={groupOpacity(filter, ['control', 'const'])} />
        <Dot x={1506} y={816} color={COLORS.constWire} r={2.8} active={signals.constHit_n === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-s-to-157" onPick={handlePickWire} selected={selectedWireId === 'const-s-to-157'} d="M 1516 742 L 1516 712 L 1584 712 L 1584 206 L 1554 206" color={COLORS.constWire} width={2.1} active={signals.muxS === 1} halo opacity={groupOpacity(filter, ['control', 'const'])} />

        {/* --- BLOCK D2 WIRES (Konst HI 10x00) --- */}
        <Wire id="const-hi-b2-to-not" onPick={handlePickWire} selected={selectedWireId === 'const-hi-b2-to-not'} d={`M 1340 ${RAIL_Y[1]} L 1340 982 L 1368 982`} color={COLORS.bit2} width={1.5} active={signals.bit2 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1340} y={RAIL_Y[1]} color={COLORS.bit2} r={2.6} active={signals.bit2 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-notb2-to-nand" onPick={handlePickWire} selected={selectedWireId === 'const-hi-notb2-to-nand'} d="M 1404 982 L 1442 982" color={COLORS.constHi} width={1.6} active={signals.notBit2 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-b1-to-nand" onPick={handlePickWire} selected={selectedWireId === 'const-hi-b1-to-nand'} d="M 1430 804 L 1430 970 L 1442 970" color={COLORS.bit1} width={1.5} active={signals.bit1 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1430} y={804} color={COLORS.bit1} r={2.6} active={signals.bit1 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-nor-to-nand" onPick={handlePickWire} selected={selectedWireId === 'const-hi-nor-to-nand'} d="M 1422 828 L 1422 994 L 1442 994" color={COLORS.constHi} width={1.6} active={signals.nor45 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1422} y={828} color={COLORS.constHi} r={2.6} active={signals.nor45 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-hit-to-or" onPick={handlePickWire} selected={selectedWireId === 'const-hi-hit-to-or'} d="M 1496 982 L 1506 982 L 1506 1046 L 1108 1046 L 1108 1016 L 1118 1016" color={COLORS.constHi} width={1.9} active={signals.constHiHit_n === 1} halo opacity={groupOpacity(filter, ['control', 'const', 'clock', 'bus'])} />
        <Wire id="const-hi-hit-to-or" onPick={handlePickWire} selected={selectedWireId === 'const-hi-hit-to-or'} d="M 1506 982 L 1516 982 L 1516 968" color={COLORS.constHi} width={1.8} active={signals.constHiHit_n === 1} opacity={groupOpacity(filter, ['control', 'const'])} />
        <Dot x={1506} y={982} color={COLORS.constHi} r={2.8} active={signals.constHiHit_n === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-s-to-157" onPick={handlePickWire} selected={selectedWireId === 'const-hi-s-to-157'} d="M 1516 930 L 1558 930 L 1558 722 L 1568 722 L 1568 330 L 1554 330" color={COLORS.constHi} width={2.0} active={signals.muxHiS === 1} halo opacity={groupOpacity(filter, ['control', 'const'])} />

        {/* --- BLOCK E WIRES --- */}
        {[4, 5, 6, 7].map((i) => {
          const tx = 1582 + (i - 4) * 14;
          const gy = 796 + (i - 4) * 9;
          const wid = `z-det-${i}`;
          return (
            <g key={wid}>
              <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${tx} ${RAIL_Y[i]} L ${tx} ${gy} L 1646 ${gy}`} color={RAIL_COLORS[i]} width={1.5} active={signals.bits[i] === 1} opacity={groupOpacity(filter, ['control', 'alu', 'bus'])} />
              <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.6} active={signals.bits[i] === 1} opacity={groupOpacity(filter, ['control', 'alu', 'bus'])} />
            </g>
          );
        })}
        <Wire id="z-det-b4" onPick={handlePickWire} selected={selectedWireId === 'z-det-b4'} d={`M 1708 ${RAIL_Y[3]} L 1708 830 L 1718 830`} color={COLORS.bit4} width={1.5} active={signals.bit4 === 1} opacity={groupOpacity(filter, ['control', 'alu', 'bus'])} />
        <Dot x={1708} y={RAIL_Y[3]} color={COLORS.bit4} r={2.6} active={signals.bit4 === 1} opacity={groupOpacity(filter, ['control', 'alu', 'bus'])} />
        <Wire id="z-nor-to-nand" onPick={handlePickWire} selected={selectedWireId === 'z-nor-to-nand'} d="M 1698 809 L 1718 809" color={COLORS.bus} width={1.8} active={signals.nor5678 === 1} opacity={groupOpacity(filter, ['control', 'alu', 'bus'])} />
        <Wire id="z-oe" onPick={handlePickWire} selected={selectedWireId === 'z-oe'} d="M 1770 820 L 1784 820 L 1784 384 L 1644 384 L 1644 336" color={COLORS.bus} width={2.2} active={signals.zOe_n === 1} halo opacity={groupOpacity(filter, ['control', 'bus', 'alu'])} />
        <StateTag x={1644} y={362} text={minimal ? `${signals.zOe_n}` : `/OE=${signals.zOe_n}`} bg={signals.zOe_n === 0 ? COLORS.bus : '#64748B'} opacity={groupOpacity(filter, ['control', 'bus', 'alu'])} />

        {/* 7. PC ADDRESS BUS */}
        <Wire id="pc-addr" onPick={handlePickWire} selected={selectedWireId === 'pc-addr'} d="M 298 952 L 298 900" color={COLORS.addr} width={5} opacity={1} />
        <path d="M 291 912 L 298 898 L 305 912 Z" fill={COLORS.addr} pointerEvents="none" />
        <text x="312" y="928" fontSize="10" fontWeight="600" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)' }} pointerEvents="none">
          {minimal ? toBin(state.pc, 8) : `A0–A7 = ${state.pc} (${toBin(state.pc, 8)})`}
        </text>

        {/* 8. COMPONENT BOXES */}
        {/* Input-Decoder 74HC138 */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('inputDecoder'); }} className="cursor-pointer">
          <rect x="298" y="126" width="128" height="218" rx="8" fill="#FFFFFF" stroke={boxStroke('inputDecoder', '#6366F1')} strokeWidth={boxSw('inputDecoder')} />
          {!minimal && (
            <>
              <text x="362" y="118" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1E293B">Input-Decoder</text>
              <text x="362" y="359" textAnchor="middle" fontSize="9.5" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>74HC138</text>
            </>
          )}
          <text x="306" y="179" fontSize="8.2" fill="#4F46E5" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `In2 ${signals.bit1}` : 'In2 / C (B1)'}</text>
          <text x="306" y="201" fontSize="8.2" fill="#4F46E5" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `In1 ${signals.bit2}` : 'In1 / B (B2)'}</text>
          <text x="306" y="223" fontSize="8.2" fill="#4F46E5" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `In0 ${signals.bit3}` : 'In0 / A (B3)'}</text>
          <text x="306" y="245" fontSize="8.2" fontWeight="700" fill="#059669" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `EN ${signals.bit4}` : `Enable G1=${signals.bit4}`}</text>
          <text x="306" y="292" fontSize="8.2" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `CLK ${state.clock}` : `/G2A CLK=${state.clock}`}</text>
          <text x="306" y="314" fontSize="8.2" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? 'GND 0' : '/G2B GND=0'}</text>
          {REGISTER_NAMES.map((r, i) => {
            const isLow = signals.inDecY[i] === 0;
            return (
              <text key={`ind-y-${r}`} x="420" y={151 + i * 24} textAnchor="end" fontSize="8.2" fontWeight={isLow ? '700' : '500'} fill={isLow ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
                {minimal ? `${r} ${signals.inDecY[i]}` : `Y${i}(${r})=${signals.inDecY[i]}`}
              </text>
            );
          })}
        </g>

        {/* Output-Decoder 74HC138 */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('outputDecoder'); }} className="cursor-pointer">
          <rect x="956" y="126" width="128" height="218" rx="8" fill="#FFFFFF" stroke={boxStroke('outputDecoder', '#B45309')} strokeWidth={boxSw('outputDecoder')} />
          {!minimal && (
            <>
              <text x="1020" y="118" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1E293B">Output-Decoder</text>
              <text x="1020" y="359" textAnchor="middle" fontSize="9.5" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>74HC138</text>
            </>
          )}
          <text x="1076" y="189" textAnchor="end" fontSize="8.2" fontWeight="700" fill="#B45309" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `EN ${signals.bit5}` : `Enable G1=${signals.bit5}`}</text>
          <text x="1076" y="213" textAnchor="end" fontSize="8.2" fill="#BE123C" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `Out2 ${signals.bit6}` : 'Out2 / C (B6)'}</text>
          <text x="1076" y="237" textAnchor="end" fontSize="8.2" fill="#BE123C" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `Out1 ${signals.bit7}` : 'Out1 / B (B7)'}</text>
          <text x="1076" y="261" textAnchor="end" fontSize="8.2" fill="#BE123C" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `Out0 ${signals.bit8}` : 'Out0 / A (B8)'}</text>
          <text x="1076" y="314" textAnchor="end" fontSize="8.2" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? 'GND 0' : '/G2 GND=0'}</text>
          {REGISTER_NAMES.map((r, i) => {
            const isLow = signals.outDecY[i] === 0;
            return (
              <text key={`outd-y-${r}`} x="963" y={151 + i * 24} fontSize="8.2" fontWeight={isLow ? '700' : '500'} fill={isLow ? '#B45309' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
                {minimal ? `${r} ${signals.outDecY[i]}` : `Y${i}(${r})=${signals.outDecY[i]}`}
              </text>
            );
          })}
        </g>

        {/* Registers A..H */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('regs'); }} className="cursor-pointer">
          {!minimal && (
            <text x={regX + regW / 2} y="84" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1E293B">
              Register A–H (8× 74HC574)
            </text>
          )}
          {REGISTER_NAMES.map((name, i) => {
            const ry = regRowY(i);
            const val = state.regs[i];
            const isTarget = signals.inDecTargetIdx === i;
            const isSrc = signals.outDecTargetIdx === i || (i === 7 && signals.jmpHHit_n === 0);
            const isBuffered = i === 0 || i === 6;
            return (
              <g key={name}>
                <rect x={regX} y={ry} width={regW} height={regH} rx="6" fill={isTarget ? '#ECFDF5' : isSrc ? '#FFFBEB' : '#FFFFFF'} stroke={isSelected('regs') ? '#0F766E' : isTarget ? '#059669' : isSrc ? '#B45309' : '#94A3B8'} strokeWidth={isTarget || isSrc || isSelected('regs') ? 2 : 1.3} />
                <text x={regX + 10} y={ry + (minimal ? 25 : 17)} fontSize="12" fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-display)' }}>{name}</text>
                <text x={regX + (minimal ? 32 : 28)} y={ry + (minimal ? 24 : 16)} fontSize={minimal ? '12' : '10'} fontWeight="600" fill="#0F766E" style={{ fontFamily: 'var(--font-mono)' }}>
                  {binSpaced8(val)}
                </text>
                {!minimal && (
                  <>
                    <text x={regX + regW - 8} y={ry + 16} textAnchor="end" fontSize="10" fontWeight="600" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>{val}</text>
                    <text x={regX + 10} y={ry + 32} fontSize="8.2" fill={isTarget ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
                      CLK{isTarget ? (state.clock === 0 ? ' (bereit)' : ' ↑') : ''}
                    </text>
                    <text x={regX + regW - 8} y={ry + 32} textAnchor="end" fontSize="8.2" fill={isBuffered ? '#7C3AED' : isSrc ? '#B45309' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
                      {isBuffered ? '/OE=GND' : isSrc ? '/OE=0' : '/OE=1'}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </g>

        {/* Buffer A */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('bufferA'); }} className="cursor-pointer">
          <Wire id="buf-a-stub" onPick={handlePickWire} selected={selectedWireId === 'buf-a-stub'} d={`M ${regX + regW} ${regRowY(0) + 13} L 766 ${regRowY(0) + 13}`} color={COLORS.alu} width={2} active={signals.outDecY[0] === 0 || signals.aluHit_n === 0} opacity={opBus} />
          <rect x="766" y={regRowY(0) + 3} width="64" height="34" rx="5" fill={signals.outDecY[0] === 0 ? '#FFFBEB' : '#FFFFFF'} stroke={boxStroke('bufferA', signals.outDecY[0] === 0 ? '#B45309' : '#7C3AED')} strokeWidth={boxSw('bufferA')} />
          <text x="798" y={regRowY(0) + 17} textAnchor="middle" fontSize="8.2" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `BUF ${signals.outDecY[0]}` : '74HC244'}</text>
          <text x="798" y={regRowY(0) + 30} textAnchor="middle" fontSize="7.4" fill={signals.outDecY[0] === 0 ? '#B45309' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `/OE=${signals.outDecY[0]}` : `Buf A /OE=${signals.outDecY[0]}`}</text>
        </g>

        {/* Buffer G */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('bufferG'); }} className="cursor-pointer">
          <Wire id="buf-g-stub" onPick={handlePickWire} selected={selectedWireId === 'buf-g-stub'} d={`M ${regX + regW} ${regRowY(6) + 13} L 766 ${regRowY(6) + 13}`} color={COLORS.alu} width={2} active={signals.outDecY[6] === 0 || signals.aluHit_n === 0} opacity={opBus} />
          <rect x="766" y={regRowY(6) + 3} width="64" height="34" rx="5" fill={signals.outDecY[6] === 0 ? '#FFFBEB' : '#FFFFFF'} stroke={boxStroke('bufferG', signals.outDecY[6] === 0 ? '#B45309' : '#7C3AED')} strokeWidth={boxSw('bufferG')} />
          <text x="798" y={regRowY(6) + 17} textAnchor="middle" fontSize="8.2" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `BUF ${signals.outDecY[6]}` : '74HC244'}</text>
          <text x="798" y={regRowY(6) + 30} textAnchor="middle" fontSize="7.4" fill={signals.outDecY[6] === 0 ? '#B45309' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `/OE=${signals.outDecY[6]}` : `Buf G /OE=${signals.outDecY[6]}`}</text>
        </g>

        {/* ALU (4-Bit) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('alu'); }} className="cursor-pointer">
          <rect x="1196" y="148" width="160" height="156" rx="8" fill={signals.aluHit_n === 0 ? '#F5F3FF' : '#FFFFFF'} stroke={boxStroke('alu', '#7C3AED')} strokeWidth={signals.aluHit_n === 0 ? 2.4 : boxSw('alu')} />
          {minimal ? (
            <>
              <text x="1276" y="182" textAnchor="middle" fontSize="13" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>ALU</text>
              <text x="1276" y="212" textAnchor="middle" fontSize="11" fontWeight="600" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>{toBin(signals.aluOp, 3)}</text>
              <text x="1276" y="246" textAnchor="middle" fontSize="18" fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>{toBin(signals.aluResult, 4)}</text>
              <text x="1276" y="276" textAnchor="middle" fontSize="11" fontWeight="700" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>{signals.aluCout}</text>
            </>
          ) : (
            <>
              <text x="1276" y="172" textAnchor="middle" fontSize="14" fontWeight="700" fill="#1E293B">ALU (4-Bit)</text>
              <text x="1276" y="194" textAnchor="middle" fontSize="11" fontWeight="700" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>{ALU_OP_NAMES[signals.aluOp]} ({toBin(signals.aluOp, 3)})</text>
              <text x="1276" y="220" textAnchor="middle" fontSize="10" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>A={signals.aluA} · B={signals.aluB} · Cin={signals.aluCin}</text>
              <text x="1276" y="246" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>R = {toBin(signals.aluResult, 4)} ({signals.aluResult})</text>
              <text x="1276" y="270" textAnchor="middle" fontSize="9.5" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>Cout = {signals.aluCout}</text>
              <text x="1276" y="290" textAnchor="middle" fontSize="9" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>rechnet immer mit</text>
            </>
          )}
          <text x="1202" y="191" fontSize="7.5" fontWeight="600" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>A</text>
          <text x="1202" y="249" fontSize="7.5" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>Cin</text>
          <text x="1202" y="277" fontSize="7.5" fontWeight="600" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>OP</text>
          <text x="1278" y="159" textAnchor="middle" fontSize="7.5" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>B (Bus)</text>
          <text x="1350" y="213" textAnchor="end" fontSize="7.5" fontWeight="600" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>R</text>
          <text x="1350" y="269" textAnchor="end" fontSize="7.5" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>Cout</text>
        </g>

        {/* 74HC157 Mux LO (untere 4 Bit von Z: ALU vs. Konstante LO) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('mux157'); }} className="cursor-pointer">
          <rect x="1442" y="132" width="112" height="84" rx="8" fill={signals.muxS === 1 ? '#FFF7ED' : '#FFFFFF'} stroke={boxStroke('mux157', signals.muxS === 1 ? COLORS.constWire : '#7C3AED')} strokeWidth={boxSw('mux157')} />
          {!minimal && <text x="1498" y="124" textAnchor="middle" fontSize="9.8" fontWeight="700" fill="#1E293B">Umschalter LO</text>}
          <text x="1498" y="148" textAnchor="middle" fontSize="8.8" fontWeight="600" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? '157 LO' : '74HC157 (LO)'}</text>
          <text x="1449" y="169" fontSize="8.2" fontWeight={signals.muxS === 0 ? '700' : '500'} fill={signals.muxS === 0 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `A ${toBin(signals.aluResult, 4)}` : `A: ${signals.muxDirS === 1 ? `Direkt (${signals.aluB})` : `ALU (${signals.aluResult})`}`}</text>
          <text x="1449" y="194" fontSize="8.2" fontWeight={signals.muxS === 1 ? '700' : '500'} fill={signals.muxS === 1 ? COLORS.constWire : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `B ${toBin(signals.constVal, 4)}` : `B: Konst (${signals.constVal})`}</text>
          <text x="1548" y="185" textAnchor="end" fontSize="7.4" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Y</text>
          <text x="1548" y="209" textAnchor="end" fontSize="7.4" fontWeight="700" fill={signals.muxS === 1 ? COLORS.constWire : COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>{`S=${signals.muxS}`}</text>
          <text x="1449" y="209" fontSize="7.2" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>/E=0</text>
        </g>

        {/* 74HC157 Mux HI (obere 4 Bit von Z: Bus 0-3 vs. Konstante HI) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('mux157'); }} className="cursor-pointer">
          <rect x="1442" y="258" width="112" height="84" rx="8" fill={signals.muxHiS === 1 ? '#FFFBEB' : signals.zHiBusHit_n === 0 || signals.zhhHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('mux157', signals.muxHiS === 1 ? COLORS.constHi : signals.zHiBusHit_n === 0 ? COLORS.bus : '#94A3B8')} strokeWidth={boxSw('mux157')} />
          {!minimal && <text x="1498" y="250" textAnchor="middle" fontSize="9.8" fontWeight="700" fill="#1E293B">Umschalter HI</text>}
          <text x="1498" y="274" textAnchor="middle" fontSize="8.8" fontWeight="600" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? '157 HI' : '74HC157 (HI)'}</text>
          <text x="1449" y="294" fontSize="8.1" fontWeight={signals.muxHiS === 0 && signals.zHiBusHit_n === 0 ? '700' : '500'} fill={signals.zHiBusHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `A ${toBin(signals.aluB, 4)}` : `A: Wahl (${signals.aluB})`}</text>
          <text x="1449" y="319" fontSize="8.1" fontWeight={signals.muxHiS === 1 ? '700' : '500'} fill={signals.muxHiS === 1 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `B ${toBin(signals.constVal, 4)}` : `B: KonstH (${signals.constVal})`}</text>
          <text x="1548" y="299" textAnchor="end" fontSize="7.4" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Y</text>
          <text x="1548" y="335" textAnchor="end" fontSize="7.4" fontWeight="700" fill={signals.muxHiS === 1 ? COLORS.constHi : COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>{`S=${signals.muxHiS}`}</text>
          <text x="1449" y="335" fontSize="7.2" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>/E=0</text>
        </g>

        {/* Zwischenregister Z (8 Bit: HI 10x00/ZHI + LO ALU/11x00) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('zReg'); }} className="cursor-pointer">
          <rect x="1616" y="156" width="148" height="180" rx="8" fill={signals.zOe_n === 0 ? '#ECFDF5' : signals.zClkEnable_n === 0 ? '#F5F3FF' : signals.zHiClkEnable_n === 0 ? '#FFFBEB' : '#FFFFFF'} stroke={boxStroke('zReg', signals.zOe_n === 0 ? COLORS.bus : signals.zHiClkEnable_n === 0 ? COLORS.constHi : '#7C3AED')} strokeWidth={boxSw('zReg')} />
          {!minimal && (
            <>
              <text x="1690" y="148" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1E293B">Zwischenregister Z</text>
              <text x="1690" y="206" textAnchor="middle" fontSize="9" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>8 Bit (HI + LO)</text>
            </>
          )}
          {minimal && <text x="1690" y="210" textAnchor="middle" fontSize="12" fontWeight="700" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>Z</text>}
          <text x="1690" y={minimal ? '248' : '240'} textAnchor="middle" fontSize={minimal ? '17' : '15'} fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>{binSpaced8(state.zReg)}</text>
          {!minimal && (
            <text x="1690" y="262" textAnchor="middle" fontSize="10" fontWeight="600" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>Wert: {state.zReg}</text>
          )}
          <text x="1622" y="185" fontSize="7" fontWeight="600" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>D0–3</text>
          <text x="1622" y="299" fontSize="7" fontWeight="600" fill={signals.muxHiS === 1 ? COLORS.constHi : COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>D4–7</text>
          <text x="1690" y="170" textAnchor="middle" fontSize="7.6" fontWeight="600" fill={signals.zOe_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>Q Out</text>
          <text x="1644" y="326" textAnchor="middle" fontSize="7.6" fontWeight="700" fill={signals.zOe_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/OE={signals.zOe_n}</text>
          <text x="1694" y="326" textAnchor="middle" fontSize="7.6" fontWeight="700" fill={signals.clkZ === 0 ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>LO={signals.clkZ}</text>
          <text x="1742" y="326" textAnchor="middle" fontSize="7.6" fontWeight="700" fill={signals.clkZHi === 0 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>HI={signals.clkZHi}</text>
        </g>

        {/* Zero NOR4 */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('zeroNor'); }} className="cursor-pointer">
          <line x1="1231" y1="411" x2="1239" y2="401" stroke={COLORS.zero} strokeWidth="1.6" />
          <text x="1233" y="396" textAnchor="middle" fontSize="7.5" fontWeight="700" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>4×</text>
          <GateSymbol type="NOR" x={1244} y={388} w={48} h={36} active={signals.aluZeroNow === 1} activeColor={COLORS.zero} label="NOR4" />
          <text x="1268" y="440" textAnchor="middle" fontSize="9.2" fontWeight="700" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${signals.aluZeroNow}` : `R0–R3 → ${signals.aluZeroNow}`}</text>
        </g>

        {/* Carry-FF */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('carryFF'); }} className="cursor-pointer">
          <rect x="1322" y="388" width="86" height="80" rx="7" fill={state.carryFlag === 1 ? '#FEF2F2' : '#FFFFFF'} stroke={boxStroke('carryFF', COLORS.carry)} strokeWidth={boxSw('carryFF')} />
          <text x="1364" y="399" textAnchor="middle" fontSize="6.8" fontWeight="700" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>D (IN)</text>
          <text x="1365" y="415" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1E293B">{minimal ? 'C (D)' : 'Carry-FF'}</text>
          <text x="1365" y="440" textAnchor="middle" fontSize={minimal ? '22' : '16'} fontWeight="700" fill={state.carryFlag === 1 ? COLORS.carry : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${state.carryFlag}` : `Q=${state.carryFlag}`}</text>
          <text x="1344" y="462" textAnchor="middle" fontSize="7" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>
          <text x="1384" y="462" textAnchor="middle" fontSize="7" fontWeight="700" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>Q OUT</text>
        </g>

        {/* Zero-FF */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('zeroFF'); }} className="cursor-pointer">
          <rect x="1468" y="388" width="86" height="80" rx="7" fill={state.zeroFlag === 1 ? '#F0F9FF' : '#FFFFFF'} stroke={boxStroke('zeroFF', COLORS.zero)} strokeWidth={boxSw('zeroFF')} />
          <text x="1473" y="409" fontSize="6.8" fontWeight="700" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>D</text>
          <text x="1511" y="415" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1E293B">{minimal ? '0 (D)' : 'Zero-FF'}</text>
          <text x="1511" y="440" textAnchor="middle" fontSize={minimal ? '22' : '16'} fontWeight="700" fill={state.zeroFlag === 1 ? COLORS.zero : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${state.zeroFlag}` : `Q=${state.zeroFlag}`}</text>
          <text x="1492" y="462" textAnchor="middle" fontSize="7" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>
          <text x="1532" y="462" textAnchor="middle" fontSize="7" fontWeight="700" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>Q OUT</text>
        </g>

        {/* RAM (6116) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('ram'); }} className="cursor-pointer">
          <rect x="178" y="796" width="242" height="100" rx="8" fill={signals.isAddrByte ? '#FDF2F8' : '#FFFFFF'} stroke={boxStroke('ram', signals.isAddrByte ? COLORS.jump : '#1E293B')} strokeWidth={signals.isAddrByte ? 2.5 : boxSw('ram')} />
          <text x="299" y="838" textAnchor="middle" fontSize="14" fontWeight="700" fill={signals.isAddrByte ? COLORS.jump : '#0F172A'}>{minimal ? (signals.isAddrByte ? 'ADDR' : 'RAM') : signals.isAddrByte ? 'RAM (8-Bit-Adresse!)' : 'RAM (6116)'}</text>
          <text x="299" y="866" textAnchor="middle" fontSize={minimal ? '16' : '11.5'} fontWeight="700" fill={signals.isAddrByte ? COLORS.jump : '#0E7490'} style={{ fontFamily: 'var(--font-mono)' }}>{binSpaced8(signals.instruction)} ({signals.instruction})</text>
          {!minimal && <text x="299" y="882" textAnchor="middle" fontSize="9.5" fill={signals.isAddrByte ? COLORS.jump : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.mnemonic}</text>}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const rawBit = (signals.instruction >> (7 - i)) & 1;
            return (
              <text key={`ram-b-${i}`} x={200 + i * 27} y="811" textAnchor="middle" fontSize="9" fontWeight="700" fill={signals.isAddrByte ? COLORS.jump : RAIL_COLORS[i]} style={{ fontFamily: 'var(--font-mono)' }}>{rawBit}</text>
            );
          })}
        </g>

        {/* Zähler PC */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('pc'); }} className="cursor-pointer">
          <rect x="178" y="952" width="242" height="104" rx="8" fill={signals.pcLoad_n === 0 ? '#FDF2F8' : '#FFFFFF'} stroke={boxStroke('pc', signals.pcLoad_n === 0 ? COLORS.jump : COLORS.addr)} strokeWidth={signals.pcLoad_n === 0 ? 2.5 : boxSw('pc')} />
          <text x="299" y="968" textAnchor="middle" fontSize="7.6" fontWeight="600" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)' }}>ADDR Out</text>
          <text x="299" y="986" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">{minimal ? 'PC' : 'Zähler (2× 74HC163)'}</text>
          <text x="188" y="1000" fontSize="7.8" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>Input D</text>
          <text x="299" y="1016" textAnchor="middle" fontSize={minimal ? '17' : '14'} fontWeight="700" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? toBin(state.pc, 8) : `PC = ${state.pc} (${toBin(state.pc, 8)})`}</text>
          <text x="188" y="1042" fontSize="8.8" fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>CLK={state.clock}</text>
          <text x="410" y="1024" textAnchor="end" fontSize="8.8" fontWeight="700" fill={signals.pcLoad_n === 0 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/LOAD={signals.pcLoad_n}</text>
          {!minimal && <text x="299" y="1042" textAnchor="middle" fontSize="8" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>Enable=+5V · /CLR=+5V</text>}
        </g>

        {/* Takt-Generator */}
        <rect x="20" y="1130" width="94" height="34" rx="6" fill={state.clock === 0 ? '#ECFDF5' : '#0F172A'} stroke="#0F172A" strokeWidth="1.5" />
        <text x="67" y="1152" textAnchor="middle" fontSize={minimal ? '12' : '10'} fontWeight="700" fill={state.clock === 0 ? '#065F46' : '#FFFFFF'} style={{ fontFamily: 'var(--font-mono)' }}>
          {minimal ? `CLK ${state.clock}` : `TAKT = ${state.clock === 0 ? 'LOW' : 'HIGH'}`}
        </text>

        {/* Foreground Group A: Sprung-Logik (001000xx + 00100100) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('jumpLogic'); }} className="cursor-pointer">
          <rect x="476" y="742" width="334" height={minimal ? '216' : '282'} rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="484" y="758" fontSize="10" fontWeight="700" fill="#1E293B">Sprung-Logik</text>}

          {/* 4:1 Mux */}
          <rect x="534" y="772" width="76" height="132" rx="6" fill="#FFFFFF" stroke={COLORS.jump} strokeWidth="1.5" />
          <text x="572" y="790" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? '4:1' : '4:1 Mux'}</text>
          <text x="572" y="805" textAnchor="middle" fontSize="8" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? toBin(signals.jmpCondSel, 2) : `B7,8=${toBin(signals.jmpCondSel, 2)}`}</text>
          <text x="540" y="828" fontSize="7.8" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? '00:0' : '00: 0'}</text>
          <text x="540" y="852" fontSize="7.8" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `01:${state.zeroFlag}` : `01: Z=${state.zeroFlag}`}</text>
          <text x="540" y="870" fontSize="7.8" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `10:${state.carryFlag}` : `10: C=${state.carryFlag}`}</text>
          <text x="540" y="886" fontSize="7.8" fill="#059669" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? '11:1' : '11: 1'}</text>
          <text x="572" y="899" textAnchor="middle" fontSize="9" fontWeight="700" fill={signals.jmpCondY === 1 ? COLORS.jump : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${signals.jmpCondY}` : `Y=${signals.jmpCondY}`}</text>

          {/* Erkenner 001000xx / 00100100 */}
          <rect x="654" y="772" width="140" height="52" rx="6" fill={signals.jmpNextHit_n === 0 || signals.jmpHHit_n === 0 ? '#FDF2F8' : '#FFFFFF'} stroke={signals.jmpNextHit_n === 0 || signals.jmpHHit_n === 0 ? COLORS.jump : '#94A3B8'} strokeWidth="1.5" />
          <text x="724" y="788" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? '00100' : 'Erkenner 001 00'}</text>
          <text x="754" y="816" textAnchor="middle" fontSize="7.8" fontWeight="700" fill={signals.jmpNextHit_n === 0 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`next=${signals.jmpNextHit_n === 0 ? 1 : 0}`}</text>
          <text x="692" y="816" textAnchor="middle" fontSize="7.8" fontWeight="700" fill={signals.jmpHHit_n === 0 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`jmpH=${signals.jmpHHit_n === 0 ? 1 : 0}`}</text>

          {/* FF J (stores jump decision for NEXT byte) */}
          <rect x="654" y="844" width="54" height="58" rx="6" fill={state.pendingJump === 1 ? '#FCE7F3' : '#FFFFFF'} stroke={state.pendingJump === 1 ? COLORS.jump : '#94A3B8'} strokeWidth={state.pendingJump === 1 ? '2.1' : '1.4'} />
          <text x="681" y="857" textAnchor="middle" fontSize="8" fontWeight="700" fill={state.pendingJump === 1 ? COLORS.jump : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>FF J</text>
          <text x="681" y="877" textAnchor="middle" fontSize="11" fontWeight="700" fill={state.pendingJump === 1 ? COLORS.jump : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>J={state.pendingJump}</text>
          <text x="658" y="865" fontSize="6.6" fontWeight="700" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>D</text>
          <text x="704" y="885" textAnchor="end" fontSize="6.6" fontWeight="700" fill={state.pendingJump === 1 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>Q</text>
          <text x="681" y="898" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>

          {/* FF A (stores ADDR-Phase = 1 for NEXT byte so 8x UND masks it to 0000 0000) */}
          <rect x="732" y="844" width="62" height="58" rx="6" fill={state.fetchAddr === 1 ? '#FCE7F3' : '#FFFFFF'} stroke={state.fetchAddr === 1 ? COLORS.jump : '#94A3B8'} strokeWidth={state.fetchAddr === 1 ? '2.1' : '1.4'} />
          <text x="763" y="865" textAnchor="middle" fontSize="8" fontWeight="700" fill={state.fetchAddr === 1 ? COLORS.jump : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>FF A</text>
          <text x="763" y="882" textAnchor="middle" fontSize="11" fontWeight="700" fill={state.fetchAddr === 1 ? COLORS.jump : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>A={state.fetchAddr}</text>
          <text x="754" y="852" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>D</text>
          <text x="790" y="863" textAnchor="end" fontSize="6.6" fontWeight="700" fill={state.fetchAddr === 1 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>Q</text>
          <text x="763" y="898" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>

          {/* Block A internal wires & gates (real clocked storage!) */}
          {/* 1) Erkenner next -> FF A (D) AND branched to UND(next & Y) */}
          <Wire id="jmp-next-to-ffa" onPick={handlePickWire} selected={selectedWireId === 'jmp-next-to-ffa'} d="M 754 824 L 754 844" color={COLORS.jump} width={1.9} active={signals.jmpNextHit_n === 0} opacity={opJump} />
          <Wire id="jmp-next-to-ffa" onPick={handlePickWire} selected={selectedWireId === 'jmp-next-to-ffa'} d="M 754 834 L 615 834 L 615 857 L 620 857" color={COLORS.jump} width={1.7} active={signals.jmpNextHit_n === 0} halo opacity={opJump} />
          <Dot x={754} y={834} color={COLORS.jump} r={2.4} active={signals.jmpNextHit_n === 0} opacity={opJump} />

          {/* 2) 4:1 Mux Y -> UND(next & Y) -> FF J (D) */}
          <Wire id="jmp-cond-to-ff" onPick={handlePickWire} selected={selectedWireId === 'jmp-cond-to-ff'} d="M 610 868 L 620 868" color={COLORS.jump} width={1.8} active={signals.jmpCondY === 1} opacity={opJump} />
          <GateSymbol type="AND" x={620} y={850} w={26} h={24} active={signals.jmpNextHit_n === 0 && signals.jmpCondY === 1} activeColor={COLORS.jump} label="UND" />
          <Wire id="jmp-and-cond" onPick={handlePickWire} selected={selectedWireId === 'jmp-and-cond'} d="M 646 862 L 654 862" color={COLORS.jump} width={1.9} active={signals.jmpNextHit_n === 0 && signals.jmpCondY === 1} opacity={opJump} />

          {/* 3) Real CLK wire from clk-trunk into BOTH FF J and FF A */}
          <Wire id="clk-to-addr-ff" onPick={handlePickWire} selected={selectedWireId === 'clk-to-addr-ff'} d="M 486 1084 L 486 910 L 763 910 L 763 902" color={COLORS.clk} width={1.8} active={systemClock === 1} halo opacity={groupOpacity(filter, ['clock', 'jump'])} />
          <Wire id="clk-to-addr-ff" onPick={handlePickWire} selected={selectedWireId === 'clk-to-addr-ff'} d="M 681 910 L 681 902" color={COLORS.clk} width={1.8} active={systemClock === 1} opacity={groupOpacity(filter, ['clock', 'jump'])} />
          <Dot x={486} y={1084} color={COLORS.clk} r={2.8} active={systemClock === 1} opacity={groupOpacity(filter, ['clock', 'jump'])} />
          <Dot x={681} y={910} color={COLORS.clk} r={2.4} active={systemClock === 1} opacity={groupOpacity(filter, ['clock', 'jump'])} />

          {/* 4) FF J (Q) & FF A (Q) -> UND(A & J) -> NOR -> PC /LOAD */}
          <Wire id="ff-j-q" onPick={handlePickWire} selected={selectedWireId === 'ff-j-q'} d="M 708 882 L 714 882 L 714 923 L 720 923" color={COLORS.jump} width={1.8} active={state.pendingJump === 1} halo opacity={opJump} />
          <Wire id="addr-ff-a" onPick={handlePickWire} selected={selectedWireId === 'addr-ff-a'} d="M 794 860 L 820 860 L 820 704 L 462 704" color={COLORS.jump} width={2.1} active={state.fetchAddr === 1} halo opacity={groupOpacity(filter, ['jump', 'control'])} />
          <Wire id="addr-ff-a" onPick={handlePickWire} selected={selectedWireId === 'addr-ff-a'} d="M 820 860 L 820 942 L 713 942 L 713 933 L 720 933" color={COLORS.jump} width={1.8} active={state.fetchAddr === 1} halo opacity={opJump} />
          <Dot x={820} y={860} color={COLORS.jump} r={2.6} active={state.fetchAddr === 1} opacity={opJump} />
          <GateSymbol type="AND" x={720} y={916} w={28} h={24} active={signals.isAddrByte && state.pendingJump === 1} activeColor={COLORS.jump} label="UND" />
          <Wire id="ff-a-and-j" onPick={handlePickWire} selected={selectedWireId === 'ff-a-and-j'} d="M 748 928 L 754 928 L 754 924 L 761 924" color={COLORS.jump} width={1.8} active={signals.isAddrByte && state.pendingJump === 1} opacity={opJump} />

          {/* 5) Erkenner jmpH (starts strictly under jmpH=0 at x=692!) -> NOR (/LOAD) for immediate 1-cycle JMP H */}
          <Wire id="jmp-h-to-nor" onPick={handlePickWire} selected={selectedWireId === 'jmp-h-to-nor'} d="M 692 824 L 692 829 L 802 829 L 802 950 L 754 950 L 754 935 L 761 935" color={COLORS.jump} width={1.7} active={signals.jmpHHit_n === 0} halo opacity={opJump} />
          <GateSymbol type="NOR" x={761} y={918} w={31} h={24} active={signals.pcLoad_n === 1} activeColor={COLORS.jump} label="NOR" />
          <Wire id="pc-load" onPick={handlePickWire} selected={selectedWireId === 'pc-load'} d="M 800 930 L 810 930 L 810 1054 L 462 1054 L 462 1018 L 420 1018" color={COLORS.jump} width={2.3} active={signals.pcLoad_n === 1} halo opacity={opJump} />
          <StateTag x={608} y={1054} text={minimal ? `${signals.pcLoad_n}` : `/LOAD = ${signals.pcLoad_n}${signals.pcLoad_n === 0 ? ' (SPRINGEN!)' : ''}`} bg={signals.pcLoad_n === 0 ? COLORS.jump : '#475569'} opacity={opJump} />

          {/* 6) /A = NOT(A) -> 2nd input of 8× UND command-bus mask */}
          <Wire id="addr-not-to-and" onPick={handlePickWire} selected={selectedWireId === 'addr-not-to-and'} d="M 424 704 L 404 704" color="#059669" width={2.3} active={!signals.isAddrByte} halo opacity={groupOpacity(filter, ['jump', 'control'])} />
          <g
            className="cursor-pointer"
            style={{ opacity: groupOpacity(filter, ['jump', 'control']), transition: 'opacity 180ms ease' }}
            onClick={(e) => {
              e.stopPropagation();
              handlePickWire('addr-not-to-and');
            }}
          >
            {!signals.isAddrByte && (
              <path d="M 462 691 L 432 704 L 462 717 Z" fill="none" stroke="#059669" strokeOpacity={0.28} strokeWidth={6} strokeLinejoin="round" />
            )}
            <path d="M 462 691 L 432 704 L 462 717 Z" fill={!signals.isAddrByte ? '#ECFDF5' : '#F8FAFC'} stroke={!signals.isAddrByte ? '#059669' : '#64748B'} strokeWidth={!signals.isAddrByte ? 2.2 : 1.5} strokeLinejoin="round" />
            <circle cx={428} cy={704} r={3.8} fill={!signals.isAddrByte ? '#059669' : '#FFFFFF'} stroke={!signals.isAddrByte ? '#059669' : '#64748B'} strokeWidth={!signals.isAddrByte ? 2.2 : 1.5} />
            <text x={452} y={706.5} textAnchor="middle" fontSize="6.5" fontWeight="700" fill={!signals.isAddrByte ? '#059669' : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>NOT</text>
            <text x={414} y={692} textAnchor="middle" fontSize="7.4" fontWeight="700" fill={!signals.isAddrByte ? '#059669' : COLORS.jump} style={{ fontFamily: 'var(--font-mono)' }}>/A={signals.isAddrByte ? 0 : 1}</text>
            <text x={514} y={697} textAnchor="middle" fontSize="7.6" fontWeight="700" fill={state.fetchAddr === 1 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>A={state.fetchAddr}</text>
          </g>

          {!minimal && (
            <>
              <text x="500" y="970" fontSize="8.3" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑ speichert: next → FF A · next·Y → FF J</text>
              <text x="500" y="986" fontSize="8.3" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Folgetakt: A=1 sperrt Befehlsbus (8× UND)</text>
              <text x="500" y="1004" fontSize="8.5" fontWeight="600" fill={signals.pcLoad_n === 0 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>Status: {signals.pcLoad_n === 0 ? 'AKTIV → Sprung bei ↑' : signals.isAddrByte ? 'Adress-Byte überspr.' : 'inaktiv (PC +1)'}</text>
            </>
          )}
        </g>

        {/* Foreground Group B: Erkenner ALU */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detAlu'); }} className="cursor-pointer">
          <rect x="840" y="742" width="230" height={minimal ? '138' : '162'} rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="854" y="762" fontSize="10.5" fontWeight="700" fill="#1E293B">Erkenner 00001 (ALU)</text>}
          <GateSymbol type="NOR" x={928} y={792} w={44} h={34} active={signals.nor1234 === 1} activeColor={COLORS.alu} label="NOR4" />
          <text x="950" y="842" textAnchor="middle" fontSize="8.5" fill={signals.nor1234 === 1 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${signals.nor1234}` : `B1–B4 → ${signals.nor1234}`}</text>
          <GateSymbol type="NAND" x={1004} y={802} w={44} h={36} active={signals.aluHit_n === 1} activeColor={COLORS.alu} label="NAND" />
          <text x="1026" y="856" textAnchor="middle" fontSize="9" fontWeight="700" fill={signals.aluHit_n === 0 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/ALU={signals.aluHit_n}</text>
          {!minimal && <text x="854" y="886" fontSize="8.5" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Low (0) bei 00001 zzz</text>}
        </g>

        {/* Foreground Group B2: Erkenner 00101 (ZHI: Bus[3:0] -> Z[7:4]) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detZHi'); }} className="cursor-pointer">
          <rect x="840" y="928" width="230" height="128" rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="854" y="948" fontSize="10.2" fontWeight="700" fill="#1E293B">Erkenner 00101 (ZHI)</text>}
          <GateSymbol type="NOR" x={928} y={964} w={42} h={32} active={(signals.bit1 | signals.bit2 | signals.bit4) === 0} activeColor={COLORS.bus} label="NOR3" />
          <text x="949" y="1008" textAnchor="middle" fontSize="7.8" fill={(signals.bit1 | signals.bit2 | signals.bit4) === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${(signals.bit1 | signals.bit2 | signals.bit4) === 0 ? 1 : 0}` : 'B1,2,4=0'}</text>
          <GateSymbol type="NAND" x={1004} y={976} w={44} h={36} active={signals.zHiBusHit_n === 1} activeColor={COLORS.bus} label="NAND3" />
          <text x="1026" y="1028" textAnchor="middle" fontSize="8.8" fontWeight="700" fill={signals.zHiBusHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/ZHI={signals.zHiBusHit_n}</text>
          <text x="1140" y="1044" textAnchor="middle" fontSize="8.8" fontWeight="700" fill={signals.zhhHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>UND mit /ZHH={signals.zhhHit_n}</text>
          <text x="1140" y="906" textAnchor="middle" fontSize="8.8" fontWeight="700" fill={signals.muxDirS === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>UND mit /ZLH={signals.zlhHit_n}, /ZLL={signals.zllHit_n}</text>
          {!minimal && <text x="854" y="1042" fontSize="8.2" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Bus[3:0] → Z[7:4] (00101 zzz)</text>}
        </g>

        {/* Foreground Group C: Takt-Logik */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('clockLogic'); }} className="cursor-pointer">
          <rect x="1102" y="842" width="184" height="214" rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="1114" y="857" fontSize="10" fontWeight="700" fill="#1E293B">Takt-Logik (2×UND + 3×OR)</text>}
          <GateSymbol type="AND" x={1118} y={862} w={42} h={30} active={signals.zClkEnable_n === 1} activeColor="#059669" label="UND" />
          <text x="1113" y="865" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.aluHit_n === 1 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.aluHit_n}</text>
          <text x="1113" y="895" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.constHit_n === 1 ? COLORS.constWire : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.constHit_n}</text>
          <text x="1139" y="906" textAnchor="middle" fontSize="7.8" fontWeight="700" fill={signals.zClkEnable_n === 1 ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>={signals.zClkEnable_n}</text>

          <GateSymbol type="OR" x={1228} y={870} w={42} h={32} active={signals.clkZ === 1} activeColor="#059669" label="OR" />
          <text x="1223" y="874" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.zClkEnable_n === 1 ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.zClkEnable_n}</text>
          <text x="1223" y="905" textAnchor="end" fontSize="7.2" fontWeight="700" fill={state.clock === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{state.clock}</text>
          <text x="1249" y="914" textAnchor="middle" fontSize="8" fontWeight="700" fill={signals.clkZ === 0 ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `LO=${signals.clkZ}` : `CLK LO=${signals.clkZ}`}</text>

          <GateSymbol type="OR" x={1168} y={936} w={42} h={32} active={signals.clkFlags === 1} activeColor={COLORS.carry} label="OR" />
          <text x="1163" y="939" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.aluHit_n === 1 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.aluHit_n}</text>
          <text x="1163" y="972" textAnchor="end" fontSize="7.2" fontWeight="700" fill={state.clock === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{state.clock}</text>
          <text x="1189" y="982" textAnchor="middle" fontSize="8" fontWeight="700" fill={signals.clkFlags === 0 ? COLORS.carry : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>CLK FF={signals.clkFlags}</text>

          <GateSymbol type="AND" x={1118} y={992} w={42} h={30} active={signals.zHiClkEnable_n === 1} activeColor={COLORS.constHi} label="UND" />
          <text x="1113" y="995" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.zHiBusHit_n === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.zHiBusHit_n}</text>
          <text x="1113" y="1025" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.constHiHit_n === 1 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.constHiHit_n}</text>
          <text x="1139" y="1036" textAnchor="middle" fontSize="7.8" fontWeight="700" fill={signals.zHiClkEnable_n === 1 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>={signals.zHiClkEnable_n}</text>

          <GateSymbol type="OR" x={1228} y={998} w={42} h={32} active={signals.clkZHi === 1} activeColor={COLORS.constHi} label="OR" />
          <text x="1223" y="1001" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.zHiClkEnable_n === 1 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.zHiClkEnable_n}</text>
          <text x="1223" y="1032" textAnchor="end" fontSize="7.2" fontWeight="700" fill={state.clock === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{state.clock}</text>
          <text x="1249" y="1042" textAnchor="middle" fontSize="8" fontWeight="700" fill={signals.clkZHi === 0 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `HI=${signals.clkZHi}` : `CLK HI=${signals.clkZHi}`}</text>
        </g>

        {/* Foreground Group D: Erkenner Konstante LO (11x00) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detConst'); }} className="cursor-pointer">
          <rect x="1332" y="742" width="212" height={minimal ? '138' : '162'} rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="1346" y="762" fontSize="10.5" fontWeight="700" fill="#1E293B">Erkenner Konst LO (11x00)</text>}
          <GateSymbol type="NOR" x={1368} y={798} w={42} h={34} active={signals.nor45 === 1} activeColor={COLORS.constWire} label="NOR" />
          <text x="1389" y="846" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={signals.nor45 === 1 ? COLORS.constWire : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${signals.nor45}` : `B4,5 → ${signals.nor45}`}</text>
          <GateSymbol type="NAND" x={1442} y={798} w={46} h={36} active={signals.constHit_n === 1} activeColor={COLORS.constWire} label="NAND3" />
          <text x="1465" y="850" textAnchor="middle" fontSize="9" fontWeight="700" fill={signals.constHit_n === 0 ? COLORS.constWire : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/LO={signals.constHit_n}</text>
          <g transform="translate(1502, 744)">
            {signals.muxS === 1 && (
              <path d="M 2 34 L 14 10 L 26 34 Z" fill="none" stroke={COLORS.constWire} strokeOpacity={0.28} strokeWidth="6" strokeLinejoin="round" />
            )}
            <path d="M 2 34 L 14 10 L 26 34 Z" fill={signals.muxS === 1 ? '#FFF7ED' : '#F8FAFC'} stroke={signals.muxS === 1 ? COLORS.constWire : '#64748B'} strokeWidth={signals.muxS === 1 ? '2.2' : '1.5'} />
            <circle cx="14" cy="6" r="3.8" fill={signals.muxS === 1 ? COLORS.constWire : '#FFFFFF'} stroke={signals.muxS === 1 ? COLORS.constWire : '#64748B'} strokeWidth={signals.muxS === 1 ? '2.2' : '1.5'} />
            <text x="14" y="30" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={signals.muxS === 1 ? COLORS.constWire : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>NOT</text>
          </g>
          {!minimal && <text x="1346" y="886" fontSize="8.5" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Z unten · S_LO={signals.muxS}</text>}
        </g>

        {/* Foreground Group D2: Erkenner Konstante HI (10x00) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detConst'); }} className="cursor-pointer">
          <rect x="1332" y="928" width="212" height="128" rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="1346" y="948" fontSize="10.5" fontWeight="700" fill="#1E293B">Erkenner Konst HI (10x00)</text>}
          <GateSymbol type="NOT" x={1368} y={968} w={32} h={28} active={signals.notBit2 === 1} activeColor={COLORS.constHi} label="NOT" />
          <text x="1384" y="1008" textAnchor="middle" fontSize="8.2" fontWeight="700" fill={signals.notBit2 === 1 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${signals.notBit2}` : `!B2=${signals.notBit2}`}</text>
          <GateSymbol type="NAND" x={1442} y={964} w={46} h={36} active={signals.constHiHit_n === 1} activeColor={COLORS.constHi} label="NAND3" />
          <text x="1465" y="1016" textAnchor="middle" fontSize="9" fontWeight="700" fill={signals.constHiHit_n === 0 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/HI={signals.constHiHit_n}</text>
          <g transform="translate(1502, 934)">
            {signals.muxHiS === 1 && (
              <path d="M 2 34 L 14 10 L 26 34 Z" fill="none" stroke={COLORS.constHi} strokeOpacity={0.28} strokeWidth="6" strokeLinejoin="round" />
            )}
            <path d="M 2 34 L 14 10 L 26 34 Z" fill={signals.muxHiS === 1 ? '#FFFBEB' : '#F8FAFC'} stroke={signals.muxHiS === 1 ? COLORS.constHi : '#64748B'} strokeWidth={signals.muxHiS === 1 ? '2.2' : '1.5'} />
            <circle cx="14" cy="6" r="3.8" fill={signals.muxHiS === 1 ? COLORS.constHi : '#FFFFFF'} stroke={signals.muxHiS === 1 ? COLORS.constHi : '#64748B'} strokeWidth={signals.muxHiS === 1 ? '2.2' : '1.5'} />
            <text x="14" y="30" textAnchor="middle" fontSize="6.5" fontWeight="700" fill={signals.muxHiS === 1 ? COLORS.constHi : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>NOT</text>
          </g>
          {!minimal && <text x="1346" y="1038" fontSize="8.5" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Z oben · S_HI={signals.muxHiS}</text>}
        </g>

        {/* Foreground Group E: Erkenner Z→Bus */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detZ'); }} className="cursor-pointer">
          <rect x="1564" y="742" width="234" height={minimal ? '138' : '162'} rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="1578" y="762" fontSize="10.5" fontWeight="700" fill="#1E293B">Erkenner Z→Bus (xxx1 0000)</text>}
          <GateSymbol type="NOR" x={1646} y={792} w={44} h={34} active={signals.nor5678 === 1} activeColor={COLORS.bus} label="NOR4" />
          <text x="1668" y="842" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={signals.nor5678 === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${signals.nor5678}` : `B5–B8 → ${signals.nor5678}`}</text>
          <GateSymbol type="NAND" x={1718} y={802} w={44} h={36} active={signals.zOe_n === 1} activeColor={COLORS.bus} label="NAND" />
          <text x="1740" y="856" textAnchor="middle" fontSize="9" fontWeight="700" fill={signals.zOe_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/OE={signals.zOe_n}</text>
          {!minimal && <text x="1578" y="886" fontSize="8.5" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Low bei xxx1 0000 → Z /OE</text>}
        </g>

        {/* OUT decoder */}
        <g>
          <rect x="1818" y="718" width="364" height="202" rx="10" fill="#F8FAFC" stroke="#CBD5E1" />
          <text x="1832" y="738" fontSize="10" fontWeight="700" fill="#1E293B">OUT · Erkennung und Registertakt</text>
          <Wire id="out-bit1" onPick={handlePickWire} selected={selectedWireId === 'out-bit1'} d="M 1828 562 L 1828 768 L 1840 768" color={COLORS.bit1} width={1.6} active={signals.bit1 === 1} opacity={groupOpacity(filter, ['control', 'io'])} />
          <Wire id="out-bit2" onPick={handlePickWire} selected={selectedWireId === 'out-bit2'} d="M 1840 578 L 1840 800 L 1910 800" color={COLORS.bit2} width={1.6} active={signals.bit2 === 1} opacity={groupOpacity(filter, ['control', 'io'])} />
          <Wire id="out-bit3" onPick={handlePickWire} selected={selectedWireId === 'out-bit3'} d="M 1852 594 L 1852 832 L 1840 832" color={COLORS.bit3} width={1.6} active={signals.bit3 === 1} opacity={groupOpacity(filter, ['control', 'io'])} />
          <Wire id="out-bit4" onPick={handlePickWire} selected={selectedWireId === 'out-bit4'} d="M 1864 610 L 1864 816 L 1910 816" color={COLORS.bit4} width={1.6} active={signals.bit4 === 1} opacity={groupOpacity(filter, ['control', 'io'])} />
          <Wire id="out-bit5" onPick={handlePickWire} selected={selectedWireId === 'out-bit5'} d="M 1876 626 L 1876 860 L 1968 860 L 1968 812 L 1980 812" color={COLORS.bit5} width={1.6} active={signals.bit5 === 1} opacity={groupOpacity(filter, ['control', 'io'])} />
          <GateSymbol type="NOT" x={1840} y={756} w={30} h={24} active={signals.bit1 === 0} activeColor={COLORS.bit1} label="NOT" />
          <GateSymbol type="NOT" x={1840} y={820} w={30} h={24} active={signals.bit3 === 0} activeColor={COLORS.bit3} label="NOT" />
          <Wire id="out-not1-nor" onPick={handlePickWire} selected={selectedWireId === 'out-not1-nor'} d="M 1870 768 L 1890 768 L 1890 780 L 1910 780" color={COLORS.bit1} width={1.6} active={signals.bit1 === 0} opacity={groupOpacity(filter, ['control', 'io'])} />
          <Wire id="out-not3-nor" onPick={handlePickWire} selected={selectedWireId === 'out-not3-nor'} d="M 1870 832 L 1890 832 L 1890 824 L 1910 824" color={COLORS.bit3} width={1.6} active={signals.bit3 === 0} opacity={groupOpacity(filter, ['control', 'io'])} />
          <GateSymbol type="NOR" x={1910} y={772} w={46} h={56} active={outNorActive} activeColor={COLORS.bus} label="NOR4" />
          <Wire id="out-nor-nand" onPick={handlePickWire} selected={selectedWireId === 'out-nor-nand'} d="M 1956 800 L 1980 800" color={COLORS.bus} width={1.8} active={outNorActive} opacity={groupOpacity(filter, ['control', 'io'])} />
          <GateSymbol type="NAND" x={1980} y={782} w={48} h={36} active={signals.outHit_n === 0} activeColor={COLORS.bus} label="NAND2" />
          <text x="2050" y="804" fontSize="8.5" fontWeight="700" fill={signals.outHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{'/OUT=' + signals.outHit_n}</text>
          <Wire id="out-to-clock-or" onPick={handlePickWire} selected={selectedWireId === 'out-to-clock-or'} d="M 2028 800 L 2055 800 L 2055 850 L 2070 850" color={COLORS.bus} width={1.8} active={signals.outHit_n === 0} opacity={groupOpacity(filter, ['control', 'io', 'clock'])} />
          <Wire id="clock-to-out-or" onPick={handlePickWire} selected={selectedWireId === 'clock-to-out-or'} d="M 1220 1084 L 2042 1084 L 2042 876 L 2070 876" color={COLORS.clk} width={1.8} active={systemClock === 1} opacity={groupOpacity(filter, ['clock', 'io'])} />
          <GateSymbol type="OR" x={2070} y={840} w={48} h={40} active={outClock === 1} activeColor={COLORS.clk} label="OR" />
          <text x="2094" y="891" textAnchor="middle" fontSize="8" fontWeight="700" fill={outClock === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{'CLK OUT=' + outClock}</text>
          <Wire id="out-clock-to-574" onPick={handlePickWire} selected={selectedWireId === 'out-clock-to-574'} d="M 2118 860 L 2168 860 L 2168 704 L 2200 704" color={COLORS.clk} width={2} active={outClock === 1} opacity={groupOpacity(filter, ['clock', 'io'])} />
          <rect x="2190" y="520" width="118" height="178" rx="8" fill={signals.outHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={signals.outHit_n === 0 ? COLORS.bus : '#64748B'} strokeWidth="1.7" />
          <text x="2249" y="539" textAnchor="middle" fontSize="9" fontWeight="700" fill="#1E293B">74HC574</text>
          {[7, 6, 5, 4, 3, 2, 1, 0].map((bit) => {
            const y = 562 + (7 - bit) * 16;
            return <Wire key={'out-data-' + bit} id={'out-data-' + bit} onPick={handlePickWire} selected={selectedWireId === 'out-data-' + bit} d={'M 2180 ' + y + ' L 2190 ' + y} color={COLORS.bus} width={1.7} active={signals.busDriven} opacity={groupOpacity(filter, ['bus', 'io'])} />;
          })}
          {[7, 6, 5, 4, 3, 2, 1, 0].map((bit) => {
            const y = 562 + (7 - bit) * 16;
            const on = ((state.outReg >> bit) & 1) === 1;
            return (
              <g key={bit}>
                <text x="2203" y={y + 3} fontSize="7.5" fontWeight="700" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{'D' + bit}</text>
                <circle cx="2287" cy={y} r="5.6" fill={on ? '#EF4444' : '#E2E8F0'} stroke="#64748B" strokeWidth="1" />
              </g>
            );
          })}
          <text x="2249" y="716" textAnchor="middle" fontSize="8" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>{state.outReg.toString(2).padStart(8, '0')}</text>
          <text x="2200" y="691" fontSize="7.5" fontWeight="700" fill={COLORS.clk} style={{ fontFamily: 'var(--font-mono)' }}>CLK</text>
        </g>

        {/* HALT decoder and Continue */}
        <g>
          <rect x="1818" y="930" width="486" height="184" rx="10" fill="#FFF7F7" stroke="#FECACA" />
          <text x="1832" y="949" fontSize="10" fontWeight="700" fill="#991B1B">HALT · Takt sperren und fortsetzen</text>
          <Wire id="halt-bit1" onPick={handlePickWire} selected={selectedWireId === 'halt-bit1'} d="M 1888 562 L 1888 944 L 1938 944" color={COLORS.bit1} width={1.4} active={signals.bit1 === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="halt-bit2" onPick={handlePickWire} selected={selectedWireId === 'halt-bit2'} d="M 1900 578 L 1900 956 L 1938 956" color={COLORS.bit2} width={1.4} active={signals.bit2 === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="halt-bit3" onPick={handlePickWire} selected={selectedWireId === 'halt-bit3'} d="M 1912 594 L 1912 968 L 1938 968" color={COLORS.bit3} width={1.4} active={signals.bit3 === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="halt-bit4" onPick={handlePickWire} selected={selectedWireId === 'halt-bit4'} d="M 1924 610 L 1924 980 L 1938 980" color={COLORS.bit4} width={1.4} active={signals.bit4 === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="halt-bit5" onPick={handlePickWire} selected={selectedWireId === 'halt-bit5'} d="M 1936 626 L 1936 1010 L 1938 1010" color={COLORS.bit5} width={1.4} active={signals.bit5 === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="halt-bit6" onPick={handlePickWire} selected={selectedWireId === 'halt-bit6'} d="M 1948 642 L 1948 1022 L 1938 1022" color={COLORS.bit6} width={1.4} active={signals.bit6 === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="halt-bit7" onPick={handlePickWire} selected={selectedWireId === 'halt-bit7'} d="M 1960 658 L 1960 1034 L 1938 1034" color={COLORS.bit7} width={1.4} active={signals.bit7 === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="halt-bit8" onPick={handlePickWire} selected={selectedWireId === 'halt-bit8'} d="M 1972 674 L 1972 1060 L 1840 1060 L 1840 1068" color={COLORS.bit8} width={1.4} active={signals.bit8 === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <GateSymbol type="NOR" x={1938} y={936} w={46} h={48} active={haltNorAActive} activeColor="#DC2626" label="NOR4" />
          <GateSymbol type="NOT" x={1840} y={1068} w={30} h={24} active={signals.bit8 === 0} activeColor="#DC2626" label="NOT" />
          <Wire id="halt-not8" onPick={handlePickWire} selected={selectedWireId === 'halt-not8'} d="M 1870 1080 L 1912 1080 L 1912 1028 L 1938 1028" color={COLORS.bit8} width={1.5} active={signals.bit8 === 0} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <GateSymbol type="NOR" x={1938} y={1004} w={46} h={48} active={haltNorBActive} activeColor="#DC2626" label="NOR4" />
          <Wire id="halt-nor-and-a" onPick={handlePickWire} selected={selectedWireId === 'halt-nor-and-a'} d="M 1984 960 L 2010 960 L 2010 972" color="#DC2626" width={1.8} active={haltNorAActive} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="halt-nor-and-b" onPick={handlePickWire} selected={selectedWireId === 'halt-nor-and-b'} d="M 1984 1028 L 2010 1028 L 2010 998" color="#DC2626" width={1.8} active={haltNorBActive} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <GateSymbol type="AND" x={2010} y={966} w={46} h={38} active={signals.haltHit === 1} activeColor="#DC2626" label="AND" />
          <text x="2080" y="990" fontSize="8.5" fontWeight="700" fill={signals.haltHit === 1 ? '#DC2626' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{'HALT=' + signals.haltHit}</text>
          <Wire id="halt-to-system-or" onPick={handlePickWire} selected={selectedWireId === 'halt-to-system-or'} d="M 2056 985 L 2082 985 L 2082 1060 L 2110 1060" color="#DC2626" width={1.8} active={signals.haltHit === 1} opacity={groupOpacity(filter, ['control', 'clock'])} />
          <Wire id="clock-to-system-or" onPick={handlePickWire} selected={selectedWireId === 'clock-to-system-or'} d="M 1220 1084 L 2082 1084 L 2082 1080 L 2110 1080" color={COLORS.clk} width={1.8} active={systemClock === 1} opacity={groupOpacity(filter, ['clock'])} />
          <GateSymbol type="OR" x={2110} y={1042} w={48} h={40} active={systemClock === 1} activeColor={COLORS.clk} label="OR" />
          <text x="2134" y="1096" textAnchor="middle" fontSize="8" fontWeight="700" fill={systemClock === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{'CLK_SYS=' + systemClock}</text>
          <g onClick={(event) => { event.stopPropagation(); onWeiter?.(); }} className={onWeiter ? 'cursor-pointer' : undefined}>
            <rect x="2180" y="962" width="108" height="38" rx="7" fill="#0F766E" stroke="#115E59" strokeWidth="1.4" />
            <text x="2234" y="986" textAnchor="middle" fontSize="10" fontWeight="700" fill="#FFFFFF">Weiter →</text>
          </g>
        </g>

      </svg>

      {/* Live Wire Inspector Popover (shown when user taps/clicks any wire segment) */}
      {selectedWire && (
        <div
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-[360px] z-20 bg-white/95 backdrop-blur-md border border-slate-300 rounded-xl shadow-lg p-3.5 text-slate-900 select-text"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: selectedWire.color }} />
                <h3 className="text-xs sm:text-sm font-semibold text-slate-900 leading-tight truncate">
                  {selectedWire.title}
                </h3>
              </div>
              <p className="mt-1 text-xs text-slate-600 leading-snug">{selectedWire.fn}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedWireId(null)}
              aria-label="Kabel-Info schließen"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-2.5 pt-2 border-t border-slate-100 grid grid-cols-3 gap-2 font-mono text-[11px]">
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-slate-400 font-sans font-semibold">Breite</div>
              <div className="font-bold text-slate-800">{selectedWire.bits} Bit</div>
            </div>
            <div className="col-span-2">
              <div className="text-[9.5px] uppercase tracking-wider text-slate-400 font-sans font-semibold">Aktuelle Bits</div>
              <div className="font-bold text-teal-900 truncate tabular-nums">{selectedWire.value}</div>
            </div>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px]">
            <span className="text-slate-500">Zustand:</span>
            <span
              className={`font-mono font-semibold ${
                selectedWire.stateTone === 'on'
                  ? 'text-emerald-700'
                  : selectedWire.stateTone === 'activeLow'
                  ? 'text-rose-700'
                  : selectedWire.stateTone === 'bus'
                  ? 'text-teal-700'
                  : 'text-slate-500'
              }`}
            >
              {selectedWire.stateLabel}
            </span>
          </div>
        </div>
      )}

      {/* Subtle floating legend when no wire is selected */}
      {!minimal && !fullscreen && !selectedWire && (
        <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 bg-white/90 backdrop-blur-sm border border-slate-200 rounded-md px-2.5 py-1.5 text-[11px] text-slate-600">
          <span>2 Finger / Touchpad-Pinch / ↑↓: Zoom</span>
          <span aria-hidden="true">·</span>
          <span>Klick auf Kabel: Bits & Funktion</span>
          <span aria-hidden="true">·</span>
          <span>Enter: Flanke ↑</span>
        </div>
      )}
    </div>
  );
}
