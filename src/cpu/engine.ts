import {
  ALU_OP_NAMES,
  type Bit,
  type CpuState,
  type EvaluatedSignals,
  REGISTER_NAMES,
  type RegisterName,
} from './types.ts';

export function toBin(value: number, width: number): string {
  return (value >>> 0).toString(2).padStart(width, '0').slice(-width);
}

export function formatByte(value: number): string {
  const b = toBin(value & 0xff, 8);
  return `${b.slice(0, 4)} ${b.slice(4)}`;
}

export function formatHex(value: number, width = 2): string {
  return '0x' + (value >>> 0).toString(16).toUpperCase().padStart(width, '0');
}

export function computeAlu(
  a4: number,
  b4: number,
  op: number,
  cin: Bit
): { result: number; cout: Bit } {
  const a = a4 & 0x0f;
  const b = b4 & 0x0f;
  switch (op & 0x07) {
    case 0: {
      // ADD mit Carry
      const sum = a + b + cin;
      return { result: sum & 0x0f, cout: sum > 15 ? 1 : 0 };
    }
    case 1: {
      // SUB: A + (~B) + 1 (Cout=1 means kein Borrow / A >= B)
      const diff = a + ((~b) & 0x0f) + 1;
      return { result: diff & 0x0f, cout: diff > 15 ? 1 : 0 };
    }
    case 2: {
      // ADDN ohne Carry
      const sum = a + b;
      return { result: sum & 0x0f, cout: sum > 15 ? 1 : 0 };
    }
    case 3: {
      // SUBC: A + (~B) + Cin
      const diff = a + ((~b) & 0x0f) + cin;
      return { result: diff & 0x0f, cout: diff > 15 ? 1 : 0 };
    }
    case 4:
      return { result: a & b, cout: 0 };
    case 5:
      return { result: a | b, cout: 0 };
    case 6:
      return { result: a ^ b, cout: 0 };
    case 7:
      return { result: (a >> 1) & 0x0f, cout: (a & 1) as Bit };
    default:
      return { result: 0, cout: 0 };
  }
}

export function createInitialRam(): number[] {
  const ram = new Array<number>(256).fill(0);
  // Default loaded program demonstrating MOV, KONST, Z->Reg, ALU, and 2-byte JMP next
  ram[0] = 0b11111001; // MOV H, B
  ram[1] = 0b11000101; // KONST 5 -> Z[3:0]
  ram[2] = 0b01010000; // Z -> C
  ram[3] = 0b00001001; // ALU B
  ram[4] = 0b00110000; // Z -> D
  ram[5] = 0b00100011; // JMP next (2-Byte)
  ram[6] = 0b00000101; // ADDR 5 (raw 8-bit target address, NOT an instruction!)
  return ram;
}

export function createInitialCpuState(): CpuState {
  const ram = createInitialRam();
  return {
    pc: 0,
    regs: [3, 5, 0, 0, 0, 0, 0, 0], // A=3, B=5, G=0 (ADD) so user can test both MOV H,B and ALU right away
    zReg: 0,
    outReg: 0,
    carryFlag: 0,
    zeroFlag: 0,
    clock: 0,
    fetchAddr: 0,
    pendingJump: 0,
    ram,
    manualByte: null,
    tickCount: 0,
  };
}

