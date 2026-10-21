/**
 * Base cartografica e utilità condivise per le mappe MapLibre.
 * OpenFreeMap: tile vettoriali gratuite, senza chiave API.
 */
import type { FeatureCollection, Geometry, Position } from "geojson";
import { MAP_CENTER, MAP_DEFAULT_ZOOM } from "@/lib/constants";

export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

/** Lo stile Positron non dichiara attribuzioni: vanno aggiunte a mano. */
export const MAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

/** Font disponibili nello stile (per etichette dei cluster e simili). */
export const MAP_FONT_BOLD = ["Noto Sans Bold"];

/** MAP_CENTER in config è [lat, lon]; MapLibre vuole [lon, lat]. */
export const MAP_CENTER_LNGLAT: [number, number] = [MAP_CENTER[1], MAP_CENTER[0]];
export const MAP_ZOOM = MAP_DEFAULT_ZOOM;

export type LngLatBbox = [[number, number], [number, number]];

function extend(b: number[], p: Position) {
  const [lon, lat] = p;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
  if (lon < b[0]) b[0] = lon;
  if (lat < b[1]) b[1] = lat;
  if (lon > b[2]) b[2] = lon;
  if (lat > b[3]) b[3] = lat;
}

function walk(b: number[], g: Geometry | null | undefined) {
  if (!g) return;
  switch (g.type) {
    case "Point":
      extend(b, g.coordinates);
      break;
    case "MultiPoint":
    case "LineString":
      g.coordinates.forEach((p) => extend(b, p));
      break;
    case "MultiLineString":
    case "Polygon":
      g.coordinates.forEach((r) => r.forEach((p) => extend(b, p)));
      break;
    case "MultiPolygon":
      g.coordinates.forEach((poly) => poly.forEach((r) => r.forEach((p) => extend(b, p))));
      break;
    case "GeometryCollection":
      g.geometries.forEach((x) => walk(b, x));
      break;
  }
}

/** Riquadro che contiene tutte le geometrie, o null se non ce ne sono. */
export function boundsOf(collections: Array<FeatureCollection | null | undefined>): LngLatBbox | null {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const fc of collections) {
    for (const f of fc?.features ?? []) walk(b, f.geometry);
  }
  if (!Number.isFinite(b[0])) return null;
  return [
    [b[0], b[1]],
    [b[2], b[3]],
  ];
}

/** Tile WMS in EPSG:3857 per una sorgente raster MapLibre. */
export function wmsTiles(
  url: string,
  layers: string,
  opts: { format?: string; transparent?: boolean; version?: string; styles?: string; extra?: Record<string, string> } = {},
): string[] {
  const params = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: opts.version ?? "1.1.1",
    REQUEST: "GetMap",
    LAYERS: layers,
    STYLES: opts.styles ?? "",
    FORMAT: opts.format ?? "image/png",
    TRANSPARENT: String(opts.transparent ?? true),
    SRS: "EPSG:3857",
    WIDTH: "256",
    HEIGHT: "256",
    ...opts.extra,
  });
  const sep = url.includes("?") ? "&" : "?";
  // {bbox-epsg-3857} va lasciato non codificato: lo sostituisce MapLibre.
  return [`${url}${sep}${params.toString()}&BBOX={bbox-epsg-3857}`];
}

function inRing(lon: number, lat: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(lon: number, lat: number, rings: Position[][]): boolean {
  if (!rings.length || !inRing(lon, lat, rings[0])) return false;
  return !rings.slice(1).some((hole) => inRing(lon, lat, hole));
}

/** Prima feature poligonale che contiene il punto. */
export function featureAt<F extends FeatureCollection>(
  fc: F | null | undefined,
  lon: number,
  lat: number,
): F["features"][number] | null {
  for (const f of fc?.features ?? []) {
    const g = f.geometry;
    if (g?.type === "Polygon" && inPolygon(lon, lat, g.coordinates)) return f;
    if (g?.type === "MultiPolygon" && g.coordinates.some((p) => inPolygon(lon, lat, p))) return f;
  }
  return null;
}
