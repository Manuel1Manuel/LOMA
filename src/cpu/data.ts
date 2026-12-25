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
    id: 'zhi_a',
    label: 'ZLOAD A (A → Z vollständig)',
    byte: 0b00101000,
    hint: '001 0 1 000 — alle 8 Bit von A nach Z kopieren',
    suggestedRegs: { A: 5 },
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
    summary: 'Liefert die 8-Bit-Adresse (A0–A7) für das RAM.',
    details: [
      'Zwei 4-Bit-Zähler hintereinander ergeben 8 Bit (256 Adressen).',
      'Ohne Sprung (/LOAD = 1) zählt er bei jeder steigenden Taktflanke um 1 weiter.',
      'Bei /LOAD = 0 übernimmt er synchron bei der nächsten Taktflanke die Zahl vom Datenbus (Jump).',
      'Eingänge A–D hängen direkt am Datenbus, Ausgänge QA–QD an RAM A0–A7.',
    ],
  },
  ram: {
    id: 'ram',
    title: 'RAM (Programm)',
    chip: '6116 (2 KB SRAM)',
    summary: 'Gibt dauernd den 8-Bit-Befehl an der aktuellen Adresse aus.',
    details: [
      'Liegt flach unten; alle 8 Datenleitungen (Bit 1 bis Bit 8) laufen nach oben in den Befehlsbus.',
      'A8 bis A10 liegen fest auf GND, damit die oberen Adressleitungen nicht in der Luft hängen (256 Befehle).',
      '/CS und /OE liegen beim Lesen fest auf GND, /WE auf +5 V.',
      'Aufteilung: Bit 1–3 = Input (xxx), Bit 4 = EI, Bit 5 = EO, Bit 6–8 = Output (zzz).',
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
      'G1 hängt an Bit 5 (Output-Enable EO). Bei EO = 0 sind alle Ausgänge High — kein Register treibt den Bus.',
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
      'Operation OP0–OP2: untere 3 Bit von Register G (permanent).',
      'Carry-In (Cin): Ausgang Q des Carry-Flip-Flops.',
      'Die ALU rechnet immer mit; gespeichert wird ihr Ergebnis aber nur bei Befehl 00001 zzz.',
    ],
  },
  mux157: {
    id: 'mux157',
    title: 'Umschalter (LO-Quelle, LO-Final & HI)',
    chip: '3× 74HC157',
    summary: 'Drei 4-Bit-Umschalter bilden die drei Quellen für beide Hälften von Z vollständig ab.',
    details: [
      '74HC157 LO-Quelle: wählt ALU-Ergebnis R0–R3 (S_BUS=0) oder Bus[3:0] (S_BUS=1 bei ZLOAD).',
      '74HC157 LO-Final: wählt das Ergebnis des LO-Quellenmux (S_LO=0) oder die Konstante LO 11x00xxx (S_LO=1).',
      '74HC157 HI: wählt Bus[7:4] (S_HI=0) oder die Konstante HI 10x00xxx (S_HI=1).',
      'Alle drei /E-Pins liegen fest auf GND. ZLOAD schaltet beide Datenpfade und beide Z-Takte gleichzeitig frei.',
    ],
  },
  zReg: {
    id: 'zReg',
    title: 'Zwischenregister Z',
    chip: '2× 4-Bit (8 Bit gesamt)',
    summary: 'Hält das 8-Bit-Zwischenergebnis aus zwei unabhängig getakteten 4-Bit-Hälften.',
    details: [
      'D0–D3 kommen vom LO-Finalmux; davor wählt ein zusätzlicher 74HC157 zwischen ALU-Ergebnis und Bus[3:0]. CLK Z_LO reagiert auf ALU, KONST und ZLOAD.',
      'D4–D7 kommen vom HI-Mux, der zwischen Bus[7:4] und KONSTH wählt. CLK Z_HI reagiert auf KONSTH und ZLOAD.',
      'Bei ZLOAD liegen Bus[3:0] und Bus[7:4] gleichzeitig an beiden Z-Hälften an; beide Registerhälften speichern bei derselben steigenden Flanke.',
      '/OE kommt vom Erkenner xxx1 0000 (Low, wenn Z alle 8 Bit auf den Bus legt).',
    ],
  },
  zeroNor: {
    id: 'zeroNor',
    title: 'Zero-Erkennung',
    chip: '4-fach-NOR (z. B. 74HC4002)',
    summary: 'Prüft, ob alle 4 Ergebnisbits der ALU gleich 0 sind.',
    details: [
      'Die 4 Ergebnisbits R0 bis R3 der ALU gehen in ein 4-fach-NOR.',
      'Der Ausgang ist genau dann 1, wenn R0 = R1 = R2 = R3 = 0.',
      'Der Übertrag (Cout) wird bewusst ignoriert, sonst wäre 15 + 1 = 16 (Ergebnis 0 mit Carry) nicht Zero.',
    ],
  },
  carryFF: {
    id: 'carryFF',
    title: 'Carry-Flip-Flop',
    chip: '74HC74 (Hälfte 1)',
    summary: 'Speichert den Übertrag der letzten ALU-Rechnung für 8-Bit-Addition und JC.',
    details: [
      'D-Eingang: Cout (Übertrag) der ALU.',
      'CLK: CLK Flags (Takt ODER ALU-Treffer). Eine Konstante oder ein MOV verändert das Carry nicht.',
      'Q geht zurück an Cin der ALU und zusätzlich an D3 des 74HC151 (für JC).',
      '/PRE und /CLR liegen im Normalbetrieb auf +5 V.',
    ],
  },
  zeroFF: {
    id: 'zeroFF',
    title: 'Zero-Flip-Flop',
    chip: '74HC74 (Hälfte 2)',
    summary: 'Speichert nach einer ALU-Rechnung, ob das 4-Bit-Ergebnis 0 war.',
    details: [
      'D-Eingang: Ausgang des 4-fach-NOR über R0–R3.',
      'CLK: derselbe Takt CLK Flags wie beim Carry-Flip-Flop.',
      'Q geht an D2 des 74HC151 für den bedingten Sprung JZ.',
      'Wird nur bei Befehl 00001 zzz neu geschrieben.',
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
    title: 'Erkenner 00101 (ZLOAD)',
    chip: 'NOR3 + NAND3 + NOT',
    summary: 'Erkennt 001 01 zzz und lädt das vollständige 8-Bit-Quellregister gleichzeitig in beide Hälften von Z.',
    details: [
      'Bit 5 = 1 schaltet den Output-Decoder ein, sodass das ausgewählte Register zzz mit allen 8 Bit auf dem Datenbus liegt.',
      'NOR3(B1, B2, B4) und NAND3(NOR, B3, B5) erzeugen /ZLOAD = 0 bei genau 001 01 zzz.',
      'Ein NOT-Gatter erzeugt S_BUS=1 aus /ZLOAD=0 und wählt damit Bus[3:0] im zusätzlichen LO-Quellenmux.',
      'Der aktive /ZLOAD-Treffer gibt CLK Z_LO und CLK Z_HI gleichzeitig frei. Der HI-Mux übernimmt Bus[7:4].',
      'Carry und Zero bleiben unverändert.',
    ],
  },
  clockLogic: {
    id: 'clockLogic',
    title: 'Takt-Logik',
    chip: '3× AND + 3× OR (74HC08 + 74HC32)',
    summary: 'Erzeugt getrennte Taktsignale für Z unten, Z oben und die Flags.',
    details: [
      'Zwei UND-Gatter verknüpfen /ALU, /LO und /ZLOAD für CLK Z_LO; danach folgt OR mit dem Haupttakt.',
      'Ein UND-Gatter verknüpft /ZLOAD und /HI für CLK Z_HI; danach folgt OR mit dem Haupttakt.',
      'OR 2 (Takt ODER /ALU) ergibt CLK Flags: Carry und Zero speichern nur bei der ALU.',
    ],
  },
  jumpLogic: {
    id: 'jumpLogic',
    title: 'Sprung-Logik (001 00...)',
    chip: '4:1 Mux + ADDR-FF + JMP H',
    summary: 'Steuert die 2-Byte-Sprünge (001 000 xx) mit Adress-Phase und den Direktsprung JMP H (001 001 00).',
    details: [
      'Prefix 001 000 xx (JZ/JC/JMP next): Bit 7–8 wählen D0=0 (frei), D1=Zero-FF (01), D2=Carry-FF (10), D3=+5 V (11).',
      'Das ADDR-Phase-FF (fetchAddr) speichert für den nächsten Taktzyklus, dass RAM[PC+1] eine reine 8-Bit-Adresse ist — alle Decoder, Register, Z und Flags bleiben gesperrt.',
      'War die Bedingung 1 (pendingJump=1), geht /LOAD=0 und der PC lädt direkt die 8-Bit-Adresse aus dem RAM. War sie 0, wird das Adress-Byte einfach übersprungen.',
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
      'Die 4-Bit-ALU rechnet ständig: Register A (untere 4 Bit) verknüpft mit Bus[3:0], gesteuert von Register G und Carry-In. Für die drei möglichen Quellen des unteren Z-Nibbles sind zwei 74HC157 hintereinander geschaltet.',
      'Der erste LO-Mux wählt ALU oder Bus[3:0] (S_BUS=1 bei ZLOAD). Der zweite LO-Mux wählt diese Quelle oder die Konstante aus Bit 3, 6, 7 und 8 (S_LO=1 bei KONST). Der HI-Mux wählt Bus[7:4] oder KONSTH. Damit kann ZLOAD alle 8 Busbits gleichzeitig übernehmen.',
    ],
  },
  {
    title: '5. Erkenner Z auf Bus (xxx1 0000)',
    signal: 'NOR4(Bit 5–8) + NAND(Bit 4) → /OE Z',
    paragraphs: [
      'Dieser Erkenner sucht Bit 4 = 1 (EI = 1) und Bit 5 bis 8 = 0000 (EO = 0, zzz = 000). Ein 4-fach-NOR über Bit 5 bis 8 gibt 1 aus, wenn alle vier 0 sind. Das NAND danach verknüpft dieses Ergebnis mit Bit 4.',
      'Bei einem Treffer ist der Ausgang /OE Z auf Low und schaltet Z auf den Datenbus. Gleichzeitig ist EO = 0, sodass kein anderes Register den Bus treibt, und das über Bit 1 bis 3 gewählte Register speichert den Wert von Z bei der Taktflanke.',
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
      'Das zweite 3-fach-NAND verknüpft dasselbe NOR(4,5) mit Bit 1 = 1 und NOT(Bit 2) = 1 → aktiv-Low bei 10x00xxx (oberes Nibble Z[7:4]). Die 4 Konstantenbits (Bit 3, 6, 7, 8) gehen direkt an D4–D7 von Z und werden über CLK Z_HI separat eingetaktet.',
    ],
  },
  {
    title: '8. Takt-Logik (OR-Gatter statt AND-Gatter)',
    signal: 'CLK Z_LO = Takt OR (ALU AND LO AND ZLOAD) · CLK Z_HI = Takt OR (HI AND ZLOAD)',
    paragraphs: [
      'Ein OR-Gatter mit dem Takt bleibt immer auf High, solange sein zweiter Eingang High ist — es entsteht keine steigende Flanke, und der Chip behält seinen Wert. Erst wenn der zweite Eingang (aktiv Low) auf 0 geht, folgt der Ausgang in der Low-Phase dem Takt und erzeugt beim Sprung auf High genau eine steigende Flanke.',
      'Der Vorteil gegenüber einem AND-Gatter: Solange der Takt High ist, bleibt der OR-Ausgang fest auf 1, selbst wenn die Befehlsbits und Decoder kurz zittern. So entstehen keine Fehlauslösungen.',
      'Für CLK Z_LO werden /ALU, /LO und /ZLOAD mit zwei hintereinandergeschalteten 2-Eingang-AND-Gattern verknüpft. Für CLK Z_HI verknüpft ein weiteres AND /HI und /ZLOAD. Beide Ergebnisse gehen jeweils in ein OR mit dem Haupttakt. Carry und Zero hängen nur über OR an Takt und /ALU, damit ZLOAD und Konstanten die Flags nicht verändern.',
    ],
  },
  {
    title: '9. Carry- und Zero-Flip-Flop (74HC74)',
    signal: 'Cout → Carry-FF · NOR4(R0–R3) → Zero-FF',
    paragraphs: [
      'Das Carry-Flip-Flop speichert an der steigenden Flanke von CLK Flags den Übertrag Cout der ALU. Sein Ausgang Q läuft direkt zurück an den Carry-In-Eingang (Cin) der ALU und an den Eingang D3 des 74HC151 für JC.',
      'Das Zero-Flip-Flop arbeitet parallel mit demselben Takt CLK Flags. Sein D-Eingang kommt von einem 4-fach-NOR über die 4 Ergebnisbits R0 bis R3 der ALU — es wird genau dann 1, wenn das Ergebnis 0000 ist. Sein Q geht an Eingang D2 des 74HC151 für JZ.',
    ],
  },
  {
    title: '10. Sprung-Logik (001 000 xx & 001 001 00)',
    signal: '4:1-Mux(Bit 7,8) + ADDR-Phase-FF · JMP H → /LOAD',
    paragraphs: [
      'Alle 2-Byte-Sprungbefehle beginnen mit 001 000 xx: Bit 7–8 wählen die Bedingung (00 = frei, 01 = JZ Zero-FF, 10 = JC Carry-FF, 11 = JMP next immer). Im ersten Takt wird diese Bedingung im Sprung-Flip-Flop gespeichert und das ADDR-Phase-FF auf 1 gesetzt, während der PC auf PC+1 weiterschaltet.',
      'Im zweiten Takt (ADDR-Phase = 1) sind Input-/Output-Decoder, Z und Flags komplett gesperrt: Das Byte aus RAM[PC+1] wird niemals als Befehl ausgeführt, sondern rein als 8-Bit-Adresse gelesen. War die gespeicherte Bedingung 1, geht /LOAD=0 und der PC springt an diese Adresse; war sie 0, wird das Adress-Byte übersprungen.',
      'Zusätzlich gibt es den 1-Byte-Befehl 001 001 00 (JMP H): Er legt Register H direkt auf den Datenbus und zieht /LOAD auf Low, sodass der PC bei der Taktflanke sofort zur Adresse springt, die in H steht.',
    ],
  },
];

