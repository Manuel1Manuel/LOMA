import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { PARTS_COPY_TEXT, PARTS_LIST } from '../cpu/data.ts';
import { ALU_OP_DESCRIPTIONS, ALU_OP_NAMES } from '../cpu/types.ts';
import { toBin } from '../cpu/engine.ts';

const OPCODE_ROWS = [
  {
    pattern: 'xxx 1 1 zzz',
    mnemonic: 'MOV Ziel, Quelle',
    ei: '1',
    eo: '1',
    what: 'Kopiert Register zzz über den Datenbus in Register xxx. (Bei xxx = zzz passiert nichts — NOP.)',
  },
  {
    pattern: 'xxx 1 0 000',
    mnemonic: 'GETZ Ziel (Z → Reg)',
    ei: '1',
    eo: '0',
    what: 'Erkenner xxx1 0000 zieht /OE von Z auf Low. Z legt seinen 8-Bit-Wert auf den Bus; Register xxx speichert.',
  },
  {
    pattern: '11x 0 0 xxx',
    mnemonic: 'KONST n → Z[3:0]',
    ei: '0',
    eo: '0',
    what: 'Schaltet 74HC157 auf B (Bit 3, 6, 7, 8 = 0..15). Schreibt ins untere Nibble von Z; oberes Nibble & Flags unverändert.',
  },
  {
    pattern: '10x 0 0 xxx',
    mnemonic: 'KONSTH n → Z[7:4]',
    ei: '0',
    eo: '0',
    what: 'Schreibt Bit 3, 6, 7, 8 (0..15) direkt ins obere Nibble D4–D7 von Z (n×16); unteres Nibble & Flags unverändert.',
  },
  {
    pattern: '000 0 1 zzz',
    mnemonic: 'ALU Quelle',
    ei: '0',
    eo: '1',
    what: 'Register zzz liegt auf dem Bus. ALU rechnet A (Op aus G) Bus. Z, Carry-FF und Zero-FF speichern bei Flanke.',
  },
  {
    pattern: '001 0 1 zzz',
    mnemonic: 'ZHI Quelle',
    ei: '0',
    eo: '1',
    what: 'Register zzz liegt auf dem Bus. Der zweite Umschalter (74HC157 HI) schreibt die unteren 4 Bit vom Bus in die oberen 4 Bit von Z; untere Hälfte von Z & Flags unverändert.',
  },
  {
    pattern: '010 0 0 zzz',
    mnemonic: 'SHR8 Quelle',
    ei: '0',
    eo: '0*',
    what: 'Schiebt alle 8 Bit von Register zzz um 1 nach rechts in Z (0 → D7..D1 → D0). Bit 0 → Carry-FF, NOR8(Ergebnis) → Zero-FF. *OR(B5, SHR8) aktiviert Output-Decoder.',
  },
  {
    pattern: '010 0 1 zzz',
    mnemonic: 'ZHH Quelle',
    ei: '0',
    eo: '1',
    what: 'Kopiert die oberen 4 Bit von Register zzz in die oberen 4 Bit von Z; untere Hälfte von Z & Flags unverändert.',
  },
  {
    pattern: '011 0 1 zzz',
    mnemonic: 'ZLH Quelle',
    ei: '0',
    eo: '1',
    what: 'Kopiert die oberen 4 Bit von Register zzz direkt in die unteren 4 Bit von Z; obere Hälfte von Z & Flags unverändert.',
  },
  {
    pattern: '100 0 1 zzz',
    mnemonic: 'ZLL Quelle',
    ei: '0',
    eo: '1',
    what: 'Kopiert die unteren 4 Bit von Register zzz direkt in die unteren 4 Bit von Z; obere Hälfte von Z & Flags unverändert.',
  },
  {
    pattern: '101 0 1 zzz',
    mnemonic: 'OUT Quelle',
    ei: '0',
    eo: '1',
    what: 'Kopiert Register zzz (8 Bit) in das Ausgaberegister an den 8 Leuchten.',
  },
  {
    pattern: '110 0 1 zzz',
    mnemonic: 'ZALL Quelle',
    ei: '0',
    eo: '1',
    what: 'Kopiert alle 8 Bit von Register zzz ins Zwischenregister Z (Bus[7:4] → Z[7:4], Bus[3:0] → Z[3:0]). Flags & Quelle unverändert.',
  },
  {
    pattern: '111 0 1 zzz',
    mnemonic: 'ADR Quelle',
    ei: '0',
    eo: '1',
    what: 'Lädt alle 8 Bit von Register zzz ins Adressregister ADR (2× 74HC193). Z, Flags & Quelle unverändert.',
  },
  {
    pattern: '000 0 0 001',
    mnemonic: 'HALT',
    ei: '0',
    eo: '0',
    what: 'Sperrt den Takt. Der Zähler bleibt stehen, bis die Weiter-Taste gedrückt wird (im Simulator: PC=0).',
  },
  {
    pattern: '000 0 0 010',
    mnemonic: 'LOAD (2 Takte)',
    ei: '0',
    eo: '0',
    what: 'Takt 1: FF L = 1, PC+1. Takt 2: RAM-Adresse aus ADR, Befehlsleitungen gesperrt, PC wartet, RAM[ADR] → 74HC244 → Z (8 Bit). Flags unverändert.',
  },
  {
    pattern: '000 0 0 011',
    mnemonic: 'STORE (2 Takte)',
    ei: '0',
    eo: '0',
    what: 'Takt 1: FF S = 1, PC+1. Takt 2: ADR auf RAM, Befehlsleitungen gesperrt, PC wartet, Z → Bus → 74HC244 → RAM[ADR] (/WE nur in 2. Takthälfte auf 0). Flags unverändert.',
  },
  {
    pattern: '000 0 0 100',
    mnemonic: 'INC ADR',
    ei: '0',
    eo: '0',
    what: 'Erhöht ADR (2× 74HC193) direkt um +1 (Überlauf 255 → 0). Register, Z & Flags unverändert.',
  },
  {
    pattern: '000 0 0 101',
    mnemonic: 'DEC ADR',
    ei: '0',
    eo: '0',
    what: 'Verringert ADR (2× 74HC193) direkt um −1 (Unterlauf 0 → 255). Register, Z & Flags unverändert.',
  },
  {
    pattern: '001 000 00',
    mnemonic: 'JNZ next (2 Byte)',
    ei: '0',
    eo: '0',
    what: 'Springt zur reinen 8-Bit-Adresse im nächsten Byte, wenn Zero-FF = 0 (über /Q an 74HC151 D0).',
  },
  {
    pattern: '001 000 01',
    mnemonic: 'JZ next (2 Byte)',
    ei: '0',
    eo: '0',
    what: 'Springt zur reinen 8-Bit-Adresse im nächsten Byte, wenn Zero-FF = 1 (sonst wird das Adress-Byte übersprungen).',
  },
  {
    pattern: '001 000 10',
    mnemonic: 'JC next (2 Byte)',
    ei: '0',
    eo: '0',
    what: 'Springt zur reinen 8-Bit-Adresse im nächsten Byte, wenn Carry-FF = 1 (sonst wird das Adress-Byte übersprungen).',
  },
  {
    pattern: '001 000 11',
    mnemonic: 'JMP next (2 Byte)',
    ei: '0',
    eo: '0',
    what: 'Springt immer zur reinen 8-Bit-Adresse im nächsten Byte (nächstes Byte wird nicht als Befehl erkannt).',
  },
  {
    pattern: '001 001 00',
    mnemonic: 'JMP H (1 Byte)',
    ei: '0',
    eo: '0',
    what: 'Sonder-Sprung: Legt Register H direkt auf den Bus und springt an diese 8-Bit-Adresse.',
  },
  {
    pattern: '001 001 01',
    mnemonic: 'JNC next (2 Byte)',
    ei: '0',
    eo: '0',
    what: 'Springt zur reinen 8-Bit-Adresse im nächsten Byte, wenn Carry-FF = 0 (über /Q an 74HC151 D5).',
  },
];