export function decodeMnemonic(
  byte: number,
  gReg = 0
): {
  mnemonic: string;
  category: EvaluatedSignals['category'];
  summary: string;
} {
  const b = byte & 0xff;
  const bit1 = ((b >> 7) & 1) as Bit;
  const bit2 = ((b >> 6) & 1) as Bit;
  const bit3 = ((b >> 5) & 1) as Bit;
  const bit4 = ((b >> 4) & 1) as Bit;
  const bit5 = ((b >> 3) & 1) as Bit;
  const bit6 = ((b >> 2) & 1) as Bit;
  const bit7 = ((b >> 1) & 1) as Bit;
  const bit8 = ((b >> 0) & 1) as Bit;

  const xxx = (bit1 << 2) | (bit2 << 1) | bit3;
  const zzz = (bit6 << 2) | (bit7 << 1) | bit8;
  const dstName = REGISTER_NAMES[xxx];
  const srcName = REGISTER_NAMES[zzz];

  // MOV: xxx 1 1 zzz
  if (bit4 === 1 && bit5 === 1) {
    if (xxx === zzz) {
      return {
        mnemonic: `MOV ${dstName}, ${srcName}`,
        category: 'MOV',
        summary: `Kopiert ${srcName} nach ${dstName} (beide identisch — praktisch NOP).`,
      };
    }
    return {
      mnemonic: `MOV ${dstName}, ${srcName}`,
      category: 'MOV',
      summary: `Output-Decoder legt Register ${srcName} auf den Datenbus; Input-Decoder speichert bei Flanke in ${dstName}.`,
    };
  }

  // Z -> Reg: xxx 1 0 000
  if (bit4 === 1 && bit5 === 0 && zzz === 0) {
    return {
      mnemonic: `Z → ${dstName}`,
      category: 'Z2REG',
      summary: `Erkenner xxx1 0000 zieht /OE von Z auf Low. Z legt seinen Wert auf den Bus; ${dstName} speichert bei Flanke.`,
    };
  }

  // Konstante in Z (Low-Nibble): 11x 0 0 xxx
  if (bit1 === 1 && bit2 === 1 && bit4 === 0 && bit5 === 0) {
    const val = (bit3 << 3) | zzz;
    return {
      mnemonic: `KONST ${val} → Z[3:0]`,
      category: 'CONST',
      summary: `Erkenner 11x00xxx schaltet 74HC157 auf B (${toBin(val, 4)}). Schreibt in das untere Nibble Z[3:0]; Z[7:4] und Flags bleiben unverändert.`,
    };
  }

  // Konstante in Z (High-Nibble): 10x 0 0 xxx
  if (bit1 === 1 && bit2 === 0 && bit4 === 0 && bit5 === 0) {
    const val = (bit3 << 3) | zzz;
    return {
      mnemonic: `KONSTH ${val} → Z[7:4]`,
      category: 'CONST',
      summary: `Erkenner 10x00xxx taktet das obere Nibble Z[7:4] mit ${toBin(val, 4)} (${val}×16 = ${val << 4}). Z[3:0] und Flags bleiben unverändert.`,
    };
  }

  // ALU: 000 0 1 zzz
  if (bit1 === 0 && bit2 === 0 && bit3 === 0 && bit4 === 0 && bit5 === 1) {
    const opName = ALU_OP_NAMES[gReg & 7];
    return {
      mnemonic: `ALU (${opName}) ${srcName}`,
      category: 'ALU',
      summary: `Register ${srcName} geht auf den Bus. ALU rechnet A ${opName} Bus (Operation aus G=${gReg & 7}); Z, Carry und Zero speichern bei Flanke.`,
    };
  }

  // Untere 4 Bit von Register -> obere 4 Bit von Z: 001 0 1 zzz
  if (bit1 === 0 && bit2 === 0 && bit3 === 1 && bit4 === 0 && bit5 === 1) {
    return {
      mnemonic: `ZHI ${srcName}`,
      category: 'ZHI',
      summary: `Register ${srcName} geht auf den Bus. Der zweite Umschalter (74HC157 HI) schreibt die unteren 4 Bit vom Bus in die oberen 4 Bit von Z; untere Hälfte von Z und Flags bleiben unverändert.`,
    };
  }

  // Register direkt -> untere 4 Bit von Z: 011 0 1 zzz (obere) / 100 0 1 zzz (untere)
  if (bit4 === 0 && bit5 === 1 && ((xxx === 3) || (xxx === 4))) {
    const high = xxx === 3;
    return {
      mnemonic: `${high ? 'ZLH' : 'ZLL'} ${srcName}`,
      category: 'ZHI',
      summary: `Kopiert die ${high ? 'oberen' : 'unteren'} 4 Bit von ${srcName} direkt in Z[3:0]. Z[7:4] und Flags bleiben unverändert.`,
    };
  }

  // Ausgabe: 101 0 1 zzz
  if (bit1 === 1 && bit2 === 0 && bit3 === 1 && bit4 === 0 && bit5 === 1) {
    return { mnemonic: `OUT ${srcName}`, category: 'OUT', summary: `Kopiert ${srcName} in das Ausgaberegister an den Leuchten.` };
  }
  // Anhalten: 0000 0001
  if (b === 0b00000001) {
    return { mnemonic: 'HALT', category: 'HALT', summary: 'Der Takt wird gesperrt, der Zähler bleibt stehen.' };
  }

  // Obere 4 Bit von Register -> obere 4 Bit von Z: 010 0 1 zzz
  if (bit1 === 0 && bit2 === 1 && bit3 === 0 && bit4 === 0 && bit5 === 1) {
    return {
      mnemonic: `ZHH ${srcName}`,
      category: 'ZHI',
      summary: `Kopiert die oberen 4 Bit von ${srcName} in die oberen 4 Bit von Z. Z[3:0] und Flags bleiben unverändert.`,
    };
  }

  // Jump Next (2-Byte): 001 000 xx
  if (bit1 === 0 && bit2 === 0 && bit3 === 1 && bit4 === 0 && bit5 === 0 && bit6 === 0) {
    const cond = (bit7 << 1) | bit8;
    if (cond === 1) {
      return {
        mnemonic: 'JZ next',
        category: 'JZ',
        summary: '2-Byte-Befehl: Wenn Zero-FF = 1, springt der PC auf das nächste Byte (reine 8-Bit-Adresse). Sonst wird das nächste Byte übersprungen.',
      };
    }
    if (cond === 2) {
      return {
        mnemonic: 'JC next',
        category: 'JC',
        summary: '2-Byte-Befehl: Wenn Carry-FF = 1, springt der PC auf das nächste Byte (reine 8-Bit-Adresse). Sonst wird das nächste Byte übersprungen.',
      };
    }
    if (cond === 3) {
      return {
        mnemonic: 'JMP next',
        category: 'JMP',
        summary: '2-Byte-Befehl: Springt immer auf die reine 8-Bit-Adresse im nächsten Byte (PC+1 wird nicht als Befehl ausgeführt).',
      };
    }
    return {
      mnemonic: 'NOP (JMP? 00)',
      category: 'NOP',
      summary: 'Sprung-Code 001 000 00 ist frei. Zähler zählt normal um 1 weiter.',
    };
  }

  // Jump H (1-Byte): 001 001 00
  if (b === 0b00100100) {
    return {
      mnemonic: 'JMP H',
      category: 'JMP',
      summary: 'Sonder-Sprung (001 00100): Legt Register H direkt auf den Bus und springt an diese 8-Bit-Adresse.',
    };
  }

  return {
    mnemonic: `NOP (${formatByte(b)})`,
    category: 'NOP',
    summary: `Keine aktive Schreib-, ALU- oder Sprungfunktion. Der Zähler zählt bei der Flanke normal um 1 weiter.`,
  };
}

