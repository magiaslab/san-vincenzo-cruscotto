"use client";

import { useCallback, useMemo } from "react";
import type { FeatureCollection } from "geojson";
import type { MapRef } from "react-map-gl/maplibre";
import { useT } from "@/lib/i18n";
import { MapView } from "@/components/map/MapView";
import { LineLayer, PointsLayer, PolygonLayer } from "@/components/map/layers";

type Stop = {
  stop_id: string;
  name?: string | null;
  lat: number;
  lon: number;
  dist_km?: number;
  routes_sample?: string[];
};

function isWgs84Point(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

// Nella feature resta solo l'indice: il popup legge la fermata originale
// (routes_sample in MapLibre arriverebbe come stringa JSON).
function stopsToGeoJSON(stops: Stop[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: stops.map((s, i) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [s.lon, s.lat] },
      properties: { _i: i },
    })),
  };
}

export function TrasportiMap({
  busStops,
  trainStops,
  ciclabili,
  pedonali,
  showBus,
  showTrain,
  showCiclabili,
  showPedonali,
}: {
  busStops: Stop[];
  trainStops: Stop[];
  ciclabili: FeatureCollection | null;
  pedonali: FeatureCollection | null;
  showBus: boolean;
  showTrain: boolean;
  showCiclabili: boolean;
  showPedonali: boolean;
}) {
  const t = useT();
  const bus = useMemo(
    () =>
      showBus
        ? busStops.filter((s) => isWgs84Point(s.lat, s.lon))
        : [],
    [busStops, showBus],
  );
  const train = useMemo(
    () =>
      showTrain
        ? trainStops.filter((s) => isWgs84Point(s.lat, s.lon))
        : [],
    [trainStops, showTrain],
  );
  const busGeo = useMemo(() => stopsToGeoJSON(bus), [bus]);
  const trainGeo = useMemo(() => stopsToGeoJSON(train), [train]);

  const safeCiclabili =
    showCiclabili && ciclabili?.features?.length ? ciclabili : null;
  const safePedonali =
    showPedonali && pedonali?.features?.length ? pedonali : null;

  const fitTo = useMemo(
    () => [busGeo, trainGeo, safeCiclabili, safePedonali],
    [busGeo, trainGeo, safeCiclabili, safePedonali],
  );

  // Come con Leaflet: la rotella scorre la pagina, lo zoom resta sui pulsanti.
  const handleLoad = useCallback((map: MapRef) => {
    map.getMap().scrollZoom.disable();
  }, []);

  return (
    <div className="panel overflow-hidden p-0">
      <MapView
        className="z-0 h-[380px] w-full sm:h-[460px]"
        ariaLabel={t("Mappa trasporti")}
        fitTo={fitTo}
        onLoad={handleLoad}
      >
        <PolygonLayer
          id="trasporti-pedonali-aree"
          data={safePedonali}
          fillColor="#9B59B6"
          fillOpacity={0.28}
          lineColor="#5B2C6F"
          lineWidth={1}
        />
        <LineLayer
          id="trasporti-pedonali"
          data={safePedonali}
          color="#5B2C6F"
          width={1}
          opacity={1}
        />
        <PolygonLayer
          id="trasporti-ciclabili-aree"
          data={safeCiclabili}
          fillColor="#2ECC71"
          fillOpacity={0.35}
          lineColor="#008758"
          lineWidth={2}
        />
        <LineLayer
          id="trasporti-ciclabili"
          data={safeCiclabili}
          color="#008758"
          width={2}
          opacity={1}
        />
        <PointsLayer
          id="trasporti-bus"
          data={busGeo}
          color="#0066CC"
          radius={5}
          strokeColor="#0066CC"
          strokeWidth={1}
          opacity={0.85}
          popup={(p) => {
            const s = bus[Number(p._i)];
            if (!s) return null;
            return (
              <>
                <strong>{s.name ?? s.stop_id}</strong>
                <br />
                {t("Fermata bus")}
                {s.dist_km != null ? ` · ${s.dist_km} km` : ""}
                {s.routes_sample?.length ? (
                  <>
                    <br />
                    {t("Linee")}: {s.routes_sample.join(", ")}
                  </>
                ) : null}
              </>
            );
          }}
        />
        <PointsLayer
          id="trasporti-treno"
          data={trainGeo}
          color="#D9364F"
          radius={8}
          strokeColor="#D9364F"
          strokeWidth={2}
          opacity={0.9}
          popup={(p) => {
            const s = train[Number(p._i)];
            if (!s) return null;
            return (
              <>
                <strong>{s.name ?? s.stop_id}</strong>
                <br />
                {t("Stazione FS")}
                {s.dist_km != null ? ` · ${s.dist_km} km` : ""}
              </>
            );
          }}
        />
      </MapView>
      <p className="m-0 border-t border-[var(--pa-border)] bg-[var(--pa-surface-soft)] px-4 py-2 text-xs text-[var(--pa-muted)]">
        {t("Legenda")}:{" "}
        <span className="font-semibold text-[#0066CC]">{t("fermate bus")}</span>
        {" · "}
        <span className="font-semibold text-[#D9364F]">{t("stazioni FS")}</span>
        {" · "}
        <span className="font-semibold text-[#008758]">{t("ciclabili")}</span>
        {" · "}
        <span className="font-semibold text-[#5B2C6F]">{t("pedonali")}</span>
      </p>
    </div>
  );
}
