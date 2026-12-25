import type {
  ComponentId,
  ExampleProgram,
  InstructionPreset,
} from './types.ts';

export const INSTRUCTION_PRESETS: InstructionPreset[] = [
  {
    id: 'mov_hb',
    label: 'MOV H, B',
    byte: 0b11111001,
    hint: '111 1 1 001 — B (5) nach H kopieren',
    suggestedRegs: { B: 5, H: 0 },
  },
  {
    id: 'const_5',
    label: 'KONST 5 → Z[3:0]',
    byte: 0b11000101,
    hint: '110 0 0 101 — 4-Bit-Zahl 5 ins untere Nibble von Z',
  },
  {
    id: 'consth_10',
    label: 'KONSTH 10 → Z[7:4]',
    byte: 0b10100010,
    hint: '101 0 0 010 — 4-Bit-Zahl 10 (1010) ins obere Nibble von Z',
  },
  {
    id: 'zall_a',
    label: 'ZALL A (8 Bit → Z)',
    byte: 0b11001000,
    hint: '110 0 1 000 — alle 8 Bit von A nach Z kopieren (Flags unverändert)',
    suggestedRegs: { A: 0b10100101 },
  },
  {
    id: 'adr_b',
    label: 'ADR B (B → ADR)',
    byte: 0b11101001,
    hint: '111 0 1 001 — B ins Adressregister ADR (2× 74HC193) laden',
    suggestedRegs: { B: 20 },
  },
  {
    id: 'inc_adr',
    label: 'INC ADR (ADR + 1)',
    byte: 0b00000100,
    hint: '0000 0100 — Adressregister ADR direkt um 1 erhöhen (Flags/Z unverändert)',
  },
  {
    id: 'dec_adr',
    label: 'DEC ADR (ADR − 1)',
    byte: 0b00000101,
    hint: '0000 0101 — Adressregister ADR direkt um 1 verringern (Flags/Z unverändert)',
  },
  {
    id: 'shr8_b',
    label: 'SHR8 B (8-Bit >> 1)',
    byte: 0b01000001,
    hint: '010 0 0 001 — B um 1 Bit nach rechts nach Z schieben; Bit 0 → Carry, Null → Zero',
    suggestedRegs: { B: 0b10100101 },
  },
  {
    id: 'load_mem',
    label: 'LOAD (RAM[ADR] → Z)',
    byte: 0b00000010,
    hint: '0000 0010 — 2 Takte: liest RAM[ADR] nach Z',
  },
  {
    id: 'store_mem',
    label: 'STORE (Z → RAM[ADR])',
    byte: 0b00000011,
    hint: '0000 0011 — 2 Takte: schreibt Z nach RAM[ADR] (/WE nur in 2. Takthälfte)',
  },
  {
    id: 'z_to_c',
    label: 'Z → C',
    byte: 0b01010000,
    hint: '010 1 0 000 — Zwischenregister Z nach C',
  },
  {
    id: 'alu_ab',
    label: 'ALU (G-Op) B',
    byte: 0b00001001,
    hint: '000 0 1 001 — A (Op aus G) Bus → Z & Flags',
    suggestedRegs: { A: 3, B: 5, G: 0 },
  },
  {
    id: 'mov_ag',
    label: 'MOV C, A',
    byte: 0b01011000,
    hint: '010 1 1 000 — A über 74HC244-Buffer auf Bus',
    suggestedRegs: { A: 9 },
  },
  {
    id: 'jnz_next',
    label: 'JNZ next',
    byte: 0b00100000,
    hint: '001 000 00 — springt zum nächsten Byte, wenn Zero = 0',
    suggestedZero: 0,
  },
  {
    id: 'jz_next',
    label: 'JZ next',
    byte: 0b00100001,
    hint: '001 000 01 — springt zum nächsten Byte, wenn Zero = 1',
    suggestedZero: 1,
  },
  {
    id: 'jc_next',
    label: 'JC next',
    byte: 0b00100010,
    hint: '001 000 10 — springt zum nächsten Byte, wenn Carry = 1',
    suggestedCarry: 1,
  },
  {
    id: 'jnc_next',
    label: 'JNC next',
    byte: 0b00100101,
    hint: '001 001 01 — springt zum nächsten Byte, wenn Carry = 0',
    suggestedCarry: 0,
  },
  {
    id: 'jmp_next',
    label: 'JMP next',
    byte: 0b00100011,
    hint: '001 000 11 — springt immer zur 8-Bit-Adresse im nächsten Byte',
  },
  {
    id: 'jmp_h',
    label: 'JMP H',
    byte: 0b00100100,
    hint: '001 001 00 — springt direkt zur Adresse in Register H',
    suggestedRegs: { H: 18 },
  },
];

