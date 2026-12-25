export type Bit = 0 | 1;

export type RegisterName = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';

export const REGISTER_NAMES: readonly RegisterName[] = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
] as const;

export const ALU_OP_NAMES: readonly string[] = [
  'ADD',
  'SUB',
  'INC',
  'DEC',
  'AND',
  'OR',
  'XOR',
  'SHR',
] as const;

export const ALU_OP_DESCRIPTIONS: readonly string[] = [
  'A + Bus + Carry',
  'A − Bus (mit +1)',
  'A + 1 (Inkrement)',
  'A − 1 (Dekrement)',
  'A AND Bus',
  'A OR Bus',
  'A XOR Bus',
  'A >> 1 (rechts schieben)',
] as const;

export interface CpuState {
  pc: number; // 0..255
  regs: [number, number, number, number, number, number, number, number];
  adrReg: number; // Adressregister (2× 74HC193 Vor-/Rückwärtszähler) für LOAD/STORE & INC/DEC ADR
  outReg: number; // Ausgaberegister (74HC574) an 8 Leuchten // A..H (8-bit each)
  zReg: number; // 8-bit stored value (0..255): low nibble Z[3:0] + high nibble Z[7:4]
  carryFlag: Bit;
  zeroFlag: Bit;
  clock: Bit; // 0 = Low phase (signals settling), 1 = High phase (after rising edge)
  fetchAddr: Bit; // 1 when next RAM byte is a raw 8-bit jump target address (NOT an instruction!)
  pendingJump: Bit; // 1 when fetchAddr===1 AND jump condition was true on previous edge
  loadPhase: Bit; // FF L: 1 during 2nd cycle of LOAD (0000 0010)
  storePhase: Bit; // FF S: latched on rising edge of STORE (0000 0011)
  storeWrite: Bit; // FF S2 (falling-edge delayed from FF S): keeps /WE active only in 2nd half of STORE cycle 2
  ram: number[]; // 256 bytes (using A0..A7 of 6116)
  manualByte: number | null; // Optional manual override for exploring a single instruction on the schematic
  tickCount: number;
}