export function evaluateSignals(state: CpuState): EvaluatedSignals {
  const instruction =
    state.manualByte !== null
      ? state.manualByte & 0xff
      : (state.ram[state.pc & 0xff] ?? 0) & 0xff;

  const isAddrByte = state.fetchAddr === 1;
  // Hardware model: 2x 74HC08 (8x AND with /A = NOT fetchAddr) pull the instruction bus
  // to 0000 0000 (NOP) during the raw 8-bit jump address byte, while raw `instruction`
  // bypasses the AND bank straight into the PC target address (D0-D7).
  const cmdByte = isAddrByte ? 0 : instruction;

  const bit1 = ((cmdByte >> 7) & 1) as Bit;
  const bit2 = ((cmdByte >> 6) & 1) as Bit;
  const bit3 = ((cmdByte >> 5) & 1) as Bit;
  const bit4 = ((cmdByte >> 4) & 1) as Bit;
  const bit5 = ((cmdByte >> 3) & 1) as Bit;
  const bit6 = ((cmdByte >> 2) & 1) as Bit;
  const bit7 = ((cmdByte >> 1) & 1) as Bit;
  const bit8 = ((cmdByte >> 0) & 1) as Bit;
  const bits: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit] = [
    bit1,
    bit2,
    bit3,
    bit4,
    bit5,
    bit6,
    bit7,
    bit8,
  ];

  const inIdx = (bit1 << 2) | (bit2 << 1) | bit3;
  const outIdx = (bit6 << 2) | (bit7 << 1) | bit8;

  // Input-Decoder 74HC138 (G1=bit4, /G2A=clock, /G2B=GND — automatically OFF when cmdByte=0!)
  const inDecEnabled = bit4 === 1 && state.clock === 0;
  const inDecTargetIdx = bit4 === 1 ? inIdx : null;
  const inDecY: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit] = [1, 1, 1, 1, 1, 1, 1, 1];
  if (inDecEnabled) {
    inDecY[inIdx] = 0;
  }

  // Output-Decoder 74HC138 (G1=bit5, /G2=GND — automatically OFF when cmdByte=0!)
  const outDecEnabled = bit5 === 1;
  const outDecTargetIdx = bit5 === 1 ? outIdx : null;
  const outDecY: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit] = [1, 1, 1, 1, 1, 1, 1, 1];
  if (outDecEnabled) {
    outDecY[outIdx] = 0;
  }

  // Erkenner Z auf Bus (xxx 1 0000) — pure Boolean logic on gated command bus
  const nor5678: Bit = (bit5 | bit6 | bit7 | bit8) === 0 ? 1 : 0;
  const zOe_n: Bit = (nor5678 & bit4) === 1 ? 0 : 1;

  // Erkenner ALU (00001 zzz) — pure Boolean logic on gated command bus
  const nor1234: Bit = (bit1 | bit2 | bit3 | bit4) === 0 ? 1 : 0;
  const aluHit_n: Bit = (nor1234 & bit5) === 1 ? 0 : 1;

  // Erkenner Konstante Low (11x00xxx) & High (10x00xxx) & Bus[3:0]->Z[7:4] (00101zzz)
  const nor45: Bit = (bit4 | bit5) === 0 ? 1 : 0;
  const notBit2: Bit = bit2 === 0 ? 1 : 0;
  const constHit_n: Bit = (bit1 & bit2 & nor45) === 1 ? 0 : 1;
  const constHiHit_n: Bit = (bit1 & notBit2 & nor45) === 1 ? 0 : 1;
  const zHiBusHit_n: Bit =
    bit1 === 0 && bit2 === 0 && bit3 === 1 && bit4 === 0 && bit5 === 1 ? 0 : 1;
  const selHiS: Bit = bit1 === 0 && bit2 === 1 && bit4 === 0 && bit5 === 1 ? 1 : 0;
  const zlhHit_n: Bit = selHiS === 1 && bit3 === 1 ? 0 : 1;
  const zllHit_n: Bit =
    bit1 === 1 && bit2 === 0 && bit3 === 0 && bit4 === 0 && bit5 === 1 ? 0 : 1;
  const muxDirS: Bit = (zlhHit_n & zllHit_n) === 1 ? 0 : 1;
  const outNor: Bit = ((bit1 ^ 1) | bit2 | (bit3 ^ 1) | bit4) === 0 ? 1 : 0;
  const outHit_n: Bit = (outNor & bit5) === 1 ? 0 : 1;
  const haltNorA: Bit = (bit1 | bit2 | bit3 | bit4) === 0 ? 1 : 0;
  const haltNorB: Bit = (bit5 | bit6 | bit7 | (bit8 ^ 1)) === 0 ? 1 : 0;
  const haltHit: Bit = (haltNorA & haltNorB) as Bit;
  const zhhHit_n: Bit =
    bit1 === 0 && bit2 === 1 && bit3 === 0 && bit4 === 0 && bit5 === 1 ? 0 : 1;
  const muxS: Bit = constHit_n === 0 ? 1 : 0;
  const muxHiS: Bit = constHiHit_n === 0 ? 1 : 0;

  // Jump logic (001 000 xx = Jump Next 2-Byte, 001 001 00 = JMP H)
  const isJmpPrefix = bit1 === 0 && bit2 === 0 && bit3 === 1 && bit4 === 0 && bit5 === 0;
  const jmpPrefix_n: Bit = isJmpPrefix ? 0 : 1;
  const jmpCondSel = (bit7 << 1) | bit8;
  const jmpCondInputs: [Bit, Bit, Bit, Bit] = [
    0, // D0 (00): frei
    state.zeroFlag, // D1 (01): JZ
    state.carryFlag, // D2 (10): JC
    1, // D3 (11): JMP next (immer)
  ];
  const jmpCondY: Bit = jmpCondInputs[jmpCondSel];
  const jmpNextHit_n: Bit = isJmpPrefix && bit6 === 0 && jmpCondSel !== 0 ? 0 : 1;
  const jmpHHit_n: Bit = isJmpPrefix && bit6 === 1 && bit7 === 0 && bit8 === 0 ? 0 : 1;

  // Bus resolution
  let busDriven = false;
  let busSource = 'Hi-Z (niemand)';
  let busValue = 0;

  if (isAddrByte) {
    // Raw 8-bit jump target byte from RAM feeds PC directly (NOT an instruction!)
    busDriven = true;
    busSource = 'RAM (8-Bit-Adresse)';
    busValue = instruction & 0xff;
  } else if (jmpHHit_n === 0) {
    busDriven = true;
    busSource = 'Reg H (JMP H)';
    busValue = state.regs[7] & 0xff;
  } else if (outDecEnabled && zOe_n === 1) {
    busDriven = true;
    busSource = `Reg ${REGISTER_NAMES[outIdx]}`;
    busValue = state.regs[outIdx] & 0xff;
  } else if (zOe_n === 0 && !outDecEnabled) {
    busDriven = true;
    busSource = 'Z';
    busValue = state.zReg & 0xff;
  } else if (outDecEnabled && zOe_n === 0) {
    busDriven = true;
    busSource = 'Konflikt!';
    busValue = 0;
  }

  // ALU (always computes continuously!)
  const aluA = state.regs[0] & 0x0f;
  // Umschalter vor ALU-Eingang B: bei ZHH/ZLH obere, sonst untere 4 Bus-Bits
  const aluB = ((busDriven ? busValue : 0) >> (selHiS === 1 ? 4 : 0)) & 0x0f;
  const aluOp = state.regs[6] & 0x07;
  const aluCin = state.carryFlag;
  const { result: aluResult, cout: aluCout } = computeAlu(aluA, aluB, aluOp, aluCin);
  const aluZeroNow: Bit = aluResult === 0 ? 1 : 0;

  // 74HC157 Mux LO (before Z[3:0]) & 74HC157 Mux HI (before Z[7:4])
  const constVal = (bit3 << 3) | (bit6 << 2) | (bit7 << 1) | bit8;
  const muxOut = muxS === 1 ? constVal : muxDirS === 1 ? aluB : aluResult;
  const muxHiOut = muxHiS === 1 ? constVal : aluB;

  // Clock gating logic (OR with clock -> blocked during address byte!)
  const zClkEnable_n: Bit = (aluHit_n & constHit_n & zlhHit_n & zllHit_n) as Bit;
  const zHiClkEnable_n: Bit = (constHiHit_n & zHiBusHit_n & zhhHit_n) as Bit;
  const clkZ: Bit = (state.clock | zClkEnable_n) as Bit;
  const clkZHi: Bit = (state.clock | zHiClkEnable_n) as Bit;
  const clkFlags: Bit = (state.clock | aluHit_n) as Bit;

  // PC /LOAD is active Low for JMP H (1-cycle) OR address-byte phase when pendingJump=1
  const pcLoad_n: Bit = jmpHHit_n === 0 || (isAddrByte && state.pendingJump === 1) ? 0 : 1;

  const decoded = isAddrByte
    ? {
        mnemonic: `ADDR ${instruction} (${state.pendingJump === 1 ? 'Sprung!' : 'überspr.'})`,
        category: 'ADDR' as const,
        summary:
          state.pendingJump === 1
            ? `Reine 8-Bit-Sprungadresse (${formatByte(instruction)} = ${instruction}). Wird nicht als Befehl ausgeführt — PC springt bei Flanke nach ${instruction}.`
            : `Reine 8-Bit-Sprungadresse (${formatByte(instruction)} = ${instruction}). Sprungbedingung war 0 — wird als Datenbyte übersprungen.`,
      }
    : decodeMnemonic(instruction, state.regs[6]);

  return {
    instruction,
    bits,
    bit1,
    bit2,
    bit3,
    bit4,
    bit5,
    bit6,
    bit7,
    bit8,
    inIdx,
    outIdx,
    inDecEnabled,
    inDecTargetIdx,
    inDecY,
    outDecEnabled,
    outDecTargetIdx,
    outDecY,
    busDriven,
    busSource,
    busValue,
    aluA,
    aluB,
    aluOp,
    aluCin,
    aluResult,
    aluCout,
    aluZeroNow,
    nor5678,
    zOe_n,
    nor1234,
    aluHit_n,
    nor45,
    notBit2,
    constHit_n,
    constHiHit_n,
    zHiBusHit_n,
    zhhHit_n,
    outHit_n,
    haltHit,
    selHiS,
    zlhHit_n,
    zllHit_n,
    muxDirS,
    muxS,
    muxHiS,
    constVal,
    muxOut,
    muxHiOut,
    zClkEnable_n,
    zHiClkEnable_n,
    clkZ,
    clkZHi,
    clkFlags,
    isAddrByte,
    jmpPrefix_n,
    jmpNextHit_n,
    jmpHHit_n,
    jmpCondSel,
    jmpCondInputs,
    jmpCondY,
    pcLoad_n,
    mnemonic: decoded.mnemonic,
    category: decoded.category,
    summary: decoded.summary,
  };
}