export const EXAMPLE_PROGRAMS: ExampleProgram[] = [
  {
    id: 'add_and_mov',
    title: 'Addieren & Kopieren',
    description:
      'Lädt 3 und 5 per Konstante in A und B, addiert, speichert das Ergebnis in C und H und springt per JMP H auf Adresse 10.',
    source: `; Addieren mit Konstanten und ALU
KONST 0        ; 0 -> Z (Operation ADD)
GETZ G         ; G = 0 (ADD mit Carry)
KONST 3        ; 3 -> Z
GETZ A         ; A = 3
KONST 5        ; 5 -> Z
GETZ B         ; B = 5
ALU B          ; A + B = 8 -> Z, Flags aktualisieren
GETZ C         ; C = 8
MOV H, C       ; H = C (8)
JMP 10         ; 2-Byte-Sprung auf Adresse 10 (Endlosschleife)`,
  },
  {
    id: 'jump_test',
    title: '2-Byte-Sprung & JMP H',
    description:
      'Demonstriert beide neuen Sprünge: JMP next (00100011 + Adressbyte) überspringt Befehle, danach springt JMP H (00100100) zu Adresse 18.',
    source: `; 2-Byte-Sprung zur Adresse 4 (überspringt 2 und 3)
JMP 4          ; 00100011 + 00000100 (Adresse 4)
KONST 15       ; Adresse 2: wird übersprungen!
GETZ F         ; Adresse 3: wird übersprungen!
KONSTH 1       ; Adresse 4: oberes Nibble 1 (16)
KONST 2        ; Adresse 5: unteres Nibble 2 -> Z = 18
GETZ H         ; Adresse 6: H = 18
JMP H          ; Adresse 7: 00100100 -> springt direkt nach Adresse 18`,
  },
  {
    id: 'countdown',
    title: 'Schleife mit SUB & JZ',
    description:
      'Zählt Register A in einer Schleife von 4 bis 0 herunter. Bei 0 springt JZ next (00100001 + Adressbyte) aus der Schleife.',
    source: `; Countdown-Schleife: A zählt 4 -> 3 -> 2 -> 1 -> 0
KONST 1        ; 0: Operation 1 = SUB
GETZ G         ; 1: G = 1 (SUB)
KONST 4        ; 2: Startwert 4
GETZ A         ; 3: A = 4
KONST 1        ; 4: Schrittweite 1
GETZ B         ; 5: B = 1
ALU B          ; 6: A - 1 -> Z, Zero/Carry setzen
GETZ A         ; 7: A aktualisieren
JZ 12          ; 8-9: Wenn Zero=1, raus zu Adresse 12
JMP 6          ; 10-11: Sonst zurück nach Adresse 6
; (Adresse 12) fertig!`,
  },
  {
    id: 'load_store_demo',
    title: 'RAM: LOAD & STORE',
    description:
      'Schreibt 0x35 (53) per STORE an RAM-Adresse 20, löscht Z, liest RAM[20] per LOAD wieder zurück in Z und gibt den Wert an OUT (LEDs) aus.',
    source: `; Testprogramm für ZALL, ADR, LOAD und STORE
KONSTH 1       ; 0: Z[7:4] = 1 (16)
KONST 4        ; 1: Z[3:0] = 4 -> Z = 20
GETZ B         ; 2: B = 20 (Zieladresse im RAM)
ADR B          ; 3: ADR = 20
KONSTH 3       ; 4: Z[7:4] = 3 (48)
KONST 5        ; 5: Z[3:0] = 5 -> Z = 53 (0x35)
STORE          ; 6: RAM[20] <- 53 (2 Takte, /WE=0 in 2. Hälfte)
KONSTH 0       ; 7: Z[7:4] = 0
KONST 0        ; 8: Z = 0 (Prüfung, dass LOAD echt liest)
LOAD           ; 9: Z <- RAM[20] = 53 (2 Takte)
GETZ C         ; 10: C = 53
OUT C          ; 11: LEDs zeigen 0011 0101 (53)
ZALL C         ; 12: alle 8 Bit von C -> Z (Test ZALL)
HALT           ; 13: Stopp`,
  },
  {
    id: 'new_ops_demo',
    title: 'SHR8, INC/DEC ADR & JNZ/JNC',
    description:
      'Schiebt 0b10101010 per SHR8 nach rechts, zählt die RAM-Adresse per INC ADR / DEC ADR weiter und nutzt JNZ sowie JNC.',
    source: `; Demo: SHR8, INC ADR, DEC ADR, JNZ & JNC
KONSTH 10      ; 0: 1010xxxx
KONST 10       ; 1: 10101010 (170)
GETZ B         ; 2: B = 170
ADR B          ; 3: ADR = 170
INC ADR        ; 4: ADR = 171
DEC ADR        ; 5: ADR = 170
SHR8 B         ; 6: Z = 01010101 (85), Carry=0, Zero=0
GETZ C         ; 7: C = 85
JNC 11         ; 8-9: Carry=0 -> springe zu Adresse 11
HALT           ; 10: wird übersprungen
OUT C          ; 11: LEDs zeigen 0101 0101 (85)
SHR8 C         ; 12: Z = 00101010 (42), Carry=1, Zero=0
JNZ 16         ; 13-14: Zero=0 -> springe zu Adresse 16
HALT           ; 15: wird übersprungen
GETZ D         ; 16: D = 42
OUT D          ; 17: LEDs zeigen 0010 1010 (42)
HALT           ; 18: Stopp`,
  },
];

export interface ComponentInfo {
  id: ComponentId;
  title: string;
  chip: string;
  summary: string;
  details: string[];
}

