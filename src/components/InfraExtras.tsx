"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { FeatureCollection as GeoJSONCollection } from "geojson";
import { COMUNE_NOME, OSM_COPYRIGHT_URL } from "@/lib/constants";
import { MapView } from "@/components/map/MapView";
import { PointsLayer } from "@/components/map/layers";
import {
  DataUnavailable,
  LoadingBlock,
  OutlineLink,
  PanelHeading,
  SolidLink,
} from "@/components/ui";
import { formatDecimal } from "@/lib/format";
import { Fuel, Wifi, Zap } from "lucide-react";

type GeoFeature = {
  type: "Feature";
  geometry: { type: string; coordinates: number[] };
  properties: Record<string, unknown>;
};

type FeatureCollection = {
  type: "FeatureCollection";
  features: GeoFeature[];
  meta?: Record<string, unknown>;
};

function MapShell({
  title,
  description,
  sourceLabel,
  sourceUrl,
  children,
  footer,
  heightClass = "h-[360px] sm:h-[440px]",
}: {
  title: string;
  description: string;
  sourceLabel: string;
  sourceUrl: string;
  children: ReactNode;
  footer?: ReactNode;
  heightClass?: string;
}) {
  const t = useT();
  const icon =
    title.toLowerCase().includes("ricarica") || title.toLowerCase().includes("ev")
      ? Zap
      : title.toLowerCase().includes("carburant")
        ? Fuel
        : Wifi;

  return (
    <div className="panel overflow-hidden p-0">
      <div className="border-b border-[var(--pa-border)] px-4 py-3">
        <PanelHeading
          title={title}
          description={description}
          icon={icon}
          actions={<SolidLink href={sourceUrl}>Fonte ufficiale</SolidLink>}
          className="mb-0"
        />
      </div>
      <div className={`relative z-0 w-full overflow-hidden ${heightClass}`}>
        {children}
      </div>
      <p className="m-0 border-t border-[var(--pa-border)] bg-[var(--pa-surface-soft)] px-4 py-2 text-xs text-[var(--pa-muted)]">
        Fonte:{" "}
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline"
        >
          {sourceLabel}
        </a>
        {" · "}
        Base{" "}
        <a
          href={OSM_COPYRIGHT_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline"
        >
          OpenStreetMap
        </a>
        {footer}
      </p>
    </div>
  );
}

function useMapLayer(layer: string) {
  const [data, setData] = useState<FeatureCollection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/mappa?layers=${encodeURIComponent(layer)}`)
      .then((r) => {
        if (!r.ok) throw new Error("mappa");
        return r.json();
      })
      .then((json: { layers?: Record<string, FeatureCollection> }) => {
        if (cancelled) return;
        setData(json.layers?.[layer] ?? { type: "FeatureCollection", features: [] });
      })
      .catch(() => {
        if (!cancelled) setError("Impossibile caricare i punti sulla mappa");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [layer]);

  return { data, error, loading };
}

// Solo i punti validi, con l'indice della feature originale: in MapLibre le proprietà
// annidate (es. prezzi) arriverebbero come stringhe JSON, il popup legge l'originale.
function pointsFrom(
  fc: FeatureCollection | null,
  extra?: (f: GeoFeature) => Record<string, unknown>,
): GeoJSONCollection {
  const out: GeoJSONCollection = { type: "FeatureCollection", features: [] };
  fc?.features.forEach((f, i) => {
    if (f.geometry?.type !== "Point") return;
    const [lon, lat] = f.geometry.coordinates;
    if (typeof lat !== "number" || typeof lon !== "number") return;
    out.features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: { _i: i, ...extra?.(f) },
    });
  });
  return out;
}

/** Mappa dei punti di ricarica EV (PUN / IDR via Cruscotto Italia). */
export function PunIdrMap() {
  const t = useT();
  const { data, error, loading } = useMapLayer("ev");
  const points = useMemo(
    () => pointsFrom(data, (f) => ({ attivo: Boolean(f.properties.attivo) })),
    [data],
  );
  const nAttivi = useMemo(
    () => data?.features.filter((f) => Boolean(f.properties.attivo)).length ?? 0,
    [data],
  );

  return (
    <MapShell
      title={t("Mappa colonnine di ricarica (PUN / IDR)")}
      description={`${data?.features.length ?? 0} punti EV georeferenziati nel comune · ${nAttivi} attivi.`}
      sourceLabel="PUN / IDR (Cruscotto Italia)"
      sourceUrl="https://www.piattaformaunicanazionale.it/idr"
      footer=" · verde = attivo, rosso = non attivo"
    >
      {loading ? <LoadingBlock label={t("Caricamento colonnine…")} /> : null}
      {error ? (
        <div className="p-4">
          <DataUnavailable message={error} />
        </div>
      ) : null}
      {!loading && !error && data && data.features.length === 0 ? (
        <div className="p-4">
          <DataUnavailable message={t("Nessun punto di ricarica georeferenziato disponibile.")} />
        </div>
      ) : null}
      {!loading && !error && data && data.features.length > 0 ? (
        <MapView
          className="h-full w-full"
          ariaLabel={t("Mappa colonnine di ricarica (PUN / IDR)")}
          fitTo={[points]}
        >
          <PointsLayer
            id="infra-ev"
            data={points}
            color={["case", ["to-boolean", ["get", "attivo"]], "#008758", "#D9364F"]}
            strokeColor={["case", ["to-boolean", ["get", "attivo"]], "#008758", "#D9364F"]}
            strokeWidth={1}
            radius={8}
            opacity={0.85}
            popup={(p) => {
              const f = data.features[Number(p._i)];
              if (!f) return null;
              const attivo = Boolean(f.properties.attivo);
              return (
                <>
                  <strong>{attivo ? "Attivo" : "Non attivo"}</strong>
                  <br />
                  {String(f.properties.indirizzo ?? "")}
                  <br />
                  {String(f.properties.cpo ?? "")}
                  {f.properties.potenza_kw != null
                    ? ` · ${String(f.properties.potenza_kw)} kW`
                    : ""}
                  {f.properties.categoria
                    ? ` · ${String(f.properties.categoria)}`
                    : ""}
                  {f.properties.corrente
                    ? ` · ${String(f.properties.corrente)}`
                    : ""}
                </>
              );
            }}
          />
        </MapView>
      ) : null}
    </MapShell>
  );
}

function prezzoLabel(prezzi: unknown, key: string): string | null {
  if (!prezzi || typeof prezzi !== "object") return null;
  const v = (prezzi as Record<string, unknown>)[key];
  return typeof v === "number" ? `${formatDecimal(v, 3)} €/L` : null;
}

/** Mappa degli impianti carburanti (MIMIT via Cruscotto Italia). */
export function CarburantiMap() {
  const t = useT();
  const { data, error, loading } = useMapLayer("carburanti");
  const points = useMemo(() => pointsFrom(data), [data]);

  return (
    <MapShell
      title={t("Mappa impianti carburanti")}
      description={`${data?.features.length ?? 0} impianti georeferenziati nel comune (prezzi MIMIT).`}
      sourceLabel="Osservatorio prezzi carburanti (MIMIT)"
      sourceUrl="https://www.mimit.gov.it/it/open-data/elenco-dataset/osservatorio-prezzi-carburanti"
    >
      {loading ? <LoadingBlock label={t("Caricamento impianti…")} /> : null}
      {error ? (
        <div className="p-4">
          <DataUnavailable message={error} />
        </div>
      ) : null}
      {!loading && !error && data && data.features.length === 0 ? (
        <div className="p-4">
          <DataUnavailable message={t("Nessun impianto carburanti georeferenziato disponibile.")} />
        </div>
      ) : null}
      {!loading && !error && data && data.features.length > 0 ? (
        <MapView
          className="h-full w-full"
          ariaLabel={t("Mappa impianti carburanti")}
          fitTo={[points]}
        >
          <PointsLayer
            id="infra-carburanti"
            data={points}
            color="#CC7A00"
            strokeColor="#CC7A00"
            strokeWidth={1}
            radius={8}
            opacity={0.85}
            popup={(p) => {
              const f = data.features[Number(p._i)];
              if (!f) return null;
              const benzina = prezzoLabel(f.properties.prezzi, "benzina_self");
              const gasolio = prezzoLabel(f.properties.prezzi, "gasolio_self");
              return (
                <>
                  <strong>{String(f.properties.nome ?? "Impianto")}</strong>
                  <br />
                  {String(f.properties.brand ?? "")}
                  {f.properties.tipo ? ` · ${String(f.properties.tipo)}` : ""}
                  <br />
                  {String(f.properties.indirizzo ?? "")}
                  {benzina ? (
                    <>
                      <br />
                      Benzina self: {benzina}
                    </>
                  ) : null}
                  {gasolio ? (
                    <>
                      <br />
                      Gasolio self: {gasolio}
                    </>
                  ) : null}
                  {f.properties.aggiornato ? (
                    <>
                      <br />
                      Aggiornato: {String(f.properties.aggiornato)}
                    </>
                  ) : null}
                </>
              );
            }}
          />
        </MapView>
      ) : null}
    </MapShell>
  );
}

/** Pannello copertura FTTH (AGCOM): nessun layer geografico pubblico nel payload MCP. */
export function BandaUltralargaPanel({
  ftthPct,
  ftth20mPct,
}: {
  ftthPct?: number | null;
  ftth20mPct?: number | null;
}) {
  const t = useT();
  const pct = typeof ftthPct === "number" ? ftthPct : null;
  const pct20 = typeof ftth20mPct === "number" ? ftth20mPct : null;

  return (
    <div className="panel">
      <PanelHeading
        title={t("Copertura banda ultralarga / FTTH")}
        description={t("Indicatori AGCOM Broadband Map per {comune}. La mappa ufficiale nazionale non espone layer incorporabili: apri il portale per i dettagli civico per civico.", { comune: COMUNE_NOME })}
        icon={Wifi}
        actions={
          <>
            <SolidLink href="https://maps.agcom.it/">Mappa AGCOM</SolidLink>
            <OutlineLink href="https://bandaultralarga.italia.it/mappa/">
              Banda Ultralarga
            </OutlineLink>
          </>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <CoverageBar label={t("Copertura FTTH (DESI)")} value={pct} color="#0066CC" />
        <CoverageBar label={t("FTTH entro 20 m")} value={pct20} color="#008758" />
      </div>
    </div>
  );
}

function CoverageBar({
  label,
  value,
  color,
}: {
  label: string;
  value: number | null;
  color: string;
}) {
  const t = useT();
  const width = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
        <span className="text-[var(--pa-muted)]">{label}</span>
        <strong className="text-[var(--pa-ink)]">
          {value == null ? "n.d." : `${formatDecimal(value, 0)}%`}
        </strong>
      </div>
      <div className="h-2.5 overflow-hidden rounded bg-[var(--pa-surface-soft)]">
        <div
          className="h-full rounded transition-[width] duration-500"
          style={{ width: `${width}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

/** @deprecated alias per compatibilità import dinamici */
export const BandaUltralargaMap = CarburantiMap;
