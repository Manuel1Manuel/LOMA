import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, Trash2, X } from 'lucide-react';
import { toBin } from '../cpu/engine.ts';

interface RamListPanelProps {
  ram: number[];
  pc: number;
  minimal?: boolean;
  onUpdateByte: (addr: number, byte: number) => void;
  onImportBytes: (bytes: number[]) => void;
  onSetPc: (addr: number) => void;
  onClearRam: () => void;
}

const MAX_RAM_BYTES = 256;
const MAX_RAM_BITS = MAX_RAM_BYTES * 8;

type ParseResult =
  | { ok: true; bytes: number[]; bitCount: number }
  | { ok: false; error: string; bitCount: number };

function parseBinaryStream(raw: string): ParseResult {
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned.length) {
    return { ok: false, error: '0 Bit', bitCount: 0 };
  }
  if (/[^01]/.test(cleaned)) {
    return { ok: false, error: '0 / 1!', bitCount: cleaned.length };
  }
  if (cleaned.length % 8 !== 0) {
    return { ok: false, error: `${cleaned.length} % 8 ≠ 0`, bitCount: cleaned.length };
  }
  if (cleaned.length > MAX_RAM_BITS) {
    return { ok: false, error: `Max ${MAX_RAM_BITS}`, bitCount: cleaned.length };
  }
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i += 8) {
    bytes.push(parseInt(cleaned.slice(i, i + 8), 2));
  }
  return { ok: true, bytes, bitCount: cleaned.length };
}

function serializeRamBinary(ram: number[]): string {
  let lastNonZero = -1;
  for (let i = ram.length - 1; i >= 0; i--) {
    if ((ram[i] ?? 0) !== 0) {
      lastNonZero = i;
      break;
    }
  }
  const end = lastNonZero >= 0 ? lastNonZero : 0;
  let out = '';
  for (let i = 0; i <= end; i++) {
    out += toBin(ram[i] ?? 0, 8);
  }
  return out;
}