export const COMPONENT_INFO: Record<ComponentId, ComponentInfo> = {
  pc: {
    id: 'pc',
    title: 'Zähler (PC)',
    chip: '2× 74HC163',
    summary: 'Liefert die Befehlsadresse (A0–A7) an den RAM-Adress-Mux (2× 74HC157).',
    details: [
      'Zwei 4-Bit-Zähler hintereinander ergeben 8 Bit (256 Adressen).',
      'Ohne Sprung (/LOAD = 1) und mit EN = 1 zählt er bei jeder steigenden Taktflanke um 1 weiter.',
      'Während LOAD/STORE Takt 2 ist EN = /MEM = 0 — der Zähler wartet und hält PC+1 fest.',
      'Bei /LOAD = 0 übernimmt er synchron bei der nächsten Taktflanke die Zahl vom Datenbus (Jump).',
    ],
  },
  ram: {
    id: 'ram',
    title: 'RAM (Programm & Daten)',
    chip: '6116 (2 KB SRAM)',
    summary: 'Speichert Befehle und Daten an den Adressen 0–255 (A0–A7).',
    details: [
      'Die Adresse A0–A7 kommt vom RAM-Adress-Mux: normalerweise vom Zähler PC, bei LOAD/STORE Takt 2 vom Adressregister ADR.',
      'A8 bis A10 liegen fest auf GND, /CS liegt fest auf GND.',
      '/OE = storeActive (0 beim Lesen/LOAD, 1 bei STORE Takt 2, damit die I/O-Pins hochohmig sind).',
      '/WE = NAND(FF S2, sysClk): nur in der zweiten Takthälfte (HIGH) von STORE Takt 2 auf Low — dann wird Z über den Puffer 74HC244 (Bus→RAM) gespeichert.',
    ],
  },
  ramAddrMux: {
    id: 'ramAddrMux',
    title: 'RAM-Adress-Umschalter',
    chip: '2× 74HC157',
    summary: 'Schaltet A0–A7 des 6116-RAMs zwischen PC (normal) und Adressregister ADR (LOAD/STORE Takt 2) um.',
    details: [
      'Eingang A: 8 Bit vom Programmzähler PC (A0–A7).',
      'Eingang B: 8 Bit vom Adressregister ADR (2× 74HC193).',
      'Auswahl S = memPhase = OR(FF L, FF S, FF S2): bei 0 liest das RAM Befehle, bei 1 adressiert es die Datenstelle für LOAD/STORE.',
      '/E liegt fest auf GND.',
    ],
  },
  ramWriteBuf: {
    id: 'ramWriteBuf',
    title: 'Schreibpuffer Bus → RAM',
    chip: '74HC244',
    summary: 'Eigener Tri-State-Puffer, der bei STORE Takt 2 die 8 Bit vom Datenbus (Z) in die RAM-I/O-Leitungen treibt.',
    details: [
      'Eingang hängt direkt am 8-Bit-Datenbus (D0–D7).',
      'Ausgang liegt an den I/O-Leitungen des 6116-RAMs (vor der 8×-UND-Befehlssperre).',
      '/OE = NOT(storeActive): nur während STORE Takt 2 auf Low (offen); sonst hochohmig (Hi-Z), damit kein Kurzschluss mit dem RAM entsteht.',
    ],
  },
  adrReg: {
    id: 'adrReg',
    title: 'Adressregister (ADR)',
    chip: '2× 74HC193 (Vor-/Rückwärtszähler)',
    summary: 'Speichert bei ADR zzz (111 01 zzz) eine 8-Bit-Adresse und zählt bei INC ADR / DEC ADR direkt hoch oder runter.',
    details: [
      'D0–D7 hängen parallel am 8-Bit-Datenbus und werden bei /LOAD = CLK ADR synchron geladen.',
      'INC ADR (0000 0100) gibt einen Zählimpuls auf UP; DEC ADR (0000 0101) gibt einen Zählimpuls auf DN (mit Überlauf 255 ↔ 0).',
      'Q0–Q7 laufen dauerhaft direkt an Eingang B des RAM-Adress-Mux (2× 74HC157), nicht auf den Datenbus.',
      'Z, Carry-FF, Zero-FF und alle Register A–H bleiben bei ADR, INC ADR und DEC ADR unverändert.',
    ],
  },
  detAdrZall: {
    id: 'detAdrZall',
    title: 'Erkenner ZALL & ADR',
    chip: '2× NOR4 + 2× NAND + OR + NOT',
    summary: 'Erkennt 110 01 zzz (ZALL: 8 Bit → Z) und 111 01 zzz (ADR: 8 Bit → Adressregister).',
    details: [
      'ZALL (110 01 zzz): /ZALL = NAND(NOR4(!B1, !B2, B3, B4), B5). Aktiviert zusammen mit /FF L über /ZALL_LOAD die volle 8-Bit-Übernahme in Z.',
      'ADR (111 01 zzz): /ADR = NAND(NOR4(!B1, !B2, !B3, B4), B5). Taktet das Adressregister über CLK ADR = sysClk ODER /ADR.',
      'Beide lassen das Quellregister (EI = 0) sowie Carry- und Zero-FF unverändert.',
    ],
  },
  memLogic: {
    id: 'memLogic',
    title: 'Speicher-Steuerlogik (LOAD & STORE)',
    chip: '2× 74HC74 + NOR4/UND/NAND + RC-Reset',
    summary: 'Steuert die 2-Takt-Abläufe für LOAD (0000 0010) und STORE (0000 0011) über Flip-Flops mit Einschalt-Reset.',
    details: [
      'FF L (LOAD): D = loadHit, CLK = sysClk↑. Setzt in Takt 2 loadPhase = 1 → öffnet 74HC244 (RAM→Bus), schaltet ADR auf RAM und taktet alle 8 Bit nach Z.',
      'FF S (STORE): D = storeHit, CLK = sysClk↑. FF S2: D = FF S, CLK = !sysClk↑ (fallende Flanke).',
      'storeActive = FF S OR FF S2 hält ADR, Z→Bus und 74HC244 (Bus→RAM) in Takt 2 stabil; /WE = NAND(FF S2, sysClk) ist NUR in der 2. Takthälfte (CLK = 1) auf Low.',
      '/POR (Power-On Reset, 10 kΩ + 1 µF an /CLR) setzt FF L, FF S, FF S2, FF J und FF A beim Einschalten zuverlässig auf 0.',
    ],
  },
  inputDecoder: {
    id: 'inputDecoder',
    title: 'Input-Decoder',
    chip: '74HC138',
    summary: 'Wählt aus Bit 1–3, welches Register bei der Taktflanke speichert.',
    details: [
      'A, B, C hängen an Bit 3, 2, 1 (Input-Bits xxx).',
      'G1 hängt an Bit 4 (Input-Enable EI). Bei EI = 0 bleiben alle Ausgänge Y0–Y7 High — kein Register speichert.',
      '/G2A hängt am Takt, /G2B an GND. In der Low-Phase geht der gewählte Ausgang auf Low und steigt exakt mit der Taktflanke auf High.',
      'Y0 bis Y7 gehen direkt an CLK (Pin 11) der Register A bis H.',
    ],
  },
  outputDecoder: {
    id: 'outputDecoder',
    title: 'Output-Decoder',
    chip: '74HC138',
    summary: 'Schaltet genau ein Register (Bit 6–8) auf den Datenbus.',
    details: [
      'A, B, C hängen an Bit 8, 7, 6 (Output-Bits zzz).',
      'G1 hängt an OR(Bit 5, SHR8): bei EO = 1 oder während SHR8 (010 00 zzz) wird Register zzz freigegeben.',
      '/G2A und /G2B liegen fest auf GND. Der aktive Ausgang ist Low und passt direkt auf /OE (aktiv Low).',
      'Y1–Y5 und Y7 gehen an /OE von B–F und H; Y0 und Y6 gehen an die 74HC244-Buffer von A und G.',
    ],
  },
  regs: {
    id: 'regs',
    title: 'Register A–H',
    chip: '8× 74HC574',
    summary: 'Acht 8-Bit-Speicherregister am gemeinsamen Datenbus.',
    details: [
      'Alle Eingänge D0–D7 hängen parallel am Datenbus. Gespeichert wird nur bei dem Register, dessen CLK-Pin eine steigende Flanke vom Input-Decoder erhält.',
      'B bis F und H gehen über ihr eigenes /OE direkt an den Datenbus.',
      'A und G haben /OE fest auf GND (sie müssen dauernd an der ALU anliegen) und schreiben über je einen 74HC244-Buffer auf den Bus.',
      'Register G speichert in den unteren 3 Bit die aktuelle ALU-Operation (000–111).',
    ],
  },
  bufferA: {
    id: 'bufferA',
    title: 'Buffer A',
    chip: '74HC244',
    summary: 'Trennt Register A vom Datenbus ab, während A dauernd an der ALU liegt.',
    details: [
      'Die Ausgänge von A (/OE fest auf GND) speisen immer direkt den ersten ALU-Eingang.',
      'Nur wenn Y0 vom Output-Decoder auf Low geht, öffnet der 74HC244 das Tor zum Datenbus.',
      'Im gesperrten Zustand ist der Ausgang hochohmig (abgetrennt) — anders als ein AND-Gatter entsteht kein Kurzschluss.',
    ],
  },
  bufferG: {
    id: 'bufferG',
    title: 'Buffer G',
    chip: '74HC244',
    summary: 'Trennt Register G vom Datenbus ab, während G dauernd OP0–OP2 der ALU liefert.',
    details: [
      'Die unteren 3 Bit von G liegen permanent an den Operations-Auswahlpins (OP0–OP2) der ALU.',
      'Soll G gelesen oder kopiert werden (z. B. MOV B, G), schaltet Y6 vom Output-Decoder den Buffer auf den Datenbus frei.',
    ],
  },
  alu: {
    id: 'alu',
    title: 'ALU (4-Bit)',
    chip: 'Deine Recheneinheit',
    summary: 'Rechnet kontinuierlich A (Op aus G) Bus und liefert Ergebnis plus Übertrag.',
    details: [
      'Eingang 1: untere 4 Bit von Register A (permanent).',
      'Eingang 2: untere 4 Bit vom Datenbus.',
      'Operation OP0–OP2: untere 3 Bit von Register G (000=ADD, 001=SUB, 010=INC, 011=DEC, 100=AND, 101=OR, 110=XOR, 111=SHR).',
      'Carry-In (Cin): Ausgang Q des Carry-Flip-Flops.',
      'Die ALU rechnet immer mit; gespeichert wird ihr Ergebnis aber nur bei Befehl 00001 zzz.',
    ],
  },
  mux157: {
    id: 'mux157',
    title: 'Umschalter (WAHL, DIR, LO, ALL, HI & SHR8)',
    chip: '7× 74HC157',
    summary: 'Sieben 4-Bit-Umschalter lenken Bus[3:0], Bus[7:4], ALU, Konstanten und SHR8 sauber in beide Hälften von Z.',
    details: [
      '74HC157 (WAHL): wählt Bus[3:0] (S=0) oder Bus[7:4] (S=1 bei ZHH, ZLH, ZALL, LOAD). Speist ALU B, 157 DIR (B) und 74HC157 HI (A).',
      '157 DIR: wählt ALU-Ergebnis R0–R3 (S=0) oder direkt das Ergebnis von WAHL (S=1 bei ZLH/ZLL).',
      '74HC157 (LO): wählt Ausgang von 157 DIR (S_LO=0) oder Konstante LO 11x00xxx (S_LO=1).',
      '157 ALL: wählt Ausgang von LO (S=0) oder direkt Bus[3:0] (S=1 bei ZALL / LOAD Takt 2).',
      '74HC157 (HI): wählt Ausgang von WAHL (S_HI=0: ZHI, ZHH, ZALL, LOAD) oder Konstante HI 10x00xxx (S_HI=1).',
      'SHR8-Umschalter (2× 74HC157): schaltet bei SHR8 (010 00 zzz) das verschobene Byte 0 → D7..D1 → D0 vor beide Hälften von Z.',
    ],
  },
  zReg: {
    id: 'zReg',
    title: 'Zwischenregister Z',
    chip: '2× 4-Bit (8 Bit gesamt)',
    summary: 'Hält das 8-Bit-Zwischenergebnis aus zwei unabhängig getakteten 4-Bit-Hälften.',
    details: [
      'D0–D3 kommen über 157 ALL und SHR8-Umschalter (ALU, KONST, ZLH, ZLL, ZALL, LOAD Takt 2 oder SHR8).',
      'D4–D7 kommen über 157 HI und SHR8-Umschalter (KONSTH, ZHI, ZHH, ZALL, LOAD Takt 2 oder SHR8).',
      'So lassen sich sowohl einzelne Nibbles als auch komplette 8-Bit-Bytes verschieben oder aus Registern bzw. dem RAM übernehmen.',
      '/OE kommt vom Erkenner xxx1 0000 ODER STORE Takt 2 (damit Z beim Schreiben auf dem Bus liegt).',
    ],
  },
  zeroNor: {
    id: 'zeroNor',
    title: 'Zero-Erkennung',
    chip: '4-fach-NOR (z. B. 74HC4002)',
    summary: 'Prüft, ob alle 4 Ergebnisbits der ALU gleich 0 sind (für SHR8 gibt es parallel ein NOR8).',
    details: [
      'Die 4 Ergebnisbits R0 bis R3 der ALU gehen in ein 4-fach-NOR.',
      'Der Ausgang ist genau dann 1, wenn R0 = R1 = R2 = R3 = 0.',
      'Der Übertrag (Cout) wird bewusst ignoriert, sonst wäre 15 + 1 = 16 (Ergebnis 0 mit Carry) nicht Zero.',
    ],
  },
  carryFF: {
    id: 'carryFF',
    title: 'Carry-Flip-Flop',
    chip: '74HC74 (Hälfte 1) + C-MUX',
    summary: 'Speichert den Übertrag der letzten ALU-Rechnung oder das herausgeschobene Bit 0 bei SHR8.',
    details: [
      'D-Eingang kommt vom C-MUX (74HC157): bei ALU = Cout, bei SHR8 = Bus[0].',
      'CLK: CLK Flags (Takt ODER (/ALU UND /SHR8)). Konstanten, MOV, ZALL, ADR und INC/DEC ADR ändern Carry nicht.',
      'Q geht an Cin der ALU und an D2 (JC) des 74HC151; /Q geht an D5 (JNC) des 74HC151.',
      '/PRE und /CLR liegen im Normalbetrieb auf +5 V.',
    ],
  },
  zeroFF: {
    id: 'zeroFF',
    title: 'Zero-Flip-Flop',
    chip: '74HC74 (Hälfte 2) + Z0-MUX',
    summary: 'Speichert nach ALU-Rechnung oder SHR8, ob das Ergebnis 0 war.',
    details: [
      'D-Eingang kommt vom Z0-MUX (74HC157): bei ALU = NOR4(R0–R3), bei SHR8 = NOR8(Bus >> 1).',
      'CLK: derselbe Takt CLK Flags wie beim Carry-Flip-Flop.',
      'Q geht an D1 (JZ) des 74HC151; /Q geht an D0 (JNZ) des 74HC151.',
      'Wird nur bei ALU (00001 zzz) oder SHR8 (01000 zzz) neu geschrieben.',
    ],
  },
  detZ: {
    id: 'detZ',
    title: 'Erkenner Z auf Bus',
    chip: '4-fach-NOR + NAND',
    summary: 'Erkennt xxx1 0000 und schaltet Z (/OE) auf den Datenbus.',
    details: [
      'Das 4-fach-NOR prüft Bit 5, 6, 7 und 8: Ausgang ist 1, wenn alle vier 0 sind (also EO = 0 und zzz = 000).',
      'Das NAND verknüpft diesen Ausgang mit Bit 4 (EI).',
      'Bei Treffer (xxx1 0000) ist der Ausgang Low — das passt direkt auf /OE von Z.',
    ],
  },
  detAlu: {
    id: 'detAlu',
    title: 'Erkenner 00001',
    chip: '4-fach-NOR + NAND',
    summary: 'Erkennt den ALU-Rechenbefehl 00001 zzz.',
    details: [
      'Das 4-fach-NOR prüft Bit 1, 2, 3 und 4: Ausgang ist 1, wenn alle vier 0 sind.',
      'Das NAND verknüpft diesen Ausgang mit Bit 5 (EO = 1).',
      'Bei Treffer ist ALU-Treffer Low und gibt Z, Carry-FF und Zero-FF für die Taktflanke frei.',
    ],
  },
  detConst: {
    id: 'detConst',
    title: 'Erkenner Konstante (LO & HI)',
    chip: 'NOR + 2× NAND3 + 2× NOT',
    summary: 'Erkennt 11x00xxx (untere 4 Bit von Z) und 10x00xxx (obere 4 Bit von Z) und steuert beide Umschalter.',
    details: [
      'Das gemeinsame NOR prüft Bit 4 und Bit 5 (EI = 0, EO = 0).',
      'NAND3 #1 (11x00xxx) → /LO für CLK Z_LO und NOT → S_LO am 74HC157 LO.',
      'NAND3 #2 (10x00xxx) → /HI für CLK Z_HI und NOT → S_HI am 74HC157 HI.',
    ],
  },
  detZHi: {
    id: 'detZHi',
    title: 'Erkenner 00101 (ZHI)',
    chip: 'NOR3 + NAND3',
    summary: 'Erkennt 001 01 zzz und kopiert Bus[3:0] in die oberen 4 Bit von Z (Z[7:4]).',
    details: [
      'Bit 5 = 1 schaltet den Output-Decoder ein, sodass Register zzz auf dem Datenbus liegt.',
      'NOR3(B1, B2, B4) und NAND3(NOR, B3, B5) erzeugen /ZHI = 0 bei genau 001 01 zzz.',
      '/ZHI gibt zusammen mit /HI und /ZHH per UND3 den Takt CLK Z_HI frei; Z[3:0] und Flags bleiben unverändert.',
    ],
  },
  detZDir: {
    id: 'detZDir',
    title: 'Erkenner ZHH · ZLH · ZLL',
    chip: 'Steuerlogik (Bit 1–5)',
    summary: 'Steuert die Nibble-Direktkopien zwischen Datenbus und Zwischenregister Z ohne ALU.',
    details: [
      'ZHH (010 01 zzz): schaltet WAHL auf Bus[7:4] und taktet Z[7:4] (obere 4 → obere 4 Bit).',
      'ZLH (011 01 zzz): schaltet WAHL auf Bus[7:4] und 157 DIR auf direkt, taktet Z[3:0] (obere 4 → untere 4 Bit).',
      'ZLL (100 01 zzz): lässt WAHL auf Bus[3:0], schaltet 157 DIR auf direkt und taktet Z[3:0] (untere 4 → untere 4 Bit).',
      'Carry-FF und Zero-FF bleiben bei allen drei Befehlen unverändert.',
    ],
  },
  detShr8: {
    id: 'detShr8',
    title: 'Erkenner SHR8 (01000) & Umschalter',
    chip: 'NOR4 + NAND + 2× 74HC157 + NOR8',
    summary: 'Erkennt 010 00 zzz, schiebt alle 8 Bit von Register zzz um 1 nach rechts in Z und aktualisiert Carry & Zero.',
    details: [
      'Prüft Bit 1–5 = 01000 und erzeugt /SHR8 (aktiv Low).',
      'Schaltet über OR(B5, SHR8) den Output-Decoder (G1) frei, damit Register zzz auf den Datenbus gelegt wird.',
      '2× 74HC157 speisen Z mit (0, Bus7..Bus1) — das alte Bit 0 geht über C-MUX in Carry-FF, NOR8(Ergebnis) geht über Z0-MUX in Zero-FF.',
      'Das Quellregister zzz selbst bleibt unverändert.',
    ],
  },
  outReg: {
    id: 'outReg',
    title: 'Ausgaberegister (OUT)',
    chip: '74HC574 + 8 LEDs',
    summary: 'Speichert bei Befehl OUT (101 01 zzz) den 8-Bit-Wert vom Datenbus und zeigt ihn dauerhaft an 8 LEDs.',
    details: [
      'D0–D7 hängen parallel am Datenbus; /OE liegt fest auf GND, sodass Q7–Q0 immer leuchten.',
      'CLK = Systemtakt ODER /OUT: Speichert exakt bei der steigenden Flanke eines OUT-Befehls.',
      'Jeder Ausgang Q0–Q7 treibt eine LED mit Vorwiderstand (330 Ω) nach GND.',
    ],
  },
  detOut: {
    id: 'detOut',
    title: 'Erkenner OUT (10101)',
    chip: '2× NOT + NOR4 + NAND + OR',
    summary: 'Erkennt 101 01 zzz und erzeugt das Taktsignal CLK OUT für das Ausgaberegister.',
    details: [
      'NOR4 prüft (!Bit 1, Bit 2, !Bit 3, Bit 4) → 1 bei 1010.',
      'NAND verknüpft diesen Ausgang mit Bit 5 (EO = 1) → aktiv-Low /OUT = 0.',
      'Das OR-Gatter darunter verknüpft /OUT mit dem Systemtakt (sys) zu CLK OUT.',
    ],
  },
  detHalt: {
    id: 'detHalt',
    title: 'Erkenner HALT & WEITER',
    chip: '2× NOR4 + 2× UND + NOT + OR',
    summary: 'Erkennt 0000 0001 und hält den Systemtakt auf HIGH fest, bis WEITER gedrückt wird.',
    details: [
      'NOR4 A prüft Bit 1–4 = 0000; NOR4 B prüft Bit 5–7 = 000 und !Bit 8 = 0 (also Bit 8 = 1).',
      'UND verknüpft HALT mit dem WEITER-Taster (Pull-up: ungedrückt = 1, gedrückt = 0).',
      'Das finale ODER (TAKT ODER HALT) zieht den Systemtakt auf HIGH — es entsteht keine steigende Flanke mehr.',
    ],
  },
  clockLogic: {
    id: 'clockLogic',
    title: 'Takt-Logik',
    chip: 'UND6/UND5/UND2 + 3× OR (74HC08 + 74HC32)',
    summary: 'Erzeugt getrennte Taktsignale für Z unten, Z oben und die Flags aus dem Systemtakt.',
    details: [
      'UND6 (LO) verknüpft /ALU, /LO, /ZLH, /ZLL, /ZALL_LOAD und /SHR8; danach folgt OR mit dem Systemtakt (CLK Z_LO).',
      'UND5 (HI) verknüpft /ZHI, /HI, /ZHH, /ZALL_LOAD und /SHR8; danach folgt OR mit dem Systemtakt (CLK Z_HI).',
      'UND2 (FF) verknüpft /ALU und /SHR8; danach folgt OR mit dem Systemtakt (CLK Flags). Carry und Zero ändern sich nur bei ALU oder SHR8.',
    ],
  },
  jumpLogic: {
    id: 'jumpLogic',
    title: 'Sprung-Logik (001 00...)',
    chip: '8:1 Mux (74HC151) + ADDR-FF + JMP H',
    summary: 'Steuert die 2-Byte-Sprünge (JNZ, JZ, JC, JMP next, JNC) mit Adress-Phase und den Direktsprung JMP H.',
    details: [
      '74HC151 (Auswahl Bit 6–8): D0 = /Zero (000: JNZ), D1 = Zero (001: JZ), D2 = Carry (010: JC), D3 = +5 V (011: JMP next), D4 = 0 (100: JMP H), D5 = /Carry (101: JNC).',
      'Das ADDR-Phase-FF (fetchAddr) speichert für den nächsten Taktzyklus, dass RAM[PC+1] eine reine 8-Bit-Adresse ist — alle Decoder, Register, Z und Flags bleiben gesperrt.',
      'War die Bedingung 1 (pendingJump=1), geht /LOAD=0 und der PC lädt direkt die 8-Bit-Adresse aus dem RAM. War sie 0, wird das Adress-Byte übersprungen.',
      '001 001 00 (JMP H): Schaltet Register H direkt auf den Bus und zieht /LOAD=0 → springt in 1 Takt an die Adresse in H.',
    ],
  },
};

