"use client";

import { useMemo } from "react";
import type { FeatureCollection } from "geojson";
import { useT } from "@/lib/i18n";
import { MapView } from "@/components/map/MapView";
import { PointsLayer, PolygonLayer } from "@/components/map/layers";

export function AcquaMap({ geojson }: { geojson: FeatureCollection }) {
  const t = useT();
  const { polygons, points } = useMemo(() => {
    const polys: FeatureCollection = { type: "FeatureCollection", features: [] };
    const pts: FeatureCollection = { type: "FeatureCollection", features: [] };
    for (const f of geojson.features) {
      const type = f.geometry?.type;
      if (type === "Polygon" || type === "MultiPolygon") polys.features.push(f);
      else if (type === "Point") pts.features.push(f);
    }
    return { polygons: polys, points: pts };
  }, [geojson]);

  return (
    <MapView
      className="z-0 h-[320px] w-full sm:h-[420px]"
      ariaLabel={t("Mappa acquedotti e fontanelle")}
      fitTo={[geojson]}
    >
      <PolygonLayer
        id="acqua-zone"
        data={polygons}
        fillColor="#4aa3c7"
        fillOpacity={0.22}
        lineColor="#0b6e99"
        lineWidth={2}
        popup={(p) => (
          <>
            <strong>{String(p.acquedotto || t("Etichetta"))}</strong>
            {p.cod_acq ? (
              <>
                <br />
                {String(p.cod_acq)}
              </>
            ) : null}
          </>
        )}
      />
      <PointsLayer
        id="acqua-fontanelle"
        data={points}
        color={["case", ["to-boolean", ["get", "alta_qualita"]], "#008758", "#0b6e99"]}
        radius={["case", ["to-boolean", ["get", "alta_qualita"]], 8, 6]}
        popup={(p) => (
          <>
            <strong>{String(p.strada || p.tipo || t("Fontanella"))}</strong>
            {p.ubicazione ? (
              <>
                <br />
                {String(p.ubicazione)}
              </>
            ) : null}
            {p.alta_qualita === true || p.alta_qualita === "true" ? (
              <>
                <br />
                {t("Alta qualità")}
              </>
            ) : null}
          </>
        )}
      />
    </MapView>
  );
}