export function stepRisingEdge(state: CpuState, weiterPressed = false): {
  nextState: CpuState;
  beforeEdge: string;
  onEdge: string;
  signalsBefore: EvaluatedSignals;
} {
  // Always evaluate as if in Low phase right before the rising edge (0 -> 1)
  const preState: CpuState = { ...state, clock: 0 };
  const sig = evaluateSignals(preState);

  // HALT: keine Flanke erreicht den Rechner (CLK bleibt High)
  if ((sig.haltHit & (weiterPressed ? 0 : 1)) === 1) {
    return {
      nextState: { ...state, clock: 1 },
      beforeEdge: 'HALT',
      onEdge: 'Angehalten: Zähler bleibt stehen',
      signalsBefore: sig,
    };
  }

  const nextRegs = [...state.regs] as CpuState['regs'];
  let nextZ = state.zReg;
  let nextCarry = state.carryFlag;
  let nextZero = state.zeroFlag;
  let nextPc = state.pc;
  let nextFetchAddr: Bit = 0;
  let nextPendingJump: Bit = 0;

  const beforeParts: string[] = [];
  const edgeParts: string[] = [];

  if (sig.isAddrByte) {
    // Raw 8-bit address phase: NEVER decode or modify registers/Z/flags!
    const targetAddr = sig.instruction & 0xff;
    beforeParts.push(`Adress-Phase: ${formatByte(targetAddr)} (${targetAddr})`);
    if (state.pendingJump === 1) {
      beforeParts.push('/LOAD=0 (Bedingung war 1)');
      nextPc = targetAddr;
      edgeParts.push(`PC ← ${nextPc} (Sprung)`);
    } else {
      beforeParts.push('Bedingung war 0 → Byte überspringen');
      nextPc = (state.pc + 1) & 0xff;
      edgeParts.push(`PC → ${nextPc} (Adress-Byte überspr.)`);
    }
    return {
      nextState: {
        ...state,
        pc: nextPc,
        regs: nextRegs,
        zReg: nextZ,
        carryFlag: nextCarry,
        zeroFlag: nextZero,
        clock: 1,
        fetchAddr: 0,
        pendingJump: 0,
        manualByte: null,
        tickCount: state.tickCount + 1,
      },
      beforeEdge: beforeParts.join(' · '),
      onEdge: edgeParts.join(' · '),
      signalsBefore: sig,
    };
  }

  if (sig.busDriven) {
    beforeParts.push(`Bus = ${sig.busValue} (von ${sig.busSource})`);
  } else {
    beforeParts.push('Bus = Hi-Z');
  }

  // Register write via Input-Decoder rising edge
  if (sig.inDecTargetIdx !== null) {
    const targetName = REGISTER_NAMES[sig.inDecTargetIdx];
    beforeParts.push(`EI=1 → ${targetName} bereit`);
    nextRegs[sig.inDecTargetIdx] = sig.busValue & 0xff;
    edgeParts.push(`${targetName} ← ${sig.busValue}`);
  }

  let nextOut = state.outReg;
  if (sig.outHit_n === 0) {
    nextOut = sig.busValue & 0xff;
    edgeParts.push(`Ausgabe ← ${nextOut}`);
  }

  // Z[3:0] register write via CLK Z_LO rising edge (ALU or KONST 11x00xxx)
  if (sig.zClkEnable_n === 0) {
    const srcDesc =
      sig.muxS === 1
        ? `Konstante LO ${sig.constVal}`
        : sig.muxDirS === 1
        ? `Bus[${sig.selHiS === 1 ? '7:4' : '3:0'}] direkt von ${sig.busSource}`
        : `ALU ${ALU_OP_NAMES[sig.aluOp]} (${sig.aluA}, ${sig.aluB}) = ${sig.aluResult}`;
    beforeParts.push(`74HC157 S=${sig.muxS} → ${srcDesc}`);
    nextZ = (nextZ & 0xf0) | (sig.muxOut & 0x0f);
    edgeParts.push(`Z[3:0] ← ${toBin(sig.muxOut & 0x0f, 4)} (Z=${nextZ})`);
  }

  // Z[7:4] register write via CLK Z_HI rising edge (KONSTH 10x00xxx or ZHI 00101zzz)
  if (sig.zHiClkEnable_n === 0) {
    const srcDesc =
      sig.muxHiS === 1
        ? `Konstante HI ${sig.constVal} (${toBin(sig.constVal, 4)})`
        : `Bus[${sig.selHiS === 1 ? '7:4' : '3:0'}] von ${sig.busSource} (${toBin(sig.aluB, 4)})`;
    beforeParts.push(`74HC157 HI S=${sig.muxHiS} → ${srcDesc}`);
    nextZ = ((sig.muxHiOut & 0x0f) << 4) | (nextZ & 0x0f);
    edgeParts.push(`Z[7:4] ← ${toBin(sig.muxHiOut & 0x0f, 4)} (Z=${nextZ})`);
  }

  // Carry & Zero Flip-Flops via CLK Flags rising edge (ONLY on ALU command 00001!)
  if (sig.aluHit_n === 0) {
    nextCarry = sig.aluCout;
    nextZero = sig.aluZeroNow;
    edgeParts.push(`Carry ← ${nextCarry}, Zero ← ${nextZero}`);
  }

  // PC Counter (2× 74HC163): 2-byte Jump Next, 1-byte JMP H, or +1
  if (sig.jmpNextHit_n === 0) {
    nextFetchAddr = 1;
    nextPendingJump = sig.jmpCondY;
    nextPc = (state.pc + 1) & 0xff;
    beforeParts.push(`2-Byte-Sprung (${sig.mnemonic}) · Bed.=${sig.jmpCondY}`);
    edgeParts.push(`PC → ${nextPc} (Adress-Byte folgt, Sprung=${sig.jmpCondY === 1 ? 'JA' : 'NEIN'})`);
  } else if (sig.jmpHHit_n === 0) {
    beforeParts.push(`/LOAD=0 · Register H = ${state.regs[7]}`);
    nextPc = state.regs[7] & 0xff;
    edgeParts.push(`PC ← ${nextPc} (JMP H)`);
  } else {
    nextPc = (state.pc + 1) & 0xff;
    edgeParts.push(`PC → ${nextPc} (+1)`);
  }

  return {
    nextState: {
      ...state,
      pc: nextPc,
      regs: nextRegs,
      outReg: nextOut,
      zReg: nextZ,
      carryFlag: nextCarry,
      zeroFlag: nextZero,
      clock: 1, // High phase right after rising edge
      fetchAddr: nextFetchAddr,
      pendingJump: nextPendingJump,
      manualByte: null,
      tickCount: state.tickCount + 1,
    },
    beforeEdge: beforeParts.join(' · '),
    onEdge: edgeParts.join(' · '),
    signalsBefore: sig,
  };
}

