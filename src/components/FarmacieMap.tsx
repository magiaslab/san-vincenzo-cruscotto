"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useState } from "react";
import type { FeatureCollection } from "geojson";
import type { ExpressionSpecification } from "maplibre-gl";
import { Pill } from "lucide-react";
import { OSM_COPYRIGHT_URL } from "@/lib/constants";
import {
  DataUnavailable,
  LoadingBlock,
  PanelHeading,
  SolidLink,
} from "@/components/ui";
import { MapView } from "@/components/map/MapView";
import { PointsLayer } from "@/components/map/layers";

/** Blu farmacia, verde parafarmacia (come in legenda). */
const COLORE_TIPO: ExpressionSpecification = [
  "case",
  ["in", "parafarmacia", ["downcase", ["to-string", ["get", "tipo"]]]],
  "#008758",
  "#0066CC",
];

/** Mappa farmacie e parafarmacie MDS (coordinate da Cruscotto Italia). */
export function FarmacieMap() {
  const t = useT();
  const [data, setData] = useState<FeatureCollection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/mappa?layers=sanita")
      .then((r) => {
        if (!r.ok) throw new Error("mappa");
        return r.json();
      })
      .then((json: { layers?: Record<string, FeatureCollection> }) => {
        if (cancelled) return;
        setData(json.layers?.sanita ?? { type: "FeatureCollection", features: [] });
      })
      .catch(() => {
        if (!cancelled) setError("Impossibile caricare la mappa farmacie");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="panel overflow-hidden p-0">
      <div className="border-b border-[var(--pa-border)] px-4 py-3">
        <PanelHeading
          title={t("Mappa farmacie e parafarmacie")}
          description={`${data?.features.length ?? 0} punti georeferenziati (anagrafe Ministero della Salute).`}
          icon={Pill}
          actions={
            <SolidLink href="https://www.dati.salute.gov.it/">Fonte MDS</SolidLink>
          }
          className="mb-0"
        />
      </div>
      <div className="relative z-0 h-[320px] w-full overflow-hidden sm:h-[400px]">
        {loading ? <LoadingBlock label={t("Caricamento mappa farmacie…")} /> : null}
        {error ? (
          <div className="p-4">
            <DataUnavailable message={error} />
          </div>
        ) : null}
        {!loading && !error && data && data.features.length === 0 ? (
          <div className="p-4">
            <DataUnavailable message={t("Nessuna farmacia georeferenziata disponibile.")} />
          </div>
        ) : null}
        {!loading && !error && data && data.features.length > 0 ? (
          <MapView
            className="h-full w-full"
            ariaLabel={t("Mappa farmacie e parafarmacie")}
            fitTo={[data]}
          >
            <PointsLayer
              id="farmacie"
              data={data}
              color={COLORE_TIPO}
              strokeColor={COLORE_TIPO}
              radius={9}
              strokeWidth={1}
              opacity={0.85}
              popup={(p) => (
                <>
                  <strong>{String(p.nome ?? "")}</strong>
                  <br />
                  {String(p.tipo ?? "Farmacia")}
                  <br />
                  {String(p.indirizzo ?? "")}
                </>
              )}
            />
          </MapView>
        ) : null}
      </div>
      <p className="m-0 border-t border-[var(--pa-border)] bg-[var(--pa-surface-soft)] px-4 py-2 text-xs text-[var(--pa-muted)]">
        Blu = farmacia · Verde = parafarmacia · Base{" "}
        <a
          href={OSM_COPYRIGHT_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline"
        >
          OpenStreetMap
        </a>
      </p>
    </div>
  );
}
