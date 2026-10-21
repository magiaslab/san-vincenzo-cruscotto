"use client";

import { useT } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FeatureCollection } from "geojson";
import type { MapRef } from "react-map-gl/maplibre";
import {
  COMUNE_NOME,
  METEO_LAT,
  METEO_LON,
  RAINVIEWER_ATTRIBUTION_URL,
} from "@/lib/constants";
import {
  DataUnavailable,
  LoadingBlock,
  PanelHeading,
  SolidButton,
} from "@/components/ui";
import { MapView } from "@/components/map/MapView";
import { PointsLayer, RasterTilesLayer } from "@/components/map/layers";
import { CloudRain } from "lucide-react";

type RadarFrame = {
  time: number;
  path: string;
  tileUrl: string;
  label: string;
  isNowcast?: boolean;
};

type RadarResponse = {
  frames: RadarFrame[];
  infrared: RadarFrame[];
  defaultIndex: number;
  error?: string;
};

/** Zoom iniziale locale Toscana / San Vincenzo (radar nativo max z7). */
const INITIAL_ZOOM = 8;
const RADAR_MAX_NATIVE_ZOOM = 7;
/** Tile RainViewer da 512 px: lo zoom delle tile è quello della mappa meno uno. */
const RADAR_TILE_MAXZOOM = RADAR_MAX_NATIVE_ZOOM - 1;
const RADAR_ATTRIBUTION = `Radar <a href="${RAINVIEWER_ATTRIBUTION_URL}" target="_blank" rel="noopener noreferrer">RainViewer</a>`;

const METEO_POINT: FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [METEO_LON, METEO_LAT] },
      properties: {},
    },
  ],
};

export default function MeteoRadarMap() {
  const t = useT();
  const [data, setData] = useState<RadarResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [opacity, setOpacity] = useState(0.65);
  const [layer, setLayer] = useState<"radar" | "infrared">("radar");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/meteo/radar", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error("radar");
        return r.json();
      })
      .then((json: RadarResponse) => {
        if (cancelled) return;
        setData(json);
        setIndex(json.defaultIndex ?? Math.max(0, (json.frames?.length ?? 1) - 1));
      })
      .catch(() => {
        if (!cancelled) setError("Impossibile caricare il radar precipitazioni");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const frames = useMemo(() => {
    if (!data) return [];
    return layer === "radar" ? data.frames ?? [] : data.infrared ?? [];
  }, [data, layer]);

  useEffect(() => {
    if (!playing || frames.length < 2) return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % frames.length);
    }, 900);
    return () => window.clearInterval(id);
  }, [playing, frames.length]);

  useEffect(() => {
    if (frames.length === 0) return;
    setIndex((i) => Math.min(i, frames.length - 1));
  }, [frames.length]);

  const current = frames[index] ?? null;
  const currentUrl = current?.tileUrl ?? null;
  // Stesso array finché l'URL non cambia: la sorgente aggiorna le tile senza rimontare la mappa.
  const radarTiles = useMemo(() => (currentUrl ? [currentUrl] : null), [currentUrl]);

  const handleMapLoad = useCallback((map: MapRef) => {
    map.getMap().setMinZoom(5);
    map.getMap().setMaxZoom(16);
  }, []);

  const toggleClass = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold transition ${
      active
        ? "bg-[var(--pa-primary)] text-white"
        : "bg-[var(--pa-surface-soft)] text-[var(--pa-ink)] hover:bg-[color-mix(in_srgb,var(--pa-primary)_12%,white)]"
    }`;

  return (
    <div className="panel overflow-hidden p-0">
      <div className="border-b border-[var(--pa-border)] px-4 py-3">
        <PanelHeading
          title={t("Radar precipitazioni")}
          icon={CloudRain}
          className="mb-2"
          actions={
            <>
              <button
                type="button"
                className={toggleClass(layer === "radar")}
                style={layer === "radar" ? { color: "#ffffff" } : undefined}
                onClick={() => {
                  setLayer("radar");
                  setPlaying(false);
                }}
              >
                Radar
              </button>
              <button
                type="button"
                className={toggleClass(layer === "infrared")}
                style={layer === "infrared" ? { color: "#ffffff" } : undefined}
                onClick={() => {
                  setLayer("infrared");
                  setPlaying(false);
                }}
                disabled={!data?.infrared?.length}
              >
                Satellite IR
              </button>
              <SolidButton
                onClick={() => setPlaying((p) => !p)}
                disabled={frames.length < 2}
              >
                {playing ? "Pausa" : "Play"}
              </SolidButton>
            </>
          }
        />
        <label className="flex items-center gap-2 text-xs text-[var(--pa-muted)]">
          Opacità
          <input
            type="range"
            min={20}
            max={100}
            value={Math.round(opacity * 100)}
            onChange={(e) => setOpacity(Number(e.target.value) / 100)}
          />
        </label>
      </div>

      {error ? (
        <div className="p-4">
          <DataUnavailable message={error} />
        </div>
      ) : null}
      {!data && !error ? (
        <div className="p-4">
          <LoadingBlock label={t("Caricamento frame radar…")} />
        </div>
      ) : null}

      {data && frames.length === 0 ? (
        <div className="p-4">
          <DataUnavailable message={t("Nessun frame disponibile per questo layer.")} />
        </div>
      ) : null}

      {data && frames.length > 0 ? (
        <>
          <MapView
            className="isolate h-[480px] w-full"
            ariaLabel={t("Radar precipitazioni")}
            center={[METEO_LON, METEO_LAT]}
            zoom={INITIAL_ZOOM}
            onLoad={handleMapLoad}
          >
            {radarTiles ? (
              <RasterTilesLayer
                id="meteo-radar"
                tiles={radarTiles}
                tileSize={512}
                maxzoom={RADAR_TILE_MAXZOOM}
                opacity={opacity}
                attribution={RADAR_ATTRIBUTION}
                placement="top"
              />
            ) : null}
            <PointsLayer
              id="meteo-punto"
              data={METEO_POINT}
              color="#0066CC"
              radius={9}
              strokeColor="#ffffff"
              strokeWidth={2}
              opacity={1}
              popup={() => t("{comune} — punto meteo di riferimento", { comune: COMUNE_NOME })}
            />
          </MapView>

          <div className="space-y-2 border-t border-[#d9e6f2] bg-[#f5f8fc] px-4 py-3">
            <input
              type="range"
              className="w-full"
              min={0}
              max={Math.max(0, frames.length - 1)}
              value={index}
              onChange={(e) => {
                setPlaying(false);
                setIndex(Number(e.target.value));
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5b6f82]">
              <span>
                Frame {index + 1}/{frames.length}
                {current?.isNowcast ? " · nowcast" : ""} — {current?.label}
              </span>
              <span>
                Zoom rotella/pinch · radar nativo fino a z{RADAR_MAX_NATIVE_ZOOM} ·{" "}
                <a
                  href={RAINVIEWER_ATTRIBUTION_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  RainViewer
                </a>
              </span>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