function parseRegIndex(token: string): number {
  const idx = REGISTER_NAMES.indexOf(token.trim().toUpperCase() as RegisterName);
  if (idx === -1) {
    throw new Error(`Unbekanntes Register „${token}“. Erlaubt: A bis H.`);
  }
  return idx;
}

export interface AssembleResult {
  bytes: number[];
  lines: { address: number; byte: number; source: string }[];
  error: string | null;
}

export function assembleProgram(source: string): AssembleResult {
  const rawLines = source.split('\n');
  const bytes: number[] = [];
  const lines: { address: number; byte: number; source: string }[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const cleaned = rawLines[i].split(';')[0].split('//')[0].trim();
    if (!cleaned) continue;

    if (bytes.length >= 256) {
      return {
        bytes,
        lines,
        error: `Zeile ${i + 1}: Mehr als 256 Bytes (A0–A7 vom 6116).`,
      };
    }

    // Raw 8-bit binary (e.g. 11111001 or 1111 1001)
    const compactBin = cleaned.replace(/[\s_]/g, '');
    if (/^[01]{8}$/.test(compactBin)) {
      const byte = parseInt(compactBin, 2);
      lines.push({ address: bytes.length, byte, source: cleaned });
      bytes.push(byte);
      continue;
    }

    try {
      const upper = cleaned.toUpperCase().replace(/,/g, ' ');
      const parts = upper.split(/\s+/);
      const op = parts[0];

      let byte = 0;

      if (op === 'MOV' && parts.length === 3) {
        const dst = parseRegIndex(parts[1]);
        const src = parseRegIndex(parts[2]);
        byte = (dst << 5) | 0b00011000 | src;
      } else if (op === 'Z2R' || op === 'GETZ') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: GETZ <Ziel> (z. B. GETZ C)`);
        }
        const dst = parseRegIndex(parts[1]);
        byte = (dst << 5) | 0b00010000;
      } else if (op === 'Z' && parts[1] === '->' && parts.length === 3) {
        const dst = parseRegIndex(parts[2]);
        byte = (dst << 5) | 0b00010000;
      } else if (op === 'KONST' || op === 'CONST' || op === 'LDI' || op === 'KONSTL') {
        const valStr = parts[1];
        const val = valStr?.startsWith('0X')
          ? parseInt(valStr, 16)
          : parseInt(valStr, 10);
        if (Number.isNaN(val) || val < 0 || val > 15) {
          throw new Error(`Konstante muss zwischen 0 und 15 liegen (4 Bit).`);
        }
        const b3 = (val >> 3) & 1;
        const low3 = val & 0x07;
        byte = 0b11000000 | (b3 << 5) | low3;
      } else if (op === 'KONSTH' || op === 'KONSTHI' || op === 'CONSTH' || op === 'LDIH') {
        const valStr = parts[1];
        const val = valStr?.startsWith('0X')
          ? parseInt(valStr, 16)
          : parseInt(valStr, 10);
        if (Number.isNaN(val) || val < 0 || val > 15) {
          throw new Error(`Konstante muss zwischen 0 und 15 liegen (4 Bit).`);
        }
        const b3 = (val >> 3) & 1;
        const low3 = val & 0x07;
        byte = 0b10000000 | (b3 << 5) | low3;
      } else if (op === 'ALU') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: ALU <Quelle> (z. B. ALU B)`);
        }
        const src = parseRegIndex(parts[1]);
        byte = 0b00001000 | src;
      } else if (op === 'ZHI' || op === 'BUS2ZH' || op === 'MOVZH') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: ZHI <Quelle> (z. B. ZHI A)`);
        }
        const src = parseRegIndex(parts[1]);
        byte = 0b00101000 | src;
      } else if (op === 'OUT') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: OUT <Quelle> (z. B. OUT B)`);
        }
        byte = 0b10101000 | parseRegIndex(parts[1]);
      } else if (op === 'HALT') {
        byte = 0b00000001;
      } else if (op === 'ZLH' || op === 'ZLL') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: ${op} <Quelle> (z. B. ${op} B)`);
        }
        byte = (op === 'ZLH' ? 0b01101000 : 0b10001000) | parseRegIndex(parts[1]);
      } else if (op === 'ZHH') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: ZHH <Quelle> (z. B. ZHH B)`);
        }
        byte = 0b01001000 | parseRegIndex(parts[1]);
      } else if (op === 'JMP' || op === 'JZ' || op === 'JC') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: ${op} <Adresse 0–255>${op === 'JMP' ? ' oder JMP H' : ''}`);
        }
        const arg = parts[1];
        if (op === 'JMP' && arg === 'H') {
          byte = 0b00100100;
        } else if (arg === 'NEXT') {
          byte = op === 'JZ' ? 0b00100001 : op === 'JC' ? 0b00100010 : 0b00100011;
        } else {
          const addr = arg.startsWith('0X') ? parseInt(arg, 16) : parseInt(arg, 10);
          if (Number.isNaN(addr) || addr < 0 || addr > 255) {
            throw new Error(`Sprungziel muss eine Zahl zwischen 0 und 255 sein${op === 'JMP' ? ' (oder H)' : ''}.`);
          }
          if (bytes.length + 2 > 256) {
            throw new Error(`Zeile ${i + 1}: 2-Byte-Sprung passt nicht mehr in den 256-Byte-Speicher.`);
          }
          const opcode = op === 'JZ' ? 0b00100001 : op === 'JC' ? 0b00100010 : 0b00100011;
          lines.push({ address: bytes.length, byte: opcode, source: `${op} next` });
          bytes.push(opcode);
          lines.push({ address: bytes.length, byte: addr & 0xff, source: `ADDR ${addr}` });
          bytes.push(addr & 0xff);
          continue;
        }
      } else if (op === 'NOP') {
        byte = 0;
      } else {
        throw new Error(`Unbekannter Befehl „${cleaned}“.`);
      }

      lines.push({ address: bytes.length, byte, source: cleaned });
      bytes.push(byte);
    } catch (err) {
      return {
        bytes,
        lines,
        error: `Zeile ${i + 1}: ${(err as Error).message}`,
      };
    }
  }

  return { bytes, lines, error: null };
}
