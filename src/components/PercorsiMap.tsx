"use client";

import { useMemo } from "react";
import type { FeatureCollection } from "geojson";
import { useT } from "@/lib/i18n";
import { MapView, type PopupRenderer } from "@/components/map/MapView";
import { LineLayer } from "@/components/map/layers";
import {
  percorsoColor,
  type PercorsiGeoJSON,
  type PercorsoTipo,
} from "@/lib/percorsi";

export function PercorsiMap({
  geojson,
  selectedId,
  onSelect,
}: {
  geojson: PercorsiGeoJSON;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useT();

  // MapLibre scarta gli id stringa delle feature: id e colore vanno nelle proprietà.
  const { all, selected } = useMemo(() => {
    const withProps = geojson.features.map((f) => ({
      ...f,
      properties: {
        ...f.properties,
        _id: String(f.id),
        _color: percorsoColor(f.properties.tipo as PercorsoTipo),
      },
    }));
    return {
      all: { type: "FeatureCollection", features: withProps } as FeatureCollection,
      selected: {
        type: "FeatureCollection",
        features: withProps.filter((f) => f.id === selectedId),
      } as FeatureCollection,
    };
  }, [geojson, selectedId]);

  const popup: PopupRenderer = (p) => {
    const f = geojson.features.find((x) => String(x.id) === String(p._id));
    if (!f) return null;
    // Il popup si apre al clic: è il momento in cui selezionare il percorso.
    onSelect(String(f.id));
    const tipo = f.properties.tipo as PercorsoTipo;
    return (
      <>
        <strong>{f.properties.nome}</strong>
        <br />
        {t(labelTipo(tipo))}
        {f.properties.ref ? ` · ${f.properties.ref}` : ""}
        {f.properties.distanza_km != null
          ? ` · ${f.properties.distanza_km} km`
          : ""}
      </>
    );
  };

  return (
    <MapView
      className="z-0 h-[360px] w-full sm:h-[460px]"
      ariaLabel={t("Mappa percorsi")}
      fitTo={[selected.features.length ? selected : all]}
      fitKey={`${selectedId ?? "tutti"}-${geojson.features.length}`}
    >
      <LineLayer
        id="percorsi"
        data={all}
        color={["get", "_color"]}
        width={3}
        opacity={0.75}
        popup={popup}
      />
      <LineLayer
        id="percorsi-selezionato"
        data={selected}
        color={["get", "_color"]}
        width={6}
        opacity={1}
        popup={popup}
      />
    </MapView>
  );
}

function labelTipo(tipo: PercorsoTipo): string {
  switch (tipo) {
    case "bicycle":
      return "Ciclabile";
    case "mtb":
      return "MTB";
    case "hiking":
      return "Sentiero";
    default:
      return "Pedonale";
  }
}