export interface ExplanationSection {
  title: string;
  signal: string;
  paragraphs: string[];
}

export const EXPLANATION_SECTIONS: ExplanationSection[] = [
  {
    title: 'Speicher-Befehle: ZALL, ADR, INC/DEC ADR, LOAD & STORE',
    signal: '110 01 zzz · 111 01 zzz · 0000 010x · 0000 0010 · 0000 0011',
    paragraphs: [
      'ZALL (110 01 zzz) legt Register zzz über den Output-Decoder auf den Bus. Ein gemeinsames Signal /ZALL_LOAD = /ZALL UND /FF L schaltet WAHL auf Bus[7:4] (für Z[7:4]) und den 157 ALL auf Bus[3:0] (für Z[3:0]) und taktet beide Hälften von Z gleichzeitig.',
      'ADR (111 01 zzz) lädt alle 8 Bit von Register zzz in das Adressregister ADR (2× 74HC193 Vor-/Rückwärtszähler, /LOAD = sysClk ODER /ADR). INC ADR (0000 0100) und DEC ADR (0000 0101) nutzen denselben Chip über UP und DN — sie zählen ADR direkt um +1 oder −1 (mit Überlauf 255 ↔ 0), ohne Z, Flags oder Register anzufassen.',
      'LOAD (0000 0010) läuft in 2 Takten über FF L (74HC74): Takt 1 setzt FF L und zählt PC+1. Takt 2 sperrt den Befehlsbus über NOR(FF A, memPhase), hält PC mit EN = 0 an, schaltet ADR über den RAM-Adress-Mux (2× 74HC157) an A0–A7, öffnet den Puffer 74HC244 (RAM→Bus) und speichert RAM[ADR] über /ZALL_LOAD komplett nach Z.',
      'STORE (0000 0011) läuft in 2 Takten über FF S und FF S2 (74HC74, FF S2 getaktet mit !sysClk): Takt 1 setzt FF S und zählt PC+1. In Takt 2 hält storeActive = FF S OR FF S2 den Befehlsbus gesperrt, PC auf Hold, ADR am RAM, /OE des RAMs auf 1, Z auf dem Bus und den eigenen Schreibpuffer 74HC244 (Bus→RAM) offen. Das Schreibsignal /WE = NAND(FF S2, sysClk) wird ausschließlich in der zweiten Takthälfte (CLK = 1) auf Low gezogen.',
      'Alle Phasen-Flip-Flops (FF A, FF J, FF L, FF S, FF S2) hängen an einer gemeinsamen Power-On-Reset-Leitung /POR (10 kΩ + 1 µF an /CLR), damit sie beim Einschalten sicher auf 0 stehen. Carry, Zero und Quellregister bleiben bei allen diesen Befehlen unverändert.',
    ],
  },
  {
    title: '8-Bit-Rechtsschieben: SHR8',
    signal: '010 00 zzz',
    paragraphs: [
      'SHR8 schiebt alle 8 Bit von Register zzz um eine Stelle nach rechts und speichert das Ergebnis in Z: Bit 7 wird 0, Bit 7→6 … Bit 1→0. Das herausfallende Bit 0 landet im Carry-FF; Zero-FF wird 1, wenn das komplette 8-Bit-Ergebnis 0 ist (NOR8).',
      'Der Erkenner 01000 schaltet über OR(B5, SHR8) den Output-Decoder (G1) frei, lenkt das verschobene Byte über 2× 74HC157 in beide Hälften von Z und führt Bit 0 bzw. NOR8 über C-MUX/Z0-MUX (74HC157) an Carry-FF und Zero-FF. Das Quellregister zzz bleibt unverändert.',
    ],
  },
  {
    title: 'Ausgabe an Leuchten und Anhalten',
    signal: '101 01 zzz (OUT) · 0000 0001 (HALT)',
    paragraphs: [
      'OUT: Ein 74HC574 liegt mit D0–D7 am Datenbus, /OE an GND, an Q0–Q7 je eine Leuchte mit Vorwiderstand (z. B. 330 Ω) nach GND. /OUT = NAND(NOR4(NOT Bit 1, Bit 2, NOT Bit 3, Bit 4), Bit 5). CLK = CLK ODER /OUT.',
      'HALT = NOR4(Bit 1–4) UND NOR4(Bit 5, 6, 7, NOT Bit 8). Systemtakt = Takt ODER HALT, dadurch bleibt er High und es folgt keine Flanke mehr.',
      'Weiter-Taste: HALT vor dem ODER per UND mit dem Tastersignal (Pull-up, gedrückt = Low) verknüpfen. Solange gedrückt, läuft der Takt weiter.',
    ],
  },
  {
    title: 'Befehle ZLH und ZLL: direkt nach Z[3:0]',
    signal: '011 01 zzz (obere 4 Bit) · 100 01 zzz (untere 4 Bit)',
    paragraphs: [
      'Ein weiterer 74HC157 vor dem Konstanten-Umschalter LO wählt ALU-Ergebnis (A) oder direkt den Ausgang des ersten Umschalters (B). Register A und G sowie die Flags werden nicht gebraucht.',
      'S des ersten Umschalters: NOR4(Bit 1, NOT Bit 2, Bit 4, GND) mit Bit 5 (NAND, NOT). /ZHH = NAND(S, NOT Bit 3), /ZLH = NAND(S, Bit 3), /ZLL = NAND(NOR4(NOT Bit 1, Bit 2, Bit 3, Bit 4), Bit 5).',
      'S des neuen Umschalters = NOT(/ZLH UND /ZLL). /ZLH und /ZLL gehen zusätzlich per UND in die Taktfreigabe von Z[3:0].',
    ],
  },
  {
    title: 'Befehl ZHH: obere 4 Bit nach Z[7:4]',
    signal: '010 01 zzz',
    paragraphs: [
      'Das Register zzz liegt auf dem Datenbus. Ein zusätzlicher 74HC157 vor dem ALU-Eingang B gibt dann die oberen statt der unteren 4 Bus-Bits weiter (A = Bus 0–3, B = Bus 4–7, /E an GND).',
      '/ZHH geht per UND in die Taktfreigabe von Z[7:4]. Die Erkennung steht im Abschnitt zu ZLH und ZLL.',
      'Z[3:0], Carry und Zero bleiben unverändert.',
    ],
  },
  {
    title: '1. RAM (6116) und Zähler (2× 74HC163)',
    signal: 'A0–A7 → RAM → Bit 1 bis Bit 8',
    paragraphs: [
      'Der Zähler besteht aus zwei 74HC163 (zusammen 8 Bit, also 256 Adressen) und sitzt direkt unter dem 6116-RAM. Seine Ausgänge QA bis QD treiben die Adressleitungen A0 bis A7 des RAMs; A8 bis A10 liegen fest auf GND.',
      'Das RAM liegt flach unten, seine 8 Datenleitungen (Bit 1 links bis Bit 8 rechts) laufen nach oben in den gemeinsamen 8-Leiter-Befehlsbus. Von diesen 8 Leitungen zweigen alle Decoder, der Umschalter 74HC157 und alle Steuer-Gatter direkt ab — es gibt keine getrennten, schwebenden Verbindungen.',
      'Bei jeder steigenden Taktflanke zählt der Zähler um 1 hoch. Nur wenn das Signal /LOAD auf Low liegt (Sprung), übernimmt er stattdessen die 8-Bit-Adresse, die gerade auf dem Datenbus anliegt.',
    ],
  },
  {
    title: '2. Input- und Output-Decoder (2× 74HC138)',
    signal: 'Bit 1–3, Bit 4 (EI), Bit 5 (EO), Bit 6–8',
    paragraphs: [
      'Die linken 3 Bits (Bit 1 bis 3, xxx) gehen an den Input-Decoder. Ist Bit 4 (Input-Enable EI) auf 1, schaltet der Decoder genau einen seiner Ausgänge Y0 bis Y7 auf Low, solange der Takt Low ist. Springt der Takt auf High, steigt dieser eine Ausgang wieder auf High — genau dieses Register übernimmt die Daten vom Bus.',
      'Die rechten 3 Bits (Bit 6 bis 8, zzz) gehen an den Output-Decoder. Ist Bit 5 (Output-Enable EO) auf 1, zieht er genau einen Ausgang auf Low und schaltet damit das gewählte Register auf den Datenbus.',
      'Ist EI = 0, bleiben alle Ausgänge des Input-Decoders High und kein Register speichert. Ist EO = 0, bleiben alle Ausgänge des Output-Decoders High und kein Register treibt den Bus.',
    ],
  },
  {
    title: '3. Register A bis H und die beiden Buffer (74HC244)',
    signal: '8× 74HC574 + 2× 74HC244',
    paragraphs: [
      'Alle 8 Register sind 74HC574 (8 Bit). Ihre Eingänge D0 bis D7 hängen parallel am Datenbus. Die Register B bis F und H hängen mit ihren Ausgängen direkt am Bus und werden über /OE (aktiv Low) vom Output-Decoder freigegeben.',
      'Register A muss dauernd am ersten Eingang der ALU liegen, und Register G muss dauernd die 3 Operationsbits (OP0–OP2) an die ALU liefern. Deshalb liegt /OE bei A und G fest auf GND. Damit sie den Datenbus nicht blockieren, sitzt hinter beiden ein 74HC244-Buffer, den Y0 (A) beziehungsweise Y6 (G) nur bei Bedarf auf den Bus schaltet.',
    ],
  },
  {
    title: '4. ALU, Umschalter (74HC157) und Zwischenregister Z',
    signal: 'A, Bus, G → ALU → 74HC157 → Z → Bus',
    paragraphs: [
      'Die 4-Bit-ALU rechnet ständig: Register A (untere 4 Bit) verknüpft mit dem Ausgang von 74HC157 (WAHL), gesteuert von Register G und Carry-In. Die unteren 4 Bit von Z erhalten ihren Wert über die Kette 157 DIR (ALU oder WAHL) → 74HC157 LO (oder Konstante) → 157 ALL (oder direkt Bus[3:0] bei ZALL/LOAD).',
      'Die oberen 4 Bit von Z erhalten ihren Wert über 74HC157 HI (WAHL oder KONSTH). Damit können sowohl einzelne Nibbles als auch komplette 8-Bit-Werte (ZALL und LOAD) ohne Berührung der Flags nach Z geladen werden.',
    ],
  },
  {
    title: '5. Erkenner Z auf Bus (xxx1 0000)',
    signal: 'NOR4(Bit 5–8) + NAND(Bit 4) + AND(/storeActive) → /OE Z',
    paragraphs: [
      'Dieser Erkenner sucht Bit 4 = 1 (EI = 1) und Bit 5 bis 8 = 0000 (EO = 0, zzz = 000). Ein 4-fach-NOR über Bit 5 bis 8 gibt 1 aus, wenn alle vier 0 sind. Das NAND danach verknüpft dieses Ergebnis mit Bit 4.',
      'Über ein anschließendes UND mit /storeActive wird /OE Z auch in Takt 2 von STORE auf Low gezogen, sodass Z seinen Wert über den Puffer 74HC244 (Bus→RAM) ins RAM schreiben kann.',
    ],
  },
  {
    title: '6. Erkenner 00001 (ALU-Befehl)',
    signal: 'NOR4(Bit 1–4) + NAND(Bit 5) → ALU-Treffer',
    paragraphs: [
      'Ein 4-fach-NOR über Bit 1 bis 4 ergibt 1, wenn alle vier Bits 0 sind. Das NAND verknüpft das mit Bit 5 (EO = 1). Bei einem Befehl 00001 zzz geht der Ausgang ALU-Treffer auf Low.',
      'Der ALU-Treffer sorgt dafür, dass nur bei einem echten Rechenbefehl das Ergebnis in Z sowie die beiden Flags (Carry und Zero) bei der steigenden Taktflanke gespeichert werden. Bei allen anderen Befehlen rechnet die ALU ins Leere.',
    ],
  },
  {
    title: '7. Erkenner Konstante (11x00xxx & 10x00xxx)',
    signal: 'NOR(4,5) + NAND3(LO / HI) → CLK Z_LO, CLK Z_HI & S',
    paragraphs: [
      'Ein NOR prüft, ob Bit 4 und Bit 5 beide 0 sind (EI = 0, EO = 0). Das erste 3-fach-NAND (74HC10) verknüpft NOR(4,5) mit Bit 1 = 1 und Bit 2 = 1 → aktiv-Low bei 11x00xxx (unteres Nibble Z[3:0]). Ein NOT-Gatter dreht das Signal zu S (High) für den 74HC157.',
      'Das zweite 3-fach-NAND verknüpft dasselbe NOR(4,5) mit Bit 1 = 1 und NOT(Bit 2) = 1 → aktiv-Low bei 10x00xxx (oberes Nibble Z[7:4]). Die 4 Konstantenbits (Bit 3, 6, 7, 8) gehen an D4–D7 von Z und werden über CLK Z_HI separat eingetaktet.',
    ],
  },
  {
    title: '8. Takt-Logik (OR-Gatter statt AND-Gatter)',
    signal: 'CLK Z_LO = sys OR (/ALU·/LO·/ZLH·/ZLL·/ZALL_LOAD·/SHR8) · CLK Z_HI = sys OR (/ZHI·/HI·/ZHH·/ZALL_LOAD·/SHR8)',
    paragraphs: [
      'Ein OR-Gatter mit dem Systemtakt bleibt immer auf High, solange sein zweiter Eingang High ist — es entsteht keine steigende Flanke, und der Chip behält seinen Wert. Erst wenn der zweite Eingang (aktiv Low) auf 0 geht, folgt der Ausgang in der Low-Phase dem Takt und erzeugt beim Sprung auf High genau eine steigende Flanke.',
      'Der Vorteil gegenüber einem AND-Gatter: Solange der Takt High ist, bleibt der OR-Ausgang fest auf 1, selbst wenn die Befehlsbits und Decoder kurz zittern. So entstehen keine Fehlauslösungen.',
      'Für CLK Z_LO werden /ALU, /LO, /ZLH, /ZLL, /ZALL_LOAD und /SHR8 per UND6 verknüpft; für CLK Z_HI werden /ZHI, /HI, /ZHH, /ZALL_LOAD und /SHR8 per UND5 verknüpft. Carry und Zero hängen über UND2(/ALU, /SHR8) und OR an Systemtakt.',
    ],
  },
  {
    title: '9. Carry- und Zero-Flip-Flop (74HC74 + MUX)',
    signal: 'C-MUX → Carry-FF · Z0-MUX → Zero-FF',
    paragraphs: [
      'Das Carry-Flip-Flop übernimmt an der steigenden Flanke von CLK Flags über den C-MUX entweder Cout der ALU oder Bus[0] (bei SHR8). Sein Q geht an Cin der ALU und D2 (JC) des 74HC151; sein /Q geht an D5 (JNC).',
      'Das Zero-Flip-Flop arbeitet parallel mit demselben Takt CLK Flags. Sein D-Eingang kommt über den Z0-MUX entweder vom NOR4(R0–R3) der ALU oder vom NOR8 des SHR8-Ergebnisses. Sein Q geht an D1 (JZ), sein /Q an D0 (JNZ) des 74HC151.',
    ],
  },
  {
    title: '10. Sprung-Logik (8:1-Mux 74HC151 & JMP H)',
    signal: '8:1-Mux(Bit 6,7,8) + ADDR-Phase-FF · JMP H → /LOAD',
    paragraphs: [
      'Der 74HC151 wertet Bit 6, 7 und 8 aus: D0 = /Zero (000: JNZ next), D1 = Zero (001: JZ next), D2 = Carry (010: JC next), D3 = +5 V (011: JMP next), D4 = 0 (100: JMP H, 1-Takt-Direktsprung) und D5 = /Carry (101: JNC next).',
      'Bei den 2-Byte-Sprüngen (JNZ, JZ, JC, JMP next, JNC) wird die Bedingung im ersten Takt im Sprung-FF gespeichert und das ADDR-Phase-FF auf 1 gesetzt. Im zweiten Takt sind alle Decoder, Z und Flags gesperrt — RAM[PC+1] ist eine reine 8-Bit-Adresse.',
      'Der 1-Byte-Befehl 001 001 00 (JMP H) legt Register H direkt auf den Datenbus und zieht /LOAD auf Low, sodass der PC bei der Taktflanke sofort zur Adresse in H springt.',
    ],
  },
];