export function OpcodesAndPartsView() {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(PARTS_COPY_TEXT).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-12">
      {/* Bit layout header */}
      <section>
        <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Befehlsformat (8 Bit)
        </h2>
        <p className="text-[15px] text-slate-600 mt-2 max-w-[70ch]">
          Jeder Befehl ist genau ein Byte lang (1 Taktflanke pro Befehl). Quelle, Ziel und Enable-Leitungen sitzen immer an derselben Position.
        </p>

        <div className="mt-6 grid grid-cols-8 gap-1.5 font-mono text-center">
          {[
            { bit: 'Bit 1', sub: 'Input / S2', cls: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
            { bit: 'Bit 2', sub: 'Input / S1', cls: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
            { bit: 'Bit 3', sub: 'In / S0 / C8', cls: 'bg-indigo-50 border-indigo-200 text-indigo-900' },
            { bit: 'Bit 4', sub: 'EI', cls: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
            { bit: 'Bit 5', sub: 'EO', cls: 'bg-amber-50 border-amber-200 text-amber-900' },
            { bit: 'Bit 6', sub: 'Out / C4', cls: 'bg-rose-50 border-rose-200 text-rose-900' },
            { bit: 'Bit 7', sub: 'Out / C2', cls: 'bg-rose-50 border-rose-200 text-rose-900' },
            { bit: 'Bit 8', sub: 'Out / C1', cls: 'bg-rose-50 border-rose-200 text-rose-900' },
          ].map((col) => (
            <div key={col.bit} className={`border rounded-lg py-2.5 px-1 ${col.cls}`}>
              <div className="text-xs font-semibold">{col.bit}</div>
              <div className="text-[10px] opacity-80 mt-0.5 truncate">{col.sub}</div>
            </div>
          ))}
        </div>

        <div className="mt-6 bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[680px]">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-600">
              <tr>
                <th className="py-3 px-4 font-semibold">Bitmuster (1–8)</th>
                <th className="py-3 px-4 font-semibold">Befehl</th>
                <th className="py-3 px-3 font-semibold text-center">EI</th>
                <th className="py-3 px-3 font-semibold text-center">EO</th>
                <th className="py-3 px-4 font-semibold">Wirkung im Schaltplan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {OPCODE_ROWS.map((row) => (
                <tr key={row.pattern} className="hover:bg-slate-50/60">
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                    {row.pattern}
                  </td>
                  <td className="py-3 px-4 font-mono text-teal-800 whitespace-nowrap">
                    {row.mnemonic}
                  </td>
                  <td className="py-3 px-3 font-mono text-center tabular-nums text-emerald-800">
                    {row.ei}
                  </td>
                  <td className="py-3 px-3 font-mono text-center tabular-nums text-amber-800">
                    {row.eo}
                  </td>
                  <td className="py-3 px-4 text-slate-700 leading-relaxed">
                    {row.what}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ALU Operations (stored in Register G) */}
      <section>
        <h3 className="text-xl font-semibold text-slate-900">
          ALU-Operationen (aus Register G, untere 3 Bit)
        </h3>
        <div className="mt-4 bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-semibold">G (Bit 2–0)</th>
                <th className="py-2.5 px-4 font-semibold">Name</th>
                <th className="py-2.5 px-4 font-semibold">Berechnung</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ALU_OP_NAMES.map((op, i) => (
                <tr key={op}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-violet-800 font-semibold">
                    {toBin(i, 3)} ({i})
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-900">{op}</td>
                  <td className="py-2.5 px-4 text-slate-700">{ALU_OP_DESCRIPTIONS[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Parts list */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h3 className="text-xl font-semibold text-slate-900">
              Stückliste für diesen Schaltplan
            </h3>
            <p className="text-sm text-slate-600 mt-1">
              Alle DIP-ICs (2,54-mm-Raster) für das Breadboard.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Liste kopiert' : 'Als Text kopieren'}
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Bauteil</th>
                <th className="py-2.5 px-4 font-semibold">Anzahl</th>
                <th className="py-2.5 px-4 font-semibold">Aufgabe im Aufbau</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PARTS_LIST.map((item) => (
                <tr key={item.name}>
                  <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                    {item.name}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {item.qty}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{item.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
