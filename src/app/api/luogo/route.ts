import { NextResponse, type NextRequest } from "next/server";
import { getComuneBbox } from "@/lib/comune-config";
import { buildLuogo } from "@/lib/luogo";

export const dynamic = "force-dynamic";

/** Margine attorno al bbox comunale: si può cliccare un po' oltre il confine. */
const MARGINE = 0.05;

export async function GET(req: NextRequest) {
  const lat = Number(req.nextUrl.searchParams.get("lat"));
  const lon = Number(req.nextUrl.searchParams.get("lon"));
  const b = getComuneBbox();
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < b.latMin - MARGINE ||
    lat > b.latMax + MARGINE ||
    lon < b.lonMin - MARGINE ||
    lon > b.lonMax + MARGINE
  ) {
    return NextResponse.json({ error: "Punto fuori dal territorio comunale" }, { status: 400 });
  }
  // Arrotondato a ~10 m: clic vicini condividono la cache del CDN.
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  const data = await buildLuogo(r(lon), r(lat));
  return NextResponse.json(data, {
    headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