export const PARTS_LIST = [
  { name: '6116 (DIP-24, schmal)', qty: '1', role: 'Statisches RAM, 2048 Bytes (A0–A7 genutzt, Lesen & Schreiben)' },
  { name: '74HC163N', qty: '2', role: '4-Bit-Zähler (PC mit /LOAD, ENP/ENT und /CLR)' },
  { name: '74HC193N', qty: '2', role: 'Adressregister ADR (Vor-/Rückwärtszähler mit /LOAD, UP für INC ADR, DN für DEC ADR)' },
  { name: '74HC574N', qty: '11', role: '8 Register (A–H), Z (2×4 Bit) & Ausgaberegister (OUT)' },
  { name: '74HC244N', qty: '4', role: 'Buffer für A, G, RAM→Bus (Jump/LOAD) & Bus→RAM (STORE)' },
  { name: 'LED + 330 Ω', qty: '8', role: 'Anzeige am Ausgaberegister' },
  { name: 'Taster + Pull-up (Weiter)', qty: '1', role: 'Hebt HALT auf, solange gedrückt' },
  { name: '74HC138N', qty: '2', role: 'Input-Decoder und Output-Decoder' },
  { name: '74HC157N', qty: '10', role: '5× Z-Pfad + 2× RAM-Adress-Mux + 2× SHR8-Umschalter + 1× Flag-MUX (C-MUX/Z0-MUX)' },
  { name: '74HC151N', qty: '1', role: '8:1-Wähler für Sprungbedingungen (JNZ, JZ, JC, JMP next, JNC)' },
  { name: '74HC74N', qty: '4', role: '8 D-Flip-Flops (Carry, Zero, FF J, FF A, FF L, FF S, FF S2 + Reserve)' },
  { name: '74HC10N', qty: '2', role: '3-fach-NAND (Konst LO/HI, ZHI, ZALL/WAHL-Steuerung)' },
  { name: '74HC4002N', qty: '6', role: '4-fach-NOR (Zero, NOR8 für SHR8, Z→Bus, ALU, OUT, HALT, ZALL, ADR, LOAD, STORE)' },
  { name: '74HC02N', qty: '1', role: '4× NOR2 (NOR(A, memPhase) → /MASK, NOR(A, L) → RAM→Bus /OE)' },
  { name: '74HC32N', qty: '3', role: 'OR-Gatter (CLK Z_LO/Z_HI/Flags/OUT/ADR, OR(B5, SHR8), memPhase, sysClk)' },
  { name: '74HC08N', qty: '6', role: 'AND-Gatter (8× Befehlsbus-Sperre, UND6/UND5/UND2, NOR8, INC/DEC ADR, LOAD/STORE)' },
  { name: '74HC00N', qty: '3', role: '4× NAND-Gatter (Z→Bus, ALU, OUT, SHR8, ZALL, ADR, /WE = NAND(FF S2, sysClk))' },
  { name: '74HC04N', qty: '3', role: '6× NOT-Gatter (S_LO, S_HI, !B1/2/3/7/8, !sysClk, !storeActive, !memPhase)' },
  { name: '74HC14N', qty: '1', role: 'Schmitt-Trigger zum Entprellen des Takt-Tasters' },
  { name: 'RC-Reset (10 kΩ + 1 µF)', qty: '1', role: 'Power-On-Reset (/POR → /CLR von FF A, J, L, S, S2)' },
  { name: 'TLC555CP (od. LMC555CN)', qty: '1', role: 'CMOS-555 Taktgenerator (mit 100-kΩ-Poti & 1 µF)' },
  { name: 'Kondensator 100 nF', qty: '1/Chip', role: 'Entkopplung direkt zwischen VCC und GND' },
];

export const PARTS_COPY_TEXT = `6116 (DIP-24, schmal): 1
74HC163N: 2
74HC193N: 2
74HC574N: 11
74HC244N: 4
74HC138N: 2
LED + 330 Ohm: 8
Taster mit Pull-up (Weiter): 1
74HC157N: 10
74HC151N: 1
74HC74N: 4
74HC10N: 2
74HC4002N: 6
74HC02N: 1
74HC32N: 3
74HC08N: 6
74HC00N: 3
74HC04N: 3
74HC14N: 1
RC-Reset (10 kOhm + 1 uF): 1
TLC555CP (oder LMC555CN): 1
Kondensator 100 nF: je Chip 1 + 1 für Taster`;
