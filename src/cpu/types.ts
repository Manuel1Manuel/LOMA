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
  'ADDN',
  'SUBC',
  'AND',
  'OR',
  'XOR',
  'SHR',
] as const;

export const ALU_OP_DESCRIPTIONS: readonly string[] = [
  'A + Bus + Carry',
  'A − Bus (mit +1)',
  'A + Bus (ohne Carry)',
  'A + (~Bus) + Carry',
  'A AND Bus',
  'A OR Bus',
  'A XOR Bus',
  'A >> 1 (rechts schieben)',
] as const;

export interface CpuState {
  pc: number; // 0..255
  regs: [number, number, number, number, number, number, number, number];
  outReg: number; // Ausgaberegister (74HC574) an 8 Leuchten // A..H (8-bit each)
  zReg: number; // 8-bit stored value (0..255): low nibble Z[3:0] + high nibble Z[7:4]
  carryFlag: Bit;
  zeroFlag: Bit;
  clock: Bit; // 0 = Low phase (signals settling), 1 = High phase (after rising edge)
  fetchAddr: Bit; // 1 when next RAM byte is a raw 8-bit jump target address (NOT an instruction!)
  pendingJump: Bit; // 1 when fetchAddr===1 AND jump condition was true on previous edge
  ram: number[]; // 256 bytes (using A0..A7 of 6116)
  manualByte: number | null; // Optional manual override for exploring a single instruction on the schematic
  tickCount: number;
}

export interface EvaluatedSignals {
  instruction: number; // Active 8-bit instruction byte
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
  inDecEnabled: boolean; // G1=EI=1 && /G2A=clock=0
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
  aluB: number; // Lower 4 bits of bus
  aluOp: number; // Lower 3 bits of G
  aluCin: Bit;
  aluResult: number; // 0..15
  aluCout: Bit;
  aluZeroNow: Bit; // NOR4(R0..R3)

  // Control logic gates
  nor5678: Bit; // NOR(bit5, bit6, bit7, bit8)
  zOe_n: Bit; // NAND(nor5678, bit4) -> /OE of Z (Low on xxx1 0000)

  nor1234: Bit; // NOR(bit1, bit2, bit3, bit4)
  aluHit_n: Bit; // NAND(nor1234, bit5) -> Low on 00001 zzz

  nor45: Bit; // NOR(bit4, bit5)
  notBit2: Bit; // NOT(bit2)
  constHit_n: Bit; // NAND3(bit1, bit2, nor45) -> Low on 11x00xxx (Z low nibble)
  constHiHit_n: Bit; // NAND3(bit1, !bit2, nor45) -> Low on 10x00xxx (Z high nibble)
  zHiBusHit_n: Bit; // Low on 00101zzz (copies Bus[3:0] -> Z[7:4])
  selHiS: Bit; // High on 01x01zzz: erster Umschalter nimmt Bus[7:4] (ZHH, ZLH)
  zlhHit_n: Bit; // Low on 01101zzz (Bus[7:4] -> Z[3:0])
  zllHit_n: Bit; // Low on 10001zzz (Bus[3:0] -> Z[3:0])
  muxDirS: Bit; // High bei ZLH/ZLL: Z[3:0] direkt vom Umschalter statt von der ALU
  outHit_n: Bit; // Low on 10101zzz
  haltHit: Bit; // High on 00000001
  zhhHit_n: Bit; // Low on 01001zzz (copies Bus[7:4] -> Z[7:4])
  muxS: Bit; // NOT(constHit_n) -> High on 11x00xxx -> 74HC157 LO S pin
  muxHiS: Bit; // NOT(constHiHit_n) -> High on 10x00xxx -> 74HC157 HI S pin (0=Bus[3:0], 1=KONSTH)

  // 74HC157 Muxes before Z (low nibble + high nibble)
  constVal: number; // (bit3, bit6, bit7, bit8) -> 0..15
  muxOut: number; // 0..15 -> D0..D3 of Z
  muxHiOut: number; // 0..15 -> D4..D7 of Z

  // Clock gating logic
  zClkEnable_n: Bit; // AND(aluHit_n, constHit_n) -> enables Z[3:0]
  zHiClkEnable_n: Bit; // AND(constHiHit_n, zHiBusHit_n) -> enables Z[7:4]
  clkZ: Bit; // OR(clock, zClkEnable_n) -> CLK of Z[3:0]
  clkZHi: Bit; // OR(clock, zHiClkEnable_n) -> CLK of Z[7:4]
  clkFlags: Bit; // OR(clock, aluHit_n) -> CLK of Carry-FF & Zero-FF

  // Jump logic (001 000 xx = Jump Next 2-Byte, 001 001 00 = JMP H)
  isAddrByte: boolean; // True when state.fetchAddr === 1 (suppresses ALL instruction decoding)
  jmpPrefix_n: Bit; // Low when 00100xxx && !isAddrByte
  jmpNextHit_n: Bit; // Low when 00100001 / 00100010 / 00100011 && !isAddrByte
  jmpHHit_n: Bit; // Low when 00100100 && !isAddrByte (forces Register H onto bus -> PC)
  jmpCondSel: number; // 0..3 from (bit7, bit8)
  jmpCondInputs: [Bit, Bit, Bit, Bit]; // D0=0 (frei), D1=Zero, D2=Carry, D3=1 (JMP)
  jmpCondY: Bit; // Selected condition output
  pcLoad_n: Bit; // Low = PC loads target address on next rising edge (JMP H OR addr-byte with pendingJump=1)

  // Decoded summary
  mnemonic: string;
  category: 'MOV' | 'ALU' | 'Z2REG' | 'CONST' | 'ZHI' | 'JMP' | 'JZ' | 'JC' | 'ADDR' | 'OUT' | 'HALT' | 'NOP';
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
  | 'clock';

export type ComponentId =
  | 'pc'
  | 'ram'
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
