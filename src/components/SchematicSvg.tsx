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
  onWeiter?: () => void;
  onPowerReset?: () => void;
  edgeFlashKey: number;
  zoom: number;
  onZoomChange: (z: number) => void;
  minimal?: boolean;
  fullscreen?: boolean;
  resetSignal?: number;
}

const BASE_W = 3090;
const BASE_H = 1236;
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
    return { id, title: '8-Bit Datenbus (Hauptleitung)', fn: 'Verbindet alle Register-Eingänge und -Ausgänge, Z, das Ausgaberegister (OUT), das Adressregister (ADR), den Bus-Wähler (74HC157 WAHL), 157 ALL und den RAM/PC.', bits: 8, value: busBin, stateLabel: s.busDriven ? `Aktiv: ${s.busSource}` : 'Hi-Z', stateTone: s.busDriven ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id === 'bus-to-out') {
    return { id, title: 'Datenbus → Ausgaberegister 74HC574 (D0–D7)', fn: 'Führt alle 8 Datenbus-Bits parallel zum Ausgaberegister. Übernommen wird nur bei Befehl OUT (101 01 zzz) und steigender Taktflanke.', bits: 8, value: busBin, stateLabel: s.outHit_n === 0 ? 'OUT aktiv → übernimmt bei ↑' : s.busDriven ? `Bus: ${s.busSource}` : 'Hi-Z', stateTone: s.outHit_n === 0 ? 'on' : s.busDriven ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id === 'out-oe-gnd') {
    return { id, title: 'Ausgaberegister /OE → GND', fn: 'Fest auf Masse (0): Die 8 Ausgänge Q7–Q0 treiben dauerhaft die 8 Anzeige-LEDs.', bits: 1, value: '0', stateLabel: 'dauerhaft aktiv (LOW=0)', stateTone: 'activeLow', color: '#64748B' };
  }
  if (id.startsWith('out-led-')) {
    const bit = Number(id.slice(8));
    const on = (state.outReg >> bit) & 1;
    return { id, title: `Ausgaberegister Q${bit} → LED ${bit}`, fn: `Zeigt Bit ${bit} des gespeicherten Ausgabewerts (${binSpaced8(state.outReg)} = ${state.outReg}) über einen 330-Ω-Vorwiderstand nach GND.`, bits: 1, value: `${on}`, stateLabel: on ? 'LEUCHTET (1)' : 'aus (0)', stateTone: bitTone(on), color: '#DC2626' };
  }
  if (id === 'bus-to-pc') {
    return { id, title: 'Datenbus → Zähler PC (D0–D7)', fn: 'Liefert die Zieladresse für Sprungbefehle (JNZ, JZ, JC, JMP, JNC), wenn /LOAD auf 0 geht.', bits: 8, value: busBin, stateLabel: s.pcLoad_n === 0 ? 'Wird bei ↑ geladen' : 'wartet (/LOAD=1)', stateTone: s.pcLoad_n === 0 ? 'activeLow' : 'off', color: COLORS.bus };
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
    return { id, title: 'Datenbus → 74HC157 (WAHL) → ALU Eingang B', fn: 'Der zusätzliche 74HC157 (WAHL) gibt normal die unteren 4 Bus-Bits (S=0) weiter, bei ZHH (010 01 zzz) und ZLH (011 01 zzz) die oberen 4 Bits (S=1).', bits: 4, value: `${toBin(s.aluB, 4)} (${s.aluB})`, stateLabel: s.selHiS === 1 ? 'WAHL: obere 4 Bit (Bus 4–7)' : s.busDriven ? `untere 4 Bit (${s.busSource})` : 'Hi-Z / 0', stateTone: s.busDriven ? 'bus' : 'off', color: COLORS.bus };
  }
  if (id === 'z-wahl-sel') {
    return { id, title: 'S_WAHL → 74HC157 (WAHL) Pin S', fn: 'Steuersignal für die Nibble-Auswahl vom Datenbus: 1 bei 01x 01 zzz (ZHH & ZLH → Bus[7:4]), sonst 0 (Bus[3:0]).', bits: 1, value: `${s.selHiS}`, stateLabel: s.selHiS === 1 ? 'HIGH (1) → Bus 4–7' : 'LOW (0) → Bus 0–3', stateTone: bitTone(s.selHiS), color: COLORS.bus };
  }
  if (id === 'z-dir-sel') {
    return { id, title: 'S_DIR → 157 DIR Pin S', fn: 'Steuert den Direkt-Umschalter vor 74HC157 (LO): 1 bei ZLH (011 01) oder ZLL (100 01) → Direktpfad vom Bus statt ALU.', bits: 1, value: `${s.muxDirS}`, stateLabel: s.muxDirS === 1 ? 'HIGH (1) → Direkt (WAHL)' : 'LOW (0) → ALU-Ergebnis', stateTone: bitTone(s.muxDirS), color: COLORS.bus };
  }
  if (id === 'wahl-to-dir') {
    return { id, title: '74HC157 (WAHL) Ausgang → 157 DIR InB', fn: 'Umgeht die ALU für die Direktkopierbefehle ZLH (Bus[7:4] → Z[3:0]) und ZLL (Bus[3:0] → Z[3:0]).', bits: 4, value: `${toBin(s.aluB, 4)} (${s.aluB})`, stateLabel: s.muxDirS === 1 ? 'AKTIV (Direkt → Z[3:0])' : 'nicht gewählt (ALU aktiv)', stateTone: s.muxDirS === 1 ? 'on' : 'off', color: COLORS.bus };
  }
  if (id === 'z-to-bus') {
    const on = s.zOe_n === 0;
    return { id, title: 'Zwischenregister Z → Datenbus', fn: 'Gibt den gespeicherten 8-Bit-Wert aus Z (High-Nibble 10x00 + Low-Nibble ALU/11x00) auf den Datenbus aus, wenn /OE=0.', bits: 8, value: on ? `${binSpaced8(state.zReg)} (${state.zReg})` : `Hi-Z (Z=${binSpaced8(state.zReg)})`, stateLabel: lowActiveState(s.zOe_n), stateTone: lowActiveTone(s.zOe_n), color: COLORS.bus };
  }
  if (id === 'addr-gate') {
    const rawBin = binSpaced8(s.instruction);
    const cmdBin = s.cmdAllow === 0 ? '0000 0000' : rawBin;
    return {
      id,
      title: 'Befehlsbus-Sperre: 8× UND (2× 74HC08) mit /MASK',
      fn: 'Zieht bei /MASK = NOR(A, memPhase) = 0 (Sprung-Adress-Byte, LOAD Takt 2 oder STORE Takt 2) alle 8 Befehlsleitungen auf 0000 0000 (NOP).',
      bits: 8,
      value: `${rawBin} → ${cmdBin}`,
      stateLabel: s.cmdAllow === 0 ? 'GESPERRT (/MASK=0 → NOP)' : 'Durchlass (/MASK=1)',
      stateTone: s.cmdAllow === 0 ? 'activeLow' : 'on',
      color: COLORS.jump,
    };
  }
  if (id === 'ram-buf-244') {
    const rawBin = binSpaced8(s.instruction);
    const open = s.ramBufOe_n === 0 && s.ramOe_n === 0;
    return {
      id,
      title: 'Puffer 74HC244 (RAM → Datenbus, /OE = NOR(A, L))',
      fn: 'Schaltet in der Sprung-Adress-Phase (A=1) oder in LOAD Takt 2 (L=1) das gelesene Byte vom 6116-RAM auf den Datenbus.',
      bits: 8,
      value: open ? `${rawBin} (${s.instruction})` : 'Hi-Z (getrennt)',
      stateLabel: open ? 'OFFEN (/OE=0 → Bus)' : 'gesperrt (/OE=1)',
      stateTone: open ? 'activeLow' : 'off',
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
      fn: 'Ist 1 bei 001 000 00/01/10/11 & 001 001 01 (JNZ/JZ/JC/JMP/JNC next). Liegt am D-Eingang von FF A an und wird erst bei der Taktflanke (CLK ↑) für den nächsten Takt gespeichert.',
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
    const sys = state.clock | s.haltHit;
    return { id, title: 'Systemtakt (sys) → Input-Decoder (/G2A)', fn: 'Sperrt den Decoder bei sys=HIGH (inkl. HALT), damit das Zielregister exakt bei der steigenden Flanke speichert.', bits: 1, value: `${sys}`, stateLabel: s.haltHit === 1 ? 'HIGH (1) — HALT sperrt' : bitState(sys), stateTone: s.haltHit === 1 ? 'activeLow' : bitTone(sys), color: COLORS.clk };
  }
  if (id.startsWith('indec-y-')) {
    const i = Number(id.slice(8));
    const y = s.inDecY[i];
    return { id, title: `Input-Decoder Y${i} → Register ${REGISTER_NAMES[i]} CLK`, fn: `Active-LOW-Taktleitung zum Laden von Register ${REGISTER_NAMES[i]} aus dem Datenbus.`, bits: 1, value: `${y}`, stateLabel: lowActiveState(y), stateTone: lowActiveTone(y), color: COLORS.bit4 };
  }
  if (id.startsWith('outdec-tap-')) {
    const i = Number(id.slice(11));
    const b = s.bits[i];
    const pin = ['Enable G1 (B5 | SHR8)', 'Out2 / C', 'Out1 / B', 'Out0 / A'][i - 4];
    return { id, title: `Bit ${i + 1} → Output-Decoder (${pin})`, fn: i === 4 ? 'Aktiviert den Output-Decoder über OR(Bit 5, SHR8), damit das gewählte Quellregister auf den Bus gelegt wird.' : 'Wählt gemeinsam mit den anderen Output-Bits das Quellregister A–H.', bits: 1, value: `${b}`, stateLabel: bitState(b), stateTone: bitTone(b), color: RAIL_COLORS[i] };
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
    return { id, title: 'ALU Ergebnis (R0–R3) → 157 DIR InA', fn: 'Leitet das 4-Bit-Rechenergebnis der ALU an Eingang A von 157 DIR (bei ZLH/ZLL wird stattdessen direkt der Bus übernommen).', bits: 4, value: `${toBin(s.aluResult, 4)} (${s.aluResult})`, stateLabel: s.muxDirS === 0 && s.muxS === 0 ? 'ausgewählt (S_DIR=0, S_LO=0)' : 'nicht gewählt', stateTone: s.muxDirS === 0 && s.muxS === 0 ? 'on' : 'off', color: COLORS.alu };
  }
  if (id === 'mux157-dir-out') {
    return { id, title: '157 DIR Ausgang Y → 74HC157 LO InA', fn: 'Gibt entweder das ALU-Ergebnis (S_DIR=0) oder direkt das gewählte Bus-Nibble (S_DIR=1 bei ZLH/ZLL) an 74HC157 (LO) weiter.', bits: 4, value: `${toBin(s.muxDirS === 1 ? s.aluB : s.aluResult, 4)} (${s.muxDirS === 1 ? s.aluB : s.aluResult})`, stateLabel: s.muxDirS === 1 ? 'Quelle: Direkt (WAHL)' : 'Quelle: ALU', stateTone: s.muxS === 0 ? 'on' : 'off', color: s.muxDirS === 1 ? COLORS.bus : COLORS.alu };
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
    return { id, title: 'Carry-FF Q (OUT) → 8:1 Mux (010: JC)', fn: 'Bedingung für JC (Jump if Carry): Löst bei 001 000 10 und Carry=1 einen 2-Byte-Sprung aus.', bits: 1, value: `${state.carryFlag}`, stateLabel: bitState(state.carryFlag), stateTone: bitTone(state.carryFlag), color: COLORS.carry };
  }
  if (id === 'zero-nor-to-ff') {
    return { id, title: 'Zero-NOR4 → Z0-Mux → Zero-FF (D)', fn: 'Ist 1 genau dann, wenn alle 4 ALU-Ergebnisbits 0 sind (0000).', bits: 1, value: `${s.aluZeroNow}`, stateLabel: bitState(s.aluZeroNow), stateTone: bitTone(s.aluZeroNow), color: COLORS.zero };
  }
  if (id === 'zero-to-151') {
    return { id, title: 'Zero-FF Q (OUT) → 8:1 Mux (001: JZ)', fn: 'Bedingung für JZ (Jump if Zero): Löst bei 001 000 01 und Zero=1 einen 2-Byte-Sprung aus.', bits: 1, value: `${state.zeroFlag}`, stateLabel: bitState(state.zeroFlag), stateTone: bitTone(state.zeroFlag), color: COLORS.zero };
  }
  if (id === 'mux157-to-z') {
    return { id, title: '74HC157 LO Ausgang Y → Z (D0–D3)', fn: 'Übergibt entweder den Ausgang von 157 DIR (ALU oder Direkt bei ZLH/ZLL, S_LO=0) oder die 4-Bit-Konstante LO (S_LO=1) in Z[3:0].', bits: 4, value: `${toBin(s.muxOut, 4)} (${s.muxOut})`, stateLabel: s.muxS === 1 ? 'Quelle: Konstante LO' : s.muxDirS === 1 ? 'Quelle: Direkt (ZLH/ZLL)' : 'Quelle: ALU', stateTone: s.zClkEnable_n === 0 ? 'on' : 'off', color: s.muxS === 1 ? COLORS.constWire : s.muxDirS === 1 ? COLORS.bus : COLORS.alu };
  }
  if (id === 'mux157-hi-to-z') {
    return { id, title: '74HC157 HI Ausgang Y → Z (D4–D7)', fn: 'Übergibt entweder den Ausgang von 74HC157 WAHL (S_HI=0: ZHI Bus[3:0] oder ZHH Bus[7:4]) oder die 4-Bit-Konstante HI (S_HI=1, 10x00xxx) in Z[7:4].', bits: 4, value: `${toBin(s.muxHiOut, 4)} (${s.muxHiOut} → +${s.muxHiOut << 4})`, stateLabel: s.muxHiS === 1 ? 'Quelle: Konstante HI' : s.zhhHit_n === 0 ? 'Quelle: Bus 4–7 (ZHH)' : 'Quelle: Bus 0–3 (ZHI)', stateTone: s.zHiClkEnable_n === 0 ? 'on' : 'off', color: s.muxHiS === 1 ? COLORS.constHi : COLORS.bus };
  }
  if (id === 'bus-to-157-hi') {
    return { id, title: '74HC157 (WAHL) → 74HC157 HI InA & 157 DIR InB', fn: 'Transportiert das ausgewählte 4-Bit-Bus-Nibble zu 74HC157 HI (für ZHI 00101 / ZHH 01001) und zu 157 DIR (für ZLH 01101 / ZLL 10001).', bits: 4, value: `${toBin(s.aluB, 4)} (${s.aluB})`, stateLabel: s.zhhHit_n === 0 ? 'AKTIV (ZHH: Bus 4–7)' : s.zHiBusHit_n === 0 ? 'AKTIV (ZHI: Bus 0–3)' : s.muxDirS === 1 ? 'AKTIV (Direkt → Z[3:0])' : s.busDriven ? `vom Bus (${s.busSource})` : 'Hi-Z / 0', stateTone: s.zhhHit_n === 0 || s.zHiBusHit_n === 0 || s.muxDirS === 1 ? 'on' : s.busDriven ? 'bus' : 'off', color: COLORS.bus };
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
    return { id, title: 'Bit 7 → 8:1-Mux Auswahl S1 (B)', fn: `Bit 6–8 (${toBin(s.jmpCondSel, 3)}) wählen den Sprung: 000=JNZ, 001=JZ, 010=JC, 011=JMP, 100=JMP H, 101=JNC.`, bits: 1, value: `${s.bit7}`, stateLabel: bitState(s.bit7), stateTone: bitTone(s.bit7), color: COLORS.bit7 };
  }
  if (id === 'jmp-s-1') {
    return { id, title: 'Bit 8 → 8:1-Mux Auswahl S0 (A)', fn: `Bit 6–8 (${toBin(s.jmpCondSel, 3)}) wählen den Sprung: 000=JNZ, 001=JZ, 010=JC, 011=JMP, 100=JMP H, 101=JNC.`, bits: 1, value: `${s.bit8}`, stateLabel: bitState(s.bit8), stateTone: bitTone(s.bit8), color: COLORS.bit8 };
  }
  if (id === 'jmp-s-b6') {
    return { id, title: 'Bit 6 → 8:1-Mux Auswahl S2 (C)', fn: `Schaltet zwischen 001000xx (000=JNZ, 001=JZ, 010=JC, 011=JMP) und 001001xx (100=JMP H, 101=JNC) um.`, bits: 1, value: `${s.bit6}`, stateLabel: bitState(s.bit6), stateTone: bitTone(s.bit6), color: COLORS.bit6 };
  }
  if (id === 'zero-inv-to-151') {
    const v = state.zeroFlag ^ 1;
    return { id, title: 'Zero-FF /Q → 8:1 Mux (000: JNZ)', fn: 'Invertierter Ausgang /Q des 74HC74 (0 neue Gatter!). Löst bei 001 000 00 und Zero=0 einen 2-Byte-Sprung aus.', bits: 1, value: `${v}`, stateLabel: bitState(v), stateTone: bitTone(v), color: COLORS.zero };
  }
  if (id === 'carry-inv-to-151') {
    const v = state.carryFlag ^ 1;
    return { id, title: 'Carry-FF /Q → 8:1 Mux (101: JNC)', fn: 'Invertierter Ausgang /Q des 74HC74 (0 neue Gatter!). Löst bei 001 001 01 und Carry=0 einen 2-Byte-Sprung aus.', bits: 1, value: `${v}`, stateLabel: bitState(v), stateTone: bitTone(v), color: COLORS.carry };
  }
  if (id === 'jmp-cond-to-ff') {
    return { id, title: '8:1-Mux Ausgang Y → ADDR-Phase-FF', fn: 'Ergebnis der Sprungbedingung (000=!Z, 001=Z, 010=C, 011=1, 101=!C). Wird beim 2-Byte-Sprung für das nächste Byte gespeichert.', bits: 1, value: `${s.jmpCondY}`, stateLabel: s.jmpCondY === 1 ? '1 (springen)' : '0 (überspr.)', stateTone: bitTone(s.jmpCondY), color: COLORS.jump };
  }
  if (id === 'jmp-prefix-in') {
    return { id, title: 'Prefix 001 00 → Sprung-Erkenner', fn: 'Aktiv bei 001 000 xx (JNZ/JZ/JC/JMP), 001 001 00 (JMP H) und 001 001 01 (JNC).', bits: 1, value: `${s.jmpPrefix_n}`, stateLabel: lowActiveState(s.jmpPrefix_n), stateTone: lowActiveTone(s.jmpPrefix_n), color: COLORS.jump };
  }
  if (id === 'pc-load') return { id, title: '/LOAD → Zähler PC /LOAD', fn: 'Active-LOW: Bei 0 übernimmt der PC bei der nächsten Taktflanke die 8-Bit-Adresse (aus dem Adress-Byte oder aus Register H bei JMP H).', bits: 1, value: `${s.pcLoad_n}`, stateLabel: lowActiveState(s.pcLoad_n), stateTone: lowActiveTone(s.pcLoad_n), color: COLORS.jump };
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
  if (id === 'clk-trunk' || id === 'clk-to-or-ff' || id === 'clk-to-or-z' || id === 'clk-to-or-z-hi' || id === 'clk-to-pc') {
    const sys = state.clock | s.haltHit;
    return { id, title: 'Systemtakt-Leitung (sys = TAKT ODER HALT)', fn: 'Verteilt den gegateten Systemtakt an PC, Input-Decoder, Sprung-FFs, Z-Takt-Logik, Flags und OUT-Takt. Bei HALT=1 (ohne WEITER) bleibt sys dauerhaft HIGH.', bits: 1, value: `${sys}`, stateLabel: s.haltHit === 1 ? 'HIGH (1) — durch HALT gesperrt' : bitState(sys), stateTone: s.haltHit === 1 ? 'activeLow' : bitTone(sys), color: COLORS.clk };
  }
  if (id === 'raw-clk-to-or') {
    return { id, title: 'Roher Taktgenerator (TAKT) → ODER', fn: 'Liefert das ungesperrte Taktsignal (0/1) in das ODER-Gatter für den Systemtakt. Nur wenn HALT=0 (oder WEITER gedrückt) ist, kommt die Flanke durch.', bits: 1, value: `${state.clock}`, stateLabel: bitState(state.clock), stateTone: bitTone(state.clock), color: COLORS.clk };
  }
  if (id === 'sys-clk-out') {
    const sys = state.clock | s.haltHit;
    return { id, title: 'TAKT ODER HALT → Systemtakt (sys)', fn: 'Ausgang des finalen ODER-Gatters: Hält den kompletten Computer auf HIGH an, solange HALT aktiv ist und WEITER nicht gedrückt wird.', bits: 1, value: `${sys}`, stateLabel: s.haltHit === 1 ? 'GESPERRT (HALT=1)' : bitState(sys), stateTone: s.haltHit === 1 ? 'activeLow' : bitTone(sys), color: COLORS.clk };
  }
  if (id === 'und-to-or-z') return { id, title: 'UND6 LO → OR (Freigabe CLK Z_LO)', fn: 'Verknüpft /ALU, /LO, /ZLH, /ZLL, /ZALL_LOAD und /SHR8. Ist 0, sobald einer dieser Befehle Z[3:0] schreiben will.', bits: 1, value: `${s.zClkEnable_n}`, stateLabel: lowActiveState(s.zClkEnable_n), stateTone: lowActiveTone(s.zClkEnable_n), color: '#059669' };
  if (id === 'und-hi-to-or-z') return { id, title: 'UND5 HI → OR (Freigabe CLK Z_HI)', fn: 'Verknüpft /ZHI, /ZHH, /HI, /ZALL_LOAD und /SHR8. Ist 0, sobald einer dieser Befehle Z[7:4] schreiben will.', bits: 1, value: `${s.zHiClkEnable_n}`, stateLabel: lowActiveState(s.zHiClkEnable_n), stateTone: lowActiveTone(s.zHiClkEnable_n), color: COLORS.constHi };
  if (id === 'zhh-to-und') return { id, title: '/ZHH → UND5 HI (Taktfreigabe Z[7:4])', fn: 'Active-LOW: Ist 0 bei Befehl 010 01 zzz (obere 4 Bus-Bits → obere 4 Bit von Z).', bits: 1, value: `${s.zhhHit_n}`, stateLabel: lowActiveState(s.zhhHit_n), stateTone: lowActiveTone(s.zhhHit_n), color: COLORS.bus };
  if (id === 'zlh-to-und') return { id, title: '/ZLH → UND6 LO (Taktfreigabe Z[3:0])', fn: 'Active-LOW: Ist 0 bei Befehl 011 01 zzz (obere 4 Bus-Bits → untere 4 Bit von Z).', bits: 1, value: `${s.zlhHit_n}`, stateLabel: lowActiveState(s.zlhHit_n), stateTone: lowActiveTone(s.zlhHit_n), color: COLORS.bus };
  if (id === 'zll-to-und') return { id, title: '/ZLL → UND6 LO (Taktfreigabe Z[3:0])', fn: 'Active-LOW: Ist 0 bei Befehl 100 01 zzz (untere 4 Bus-Bits → untere 4 Bit von Z).', bits: 1, value: `${s.zllHit_n}`, stateLabel: lowActiveState(s.zllHit_n), stateTone: lowActiveTone(s.zllHit_n), color: COLORS.bus };
  if (id === 'flags-clk-and') return { id, title: 'UND(/ALU, /SHR8) → OR (CLK FF)', fn: 'Active-LOW: Gibt Carry-FF und Zero-FF bei ALU (00001) ODER SHR8 (01000) zum Speichern frei.', bits: 1, value: `${s.flagsClkEnable_n}`, stateLabel: lowActiveState(s.flagsClkEnable_n), stateTone: lowActiveTone(s.flagsClkEnable_n), color: COLORS.carry };
  if (id === 'clk-flags') return { id, title: 'CLK FF → Carry-FF & Zero-FF', fn: 'Speichert Carry und Zero bei ALU-Befehlen (00001) und SHR8 (01000). Alle anderen Befehle lassen die Flags unverändert.', bits: 1, value: `${s.clkFlags}`, stateLabel: bitState(s.clkFlags), stateTone: bitTone(s.clkFlags), color: COLORS.carry };
  if (id === 'clk-z') return { id, title: 'CLK Z_LO → Z (untere 4 Bit)', fn: 'Taktet Z[3:0] bei ALU, KONST (11x00), ZLH, ZLL, ZALL, LOAD Takt 2 und SHR8; sonst blockiert (HIGH).', bits: 1, value: `${s.clkZ}`, stateLabel: bitState(s.clkZ), stateTone: bitTone(s.clkZ), color: '#059669' };
  if (id === 'clk-z-hi') return { id, title: 'CLK Z_HI → Z (obere 4 Bit)', fn: 'Taktet Z[7:4] bei KONSTH (10x00), ZHI, ZHH, ZALL, LOAD Takt 2 und SHR8; sonst blockiert (HIGH).', bits: 1, value: `${s.clkZHi}`, stateLabel: bitState(s.clkZHi), stateTone: bitTone(s.clkZHi), color: COLORS.constHi };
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
  if (id === 'const-s-to-157') return { id, title: 'S_LO (NOT) → Umschalter 74HC157 LO', fn: 'Wählt die Quelle für Z[3:0]: 0 = Ausgang von 157 DIR (ALU oder ZLH/ZLL), 1 = Konstante LO (11x00xxx).', bits: 1, value: `${s.muxS}`, stateLabel: s.muxS === 1 ? '1 → Konstante LO' : s.muxDirS === 1 ? '0 → Direkt (ZLH/ZLL)' : '0 → ALU', stateTone: bitTone(s.muxS), color: COLORS.constWire };
  if (id === 'const-hi-s-to-157') return { id, title: 'S_HI (NOT) → Umschalter 74HC157 HI', fn: 'Wählt die Quelle für Z[7:4]: 0 = 74HC157 WAHL (ZHI / ZHH), 1 = Konstante HI (10x00xxx).', bits: 1, value: `${s.muxHiS}`, stateLabel: s.muxHiS === 1 ? '1 → Konstante HI' : s.selHiS === 1 ? '0 → Bus 4–7 (ZHH)' : '0 → Bus 0–3 (ZHI)', stateTone: bitTone(s.muxHiS), color: COLORS.constHi };
  if (id.startsWith('out-det-b')) {
    const idx = Number(id.slice(9)) - 1;
    const b = s.bits[idx];
    const exp = idx === 0 || idx === 2 || idx === 4 ? 1 : 0;
    return { id, title: `Bit ${idx + 1} → Erkenner OUT (10101)`, fn: `Prüft auf OUT (101 01 zzz): Bit ${idx + 1} muss ${exp} sein.${idx === 0 || idx === 2 ? ' Läuft zuerst durch NOT.' : idx === 4 ? ' Geht direkt an das NAND.' : ''}`, bits: 1, value: `${b}`, stateLabel: b === exp ? `OK (${b})` : `abweichend (${b}, soll ${exp})`, stateTone: b === exp ? 'on' : 'off', color: RAIL_COLORS[idx] };
  }
  if (id === 'out-not-b1') return { id, title: 'NOT(Bit 1) → NOR4 (OUT)', fn: 'Invertiert Bit 1 für NOR4: Für 10101 muss Bit 1 = 1 (also NOT = 0) sein.', bits: 1, value: `${s.bit1 ^ 1}`, stateLabel: bitState(s.bit1 ^ 1), stateTone: bitTone(s.bit1 ^ 1), color: COLORS.bus };
  if (id === 'out-not-b3') return { id, title: 'NOT(Bit 3) → NOR4 (OUT)', fn: 'Invertiert Bit 3 für NOR4: Für 10101 muss Bit 3 = 1 (also NOT = 0) sein.', bits: 1, value: `${s.bit3 ^ 1}`, stateLabel: bitState(s.bit3 ^ 1), stateTone: bitTone(s.bit3 ^ 1), color: COLORS.bus };
  if (id === 'out-nor-to-nand') {
    const outNor = (!s.bit1 || s.bit2 || !s.bit3 || s.bit4) ? 0 : 1;
    return { id, title: 'NOR4 → NAND (Erkenner OUT)', fn: 'Ist 1 genau dann, wenn Bit 1–4 gleich 1010 sind.', bits: 1, value: `${outNor}`, stateLabel: bitState(outNor), stateTone: bitTone(outNor), color: COLORS.bus };
  }
  if (id === 'out-hit-to-or') return { id, title: '/OUT (NAND) → OR (Takt Ausgaberegister)', fn: 'Active-LOW: Ist 0 bei Befehl OUT (101 01 zzz). Gibt dann den Systemtakt für das 74HC574-Ausgaberegister frei.', bits: 1, value: `${s.outHit_n}`, stateLabel: lowActiveState(s.outHit_n), stateTone: lowActiveTone(s.outHit_n), color: COLORS.bus };
  if (id === 'clk-to-or-out') {
    const sys = state.clock | s.haltHit;
    return { id, title: 'Systemtakt (sys) → OR (Ausgaberegister)', fn: 'Zweiter Eingang des OUT-OR-Gatters: Erzeugt die steigende Flanke genau dann, wenn /OUT = 0 ist.', bits: 1, value: `${sys}`, stateLabel: bitState(sys), stateTone: bitTone(sys), color: COLORS.clk };
  }
  if (id === 'out-clk') {
    const clk = (state.clock | s.haltHit) | s.outHit_n;
    return { id, title: 'CLK OUT → 74HC574 Ausgaberegister', fn: 'Gegatetes Taktsignal (sys ODER /OUT): Übernimmt den 8-Bit-Datenbus in die LEDs nur bei Befehl OUT.', bits: 1, value: `${clk}`, stateLabel: clk === 0 ? 'bereit (LOW=0)' : 'HIGH (1)', stateTone: clk === 0 ? 'activeLow' : 'off', color: COLORS.clk };
  }
  if (id.startsWith('halt-det-b')) {
    const idx = Number(id.slice(10)) - 1;
    const b = s.bits[idx];
    const exp = idx === 7 ? 1 : 0;
    return { id, title: `Bit ${idx + 1} → Erkenner HALT (0000 0001)`, fn: `Prüft auf HALT (0000 0001): Bit ${idx + 1} muss ${exp} sein.${idx === 7 ? ' Läuft zuerst durch NOT in NOR4 B.' : ''}`, bits: 1, value: `${b}`, stateLabel: b === exp ? `OK (${b})` : `abweichend (${b}, soll ${exp})`, stateTone: b === exp ? 'on' : 'off', color: RAIL_COLORS[idx] };
  }
  if (id === 'halt-not-b8') return { id, title: 'NOT(Bit 8) → NOR4 B (HALT)', fn: 'Invertiert Bit 8 für NOR4 B: Für HALT (0000 0001) muss Bit 8 = 1 (also NOT = 0) sein.', bits: 1, value: `${s.bit8 ^ 1}`, stateLabel: bitState(s.bit8 ^ 1), stateTone: bitTone(s.bit8 ^ 1), color: '#DC2626' };
  if (id === 'halt-nora-to-and') {
    const haltA = (s.bit1 | s.bit2 | s.bit3 | s.bit4) === 0 ? 1 : 0;
    return { id, title: 'NOR4 A (B1–B4) → UND (HALT)', fn: 'Ist 1 genau dann, wenn Bit 1, 2, 3 und 4 alle 0 sind.', bits: 1, value: `${haltA}`, stateLabel: bitState(haltA), stateTone: bitTone(haltA), color: '#DC2626' };
  }
  if (id === 'halt-norb-to-and') {
    const haltB = (s.bit5 | s.bit6 | s.bit7 | (s.bit8 ^ 1)) === 0 ? 1 : 0;
    return { id, title: 'NOR4 B (B5–B7, !B8) → UND (HALT)', fn: 'Ist 1 genau dann, wenn Bit 5–7 alle 0 und Bit 8 gleich 1 sind.', bits: 1, value: `${haltB}`, stateLabel: bitState(haltB), stateTone: bitTone(haltB), color: '#DC2626' };
  }
  if (id === 'halt-det-to-gate') return { id, title: 'HALT-Erkenner → UND (mit WEITER)', fn: 'Ist 1 bei Befehl 0000 0001 (HALT). Wird noch mit dem WEITER-Taster verknüpft, damit du den Stopp manuell lösen kannst.', bits: 1, value: `${s.haltHit}`, stateLabel: s.haltHit === 1 ? 'HALT ERKANNT (1)' : 'kein HALT (0)', stateTone: s.haltHit === 1 ? 'activeLow' : 'off', color: '#DC2626' };
  if (id === 'weiter-to-and') return { id, title: 'WEITER-Taster (Pull-up) → UND', fn: 'Ungedrückt liegt +5 V (1) an, wodurch HALT aktiv bleibt. Drückst du WEITER, geht die Leitung auf 0 und der Takt läuft weiter.', bits: 1, value: '1', stateLabel: 'Pull-up: ungedrückt = 1 (gedrückt = 0)', stateTone: 'on', color: '#B45309' };
  if (id === 'halt-to-sys-or') return { id, title: 'Effektives HALT → TAKT ODER HALT', fn: 'Zieht das finale ODER-Gatter auf HIGH, sodass keine steigende Taktflanke mehr entsteht und der Zähler stehen bleibt.', bits: 1, value: `${s.haltHit}`, stateLabel: s.haltHit === 1 ? 'SPERRT TAKT (1)' : 'frei (0)', stateTone: s.haltHit === 1 ? 'activeLow' : 'off', color: '#DC2626' };
  if (id.startsWith('z-det-') && id !== 'z-det-b4') {
    const i = Number(id.slice(6));
    const b = s.bits[i];
    return { id, title: `Bit ${i + 1} → NOR4 (Erkenner Z→Bus)`, fn: 'Teil der Prüfung auf xxx1 0000: Bits 5–8 müssen alle 0 sein.', bits: 1, value: `${b}`, stateLabel: bitState(b), stateTone: bitTone(b), color: RAIL_COLORS[i] };
  }
  if (id === 'z-det-b4') return { id, title: 'Bit 4 → NAND (Erkenner Z→Bus)', fn: 'Teil der Prüfung auf xxx1 0000: Bit 4 muss 1 sein.', bits: 1, value: `${s.bit4}`, stateLabel: bitState(s.bit4), stateTone: bitTone(s.bit4), color: COLORS.bit4 };
  if (id === 'z-nor-to-nand') return { id, title: 'NOR4 → NAND (Erkenner Z→Bus)', fn: 'Ist 1 genau dann, wenn Bit 5, 6, 7 und 8 alle 0 sind.', bits: 1, value: `${s.nor5678}`, stateLabel: bitState(s.nor5678), stateTone: bitTone(s.nor5678), color: COLORS.bus };
  if (id === 'z-oe') return { id, title: '/OE → Zwischenregister Z', fn: 'Active-LOW: AND(/Z_Det, !storeActive) — öffnet Z auf den Datenbus bei xxx1 0000 oder in STORE Takt 2.', bits: 1, value: `${s.zOe_n}`, stateLabel: lowActiveState(s.zOe_n), stateTone: lowActiveTone(s.zOe_n), color: COLORS.bus };
  if (id === 'pc-addr') return { id, title: 'Adressbus A0–A7 (RAM-ADR-MUX → RAM)', fn: '8-Bit-Adresse aus dem RAM-Adress-Mux (PC im Normalbetrieb, ADR in LOAD/STORE Takt 2).', bits: 8, value: `${binSpaced8(s.ramAddr)} (${s.ramAddr})`, stateLabel: s.memPhase === 1 ? 'Quelle: ADR' : 'Quelle: PC', stateTone: 'bus', color: COLORS.addr };
  if (id === 'bus-to-adr') return { id, title: 'Datenbus → Adressregister ADR (2× 74HC193 D0–D7)', fn: 'Liefert alle 8 Bit vom Datenbus an das Adressregister. Übernahme erfolgt bei ADR (11101 zzz) und steigender Flanke.', bits: 8, value: busBin, stateLabel: s.adrHit_n === 0 ? 'ADR aktiv → speichert bei ↑' : s.busDriven ? `Bus: ${s.busSource}` : 'Hi-Z', stateTone: s.adrHit_n === 0 ? 'on' : s.busDriven ? 'bus' : 'off', color: COLORS.bus };
  if (id === 'adr-oe-gnd') return { id, title: 'Adressregister /OE → GND', fn: 'Fest auf Masse (0): Die gespeicherte Adresse Q0–Q7 liegt dauerhaft an Eingang B des RAM-Adress-Mux.', bits: 1, value: '0', stateLabel: 'dauerhaft aktiv (LOW=0)', stateTone: 'activeLow', color: '#64748B' };
  if (id === 'adr-q-bus') return { id, title: 'ADR Q0–Q7 → RAM-ADR-MUX (Eingang B)', fn: 'Führt die gespeicherte 8-Bit-Speicheradresse zum Umschalter vor dem 6116-RAM.', bits: 8, value: `${binSpaced8(state.adrReg)} (${state.adrReg})`, stateLabel: s.memPhase === 1 ? 'AKTIV (S=1 → RAM)' : 'bereit (S=0: PC)', stateTone: s.memPhase === 1 ? 'on' : 'off', color: COLORS.addr };
  if (id === 'adr-clk' || id === 'clk-to-adr-or') return { id, title: 'CLK ADR (/LOAD) → 2× 74HC193 Adressregister', fn: 'Gegateter Takt (sys ODER /ADR): Übernimmt den Buswert nur bei Befehl ADR (11101 zzz).', bits: 1, value: `${s.clkAdr}`, stateLabel: s.clkAdr === 0 ? 'bereit (LOW=0)' : 'HIGH (1)', stateTone: s.clkAdr === 0 ? 'activeLow' : 'off', color: COLORS.clk };
  if (id === 'pc-addr-to-mux') return { id, title: 'PC Q0–Q7 → RAM-ADR-MUX (Eingang A)', fn: 'Normale Befehlsadresse aus dem Programmzähler (2× 74HC163).', bits: 8, value: `${binSpaced8(state.pc)} (${state.pc})`, stateLabel: s.memPhase === 0 ? 'AKTIV (S=0 → RAM)' : 'pausiert (ADR aktiv)', stateTone: s.memPhase === 0 ? 'bus' : 'off', color: COLORS.addr };
  if (id === 'mux-to-ram-addr') return { id, title: 'RAM-ADR-MUX Y → RAM 6116 (A0–A7)', fn: 'Gewählte 8-Bit-Adresse am 6116-RAM: PC bei memPhase=0, ADR bei memPhase=1.', bits: 8, value: `${binSpaced8(s.ramAddr)} (${s.ramAddr})`, stateLabel: s.memPhase === 1 ? `ADR=${state.adrReg}` : `PC=${state.pc}`, stateTone: 'bus', color: COLORS.addr };
  if (id === 'ram-mux-sel') return { id, title: 'memPhase → RAM-ADR-MUX (S)', fn: 'ODER(FF L, FF S, FF S2): Wählt ADR statt PC in LOAD Takt 2 und STORE Takt 2.', bits: 1, value: `${s.memPhase}`, stateLabel: s.memPhase === 1 ? 'HIGH (1) → ADR' : 'LOW (0) → PC', stateTone: bitTone(s.memPhase), color: COLORS.addr };
  if (id === 'bus-to-write-buf') return { id, title: 'Datenbus → 74HC244 (Bus→RAM)', fn: 'Führt das zu speichernde Byte (aus Z in STORE Takt 2) an den Schreibpuffer des 6116-RAM.', bits: 8, value: busBin, stateLabel: s.storeActive === 1 ? 'STORE aktiv' : 'wartet', stateTone: s.storeActive === 1 ? 'on' : 'off', color: COLORS.bus };
  if (id === 'write-buf-to-ram') return { id, title: '74HC244 (Bus→RAM) → RAM 6116 I/O0–I/O7', fn: 'Schaltet den Datenbus nur während STORE Takt 2 direkt auf die Datenpins des 6116-RAM.', bits: 8, value: s.storeActive === 1 ? `${binSpaced8(s.busValue)} (${s.busValue})` : 'Hi-Z', stateLabel: s.storeActive === 1 ? 'OFFEN (/OE=0)' : 'gesperrt (/OE=1)', stateTone: s.storeActive === 1 ? 'activeLow' : 'off', color: COLORS.bus };
  if (id === 'write-buf-oe') return { id, title: '/storeActive → 74HC244 (Bus→RAM) /OE', fn: 'Active-LOW: Öffnet den Schreibpuffer während der gesamten 2. Phase von STORE.', bits: 1, value: `${s.ramWriteBufOe_n}`, stateLabel: lowActiveState(s.ramWriteBufOe_n), stateTone: lowActiveTone(s.ramWriteBufOe_n), color: COLORS.jump };
  if (id === 'ram-we-line') return { id, title: '/WE = NAND(FF S2, sys) → RAM 6116 /WE', fn: 'Active-LOW: Wird NUR in der zweiten Takthälfte (CLK=1) von STORE Takt 2 auf 0 gezogen — saubere Setup-/Hold-Zeit!', bits: 1, value: `${s.ramWe_n}`, stateLabel: s.ramWe_n === 0 ? 'SCHREIBT (LOW=0)!' : 'gesperrt (HIGH=1)', stateTone: lowActiveTone(s.ramWe_n), color: COLORS.carry };
  if (id === 'ram-oe-line') return { id, title: 'storeActive → RAM 6116 /OE', fn: 'Schaltet die RAM-Ausgänge während STORE Takt 2 auf Hi-Z, damit es keinen Bus-Konflikt mit dem Schreibpuffer gibt.', bits: 1, value: `${s.ramOe_n}`, stateLabel: s.ramOe_n === 0 ? 'RAM liest (/OE=0)' : 'Hi-Z (Schreibphase)', stateTone: lowActiveTone(s.ramOe_n), color: COLORS.addr };
  if (id === 'pc-count-en') return { id, title: '!memPhase → PC ENP/ENT', fn: 'Hält den Programmzähler während LOAD Takt 2 und STORE Takt 2 an.', bits: 1, value: `${s.pcCountEn}`, stateLabel: s.pcCountEn === 1 ? 'zählt normal (1)' : 'WARTET (0)', stateTone: s.pcCountEn === 0 ? 'activeLow' : 'on', color: COLORS.addr };
  if (id === 'bus-to-157-all') return { id, title: 'Datenbus[3:0] → 157 ALL (InB)', fn: 'Direktpfad für die unteren 4 Bit bei ZALL (11001 zzz) und LOAD Takt 2.', bits: 4, value: `${toBin(s.busValue & 0x0f, 4)} (${s.busValue & 0x0f})`, stateLabel: s.zAllS === 1 ? 'AKTIV → Z[3:0]' : 'wartet (S=0)', stateTone: s.zAllS === 1 ? 'on' : 'off', color: COLORS.bus };
  if (id === 'mux157-all-out') return { id, title: '157 ALL Ausgang Y → Z (D0–D3)', fn: 'Wählt bei S=1 (ZALL / LOAD Takt 2) direkt Bus[3:0], sonst den Ausgang von 74HC157 LO.', bits: 4, value: `${toBin(s.muxOut, 4)} (${s.muxOut})`, stateLabel: s.zAllS === 1 ? 'Quelle: Bus[3:0] (ALL)' : 'Quelle: 157 LO', stateTone: s.zClkEnable_n === 0 ? 'on' : 'off', color: COLORS.bus };
  if (id === 'zall-det-in') return { id, title: 'Befehlsbus → Erkenner ZALL (11001)', fn: 'Prüft Bit 1–5 auf 11001 zzz (alle 8 Bit von Register zzz → Z).', bits: 5, value: `${s.bit1}${s.bit2}${s.bit3}${s.bit4}${s.bit5}`, stateLabel: s.zallHit_n === 0 ? 'TREFFER (ZALL)' : 'kein Treffer', stateTone: s.zallHit_n === 0 ? 'on' : 'off', color: COLORS.bus };
  if (id === 'adr-det-in') return { id, title: 'Befehlsbus → Erkenner ADR (11101)', fn: 'Prüft Bit 1–5 auf 11101 zzz (Register zzz → Adressregister ADR).', bits: 5, value: `${s.bit1}${s.bit2}${s.bit3}${s.bit4}${s.bit5}`, stateLabel: s.adrHit_n === 0 ? 'TREFFER (ADR)' : 'kein Treffer', stateTone: s.adrHit_n === 0 ? 'on' : 'off', color: COLORS.addr };
  if (id === 'zall-det-out') return { id, title: '/ZALL (NAND) → UND (/ZALL_LOAD)', fn: 'Active-LOW bei ZALL (11001 zzz). Wird mit !FF L verknüpft, damit LOAD Takt 2 denselben Pfad nutzt.', bits: 1, value: `${s.zallHit_n}`, stateLabel: lowActiveState(s.zallHit_n), stateTone: lowActiveTone(s.zallHit_n), color: COLORS.bus };
  if (id === 'adr-det-out') return { id, title: '/ADR (NAND) → OR (CLK ADR)', fn: 'Active-LOW bei ADR (11101 zzz). Gibt den Systemtakt für das Adressregister frei.', bits: 1, value: `${s.adrHit_n}`, stateLabel: lowActiveState(s.adrHit_n), stateTone: lowActiveTone(s.adrHit_n), color: COLORS.addr };
  if (id === 'zall-load-and') return { id, title: '/ZALL_LOAD = AND(/ZALL, !FF L)', fn: 'Active-LOW bei ZALL oder LOAD Takt 2. Steuert 157 ALL, WAHL (Bus[7:4]), CLK Z_LO und CLK Z_HI.', bits: 1, value: `${s.zAllLoad_n}`, stateLabel: lowActiveState(s.zAllLoad_n), stateTone: lowActiveTone(s.zAllLoad_n), color: COLORS.bus };
  if (id === 'zall-load-to-und') return { id, title: '/ZALL_LOAD → UND6 LO, UND5 HI, WAHL & 157 ALL', fn: 'Schaltet beide Nibble-Takte von Z sowie die oberen/unteren 4 Bus-Bits für ZALL und LOAD Takt 2 frei.', bits: 1, value: `${s.zAllLoad_n}`, stateLabel: lowActiveState(s.zAllLoad_n), stateTone: lowActiveTone(s.zAllLoad_n), color: COLORS.bus };
  if (id === 'z-oe-store-and') return { id, title: 'AND(/Z_Det, !storeActive) → Z /OE', fn: 'Aktiviert Z→Bus bei xxx1 0000 ODER automatisch in STORE Takt 2.', bits: 1, value: `${s.zOe_n}`, stateLabel: lowActiveState(s.zOe_n), stateTone: lowActiveTone(s.zOe_n), color: COLORS.bus };
  if (id === 'mem-det-in') return { id, title: 'Befehlsbus → Erkenner LOAD (0000 0010) & STORE (0000 0011)', fn: 'Teilt sich NOR4 A (B1–B4=0) mit HALT und prüft B5–B8 über NOR4.', bits: 8, value: binSpaced8(s.cmdByte), stateLabel: s.loadHit ? 'LOAD erkannt' : s.storeHit ? 'STORE erkannt' : 'inaktiv', stateTone: s.loadHit || s.storeHit ? 'on' : 'off', color: COLORS.addr };
  if (id === 'mem-det-load') return { id, title: 'LOAD → FF L (D)', fn: 'Ist 1 bei Befehl 0000 0010. Setzt bei steigender Flanke FF L = 1 für Takt 2.', bits: 1, value: `${s.loadHit}`, stateLabel: bitState(s.loadHit), stateTone: bitTone(s.loadHit), color: COLORS.addr };
  if (id === 'mem-det-store') return { id, title: 'STORE → FF S (D)', fn: 'Ist 1 bei Befehl 0000 0011. Setzt bei steigender Flanke FF S = 1 für Takt 2.', bits: 1, value: `${s.storeHit}`, stateLabel: bitState(s.storeHit), stateTone: bitTone(s.storeHit), color: COLORS.carry };
  if (id === 'ff-l-q') return { id, title: 'FF L (Q) → memPhase, RAM→Bus & /ZALL_LOAD', fn: 'Bleibt während LOAD Takt 2 auf 1: schaltet ADR an den RAM, öffnet RAM→Bus und speichert in Z.', bits: 1, value: `${state.loadPhase}`, stateLabel: bitState(state.loadPhase), stateTone: bitTone(state.loadPhase), color: COLORS.addr };
  if (id === 'ff-s-q') return { id, title: 'FF S (Q) → FF S2 (D, !CLK↑) & OR(storeActive)', fn: 'Wird bei Takt 1↑ gesetzt und bei fallender Flanke (!CLK↑) in FF S2 übernommen.', bits: 1, value: `${state.storePhase}`, stateLabel: bitState(state.storePhase), stateTone: bitTone(state.storePhase), color: COLORS.carry };
  if (id === 'ff-s2-q') return { id, title: 'FF S2 (Q) → NAND(/WE) & OR(storeActive)', fn: 'Verzögert um eine halbe Taktperiode (fallende Flanke), damit /WE nur in der 2. Takthälfte (CLK=1) von STORE Takt 2 aktiv ist.', bits: 1, value: `${state.storeWrite}`, stateLabel: bitState(state.storeWrite), stateTone: bitTone(state.storeWrite), color: COLORS.carry };
  if (id === 'mem-phase-line') return { id, title: 'memPhase = OR(L, S, S2)', fn: 'Steuert RAM-ADR-MUX (S=1 → ADR), PC ENP/ENT (0 = warten) und Befehlsbus-Sperre NOR(A, memPhase).', bits: 1, value: `${s.memPhase}`, stateLabel: bitState(s.memPhase), stateTone: bitTone(s.memPhase), color: COLORS.addr };
  if (id === 'store-active-line') return { id, title: 'storeActive = OR(FF S, FF S2)', fn: 'Hält während des gesamten STORE Takt 2 RAM /OE=1, Z /OE=0 und Bus→RAM-Puffer /OE=0.', bits: 1, value: `${s.storeActive}`, stateLabel: bitState(s.storeActive), stateTone: bitTone(s.storeActive), color: COLORS.carry };
  if (id === 'por-line') return { id, title: '/POR (Power-On-Reset, 10 kΩ + 1 µF) → /CLR', fn: 'Active-LOW beim Einschalten: setzt FF J, FF A, FF L, FF S und FF S2 sicher auf 0.', bits: 1, value: '1', stateLabel: 'Betrieb (HIGH=1, Reset=0)', stateTone: 'on', color: '#64748B' };
  if (id === 'cmd-mask-nor') return { id, title: '/MASK = NOR(A, memPhase) → 8× UND', fn: 'Sperrt den Befehlsbus (auf NOP 0000 0000) in Sprung-Adress-Phase, LOAD Takt 2 und STORE Takt 2.', bits: 1, value: `${s.cmdAllow}`, stateLabel: s.cmdAllow === 1 ? 'Durchlass (1)' : 'GESPERRT (0)', stateTone: s.cmdAllow === 0 ? 'activeLow' : 'on', color: '#059669' };
  if (id === 'ram-buf-nor') return { id, title: '/OE = NOR(A, L) → 74HC244 (RAM→Bus)', fn: 'Öffnet den Lesepuffer vom 6116-RAM auf den Datenbus bei Sprung-Adress-Phase (A=1) oder LOAD Takt 2 (L=1).', bits: 1, value: `${s.ramBufOe_n}`, stateLabel: lowActiveState(s.ramBufOe_n), stateTone: lowActiveTone(s.ramBufOe_n), color: COLORS.jump };
  if (id === 'shr8-det-in') return { id, title: 'Bit 1–5 → Erkenner SHR8 (01000)', fn: 'Prüft auf 010 00 zzz (8-Bit-Rechts-Schieben). Schaltet über OR(B5, SHR8) automatisch den Output-Decoder ein.', bits: 5, value: `${s.bit1}${s.bit2}${s.bit3}${s.bit4}${s.bit5}`, stateLabel: s.shr8Hit === 1 ? 'TREFFER (SHR8)' : 'kein Treffer', stateTone: s.shr8Hit === 1 ? 'on' : 'off', color: COLORS.alu };
  if (id === 'shr8-hit-out') return { id, title: '/SHR8 → Takt-Logik & 2× 74HC157 (SHR8)', fn: 'Active-LOW bei 010 00 zzz: öffnet Z[7:4], Z[3:0], Carry-FF, Zero-FF und die SHR8-Umschalter.', bits: 1, value: `${s.shr8Hit_n}`, stateLabel: lowActiveState(s.shr8Hit_n), stateTone: lowActiveTone(s.shr8Hit_n), color: COLORS.alu };
  if (id === 'shr8-to-outdec-or') return { id, title: 'SHR8 → OR(B5, SHR8) → Output-Decoder G1', fn: 'Weil bei 010 00 zzz Bit 5 (EO) = 0 ist, aktiviert dieses ODER den Output-Decoder für Register zzz.', bits: 1, value: `${s.shr8Hit}`, stateLabel: bitState(s.shr8Hit), stateTone: bitTone(s.shr8Hit), color: COLORS.alu };
  if (id === 'bus-to-shr8') return { id, title: 'Datenbus → 2× 74HC157 (SHR8, 1 Bit rechts)', fn: 'Reine Verdrahtung: 0 → D7, Bus7 → D6, …, Bus1 → D0. Bus0 geht ins Carry-FF.', bits: 8, value: `${binSpaced8(s.shr8Val)} (${s.shr8Val})`, stateLabel: s.shr8Hit === 1 ? 'AKTIV → Z & Flags' : 'wartet (S=0)', stateTone: s.shr8Hit === 1 ? 'on' : 'off', color: COLORS.alu };
  if (id === 'shr8-to-z-lo') return { id, title: 'SHR8-Mux LO → Z (D0–D3)', fn: 'Übergibt bei S=1 (SHR8) die unteren 4 verschobenen Bus-Bits (Bus[4:1]) an Z[3:0].', bits: 4, value: `${toBin(s.zInLow, 4)} (${s.zInLow})`, stateLabel: s.shr8Hit === 1 ? 'Quelle: SHR8 LO' : 'Quelle: 157 ALL', stateTone: s.shr8Hit === 1 ? 'on' : 'off', color: COLORS.alu };
  if (id === 'shr8-to-z-hi') return { id, title: 'SHR8-Mux HI → Z (D4–D7)', fn: 'Übergibt bei S=1 (SHR8) die oberen 4 verschobenen Bus-Bits (0, Bus[7:5]) an Z[7:4].', bits: 4, value: `${toBin(s.zInHigh, 4)} (${s.zInHigh})`, stateLabel: s.shr8Hit === 1 ? 'Quelle: SHR8 HI' : 'Quelle: 157 HI', stateTone: s.shr8Hit === 1 ? 'on' : 'off', color: COLORS.alu };
  if (id === 'shr8-bus0') return { id, title: 'Bus[0] → Carry-Mux (SHR8)', fn: 'Das herausfallende niederwertigste Bit (zzz & 1) landet bei SHR8 im Carry-FF.', bits: 1, value: `${s.shr8Carry}`, stateLabel: bitState(s.shr8Carry), stateTone: bitTone(s.shr8Carry), color: COLORS.carry };
  if (id === 'shr8-nor8') return { id, title: 'NOR8(Bus>>1) → Zero-Mux (SHR8)', fn: 'Prüft, ob alle 8 Bit des verschobenen Ergebnisses 0 sind.', bits: 1, value: `${s.shr8Zero}`, stateLabel: s.shr8Zero === 1 ? 'Alle 0 → Zero=1' : 'nicht 0 → Zero=0', stateTone: bitTone(s.shr8Zero), color: COLORS.zero };
  if (id === 'adr-inc-det-in') return { id, title: 'Befehlsbus → Erkenner INC ADR (0000 0100)', fn: 'Teilt sich NOR4 A (B1–B4=0) mit HALT/LOAD/STORE und prüft B5–B8 = 0100.', bits: 8, value: binSpaced8(s.cmdByte), stateLabel: s.incAdrHit === 1 ? 'INC ADR aktiv' : 'inaktiv', stateTone: s.incAdrHit === 1 ? 'on' : 'off', color: COLORS.addr };
  if (id === 'adr-dec-det-in') return { id, title: 'Befehlsbus → Erkenner DEC ADR (0000 0101)', fn: 'Teilt sich NOR4 A (B1–B4=0) mit HALT/LOAD/STORE und prüft B5–B8 = 0101.', bits: 8, value: binSpaced8(s.cmdByte), stateLabel: s.decAdrHit === 1 ? 'DEC ADR aktiv' : 'inaktiv', stateTone: s.decAdrHit === 1 ? 'on' : 'off', color: COLORS.addr };
  if (id === 'adr-up-line') return { id, title: 'UP (INC ADR) → ADR (2× 74HC193 UP)', fn: 'Zählt das Adressregister bei steigender Taktflanke um +1 weiter (A–H, Z und Flags unverändert).', bits: 1, value: `${s.incAdrHit}`, stateLabel: s.incAdrHit === 1 ? 'ADR++ bei ↑' : 'inaktiv', stateTone: bitTone(s.incAdrHit), color: COLORS.addr };
  if (id === 'adr-down-line') return { id, title: 'DOWN (DEC ADR) → ADR (2× 74HC193 DOWN)', fn: 'Zählt das Adressregister bei steigender Taktflanke um −1 zurück (A–H, Z und Flags unverändert).', bits: 1, value: `${s.decAdrHit}`, stateLabel: s.decAdrHit === 1 ? 'ADR−− bei ↑' : 'inaktiv', stateTone: bitTone(s.decAdrHit), color: COLORS.addr };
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
        markerEnd="url(#wireArrow)"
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
  onWeiter,
  onPowerReset,
  edgeFlashKey,
  zoom,
  onZoomChange,
  minimal = false,
  fullscreen = false,
  resetSignal = 0,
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

  const opBus = groupOpacity(filter, ['bus', 'mem']);
  const opIO = groupOpacity(filter, ['io']);
  const opAlu = groupOpacity(filter, ['alu']);
  const opConst = groupOpacity(filter, ['const']);
  const opJump = groupOpacity(filter, ['jump']);
  const opMem = groupOpacity(filter, ['mem']);
  const opClk = groupOpacity(filter, ['clock', 'mem']);
  const opRam = groupOpacity(filter, ['io', 'const', 'control', 'jump', 'alu', 'mem']);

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
          <marker id="wireArrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5" markerHeight="5" markerUnits="strokeWidth" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 Z" fill="context-stroke" />
          </marker>
        </defs>

        {!minimal && (
          <>
            <text x="58" y="30" fontSize="11" fontWeight="600" fill="#64748B">
              8-Bit Datenbus (alle Register D0–D7, Ausgänge, Z, ALU-Eingang 2, Zähler-Sprungziel)
            </text>
            <text x="1332" y="1074" fontSize="10.5" fontWeight="600" fill="#64748B">
              Steuerlogik — über 8× UND (/A) an den RAM-Leitungen (Bit 1–8)
            </text>
          </>
        )}

        {/* 1. DATENBUS */}
        <Wire id="bus-trunk" onPick={handlePickWire} selected={selectedWireId === 'bus-trunk'} d="M 52 50 L 2434 50" color={COLORS.bus} width={4} active={signals.busDriven} opacity={opBus} />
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

        <Wire id="bus-to-alu" onPick={handlePickWire} selected={selectedWireId === 'bus-to-alu'} d="M 1278 50 L 1278 88 M 1278 126 L 1278 148" color={COLORS.bus} width={2.8} active={signals.busDriven} opacity={groupOpacity(filter, ['bus', 'alu'])} />
        {/* 74HC157 (WAHL): untere (A: Bus[3:0]) oder obere (B: Bus[7:4]) 4 Bus-Bits, S = 1 bei 01x01 (ZHH/ZLH) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('mux157'); }} className="cursor-pointer">
          <rect x="1214" y="88" width="128" height="38" rx="6" fill={signals.selHiS === 1 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('mux157', signals.selHiS === 1 ? COLORS.bus : '#94A3B8')} strokeWidth={boxSw('mux157')} />
          <text x="1278" y="103" textAnchor="middle" fontSize="8.8" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? 'WAHL' : '74HC157 (WAHL)'}</text>
          <text x="1278" y="117" textAnchor="middle" fontSize="7.9" fontWeight="600" fill={signals.selHiS === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.selHiS === 1 ? 'S=1 · Bus 4–7' : 'S=0 · Bus 0–3'}</text>
        </g>
        <Dot x={1278} y={50} color={COLORS.bus} r={3.4} opacity={groupOpacity(filter, ['bus', 'alu'])} />
        <text x="1270" y="142" textAnchor="end" fontSize="9.2" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus', 'alu']) }}>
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
          const gatedPath = `M ${ramX} 692 L ${ramX} ${ry} L 2908 ${ry}`;
          return (
            <g key={wid} style={{ opacity: opRam, transition: 'opacity 180ms ease' }}>
              {/* Raw RAM bit (stays live even during ADDR/LOAD/STORE!) */}
              <path d={rawPath} fill="none" stroke={isRawOn ? (signals.isAddrByte ? COLORS.jump : signals.memPhase === 1 ? COLORS.addr : c) : '#CBD5E1'} strokeWidth={isRawOn ? 2.6 : 1.25} strokeLinecap="round" />
              {/* Gated command-bus bit (0000 0000 when cmdAllow=0!) */}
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

        {/* 8× UND (/MASK) Command-Bus Mask (2× 74HC08) */}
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
            fill={signals.cmdAllow === 0 ? '#FCE7F3' : '#F8FAFC'}
            stroke={selectedWireId === 'addr-gate' ? '#0F766E' : signals.cmdAllow === 0 ? COLORS.jump : '#64748B'}
            strokeWidth={signals.cmdAllow === 0 || selectedWireId === 'addr-gate' ? 2.2 : 1.4}
          />
          <text
            x="294"
            y="707.5"
            textAnchor="middle"
            fontSize="8.3"
            fontWeight="700"
            fill={signals.cmdAllow === 0 ? COLORS.jump : '#334155'}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {signals.cmdAllow === 0 ? '8× UND (/MASK=0) → 0000 0000' : '8× UND (/MASK=1) · 2× 74HC08'}
          </text>
        </g>

        {/* 74HC244 Buffer (RAM -> Datenbus, /OE = NOR(A, L)) */}
        <g
          className="cursor-pointer"
          style={{ opacity: groupOpacity(filter, ['jump', 'bus', 'control', 'mem']), transition: 'opacity 180ms ease' }}
          onClick={(e) => {
            e.stopPropagation();
            handlePickWire('ram-buf-244');
          }}
        >
          {/* Raw 8-bit tap from RAM outputs (before 8× UND!) into 74HC244 */}
          <Wire id="ram-buf-244" onPick={handlePickWire} selected={selectedWireId === 'ram-buf-244'} d="M 389 756 L 154 756" color={state.loadPhase ? COLORS.addr : COLORS.jump} width={2.4} active={signals.ramBufOe_n === 0 && signals.ramOe_n === 0} halo opacity={groupOpacity(filter, ['jump', 'bus', 'control', 'mem'])} />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <Dot key={`raw-tap-${i}`} x={200 + i * 27} y={756} color={signals.ramBufOe_n === 0 ? COLORS.jump : '#94A3B8'} r={2.2} active={signals.ramBufOe_n === 0} />
          ))}
          {/* Output to bus-to-pc */}
          <Wire id="ram-buf-244" onPick={handlePickWire} selected={selectedWireId === 'ram-buf-244'} d="M 70 756 L 52 756" color={state.loadPhase ? COLORS.addr : COLORS.jump} width={2.8} active={signals.ramBufOe_n === 0 && signals.ramOe_n === 0} opacity={groupOpacity(filter, ['jump', 'bus', 'control', 'mem'])} />
          <Dot x={52} y={756} color={state.loadPhase ? COLORS.addr : COLORS.jump} r={3.1} active={signals.ramBufOe_n === 0 && signals.ramOe_n === 0} opacity={groupOpacity(filter, ['jump', 'bus', 'control', 'mem'])} />
          {/* Left-facing NOR(A, L) gate driving /OE of RAM->Bus 74HC244 */}
          <Wire id="ram-buf-nor" onPick={handlePickWire} selected={selectedWireId === 'ram-buf-nor'} d="M 142 723 L 112 723 L 112 734" color={COLORS.jump} width={1.6} active={signals.ramBufOe_n === 0} halo opacity={groupOpacity(filter, ['jump', 'control', 'mem'])} />
          <Wire id="addr-ff-a" onPick={handlePickWire} selected={selectedWireId === 'addr-ff-a'} d="M 484 704 L 484 719 L 177 719" color={COLORS.jump} width={1.4} active={state.fetchAddr === 1} halo opacity={groupOpacity(filter, ['jump', 'control', 'mem'])} />
          <Dot x={484} y={704} color={COLORS.jump} r={2.6} active={state.fetchAddr === 1} opacity={groupOpacity(filter, ['jump', 'control', 'mem'])} />
          <path d="M 180 712 Q 160 712 150 723 Q 160 734 180 734 Q 174 723 180 712 Z" fill={signals.ramBufOe_n === 1 ? '#FCE7F3' : '#F8FAFC'} stroke={signals.ramBufOe_n === 1 ? COLORS.jump : '#64748B'} strokeWidth={1.4} strokeLinejoin="round" />
          <circle cx={146} cy={723} r={3.2} fill={signals.ramBufOe_n === 1 ? COLORS.jump : '#FFFFFF'} stroke={signals.ramBufOe_n === 1 ? COLORS.jump : '#64748B'} strokeWidth={1.4} />
          <text x="164" y="725.5" textAnchor="middle" fontSize="5.4" fontWeight="700" fill={signals.ramBufOe_n === 1 ? COLORS.jump : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>NOR</text>
          <rect
            x="70"
            y="734"
            width="84"
            height="44"
            rx="5"
            fill={signals.ramBufOe_n === 0 ? '#FCE7F3' : '#FFFFFF'}
            stroke={selectedWireId === 'ram-buf-244' ? '#0F766E' : signals.ramBufOe_n === 0 ? COLORS.jump : '#64748B'}
            strokeWidth={signals.ramBufOe_n === 0 || selectedWireId === 'ram-buf-244' ? 2.2 : 1.4}
          />
          <text x="112" y="751" textAnchor="middle" fontSize="8.3" fontWeight="700" fill={signals.ramBufOe_n === 0 ? COLORS.jump : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>
            74HC244
          </text>
          <text x="112" y="763" textAnchor="middle" fontSize="7" fontWeight="600" fill={signals.ramBufOe_n === 0 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
            RAM→Bus
          </text>
          <text x="112" y="773" textAnchor="middle" fontSize="6.7" fontWeight="700" fill={signals.ramBufOe_n === 0 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
            {`/OE=${signals.ramBufOe_n} (A|L)`}
          </text>
        </g>

        {/* 74HC244 Write Buffer (Datenbus -> RAM 6116 I/O, /OE = !storeActive) */}
        <g
          data-node="true"
          className="cursor-pointer"
          style={{ opacity: groupOpacity(filter, ['mem', 'bus']), transition: 'opacity 180ms ease' }}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedWireId(null);
            onSelect('ramWriteBuf');
          }}
        >
          <Wire id="bus-to-write-buf" onPick={handlePickWire} selected={selectedWireId === 'bus-to-write-buf'} d="M 52 838 L 70 838" color={COLORS.carry} width={2.6} active={signals.storeActive === 1} opacity={groupOpacity(filter, ['mem', 'bus'])} />
          <Dot x={52} y={838} color={COLORS.carry} r={3.1} active={signals.storeActive === 1} opacity={groupOpacity(filter, ['mem', 'bus'])} />
          <Wire id="write-buf-to-ram" onPick={handlePickWire} selected={selectedWireId === 'write-buf-to-ram'} d="M 154 838 L 178 838" color={COLORS.carry} width={2.6} active={signals.storeActive === 1} opacity={groupOpacity(filter, ['mem', 'bus'])} />
          <rect
            x="70"
            y="816"
            width="84"
            height="44"
            rx="5"
            fill={signals.storeActive === 1 ? '#FEF2F2' : '#FFFFFF'}
            stroke={boxStroke('ramWriteBuf', signals.storeActive === 1 ? COLORS.carry : '#64748B')}
            strokeWidth={signals.storeActive === 1 ? 2.2 : boxSw('ramWriteBuf')}
          />
          <text x="112" y="833" textAnchor="middle" fontSize="8.3" fontWeight="700" fill={signals.storeActive === 1 ? COLORS.carry : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>
            74HC244
          </text>
          <text x="112" y="845" textAnchor="middle" fontSize="7" fontWeight="600" fill={signals.storeActive === 1 ? COLORS.carry : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
            Bus→RAM
          </text>
          <text x="112" y="855" textAnchor="middle" fontSize="6.7" fontWeight="700" fill={signals.storeActive === 1 ? COLORS.carry : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>
            {`/OE=${signals.ramWriteBufOe_n}`}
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
        <Wire id="clk-to-indec" onPick={handlePickWire} selected={selectedWireId === 'clk-to-indec'} d="M 152 1084 L 152 288 L 298 288" color={COLORS.clk} width={1.9} active={(state.clock | signals.haltHit) === 1} opacity={groupOpacity(filter, ['clock', 'io'])} />
        <Dot x={152} y={1084} color={COLORS.clk} r={3} active={(state.clock | signals.haltHit) === 1} opacity={groupOpacity(filter, ['clock', 'io'])} />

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

        {/* 4. OUTPUT-DECODER WIRES (with OR(B5, SHR8) on Enable G1) */}
        {[5, 6, 7].map((i) => {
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
        <Wire id="outdec-tap-4" onPick={handlePickWire} selected={selectedWireId === 'outdec-tap-4'} d={`M 1114 ${RAIL_Y[4]} L 1114 189 L 1110 189`} color={COLORS.bit5} width={1.7} active={signals.bit5 === 1} opacity={opIO} />
        <Dot x={1114} y={RAIL_Y[4]} color={COLORS.bit5} r={2.8} active={signals.bit5 === 1} opacity={opIO} />
        <Wire id="shr8-to-outdec-or" onPick={handlePickWire} selected={selectedWireId === 'shr8-to-outdec-or'} d="M 1812 480 L 1806 480 L 1806 552 L 1122 552 L 1122 179 L 1110 179" color={COLORS.alu} width={1.7} active={signals.shr8Hit === 1} halo opacity={groupOpacity(filter, ['control', 'alu', 'io'])} />
        {/* Right-to-left tiny OR(B5, SHR8) -> Output-Decoder G1 (x=1084, y=185) */}
        <g pointerEvents="none" style={{ opacity: groupOpacity(filter, ['control', 'alu', 'io']) }}>
          <path d="M 1110 172 Q 1098 172 1092 185 Q 1098 198 1110 198 Q 1106 185 1110 172 Z" fill={signals.outDecEnabled ? '#FFFBEB' : '#F8FAFC'} stroke={signals.shr8Hit === 1 ? COLORS.alu : signals.bit5 === 1 ? COLORS.bit5 : '#64748B'} strokeWidth={1.3} strokeLinejoin="round" />
          <text x="1102" y="187.5" textAnchor="middle" fontSize="5" fontWeight="700" fill={signals.outDecEnabled ? COLORS.bit5 : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>OR</text>
        </g>
        <Wire id="outdec-tap-4" onPick={handlePickWire} selected={selectedWireId === 'outdec-tap-4'} d="M 1092 185 L 1084 185" color={signals.shr8Hit === 1 ? COLORS.alu : COLORS.bit5} width={1.9} active={signals.outDecEnabled} opacity={opIO} />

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

        {/* ALU R0–R3 -> 157 DIR InA */}
        <Wire id="alu-to-157" onPick={handlePickWire} selected={selectedWireId === 'alu-to-157'} d="M 1356 210 L 1376 210 L 1376 144 L 1386 144" color={COLORS.alu} width={2.4} active={signals.aluHit_n === 0} opacity={opAlu} />
        {/* 74HC157 (WAHL) -> 157 DIR InB (für ZLH, ZLL) & -> 74HC157 HI InA (für ZHI, ZHH) */}
        <Wire id="bus-to-157-hi" onPick={handlePickWire} selected={selectedWireId === 'bus-to-157-hi'} d="M 1278 136 L 1364 136 L 1364 290 L 1442 290" color={COLORS.bus} width={2.2} active={signals.zHiBusHit_n === 0 || signals.zhhHit_n === 0 || signals.muxDirS === 1} halo opacity={groupOpacity(filter, ['bus', 'const'])} />
        <Dot x={1278} y={136} color={COLORS.bus} r={3.2} active={signals.zHiBusHit_n === 0 || signals.zhhHit_n === 0 || signals.muxDirS === 1} opacity={groupOpacity(filter, ['bus', 'const'])} />
        <Wire id="wahl-to-dir" onPick={handlePickWire} selected={selectedWireId === 'wahl-to-dir'} d="M 1364 162 L 1386 162" color={COLORS.bus} width={2.1} active={signals.muxDirS === 1} opacity={groupOpacity(filter, ['bus', 'alu'])} />
        <Dot x={1364} y={162} color={COLORS.bus} r={2.6} active={signals.muxDirS === 1} opacity={groupOpacity(filter, ['bus', 'alu'])} />
        {!minimal && (
          <text x="1322" y="131" textAnchor="middle" fontSize="7.5" fontWeight="600" fill={signals.zHiBusHit_n === 0 || signals.zhhHit_n === 0 || signals.muxDirS === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus', 'const']) }}>
            {`WAHL (${signals.aluB})`}
          </text>
        )}

        {/* 157 DIR: A = ALU-Ergebnis, B = Ausgang von WAHL (ZLH, ZLL) -> 74HC157 LO InA */}
        <Wire id="mux157-dir-out" onPick={handlePickWire} selected={selectedWireId === 'mux157-dir-out'} d="M 1434 152 L 1442 152" color={signals.muxDirS === 1 ? COLORS.bus : COLORS.alu} width={2.4} active={signals.aluHit_n === 0 || signals.muxDirS === 1} opacity={groupOpacity(filter, ['bus', 'alu'])} />
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('mux157'); }} className="cursor-pointer">
          <rect x="1386" y="132" width="48" height="42" rx="6" fill={signals.muxDirS === 1 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('mux157', signals.muxDirS === 1 ? COLORS.bus : '#94A3B8')} strokeWidth={boxSw('mux157')} />
          <text x="1410" y="146" textAnchor="middle" fontSize="7.4" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>157 DIR</text>
          <text x="1410" y="157" textAnchor="middle" fontSize="6.7" fill={signals.muxDirS === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.muxDirS === 1 ? 'B: WAHL' : 'A: ALU'}</text>
          <text x="1410" y="168" textAnchor="middle" fontSize="7.2" fontWeight="700" fill={signals.muxDirS === 1 ? COLORS.bus : COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>S={signals.muxDirS}</text>
        </g>

        {/* Steuerleitungen S_WAHL und S_DIR + Block Erkenner ZHH · ZLH · ZLL */}
        <Wire id="z-wahl-sel" onPick={handlePickWire} selected={selectedWireId === 'z-wahl-sel'} d="M 1384 107 L 1342 107" color={COLORS.bus} width={2.0} active={signals.selHiS === 1} opacity={groupOpacity(filter, ['control', 'bus'])} />
        <Wire id="z-dir-sel" onPick={handlePickWire} selected={selectedWireId === 'z-dir-sel'} d="M 1410 114 L 1410 132" color={COLORS.bus} width={2.0} active={signals.muxDirS === 1} opacity={groupOpacity(filter, ['control', 'bus'])} />
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detZDir'); }} className="cursor-pointer">
          <rect x="1384" y="64" width="192" height="50" rx="7" fill={signals.zhhHit_n === 0 || signals.zlhHit_n === 0 || signals.zllHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('detZDir', signals.zhhHit_n === 0 || signals.zlhHit_n === 0 || signals.zllHit_n === 0 ? COLORS.bus : '#94A3B8')} strokeWidth={boxSw('detZDir')} />
          <text x="1480" y="79" textAnchor="middle" fontSize="8.6" fontWeight="700" fill="#1E293B">Erkenner ZHH · ZLH · ZLL</text>
          <text x="1480" y="92" textAnchor="middle" fontSize="7.1" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>{`B1–5=${signals.bit1}${signals.bit2}${signals.bit3}${signals.bit4}${signals.bit5} · 01001/01101/10001`}</text>
          <text x="1480" y="106" textAnchor="middle" fontSize="7.4" fontWeight="700" style={{ fontFamily: 'var(--font-mono)' }}>
            <tspan fill={signals.zhhHit_n === 0 ? COLORS.bus : '#64748B'}>{`/HH=${signals.zhhHit_n}`}</tspan>
            <tspan fill="#94A3B8"> · </tspan>
            <tspan fill={signals.zlhHit_n === 0 ? COLORS.bus : '#64748B'}>{`/LH=${signals.zlhHit_n}`}</tspan>
            <tspan fill="#94A3B8"> · </tspan>
            <tspan fill={signals.zllHit_n === 0 ? COLORS.bus : '#64748B'}>{`/LL=${signals.zllHit_n}`}</tspan>
          </text>
        </g>

        <Wire id="alu-to-zero-nor" onPick={handlePickWire} selected={selectedWireId === 'alu-to-zero-nor'} d="M 1376 210 L 1376 338 L 1226 338 L 1226 406 L 1244 406" color={COLORS.zero} width={1.9} active={signals.aluZeroNow === 1 || signals.aluHit_n === 0} halo opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />
        <Dot x={1376} y={210} color={COLORS.zero} r={3} active={signals.aluZeroNow === 1 || signals.aluHit_n === 0} opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />

        {/* ALU Cout -> C-MUX (2:1) -> Carry-FF D */}
        <Wire id="alu-cout-to-ff" onPick={handlePickWire} selected={selectedWireId === 'alu-cout-to-ff'} d="M 1356 266 L 1396 266 L 1396 346 L 1344 346 L 1344 352" color={COLORS.carry} width={1.9} active={signals.aluCout === 1} halo opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />
        <Wire id="alu-cout-to-ff" onPick={handlePickWire} selected={selectedWireId === 'alu-cout-to-ff'} d="M 1364 378 L 1364 388" color={COLORS.carry} width={2.0} active={signals.carryNext === 1} opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />
        <polygon points="1364,388 1360,381 1368,381" fill={signals.carryNext === 1 ? COLORS.carry : '#CBD5E1'} pointerEvents="none" />
        <text x="1340" y="340" textAnchor="middle" fontSize="7.4" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['alu', 'clock', 'jump']) }}>
          {minimal ? `${signals.aluCout}` : `Cout=${signals.aluCout}`}
        </text>

        {/* Carry-FF Q OUT strictly at x=1380 (CLK IN is at x=1340, /Q OUT is at x=1398) */}
        <Wire id="carry-to-cin" onPick={handlePickWire} selected={selectedWireId === 'carry-to-cin'} d="M 1380 468 L 1380 484 L 1172 484 L 1172 246 L 1196 246" color={COLORS.carry} width={2} active={state.carryFlag === 1} halo opacity={groupOpacity(filter, ['alu', 'clock'])} />
        <polygon points="1380,477 1376,470 1384,470" fill={state.carryFlag === 1 ? COLORS.carry : '#CBD5E1'} pointerEvents="none" />
        {!minimal && (
          <text x="1182" y="240" fontSize="8.5" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['alu', 'clock']) }}>
            Cin
          </text>
        )}

        <Wire id="carry-to-151" onPick={handlePickWire} selected={selectedWireId === 'carry-to-151'} d="M 1380 484 L 1380 518 L 502 518 L 502 848 L 534 848" color={COLORS.carry} width={1.7} active={state.carryFlag === 1} halo opacity={groupOpacity(filter, ['jump', 'clock'])} />
        <Dot x={1380} y={484} color={COLORS.carry} r={3} active={state.carryFlag === 1} opacity={groupOpacity(filter, ['jump', 'clock'])} />
        {/* Carry-FF /Q -> 74HC151 D5 (101: JNC) */}
        <Wire id="carry-inv-to-151" onPick={handlePickWire} selected={selectedWireId === 'carry-inv-to-151'} d="M 1398 468 L 1398 527 L 512 527 L 512 882 L 534 882" color={COLORS.carry} width={1.35} dashed active={state.carryFlag === 0} halo opacity={groupOpacity(filter, ['jump', 'clock'])} />
        <text x="920" y="514" fontSize="8.0" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['jump', 'clock']) }}>
          {minimal ? `${state.carryFlag}` : `Carry Q (${state.carryFlag}) → 010 · /Q (${state.carryFlag ^ 1}) → 101 (JNC)`}
        </text>

        <Wire id="zero-nor-to-ff" onPick={handlePickWire} selected={selectedWireId === 'zero-nor-to-ff'} d="M 1296 406 L 1310 406 L 1310 383 L 1456 383 L 1456 364 L 1468 364" color={COLORS.zero} width={1.8} active={signals.aluZeroNow === 1} halo opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />
        <Wire id="zero-nor-to-ff" onPick={handlePickWire} selected={selectedWireId === 'zero-nor-to-ff'} d="M 1511 378 L 1511 388" color={COLORS.zero} width={1.8} active={signals.zeroNext === 1} opacity={groupOpacity(filter, ['alu', 'clock', 'jump'])} />
        <polygon points="1511,388 1507,381 1515,381" fill={signals.zeroNext === 1 ? COLORS.zero : '#CBD5E1'} pointerEvents="none" />

        {/* Zero-FF Q OUT strictly at x=1526 (/Q OUT at x=1544, CLK IN at x=1492) */}
        <Wire id="zero-to-151" onPick={handlePickWire} selected={selectedWireId === 'zero-to-151'} d="M 1526 468 L 1526 536 L 484 536 L 484 834 L 534 834" color={COLORS.zero} width={1.7} active={state.zeroFlag === 1} halo opacity={groupOpacity(filter, ['jump', 'clock'])} />
        <polygon points="1526,477 1522,470 1530,470" fill={state.zeroFlag === 1 ? COLORS.zero : '#CBD5E1'} pointerEvents="none" />
        {/* Zero-FF /Q -> 74HC151 D0 (000: JNZ) */}
        <Wire id="zero-inv-to-151" onPick={handlePickWire} selected={selectedWireId === 'zero-inv-to-151'} d="M 1544 468 L 1544 544 L 494 544 L 494 820 L 534 820" color={COLORS.zero} width={1.35} dashed active={state.zeroFlag === 0} halo opacity={groupOpacity(filter, ['jump', 'clock'])} />
        <text x="920" y="532" fontSize="8.0" fontWeight="600" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['jump', 'clock']) }}>
          {minimal ? `${state.zeroFlag}` : `Zero Q (${state.zeroFlag}) → 001 · /Q (${state.zeroFlag ^ 1}) → 000 (JNZ)`}
        </text>

        {/* 74HC157 LO -> 157 ALL (InA) & Bus[3:0] -> 157 ALL (InB) -> Z D0-D3 */}
        <Wire id="mux157-to-z" onPick={handlePickWire} selected={selectedWireId === 'mux157-to-z'} d="M 1554 182 L 1562 182" color={signals.muxS === 1 ? COLORS.constWire : COLORS.alu} width={2.4} active={signals.zClkEnable_n === 0 && signals.zAllS === 0} opacity={groupOpacity(filter, ['alu', 'const', 'mem'])} />
        <Wire id="bus-to-157-all" onPick={handlePickWire} selected={selectedWireId === 'bus-to-157-all'} d="M 1598 50 L 1598 166" color={COLORS.bus} width={2.2} active={signals.zAllS === 1} halo opacity={groupOpacity(filter, ['bus', 'mem'])} />
        <Dot x={1598} y={50} color={COLORS.bus} r={3.1} active={signals.zAllS === 1} opacity={groupOpacity(filter, ['bus', 'mem'])} />
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('mux157'); }} className="cursor-pointer">
          <rect x="1562" y="166" width="46" height="42" rx="5" fill={signals.zAllS === 1 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('mux157', signals.zAllS === 1 ? COLORS.bus : '#94A3B8')} strokeWidth={boxSw('mux157')} />
          <text x="1585" y="179" textAnchor="middle" fontSize="6.8" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>157 ALL</text>
          <text x="1585" y="191" textAnchor="middle" fontSize="6.2" fill={signals.zAllS === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.zAllS === 1 ? 'B: Bus' : 'A: LO'}</text>
          <text x="1585" y="202" textAnchor="middle" fontSize="6.6" fontWeight="700" fill={signals.zAllS === 1 ? COLORS.bus : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>{`S=${signals.zAllS}`}</text>
        </g>
        <Wire id="mux157-all-out" onPick={handlePickWire} selected={selectedWireId === 'mux157-all-out'} d="M 1608 182 L 1616 182" color={signals.zAllS === 1 ? COLORS.bus : signals.muxS === 1 ? COLORS.constWire : COLORS.alu} width={2.8} active={signals.zClkEnable_n === 0} opacity={groupOpacity(filter, ['alu', 'const', 'bus', 'mem'])} />
        {!minimal && (
          <text x="1603" y="138" fontSize="7" fontWeight="600" fill={signals.zAllS === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus', 'mem']) }}>
            B0–3
          </text>
        )}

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

        {/* --- BLOCK A WIRES (001000xx JNZ/JZ/JC/JMP + 00100101 JNC + 00100100 JMP H) --- */}
        <Wire id="jmp-s-b6" onPick={handlePickWire} selected={selectedWireId === 'jmp-s-b6'} d={`M 548 ${RAIL_Y[5]} L 548 772`} color={COLORS.bit6} width={1.6} active={signals.bit6 === 1} opacity={opJump} />
        <Dot x={548} y={RAIL_Y[5]} color={COLORS.bit6} r={2.7} active={signals.bit6 === 1} opacity={opJump} />
        <Wire id="jmp-s-0" onPick={handlePickWire} selected={selectedWireId === 'jmp-s-0'} d={`M 572 ${RAIL_Y[6]} L 572 772`} color={COLORS.bit7} width={1.6} active={signals.bit7 === 1} opacity={opJump} />
        <Dot x={572} y={RAIL_Y[6]} color={COLORS.bit7} r={2.7} active={signals.bit7 === 1} opacity={opJump} />
        <Wire id="jmp-s-1" onPick={handlePickWire} selected={selectedWireId === 'jmp-s-1'} d={`M 596 ${RAIL_Y[7]} L 596 772`} color={COLORS.bit8} width={1.6} active={signals.bit8 === 1} opacity={opJump} />
        <Dot x={596} y={RAIL_Y[7]} color={COLORS.bit8} r={2.7} active={signals.bit8 === 1} opacity={opJump} />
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
        <Wire id="alu-hit-to-ff" onPick={handlePickWire} selected={selectedWireId === 'alu-hit-to-ff'} d="M 1056 820 L 1094 820 L 1094 940 L 1126 940" color={COLORS.alu} width={2.0} active={signals.aluHit_n === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
        <Wire id="alu-hit-to-und" onPick={handlePickWire} selected={selectedWireId === 'alu-hit-to-und'} d="M 1094 868 L 1136 868" color={COLORS.alu} width={2.0} active={signals.aluHit_n === 1} opacity={groupOpacity(filter, ['control', 'alu', 'clock'])} />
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
        <Wire id="zhi-hit-to-und" onPick={handlePickWire} selected={selectedWireId === 'zhi-hit-to-und'} d="M 1054 994 L 1136 994" color={COLORS.bus} width={1.9} active={signals.zHiBusHit_n === 1} opacity={groupOpacity(filter, ['control', 'const', 'bus', 'clock'])} />

        {/* --- BLOCK C WIRES --- */}
        <Wire id="clk-trunk" onPick={handlePickWire} selected={selectedWireId === 'clk-trunk'} d="M 140 1084 L 2690 1084" color={COLORS.clk} width={2.2} active={signals.sysClk === 1} opacity={opClk} />
        <Wire id="clk-to-or-ff" onPick={handlePickWire} selected={selectedWireId === 'clk-to-or-ff'} d="M 1156 1084 L 1156 962 L 1168 962" color={COLORS.clk} width={2.0} active={signals.sysClk === 1} opacity={opClk} />
        <Dot x={1156} y={1084} color={COLORS.clk} r={3} active={signals.sysClk === 1} opacity={opClk} />
        <Wire id="clk-to-or-z" onPick={handlePickWire} selected={selectedWireId === 'clk-to-or-z'} d="M 1220 1084 L 1220 894 L 1228 894" color={COLORS.clk} width={2.0} active={signals.sysClk === 1} halo opacity={opClk} />
        <Dot x={1220} y={1084} color={COLORS.clk} r={2.8} active={signals.sysClk === 1} opacity={opClk} />
        <Wire id="clk-to-or-z-hi" onPick={handlePickWire} selected={selectedWireId === 'clk-to-or-z-hi'} d="M 1220 1022 L 1228 1022" color={COLORS.clk} width={2.0} active={signals.sysClk === 1} opacity={opClk} />
        <Dot x={1220} y={1022} color={COLORS.clk} r={2.8} active={signals.sysClk === 1} opacity={opClk} />
        <Wire id="clk-to-pc" onPick={handlePickWire} selected={selectedWireId === 'clk-to-pc'} d="M 178 1038 L 152 1038" color={COLORS.clk} width={1.9} active={signals.sysClk === 1} opacity={opClk} />
        <Dot x={152} y={1038} color={COLORS.clk} r={2.8} active={(state.clock | signals.haltHit) === 1} opacity={opClk} />
        <Wire id="und-to-or-z" onPick={handlePickWire} selected={selectedWireId === 'und-to-or-z'} d="M 1176 878 L 1228 878" color="#059669" width={2.0} active={signals.zClkEnable_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'alu', 'const'])} />
        <Wire id="und-hi-to-or-z" onPick={handlePickWire} selected={selectedWireId === 'und-hi-to-or-z'} d="M 1176 1007 L 1228 1007" color={COLORS.constHi} width={2.0} active={signals.zHiClkEnable_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'const', 'bus'])} />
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
        <Wire id="const-hit-to-und" onPick={handlePickWire} selected={selectedWireId === 'const-hit-to-und'} d="M 1496 816 L 1506 816 L 1506 916 L 1108 916 L 1108 877 L 1136 877" color={COLORS.constWire} width={1.9} active={signals.constHit_n === 1} halo opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hit-to-not" onPick={handlePickWire} selected={selectedWireId === 'const-hit-to-not'} d="M 1506 816 L 1516 816 L 1516 780" color={COLORS.constWire} width={1.8} active={signals.constHit_n === 1} opacity={groupOpacity(filter, ['control', 'const'])} />
        <Dot x={1506} y={816} color={COLORS.constWire} r={2.8} active={signals.constHit_n === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-s-to-157" onPick={handlePickWire} selected={selectedWireId === 'const-s-to-157'} d="M 1516 742 L 1516 712 L 1584 712 L 1584 218 L 1554 218 L 1554 206" color={COLORS.constWire} width={2.1} active={signals.muxS === 1} halo opacity={groupOpacity(filter, ['control', 'const'])} />

        {/* --- BLOCK D2 WIRES (Konst HI 10x00) --- */}
        <Wire id="const-hi-b2-to-not" onPick={handlePickWire} selected={selectedWireId === 'const-hi-b2-to-not'} d={`M 1340 ${RAIL_Y[1]} L 1340 982 L 1368 982`} color={COLORS.bit2} width={1.5} active={signals.bit2 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1340} y={RAIL_Y[1]} color={COLORS.bit2} r={2.6} active={signals.bit2 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-notb2-to-nand" onPick={handlePickWire} selected={selectedWireId === 'const-hi-notb2-to-nand'} d="M 1404 982 L 1442 982" color={COLORS.constHi} width={1.6} active={signals.notBit2 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-b1-to-nand" onPick={handlePickWire} selected={selectedWireId === 'const-hi-b1-to-nand'} d="M 1430 804 L 1430 970 L 1442 970" color={COLORS.bit1} width={1.5} active={signals.bit1 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1430} y={804} color={COLORS.bit1} r={2.6} active={signals.bit1 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-nor-to-nand" onPick={handlePickWire} selected={selectedWireId === 'const-hi-nor-to-nand'} d="M 1422 828 L 1422 994 L 1442 994" color={COLORS.constHi} width={1.6} active={signals.nor45 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Dot x={1422} y={828} color={COLORS.constHi} r={2.6} active={signals.nor45 === 1} opacity={groupOpacity(filter, ['control', 'const', 'clock'])} />
        <Wire id="const-hi-hit-to-or" onPick={handlePickWire} selected={selectedWireId === 'const-hi-hit-to-or'} d="M 1496 982 L 1506 982 L 1506 1046 L 1108 1046 L 1108 1018 L 1136 1018" color={COLORS.constHi} width={1.9} active={signals.constHiHit_n === 1} halo opacity={groupOpacity(filter, ['control', 'const', 'clock', 'bus'])} />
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
        <Wire id="z-oe" onPick={handlePickWire} selected={selectedWireId === 'z-oe'} d="M 1756 861 L 1798 861 L 1798 384 L 1644 384 L 1644 336" color={COLORS.bus} width={2.2} active={signals.zOe_n === 1} halo opacity={groupOpacity(filter, ['control', 'bus', 'alu', 'mem'])} />
        <StateTag x={1644} y={362} text={minimal ? `${signals.zOe_n}` : `/OE=${signals.zOe_n}`} bg={signals.zOe_n === 0 ? COLORS.bus : '#64748B'} opacity={groupOpacity(filter, ['control', 'bus', 'alu', 'mem'])} />

        {/* 7. PC -> RAM-ADR-MUX (2× 74HC157) -> RAM A0–A7 */}
        <Wire id="pc-addr-to-mux" onPick={handlePickWire} selected={selectedWireId === 'pc-addr-to-mux'} d="M 298 952 L 298 942" color={COLORS.addr} width={4} active={signals.memPhase === 0} opacity={1} />
        <Wire id="mux-to-ram-addr" onPick={handlePickWire} selected={selectedWireId === 'mux-to-ram-addr'} d="M 298 908 L 298 898" color={COLORS.addr} width={4.6} opacity={1} />
        <path d="M 292 904 L 298 896 L 304 904 Z" fill={COLORS.addr} pointerEvents="none" />
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('ramAddrMux'); }} className="cursor-pointer">
          <rect x="208" y="908" width="182" height="34" rx="6" fill={signals.memPhase === 1 ? '#ECFEFF' : '#FFFFFF'} stroke={boxStroke('ramAddrMux', signals.memPhase === 1 ? COLORS.addr : '#94A3B8')} strokeWidth={signals.memPhase === 1 ? 2.2 : boxSw('ramAddrMux')} />
          <text x="299" y="922" textAnchor="middle" fontSize="8.1" fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>
            {minimal ? `MUX S=${signals.memPhase}` : `RAM-ADR-MUX (2× 74HC157)`}
          </text>
          <text x="299" y="935" textAnchor="middle" fontSize="7.4" fontWeight="600" fill={signals.memPhase === 1 ? COLORS.addr : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>
            {signals.memPhase === 1 ? `S=1 → B: ADR=${state.adrReg}` : `S=0 → A: PC=${state.pc}`}
          </text>
          <text x="214" y="928" fontSize="6.4" fontWeight="700" fill={signals.memPhase === 1 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>S</text>
          <text x="385" y="928" textAnchor="end" fontSize="6.4" fontWeight="700" fill={signals.memPhase === 1 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>B</text>
        </g>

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
          <text x="1076" y="189" textAnchor="end" fontSize="8.2" fontWeight="700" fill="#B45309" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `EN ${signals.bit5 | signals.shr8Hit}` : `G1(B5|S8)=${signals.bit5 | signals.shr8Hit}`}</text>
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

        {/* Carry-FF + 2:1 C-MUX (ALU Cout vs. Bus0 bei SHR8) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('carryFF'); }} className="cursor-pointer">
          <rect x="1322" y="352" width="86" height="26" rx="5" fill={signals.shr8Hit === 1 ? '#F5F3FF' : '#FFFFFF'} stroke={signals.shr8Hit === 1 ? COLORS.alu : COLORS.carry} strokeWidth="1.2" />
          <text x="1365" y="364" textAnchor="middle" fontSize="6.4" fontWeight="700" fill={signals.shr8Hit === 1 ? COLORS.alu : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.shr8Hit === 1 ? `B: Bus0=${signals.shr8Carry}` : `A: Cout=${signals.aluCout}`}</text>
          <text x="1365" y="373" textAnchor="middle" fontSize="5.6" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{`C-MUX S=${signals.shr8Hit}`}</text>
          <rect x="1322" y="388" width="86" height="80" rx="7" fill={state.carryFlag === 1 ? '#FEF2F2' : '#FFFFFF'} stroke={boxStroke('carryFF', COLORS.carry)} strokeWidth={boxSw('carryFF')} />
          <text x="1364" y="399" textAnchor="middle" fontSize="6.8" fontWeight="700" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>D (IN)</text>
          <text x="1365" y="415" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1E293B">{minimal ? 'C (D)' : 'Carry-FF'}</text>
          <text x="1365" y="440" textAnchor="middle" fontSize={minimal ? '22' : '16'} fontWeight="700" fill={state.carryFlag === 1 ? COLORS.carry : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${state.carryFlag}` : `Q=${state.carryFlag}`}</text>
          <text x="1342" y="462" textAnchor="middle" fontSize="6.4" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>
          <text x="1376" y="462" textAnchor="middle" fontSize="6.4" fontWeight="700" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>Q</text>
          <text x="1396" y="462" textAnchor="middle" fontSize="6.4" fontWeight="700" fill={state.carryFlag === 0 ? COLORS.carry : '#94A3B8'} style={{ fontFamily: 'var(--font-mono)' }}>/Q</text>
        </g>

        {/* Zero-FF + 2:1 Z0-MUX (ALU NOR4 vs. NOR8 bei SHR8) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('zeroFF'); }} className="cursor-pointer">
          <rect x="1468" y="352" width="86" height="26" rx="5" fill={signals.shr8Hit === 1 ? '#F5F3FF' : '#FFFFFF'} stroke={signals.shr8Hit === 1 ? COLORS.alu : COLORS.zero} strokeWidth="1.2" />
          <text x="1511" y="364" textAnchor="middle" fontSize="6.4" fontWeight="700" fill={signals.shr8Hit === 1 ? COLORS.alu : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.shr8Hit === 1 ? `B: NOR8=${signals.shr8Zero}` : `A: NOR4=${signals.aluZeroNow}`}</text>
          <text x="1511" y="373" textAnchor="middle" fontSize="5.6" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{`Z0-MUX S=${signals.shr8Hit}`}</text>
          <rect x="1468" y="388" width="86" height="80" rx="7" fill={state.zeroFlag === 1 ? '#F0F9FF' : '#FFFFFF'} stroke={boxStroke('zeroFF', COLORS.zero)} strokeWidth={boxSw('zeroFF')} />
          <text x="1511" y="399" textAnchor="middle" fontSize="6.8" fontWeight="700" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>D (IN)</text>
          <text x="1511" y="415" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1E293B">{minimal ? '0 (D)' : 'Zero-FF'}</text>
          <text x="1511" y="440" textAnchor="middle" fontSize={minimal ? '22' : '16'} fontWeight="700" fill={state.zeroFlag === 1 ? COLORS.zero : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${state.zeroFlag}` : `Q=${state.zeroFlag}`}</text>
          <text x="1490" y="462" textAnchor="middle" fontSize="6.4" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>
          <text x="1524" y="462" textAnchor="middle" fontSize="6.4" fontWeight="700" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>Q</text>
          <text x="1543" y="462" textAnchor="middle" fontSize="6.4" fontWeight="700" fill={state.zeroFlag === 0 ? COLORS.zero : '#94A3B8'} style={{ fontFamily: 'var(--font-mono)' }}>/Q</text>
        </g>

        {/* RAM (6116) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('ram'); }} className="cursor-pointer">
          <rect x="178" y="796" width="242" height="100" rx="8" fill={signals.ramWe_n === 0 ? '#FEE2E2' : signals.isAddrByte ? '#FDF2F8' : signals.memPhase === 1 ? '#ECFEFF' : '#FFFFFF'} stroke={boxStroke('ram', signals.ramWe_n === 0 ? COLORS.carry : signals.isAddrByte ? COLORS.jump : signals.memPhase === 1 ? COLORS.addr : '#1E293B')} strokeWidth={signals.ramWe_n === 0 || signals.isAddrByte || signals.memPhase === 1 ? 2.5 : boxSw('ram')} />
          <text x="299" y="833" textAnchor="middle" fontSize="13" fontWeight="700" fill={signals.ramWe_n === 0 ? COLORS.carry : signals.isAddrByte ? COLORS.jump : '#0F172A'}>
            {minimal ? (signals.ramWe_n === 0 ? 'WRITE' : signals.isAddrByte ? 'ADDR' : 'RAM') : signals.ramWe_n === 0 ? 'RAM (SCHREIBT!)' : signals.isAddrByte ? 'RAM (8-Bit-Adresse!)' : `RAM (6116) [${signals.ramAddr}]`}
          </text>
          <text x="299" y="857" textAnchor="middle" fontSize={minimal ? '16' : '11.5'} fontWeight="700" fill={signals.ramWe_n === 0 ? COLORS.carry : signals.isAddrByte ? COLORS.jump : '#0E7490'} style={{ fontFamily: 'var(--font-mono)' }}>{binSpaced8(signals.ramByte)} ({signals.ramByte})</text>
          {!minimal && <text x="299" y="873" textAnchor="middle" fontSize="8.8" fill={signals.isAddrByte ? COLORS.jump : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.mnemonic}</text>}
          <text x="188" y="889" fontSize="7.4" fontWeight="700" fill={signals.ramOe_n === 0 ? '#059669' : COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>{`/OE=${signals.ramOe_n}`}</text>
          <text x="410" y="889" textAnchor="end" fontSize="7.4" fontWeight="700" fill={signals.ramWe_n === 0 ? COLORS.carry : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/WE=${signals.ramWe_n}`}</text>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const rawBit = (signals.ramByte >> (7 - i)) & 1;
            return (
              <text key={`ram-b-${i}`} x={200 + i * 27} y="811" textAnchor="middle" fontSize="9" fontWeight="700" fill={signals.isAddrByte ? COLORS.jump : signals.memPhase === 1 ? COLORS.addr : RAIL_COLORS[i]} style={{ fontFamily: 'var(--font-mono)' }}>{rawBit}</text>
            );
          })}
        </g>

        {/* Zähler PC */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('pc'); }} className="cursor-pointer">
          <rect x="178" y="952" width="242" height="104" rx="8" fill={signals.pcLoad_n === 0 ? '#FDF2F8' : signals.pcCountEn === 0 ? '#ECFEFF' : '#FFFFFF'} stroke={boxStroke('pc', signals.pcLoad_n === 0 ? COLORS.jump : COLORS.addr)} strokeWidth={signals.pcLoad_n === 0 || signals.pcCountEn === 0 ? 2.5 : boxSw('pc')} />
          <text x="299" y="968" textAnchor="middle" fontSize="7.6" fontWeight="600" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)' }}>ADDR Out → MUX A</text>
          <text x="299" y="986" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">{minimal ? 'PC' : 'Zähler (2× 74HC163)'}</text>
          <text x="188" y="1000" fontSize="7.8" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>Input D</text>
          <text x="299" y="1016" textAnchor="middle" fontSize={minimal ? '17' : '14'} fontWeight="700" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? toBin(state.pc, 8) : `PC = ${state.pc} (${toBin(state.pc, 8)})`}</text>
          <text x="188" y="1042" fontSize="8.8" fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>CLK={signals.sysClk}</text>
          <text x="410" y="1021" textAnchor="end" fontSize="8.4" fontWeight="700" fill={signals.pcLoad_n === 0 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/LOAD={signals.pcLoad_n}</text>
          <text x="410" y="1038" textAnchor="end" fontSize="8.2" fontWeight="700" fill={signals.pcCountEn === 0 ? COLORS.addr : '#059669'} style={{ fontFamily: 'var(--font-mono)' }}>EN={signals.pcCountEn}</text>
          {!minimal && <text x="299" y="1048" textAnchor="middle" fontSize="7.3" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>/CLR=+5V</text>}
        </g>

        {/* Ausgabe (OUT 10101) und Anhalten (HALT 0000 0001) im einheitlichen Schaltplan-Stil */}
        {(() => {
          const outNor = (!signals.bit1 || signals.bit2 || !signals.bit3 || signals.bit4) ? 0 : 1;
          const haltA = (signals.bit1 | signals.bit2 | signals.bit3 | signals.bit4) === 0 ? 1 : 0;
          const haltB = (signals.bit5 | signals.bit6 | signals.bit7 | (signals.bit8 ^ 1)) === 0 ? 1 : 0;
          const sys = state.clock | signals.haltHit;
          const outClk = sys | signals.outHit_n;
          const opOut = groupOpacity(filter, ['control', 'bus', 'clock']);
          const opHalt = groupOpacity(filter, ['control', 'clock']);
          return (
            <g>
              {/* Datenbus -> 74HC574 Ausgaberegister -> 8 LEDs */}
              <Wire id="bus-to-out" onPick={handlePickWire} selected={selectedWireId === 'bus-to-out'} d="M 2120 50 L 2120 166" color={COLORS.bus} width={2.8} active={signals.busDriven} opacity={groupOpacity(filter, ['bus'])} />
              <Dot x={2120} y={50} color={COLORS.bus} r={3.4} opacity={groupOpacity(filter, ['bus'])} />
              {!minimal && (
                <text x="2128" y="114" fontSize="9.5" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)', opacity: groupOpacity(filter, ['bus']) }}>
                  D0–D7
                </text>
              )}

              <Wire id="out-oe-gnd" onPick={handlePickWire} selected={selectedWireId === 'out-oe-gnd'} d="M 2000 246 L 1972 246 L 1972 270" color="#64748B" width={1.6} opacity={opOut} />
              <g pointerEvents="none" style={{ opacity: opOut }}>
                <line x1="1962" y1="270" x2="1982" y2="270" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round" />
                <line x1="1966" y1="274.5" x2="1978" y2="274.5" stroke="#64748B" strokeWidth="1.6" strokeLinecap="round" />
                <line x1="1969.5" y1="279" x2="1974.5" y2="279" stroke="#64748B" strokeWidth="1.4" strokeLinecap="round" />
                <text x="1972" y="292" textAnchor="middle" fontSize="8" fontWeight="600" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>GND</text>
              </g>

              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('outReg'); }} className="cursor-pointer">
                {!minimal && (
                  <text x="2120" y="158" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1E293B">
                    Ausgaberegister (OUT)
                  </text>
                )}
                <rect x="2000" y="166" width="240" height="96" rx="8" fill={signals.outHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('outReg', signals.outHit_n === 0 ? COLORS.bus : '#64748B')} strokeWidth={signals.outHit_n === 0 ? 2.4 : boxSw('outReg')} />
                <text x="2120" y="182" textAnchor="middle" fontSize="7.4" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>D0–D7</text>
                <text x="2120" y="198" textAnchor="middle" fontSize="9.2" fontWeight="600" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? 'OUT' : '74HC574'}</text>
                <text x="2120" y="222" textAnchor="middle" fontSize={minimal ? '17' : '15'} fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>{binSpaced8(state.outReg)}</text>
                {!minimal && (
                  <text x="2120" y="242" textAnchor="middle" fontSize="10" fontWeight="600" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>Wert: {state.outReg}</text>
                )}
                <text x="2008" y="249" fontSize="7.6" fontWeight="600" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>/OE=0</text>
                <text x="2232" y="234" textAnchor="end" fontSize="7.6" fontWeight="700" fill={outClk === 0 ? COLORS.bus : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>
              </g>

              {[7, 6, 5, 4, 3, 2, 1, 0].map((bit, i) => {
                const on = (state.outReg >> bit) & 1;
                const x = 2015 + i * 30;
                const wid = `out-led-${bit}`;
                return (
                  <g key={bit} className="cursor-pointer" onClick={(e) => { e.stopPropagation(); handlePickWire(wid); }}>
                    <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${x} 262 L ${x} 322`} color="#DC2626" width={1.9} active={on === 1} opacity={opOut} />
                    {on === 1 && <circle cx={x} cy={334} r={14.5} fill="#EF4444" fillOpacity={0.22} />}
                    <circle cx={x} cy={334} r={10.5} fill={on ? '#EF4444' : '#E2E8F0'} stroke={selectedWireId === wid ? '#0F766E' : on ? '#B91C1C' : '#94A3B8'} strokeWidth={selectedWireId === wid ? 2.4 : 1.4} />
                    {on === 1 && <circle cx={x - 3} cy={330.5} r={2.6} fill="#FECACA" />}
                    <text x={x} y={358} textAnchor="middle" fontSize="8.4" fontWeight={on ? '700' : '500'} fill={on ? '#B91C1C' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>Q{bit}</text>
                  </g>
                );
              })}
              {!minimal && (
                <text x="2120" y="375" textAnchor="middle" fontSize="8.6" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>je LED mit 330 Ω nach GND</text>
              )}

              {/* Card backgrounds: Erkenner OUT, CLK OUT, Erkenner HALT, HALT-Freigabe */}
              <g pointerEvents="none">
                <rect x="1826" y="742" width="220" height="162" rx="10" fill={signals.outHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('detOut', signals.outHit_n === 0 ? COLORS.bus : '#CBD5E1')} strokeWidth={boxSw('detOut')} />
                <rect x="1826" y="928" width="220" height="128" rx="10" fill={signals.outHit_n === 0 ? '#ECFDF5' : '#FFFFFF'} stroke={boxStroke('detOut', signals.outHit_n === 0 ? COLORS.bus : '#CBD5E1')} strokeWidth={boxSw('detOut')} />
                <rect x="2066" y="742" width="228" height="162" rx="10" fill={signals.haltHit === 1 ? '#FEF2F2' : '#FFFFFF'} stroke={boxStroke('detHalt', signals.haltHit === 1 ? '#DC2626' : '#CBD5E1')} strokeWidth={boxSw('detHalt')} />
                <rect x="2066" y="928" width="228" height="128" rx="10" fill={signals.haltHit === 1 ? '#FEF2F2' : '#FFFFFF'} stroke={boxStroke('detHalt', signals.haltHit === 1 ? '#DC2626' : '#CBD5E1')} strokeWidth={boxSw('detHalt')} />
              </g>

              {/* OUT detector wires */}
              <Wire id="out-det-b1" onPick={handlePickWire} selected={selectedWireId === 'out-det-b1'} d={`M 1834 ${RAIL_Y[0]} L 1834 784 L 1854 784`} color={COLORS.bit1} width={1.45} active={signals.bit1 === 1} opacity={opOut} />
              <Dot x={1834} y={RAIL_Y[0]} color={COLORS.bit1} r={2.4} active={signals.bit1 === 1} opacity={opOut} />
              <Wire id="out-det-b2" onPick={handlePickWire} selected={selectedWireId === 'out-det-b2'} d={`M 1840 ${RAIL_Y[1]} L 1840 797 L 1896 797`} color={COLORS.bit2} width={1.45} active={signals.bit2 === 1} halo opacity={opOut} />
              <Dot x={1840} y={RAIL_Y[1]} color={COLORS.bit2} r={2.4} active={signals.bit2 === 1} opacity={opOut} />
              <Wire id="out-det-b3" onPick={handlePickWire} selected={selectedWireId === 'out-det-b3'} d={`M 1846 ${RAIL_Y[2]} L 1846 812 L 1854 812`} color={COLORS.bit3} width={1.45} active={signals.bit3 === 1} opacity={opOut} />
              <Dot x={1846} y={RAIL_Y[2]} color={COLORS.bit3} r={2.4} active={signals.bit3 === 1} opacity={opOut} />
              <Wire id="out-det-b4" onPick={handlePickWire} selected={selectedWireId === 'out-det-b4'} d={`M 1852 ${RAIL_Y[3]} L 1852 827 L 1890 827 L 1890 818 L 1896 818`} color={COLORS.bit4} width={1.45} active={signals.bit4 === 1} opacity={opOut} />
              <Dot x={1852} y={RAIL_Y[3]} color={COLORS.bit4} r={2.4} active={signals.bit4 === 1} opacity={opOut} />
              <Wire id="out-not-b1" onPick={handlePickWire} selected={selectedWireId === 'out-not-b1'} d="M 1884 784 L 1896 784" color={COLORS.bus} width={1.6} active={signals.bit1 === 0} opacity={opOut} />
              <Wire id="out-not-b3" onPick={handlePickWire} selected={selectedWireId === 'out-not-b3'} d="M 1884 812 L 1896 812" color={COLORS.bus} width={1.6} active={signals.bit3 === 0} opacity={opOut} />
              <Wire id="out-nor-to-nand" onPick={handlePickWire} selected={selectedWireId === 'out-nor-to-nand'} d="M 1946 801 L 1964 801" color={COLORS.bus} width={1.8} active={outNor === 1} opacity={opOut} />
              <Wire id="out-det-b5" onPick={handlePickWire} selected={selectedWireId === 'out-det-b5'} d={`M 1956 ${RAIL_Y[4]} L 1956 820 L 1964 820`} color={COLORS.bit5} width={1.45} active={signals.bit5 === 1} opacity={opOut} />
              <Dot x={1956} y={RAIL_Y[4]} color={COLORS.bit5} r={2.4} active={signals.bit5 === 1} opacity={opOut} />

              {/* OUT clock-gating OR wires */}
              <Wire id="out-hit-to-or" onPick={handlePickWire} selected={selectedWireId === 'out-hit-to-or'} d="M 2018 810 L 2032 810 L 2032 916 L 1890 916 L 1890 976 L 1918 976" color={COLORS.bus} width={1.9} active={signals.outHit_n === 1} halo opacity={opOut} />
              <Wire id="clk-to-or-out" onPick={handlePickWire} selected={selectedWireId === 'clk-to-or-out'} d="M 1898 1084 L 1898 994 L 1918 994" color={COLORS.clk} width={2.0} active={sys === 1} opacity={opOut} />
              <Dot x={1898} y={1084} color={COLORS.clk} r={2.8} active={sys === 1} opacity={opOut} />
              <Wire id="out-clk" onPick={handlePickWire} selected={selectedWireId === 'out-clk'} d="M 1964 985 L 1986 985 L 1986 1068 L 2280 1068 L 2280 231 L 2240 231" color={COLORS.clk} width={2.1} active={outClk === 1} halo opacity={opOut} />

              {/* HALT detector wires */}
              {[0, 1, 2, 3].map((i) => {
                const tx = 2072 + i * 6;
                const ty = 777 + i * 8;
                const wid = `halt-det-b${i + 1}`;
                return (
                  <g key={wid}>
                    <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${tx} ${RAIL_Y[i]} L ${tx} ${ty} L 2126 ${ty}`} color={RAIL_COLORS[i]} width={1.35} active={signals.bits[i] === 1} opacity={opHalt} />
                    <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.2} active={signals.bits[i] === 1} opacity={opHalt} />
                  </g>
                );
              })}
              {[4, 5, 6].map((i) => {
                const tx = 2096 + (i - 4) * 6;
                const ty = 829 + (i - 4) * 7;
                const wid = `halt-det-b${i + 1}`;
                return (
                  <g key={wid}>
                    <Wire id={wid} onPick={handlePickWire} selected={selectedWireId === wid} d={`M ${tx} ${RAIL_Y[i]} L ${tx} ${ty} L 2154 ${ty}`} color={RAIL_COLORS[i]} width={1.35} active={signals.bits[i] === 1} halo opacity={opHalt} />
                    <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.2} active={signals.bits[i] === 1} opacity={opHalt} />
                  </g>
                );
              })}
              <Wire id="halt-det-b8" onPick={handlePickWire} selected={selectedWireId === 'halt-det-b8'} d={`M 2114 ${RAIL_Y[7]} L 2114 853 L 2120 853`} color={COLORS.bit8} width={1.35} active={signals.bit8 === 1} halo opacity={opHalt} />
              <Dot x={2114} y={RAIL_Y[7]} color={COLORS.bit8} r={2.2} active={signals.bit8 === 1} opacity={opHalt} />
              <Wire id="halt-not-b8" onPick={handlePickWire} selected={selectedWireId === 'halt-not-b8'} d="M 2142 853 L 2154 853" color="#DC2626" width={1.55} active={signals.bit8 === 0} opacity={opHalt} />
              <Wire id="halt-nora-to-and" onPick={handlePickWire} selected={selectedWireId === 'halt-nora-to-and'} d="M 2174 789 L 2208 789 L 2208 807 L 2218 807" color="#DC2626" width={1.7} active={haltA === 1} opacity={opHalt} />
              <Wire id="halt-norb-to-and" onPick={handlePickWire} selected={selectedWireId === 'halt-norb-to-and'} d="M 2202 841 L 2208 841 L 2208 823 L 2218 823" color="#DC2626" width={1.7} active={haltB === 1} opacity={opHalt} />

              {/* HALT -> WEITER UND -> TAKT ODER HALT */}
              <Wire id="halt-det-to-gate" onPick={handlePickWire} selected={selectedWireId === 'halt-det-to-gate'} d="M 2262 815 L 2278 815 L 2278 916 L 2106 916 L 2106 964 L 2128 964" color="#DC2626" width={2.0} active={signals.haltHit === 1} halo opacity={opHalt} />
              <Wire id="weiter-to-and" onPick={handlePickWire} selected={selectedWireId === 'weiter-to-and'} d="M 2160 1020 L 2106 1020 L 2106 980 L 2128 980" color="#B45309" width={1.9} active opacity={opHalt} />
              <Wire id="halt-to-sys-or" onPick={handlePickWire} selected={selectedWireId === 'halt-to-sys-or'} d="M 2172 972 L 2264 972 L 2264 1118 L 76 1118 L 76 1092 L 88 1092" color="#DC2626" width={2.2} active={signals.haltHit === 1} halo opacity={opHalt} />

              {/* Raw Takt -> TAKT ODER HALT -> sys */}
              <Wire id="raw-clk-to-or" onPick={handlePickWire} selected={selectedWireId === 'raw-clk-to-or'} d="M 40 1130 L 40 1076 L 88 1076" color={COLORS.clk} width={2.1} active={state.clock === 1} opacity={opClk} />
              <Wire id="sys-clk-out" onPick={handlePickWire} selected={selectedWireId === 'sys-clk-out'} d="M 134 1084 L 140 1084" color={COLORS.clk} width={2.2} active={sys === 1} opacity={opClk} />

              {/* Foreground clickable cards: Erkenner OUT */}
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detOut'); }} className="cursor-pointer">
                <rect x="1826" y="742" width="220" height="162" rx="10" fill="transparent" stroke="none" />
                {!minimal && <text x="1838" y="762" fontSize="10.2" fontWeight="700" fill="#1E293B">Erkenner OUT (10101)</text>}
                <GateSymbol type="NOT" x={1854} y={774} w={26} h={20} active={signals.bit1 === 0} activeColor={COLORS.bus} label="!" />
                <GateSymbol type="NOT" x={1854} y={802} w={26} h={20} active={signals.bit3 === 0} activeColor={COLORS.bus} label="!" />
                <GateSymbol type="NOR" x={1896} y={782} w={46} h={38} active={outNor === 1} activeColor={COLORS.bus} label="NOR4" />
                <text x="1919" y="834" textAnchor="middle" fontSize="7.8" fontWeight="700" fill={outNor === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${outNor}` : `1010 → ${outNor}`}</text>
                <GateSymbol type="NAND" x={1964} y={792} w={46} h={36} active={signals.outHit_n === 1} activeColor={COLORS.bus} label="NAND" />
                <text x="1987" y="844" textAnchor="middle" fontSize="8.8" fontWeight="700" fill={signals.outHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/OUT={signals.outHit_n}</text>
                {!minimal && <text x="1838" y="886" fontSize="8.4" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>101 01 zzz → OUT-Reg</text>}
              </g>

              {/* Foreground clickable cards: CLK OUT */}
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detOut'); }} className="cursor-pointer">
                <rect x="1826" y="928" width="220" height="128" rx="10" fill="transparent" stroke="none" />
                {!minimal && <text x="1838" y="948" fontSize="10.2" fontWeight="700" fill="#1E293B">Takt Ausgaberegister</text>}
                <GateSymbol type="OR" x={1918} y={968} w={46} h={34} active={outClk === 1} activeColor={COLORS.clk} label="OR" />
                <text x="1913" y="974" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.outHit_n === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.outHit_n}</text>
                <text x="1913" y="1001" textAnchor="end" fontSize="7.2" fontWeight="700" fill={sys === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{sys}</text>
                <text x="1941" y="1018" textAnchor="middle" fontSize="8.2" fontWeight="700" fill={outClk === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>CLK OUT={outClk}</text>
                {!minimal && <text x="1838" y="1040" fontSize="8.2" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>sys ODER /OUT → 74HC574</text>}
              </g>

              {/* Foreground clickable cards: Erkenner HALT */}
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detHalt'); }} className="cursor-pointer">
                <rect x="2066" y="742" width="228" height="162" rx="10" fill="transparent" stroke="none" />
                {!minimal && <text x="2078" y="762" fontSize="10.2" fontWeight="700" fill="#1E293B">Erkenner HALT (0000 0001)</text>}
                <GateSymbol type="NOR" x={2126} y={772} w={44} h={34} active={haltA === 1} activeColor="#DC2626" label="NOR4" />
                <text x="2182" y="782" fontSize="7.3" fontWeight="700" fill={haltA === 1 ? '#DC2626' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{haltA}</text>
                <GateSymbol type="NOT" x={2120} y={844} w={22} h={18} active={signals.bit8 === 0} activeColor="#DC2626" label="!" />
                <GateSymbol type="NOR" x={2154} y={824} w={44} h={34} active={haltB === 1} activeColor="#DC2626" label="NOR4" />
                <text x="2176" y="870" textAnchor="middle" fontSize="7.4" fontWeight="700" fill={haltB === 1 ? '#DC2626' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${haltB}` : `B5–7,!B8=${haltB}`}</text>
                <GateSymbol type="AND" x={2218} y={798} w={44} h={34} active={signals.haltHit === 1} activeColor="#DC2626" label="UND" />
                <text x="2240" y="846" textAnchor="middle" fontSize="8.4" fontWeight="700" fill={signals.haltHit === 1 ? '#DC2626' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>HALT={signals.haltHit}</text>
                {!minimal && <text x="2078" y="892" fontSize="8.2" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>0000 0001 → sperrt Takt</text>}
              </g>

              {/* Foreground clickable cards: HALT-Freigabe & WEITER */}
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detHalt'); }} className="cursor-pointer">
                <rect x="2066" y="928" width="228" height="128" rx="10" fill="transparent" stroke="none" />
                {!minimal && <text x="2078" y="948" fontSize="10.2" fontWeight="700" fill="#1E293B">HALT-Sperre & WEITER</text>}
                <GateSymbol type="AND" x={2128} y={956} w={44} h={32} active={signals.haltHit === 1} activeColor="#DC2626" label="UND" />
                <text x="2122" y="962" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.haltHit === 1 ? '#DC2626' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.haltHit}</text>
                <text x="2122" y="988" textAnchor="end" fontSize="7.2" fontWeight="700" fill="#B45309" style={{ fontFamily: 'var(--font-mono)' }}>1</text>
                <text x="2208" y="964" fontSize="7.6" fontWeight="700" fill={signals.haltHit === 1 ? '#DC2626' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.haltHit === 1 ? 'STOPP!' : 'frei'}</text>
              </g>

              {/* Clickable WEITER pushbutton */}
              <g className="cursor-pointer" onClick={(e) => { e.stopPropagation(); onWeiter?.(); }}>
                <rect x="2160" y="1006" width="88" height="28" rx="14" fill={signals.haltHit === 1 ? '#FDE68A' : '#FEF3C7'} stroke="#B45309" strokeWidth={signals.haltHit === 1 ? 2.2 : 1.5} />
                <text x="2204" y="1024" textAnchor="middle" fontSize="10.2" fontWeight="700" fill="#78350F">WEITER</text>
              </g>
              {!minimal && (
                <text x="2204" y="1046" textAnchor="middle" fontSize="7.6" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>Pull-up, gedrückt = 0</text>
              )}

              {/* Systemtakt-Gatter: TAKT ODER HALT */}
              <g className="cursor-pointer" onClick={(e) => { e.stopPropagation(); handlePickWire('sys-clk-out'); }}>
                <GateSymbol type="OR" x={88} y={1068} w={46} h={32} active={sys === 1} activeColor={COLORS.clk} label="OR" />
                {!minimal && (
                  <text x="111" y="1062" textAnchor="middle" fontSize="7.3" fontWeight="700" fill={signals.haltHit === 1 ? '#DC2626' : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>
                    {signals.haltHit === 1 ? 'HALT!' : 'sys'}
                  </text>
                )}
              </g>
            </g>
          );
        })()}

        {/* Takt-Generator */}
        <g className="cursor-pointer" onClick={(e) => { e.stopPropagation(); handlePickWire('raw-clk-to-or'); }}>
          <rect x="20" y="1130" width="94" height="34" rx="6" fill={state.clock === 0 ? '#ECFDF5' : '#0F172A'} stroke="#0F172A" strokeWidth="1.5" />
          <text x="67" y="1152" textAnchor="middle" fontSize={minimal ? '12' : '10'} fontWeight="700" fill={state.clock === 0 ? '#065F46' : '#FFFFFF'} style={{ fontFamily: 'var(--font-mono)' }}>
            {minimal ? `CLK ${state.clock}` : `TAKT = ${state.clock === 0 ? 'LOW' : 'HIGH'}`}
          </text>
        </g>

        {/* Foreground Group A: Sprung-Logik (001000xx + 00100100) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('jumpLogic'); }} className="cursor-pointer">
          <rect x="476" y="742" width="334" height={minimal ? '216' : '282'} rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="484" y="758" fontSize="10" fontWeight="700" fill="#1E293B">Sprung-Logik</text>}

          {/* 8:1 Mux (74HC151) */}
          <rect x="534" y="772" width="76" height="140" rx="6" fill="#FFFFFF" stroke={COLORS.jump} strokeWidth="1.5" />
          <text x="572" y="787" textAnchor="middle" fontSize="8.8" fontWeight="700" fill="#1E293B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? '8:1' : '8:1 Mux'}</text>
          <text x="572" y="798" textAnchor="middle" fontSize="6.8" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? toBin(signals.jmpCondSel, 3) : `74HC151 · ${toBin(signals.jmpCondSel, 3)}`}</text>
          <text x="539" y="822" fontSize="7.0" fontWeight={signals.jmpCondSel === 0 ? '700' : '500'} fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>{`000:!Z=${state.zeroFlag ^ 1}`}</text>
          <text x="539" y="836" fontSize="7.0" fontWeight={signals.jmpCondSel === 1 ? '700' : '500'} fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>{`001: Z=${state.zeroFlag}`}</text>
          <text x="539" y="850" fontSize="7.0" fontWeight={signals.jmpCondSel === 2 ? '700' : '500'} fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>{`010: C=${state.carryFlag}`}</text>
          <text x="539" y="864" fontSize="7.0" fontWeight={signals.jmpCondSel === 3 ? '700' : '500'} fill="#059669" style={{ fontFamily: 'var(--font-mono)' }}>{'011: 1 (JMP)'}</text>
          <text x="539" y="874" fontSize="6.2" fill="#94A3B8" style={{ fontFamily: 'var(--font-mono)' }}>{'100: (JMP H)'}</text>
          <text x="539" y="886" fontSize="7.0" fontWeight={signals.jmpCondSel === 5 ? '700' : '500'} fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>{`101:!C=${state.carryFlag ^ 1}`}</text>
          <text x="572" y="904" textAnchor="middle" fontSize="8.8" fontWeight="700" fill={signals.jmpCondY === 1 ? COLORS.jump : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${signals.jmpCondY}` : `Y=${signals.jmpCondY}`}</text>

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
          <text x="670" y="898" textAnchor="middle" fontSize="6" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>
          <text x="698" y="898" textAnchor="middle" fontSize="5.4" fontWeight="700" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>/POR</text>

          {/* FF A (stores ADDR-Phase = 1 for NEXT byte so 8x UND masks it to 0000 0000) */}
          <rect x="732" y="844" width="62" height="58" rx="6" fill={state.fetchAddr === 1 ? '#FCE7F3' : '#FFFFFF'} stroke={state.fetchAddr === 1 ? COLORS.jump : '#94A3B8'} strokeWidth={state.fetchAddr === 1 ? '2.1' : '1.4'} />
          <text x="763" y="865" textAnchor="middle" fontSize="8" fontWeight="700" fill={state.fetchAddr === 1 ? COLORS.jump : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>FF A</text>
          <text x="763" y="882" textAnchor="middle" fontSize="11" fontWeight="700" fill={state.fetchAddr === 1 ? COLORS.jump : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>A={state.fetchAddr}</text>
          <text x="754" y="852" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>D</text>
          <text x="790" y="863" textAnchor="end" fontSize="6.6" fontWeight="700" fill={state.fetchAddr === 1 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>Q</text>
          <text x="752" y="898" textAnchor="middle" fontSize="6" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑</text>
          <text x="783" y="898" textAnchor="middle" fontSize="5.4" fontWeight="700" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>/POR</text>

          {/* Block A internal wires & gates (real clocked storage!) */}
          {/* 1) Erkenner next -> FF A (D) AND branched to UND(next & Y) */}
          <Wire id="jmp-next-to-ffa" onPick={handlePickWire} selected={selectedWireId === 'jmp-next-to-ffa'} d="M 754 824 L 754 844" color={COLORS.jump} width={1.9} active={signals.jmpNextHit_n === 0} opacity={opJump} />
          <Wire id="jmp-next-to-ffa" onPick={handlePickWire} selected={selectedWireId === 'jmp-next-to-ffa'} d="M 754 834 L 615 834 L 615 857 L 620 857" color={COLORS.jump} width={1.7} active={signals.jmpNextHit_n === 0} halo opacity={opJump} />
          <Dot x={754} y={834} color={COLORS.jump} r={2.4} active={signals.jmpNextHit_n === 0} opacity={opJump} />

          {/* 2) 8:1 Mux Y -> UND(next & Y) -> FF J (D) */}
          <Wire id="jmp-cond-to-ff" onPick={handlePickWire} selected={selectedWireId === 'jmp-cond-to-ff'} d="M 610 868 L 620 868" color={COLORS.jump} width={1.8} active={signals.jmpCondY === 1} opacity={opJump} />
          <GateSymbol type="AND" x={620} y={850} w={26} h={24} active={signals.jmpNextHit_n === 0 && signals.jmpCondY === 1} activeColor={COLORS.jump} label="UND" />
          <Wire id="jmp-and-cond" onPick={handlePickWire} selected={selectedWireId === 'jmp-and-cond'} d="M 646 862 L 654 862" color={COLORS.jump} width={1.9} active={signals.jmpNextHit_n === 0 && signals.jmpCondY === 1} opacity={opJump} />

          {/* 3) Real CLK wire from clk-trunk into BOTH FF J and FF A */}
          <Wire id="clk-to-addr-ff" onPick={handlePickWire} selected={selectedWireId === 'clk-to-addr-ff'} d="M 486 1084 L 486 910 L 763 910 L 763 902" color={COLORS.clk} width={1.8} active={(state.clock | signals.haltHit) === 1} halo opacity={groupOpacity(filter, ['clock', 'jump'])} />
          <Wire id="clk-to-addr-ff" onPick={handlePickWire} selected={selectedWireId === 'clk-to-addr-ff'} d="M 681 910 L 681 902" color={COLORS.clk} width={1.8} active={(state.clock | signals.haltHit) === 1} opacity={groupOpacity(filter, ['clock', 'jump'])} />
          <Dot x={486} y={1084} color={COLORS.clk} r={2.8} active={(state.clock | signals.haltHit) === 1} opacity={groupOpacity(filter, ['clock', 'jump'])} />
          <Dot x={681} y={910} color={COLORS.clk} r={2.4} active={(state.clock | signals.haltHit) === 1} opacity={groupOpacity(filter, ['clock', 'jump'])} />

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

          {/* 6) /MASK = NOR(A, memPhase) -> 2nd input of 8× UND command-bus mask */}
          <Wire id="cmd-mask-nor" onPick={handlePickWire} selected={selectedWireId === 'cmd-mask-nor'} d="M 424 704 L 404 704" color="#059669" width={2.3} active={signals.cmdAllow === 1} halo opacity={groupOpacity(filter, ['jump', 'control', 'mem'])} />
          <g
            className="cursor-pointer"
            style={{ opacity: groupOpacity(filter, ['jump', 'control', 'mem']), transition: 'opacity 180ms ease' }}
            onClick={(e) => {
              e.stopPropagation();
              handlePickWire('cmd-mask-nor');
            }}
          >
            {signals.cmdAllow === 1 && (
              <path d="M 466 691 Q 444 691 432 704 Q 444 717 466 717 Q 459 704 466 691 Z" fill="none" stroke="#059669" strokeOpacity={0.28} strokeWidth={6} strokeLinejoin="round" />
            )}
            <path d="M 466 691 Q 444 691 432 704 Q 444 717 466 717 Q 459 704 466 691 Z" fill={signals.cmdAllow === 1 ? '#ECFDF5' : '#F8FAFC'} stroke={signals.cmdAllow === 1 ? '#059669' : '#64748B'} strokeWidth={signals.cmdAllow === 1 ? 2.2 : 1.5} strokeLinejoin="round" />
            <circle cx={428} cy={704} r={3.8} fill={signals.cmdAllow === 1 ? '#059669' : '#FFFFFF'} stroke={signals.cmdAllow === 1 ? '#059669' : '#64748B'} strokeWidth={signals.cmdAllow === 1 ? 2.2 : 1.5} />
            <text x={449} y={706.5} textAnchor="middle" fontSize="6.1" fontWeight="700" fill={signals.cmdAllow === 1 ? '#059669' : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>NOR</text>
            <text x={414} y={690} textAnchor="middle" fontSize="7" fontWeight="700" fill={signals.cmdAllow === 1 ? '#059669' : COLORS.jump} style={{ fontFamily: 'var(--font-mono)' }}>/M={signals.cmdAllow}</text>
            <text x={514} y={697} textAnchor="middle" fontSize="7.4" fontWeight="700" fill={state.fetchAddr === 1 ? COLORS.jump : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>A={state.fetchAddr}</text>
          </g>

          {!minimal && (
            <>
              <text x="500" y="970" fontSize="8.3" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑ speichert: next → FF A · next·Y → FF J</text>
              <text x="500" y="986" fontSize="8.1" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>A=1 od. mem=1 sperrt Befehlsbus (8× UND)</text>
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
          {!minimal && <text x="854" y="1044" fontSize="8.2" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>Bus[3:0] → Z[7:4] (00101 zzz)</text>}
        </g>

        {/* Foreground Group C: Takt-Logik */}
        {(() => {
          const sysClk = signals.sysClk;
          return (
            <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('clockLogic'); }} className="cursor-pointer">
              <rect x="1102" y="842" width="184" height="214" rx="10" fill="transparent" stroke="none" />
              {!minimal && <text x="1114" y="857" fontSize="9.1" fontWeight="700" fill="#1E293B">Takt-Logik (UND6/5/2 + 3×OR)</text>}

              {/* UND6 LO: /ALU, /LO, /ZLH, /ZLL, /ZALL_LOAD, /SHR8 */}
              <Wire id="zlh-to-und" onPick={handlePickWire} selected={selectedWireId === 'zlh-to-und'} d="M 1118 884 L 1136 884" color={COLORS.bus} width={1.5} active={signals.zlhHit_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'bus'])} />
              <Wire id="zll-to-und" onPick={handlePickWire} selected={selectedWireId === 'zll-to-und'} d="M 1118 891 L 1136 891" color={COLORS.bus} width={1.5} active={signals.zllHit_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'bus'])} />
              <Wire id="zall-load-to-und" onPick={handlePickWire} selected={selectedWireId === 'zall-load-to-und'} d="M 1118 897 L 1136 897" color={COLORS.bus} width={1.5} active={signals.zAllLoad_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'bus', 'mem'])} />
              <Wire id="shr8-hit-out" onPick={handlePickWire} selected={selectedWireId === 'shr8-hit-out'} d="M 1124 902 L 1136 902" color={COLORS.alu} width={1.4} active={signals.shr8Hit_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'alu'])} />
              <GateSymbol type="AND" x={1136} y={862} w={40} h={43} active={signals.zClkEnable_n === 1} activeColor="#059669" label="UND6" />
              <text x="1132" y="866" textAnchor="end" fontSize="6.1" fontWeight="700" fill={signals.aluHit_n === 1 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/ALU=${signals.aluHit_n}`}</text>
              <text x="1132" y="875" textAnchor="end" fontSize="6.1" fontWeight="700" fill={signals.constHit_n === 1 ? COLORS.constWire : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/LO=${signals.constHit_n}`}</text>
              <text x="1116" y="886" textAnchor="end" fontSize="5.8" fontWeight="700" fill={signals.zlhHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`LH=${signals.zlhHit_n}`}</text>
              <text x="1116" y="893" textAnchor="end" fontSize="5.8" fontWeight="700" fill={signals.zllHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`LL=${signals.zllHit_n}`}</text>
              <text x="1116" y="901" textAnchor="end" fontSize="5.8" fontWeight="700" fill={signals.zAllLoad_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`ZL=${signals.zAllLoad_n}`}</text>
              <text x="1121" y="908" textAnchor="end" fontSize="5.6" fontWeight="700" fill={signals.shr8Hit_n === 0 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`S8=${signals.shr8Hit_n}`}</text>
              <text x="1202" y="873" textAnchor="middle" fontSize="7.4" fontWeight="700" fill={signals.zClkEnable_n === 1 ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>={signals.zClkEnable_n}</text>

              <GateSymbol type="OR" x={1228} y={870} w={42} h={32} active={signals.clkZ === 1} activeColor="#059669" label="OR" />
              <text x="1223" y="874" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.zClkEnable_n === 1 ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.zClkEnable_n}</text>
              <text x="1223" y="905" textAnchor="end" fontSize="7.2" fontWeight="700" fill={sysClk === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{sysClk}</text>
              <text x="1249" y="914" textAnchor="middle" fontSize="8" fontWeight="700" fill={signals.clkZ === 0 ? '#059669' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `LO=${signals.clkZ}` : `CLK LO=${signals.clkZ}`}</text>

              {/* UND2(/ALU, /SHR8) -> OR(CLK FF) */}
              <Wire id="shr8-hit-out" onPick={handlePickWire} selected={selectedWireId === 'shr8-hit-out'} d="M 1114 952 L 1126 952" color={COLORS.alu} width={1.4} active={signals.shr8Hit_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'alu'])} />
              <GateSymbol type="AND" x={1126} y={932} w={30} h={24} active={signals.flagsClkEnable_n === 1} activeColor={COLORS.carry} label="UND" />
              <Wire id="flags-clk-and" onPick={handlePickWire} selected={selectedWireId === 'flags-clk-and'} d="M 1156 944 L 1168 944" color={COLORS.carry} width={1.8} active={signals.flagsClkEnable_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'alu'])} />
              <GateSymbol type="OR" x={1168} y={936} w={42} h={32} active={signals.clkFlags === 1} activeColor={COLORS.carry} label="OR" />
              <text x="1163" y="939" textAnchor="end" fontSize="6.7" fontWeight="700" fill={signals.flagsClkEnable_n === 1 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.flagsClkEnable_n}</text>
              <text x="1163" y="972" textAnchor="end" fontSize="7.2" fontWeight="700" fill={sysClk === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{sysClk}</text>
              <text x="1189" y="982" textAnchor="middle" fontSize="8" fontWeight="700" fill={signals.clkFlags === 0 ? COLORS.carry : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>CLK FF={signals.clkFlags}</text>

              {/* UND5 HI: /ZHI, /ZHH, /ZALL_LOAD, /HI, /SHR8 */}
              <Wire id="zhh-to-und" onPick={handlePickWire} selected={selectedWireId === 'zhh-to-und'} d="M 1118 1004 L 1136 1004" color={COLORS.bus} width={1.5} active={signals.zhhHit_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'bus'])} />
              <Wire id="zall-load-to-und" onPick={handlePickWire} selected={selectedWireId === 'zall-load-to-und'} d="M 1118 1011 L 1136 1011" color={COLORS.bus} width={1.5} active={signals.zAllLoad_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'bus', 'mem'])} />
              <Wire id="shr8-hit-out" onPick={handlePickWire} selected={selectedWireId === 'shr8-hit-out'} d="M 1124 1024 L 1136 1024" color={COLORS.alu} width={1.4} active={signals.shr8Hit_n === 1} opacity={groupOpacity(filter, ['control', 'clock', 'alu'])} />
              <GateSymbol type="AND" x={1136} y={990} w={40} h={40} active={signals.zHiClkEnable_n === 1} activeColor={COLORS.constHi} label="UND5" />
              <text x="1132" y="994" textAnchor="end" fontSize="6.1" fontWeight="700" fill={signals.zHiBusHit_n === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/ZHI=${signals.zHiBusHit_n}`}</text>
              <text x="1116" y="1006" textAnchor="end" fontSize="5.8" fontWeight="700" fill={signals.zhhHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`HH=${signals.zhhHit_n}`}</text>
              <text x="1116" y="1013" textAnchor="end" fontSize="5.8" fontWeight="700" fill={signals.zAllLoad_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`ZL=${signals.zAllLoad_n}`}</text>
              <text x="1132" y="1020" textAnchor="end" fontSize="6.1" fontWeight="700" fill={signals.constHiHit_n === 1 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/HI=${signals.constHiHit_n}`}</text>
              <text x="1121" y="1032" textAnchor="end" fontSize="5.6" fontWeight="700" fill={signals.shr8Hit_n === 0 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`S8=${signals.shr8Hit_n}`}</text>
              <text x="1202" y="1001" textAnchor="middle" fontSize="7.4" fontWeight="700" fill={signals.zHiClkEnable_n === 1 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>={signals.zHiClkEnable_n}</text>

              <GateSymbol type="OR" x={1228} y={998} w={42} h={32} active={signals.clkZHi === 1} activeColor={COLORS.constHi} label="OR" />
              <text x="1223" y="1001" textAnchor="end" fontSize="7.2" fontWeight="700" fill={signals.zHiClkEnable_n === 1 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.zHiClkEnable_n}</text>
              <text x="1223" y="1032" textAnchor="end" fontSize="7.2" fontWeight="700" fill={sysClk === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{sysClk}</text>
              <text x="1249" y="1042" textAnchor="middle" fontSize="8" fontWeight="700" fill={signals.clkZHi === 0 ? COLORS.constHi : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `HI=${signals.clkZHi}` : `CLK HI=${signals.clkZHi}`}</text>
            </g>
          );
        })()}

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

        {/* Foreground Group E: Erkenner Z→Bus + AND(!storeActive) */}
        <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detZ'); }} className="cursor-pointer">
          <rect x="1564" y="742" width="234" height={minimal ? '138' : '162'} rx="10" fill="transparent" stroke="none" />
          {!minimal && <text x="1578" y="762" fontSize="10.2" fontWeight="700" fill="#1E293B">Erkenner Z→Bus (xxx1 0000)</text>}
          <GateSymbol type="NOR" x={1646} y={792} w={44} h={34} active={signals.nor5678 === 1} activeColor={COLORS.bus} label="NOR4" />
          <text x="1668" y="842" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={signals.nor5678 === 1 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? `${signals.nor5678}` : `B5–B8 → ${signals.nor5678}`}</text>
          <GateSymbol type="NAND" x={1718} y={802} w={44} h={36} active={signals.zOeDet_n === 1} activeColor={COLORS.bus} label="NAND" />
          <Wire id="z-oe-store-and" onPick={handlePickWire} selected={selectedWireId === 'z-oe-store-and'} d="M 1766 820 L 1774 820 L 1774 844 L 1712 844 L 1712 855 L 1720 855" color={COLORS.bus} width={1.5} active={signals.zOeDet_n === 1} opacity={groupOpacity(filter, ['control', 'bus', 'mem'])} />
          <GateSymbol type="AND" x={1720} y={850} w={36} h={22} active={signals.zOe_n === 1} activeColor={COLORS.bus} label="UND" />
          <text x="1715" y="866" textAnchor="end" fontSize="6.1" fontWeight="700" fill={signals.storeActive === 1 ? COLORS.carry : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`!S=${signals.storeActive ^ 1}`}</text>
          <text x="1778" y="866" textAnchor="middle" fontSize="8.1" fontWeight="700" fill={signals.zOe_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>/OE={signals.zOe_n}</text>
          {!minimal && <text x="1578" y="892" fontSize="8" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>xxx1 0000 od. STORE Takt 2</text>}
        </g>

        {/* 9. NEUE BAUGRUPPEN: ADR-REGISTER, ZALL/ADR-ERKENNER, LOAD/STORE & SPEICHER-PHASEN */}
        {(() => {
          const zallNor = ((signals.bit1 ^ 1) | (signals.bit2 ^ 1) | signals.bit3 | signals.bit4) === 0 ? 1 : 0;
          const adrNor = ((signals.bit1 ^ 1) | (signals.bit2 ^ 1) | (signals.bit3 ^ 1) | signals.bit4) === 0 ? 1 : 0;
          const memNorA = (signals.bit1 | signals.bit2 | signals.bit3 | signals.bit4) === 0 ? 1 : 0;
          const loadNorB = (signals.bit5 | signals.bit6 | (signals.bit7 ^ 1) | signals.bit8) === 0 ? 1 : 0;
          const storeNorB = (signals.bit5 | signals.bit6 | (signals.bit7 ^ 1) | (signals.bit8 ^ 1)) === 0 ? 1 : 0;
          const opAdr = groupOpacity(filter, ['mem', 'bus', 'control']);
          const opPhase = groupOpacity(filter, ['mem', 'control', 'clock']);
          return (
            <g>
              {/* Datenbus -> Adressregister ADR (2× 74HC193) */}
              <Wire id="bus-to-adr" onPick={handlePickWire} selected={selectedWireId === 'bus-to-adr'} d="M 2434 50 L 2434 166" color={COLORS.bus} width={2.8} active={signals.busDriven} opacity={opBus} />
              <Dot x={2434} y={50} color={COLORS.bus} r={3.4} opacity={opBus} />
              {!minimal && (
                <text x="2442" y="114" fontSize="9.5" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)', opacity: opBus }}>
                  D0–D7
                </text>
              )}
              <Wire id="adr-oe-gnd" onPick={handlePickWire} selected={selectedWireId === 'adr-oe-gnd'} d="M 2324 246 L 2298 246 L 2298 270" color="#64748B" width={1.6} opacity={opAdr} />
              <g pointerEvents="none" style={{ opacity: opAdr }}>
                <line x1="2288" y1="270" x2="2308" y2="270" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round" />
                <line x1="2292" y1="274.5" x2="2304" y2="274.5" stroke="#64748B" strokeWidth="1.6" strokeLinecap="round" />
                <line x1="2295.5" y1="279" x2="2300.5" y2="279" stroke="#64748B" strokeWidth="1.4" strokeLinecap="round" />
                <text x="2298" y="292" textAnchor="middle" fontSize="8" fontWeight="600" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>GND</text>
              </g>
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('adrReg'); }} className="cursor-pointer">
                {!minimal && (
                  <text x="2434" y="158" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1E293B">
                    Adressregister (ADR)
                  </text>
                )}
                <rect x="2324" y="166" width="220" height="96" rx="8" fill={signals.adrHit_n === 0 || signals.memPhase === 1 || signals.incAdrHit === 1 || signals.decAdrHit === 1 ? '#ECFEFF' : '#FFFFFF'} stroke={boxStroke('adrReg', signals.adrHit_n === 0 || signals.memPhase === 1 || signals.incAdrHit === 1 || signals.decAdrHit === 1 ? COLORS.addr : '#64748B')} strokeWidth={signals.adrHit_n === 0 || signals.memPhase === 1 || signals.incAdrHit === 1 || signals.decAdrHit === 1 ? 2.4 : boxSw('adrReg')} />
                <text x="2434" y="182" textAnchor="middle" fontSize="7.4" fontWeight="600" fill={COLORS.bus} style={{ fontFamily: 'var(--font-mono)' }}>D0–D7</text>
                <text x="2434" y="198" textAnchor="middle" fontSize="9.2" fontWeight="600" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{minimal ? 'ADR' : '2× 74HC193'}</text>
                <text x="2434" y="222" textAnchor="middle" fontSize={minimal ? '17' : '15'} fontWeight="700" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)' }}>{binSpaced8(state.adrReg)}</text>
                {!minimal && (
                  <text x="2434" y="242" textAnchor="middle" fontSize="10" fontWeight="600" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>ADR: {state.adrReg}</text>
                )}
                <text x="2330" y="206" fontSize="6.8" fontWeight="700" fill={signals.incAdrHit === 1 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>UP</text>
                <text x="2330" y="224" fontSize="6.8" fontWeight="700" fill={signals.decAdrHit === 1 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>DN</text>
                <text x="2332" y="249" fontSize="7.2" fontWeight="600" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>/OE=0</text>
                <text x="2536" y="234" textAnchor="end" fontSize="7.4" fontWeight="700" fill={signals.clkAdr === 0 ? COLORS.addr : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>/LOAD</text>
                <text x="2434" y="256" textAnchor="middle" fontSize="7.1" fontWeight="700" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)' }}>Q0–Q7 → MUX B</text>
              </g>
              {/* ADR Q0-Q7 -> RAM-ADR-MUX Eingang B (clean outer right & bottom highway) */}
              <Wire id="adr-q-bus" onPick={handlePickWire} selected={selectedWireId === 'adr-q-bus'} d="M 2434 262 L 2434 294 L 2852 294 L 2852 1156 L 438 1156 L 438 925 L 390 925" color={COLORS.addr} width={2.8} active={signals.memPhase === 1} halo opacity={opAdr} />
              {!minimal && (
                <text x="2650" y="286" textAnchor="middle" fontSize="8.8" fontWeight="700" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)', opacity: opAdr }}>
                  {`ADR Q0–Q7 (${state.adrReg}) → RAM-ADR-MUX (B)`}
                </text>
              )}

              {/* Card backgrounds */}
              <g pointerEvents="none">
                <rect x="2314" y="742" width="246" height="162" rx="10" fill={signals.zallHit_n === 0 || signals.adrHit_n === 0 ? '#ECFEFF' : '#FFFFFF'} stroke={boxStroke('detAdrZall', signals.zallHit_n === 0 || signals.adrHit_n === 0 ? COLORS.addr : '#CBD5E1')} strokeWidth={boxSw('detAdrZall')} />
                <rect x="2314" y="928" width="246" height="128" rx="10" fill={signals.adrHit_n === 0 ? '#ECFEFF' : '#FFFFFF'} stroke={boxStroke('detAdrZall', signals.adrHit_n === 0 ? COLORS.addr : '#CBD5E1')} strokeWidth={boxSw('detAdrZall')} />
                <rect x="2580" y="742" width="252" height="162" rx="10" fill={signals.loadHit === 1 || signals.storeHit === 1 ? '#FEF2F2' : '#FFFFFF'} stroke={boxStroke('memLogic', signals.loadHit === 1 || signals.storeHit === 1 ? COLORS.carry : '#CBD5E1')} strokeWidth={boxSw('memLogic')} />
                <rect x="2580" y="928" width="252" height="128" rx="10" fill={signals.memPhase === 1 ? '#ECFEFF' : '#FFFFFF'} stroke={boxStroke('memLogic', signals.memPhase === 1 ? COLORS.addr : '#CBD5E1')} strokeWidth={boxSw('memLogic')} />
              </g>

              {/* Erkenner ZALL (11001) & ADR (11101) wires */}
              {[0, 1, 2, 3].map((i) => {
                const tx = 2324 + i * 7;
                return (
                  <g key={`za-tap-${i}`}>
                    <Wire id="zall-det-in" onPick={handlePickWire} selected={selectedWireId === 'zall-det-in'} d={`M ${tx} ${RAIL_Y[i]} L ${tx} ${779 + i * 6} L 2368 ${779 + i * 6}`} color={RAIL_COLORS[i]} width={1.25} active={signals.bits[i] === 1} opacity={opAdr} />
                    <Wire id="adr-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-det-in'} d={`M ${tx} ${779 + i * 6} L ${tx} ${837 + i * 6} L 2368 ${837 + i * 6}`} color={RAIL_COLORS[i]} width={1.15} active={signals.bits[i] === 1} opacity={opAdr} />
                    <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.1} active={signals.bits[i] === 1} opacity={opAdr} />
                  </g>
                );
              })}
              <Wire id="zall-det-in" onPick={handlePickWire} selected={selectedWireId === 'zall-det-in'} d={`M 2426 ${RAIL_Y[4]} L 2426 798 L 2436 798`} color={COLORS.bit5} width={1.35} active={signals.bit5 === 1} opacity={opAdr} />
              <Wire id="adr-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-det-in'} d="M 2426 798 L 2426 856 L 2436 856" color={COLORS.bit5} width={1.35} active={signals.bit5 === 1} opacity={opAdr} />
              <Dot x={2426} y={RAIL_Y[4]} color={COLORS.bit5} r={2.2} active={signals.bit5 === 1} opacity={opAdr} />
              <Dot x={2426} y={798} color={COLORS.bit5} r={2.1} active={signals.bit5 === 1} opacity={opAdr} />
              <Wire id="zall-det-in" onPick={handlePickWire} selected={selectedWireId === 'zall-det-in'} d="M 2414 788 L 2436 788" color={COLORS.bus} width={1.6} active={zallNor === 1} opacity={opAdr} />
              <Wire id="adr-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-det-in'} d="M 2414 846 L 2436 846" color={COLORS.addr} width={1.6} active={adrNor === 1} opacity={opAdr} />
              <Wire id="zall-det-out" onPick={handlePickWire} selected={selectedWireId === 'zall-det-out'} d="M 2482 791 L 2496 791 L 2496 818 L 2504 818" color={COLORS.bus} width={1.7} active={signals.zallHit_n === 1} opacity={opAdr} />
              <Wire id="adr-det-out" onPick={handlePickWire} selected={selectedWireId === 'adr-det-out'} d="M 2482 849 L 2492 849 L 2492 916 L 2368 916 L 2368 978 L 2404 978" color={COLORS.addr} width={1.8} active={signals.adrHit_n === 1} halo opacity={opAdr} />
              <Wire id="clk-to-adr-or" onPick={handlePickWire} selected={selectedWireId === 'adr-clk'} d="M 2390 1084 L 2390 996 L 2404 996" color={COLORS.clk} width={1.9} active={signals.sysClk === 1} opacity={opClk} />
              <Dot x={2390} y={1084} color={COLORS.clk} r={2.7} active={signals.sysClk === 1} opacity={opClk} />
              <Wire id="adr-clk" onPick={handlePickWire} selected={selectedWireId === 'adr-clk'} d="M 2450 987 L 2570 987 L 2570 231 L 2544 231" color={COLORS.clk} width={2.1} active={signals.clkAdr === 1} halo opacity={opAdr} />

              {/* /ZALL_LOAD = AND(/ZALL, !FF L) highway -> 157 ALL, WAHL, UND6 LO, UND5 HI */}
              <Wire id="zall-load-and" onPick={handlePickWire} selected={selectedWireId === 'zall-load-and'} d="M 2542 824 L 2554 824 L 2554 1110 L 1118 1110 L 1118 897" color={COLORS.bus} width={2.0} active={signals.zAllLoad_n === 1} halo opacity={opAdr} />
              <Wire id="zall-load-to-und" onPick={handlePickWire} selected={selectedWireId === 'zall-load-to-und'} d="M 1594 1110 L 1594 244 L 1384 244 L 1384 107" color={COLORS.bus} width={1.5} active={signals.zAllS === 1} dashed halo opacity={opAdr} />
              <Wire id="zall-load-to-und" onPick={handlePickWire} selected={selectedWireId === 'zall-load-to-und'} d="M 1585 244 L 1585 208" color={COLORS.bus} width={1.5} active={signals.zAllS === 1} dashed opacity={opAdr} />
              <Dot x={1594} y={1110} color={COLORS.bus} r={2.4} active={signals.zAllLoad_n === 1} opacity={opAdr} />
              <Dot x={1585} y={244} color={COLORS.bus} r={2.2} active={signals.zAllS === 1} opacity={opAdr} />
              <Dot x={1118} y={1011} color={COLORS.bus} r={2.4} active={signals.zAllLoad_n === 1} opacity={opAdr} />

              {/* Foreground card: Erkenner ZALL & ADR */}
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detAdrZall'); }} className="cursor-pointer">
                <rect x="2314" y="742" width="246" height="162" rx="10" fill="transparent" stroke="none" />
                {!minimal && <text x="2326" y="762" fontSize="9.8" fontWeight="700" fill="#1E293B">Erkenner ZALL (11001) & ADR (11101)</text>}
                <GateSymbol type="NOR" x={2368} y={774} w={42} h={28} active={zallNor === 1} activeColor={COLORS.bus} label="NOR4" />
                <GateSymbol type="NAND" x={2436} y={776} w={42} h={30} active={signals.zallHit_n === 1} activeColor={COLORS.bus} label="NAND" />
                <text x="2457" y="818" textAnchor="middle" fontSize="7.4" fontWeight="700" fill={signals.zallHit_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/ZALL=${signals.zallHit_n}`}</text>
                <GateSymbol type="NOR" x={2368} y={832} w={42} h={28} active={adrNor === 1} activeColor={COLORS.addr} label="NOR4" />
                <GateSymbol type="NAND" x={2436} y={834} w={42} h={30} active={signals.adrHit_n === 1} activeColor={COLORS.addr} label="NAND" />
                <text x="2457" y="876" textAnchor="middle" fontSize="7.4" fontWeight="700" fill={signals.adrHit_n === 0 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/ADR=${signals.adrHit_n}`}</text>
                <GateSymbol type="AND" x={2504} y={810} w={38} h={28} active={signals.zAllLoad_n === 1} activeColor={COLORS.bus} label="UND" />
                <text x="2523" y="852" textAnchor="middle" fontSize="6.7" fontWeight="700" fill={signals.zAllLoad_n === 0 ? COLORS.bus : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/ZL=${signals.zAllLoad_n}`}</text>
                {!minimal && <text x="2326" y="894" fontSize="7.6" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>/ZL = /ZALL & !FF L (für LOAD)</text>}
              </g>

              {/* Foreground card: Takt Adressregister */}
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detAdrZall'); }} className="cursor-pointer">
                <rect x="2314" y="928" width="246" height="128" rx="10" fill="transparent" stroke="none" />
                {!minimal && <text x="2326" y="948" fontSize="10" fontWeight="700" fill="#1E293B">Takt Adressregister (ADR)</text>}
                <GateSymbol type="OR" x={2404} y={970} w={46} h={34} active={signals.clkAdr === 1} activeColor={COLORS.clk} label="OR" />
                <text x="2399" y="978" textAnchor="end" fontSize="7" fontWeight="700" fill={signals.adrHit_n === 0 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.adrHit_n}</text>
                <text x="2399" y="1001" textAnchor="end" fontSize="7" fontWeight="700" fill={signals.sysClk === 1 ? COLORS.clk : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{signals.sysClk}</text>
                <text x="2427" y="1020" textAnchor="middle" fontSize="8" fontWeight="700" fill={signals.clkAdr === 0 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`CLK ADR=${signals.clkAdr}`}</text>
                {!minimal && <text x="2326" y="1042" fontSize="7.9" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>sys ODER /ADR → ADR 2× 74HC193</text>}
              </g>

              {/* Erkenner LOAD (0000 0010) & STORE (0000 0011) wires */}
              {[0, 1, 2, 3].map((i) => {
                const tx = 2588 + i * 6;
                return (
                  <g key={`ms-tap-a-${i}`}>
                    <Wire id="mem-det-in" onPick={handlePickWire} selected={selectedWireId === 'mem-det-in'} d={`M ${tx} ${RAIL_Y[i]} L ${tx} ${779 + i * 6} L 2642 ${779 + i * 6}`} color={RAIL_COLORS[i]} width={1.15} active={signals.bits[i] === 1} opacity={opPhase} />
                    <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={1.9} active={signals.bits[i] === 1} opacity={opPhase} />
                  </g>
                );
              })}
              {[4, 5, 6, 7].map((i) => {
                const tx = 2616 + (i - 4) * 5;
                return (
                  <g key={`ms-tap-b-${i}`}>
                    <Wire id="mem-det-in" onPick={handlePickWire} selected={selectedWireId === 'mem-det-in'} d={`M ${tx} ${RAIL_Y[i]} L ${tx} ${786 + (i - 4) * 6} L 2694 ${786 + (i - 4) * 6}`} color={RAIL_COLORS[i]} width={1.1} active={signals.bits[i] === 1} opacity={opPhase} />
                    <Wire id="mem-det-in" onPick={handlePickWire} selected={selectedWireId === 'mem-det-in'} d={`M ${tx} ${786 + (i - 4) * 6} L ${tx} ${842 + (i - 4) * 6} L 2694 ${842 + (i - 4) * 6}`} color={RAIL_COLORS[i]} width={1.1} active={signals.bits[i] === 1} opacity={opPhase} />
                    <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={1.9} active={signals.bits[i] === 1} opacity={opPhase} />
                  </g>
                );
              })}
              <Wire id="mem-det-in" onPick={handlePickWire} selected={selectedWireId === 'mem-det-in'} d="M 2684 788 L 2688 788 L 2688 824 L 2740 824 L 2740 798 L 2746 798" color={COLORS.addr} width={1.5} active={memNorA === 1} opacity={opPhase} />
              <Wire id="mem-det-in" onPick={handlePickWire} selected={selectedWireId === 'mem-det-in'} d="M 2740 824 L 2740 848 L 2746 848" color={COLORS.carry} width={1.5} active={memNorA === 1} opacity={opPhase} />
              <Wire id="mem-det-in" onPick={handlePickWire} selected={selectedWireId === 'mem-det-in'} d="M 2736 795 L 2736 808 L 2746 808" color={COLORS.addr} width={1.5} active={loadNorB === 1} opacity={opPhase} />
              <Wire id="mem-det-in" onPick={handlePickWire} selected={selectedWireId === 'mem-det-in'} d="M 2736 851 L 2736 858 L 2746 858" color={COLORS.carry} width={1.5} active={storeNorB === 1} opacity={opPhase} />
              <Wire id="mem-det-load" onPick={handlePickWire} selected={selectedWireId === 'mem-det-load'} d="M 2788 804 L 2816 804 L 2816 916 L 2616 916 L 2616 958" color={COLORS.addr} width={1.8} active={signals.loadHit === 1} halo opacity={opPhase} />
              <Wire id="mem-det-store" onPick={handlePickWire} selected={selectedWireId === 'mem-det-store'} d="M 2788 854 L 2826 854 L 2826 922 L 2682 922 L 2682 958" color={COLORS.carry} width={1.8} active={signals.storeHit === 1} halo opacity={opPhase} />

              {/* Foreground card: Erkenner LOAD & STORE */}
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('memLogic'); }} className="cursor-pointer">
                <rect x="2580" y="742" width="252" height="162" rx="10" fill="transparent" stroke="none" />
                {!minimal && <text x="2592" y="762" fontSize="9.8" fontWeight="700" fill="#1E293B">Erkenner LOAD & STORE</text>}
                <GateSymbol type="NOR" x={2642} y={774} w={38} h={28} active={memNorA === 1} activeColor={COLORS.addr} label="NOR4" />
                <text x="2661" y="814" textAnchor="middle" fontSize="6.7" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{`B1–4=${memNorA}`}</text>
                <GateSymbol type="NOR" x={2694} y={782} w={38} h={26} active={loadNorB === 1} activeColor={COLORS.addr} label="NOR4" />
                <GateSymbol type="AND" x={2746} y={790} w={42} h={28} active={signals.loadHit === 1} activeColor={COLORS.addr} label="UND" />
                <text x="2767" y="785" textAnchor="middle" fontSize="7" fontWeight="700" fill={signals.loadHit === 1 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`LOAD=${signals.loadHit}`}</text>
                <GateSymbol type="NOR" x={2694} y={838} w={38} h={26} active={storeNorB === 1} activeColor={COLORS.carry} label="NOR4" />
                <GateSymbol type="AND" x={2746} y={840} w={42} h={28} active={signals.storeHit === 1} activeColor={COLORS.carry} label="UND" />
                <text x="2767" y="880" textAnchor="middle" fontSize="7" fontWeight="700" fill={signals.storeHit === 1 ? COLORS.carry : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`STORE=${signals.storeHit}`}</text>
                {!minimal && <text x="2592" y="894" fontSize="7.4" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>0000 0010=LOAD · 0000 0011=STORE</text>}
              </g>

              {/* Foreground card: Speicher-Phasen (FF L, FF S, FF S2, NAND /WE, /POR) */}
              <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('memLogic'); }} className="cursor-pointer">
                <rect x="2580" y="928" width="252" height="128" rx="10" fill="transparent" stroke="none" />
                {!minimal && <text x="2592" y="947" fontSize="9.6" fontWeight="700" fill="#1E293B">Speicher-Phasen (FF L · S · S2)</text>}
                {/* FF L */}
                <rect x="2592" y="958" width="48" height="46" rx="5" fill={state.loadPhase === 1 ? '#ECFEFF' : '#FFFFFF'} stroke={state.loadPhase === 1 ? COLORS.addr : '#94A3B8'} strokeWidth={state.loadPhase === 1 ? 2 : 1.3} />
                <text x="2616" y="972" textAnchor="middle" fontSize="7.2" fontWeight="700" fill={state.loadPhase === 1 ? COLORS.addr : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>FF L</text>
                <text x="2616" y="988" textAnchor="middle" fontSize="10" fontWeight="700" fill={state.loadPhase === 1 ? COLORS.addr : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>{`L=${state.loadPhase}`}</text>
                <text x="2616" y="1000" textAnchor="middle" fontSize="5.4" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑ /POR</text>
                {/* FF S */}
                <rect x="2658" y="958" width="48" height="46" rx="5" fill={state.storePhase === 1 ? '#FEF2F2' : '#FFFFFF'} stroke={state.storePhase === 1 ? COLORS.carry : '#94A3B8'} strokeWidth={state.storePhase === 1 ? 2 : 1.3} />
                <text x="2682" y="972" textAnchor="middle" fontSize="7.2" fontWeight="700" fill={state.storePhase === 1 ? COLORS.carry : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>FF S</text>
                <text x="2682" y="988" textAnchor="middle" fontSize="10" fontWeight="700" fill={state.storePhase === 1 ? COLORS.carry : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>{`S=${state.storePhase}`}</text>
                <text x="2682" y="1000" textAnchor="middle" fontSize="5.4" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>CLK↑ /POR</text>
                {/* FF S2 (falling edge) */}
                <rect x="2724" y="958" width="52" height="46" rx="5" fill={state.storeWrite === 1 ? '#FEE2E2' : '#FFFFFF'} stroke={state.storeWrite === 1 ? COLORS.carry : '#94A3B8'} strokeWidth={state.storeWrite === 1 ? 2 : 1.3} />
                <text x="2750" y="972" textAnchor="middle" fontSize="7" fontWeight="700" fill={state.storeWrite === 1 ? COLORS.carry : '#1E293B'} style={{ fontFamily: 'var(--font-mono)' }}>FF S2</text>
                <text x="2750" y="988" textAnchor="middle" fontSize="10" fontWeight="700" fill={state.storeWrite === 1 ? COLORS.carry : '#334155'} style={{ fontFamily: 'var(--font-mono)' }}>{`W=${state.storeWrite}`}</text>
                <text x="2750" y="1000" textAnchor="middle" fontSize="5.3" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>!CLK↑ /POR</text>
                {/* FF S -> FF S2 wire */}
                <Wire id="ff-s-q" onPick={handlePickWire} selected={selectedWireId === 'ff-s-q'} d="M 2706 981 L 2724 981" color={COLORS.carry} width={1.8} active={state.storePhase === 1} opacity={opPhase} />
                {/* NAND(FF S2, sysClk) -> /WE */}
                <GateSymbol type="NAND" x={2784} y={968} w={36} h={28} active={signals.ramWe_n === 1} activeColor={COLORS.carry} label="NAND" />
                <Wire id="ff-s2-q" onPick={handlePickWire} selected={selectedWireId === 'ff-s2-q'} d="M 2776 978 L 2784 978" color={COLORS.carry} width={1.7} active={state.storeWrite === 1} opacity={opPhase} />
                <Wire id="clk-trunk" onPick={handlePickWire} selected={selectedWireId === 'clk-trunk'} d="M 2682 1084 L 2780 1084 L 2780 990 L 2784 990" color={COLORS.clk} width={1.4} active={signals.sysClk === 1} opacity={opClk} />
                <Wire id="clk-trunk" onPick={handlePickWire} selected={selectedWireId === 'clk-trunk'} d="M 2750 1084 L 2750 1010" color={COLORS.clk} width={1.4} active={signals.sysClk === 1} opacity={opClk} />
                <circle cx={2750} cy={1007} r={2.8} fill="#FFFFFF" stroke={COLORS.clk} strokeWidth={1.3} />
                <Dot x={2750} y={1084} color={COLORS.clk} r={2.2} active={signals.sysClk === 1} opacity={opClk} />
                <text x="2806" y="1012" textAnchor="middle" fontSize="7.4" fontWeight="700" fill={signals.ramWe_n === 0 ? COLORS.carry : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/WE=${signals.ramWe_n}`}</text>
                {/* CLK wires from clk-trunk into FF L, FF S */}
                <Wire id="clk-trunk" onPick={handlePickWire} selected={selectedWireId === 'clk-trunk'} d="M 2616 1084 L 2616 1004 M 2682 1084 L 2682 1004" color={COLORS.clk} width={1.6} active={signals.sysClk === 1} opacity={opClk} />
                <Dot x={2616} y={1084} color={COLORS.clk} r={2.5} active={signals.sysClk === 1} opacity={opClk} />
                <Dot x={2682} y={1084} color={COLORS.clk} r={2.5} active={signals.sysClk === 1} opacity={opClk} />
                <text x="2612" y="1044" fontSize="6.7" fontWeight="700" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>
                  {`mem=${signals.memPhase} · st=${signals.storeActive}`}
                </text>
              </g>

              {/* Clickable /POR Power-On-Reset Button */}
              <g className="cursor-pointer" onClick={(e) => { e.stopPropagation(); onPowerReset?.(); }}>
                <rect x="2726" y="1020" width="94" height="26" rx="13" fill="#F1F5F9" stroke="#475569" strokeWidth="1.5" />
                <text x="2773" y="1037" textAnchor="middle" fontSize="8.8" fontWeight="700" fill="#0F172A" style={{ fontFamily: 'var(--font-mono)' }}>/POR Reset</text>
              </g>

              {/* Bottom Highway Wires (all cleanly terminated — nothing floating!) */}
              {/* 1) /WE line from NAND -> RAM /WE (420, 888) */}
              <Wire id="ram-we-line" onPick={handlePickWire} selected={selectedWireId === 'ram-we-line'} d="M 2824 982 L 2840 982 L 2840 1122 L 424 1122 L 424 888 L 420 888" color={COLORS.carry} width={2.1} active={signals.ramWe_n === 0} halo opacity={opPhase} />
              {/* 2) memPhase = OR(L, S, S2) -> RAM-ADR-MUX S, PC EN, NOR(/MASK) */}
              <Wire id="mem-phase-line" onPick={handlePickWire} selected={selectedWireId === 'mem-phase-line'} d="M 2616 1004 L 2616 1134 L 170 1134 L 170 925 L 208 925" color={COLORS.addr} width={2.0} active={signals.memPhase === 1} halo opacity={opPhase} />
              <Wire id="pc-count-en" onPick={handlePickWire} selected={selectedWireId === 'pc-count-en'} d="M 432 1134 L 432 1034 L 420 1034" color={COLORS.addr} width={1.8} active={signals.pcCountEn === 0} halo opacity={opPhase} />
              <Dot x={432} y={1134} color={COLORS.addr} r={2.6} active={signals.memPhase === 1} opacity={opPhase} />
              <Wire id="cmd-mask-nor" onPick={handlePickWire} selected={selectedWireId === 'cmd-mask-nor'} d="M 470 1134 L 470 712 L 462 712" color={COLORS.addr} width={1.5} active={signals.memPhase === 1} dashed halo opacity={opPhase} />
              <Dot x={470} y={1134} color={COLORS.addr} r={2.4} active={signals.memPhase === 1} opacity={opPhase} />
              {/* 3) storeActive -> RAM /OE, 74HC244 (Bus->RAM) /OE, Z AND(!storeActive) */}
              <Wire id="store-active-line" onPick={handlePickWire} selected={selectedWireId === 'store-active-line'} d="M 2682 1004 L 2682 1144 L 112 1144 L 112 860" color={COLORS.carry} width={1.9} active={signals.storeActive === 1} halo opacity={opPhase} />
              <Wire id="ram-oe-line" onPick={handlePickWire} selected={selectedWireId === 'ram-oe-line'} d="M 164 1144 L 164 888 L 178 888" color={COLORS.carry} width={1.4} active={signals.ramOe_n === 1} dashed opacity={opPhase} />
              <Dot x={164} y={1144} color={COLORS.carry} r={2.3} active={signals.storeActive === 1} opacity={opPhase} />
              <Wire id="z-oe-store-and" onPick={handlePickWire} selected={selectedWireId === 'z-oe-store-and'} d="M 1712 1144 L 1712 862 L 1720 862" color={COLORS.carry} width={1.4} active={signals.storeActive === 1} dashed opacity={opPhase} />
              <Dot x={1712} y={1144} color={COLORS.carry} r={2.3} active={signals.storeActive === 1} opacity={opPhase} />
              {/* 4) FF L (Q) -> NOR(A, L) above 74HC244 (RAM->Bus) AND -> UND(/ZL) */}
              <Wire id="ff-l-q" onPick={handlePickWire} selected={selectedWireId === 'ff-l-q'} d="M 2566 981 L 2566 1168 L 448 1168 L 448 727 L 177 727" color={COLORS.addr} width={1.4} active={state.loadPhase === 1} dashed halo opacity={opPhase} />
              <Wire id="ff-l-q" onPick={handlePickWire} selected={selectedWireId === 'ff-l-q'} d="M 2592 981 L 2566 981 L 2566 864 L 2498 864 L 2498 830 L 2504 830" color={COLORS.addr} width={1.4} active={state.loadPhase === 1} dashed halo opacity={opPhase} />
              <Dot x={2566} y={981} color={COLORS.addr} r={2.5} active={state.loadPhase === 1} opacity={opPhase} />
              {/* 5) /POR line -> /CLR of FF J, FF A, FF L, FF S, FF S2 */}
              <Wire id="por-line" onPick={handlePickWire} selected={selectedWireId === 'por-line'} d="M 2726 1033 L 2698 1033 L 2698 1180 L 698 1180 L 698 902" color="#64748B" width={1.4} dashed opacity={opPhase} />
              <Wire id="por-line" onPick={handlePickWire} selected={selectedWireId === 'por-line'} d="M 2628 1180 L 2628 1004 M 2694 1033 L 2694 1004 M 2762 1020 L 2762 1004" color="#64748B" width={1.2} dashed opacity={opPhase} />
              <Wire id="por-line" onPick={handlePickWire} selected={selectedWireId === 'por-line'} d="M 783 1180 L 783 902" color="#64748B" width={1.4} dashed opacity={opPhase} />
              <Dot x={783} y={1180} color="#64748B" r={2.3} opacity={opPhase} />
              <Dot x={2628} y={1180} color="#64748B" r={2.1} opacity={opPhase} />
              {!minimal && (
                <text x="1480" y="1176" textAnchor="middle" fontSize="8" fontWeight="600" fill="#64748B" style={{ fontFamily: 'var(--font-mono)', opacity: opPhase }}>
                  /POR (10 kΩ + 1 µF Power-On-Reset) → /CLR aller Phasen-Flip-Flops (FF J, FF A, FF L, FF S, FF S2)
                </text>
              )}

              {/* 6) NEW: Erkenner INC ADR (0000 0100) & DEC ADR (0000 0101) -> 2× 74HC193 UP / DN */}
              <g pointerEvents="none">
                <rect x="2864" y="742" width="204" height="162" rx="10" fill={signals.incAdrHit === 1 || signals.decAdrHit === 1 ? '#ECFEFF' : '#FFFFFF'} stroke={boxStroke('adrReg', signals.incAdrHit === 1 || signals.decAdrHit === 1 ? COLORS.addr : '#CBD5E1')} strokeWidth={boxSw('adrReg')} />
              </g>
              {(() => {
                const incNorB = (signals.bit5 | (signals.bit6 ^ 1) | signals.bit7 | signals.bit8) === 0 ? 1 : 0;
                const decNorB = (signals.bit5 | (signals.bit6 ^ 1) | signals.bit7 | (signals.bit8 ^ 1)) === 0 ? 1 : 0;
                return (
                  <g>
                    {[4, 5, 6, 7].map((i) => {
                      const tx = 2876 + (i - 4) * 6;
                      return (
                        <g key={`adr-id-tap-${i}`}>
                          <Wire id="adr-inc-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-inc-det-in'} d={`M ${tx} ${RAIL_Y[i]} L ${tx} ${786 + (i - 4) * 6} L 2918 ${786 + (i - 4) * 6}`} color={RAIL_COLORS[i]} width={1.1} active={signals.bits[i] === 1} opacity={opAdr} />
                          <Wire id="adr-dec-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-dec-det-in'} d={`M ${tx} ${786 + (i - 4) * 6} L ${tx} ${842 + (i - 4) * 6} L 2918 ${842 + (i - 4) * 6}`} color={RAIL_COLORS[i]} width={1.1} active={signals.bits[i] === 1} opacity={opAdr} />
                          <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={1.9} active={signals.bits[i] === 1} opacity={opAdr} />
                        </g>
                      );
                    })}
                    {/* Reuse NOR4 A (B1–B4=0) from Erkenner LOAD & STORE */}
                    <Wire id="adr-inc-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-inc-det-in'} d="M 2740 824 L 2898 824 L 2898 775 L 2972 775 L 2972 798 L 2978 798" color={COLORS.addr} width={1.35} active={memNorA === 1} dashed opacity={opAdr} />
                    <Wire id="adr-dec-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-dec-det-in'} d="M 2898 824 L 2972 824 L 2972 848 L 2978 848" color={COLORS.addr} width={1.35} active={memNorA === 1} dashed opacity={opAdr} />
                    <Dot x={2740} y={824} color={COLORS.addr} r={2.3} active={memNorA === 1} opacity={opAdr} />
                    <Dot x={2898} y={824} color={COLORS.addr} r={2.2} active={memNorA === 1} opacity={opAdr} />
                    <Wire id="adr-inc-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-inc-det-in'} d="M 2956 795 L 2970 795 L 2970 808 L 2978 808" color={COLORS.addr} width={1.4} active={incNorB === 1} opacity={opAdr} />
                    <Wire id="adr-dec-det-in" onPick={handlePickWire} selected={selectedWireId === 'adr-dec-det-in'} d="M 2956 851 L 2970 851 L 2970 858 L 2978 858" color={COLORS.addr} width={1.4} active={decNorB === 1} opacity={opAdr} />
                    {/* UP / DOWN highways back to ADR (2× 74HC193) left side */}
                    <Wire id="adr-up-line" onPick={handlePickWire} selected={selectedWireId === 'adr-up-line'} d="M 3020 804 L 3048 804 L 3048 1196 L 2306 1196 L 2306 203 L 2324 203" color={COLORS.addr} width={1.9} active={signals.incAdrHit === 1} halo opacity={opAdr} />
                    <Wire id="adr-down-line" onPick={handlePickWire} selected={selectedWireId === 'adr-down-line'} d="M 3020 854 L 3064 854 L 3064 1212 L 2314 1212 L 2314 221 L 2324 221" color="#0284C7" width={1.9} active={signals.decAdrHit === 1} halo opacity={opAdr} />
                    <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('adrReg'); }} className="cursor-pointer">
                      <rect x="2864" y="742" width="204" height="162" rx="10" fill="transparent" stroke="none" />
                      {!minimal && <text x="2876" y="762" fontSize="9.4" fontWeight="700" fill="#1E293B">INC / DEC ADR (0000 010x)</text>}
                      <GateSymbol type="NOR" x={2918} y={782} w={38} h={26} active={incNorB === 1} activeColor={COLORS.addr} label="NOR4" />
                      <GateSymbol type="AND" x={2978} y={790} w={42} h={28} active={signals.incAdrHit === 1} activeColor={COLORS.addr} label="UND" />
                      <text x="2999" y="828" textAnchor="middle" fontSize="6.8" fontWeight="700" fill={signals.incAdrHit === 1 ? COLORS.addr : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`INC=${signals.incAdrHit}`}</text>
                      <GateSymbol type="NOR" x={2918} y={838} w={38} h={26} active={decNorB === 1} activeColor="#0284C7" label="NOR4" />
                      <GateSymbol type="AND" x={2978} y={840} w={42} h={28} active={signals.decAdrHit === 1} activeColor="#0284C7" label="UND" />
                      <text x="2999" y="880" textAnchor="middle" fontSize="6.8" fontWeight="700" fill={signals.decAdrHit === 1 ? '#0284C7' : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`DEC=${signals.decAdrHit}`}</text>
                      {!minimal && <text x="2876" y="894" fontSize="7.2" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>0100=UP · 0101=DN (2×74HC193)</text>}
                    </g>
                    {!minimal && (
                      <text x="2680" y="1208" textAnchor="middle" fontSize="7.4" fontWeight="600" fill={COLORS.addr} style={{ fontFamily: 'var(--font-mono)', opacity: opAdr }}>
                        UP (INC ADR) &amp; DOWN (DEC ADR) → Adressregister ADR (2× 74HC193)
                      </text>
                    )}
                  </g>
                );
              })()}

              {/* 7) NEW: SHR8 (010 00 zzz) Shifter 2× 74HC157 + Erkenner + Flag-Mux-Leitungen */}
              {(() => {
                const shr8Nor = (signals.bit1 | (signals.bit2 ^ 1) | signals.bit3 | signals.bit4) === 0 ? 1 : 0;
                const opShr = groupOpacity(filter, ['alu', 'bus', 'control', 'clock']);
                return (
                  <g>
                    {/* Datenbus -> 2× 74HC157 (SHR8) */}
                    <Wire id="bus-to-shr8" onPick={handlePickWire} selected={selectedWireId === 'bus-to-shr8'} d="M 1882 50 L 1882 148" color={COLORS.alu} width={2.4} active={signals.shr8Hit === 1} opacity={opShr} />
                    <Dot x={1882} y={50} color={COLORS.alu} r={3.2} opacity={opShr} />
                    {!minimal && (
                      <text x="1888" y="114" fontSize="8.2" fontWeight="600" fill={signals.shr8Hit === 1 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)', opacity: opShr }}>
                        Bus&gt;&gt;1
                      </text>
                    )}
                    {/* SHR8-Mux LO & HI outputs -> Z (right side x=1764) */}
                    <Wire id="shr8-to-z-lo" onPick={handlePickWire} selected={selectedWireId === 'shr8-to-z-lo'} d="M 1812 185 L 1764 185" color={COLORS.alu} width={2.4} active={signals.shr8Hit === 1} halo opacity={opShr} />
                    <Wire id="shr8-to-z-hi" onPick={handlePickWire} selected={selectedWireId === 'shr8-to-z-hi'} d="M 1812 256 L 1764 256" color={COLORS.alu} width={2.4} active={signals.shr8Hit === 1} halo opacity={opShr} />
                    <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detShr8'); }} className="cursor-pointer">
                      <rect x="1812" y="148" width="140" height="140" rx="8" fill={signals.shr8Hit === 1 ? '#F5F3FF' : '#FFFFFF'} stroke={boxStroke('detShr8', signals.shr8Hit === 1 ? COLORS.alu : '#94A3B8')} strokeWidth={signals.shr8Hit === 1 ? 2.3 : boxSw('detShr8')} />
                      {!minimal && <text x="1882" y="140" textAnchor="middle" fontSize="9.4" fontWeight="700" fill="#1E293B">SHR8-Umschalter</text>}
                      <text x="1882" y="168" textAnchor="middle" fontSize="8.3" fontWeight="700" fill="#334155" style={{ fontFamily: 'var(--font-mono)' }}>2× 74HC157 (SHR8)</text>
                      <text x="1882" y="191" textAnchor="middle" fontSize="9.8" fontWeight="700" fill={signals.shr8Hit === 1 ? COLORS.alu : '#475569'} style={{ fontFamily: 'var(--font-mono)' }}>{binSpaced8(signals.shr8Val)}</text>
                      <text x="1882" y="209" textAnchor="middle" fontSize="7.4" fill="#64748B" style={{ fontFamily: 'var(--font-mono)' }}>{`0→D7..D1→D0 (${signals.shr8Val})`}</text>
                      <text x="1882" y="229" textAnchor="middle" fontSize="7.3" fontWeight="600" fill={COLORS.carry} style={{ fontFamily: 'var(--font-mono)' }}>{`Bus0 → C (${signals.shr8Carry})`}</text>
                      <text x="1882" y="245" textAnchor="middle" fontSize="7.3" fontWeight="600" fill={COLORS.zero} style={{ fontFamily: 'var(--font-mono)' }}>{`NOR8 → Z0 (${signals.shr8Zero})`}</text>
                      <text x="1882" y="274" textAnchor="middle" fontSize="8.1" fontWeight="700" fill={signals.shr8Hit === 1 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`S=${signals.shr8Hit}`}</text>
                      <text x="1818" y="182" fontSize="6.4" fontWeight="700" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>LO</text>
                      <text x="1818" y="253" fontSize="6.4" fontWeight="700" fill={COLORS.alu} style={{ fontFamily: 'var(--font-mono)' }}>HI</text>
                    </g>

                    {/* Bus0 -> C-MUX & NOR8 -> Z0-MUX (routed cleanly below Z and 157 HI) */}
                    <Wire id="shr8-bus0" onPick={handlePickWire} selected={selectedWireId === 'shr8-bus0'} d="M 1812 225 L 1784 225 L 1784 344 L 1418 344 L 1418 360 L 1408 360" color={COLORS.carry} width={1.4} dashed active={signals.shr8Hit === 1 && signals.shr8Carry === 1} opacity={opShr} />
                    <Wire id="shr8-nor8" onPick={handlePickWire} selected={selectedWireId === 'shr8-nor8'} d="M 1812 241 L 1776 241 L 1776 348 L 1538 348 L 1538 352" color={COLORS.zero} width={1.4} dashed active={signals.shr8Hit === 1 && signals.shr8Zero === 1} opacity={opShr} />

                    {/* Erkenner SHR8 (010 00 zzz) card (cleanly above RAIL_Y[0]=562) */}
                    <rect x="1812" y="396" width="150" height="106" rx="10" fill={signals.shr8Hit === 1 ? '#F5F3FF' : '#FFFFFF'} stroke={boxStroke('detShr8', signals.shr8Hit === 1 ? COLORS.alu : '#CBD5E1')} strokeWidth={boxSw('detShr8')} />
                    {[0, 1, 2, 3, 4].map((i) => {
                      const tx = 1822 + i * 10;
                      return (
                        <g key={`shr8-tap-${i}`}>
                          <Wire id="shr8-det-in" onPick={handlePickWire} selected={selectedWireId === 'shr8-det-in'} d={`M ${tx} ${RAIL_Y[i]} L ${tx} 502`} color={RAIL_COLORS[i]} width={1.3} active={signals.bits[i] === 1} opacity={opShr} />
                          <Dot x={tx} y={RAIL_Y[i]} color={RAIL_COLORS[i]} r={2.2} active={signals.bits[i] === 1} opacity={opShr} />
                        </g>
                      );
                    })}
                    {/* Select line SHR8 -> 2× 74HC157 (SHR8) + C-MUX + Z0-MUX */}
                    <Wire id="shr8-hit-out" onPick={handlePickWire} selected={selectedWireId === 'shr8-hit-out'} d="M 1882 396 L 1882 288" color={COLORS.alu} width={1.8} active={signals.shr8Hit === 1} opacity={opShr} />
                    <Wire id="shr8-hit-out" onPick={handlePickWire} selected={selectedWireId === 'shr8-hit-out'} d="M 1882 375 L 1554 375" color={COLORS.alu} width={1.35} dashed active={signals.shr8Hit === 1} opacity={opShr} />
                    <Wire id="shr8-hit-out" onPick={handlePickWire} selected={selectedWireId === 'shr8-hit-out'} d="M 1468 375 L 1408 375" color={COLORS.alu} width={1.35} dashed active={signals.shr8Hit === 1} opacity={opShr} />
                    <Dot x={1882} y={375} color={COLORS.alu} r={2.3} active={signals.shr8Hit === 1} opacity={opShr} />
                    {/* /SHR8 highway to UND6 LO, UND5 HI, UND2 FF */}
                    <Wire id="shr8-hit-out" onPick={handlePickWire} selected={selectedWireId === 'shr8-hit-out'} d="M 1962 468 L 1974 468 L 1974 1102 L 1124 1102 L 1124 902" color={COLORS.alu} width={1.5} active={signals.shr8Hit_n === 1} dashed halo opacity={opShr} />
                    <Wire id="shr8-hit-out" onPick={handlePickWire} selected={selectedWireId === 'shr8-hit-out'} d="M 1114 1102 L 1114 952" color={COLORS.alu} width={1.4} active={signals.shr8Hit_n === 1} dashed opacity={opShr} />
                    <Dot x={1124} y={1024} color={COLORS.alu} r={2.2} active={signals.shr8Hit_n === 1} opacity={opShr} />
                    <Dot x={1114} y={1102} color={COLORS.alu} r={2.2} active={signals.shr8Hit_n === 1} opacity={opShr} />
                    <g data-node="true" onClick={(e) => { e.stopPropagation(); setSelectedWireId(null); onSelect('detShr8'); }} className="cursor-pointer">
                      <rect x="1812" y="396" width="150" height="106" rx="10" fill="transparent" stroke="none" />
                      {!minimal && <text x="1822" y="414" fontSize="9.2" fontWeight="700" fill="#1E293B">Erkenner SHR8 (01000)</text>}
                      <GateSymbol type="NOR" x={1826} y={426} w={38} h={28} active={shr8Nor === 1} activeColor={COLORS.alu} label="NOR4" />
                      <GateSymbol type="NAND" x={1884} y={426} w={42} h={28} active={signals.shr8Hit_n === 1} activeColor={COLORS.alu} label="NAND" />
                      <Wire id="shr8-det-in" onPick={handlePickWire} selected={selectedWireId === 'shr8-det-in'} d="M 1864 440 L 1884 440" color={COLORS.alu} width={1.5} active={shr8Nor === 1} opacity={opShr} />
                      <text x="1905" y="472" textAnchor="middle" fontSize="8" fontWeight="700" fill={signals.shr8Hit === 1 ? COLORS.alu : '#64748B'} style={{ fontFamily: 'var(--font-mono)' }}>{`/SHR8=${signals.shr8Hit_n}`}</text>
                      {!minimal && <text x="1822" y="490" fontSize="7.1" fill="#475569" style={{ fontFamily: 'var(--font-mono)' }}>010 00 zzz · → G1, Z, Flags</text>}
                    </g>
                  </g>
                );
              })()}
            </g>
          );
        })()}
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