export interface EvaluatedSignals {
  instruction: number; // Active 8-bit byte from RAM (or manual override)
  cmdByte: number; // Gated command bus (0000 0000 during ADDR / LOAD / STORE phase 2)
  bits: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit]; // [bit1..bit8] where bit1 is MSB (index 0)
  bit1: Bit;
  bit2: Bit;
  bit3: Bit;
  bit4: Bit; // EI (Input-Enable)
  bit5: Bit; // EO (Output-Enable)
  bit6: Bit;
  bit7: Bit;
  bit8: Bit;

  inIdx: number; // 0..7 (from bit1..bit3)
  outIdx: number; // 0..7 (from bit6..bit8)

  // Input-Decoder 74HC138
  inDecEnabled: boolean; // G1=EI=1 && /G2A=sysClk=0
  inDecTargetIdx: number | null; // Which reg is selected by xxx when EI=1
  inDecY: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit]; // Active-Low outputs -> CLK of A..H

  // Output-Decoder 74HC138
  outDecEnabled: boolean; // G1=EO=1
  outDecTargetIdx: number | null; // Which reg is driving bus when EO=1
  outDecY: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit]; // Active-Low outputs -> /OE of B..F,H and /OE of 244 for A,G

  // Data Bus
  busDriven: boolean;
  busSource: string; // 'Reg B', 'Z', 'Hi-Z', etc.
  busValue: number; // 0..255 (0 when Hi-Z)

  // ALU (4-bit)
  aluA: number; // Lower 4 bits of A
  aluB: number; // Selected 4-bit nibble from 74HC157 (WAHL)
  aluOp: number; // Lower 3 bits of G
  aluCin: Bit;
  aluResult: number; // 0..15
  aluCout: Bit;
  aluZeroNow: Bit; // NOR4(R0..R3)

  // Control logic gates
  sysClk: Bit; // OR(clock, haltHit)
  nor5678: Bit; // NOR(bit5, bit6, bit7, bit8)
  zOeDet_n: Bit; // NAND(nor5678, bit4) -> raw Z->Bus detector (Low on xxx1 0000)
  zOe_n: Bit; // AND(zOeDet_n, !storeActive) -> /OE of Z (Low on xxx1 0000 OR STORE Takt 2)

  nor1234: Bit; // NOR(bit1, bit2, bit3, bit4)
  aluHit_n: Bit; // NAND(nor1234, bit5) -> Low on 00001 zzz

  nor45: Bit; // NOR(bit4, bit5)
  notBit2: Bit; // NOT(bit2)
  constHit_n: Bit; // NAND3(bit1, bit2, nor45) -> Low on 11x00xxx (Z low nibble)
  constHiHit_n: Bit; // NAND3(bit1, !bit2, nor45) -> Low on 10x00xxx (Z high nibble)
  zHiBusHit_n: Bit; // Low on 00101zzz (copies Bus[3:0] -> Z[7:4])
  zallHit_n: Bit; // Low on 11001zzz (copies full 8-bit Bus -> Z)
  adrHit_n: Bit; // Low on 11101zzz (copies full 8-bit Bus -> ADR)
  zAllLoad_n: Bit; // AND(zallHit_n, !loadPhase) -> active-Low when ZALL or LOAD Takt 2
  zAllS: Bit; // NOT(zAllLoad_n) -> 157 ALL S pin (selects direct Bus[3:0])
  selHiS: Bit; // High on ZHH / ZLH / ZALL / LOAD Takt 2: 74HC157 (WAHL) takes Bus[7:4]
  zlhHit_n: Bit; // Low on 01101zzz (Bus[7:4] -> Z[3:0])
  zllHit_n: Bit; // Low on 10001zzz (Bus[3:0] -> Z[3:0])
  muxDirS: Bit; // High bei ZLH/ZLL: Z[3:0] direkt vom Umschalter statt von der ALU
  outHit_n: Bit; // Low on 10101zzz
  haltHit: Bit; // High on 00000001
  loadHit: Bit; // High on 00000010 (LOAD, sets FF L)
  storeHit: Bit; // High on 00000011 (STORE, sets FF S)
  incAdrHit: Bit; // High on 00000100 (INC ADR: ADR + 1)
  decAdrHit: Bit; // High on 00000101 (DEC ADR: ADR - 1)
  shr8Hit_n: Bit; // Active-Low on 01000zzz (SHR8: 8-bit shift right -> Z, Bit 0 -> Carry, Z==0 -> Zero)
  shr8Hit: Bit; // NOT(shr8Hit_n)
  shr8Val: number; // (busValue >> 1) & 0xff
  shr8Carry: Bit; // busValue & 1
  shr8Zero: Bit; // shr8Val === 0 ? 1 : 0
  carryNext: Bit; // Selected Carry-FF D input (shr8Carry during SHR8, else aluCout)
  zeroNext: Bit; // Selected Zero-FF D input (shr8Zero during SHR8, else aluZeroNow)
  zhhHit_n: Bit; // Low on 01001zzz (copies Bus[7:4] -> Z[7:4])
  muxS: Bit; // NOT(constHit_n) -> High on 11x00xxx -> 74HC157 LO S pin
  muxHiS: Bit; // NOT(constHiHit_n) -> High on 10x00xxx -> 74HC157 HI S pin (0=WAHL, 1=KONSTH)

  // Memory / Multi-cycle LOAD & STORE signals
  storeActive: Bit; // OR(storePhase, storeWrite) -> holds ADR/Z/Bus->RAM during entire STORE cycle 2
  memPhase: Bit; // OR(loadPhase, storeActive) -> selects ADR on RAM-Adress-Mux & pauses PC
  cmdAllow: Bit; // NOR(fetchAddr, memPhase) -> 2nd input of 8× UND command-bus mask
  ramAddr: number; // Output of 2× 74HC157 RAM-Adress-Mux (PC when memPhase=0, ADR when memPhase=1)
  ramByte: number; // Live byte at ramAddr (or manual override)
  ramOe_n: Bit; // storeActive (1 during STORE so 6116 releases I/O pins)
  ramBufOe_n: Bit; // NOR(fetchAddr, loadPhase) -> /OE of 74HC244 (RAM -> Datenbus)
  ramWriteBufOe_n: Bit; // NOT(storeActive) -> /OE of 74HC244 (Datenbus -> RAM)
  ramWe_n: Bit; // NAND(storeWrite, sysClk) -> active-Low ONLY in 2nd half (HIGH) of STORE cycle 2
  pcCountEn: Bit; // NOT(memPhase) -> ENP/ENT of 2× 74HC163 (PC waits during LOAD/STORE cycle 2)

  // 74HC157 Muxes before Z (low nibble + high nibble + SHR8)
  constVal: number; // (bit3, bit6, bit7, bit8) -> 0..15
  muxLoOut: number; // Output of 74HC157 (LO) before 157 (ALL)
  muxOut: number; // 0..15 -> after 157 ALL (before SHR8 mux)
  muxHiOut: number; // 0..15 -> after 157 HI (before SHR8 mux)
  zInLow: number; // 0..15 -> D0..D3 of Z (after SHR8 mux)
  zInHigh: number; // 0..15 -> D4..D7 of Z (after SHR8 mux)

  // Clock gating logic
  zClkEnable_n: Bit; // AND6(aluHit_n, constHit_n, zlhHit_n, zllHit_n, zAllLoad_n, shr8Hit_n) -> enables Z[3:0]
  zHiClkEnable_n: Bit; // AND5(constHiHit_n, zHiBusHit_n, zhhHit_n, zAllLoad_n, shr8Hit_n) -> enables Z[7:4]
  flagsClkEnable_n: Bit; // AND2(aluHit_n, shr8Hit_n) -> enables Carry-FF & Zero-FF
  clkZ: Bit; // OR(sysClk, zClkEnable_n) -> CLK of Z[3:0]
  clkZHi: Bit; // OR(sysClk, zHiClkEnable_n) -> CLK of Z[7:4]
  clkAdr: Bit; // OR(sysClk, adrHit_n) -> /LOAD-takt of ADR register (2× 74HC193)
  clkFlags: Bit; // OR(sysClk, flagsClkEnable_n) -> CLK of Carry-FF & Zero-FF

  // Jump logic (001 000 xx & 001 001 01 = Jump Next 2-Byte, 001 001 00 = JMP H)
  isAddrByte: boolean; // True when state.fetchAddr === 1 (suppresses ALL instruction decoding)
  jmpPrefix_n: Bit; // Low when 00100xxx && cmdAllow=1
  jmpNextHit_n: Bit; // Low when 00100000 (JNZ) / 00100001 (JZ) / 00100010 (JC) / 00100011 (JMP) / 00100101 (JNC)
  jmpHHit_n: Bit; // Low when 00100100 && cmdAllow=1 (forces Register H onto bus -> PC)
  jmpCondSel: number; // 0..7 from (bit6, bit7, bit8) on 74HC151
  jmpCondInputs: [Bit, Bit, Bit, Bit, Bit, Bit, Bit, Bit]; // D0=!Zero, D1=Zero, D2=Carry, D3=1, D4=0(JMP H), D5=!Carry, D6=0, D7=0
  jmpCondY: Bit; // Selected condition output
  pcLoad_n: Bit; // Low = PC loads target address on next rising edge (JMP H OR addr-byte with pendingJump=1)

  // Decoded summary
  mnemonic: string;
  category: 'MOV' | 'ALU' | 'SHR8' | 'Z2REG' | 'CONST' | 'ZHI' | 'ZALL' | 'ADR' | 'LOAD' | 'STORE' | 'JMP' | 'JZ' | 'JNZ' | 'JC' | 'JNC' | 'ADDR' | 'OUT' | 'HALT' | 'NOP';
  summary: string;
}

