"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import type { FeatureCollection as GeoJsonCollection } from "geojson";
import { HeartPulse } from "lucide-react";
import {
  DAE_SEGNALAZIONI_API,
  OPENAEDMAP_URL,
  OSM_COPYRIGHT_URL,
  TELEGRAM_DAE_BOT_HANDLE,
  TELEGRAM_DAE_BOT_URL,
} from "@/lib/constants";
import {
  DataUnavailable,
  LoadingBlock,
  PanelHeading,
  SolidLink,
} from "@/components/ui";
import { MapView } from "@/components/map/MapView";
import { PointsLayer } from "@/components/map/layers";

type FeatureCollection = GeoJsonCollection & { meta?: Record<string, unknown> };

function uniqueLines(...values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of values) {
    const line = String(raw ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (!line) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(line);
  }
  return lines;
}

/** Mappa DAE (defibrillatori) da GeoJSON locale (export OpenAEDMap / OSM) + segnalazioni. */
export function DaeMap() {
  const t = useT();
  const [data, setData] = useState<FeatureCollection | null>(null);
  const [segnalazioni, setSegnalazioni] = useState<FeatureCollection | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/dae?_=" + Date.now()).then((r) => {
        if (!r.ok) throw new Error("dae");
        return r.json() as Promise<FeatureCollection>;
      }),
      fetch(DAE_SEGNALAZIONI_API)
        .then((r) => (r.ok ? (r.json() as Promise<FeatureCollection>) : null))
        .catch(() => null),
    ])
      .then(([json, seg]) => {
        if (cancelled) return;
        setData(json);
        if (seg) setSegnalazioni(seg);
      })
      .catch(() => {
        if (!cancelled) setError("Impossibile caricare la mappa DAE");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pointCount = useMemo(() => {
    let n = 0;
    for (const f of [...(data?.features ?? []), ...(segnalazioni?.features ?? [])]) {
      if (f.geometry?.type !== "Point") continue;
      const [lon, lat] = f.geometry.coordinates;
      if (typeof lat === "number" && typeof lon === "number") n++;
    }
    return n;
  }, [data, segnalazioni]);
  const fitTo = useMemo(() => [data, segnalazioni], [data, segnalazioni]);

  const count = data?.features.length ?? 0;
  const segCount = segnalazioni?.features.length ?? 0;
  const hasMap = pointCount > 0;

  return (
    <div className="panel overflow-hidden p-0">
      <div className="border-b border-[var(--pa-border)] px-4 py-3">
        <PanelHeading
          title={t("Mappa DAE (defibrillatori)")}
          description={
            segCount > 0
              ? t(
                  "{n} defibrillatori georeferenziati nel territorio comunale (+ {s} segnalazioni cittadine). In emergenza chiama sempre il 118.",
                )
                  .replace("{n}", String(count))
                  .replace("{s}", String(segCount))
              : t(
                  "{n} defibrillatori georeferenziati nel territorio comunale. In emergenza chiama sempre il 118.",
                ).replace("{n}", String(count))
          }
          icon={HeartPulse}
          actions={
            <SolidLink href={OPENAEDMAP_URL}>OpenAEDMap</SolidLink>
          }
          className="mb-0"
        />
      </div>
      <div className="relative z-0 h-[320px] w-full overflow-hidden sm:h-[400px]">
        {loading ? <LoadingBlock label={t("Caricamento mappa DAE…")} /> : null}
        {error ? (
          <div className="p-4">
            <DataUnavailable message={t(error)} />
          </div>
        ) : null}
        {!loading && !error && !hasMap ? (
          <div className="p-4">
            <DataUnavailable
              message={t(
                "Nessun DAE georeferenziato su OpenStreetMap in quest’area.",
              )}
            />
          </div>
        ) : null}
        {!loading && !error && hasMap ? (
          <MapView className="h-full w-full" ariaLabel={t("Mappa DAE (defibrillatori)")} fitTo={fitTo}>
            <PointsLayer
              id="dae"
              data={data}
              color="#D9364F"
              radius={10}
              opacity={0.88}
              strokeColor="#D9364F"
              strokeWidth={1}
              popup={(p) => {
                const [titolo, ...note] = uniqueLines(
                  String(p.nome ?? ""),
                  String(p.ubicazione ?? ""),
                  String(p.operatore ?? ""),
                );
                const titoloVisibile = titolo || "DAE";
                const orari = String(p.orari ?? "").trim();
                const accesso = String(p.accesso ?? "").trim();
                const immagine = String(p.immagine ?? "").trim();
                const osmUrl = String(p.osm_url ?? "").trim();
                return (
                  <>
                    <strong>{titoloVisibile}</strong>
                    <div>{t("Defibrillatore automatico esterno (DAE)")}</div>
                    {note.map((line) => (
                      <div key={line}>{line}</div>
                    ))}
                    {accesso ? (
                      <div>
                        {t("Accesso")}: {accesso}
                      </div>
                    ) : null}
                    {orari ? (
                      <div>
                        {t("Orari")}: {orari}
                      </div>
                    ) : null}
                    {immagine ? (
                      <div>
                        <a href={immagine} target="_blank" rel="noopener noreferrer">
                          Foto
                        </a>
                      </div>
                    ) : null}
                    {osmUrl ? (
                      <div>
                        <a href={osmUrl} target="_blank" rel="noopener noreferrer">
                          OpenStreetMap
                        </a>
                      </div>
                    ) : null}
                  </>
                );
              }}
            />
            {/* Le segnalazioni avevano il bordo tratteggiato: i cerchi MapLibre non lo supportano,
                le distingue il colore. */}
            <PointsLayer
              id="dae-segnalazioni"
              data={segnalazioni}
              color="#0066CC"
              radius={9}
              opacity={0.75}
              strokeColor="#0066CC"
              strokeWidth={1}
              popup={(p) => {
                const nome = String(p.nome ?? "Segnalazione DAE");
                const ubicazione = String(p.ubicazione ?? "");
                return (
                  <>
                    <strong>{nome}</strong>
                    <div>{t("Segnalazione cittadina (in attesa di OSM)")}</div>
                    {uniqueLines(nome, ubicazione)
                      .slice(1)
                      .map((line) => (
                        <div key={line}>{line}</div>
                      ))}
                  </>
                );
              }}
            />
          </MapView>
        ) : null}
      </div>
      <div className="border-t border-[var(--pa-border)] bg-[var(--pa-surface-soft)] px-4 py-3">
        <p className="m-0 text-sm text-[var(--pa-ink)]">
          {t(
            "Manca un defibrillatore sulla mappa? Puoi segnalarlo: i dati finiscono su OpenStreetMap e aggiornano anche OpenAEDMap.",
          )}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <SolidLink href={`${TELEGRAM_DAE_BOT_URL}?start=sanita`}>
            {t("Segnala un DAE su Telegram")}
          </SolidLink>
          <SolidLink href={OPENAEDMAP_URL}>
            {t("Aggiungi su OpenAEDMap")}
          </SolidLink>
        </div>
        <p className="m-0 mt-2 text-xs text-[var(--pa-muted)]">
          {t(
            "Fonte volontaria OpenStreetMap (può essere incompleta rispetto al censimento 118). Mappa globale:",
          )}{" "}
          <a
            href={OPENAEDMAP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline"
          >
            OpenAEDMap
          </a>
          {" · "}
          <a
            href={OSM_COPYRIGHT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline"
          >
            OpenStreetMap
          </a>
          {" · "}
          <a
            href={TELEGRAM_DAE_BOT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline"
          >
            {TELEGRAM_DAE_BOT_HANDLE}
          </a>
        </p>
      </div>
    </div>
  );
}
