import { EXPLANATION_SECTIONS } from '../cpu/data.ts';

export function ExplanationView({ compact = false }: { compact?: boolean }) {
  return (
    <section className={compact ? 'pt-10 border-t border-slate-200' : 'max-w-4xl mx-auto'}>
      <div className="mb-8 max-w-2xl">
        <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 [text-wrap:balance]">
          Erklärung des vollständigen Aufbaus
        </h2>
        <p className="text-[15px] text-slate-600 leading-relaxed mt-2">
          Alle Baugruppen hängen direkt über den 8-Bit-Datenbus und die 8 RAM-Befehlsleitungen zusammen.
          Hier ist jede Verbindung in Klartext beschrieben — von unten (Zähler &amp; RAM) über Register und ALU bis zu allen fünf Steuerlogik-Blöcken.
        </p>
      </div>

      <div className={compact ? 'grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-8' : 'space-y-8'}>
        {EXPLANATION_SECTIONS.map((sec) => (
          <article key={sec.title} className="pb-6 border-b border-slate-200/80 last:border-b-0">
            <h3 className="text-base sm:text-lg font-semibold text-slate-900">
              {sec.title}
            </h3>
            <p className="text-xs font-mono text-teal-800 mt-1 mb-3">
              {sec.signal}
            </p>
            <div className="space-y-2.5 text-[14.5px] text-slate-700 leading-relaxed max-w-[70ch]">
              {sec.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