export type SignalFilter =
  | 'all'
  | 'bus'
  | 'io'
  | 'alu'
  | 'const'
  | 'control'
  | 'jump'
  | 'mem'
  | 'clock';

export type ComponentId =
  | 'pc'
  | 'ram'
  | 'ramAddrMux'
  | 'ramWriteBuf'
  | 'adrReg'
  | 'detAdrZall'
  | 'memLogic'
  | 'inputDecoder'
  | 'outputDecoder'
  | 'regs'
  | 'bufferA'
  | 'bufferG'
  | 'alu'
  | 'mux157'
  | 'zReg'
  | 'zeroNor'
  | 'carryFF'
  | 'zeroFF'
  | 'detZ'
  | 'detAlu'
  | 'detConst'
  | 'detZHi'
  | 'detZDir'
  | 'detShr8'
  | 'outReg'
  | 'detOut'
  | 'detHalt'
  | 'clockLogic'
  | 'jumpLogic';

export interface LogEntry {
  tick: number;
  pcBefore: number;
  pcAfter: number;
  instruction: number;
  mnemonic: string;
  beforeEdge: string;
  onEdge: string;
}

export interface InstructionPreset {
  id: string;
  label: string;
  byte: number;
  hint: string;
  suggestedRegs?: Partial<Record<RegisterName, number>>;
  suggestedCarry?: Bit;
  suggestedZero?: Bit;
}

export interface ExampleProgram {
  id: string;
  title: string;
  description: string;
  source: string;
}
