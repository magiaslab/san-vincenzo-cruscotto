"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Map, {
  AttributionControl,
  NavigationControl,
  Popup,
  ScaleControl,
  type MapLayerMouseEvent,
  type MapRef,
} from "react-map-gl/maplibre";
import { setWorkerUrl, type GeoJSONSource, type MapGeoJSONFeature } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import {
  MAP_ATTRIBUTION,
  MAP_CENTER_LNGLAT,
  MAP_STYLE_URL,
  MAP_ZOOM,
  boundsOf,
} from "@/lib/map-style";

// MapLibre 6 cerca il worker accanto al proprio file, percorso che il bundler
// non conserva: così il bundler emette il file e ne passa l'indirizzo.
if (typeof window !== "undefined") {
  setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
}

export type PopupRenderer = (
  properties: Record<string, unknown>,
  feature: MapGeoJSONFeature,
) => ReactNode;

/** null = layer cliccabile senza popup (es. cluster: il clic avvicina la mappa). */
type Registry = Record<string, PopupRenderer | null>;

type MapViewContextValue = {
  register: (layerId: string, render: PopupRenderer | null) => void;
  unregister: (layerId: string) => void;
  /** Primo layer di etichette della base: i raster vanno sotto, così i nomi restano leggibili. */
  labelLayerId: string | undefined;
};

const MapViewContext = createContext<MapViewContextValue | null>(null);

export function useMapView() {
  const ctx = useContext(MapViewContext);
  if (!ctx) throw new Error("useMapView fuori da <MapView>");
  return ctx;
}

/** Rende cliccabile un layer finché il componente resta montato. */
export function useInteractiveLayer(layerId: string, render: PopupRenderer | null | undefined) {
  const { register, unregister } = useMapView();
  const renderRef = useRef(render);
  renderRef.current = render;
  const enabled = render !== undefined;
  useEffect(() => {
    if (!enabled) return;
    register(layerId, renderRef.current === null ? null : (p, f) => renderRef.current?.(p, f));
    return () => unregister(layerId);
  }, [layerId, enabled, register, unregister]);
}

type PopupState = { lng: number; lat: number; content: ReactNode };

export type MapViewProps = {
  /** Classi per altezza e bordo del contenitore. */
  className?: string;
  ariaLabel?: string;
  center?: [number, number];
  zoom?: number;
  /** Adatta la vista a queste geometrie quando cambia `fitKey` (o al primo caricamento). */
  fitTo?: Array<FeatureCollection | null | undefined>;
  fitKey?: string | number;
  fitMaxZoom?: number;
  /** Stato della vista nell'indirizzo, per condividere un link: true (#zoom/lat/lon) o il nome della chiave (#nome=zoom/lat/lon). */
  hash?: boolean | string;
  /** Clic in un punto senza oggetti cliccabili. */
  onBackgroundClick?: (lngLat: { lng: number; lat: number }) => void;
  onLoad?: (map: MapRef) => void;
  children?: ReactNode;
};

export function MapView({
  className = "h-[400px] w-full",
  ariaLabel,
  center = MAP_CENTER_LNGLAT,
  zoom = MAP_ZOOM,
  fitTo,
  fitKey,
  fitMaxZoom = 15,
  hash = false,
  onBackgroundClick,
  onLoad,
  children,
}: MapViewProps) {
  const mapRef = useRef<MapRef>(null);
  const [registry, setRegistry] = useState<Registry>({});
  const [popup, setPopup] = useState<PopupState | null>(null);
  const [cursor, setCursor] = useState<string>("");
  const [loaded, setLoaded] = useState(false);
  const [labelLayerId, setLabelLayerId] = useState<string | undefined>(undefined);

  const register = useCallback((layerId: string, render: PopupRenderer | null) => {
    setRegistry((r) => ({ ...r, [layerId]: render }));
  }, []);
  const unregister = useCallback((layerId: string) => {
    setRegistry((r) => {
      if (!(layerId in r)) return r;
      const next = { ...r };
      delete next[layerId];
      return next;
    });
  }, []);

  const interactiveLayerIds = useMemo(() => Object.keys(registry), [registry]);

  const fitBounds = useMemo(() => (fitTo ? boundsOf(fitTo) : null), [fitTo]);
  // Adatta la vista solo quando cambia la chiave, non a ogni nuovo array.
  const fitSignature = fitKey ?? (fitBounds ? fitBounds.flat().join(",") : "");
  useEffect(() => {
    const map = mapRef.current;
    if (!loaded || !map || !fitBounds) return;
    const [[w, s], [e, n]] = fitBounds;
    if (w === e && s === n) {
      map.jumpTo({ center: [w, s], zoom: Math.min(fitMaxZoom, 16) });
      return;
    }
    map.fitBounds(fitBounds, { padding: 28, maxZoom: fitMaxZoom, duration: 0 });
    // fitBounds è derivato da fitSignature: basta quella come dipendenza.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, fitSignature, fitMaxZoom]);

  const handleLoad = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const firstSymbol = map
      .getMap()
      .getStyle()
      .layers?.find((l) => l.type === "symbol");
    setLabelLayerId(firstSymbol?.id);
    setLoaded(true);
    onLoad?.(map);
  }, [onLoad]);

  const handleClick = useCallback(
    async (e: MapLayerMouseEvent) => {
      const f = e.features?.[0] as MapGeoJSONFeature | undefined;
      const map = mapRef.current?.getMap();
      if (f && map) {
        const props = (f.properties ?? {}) as Record<string, unknown>;
        if (props.cluster && f.geometry.type === "Point") {
          const source = map.getSource(f.source) as GeoJSONSource | undefined;
          if (source) {
            const z = await source.getClusterExpansionZoom(Number(props.cluster_id));
            map.easeTo({ center: f.geometry.coordinates as [number, number], zoom: z });
          }
          return;
        }
        const render = registry[f.layer.id];
        if (render) {
          const at =
            f.geometry.type === "Point"
              ? { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }
              : e.lngLat;
          setPopup({ lng: at.lng, lat: at.lat, content: render(props, f) });
          return;
        }
      }
      setPopup(null);
      onBackgroundClick?.(e.lngLat);
    },
    [registry, onBackgroundClick],
  );

  const ctx = useMemo(
    () => ({ register, unregister, labelLayerId }),
    [register, unregister, labelLayerId],
  );

  return (
    <div className={`relative overflow-hidden ${className}`} role="region" aria-label={ariaLabel}>
      <MapViewContext.Provider value={ctx}>
        <Map
          ref={mapRef}
          mapStyle={MAP_STYLE_URL}
          initialViewState={{ longitude: center[0], latitude: center[1], zoom }}
          style={{ width: "100%", height: "100%" }}
          hash={hash}
          attributionControl={false}
          cooperativeGestures={false}
          interactiveLayerIds={interactiveLayerIds}
          cursor={cursor}
          onMouseEnter={() => setCursor("pointer")}
          onMouseLeave={() => setCursor("")}
          onClick={handleClick}
          onLoad={handleLoad}
        >
          <NavigationControl position="top-left" showCompass={false} />
          <ScaleControl position="bottom-left" unit="metric" />
          <AttributionControl position="bottom-right" compact customAttribution={MAP_ATTRIBUTION} />
          {loaded ? children : null}
          {popup ? (
            <Popup
              longitude={popup.lng}
              latitude={popup.lat}
              onClose={() => setPopup(null)}
              closeOnClick={false}
              maxWidth="18rem"
              className="cruscotto-popup"
            >
              {popup.content}
            </Popup>
          ) : null}
        </Map>
      </MapViewContext.Provider>
    </div>
  );
}

export default MapView;