export const PARTS_LIST = [
  { name: '6116 (DIP-24, schmal)', qty: '1', role: 'Statisches RAM, 2048 Bytes (A0–A7 genutzt)' },
  { name: '74HC163N', qty: '2', role: '4-Bit-Zähler (PC mit /LOAD und /CLR)' },
  { name: '74HC574N', qty: '10', role: '8 Register (A–H), Zwischenregister Z (+ Reserve)' },
  { name: '74HC244N', qty: '3', role: 'Buffer für Register A, G sowie rohe RAM-Adresse (Jump) zum Bus' },
  { name: '74HC574N (Ausgabe)', qty: '1', role: 'Ausgaberegister für OUT' },
  { name: 'LED + 330 Ω', qty: '8', role: 'Anzeige am Ausgaberegister' },
  { name: 'Taster + Pull-up (Weiter)', qty: '1', role: 'Hebt HALT auf, solange gedrückt' },
  { name: '74HC138N', qty: '2+', role: 'Input-Decoder und Output-Decoder (plus Reserve)' },
  { name: '74HC157N', qty: '5', role: 'LO-Quelle (ALU/Bus[3:0]), LO-Final (Quelle/Konstante), HI (Umschalter-Ausgang/Konstante) Wahl Bus[3:0]/Bus[7:4] und ALU/direkt (ZLH, ZLL)' },
  { name: '74HC151N', qty: '1', role: '8:1-Wähler für Sprungbedingungen (JMP, JZ, JC)' },
  { name: '74HC74N', qty: '1', role: '2 D-Flip-Flops (Carry-Flag & Zero-Flag)' },
  { name: '74HC10N', qty: '2', role: '3-fach-NAND (Konst LO/HI & ZLOAD-Erkenner)' },
  { name: '74HC4002N', qty: '4', role: '4-fach-NOR (Zero, Z→Bus, ALU-Erkenner)' },
  { name: '74HC32N', qty: '2', role: '4× OR-Gatter (CLK Z_LO, CLK Z_HI, CLK Flags)' },
  { name: '74HC08N', qty: '4', role: 'AND-Gatter (8× Befehlsbus-Sperre + 3× Z-Taktfreigabe)' },
  { name: '74HC00N', qty: '2', role: '4× NAND-Gatter (Z→Bus, ALU-Erkenner)' },
  { name: '74HC04N', qty: '2', role: '6× NOT-Gatter (S_LO, S_HI, S_BUS, NOT Bit 2, NOT A)' },
  { name: '74HC14N', qty: '1', role: 'Schmitt-Trigger zum Entprellen des Takt-Tasters' },
  { name: 'TLC555CP (od. LMC555CN)', qty: '1', role: 'CMOS-555 Taktgenerator (mit 100-kΩ-Poti & 1 µF)' },
  { name: 'Kondensator 100 nF', qty: '1/Chip', role: 'Entkopplung direkt zwischen VCC und GND' },
];

export const PARTS_COPY_TEXT = `6116 (DIP-24, schmal): 1
74HC163N: 2
74HC574N: 10
74HC244N: 3
74HC138N: 2
74HC574N (Ausgabe): 1
LED + 330 Ohm: 8
Taster mit Pull-up (Weiter): 1
74HC157N: 5
74HC151N: 1
74HC74N: 1
74HC10N: 2
74HC4002N: 4
74HC32N: 2
74HC08N: 4
74HC00N: 2
74HC04N: 2
74HC14N: 1
TLC555CP (oder LMC555CN): 1
Kondensator 100 nF: je Chip 1 + 1 für Taster`;
