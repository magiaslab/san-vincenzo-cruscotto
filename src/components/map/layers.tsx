"use client";

import { Layer, Source } from "react-map-gl/maplibre";
import type { ExpressionSpecification } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { MAP_FONT_BOLD, wmsTiles } from "@/lib/map-style";
import { useInteractiveLayer, useMapView, type PopupRenderer } from "./MapView";

type Color = string | ExpressionSpecification;
type Num = number | ExpressionSpecification;

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

type PointsLayerProps = {
  id: string;
  data: FeatureCollection | string | null | undefined;
  color?: Color;
  radius?: Num;
  strokeColor?: Color;
  strokeWidth?: number;
  opacity?: number;
  /** Raggruppa i punti vicini; il clic sul gruppo avvicina la mappa. */
  cluster?: boolean;
  clusterColor?: string;
  minzoom?: number;
  visible?: boolean;
  popup?: PopupRenderer;
};

export function PointsLayer({
  id,
  data,
  color = "#0066CC",
  radius = 6,
  strokeColor = "#ffffff",
  strokeWidth = 1.5,
  opacity = 0.9,
  cluster = false,
  clusterColor,
  minzoom,
  visible = true,
  popup,
}: PointsLayerProps) {
  useInteractiveLayer(id, popup);
  useInteractiveLayer(`${id}-clusters`, cluster ? null : undefined);
  const visibility = visible ? "visible" : "none";
  const fill = clusterColor ?? (typeof color === "string" ? color : "#0066CC");
  return (
    <Source
      id={id}
      type="geojson"
      data={data ?? EMPTY}
      cluster={cluster}
      clusterRadius={42}
      clusterMaxZoom={15}
    >
      {cluster ? (
        <>
          <Layer
            id={`${id}-clusters`}
            type="circle"
            filter={["has", "point_count"]}
            layout={{ visibility }}
            paint={{
              "circle-color": fill,
              "circle-opacity": 0.85,
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 2,
              "circle-radius": ["step", ["get", "point_count"], 14, 10, 18, 50, 24],
            }}
          />
          <Layer
            id={`${id}-count`}
            type="symbol"
            filter={["has", "point_count"]}
            layout={{
              visibility,
              "text-field": ["get", "point_count_abbreviated"],
              "text-font": MAP_FONT_BOLD,
              "text-size": 12,
              "text-allow-overlap": true,
            }}
            paint={{ "text-color": "#ffffff" }}
          />
        </>
      ) : null}
      <Layer
        id={id}
        type="circle"
        minzoom={minzoom}
        filter={cluster ? ["!", ["has", "point_count"]] : ["==", ["geometry-type"], "Point"]}
        layout={{ visibility }}
        paint={{
          "circle-color": color,
          "circle-radius": radius,
          "circle-opacity": opacity,
          "circle-stroke-color": strokeColor,
          "circle-stroke-width": strokeWidth,
        }}
      />
    </Source>
  );
}

type PolygonLayerProps = {
  id: string;
  data: FeatureCollection | string | null | undefined;
  fillColor?: Color;
  fillOpacity?: Num;
  lineColor?: Color;
  lineWidth?: Num;
  minzoom?: number;
  visible?: boolean;
  popup?: PopupRenderer;
};

export function PolygonLayer({
  id,
  data,
  fillColor = "#0066CC",
  fillOpacity = 0.2,
  lineColor = "#0066CC",
  lineWidth = 1.5,
  minzoom,
  visible = true,
  popup,
}: PolygonLayerProps) {
  useInteractiveLayer(id, popup);
  const visibility = visible ? "visible" : "none";
  return (
    <Source id={id} type="geojson" data={data ?? EMPTY}>
      <Layer
        id={id}
        type="fill"
        minzoom={minzoom}
        layout={{ visibility }}
        filter={["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]]}
        paint={{ "fill-color": fillColor, "fill-opacity": fillOpacity }}
      />
      <Layer
        id={`${id}-outline`}
        type="line"
        minzoom={minzoom}
        layout={{ visibility }}
        filter={["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]]}
        paint={{ "line-color": lineColor, "line-width": lineWidth }}
      />
    </Source>
  );
}

type LineLayerProps = {
  id: string;
  data: FeatureCollection | string | null | undefined;
  color?: Color;
  width?: Num;
  opacity?: number;
  dasharray?: number[];
  visible?: boolean;
  popup?: PopupRenderer;
};

export function LineLayer({
  id,
  data,
  color = "#0066CC",
  width = 3,
  opacity = 0.9,
  dasharray,
  visible = true,
  popup,
}: LineLayerProps) {
  useInteractiveLayer(id, popup);
  return (
    <Source id={id} type="geojson" data={data ?? EMPTY}>
      <Layer
        id={id}
        type="line"
        filter={["in", ["geometry-type"], ["literal", ["LineString", "MultiLineString"]]]}
        layout={{ visibility: visible ? "visible" : "none", "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": color,
          "line-width": width,
          "line-opacity": opacity,
          ...(dasharray ? { "line-dasharray": dasharray } : {}),
        }}
      />
    </Source>
  );
}

type RasterTilesLayerProps = {
  id: string;
  tiles: string[];
  attribution?: string;
  opacity?: number;
  tileSize?: number;
  maxzoom?: number;
  visible?: boolean;
  /** Di default sotto le etichette della base; "top" per metterlo sopra a tutto. */
  placement?: "below-labels" | "top";
};

export function RasterTilesLayer({
  id,
  tiles,
  attribution,
  opacity = 0.7,
  tileSize = 256,
  maxzoom,
  visible = true,
  placement = "below-labels",
}: RasterTilesLayerProps) {
  const { labelLayerId } = useMapView();
  return (
    <Source
      id={id}
      type="raster"
      tiles={tiles}
      tileSize={tileSize}
      attribution={attribution}
      maxzoom={maxzoom}
    >
      <Layer
        id={id}
        type="raster"
        beforeId={placement === "below-labels" ? labelLayerId : undefined}
        layout={{ visibility: visible ? "visible" : "none" }}
        paint={{ "raster-opacity": opacity, "raster-fade-duration": 150 }}
      />
    </Source>
  );
}

type WmsLayerProps = Omit<RasterTilesLayerProps, "tiles" | "tileSize"> & {
  url: string;
  layers: string;
};

export function WmsLayer({ url, layers, ...rest }: WmsLayerProps) {
  return <RasterTilesLayer tiles={wmsTiles(url, layers)} {...rest} />;
}
