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
      // INC: A + 1
      const sum = a + 1;
      return { result: sum & 0x0f, cout: sum > 15 ? 1 : 0 };
    }
    case 3: {
      // DEC: A - 1 (A + 15, Cout=1 means kein Borrow / A >= 1)
      const diff = a + 15;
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
  // Alle 8 Bit von Register -> Z: 110 0 1 zzz
  if (bit1 === 1 && bit2 === 1 && bit3 === 0 && bit4 === 0 && bit5 === 1) {
    return {
      mnemonic: `ZALL ${srcName}`,
      category: 'ZALL',
      summary: `Kopiert alle 8 Bit von Register ${srcName} ins Zwischenregister Z (Bus[7:4] über WAHL → Z[7:4], Bus[3:0] über 157 ALL → Z[3:0]). Flags und ${srcName} bleiben unverändert.`,
    };
  }
  // Register -> Adressregister ADR: 111 0 1 zzz
  if (bit1 === 1 && bit2 === 1 && bit3 === 1 && bit4 === 0 && bit5 === 1) {
    return {
      mnemonic: `ADR ${srcName}`,
      category: 'ADR',
      summary: `Speichert alle 8 Bit von Register ${srcName} ins Adressregister ADR (74HC574). Z, Flags und ${srcName} bleiben unverändert.`,
    };
  }
  // Anhalten: 0000 0001
  if (b === 0b00000001) {
    return { mnemonic: 'HALT', category: 'HALT', summary: 'Der Takt wird gesperrt, der Zähler bleibt stehen.' };
  }
  // RAM[ADR] -> Z (2 Takte): 0000 0010
  if (b === 0b00000010) {
    return {
      mnemonic: 'LOAD',
      category: 'LOAD',
      summary: '2-Takt-Befehl: Takt 1 setzt FF L und zählt PC+1. Takt 2 legt ADR auf den RAM, liest RAM[ADR] über 74HC244 auf den Bus und speichert alle 8 Bit in Z. Flags bleiben unverändert.',
    };
  }
  // Z -> RAM[ADR] (2 Takte): 0000 0011
  if (b === 0b00000011) {
    return {
      mnemonic: 'STORE',
      category: 'STORE',
      summary: '2-Takt-Befehl: Takt 1 setzt FF S und zählt PC+1. Takt 2 legt ADR auf den RAM, schaltet Z auf den Bus, öffnet Bus→RAM (74HC244) und zieht /WE nur in der 2. Takthälfte auf Low. Flags bleiben unverändert.',
    };
  }
  // INC ADR: 0000 0100
  if (b === 0b00000100) {
    return {
      mnemonic: 'INC ADR',
      category: 'ADR',
      summary: 'Erhöht das Adressregister ADR (2× 74HC193) um 1. Register A–H, Z, Carry und Zero bleiben unverändert.',
    };
  }
  // DEC ADR: 0000 0101
  if (b === 0b00000101) {
    return {
      mnemonic: 'DEC ADR',
      category: 'ADR',
      summary: 'Verringert das Adressregister ADR (2× 74HC193) um 1. Register A–H, Z, Carry und Zero bleiben unverändert.',
    };
  }

  // SHR8 (8 Bit rechts schieben -> Z, Bit 0 -> Carry, Z==0 -> Zero): 010 0 0 zzz
  if (bit1 === 0 && bit2 === 1 && bit3 === 0 && bit4 === 0 && bit5 === 0) {
    return {
      mnemonic: `SHR8 ${srcName}`,
      category: 'SHR8',
      summary: `Legt ${srcName} auf den Bus, schiebt alle 8 Bit um 1 Stelle nach rechts nach Z (0 → Bit7 … Bit1 → Bit0). Altes Bit 0 geht ins Carry-FF; Zero-FF wird 1, wenn das 8-Bit-Ergebnis 0 ist. ${srcName} bleibt unverändert.`,
    };
  }

  // Obere 4 Bit von Register -> obere 4 Bit von Z: 010 0 1 zzz
  if (bit1 === 0 && bit2 === 1 && bit3 === 0 && bit4 === 0 && bit5 === 1) {
    return {
      mnemonic: `ZHH ${srcName}`,
      category: 'ZHI',
      summary: `Kopiert die oberen 4 Bit von ${srcName} in die oberen 4 Bit von Z. Z[3:0] und Flags bleiben unverändert.`,
    };
  }

  // Jump Next (2-Byte): 001 000 xx (JNZ/JZ/JC/JMP) und 001 001 01 (JNC)
  if (bit1 === 0 && bit2 === 0 && bit3 === 1 && bit4 === 0 && bit5 === 0 && bit6 === 0) {
    const cond = (bit7 << 1) | bit8;
    if (cond === 0) {
      return {
        mnemonic: 'JNZ next',
        category: 'JNZ',
        summary: '2-Byte-Befehl: Wenn Zero-FF = 0 (nicht Null), springt der PC auf das nächste Byte (reine 8-Bit-Adresse). Sonst wird das nächste Byte übersprungen.',
      };
    }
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
    return {
      mnemonic: 'JMP next',
      category: 'JMP',
      summary: '2-Byte-Befehl: Springt immer auf die reine 8-Bit-Adresse im nächsten Byte (PC+1 wird nicht als Befehl ausgeführt).',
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

  // JNC next (2-Byte): 001 001 01
  if (b === 0b00100101) {
    return {
      mnemonic: 'JNC next',
      category: 'JNC',
      summary: '2-Byte-Befehl (001 00101): Wenn Carry-FF = 0 (kein Übertrag), springt der PC auf das nächste Byte. Sonst wird das nächste Byte übersprungen.',
    };
  }

  return {
    mnemonic: `NOP (${formatByte(b)})`,
    category: 'NOP',
    summary: `Keine aktive Schreib-, ALU- oder Sprungfunktion. Der Zähler zählt bei der Flanke normal um 1 weiter.`,
  };
}

export function evaluateSignals(state: CpuState): EvaluatedSignals {
  // Multi-cycle phase signals derived directly from phase flip-flops (FF A, FF L, FF S, FF S2)
  const storeActive: Bit = (state.storePhase | state.storeWrite) as Bit;
  const memPhase: Bit = (state.loadPhase | storeActive) as Bit;
  const isAddrByte = state.fetchAddr === 1;
  // NOR(fetchAddr, memPhase): 1 during normal instruction fetch, 0 during ADDR / LOAD Takt 2 / STORE Takt 2
  const cmdAllow: Bit = (state.fetchAddr | memPhase) === 0 ? 1 : 0;

  // 2× 74HC157 RAM-Adress-Mux: S=0 -> PC, S=1 -> ADR
  const ramAddr = memPhase === 1 ? state.adrReg & 0xff : state.pc & 0xff;
  // 6116 RAM outputs (tri-stated when ramOe_n = storeActive = 1)
  const ramOe_n: Bit = storeActive;
  const ramByte =
    state.manualByte !== null
      ? state.manualByte & 0xff
      : (state.ram[ramAddr] ?? 0) & 0xff;
  const instruction = ramByte;

  // 2× 74HC08 (8× UND with cmdAllow = NOR(fetchAddr, memPhase)) pull the command bus
  // to 0000 0000 (NOP) during Jump ADDR-byte, LOAD cycle 2, and STORE cycle 2.
  const cmdByte = cmdAllow === 1 ? instruction : 0;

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

  // HALT detector (0000 0001) -> system clock OR gate (sysClk = clock OR haltHit)
  const haltNorA: Bit = (bit1 | bit2 | bit3 | bit4) === 0 ? 1 : 0;
  const haltNorB: Bit = (bit5 | bit6 | bit7 | (bit8 ^ 1)) === 0 ? 1 : 0;
  const haltHit: Bit = (haltNorA & haltNorB) as Bit;
  const sysClk: Bit = (state.clock | haltHit) as Bit;

  // LOAD (0000 0010), STORE (0000 0011), INC ADR (0000 0100), DEC ADR (0000 0101) (reuse NOR4 A = B1–B4=0)
  const loadNorB: Bit = (bit5 | bit6 | (bit7 ^ 1) | bit8) === 0 ? 1 : 0;
  const storeNorB: Bit = (bit5 | bit6 | (bit7 ^ 1) | (bit8 ^ 1)) === 0 ? 1 : 0;
  const incAdrNorB: Bit = (bit5 | (bit6 ^ 1) | bit7 | bit8) === 0 ? 1 : 0;
  const decAdrNorB: Bit = (bit5 | (bit6 ^ 1) | bit7 | (bit8 ^ 1)) === 0 ? 1 : 0;
  const loadHit: Bit = (haltNorA & loadNorB) as Bit;
  const storeHit: Bit = (haltNorA & storeNorB) as Bit;
  const incAdrHit: Bit = (haltNorA & incAdrNorB) as Bit;
  const decAdrHit: Bit = (haltNorA & decAdrNorB) as Bit;

  // SHR8 (010 0 0 zzz): pure Boolean logic on gated command bus
  const shr8Nor: Bit = (bit1 | (bit2 ^ 1) | bit3 | bit4) === 0 ? 1 : 0;
  const shr8Hit_n: Bit = (shr8Nor & (bit5 ^ 1)) === 1 ? 0 : 1;
  const shr8Hit: Bit = (shr8Hit_n ^ 1) as Bit;

  // Input-Decoder 74HC138 (G1=bit4, /G2A=sysClk, /G2B=GND — OFF when cmdByte=0!)
  const inDecEnabled = bit4 === 1 && sysClk === 0;
  const inDecTargetIdx = bit4 === 1 ? inIdx : null;
  const inDecY: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit] = [1, 1, 1, 1, 1, 1, 1, 1];
  if (inDecEnabled) {
    inDecY[inIdx] = 0;
  }

  // Output-Decoder 74HC138 (G1 = OR(bit5, shr8Hit), /G2=GND — OFF when cmdByte=0!)
  const outDecEnabled = (bit5 | shr8Hit) === 1;
  const outDecTargetIdx = outDecEnabled ? outIdx : null;
  const outDecY: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit] = [1, 1, 1, 1, 1, 1, 1, 1];
  if (outDecEnabled) {
    outDecY[outIdx] = 0;
  }

  // Erkenner Z auf Bus (xxx 1 0000) AND forced during STORE cycle 2 (storeActive=1)
  const nor5678: Bit = (bit5 | bit6 | bit7 | bit8) === 0 ? 1 : 0;
  const zOeDet_n: Bit = (nor5678 & bit4) === 1 ? 0 : 1;
  const zOe_n: Bit = (zOeDet_n & (storeActive ^ 1)) as Bit;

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

  // Erkenner ZALL (110 01 zzz) & ADR (111 01 zzz)
  const zallNor: Bit = ((bit1 ^ 1) | (bit2 ^ 1) | bit3 | bit4) === 0 ? 1 : 0;
  const zallHit_n: Bit = (zallNor & bit5) === 1 ? 0 : 1;
  const adrNor: Bit = ((bit1 ^ 1) | (bit2 ^ 1) | (bit3 ^ 1) | bit4) === 0 ? 1 : 0;
  const adrHit_n: Bit = (adrNor & bit5) === 1 ? 0 : 1;

  // Unified full-byte-to-Z signal: active-Low during ZALL (11001zzz) OR LOAD cycle 2 (FF L=1)
  const zAllLoad_n: Bit = (zallHit_n & (state.loadPhase ^ 1)) as Bit;
  const zAllS: Bit = zAllLoad_n === 0 ? 1 : 0;

  // Nibble direct copy detectors: ZHH (01001), ZLH (01101), ZLL (10001)
  const zhhHit_n: Bit =
    bit1 === 0 && bit2 === 1 && bit3 === 0 && bit4 === 0 && bit5 === 1 ? 0 : 1;
  const zlhHit_n: Bit =
    bit1 === 0 && bit2 === 1 && bit3 === 1 && bit4 === 0 && bit5 === 1 ? 0 : 1;
  const zllHit_n: Bit =
    bit1 === 1 && bit2 === 0 && bit3 === 0 && bit4 === 0 && bit5 === 1 ? 0 : 1;

  // 74HC157 (WAHL) select: 1 for Bus[7:4] during ZHH, ZLH, ZALL, or LOAD cycle 2
  const selHiS: Bit = (zhhHit_n & zlhHit_n & zAllLoad_n) === 0 ? 1 : 0;
  // 157 DIR select: 1 for direct WAHL output during ZLH or ZLL
  const muxDirS: Bit = (zlhHit_n & zllHit_n) === 0 ? 1 : 0;

  const outNor: Bit = ((bit1 ^ 1) | bit2 | (bit3 ^ 1) | bit4) === 0 ? 1 : 0;
  const outHit_n: Bit = (outNor & bit5) === 1 ? 0 : 1;
  const muxS: Bit = constHit_n === 0 ? 1 : 0;
  const muxHiS: Bit = constHiHit_n === 0 ? 1 : 0;

  // RAM buffers and write strobe derived purely from flip-flops and sysClk
  const ramBufOe_n: Bit = (state.fetchAddr | state.loadPhase) === 0 ? 1 : 0; // NOR(A, L)
  const ramWriteBufOe_n: Bit = storeActive === 1 ? 0 : 1; // NOT(storeActive)
  const ramWe_n: Bit = (state.storeWrite & sysClk) === 1 ? 0 : 1; // NAND(FF S2, sysClk)
  const pcCountEn: Bit = memPhase === 1 ? 0 : 1; // NOT(memPhase)

  // Jump logic (001 000 xx = JNZ/JZ/JC/JMP, 001 001 01 = JNC, 001 001 00 = JMP H)
  const isJmpPrefix = bit1 === 0 && bit2 === 0 && bit3 === 1 && bit4 === 0 && bit5 === 0;
  const jmpPrefix_n: Bit = isJmpPrefix ? 0 : 1;
  const jmpCondSel = (bit6 << 2) | (bit7 << 1) | bit8;
  const jmpCondInputs: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit] = [
    (state.zeroFlag ^ 1) as Bit, // D0 (000): JNZ
    state.zeroFlag, // D1 (001): JZ
    state.carryFlag, // D2 (010): JC
    1, // D3 (011): JMP next (immer)
    0, // D4 (100): JMP H (1-Takt-Direktsprung)
    (state.carryFlag ^ 1) as Bit, // D5 (101): JNC
    0, // D6 (110): frei
    0, // D7 (111): frei
  ];
  const jmpCondY: Bit = jmpCondInputs[jmpCondSel];
  const jmpNextHit_n: Bit =
    isJmpPrefix && (bit6 === 0 || (bit7 === 0 && bit8 === 1)) ? 0 : 1;
  const jmpHHit_n: Bit = isJmpPrefix && bit6 === 1 && bit7 === 0 && bit8 === 0 ? 0 : 1;

  // Bus resolution from tri-state /OE drivers (matches real 74HC hardware!)
  const drivers: { name: string; value: number }[] = [];
  if (ramBufOe_n === 0 && ramOe_n === 0) {
    drivers.push({
      name: state.loadPhase === 1 ? `RAM[${ramAddr}] (LOAD)` : 'RAM (8-Bit-Adresse)',
      value: ramByte & 0xff,
    });
  }
  if (jmpHHit_n === 0) {
    drivers.push({ name: 'Reg H (JMP H)', value: state.regs[7] & 0xff });
  }
  if (outDecEnabled) {
    drivers.push({ name: `Reg ${REGISTER_NAMES[outIdx]}`, value: state.regs[outIdx] & 0xff });
  }
  if (zOe_n === 0) {
    drivers.push({
      name: storeActive === 1 ? 'Z (STORE → RAM)' : 'Z',
      value: state.zReg & 0xff,
    });
  }

  let busDriven = false;
  let busSource = 'Hi-Z (niemand)';
  let busValue = 0;
  if (drivers.length === 1) {
    busDriven = true;
    busSource = drivers[0].name;
    busValue = drivers[0].value;
  } else if (drivers.length > 1) {
    busDriven = true;
    busSource = `Konflikt! (${drivers.map((d) => d.name).join(' + ')})`;
    busValue = 0;
  }

  // ALU (always computes continuously!)
  const aluA = state.regs[0] & 0x0f;
  const rawBusLow = (busDriven ? busValue : 0) & 0x0f;
  const rawBusHigh = ((busDriven ? busValue : 0) >> 4) & 0x0f;
  // 74HC157 (WAHL): S=1 selects Bus[7:4], S=0 selects Bus[3:0]
  const aluB = selHiS === 1 ? rawBusHigh : rawBusLow;
  const aluOp = state.regs[6] & 0x07;
  const aluCin = state.carryFlag;
  const { result: aluResult, cout: aluCout } = computeAlu(aluA, aluB, aluOp, aluCin);
  const aluZeroNow: Bit = aluResult === 0 ? 1 : 0;

  // 74HC157 chain before Z[3:0]: DIR -> LO -> ALL -> SHR8_LO -> Z D0..D3
  // 74HC157 (HI) before Z[7:4]: WAHL / KONSTH -> SHR8_HI -> Z D4..D7
  const constVal = (bit3 << 3) | (bit6 << 2) | (bit7 << 1) | bit8;
  const dirOut = muxDirS === 1 ? aluB : aluResult;
  const muxLoOut = muxS === 1 ? constVal : dirOut;
  const muxOut = zAllS === 1 ? rawBusLow : muxLoOut;
  const muxHiOut = muxHiS === 1 ? constVal : aluB;

  // Hardwired 8-bit shift right (SHR8: 010 00 zzz)
  const busForShift = busDriven ? busValue & 0xff : 0;
  const shr8Val = (busForShift >> 1) & 0xff;
  const shr8Carry: Bit = (busForShift & 1) as Bit;
  const shr8Zero: Bit = shr8Val === 0 ? 1 : 0;
  const zInLow = shr8Hit === 1 ? shr8Val & 0x0f : muxOut;
  const zInHigh = shr8Hit === 1 ? (shr8Val >> 4) & 0x0f : muxHiOut;
  const carryNext: Bit = shr8Hit === 1 ? shr8Carry : aluCout;
  const zeroNext: Bit = shr8Hit === 1 ? shr8Zero : aluZeroNow;

  // Clock gating logic (OR with sysClk -> blocked during masked cycles!)
  const zClkEnable_n: Bit = (aluHit_n & constHit_n & zlhHit_n & zllHit_n & zAllLoad_n & shr8Hit_n) as Bit;
  const zHiClkEnable_n: Bit = (constHiHit_n & zHiBusHit_n & zhhHit_n & zAllLoad_n & shr8Hit_n) as Bit;
  const flagsClkEnable_n: Bit = (aluHit_n & shr8Hit_n) as Bit;
  const clkZ: Bit = (sysClk | zClkEnable_n) as Bit;
  const clkZHi: Bit = (sysClk | zHiClkEnable_n) as Bit;
  const clkAdr: Bit = (sysClk | adrHit_n) as Bit;
  const clkFlags: Bit = (sysClk | flagsClkEnable_n) as Bit;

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
    : state.loadPhase === 1
    ? {
        mnemonic: `LOAD Takt 2 (RAM[${ramAddr}])`,
        category: 'LOAD' as const,
        summary: `Befehlsleitungen gesperrt, Zähler wartet. RAM-Adresse kommt aus ADR (${ramAddr}); RAM[${ramAddr}] = ${ramByte} (${formatByte(ramByte)}) wird über 74HC244 auf den Bus und in Z geladen.`,
      }
    : storeActive === 1
    ? {
        mnemonic: `STORE Takt 2 (Z → RAM[${ramAddr}])`,
        category: 'STORE' as const,
        summary:
          ramWe_n === 0
            ? `2. Takthälfte (CLK=1): /WE = 0 aktiv! Z (${state.zReg}) wird über 74HC244 (Bus→RAM) in RAM[${ramAddr}] geschrieben.`
            : `1. Takthälfte (CLK=0): ADR (${ramAddr}) und Z (${state.zReg}) liegen über 74HC244 (Bus→RAM) stabil an; /WE folgt bei CLK=1.`,
      }
    : decodeMnemonic(instruction, state.regs[6]);

  return {
    instruction,
    cmdByte,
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
    sysClk,
    nor5678,
    zOeDet_n,
    zOe_n,
    nor1234,
    aluHit_n,
    nor45,
    notBit2,
    constHit_n,
    constHiHit_n,
    zHiBusHit_n,
    zallHit_n,
    adrHit_n,
    zAllLoad_n,
    zAllS,
    zhhHit_n,
    outHit_n,
    haltHit,
    loadHit,
    storeHit,
    incAdrHit,
    decAdrHit,
    shr8Hit_n,
    shr8Hit,
    shr8Val,
    shr8Carry,
    shr8Zero,
    carryNext,
    zeroNext,
    selHiS,
    zlhHit_n,
    zllHit_n,
    muxDirS,
    muxS,
    muxHiS,
    storeActive,
    memPhase,
    cmdAllow,
    ramAddr,
    ramByte,
    ramOe_n,
    ramBufOe_n,
    ramWriteBufOe_n,
    ramWe_n,
    pcCountEn,
    constVal,
    muxLoOut,
    muxOut,
    muxHiOut,
    zInLow,
    zInHigh,
    zClkEnable_n,
    zHiClkEnable_n,
    flagsClkEnable_n,
    clkZ,
    clkZHi,
    clkAdr,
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

/**
 * Simulates the falling edge of the system clock (1 -> 0):
 * FF S2 (74HC74 clocked by NOT(sysClk)) latches FF S, so /WE = NAND(FF S2, sysClk)
 * is strictly active only during the HIGH (second) half of STORE cycle 2!
 */
export function stepFallingEdge(state: CpuState): CpuState {
  if (state.clock === 0) return state;
  return {
    ...state,
    clock: 0,
    storeWrite: state.storePhase,
  };
}

export function stepRisingEdge(state: CpuState, weiterPressed = false): {
  nextState: CpuState;
  beforeEdge: string;
  onEdge: string;
  signalsBefore: EvaluatedSignals;
} {
  // If we were still in the HIGH phase, perform the real falling edge first (latches FF S -> FF S2)
  const preState: CpuState =
    state.clock === 1 ? stepFallingEdge(state) : { ...state };
  const sig = evaluateSignals(preState);

  // HALT: keine Flanke erreicht den Rechner (CLK bleibt High)
  if ((sig.haltHit & (weiterPressed ? 0 : 1)) === 1) {
    return {
      nextState: { ...preState, clock: 1 },
      beforeEdge: 'HALT',
      onEdge: 'Angehalten: Zähler bleibt stehen',
      signalsBefore: sig,
    };
  }

  const nextRegs = [...preState.regs] as CpuState['regs'];
  const nextRam = [...preState.ram];
  let nextAdr = preState.adrReg;
  let nextOut = preState.outReg;
  let nextZ = preState.zReg;
  let nextCarry = preState.carryFlag;
  let nextZero = preState.zeroFlag;
  let nextPc = preState.pc;

  // Phase flip-flops clocked on sysClk↑ (from current gated command bus)
  const nextFetchAddr: Bit = sig.jmpNextHit_n === 0 ? 1 : 0;
  const nextPendingJump: Bit = sig.jmpNextHit_n === 0 ? sig.jmpCondY : 0;
  const nextLoadPhase: Bit = sig.loadHit;
  const nextStorePhase: Bit = sig.storeHit;
  // FF S2 only clocks on falling edge (!sysClk↑), so it holds its value into the HIGH half of this cycle!
  const nextStoreWrite: Bit = preState.storeWrite;

  const beforeParts: string[] = [];
  const edgeParts: string[] = [];

  if (sig.isAddrByte) {
    // Raw 8-bit address phase: NEVER decode or modify registers/Z/flags!
    const targetAddr = sig.ramByte & 0xff;
    beforeParts.push(`Adress-Phase: ${formatByte(targetAddr)} (${targetAddr})`);
    if (preState.pendingJump === 1) {
      beforeParts.push('/LOAD=0 (Bedingung war 1)');
      nextPc = targetAddr;
      edgeParts.push(`PC ← ${nextPc} (Sprung)`);
    } else {
      beforeParts.push('Bedingung war 0 → Byte überspringen');
      nextPc = (preState.pc + 1) & 0xff;
      edgeParts.push(`PC → ${nextPc} (Adress-Byte überspr.)`);
    }
    return {
      nextState: {
        ...preState,
        pc: nextPc,
        regs: nextRegs,
        adrReg: nextAdr,
        outReg: nextOut,
        zReg: nextZ,
        carryFlag: nextCarry,
        zeroFlag: nextZero,
        clock: 1,
        fetchAddr: 0,
        pendingJump: 0,
        loadPhase: 0,
        storePhase: 0,
        storeWrite: nextStoreWrite,
        ram: nextRam,
        manualByte: null,
        tickCount: preState.tickCount + 1,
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

  if (preState.loadPhase === 1) {
    beforeParts.push(`LOAD Takt 2: RAM[${sig.ramAddr}] = ${sig.ramByte} · PC wartet`);
  }
  if (sig.storeActive === 1) {
    beforeParts.push(`STORE Takt 2: Z (${preState.zReg}) → RAM[${sig.ramAddr}] · /WE=0 in 2. Takthälfte`);
  }

  // Register write via Input-Decoder rising edge (suppressed when cmdAllow=0)
  if (sig.inDecTargetIdx !== null) {
    const targetName = REGISTER_NAMES[sig.inDecTargetIdx];
    beforeParts.push(`EI=1 → ${targetName} bereit`);
    nextRegs[sig.inDecTargetIdx] = sig.busValue & 0xff;
    edgeParts.push(`${targetName} ← ${sig.busValue}`);
  }

  // ADR register write / count (2× 74HC193): /LOAD via /ADR, UP via INC ADR, DOWN via DEC ADR
  if (sig.adrHit_n === 0) {
    nextAdr = sig.busValue & 0xff;
    edgeParts.push(`ADR ← ${nextAdr} (${formatByte(nextAdr)})`);
  } else if (sig.incAdrHit === 1) {
    nextAdr = (preState.adrReg + 1) & 0xff;
    edgeParts.push(`ADR++ → ${nextAdr}`);
  } else if (sig.decAdrHit === 1) {
    nextAdr = (preState.adrReg - 1) & 0xff;
    edgeParts.push(`ADR-- → ${nextAdr}`);
  }

  // OUT register write via CLK OUT = sysClk OR /OUT
  if (sig.outHit_n === 0) {
    nextOut = sig.busValue & 0xff;
    edgeParts.push(`Ausgabe ← ${nextOut}`);
  }

  // Z[3:0] register write via CLK Z_LO rising edge (ALU, KONST, ZLH, ZLL, ZALL, LOAD Takt 2, or SHR8)
  if (sig.zClkEnable_n === 0) {
    const srcDesc =
      sig.shr8Hit === 1
        ? `SHR8 (${sig.busSource} >> 1) = ${sig.shr8Val}`
        : sig.muxS === 1
        ? `Konstante LO ${sig.constVal}`
        : sig.zAllS === 1
        ? `Bus[3:0] von ${sig.busSource}`
        : sig.muxDirS === 1
        ? `Bus[${sig.selHiS === 1 ? '7:4' : '3:0'}] direkt von ${sig.busSource}`
        : `ALU ${ALU_OP_NAMES[sig.aluOp]} (${sig.aluA}, ${sig.aluB}) = ${sig.aluResult}`;
    beforeParts.push(`74HC157 → ${srcDesc}`);
    nextZ = (nextZ & 0xf0) | (sig.zInLow & 0x0f);
    edgeParts.push(`Z[3:0] ← ${toBin(sig.zInLow & 0x0f, 4)} (Z=${nextZ})`);
  }

  // Z[7:4] register write via CLK Z_HI rising edge (KONSTH, ZHI, ZHH, ZALL, LOAD Takt 2, or SHR8)
  if (sig.zHiClkEnable_n === 0) {
    const srcDesc =
      sig.shr8Hit === 1
        ? `SHR8 high (${toBin(sig.zInHigh, 4)})`
        : sig.muxHiS === 1
        ? `Konstante HI ${sig.constVal} (${toBin(sig.constVal, 4)})`
        : `Bus[${sig.selHiS === 1 ? '7:4' : '3:0'}] von ${sig.busSource} (${toBin(sig.aluB, 4)})`;
    beforeParts.push(`74HC157 HI → ${srcDesc}`);
    nextZ = ((sig.zInHigh & 0x0f) << 4) | (nextZ & 0x0f);
    edgeParts.push(`Z[7:4] ← ${toBin(sig.zInHigh & 0x0f, 4)} (Z=${nextZ})`);
  }

  // Carry & Zero Flip-Flops via CLK Flags rising edge (ALU 00001 OR SHR8 01000)
  if (sig.flagsClkEnable_n === 0) {
    nextCarry = sig.carryNext;
    nextZero = sig.zeroNext;
    edgeParts.push(`Carry ← ${nextCarry}, Zero ← ${nextZero}`);
  }

  // STORE cycle 2 HIGH phase: /WE = NAND(FF S2=1, sysClk=1) = 0 -> writes data bus (Z) to RAM[ADR]!
  if (nextStoreWrite === 1) {
    const writeAddr = sig.ramAddr & 0xff;
    const writeVal = sig.busValue & 0xff;
    nextRam[writeAddr] = writeVal;
    edgeParts.push(`/WE=0 → RAM[${writeAddr}] ← ${writeVal} (${formatByte(writeVal)})`);
  }

  // PC Counter (2× 74HC163): /LOAD=0 loads bus, EN=0 waits (LOAD/STORE cycle 2), else +1
  if (sig.pcLoad_n === 0) {
    beforeParts.push(`/LOAD=0 · Register H = ${preState.regs[7]}`);
    nextPc = preState.regs[7] & 0xff;
    edgeParts.push(`PC ← ${nextPc} (JMP H)`);
  } else if (sig.pcCountEn === 0) {
    nextPc = preState.pc & 0xff;
    edgeParts.push(`PC bleibt ${nextPc} (wartet)`);
  } else {
    nextPc = (preState.pc + 1) & 0xff;
    if (sig.jmpNextHit_n === 0) {
      beforeParts.push(`2-Byte-Sprung (${sig.mnemonic}) · Bed.=${sig.jmpCondY}`);
      edgeParts.push(`PC → ${nextPc} (Adress-Byte folgt, Sprung=${sig.jmpCondY === 1 ? 'JA' : 'NEIN'})`);
    } else if (sig.loadHit === 1) {
      edgeParts.push(`PC → ${nextPc} · FF L ← 1 (LOAD Takt 2 folgt)`);
    } else if (sig.storeHit === 1) {
      edgeParts.push(`PC → ${nextPc} · FF S ← 1 (STORE Takt 2 folgt)`);
    } else {
      edgeParts.push(`PC → ${nextPc} (+1)`);
    }
  }

  return {
    nextState: {
      ...preState,
      pc: nextPc,
      regs: nextRegs,
      adrReg: nextAdr,
      outReg: nextOut,
      zReg: nextZ,
      carryFlag: nextCarry,
      zeroFlag: nextZero,
      clock: 1, // High phase right after rising edge
      fetchAddr: nextFetchAddr,
      pendingJump: nextPendingJump,
      loadPhase: nextLoadPhase,
      storePhase: nextStorePhase,
      storeWrite: nextStoreWrite,
      ram: nextRam,
      manualByte: null,
      tickCount: preState.tickCount + 1,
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
      } else if (op === 'ZALL') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: ZALL <Quelle> (z. B. ZALL B)`);
        }
        byte = 0b11001000 | parseRegIndex(parts[1]);
      } else if (op === 'ADR') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: ADR <Quelle> (z. B. ADR B)`);
        }
        byte = 0b11101000 | parseRegIndex(parts[1]);
      } else if (op === 'HALT') {
        byte = 0b00000001;
      } else if (op === 'LOAD') {
        byte = 0b00000010;
      } else if (op === 'STORE') {
        byte = 0b00000011;
      } else if (op === 'INC' && parts[1] === 'ADR') {
        byte = 0b00000100;
      } else if (op === 'DEC' && parts[1] === 'ADR') {
        byte = 0b00000101;
      } else if (op === 'INCADR') {
        byte = 0b00000100;
      } else if (op === 'DECADR') {
        byte = 0b00000101;
      } else if (op === 'SHR8') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: SHR8 <Quelle> (z. B. SHR8 B)`);
        }
        byte = 0b01000000 | parseRegIndex(parts[1]);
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
      } else if (op === 'JMP' || op === 'JZ' || op === 'JNZ' || op === 'JC' || op === 'JNC') {
        if (parts.length !== 2) {
          throw new Error(`Erwartet: ${op} <Adresse 0–255>${op === 'JMP' ? ' oder JMP H' : ''}`);
        }
        const arg = parts[1];
        const opcode =
          op === 'JNZ'
            ? 0b00100000
            : op === 'JZ'
            ? 0b00100001
            : op === 'JC'
            ? 0b00100010
            : op === 'JNC'
            ? 0b00100101
            : 0b00100011;
        if (op === 'JMP' && arg === 'H') {
          byte = 0b00100100;
        } else if (arg === 'NEXT') {
          byte = opcode;
        } else {
          const addr = arg.startsWith('0X') ? parseInt(arg, 16) : parseInt(arg, 10);
          if (Number.isNaN(addr) || addr < 0 || addr > 255) {
            throw new Error(`Sprungziel muss eine Zahl zwischen 0 und 255 sein${op === 'JMP' ? ' (oder H)' : ''}.`);
          }
          if (bytes.length + 2 > 256) {
            throw new Error(`Zeile ${i + 1}: 2-Byte-Sprung passt nicht mehr in den 256-Byte-Speicher.`);
          }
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