async function copyTextFallback(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy (iframe / iPadOS Safari fallback)
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function RamListPanel({
  ram,
  pc,
  minimal = false,
  onUpdateByte,
  onImportBytes,
  onSetPc,
  onClearRam,
}: RamListPanelProps) {
  const [editingAddr, setEditingAddr] = useState<number | null>(null);
  const [followPc, setFollowPc] = useState(true);
  const [draft, setDraft] = useState('');
  const [importText, setImportText] = useState('');
  const [exportFallback, setExportFallback] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; op?: 'copy' | 'paste'; text: string } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const exportRef = useRef<HTMLTextAreaElement | null>(null);
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const ramScrollRef = useRef<HTMLDivElement | null>(null);

  const showNotice = (kind: 'ok' | 'err', text: string, op?: 'copy' | 'paste') => {
    setNotice({ kind, op, text });
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 2400);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // Auto-select textarea content when fallback export box opens
  useEffect(() => {
    if (exportFallback === null || !exportRef.current) return;
    exportRef.current.focus();
    exportRef.current.select();
  }, [exportFallback]);

  useEffect(() => {
    if (!followPc) return;
    const el = rowRefs.current.get(pc);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [pc, followPc]);

  const toggleBit = (addr: number, bitIndexFromLeft: number) => {
    const mask = 1 << (7 - bitIndexFromLeft);
    onUpdateByte(addr, (ram[addr] ?? 0) ^ mask);
  };

  const commitDraft = (addr: number) => {
    const cleaned = draft.replace(/\s+/g, '');
    if (/^[01]{1,8}$/.test(cleaned)) {
      onUpdateByte(addr, parseInt(cleaned.padStart(8, '0'), 2));
    }
    setEditingAddr(null);
  };

  const handleExport = async () => {
    const bits = serializeRamBinary(ram);
    const byteCount = bits.length / 8;
    const copied = await copyTextFallback(bits);
    if (copied) {
      setExportFallback(null);
      showNotice('ok', `${bits.length} Bit (${byteCount})`, 'copy');
    } else {
      setExportFallback(bits);
    }
  };

  const handleApplyImport = () => {
    const parsed = parseBinaryStream(importText);
    if (!parsed.ok) {
      showNotice('err', parsed.error, 'paste');
      return;
    }
    onImportBytes(parsed.bytes);
    setImportText('');
    showNotice('ok', `${parsed.bitCount} Bit → ${parsed.bytes.length}`, 'paste');
  };

  const parsedDraft = importText.trim().length > 0 ? parseBinaryStream(importText) : null;

  return (
    <aside className="bg-white border border-slate-200 rounded-xl flex flex-col h-[76vh] min-h-[540px] max-h-[820px] overflow-hidden">
      <div className="px-2.5 py-2 border-b border-slate-200 flex items-center justify-between gap-1.5 shrink-0">
        <span className="font-mono text-xs font-semibold text-slate-900 truncate">
          {minimal ? 'RAM 0–255' : 'RAM (0–255)'}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            title={minimal ? '0/1 → Kopieren' : 'RAM als 0/1 in Zwischenablage kopieren'}
            aria-label="Kopieren"
            className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
          >
            {notice?.kind === 'ok' && notice.op === 'copy' ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setFollowPc(false);
              if (ramScrollRef.current) ramScrollRef.current.scrollTop = 0;
            }}
            title="RAM-Ansicht auf Adresse 0–7 fixieren"
            className="px-1.5 py-1 text-[11px] font-mono font-semibold rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer leading-none"
          >
            0–7 fix
          </button>
          <button
            type="button"
            onClick={() => {
              setFollowPc(true);
              requestAnimationFrame(() => rowRefs.current.get(pc)?.scrollIntoView({ block: 'nearest' }));
            }}
            title="Ansicht folgt wieder dem aktiven Befehl"
            className={`px-1.5 py-1 text-[11px] font-mono font-semibold rounded border cursor-pointer leading-none ${followPc ? 'border-teal-300 bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            {followPc ? 'Folgen ✓' : 'Folgen'}
          </button>
          <button
            type="button"
            onClick={() => onSetPc(0)}
            title="PC = 0"
            className="px-1.5 py-1 text-[11px] font-mono font-semibold rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 cursor-pointer leading-none"
          >
            PC=0
          </button>
          <button
            type="button"
            onClick={onClearRam}
            title="RAM = 0"
            aria-label="RAM leeren"
            className="p-1 rounded border border-slate-200 bg-white text-slate-500 hover:text-red-700 hover:border-red-200 hover:bg-red-50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Always-visible 0/1 paste bar with arrow import button */}
      <div className="px-2 py-1.5 border-b border-slate-200 bg-slate-50/80 space-y-1 shrink-0">
        <div className="flex items-center gap-1">
          <input
            type="text"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyImport();
              }
              if (e.key === 'Escape') {
                setImportText('');
              }
            }}
            placeholder="01010101..."
            aria-label="0/1 einfügen"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            className={`flex-1 min-w-0 h-7 font-mono text-[11px] px-2 rounded border bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none ${
              parsedDraft && !parsedDraft.ok
                ? 'border-red-400 focus:border-red-500'
                : parsedDraft?.ok
                ? 'border-emerald-400 focus:border-emerald-500'
                : 'border-slate-300 focus:border-teal-500'
            }`}
          />
          <button
            type="button"
            disabled={!parsedDraft?.ok}
            onClick={handleApplyImport}
            title={minimal ? '0/1 → RAM' : 'Einfügen (durch 8 teilbar)'}
            aria-label="Einfügen"
            className="w-7 h-7 shrink-0 rounded flex items-center justify-center bg-teal-700 text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {(parsedDraft || notice) && (
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span
              className={`font-mono text-[10px] font-semibold leading-none ${
                parsedDraft
                  ? parsedDraft.ok
                    ? 'text-emerald-700'
                    : 'text-red-600'
                  : notice?.kind === 'ok'
                  ? 'text-emerald-700'
                  : 'text-red-600'
              }`}
            >
              {parsedDraft
                ? parsedDraft.ok
                  ? `${parsedDraft.bitCount} Bit → ${parsedDraft.bytes.length}`
                  : parsedDraft.error
                : notice?.text}
            </span>
            {parsedDraft && (
              <button
                type="button"
                onClick={() => setImportText('')}
                aria-label="Leeren"
                className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Fallback copy box only if clipboard write is blocked */}
      {exportFallback !== null && (
        <div className="p-2 border-b border-slate-200 bg-slate-50 space-y-1 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold text-slate-600">
              {exportFallback.length} Bit ({exportFallback.length / 8})
            </span>
            <button
              type="button"
              onClick={() => setExportFallback(null)}
              aria-label="Schließen"
              className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <textarea
            ref={exportRef}
            rows={2}
            readOnly
            value={exportFallback}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setExportFallback(null);
            }}
            aria-label="Binärcode kopieren"
            spellCheck={false}
            className="w-full font-mono text-[11px] leading-snug px-2 py-1 rounded border border-slate-300 bg-white text-slate-900 break-all resize-none focus:outline-none focus:border-teal-500"
          />
        </div>
      )}

      {/* Scrollable 256-address binary RAM table */}
      <div ref={ramScrollRef} className="flex-1 overflow-y-auto divide-y divide-slate-100 font-mono">
        {ram.map((byte, addr) => {
          const isCurrent = addr === pc;
          const bin = toBin(byte, 8);
          const isEditing = editingAddr === addr;

          return (
            <div
              key={addr}
              ref={(node) => {
                if (node) rowRefs.current.set(addr, node);
                else rowRefs.current.delete(addr);
              }}
              className={`flex items-center justify-between gap-2 px-2.5 py-1 text-xs tabular-nums transition-colors ${
                isCurrent
                  ? 'bg-teal-50 ring-1 ring-inset ring-teal-300'
                  : 'hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                onClick={() => onSetPc(addr)}
                title={`PC = ${addr}`}
                className={`w-9 text-left shrink-0 cursor-pointer ${
                  isCurrent
                    ? 'font-bold text-teal-800'
                    : 'text-slate-400 hover:text-slate-800'
                }`}
              >
                {String(addr).padStart(3, '0')}
              </button>

              {isEditing ? (
                <input
                  type="text"
                  autoFocus
                  maxLength={9}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value.replace(/[^01\s]/g, ''))}
                  onBlur={() => commitDraft(addr)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitDraft(addr);
                    if (e.key === 'Escape') setEditingAddr(null);
                  }}
                  aria-label={`RAM Adresse ${addr}`}
                  className="flex-1 min-w-0 font-mono text-xs px-1.5 py-0.5 rounded border border-teal-500 bg-white text-slate-900 focus:outline-none"
                />
              ) : (
                <div className="flex items-center gap-[3px] flex-1 justify-center">
                  {bin.split('').map((ch, bi) => {
                    const isOne = ch === '1';
                    const activeCls =
                      bi < 3
                        ? 'bg-indigo-100 text-indigo-900 border-indigo-300 font-bold'
                        : bi === 3
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300 font-bold'
                        : bi === 4
                        ? 'bg-amber-100 text-amber-900 border-amber-300 font-bold'
                        : 'bg-rose-100 text-rose-900 border-rose-300 font-bold';
                    return (
                      <button
                        key={bi}
                        type="button"
                        onClick={() => toggleBit(addr, bi)}
                        className={`w-[21px] h-[21px] rounded-[3px] border text-[11px] leading-none flex items-center justify-center cursor-pointer transition-colors ${
                          isOne
                            ? activeCls
                            : 'bg-white border-slate-200 text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                        } ${bi === 3 || bi === 5 ? 'ml-[3px]' : ''}`}
                      >
                        {ch}
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setEditingAddr(addr);
                  setDraft(bin);
                }}
                title="8 Bit tippen"
                className="w-7 text-right text-[10px] text-slate-400 hover:text-slate-800 shrink-0 cursor-pointer"
              >
                {byte}
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
