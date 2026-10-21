#!/usr/bin/env node
/**
 * Produce public/data/sezioni-censimento.geojson: confini delle sezioni di
 * censimento ISTAT 2021 del comune con le variabili principali del
 * Censimento permanente (via MCP Cruscotto Italia, censimento_sezione_search).
 *
 * I confini vengono dalle basi territoriali ISTAT della regione, convertite
 * prima in GeoJSON a righe (una feature per riga):
 *
 *   curl -O https://www.istat.it/storage/cartografia/basi_territoriali/2021/R09_21.zip
 *   unzip R09_21.zip
 *   npx -y -p shapefile shp2json -n SHP/R09_21_WGS84.shp > r09.ndjson
 *   node scripts/sync-sezioni-censimento.mjs --input r09.ndjson
 *
 * Il file ISTAT è in UTM 32N (EPSG:32632): lo script riproietta in WGS84.
 */
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "public/data/sezioni-censimento.geojson");
const MCP = "https://cruscotto-italia-mcp.agid.workers.dev/mcp";

/** UTM 32N (WGS84) -> [lon, lat], formula inversa di Transverse Mercator. */
function utm32ToLonLat([x, y]) {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const lon0 = (9 * Math.PI) / 180;
  const m = y / k0;
  const mu = m / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const sin1 = Math.sin(phi1);
  const cos1 = Math.cos(phi1);
  const tan1 = Math.tan(phi1);
  const n1 = a / Math.sqrt(1 - e2 * sin1 ** 2);
  const t1 = tan1 ** 2;
  const c1 = ep2 * cos1 ** 2;
  const r1 = (a * (1 - e2)) / (1 - e2 * sin1 ** 2) ** 1.5;
  const d = (x - 500000) / (n1 * k0);
  const lat =
    phi1 -
    ((n1 * tan1) / r1) *
      (d ** 2 / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * ep2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * ep2 - 3 * c1 ** 2) * d ** 6) / 720);
  const lon =
    lon0 +
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * ep2 + 24 * t1 ** 2) * d ** 5) / 120) /
      cos1;
  const r = (v) => Math.round(((v * 180) / Math.PI) * 1e6) / 1e6;
  return [r(lon), r(lat)];
}

function reproject(geometry) {
  const ring = (r) => r.map(utm32ToLonLat);
  if (geometry.type === "Polygon") {
    return { type: "Polygon", coordinates: geometry.coordinates.map(ring) };
  }
  if (geometry.type === "MultiPolygon") {
    return { type: "MultiPolygon", coordinates: geometry.coordinates.map((p) => p.map(ring)) };
  }
  throw new Error(`geometria inattesa: ${geometry.type}`);
}

async function mcpRanking(istat, order) {
  const res = await fetch(MCP, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "censimento_sezione_search",
        arguments: { istat_code: istat, var_name: "P1", top: 50, order },
      },
    }),
  });
  if (!res.ok) throw new Error(`MCP HTTP ${res.status}`);
  const raw = await res.text();
  const line = raw.startsWith("data:") ? raw.split("\n").find((l) => l.startsWith("data: ")).slice(6) : raw;
  const text = JSON.parse(line).result.content.map((c) => c.text).join("");
  return JSON.parse(text);
}

const sum = (v, from, to) => {
  let s = 0;
  for (let i = from; i <= to; i++) s += Number(v[`P${i}`] ?? 0);
  return s;
};
const pct = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

async function main() {
  const argI = process.argv.indexOf("--input");
  const input = argI >= 0 ? process.argv[argI + 1] : null;
  if (!input) throw new Error("serve --input <file .ndjson da shp2json -n>");
  const cfg = JSON.parse(await readFile(path.join(ROOT, "config/comune.json"), "utf8"));
  const istat = String(cfg.istat_code);
  const proCom = Number(istat);

  // Le sezioni con dati sono poche decine: due ranking (alto e basso) le coprono tutte.
  const vars = new Map();
  let nConDati = 0;
  for (const order of ["desc", "asc"]) {
    const r = await mcpRanking(istat, order);
    nConDati = r.n_sezioni_con_dati;
    for (const s of r.risultati) vars.set(String(s.sez_id), s.vars);
  }
  if (vars.size < nConDati) {
    console.warn(`Attenzione: variabili per ${vars.size} sezioni su ${nConDati} con dati.`);
  }

  const features = [];
  const rl = createInterface({ input: createReadStream(input), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.includes(`"PRO_COM":${proCom},`)) continue;
    const f = JSON.parse(line);
    const p = f.properties;
    if (p.PRO_COM !== proCom) continue;
    const id = String(p.SEZ21_ID);
    const v = vars.get(id);
    const props = { sez_id: id, sezione: p.SEZ21, residenti_2021: p.POP21, edifici_2021: p.EDI21 };
    if (v) {
      const abitazioni = Number(v.A8 ?? 0);
      const over65 = sum(v, 27, 29);
      Object.assign(props, {
        residenti: Number(v.P1 ?? 0),
        eta_0_14: sum(v, 14, 16),
        eta_15_64: sum(v, 17, 26),
        eta_65_piu: over65,
        pct_65_piu: pct(over65, Number(v.P1 ?? 0)),
        stranieri: Number(v.ST1 ?? 0),
        famiglie: Number(v.PF1 ?? 0),
        abitazioni,
        abitazioni_occupate: Number(v.A2 ?? 0),
        abitazioni_non_occupate: Number(v.A3 ?? 0),
        pct_non_occupate: pct(Number(v.A3 ?? 0), abitazioni),
      });
    }
    features.push({ type: "Feature", properties: props, geometry: reproject(f.geometry) });
  }
  features.sort((a, b) => a.properties.sezione - b.properties.sezione);

  const fc = {
    type: "FeatureCollection",
    name: "sezioni-censimento",
    fonte:
      "ISTAT, Basi territoriali 2021 e variabili del Censimento permanente (via Cruscotto Italia, AgID) — CC BY 3.0 IT",
    aggiornato: new Date().toISOString().slice(0, 10),
    features,
  };
  await writeFile(OUT, JSON.stringify(fc) + "\n");
  const conDati = features.filter((f) => f.properties.residenti != null).length;
  console.log(`Scritte ${features.length} sezioni (${conDati} con variabili) in ${path.relative(ROOT, OUT)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
