/**
 * Scheda del luogo: cosa dicono le fonti aperte su un punto della mappa.
 * Quota (Open-Meteo, DEM Copernicus 90 m), pericolosità frane e alluvioni
 * (ISPRA IdroGEO) e vincoli/aree protette dei WMS regionali in config.
 * Particella e sezione di censimento le calcola il browser dai file già caricati.
 */
import { COMUNE } from "@/lib/comune-config";
import { fetchUa } from "@/lib/http-ua";

export const ISPRA_IDROGEO_WMS = "https://idrogeo.isprambiente.it/geoserver/idrogeo/wms";

export type VoceLuogo = { tema: string; valore: string; fonte: string };

export type LuogoInfo = {
  lat: number;
  lon: number;
  quota_m: number | null;
  rischi: VoceLuogo[];
  vincoli: VoceLuogo[];
  /** Fonti che non hanno risposto: il resto della scheda resta valido. */
  non_disponibili: string[];
};

/** Riquadro di 50 m attorno al punto, in EPSG:3857, per GetFeatureInfo. */
function bbox3857(lon: number, lat: number, half = 25): string {
  const R = 6378137;
  const x = (lon * Math.PI * R) / 180;
  const y = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R;
  return [x - half, y - half, x + half, y + half].join(",");
}

function gfiUrl(base: string, layer: string, lon: number, lat: number, format: string): string {
  const qs = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.1.1",
    REQUEST: "GetFeatureInfo",
    SRS: "EPSG:3857",
    BBOX: bbox3857(lon, lat),
    WIDTH: "101",
    HEIGHT: "101",
    X: "50",
    Y: "50",
    STYLES: "",
    LAYERS: layer,
    QUERY_LAYERS: layer,
    INFO_FORMAT: format,
    FEATURE_COUNT: "5",
  });
  return `${base}${base.includes("?") ? "&" : "?"}${qs}`;
}

/** Testo di MapServer: righe "chiave = 'valore'" per ogni feature trovata. */
function parseMapServerText(text: string): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  let cur: Record<string, string> | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*Feature \d+:/.test(line)) {
      cur = {};
      out.push(cur);
      continue;
    }
    const m = line.match(/^\s*([\w.]+)\s*=\s*'(.*)'\s*$/);
    if (m && cur) cur[m[1]] = m[2];
  }
  return out;
}

const CAMPI_NOME = ["nome", "NOME", "denominazione", "DENOMINAZ", "tipo", "TIPO", "VIN_COD", "DESCRIZIONE"];

function descrivi(row: Record<string, string>): string {
  const parti: string[] = [];
  for (const k of CAMPI_NOME) {
    const v = row[k]?.trim();
    if (v && !parti.includes(v)) parti.push(k === "VIN_COD" ? `vincolo ${v}` : v);
  }
  return parti.join(" · ");
}

async function quota(lon: number, lat: number): Promise<number | null> {
  const res = await fetchUa(
    `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`,
    { timeoutMs: 8_000 },
  );
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const json = (await res.json()) as { elevation?: number[] };
  const v = json.elevation?.[0];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

async function ispra(layer: string, tema: string, lon: number, lat: number): Promise<VoceLuogo[]> {
  const res = await fetchUa(gfiUrl(ISPRA_IDROGEO_WMS, layer, lon, lat, "application/json"), {
    timeoutMs: 10_000,
  });
  if (!res.ok) throw new Error(`ISPRA ${res.status}`);
  const json = (await res.json()) as { features?: Array<{ properties?: Record<string, unknown> }> };
  const valori = new Set<string>();
  for (const f of json.features ?? []) {
    for (const [k, v] of Object.entries(f.properties ?? {})) {
      if (k !== "id" && typeof v === "string" && v.trim()) valori.add(v.trim());
    }
  }
  return [...valori].map((valore) => ({ tema, valore, fonte: "ISPRA IdroGEO" }));
}

async function wmsRegione(
  layer: { label: string; url: string; layer: string; attribution?: string },
  lon: number,
  lat: number,
): Promise<VoceLuogo[]> {
  const res = await fetchUa(gfiUrl(layer.url, layer.layer, lon, lat, "text/plain"), {
    timeoutMs: 10_000,
  });
  if (!res.ok) throw new Error(`${layer.label} ${res.status}`);
  return parseMapServerText(await res.text()).map((row) => ({
    tema: layer.label,
    valore: descrivi(row) || "presente",
    fonte: layer.attribution || "Geoportale regionale",
  }));
}

export async function buildLuogo(lon: number, lat: number): Promise<LuogoInfo> {
  const non_disponibili: string[] = [];
  const tieni = async <T,>(nome: string, p: Promise<T>, vuoto: T): Promise<T> => {
    try {
      return await p;
    } catch {
      non_disponibili.push(nome);
      return vuoto;
    }
  };
  const wms = COMUNE.regione_opendata.geoportale_wms.filter((l) => l.tipo === "wms");
  const [q, frane, alluvioni, ...vincoli] = await Promise.all([
    tieni("Quota (Open-Meteo)", quota(lon, lat), null),
    tieni("Frane (ISPRA)", ispra("pericolosita_frane", "Pericolosità frane", lon, lat), []),
    tieni("Alluvioni (ISPRA)", ispra("pericolosita_alluvioni", "Pericolosità alluvioni", lon, lat), []),
    ...wms.map((l) => tieni(l.label, wmsRegione(l, lon, lat), [] as VoceLuogo[])),
  ]);
  return {
    lat,
    lon,
    quota_m: q,
    rischi: [...frane, ...alluvioni],
    vincoli: vincoli.flat(),
    non_disponibili,
  };
}
