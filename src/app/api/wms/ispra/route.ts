import { NextResponse, type NextRequest } from "next/server";
import { getComuneBbox } from "@/lib/comune-config";
import { fetchUa } from "@/lib/http-ua";
import { ISPRA_IDROGEO_WMS } from "@/lib/luogo";

/**
 * Proxy delle tile WMS di ISPRA IdroGEO: il geoserver non manda gli header
 * CORS e MapLibre scarica i raster con fetch. Solo layer in elenco e solo
 * riquadri sul territorio comunale; le tile restano 30 giorni sul CDN.
 */
export const dynamic = "force-dynamic";

const LAYERS = new Set(["pericolosita_frane"]);
const MARGINE_GRADI = 0.1;

function toMercator(lon: number, lat: number): [number, number] {
  const R = 6378137;
  return [(lon * Math.PI * R) / 180, Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R];
}

export async function GET(req: NextRequest) {
  const layer = req.nextUrl.searchParams.get("layer") ?? "";
  const bbox = (req.nextUrl.searchParams.get("bbox") ?? "").split(",").map(Number);
  if (!LAYERS.has(layer) || bbox.length !== 4 || bbox.some((v) => !Number.isFinite(v))) {
    return new NextResponse("richiesta non valida", { status: 400 });
  }
  const b = getComuneBbox();
  const [minX, minY] = toMercator(b.lonMin - MARGINE_GRADI, b.latMin - MARGINE_GRADI);
  const [maxX, maxY] = toMercator(b.lonMax + MARGINE_GRADI, b.latMax + MARGINE_GRADI);
  const [x0, y0, x1, y1] = bbox;
  // La tile deve toccare il territorio e non essere più grande di uno zoom ~9.
  if (x1 < minX || x0 > maxX || y1 < minY || y0 > maxY || x1 - x0 > 80_000) {
    return new NextResponse("fuori area", { status: 400 });
  }
  const qs = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.1.1",
    REQUEST: "GetMap",
    LAYERS: layer,
    STYLES: "",
    FORMAT: "image/png",
    TRANSPARENT: "true",
    SRS: "EPSG:3857",
    WIDTH: "256",
    HEIGHT: "256",
    BBOX: bbox.join(","),
  });
  const res = await fetchUa(`${ISPRA_IDROGEO_WMS}?${qs}`, { timeoutMs: 15_000 });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) {
    return new NextResponse("ISPRA non disponibile", {
      status: 502,
      headers: { "Cache-Control": "public, s-maxage=300" },
    });
  }
  return new NextResponse(await res.arrayBuffer(), {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=2592000",
    },
  });
}
