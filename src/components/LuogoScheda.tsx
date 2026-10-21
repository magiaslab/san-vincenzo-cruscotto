"use client";

import { useEffect, useState } from "react";
import type { Feature } from "geojson";
import { useT } from "@/lib/i18n";
import { formatInteger } from "@/lib/format";
import type { LuogoInfo } from "@/lib/luogo";

export type PuntoScelto = { lng: number; lat: number };

type Props = {
  punto: PuntoScelto;
  /** Particella che contiene il punto, se il catasto è caricato. */
  particella: Feature | null;
  catastoCaricato: boolean;
  sezione: Feature | null;
  onClose: () => void;
};

/** "I390_0025D0.2365" -> foglio 25 (allegato D, sviluppo 0), particella 2365. */
function leggiParticella(ref: string): { foglio: string; particella: string } | null {
  const m = ref.match(/^[A-Z]\d{3}_(\d{4})([A-Z0-9])([A-Z0-9])\.(.+)$/);
  if (!m) return null;
  const foglio = String(Number(m[1]));
  const allegato = m[2] !== "0" ? ` all. ${m[2]}` : "";
  return { foglio: `${foglio}${allegato}`, particella: m[4] };
}

function Riga({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-2 border-t border-[#e6edf4] py-1.5 first:border-t-0">
      <dt className="text-[var(--pa-muted)]">{label}</dt>
      <dd className="m-0 text-[var(--pa-ink)]">{children}</dd>
    </div>
  );
}

export function LuogoScheda({ punto, particella, catastoCaricato, sezione, onClose }: Props) {
  const t = useT();
  const [info, setInfo] = useState<LuogoInfo | null>(null);
  const [errore, setErrore] = useState(false);

  // Coordinate arrotondate a ~10 m: stessa chiave di cache dell'API.
  const lat = Math.round(punto.lat * 1e4) / 1e4;
  const lon = Math.round(punto.lng * 1e4) / 1e4;

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setErrore(false);
    fetch(`/api/luogo?lat=${lat}&lon=${lon}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json: LuogoInfo) => {
        if (!cancelled) setInfo(json);
      })
      .catch(() => {
        if (!cancelled) setErrore(true);
      });
    return () => {
      cancelled = true;
    };
  }, [lat, lon]);

  const ref = String(particella?.properties?.NATIONALCADASTRALREFERENCE ?? "");
  const part = ref ? leggiParticella(ref) : null;
  const sez = sezione?.properties ?? null;

  return (
    <aside
      className="rounded-lg border border-[#d9e6f2] bg-white p-3 text-sm sm:p-4"
      aria-live="polite"
      aria-label={t("Scheda del luogo")}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <h3 className="m-0 text-base font-bold text-[var(--pa-ink)]">{t("Scheda del luogo")}</h3>
          <p className="m-0 text-xs text-[var(--pa-muted)]">
            {lat.toFixed(4)}, {lon.toFixed(4)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-9 min-w-9 items-center justify-center rounded-md border border-[#d9e6f2] px-2 text-[var(--pa-ink)] hover:bg-[#f5f6f7]"
          aria-label={t("Chiudi la scheda")}
        >
          ×
        </button>
      </div>

      <dl className="m-0">
        <Riga label={t("Quota")}>
          {info ? (info.quota_m != null ? `${formatInteger(info.quota_m)} m s.l.m.` : "—") : "…"}
        </Riga>
        <Riga label={t("Catasto")}>
          {part
            ? `${t("Foglio")} ${part.foglio}, ${t("particella")} ${part.particella}`
            : catastoCaricato
              ? t("Nessuna particella (strada, acqua o fuori comune)")
              : t("Accendi il layer Catasto per vedere la particella")}
        </Riga>
        <Riga label={t("Sezione di censimento")}>
          {sez ? (
            <>
              n. {String(sez.sezione)}
              {sez.residenti != null ? (
                <>
                  {" · "}
                  {formatInteger(Number(sez.residenti))} {t("residenti")}
                  {sez.pct_65_piu != null ? ` · ${String(sez.pct_65_piu)}% ${t("over 65")}` : ""}
                  <br />
                  {formatInteger(Number(sez.abitazioni))} {t("abitazioni")}, {String(sez.pct_non_occupate ?? "—")}%{" "}
                  {t("non occupate")}
                </>
              ) : (
                ` · ${t("area senza residenti")}`
              )}
            </>
          ) : (
            "—"
          )}
        </Riga>
        <Riga label={t("Rischi")}>
          {info
            ? info.rischi.length
              ? info.rischi.map((r) => (
                  <span key={`${r.tema}-${r.valore}`} className="block">
                    {r.valore}
                  </span>
                ))
              : t("Nessuna area a pericolosità frane o alluvioni (ISPRA)")
            : "…"}
        </Riga>
        <Riga label={t("Vincoli e aree protette")}>
          {info
            ? info.vincoli.length
              ? info.vincoli.map((v) => (
                  <span key={`${v.tema}-${v.valore}`} className="block">
                    <strong className="font-semibold">{v.tema}</strong>: {v.valore}
                  </span>
                ))
              : t("Nessuno tra quelli in mappa")
            : "…"}
        </Riga>
      </dl>

      {errore ? (
        <p className="mb-0 mt-2 text-xs text-[#a3262a]">{t("Non è stato possibile interrogare le fonti per questo punto.")}</p>
      ) : null}
      {info?.non_disponibili.length ? (
        <p className="mb-0 mt-2 text-xs text-[var(--pa-muted)]">
          {t("Non hanno risposto:")} {info.non_disponibili.join(", ")}.
        </p>
      ) : null}
      <p className="mb-0 mt-2 text-xs text-[var(--pa-muted)]">
        {t("Dati informativi, senza valore legale. Fonti: Agenzia delle Entrate, ISTAT, ISPRA, Regione Toscana, Open-Meteo.")}
      </p>
    </aside>
  );
}
