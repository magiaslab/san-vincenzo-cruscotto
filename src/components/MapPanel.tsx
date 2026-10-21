"use client";

import { useT } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ExpressionSpecification } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { CATASTO_GEOJSON_URL, COMUNE_NOME } from "@/lib/constants";
import { COMUNE, isFeatureEnabled } from "@/lib/comune-config";
import { EFFIS_FWI_LAYER, EFFIS_HOTSPOT_LAYER, EFFIS_WMS_URL } from "@/lib/effis";
import { featureAt } from "@/lib/map-style";
import { MapView } from "@/components/map/MapView";
import { PointsLayer, PolygonLayer, RasterTilesLayer, WmsLayer } from "@/components/map/layers";
import { LuogoScheda, type PuntoScelto } from "@/components/LuogoScheda";
import {
  DataUnavailable,
  KpiCard,
  LoadingBlock,
  SectionIntro,
  valueOrMissing,
} from "@/components/ui";
import { formatInteger, formatPercent } from "@/lib/format";

type LayersResponse = {
  layers: Record<string, FeatureCollection & { meta?: Record<string, unknown> }>;
};

const GEOSCOPIO_EDIFICATO =
  "https://www502.regione.toscana.it/ows2/com.rt.wms.RTmap/wms?map=owsedificato";
const GEOSCOPIO_MORFOLOGIA =
  "https://www502.regione.toscana.it/wmsraster/com.rt.wms.RTmap/wms?map=wmsmorfologia";
const ATTR_RT = "Regione Toscana — Geoscopio, CC BY 4.0";
const ATTR_ISPRA = "ISPRA IdroGEO, CC BY 4.0";
const ATTR_PGRA = "Autorità di bacino distrettuale dell'Appennino Settentrionale — PGRA";
/** PGRA ufficiale (ArcGIS, manda CORS): ISPRA no, per le alluvioni si usa questo. */
const PGRA_TILES =
  "https://geodataserver.appenninosettentrionale.it/arcgis/rest/services/Pericolosita_Alluvione/PGRA_Pericolosita/MapServer/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image";

/** Sedime edificato storico: nel 1897 San Vincenzo era un borgo, il layer è vuoto. */
const ANNI_EDIFICATO = ["1956", "1978", "1988", "1996", "oggi"] as const;
type AnnoEdificato = (typeof ANNI_EDIFICATO)[number];

/** Strati accendibili; la chiave finisce nell'indirizzo per condividere la vista. */
const STRATI = [
  "civici",
  "ev",
  "beni",
  "farmacie",
  "alberi",
  "catasto",
  "sezioni",
  "edificato",
  "rilievo",
  "frane",
  "alluvioni",
  "incendi",
  "vincoli",
] as const;
type Strato = (typeof STRATI)[number];
const STRATI_INIZIALI: Strato[] = ["civici", "ev", "beni", "farmacie"];

type Tematismo = "residenti" | "pct_65_piu" | "pct_non_occupate";
const TEMATISMI: Record<Tematismo, { label: string; stops: number[]; colori: string[]; unita: string }> = {
  residenti: {
    label: "Residenti",
    stops: [0, 50, 150, 300, 450],
    colori: ["#f1f6fb", "#c6dbef", "#6baed6", "#2171b5", "#08306b"],
    unita: "",
  },
  pct_65_piu: {
    label: "Over 65 (%)",
    stops: [0, 20, 30, 40, 55],
    colori: ["#fff5eb", "#fdd0a2", "#fd8d3c", "#d94801", "#7f2704"],
    unita: "%",
  },
  pct_non_occupate: {
    label: "Abitazioni non occupate (%)",
    stops: [0, 25, 50, 70, 90],
    colori: ["#f2f0f7", "#cbc9e2", "#9e9ac8", "#6a51a3", "#3f007d"],
    unita: "%",
  },
};

function coloreTematismo(k: Tematismo): ExpressionSpecification {
  const { stops, colori } = TEMATISMI[k];
  const scala: (number | string)[] = [];
  stops.forEach((s, i) => scala.push(s, colori[i]));
  return [
    "case",
    ["==", ["typeof", ["get", k]], "number"],
    ["interpolate", ["linear"], ["get", k], ...scala] as ExpressionSpecification,
    "rgba(0,0,0,0)",
  ];
}

/** "#mappa=13/43.08/10.54&strati=civici,ev": legge gli strati dall'indirizzo. */
function stratiDaHash(): Strato[] | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const raw = params.get("strati");
  if (raw == null) return null;
  return raw.split(",").filter((s): s is Strato => (STRATI as readonly string[]).includes(s));
}

function scriviStratiNelHash(attivi: Set<Strato>) {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  params.set("strati", [...attivi].join(","));
  // Le virgole e le barre restano leggibili nell'indirizzo.
  const hash = params.toString().replace(/%2C/g, ",").replace(/%2F/g, "/");
  window.history.replaceState(window.history.state, "", `#${hash}`);
}

function Interruttore({
  checked,
  onChange,
  disabled,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 sm:gap-2">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 cursor-pointer disabled:cursor-not-allowed"
      />
      <span>{children}</span>
    </label>
  );
}

function Scelta<T extends string>({
  label,
  valori,
  valore,
  onChange,
  etichetta,
}: {
  label: string;
  valori: readonly T[];
  valore: T;
  onChange: (v: T) => void;
  etichetta: (v: T) => string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1">
      {valori.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === valore}
          onClick={() => onChange(v)}
          className={`rounded-md border px-2 py-1 text-xs ${
            v === valore
              ? "border-[var(--pa-primary)] bg-[var(--pa-primary)] text-white"
              : "border-[#d9e6f2] bg-white text-[var(--pa-ink)] hover:bg-[#f5f6f7]"
          }`}
        >
          {etichetta(v)}
        </button>
      ))}
    </div>
  );
}

function Gruppo({ titolo, children }: { titolo: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1 p-0 text-xs font-semibold uppercase tracking-wide text-[var(--pa-muted)]">
        {titolo}
      </legend>
      <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs sm:text-sm">{children}</div>
    </fieldset>
  );
}

async function scaricaGeojsonGz(url: string): Promise<FeatureCollection> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const stream = res.body!.pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text()) as FeatureCollection;
}

export default function MapPanel({ kpi }: { kpi?: Record<string, unknown> }) {
  const t = useT();
  const [data, setData] = useState<LayersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attivi, setAttivi] = useState<Set<Strato>>(() => new Set(STRATI_INIZIALI));
  const [tematismo, setTematismo] = useState<Tematismo>("pct_non_occupate");
  const [anno, setAnno] = useState<AnnoEdificato>("1978");
  const [alberi, setAlberi] = useState<FeatureCollection | null>(null);
  const [sezioni, setSezioni] = useState<FeatureCollection | null>(null);
  const [catasto, setCatasto] = useState<FeatureCollection | null>(null);
  const [catastoStato, setCatastoStato] = useState<"idle" | "loading" | "error">("idle");
  const [punto, setPunto] = useState<PuntoScelto | null>(null);
  const catastoRichiesto = useRef(false);

  const on = useCallback((s: Strato) => attivi.has(s), [attivi]);
  const setStrato = useCallback((s: Strato, v: boolean) => {
    setAttivi((prev) => {
      const next = new Set(prev);
      if (v) next.add(s);
      else next.delete(s);
      scriviStratiNelHash(next);
      return next;
    });
  }, []);

  // Strati dal link condiviso, letti dopo il montaggio (niente window al render server).
  useEffect(() => {
    const daHash = stratiDaHash();
    if (daHash) setAttivi(new Set(daHash));
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/mappa")
      .then((r) => {
        if (!r.ok) throw new Error("mappa");
        return r.json();
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch(() => {
        if (!cancelled) setError(t("Impossibile caricare i layer geografici"));
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  // Sezioni: file statico piccolo, serve anche alla scheda del luogo.
  useEffect(() => {
    let cancelled = false;
    fetch("/data/sezioni-censimento.geojson")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json) setSezioni(json as FeatureCollection);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Catasto: ~1 MB compresso, scaricato una volta sola alla prima accensione.
  // Il ref evita che il cambio di stato annulli il download in corso.
  useEffect(() => {
    if (!on("catasto") || catastoRichiesto.current) return;
    catastoRichiesto.current = true;
    setCatastoStato("loading");
    scaricaGeojsonGz(CATASTO_GEOJSON_URL)
      .then((geo) => {
        setCatasto(geo);
        setCatastoStato("idle");
      })
      .catch(() => {
        catastoRichiesto.current = false;
        setCatastoStato("error");
      });
  }, [on]);

  useEffect(() => {
    if (!on("alberi") || alberi || !isFeatureEnabled("alberi_monumentali")) return;
    let cancelled = false;
    fetch("/data/alberi-monumentali.geojson")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json) setAlberi(json as FeatureCollection);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [on, alberi]);

  const beniMeta = data?.layers.beni_culturali?.meta;
  const beniUnavailable =
    beniMeta &&
    (beniMeta.disponibile === false || Number(beniMeta.n_con_coordinate ?? 0) === 0);
  const alberiVuoti = alberi != null && alberi.features.length === 0;

  const civiciKpi = (kpi?.civici_anncsu ?? null) as Record<string, unknown> | null;
  const evKpi = (kpi?.ricarica_ev_pun ?? null) as Record<string, unknown> | null;
  const beniKpi = (kpi?.beni_culturali_mic ?? null) as Record<string, unknown> | null;
  const sanitaKpi = (kpi?.sanita_mds ?? null) as Record<string, unknown> | null;

  const particella = useMemo(
    () => (punto && catasto ? featureAt(catasto, punto.lng, punto.lat) : null),
    [punto, catasto],
  );
  const sezione = useMemo(
    () => (punto && sezioni ? featureAt(sezioni, punto.lng, punto.lat) : null),
    [punto, sezioni],
  );
  const puntoGeo = useMemo<FeatureCollection | null>(
    () =>
      punto
        ? {
            type: "FeatureCollection",
            features: [
              { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [punto.lng, punto.lat] } },
            ],
          }
        : null,
    [punto],
  );

  const tema = TEMATISMI[tematismo];
  const geoscopio = COMUNE.regione_opendata.geoportale_wms;

  return (
    <section>
      <SectionIntro
        title={t("Mappa")}
        description={t(
          "Civici, servizi, catasto, sezioni di censimento, edificato storico, rischi e vincoli. Clicca un punto della mappa per la scheda del luogo.",
        )}
      />

      <div className="mb-4 grid gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard
          label={t("Civici ANNCSU")}
          value={valueOrMissing(civiciKpi?.n_civici, formatInteger)}
          hint={`${formatInteger(Number(civiciKpi?.n_strade) || null)} strade · geo ${formatPercent(Number(civiciKpi?.pct_geo_ref) || null)}`}
        />
        <KpiCard
          label={t("Punti EV")}
          value={valueOrMissing(evKpi?.n_totale, formatInteger)}
          hint={`${formatInteger(Number(evKpi?.n_attivi) || null)} attivi`}
        />
        <KpiCard
          label={t("Beni culturali geo")}
          value={valueOrMissing(beniKpi?.n_con_coordinate, formatInteger)}
          unavailable={Number(beniKpi?.n_con_coordinate ?? 0) === 0}
        />
        <KpiCard
          label={t("Farmacie geo")}
          value={valueOrMissing(sanitaKpi?.n_farmacie, formatInteger)}
          hint={`${formatInteger(Number(sanitaKpi?.n_parafarmacie) || null)} parafarmacie`}
        />
      </div>

      <div className="mb-3 grid gap-3 rounded-lg border border-[#d9e6f2] bg-white p-3 lg:grid-cols-2">
        <Gruppo titolo={t("Servizi e luoghi")}>
          <Interruttore checked={on("civici")} onChange={(v) => setStrato("civici", v)}>
            {t("Civici ANNCSU")}
          </Interruttore>
          <Interruttore checked={on("ev")} onChange={(v) => setStrato("ev", v)}>
            {t("Punti ricarica EV")}
          </Interruttore>
          <Interruttore
            checked={on("beni") && !beniUnavailable}
            disabled={Boolean(beniUnavailable)}
            onChange={(v) => setStrato("beni", v)}
          >
            {t("Beni culturali MiC")}
          </Interruttore>
          <Interruttore checked={on("farmacie")} onChange={(v) => setStrato("farmacie", v)}>
            {t("Farmacie")}
          </Interruttore>
          {isFeatureEnabled("alberi_monumentali") ? (
            <Interruttore checked={on("alberi")} onChange={(v) => setStrato("alberi", v)}>
              {t("Alberi monumentali")}
            </Interruttore>
          ) : null}
        </Gruppo>

        <Gruppo titolo={t("Territorio")}>
          <Interruttore checked={on("catasto")} onChange={(v) => setStrato("catasto", v)}>
            {t("Catasto (particelle)")}
          </Interruttore>
          <Interruttore checked={on("sezioni")} onChange={(v) => setStrato("sezioni", v)}>
            {t("Sezioni di censimento")}
          </Interruttore>
          <Interruttore checked={on("edificato")} onChange={(v) => setStrato("edificato", v)}>
            {t("Edificato nel tempo")}
          </Interruttore>
          <Interruttore checked={on("rilievo")} onChange={(v) => setStrato("rilievo", v)}>
            {t("Rilievo (DTM 1 m)")}
          </Interruttore>
        </Gruppo>

        <Gruppo titolo={t("Rischi")}>
          <Interruttore checked={on("frane")} onChange={(v) => setStrato("frane", v)}>
            {t("Pericolosità frane")}
          </Interruttore>
          <Interruttore checked={on("alluvioni")} onChange={(v) => setStrato("alluvioni", v)}>
            {t("Pericolosità alluvioni")}
          </Interruttore>
          {isFeatureEnabled("incendi") ? (
            <Interruttore checked={on("incendi")} onChange={(v) => setStrato("incendi", v)}>
              {t("Incendi EFFIS")}
            </Interruttore>
          ) : null}
        </Gruppo>

        {geoscopio.length > 0 ? (
          <Gruppo titolo={t("Vincoli e paesaggio")}>
            <Interruttore checked={on("vincoli")} onChange={(v) => setStrato("vincoli", v)}>
              {t("Aree protette / vincoli")}
            </Interruttore>
          </Gruppo>
        ) : null}

        {on("sezioni") ? (
          <div className="lg:col-span-2">
            <Scelta
              label={t("Dato delle sezioni")}
              valori={Object.keys(TEMATISMI) as Tematismo[]}
              valore={tematismo}
              onChange={setTematismo}
              etichetta={(k) => t(TEMATISMI[k].label)}
            />
          </div>
        ) : null}
        {on("edificato") ? (
          <div className="lg:col-span-2">
            <Scelta
              label={t("Anno dell'edificato")}
              valori={ANNI_EDIFICATO}
              valore={anno}
              onChange={setAnno}
              etichetta={(a) => (a === "oggi" ? t("Oggi") : a)}
            />
          </div>
        ) : null}
      </div>

      {beniUnavailable ? (
        <div className="mb-3">
          <DataUnavailable message={t("Beni culturali MiC: nessun punto con coordinate per {comune}.", { comune: COMUNE_NOME })} />
        </div>
      ) : null}
      {on("alberi") && alberiVuoti ? (
        <div className="mb-3">
          <DataUnavailable message={t("Alberi monumentali: nessun albero censito nel territorio comunale.")} />
        </div>
      ) : null}
      {on("catasto") && catastoStato === "error" ? (
        <div className="mb-3">
          <DataUnavailable message={t("Impossibile caricare il layer catastale. Riprova più tardi.")} />
        </div>
      ) : null}
      {on("catasto") && catastoStato === "loading" ? (
        <LoadingBlock label={t("Download layer catastale…")} />
      ) : null}

      {error ? <DataUnavailable message={error} /> : null}
      {!data && !error ? <LoadingBlock label={t("Caricamento layer…")} /> : null}

      {data ? (
        <div className="grid gap-3 xl:grid-cols-[1fr_20rem]">
          <div className="overflow-hidden rounded-lg border border-[#d9e6f2]">
            <MapView
              className="h-[420px] w-full sm:h-[520px] lg:h-[600px]"
              ariaLabel={t("Mappa di {comune}", { comune: COMUNE_NOME })}
              hash="mappa"
              onBackgroundClick={setPunto}
            >
              {/* Raster montati solo se accesi: anche nascosti, MapLibre ne scaricherebbe le tile. */}
              {on("rilievo") ? (
                <WmsLayer
                  id="rilievo"
                  url={GEOSCOPIO_MORFOLOGIA}
                  layers="rt_morfologia.iddtm.1m.hs.irs"
                  opacity={0.45}
                  attribution={ATTR_RT}
                />
              ) : null}
              {on("edificato") ? (
                <WmsLayer
                  key={anno}
                  id="edificato"
                  url={GEOSCOPIO_EDIFICATO}
                  layers={anno === "oggi" ? "rt_edif.unitavolumetriche" : `rt_edif.sedime_edificato.${anno}`}
                  opacity={0.8}
                  attribution={ATTR_RT}
                />
              ) : null}
              {on("frane") ? (
                <RasterTilesLayer
                  id="frane"
                  tiles={[`${window.location.origin}/api/wms/ispra?layer=pericolosita_frane&bbox={bbox-epsg-3857}`]}
                  opacity={0.6}
                  attribution={ATTR_ISPRA}
                />
              ) : null}
              {on("alluvioni") ? (
                <RasterTilesLayer
                  id="alluvioni"
                  tiles={[PGRA_TILES]}
                  opacity={0.55}
                  attribution={ATTR_PGRA}
                />
              ) : null}
              {isFeatureEnabled("incendi") && on("incendi") ? (
                <>
                  <WmsLayer
                    id="effis-fwi"
                    url={EFFIS_WMS_URL}
                    layers={EFFIS_FWI_LAYER}
                    opacity={0.55}
                    attribution="EFFIS / Copernicus"
                  />
                  <WmsLayer
                    id="effis-hotspot"
                    url={EFFIS_WMS_URL}
                    layers={EFFIS_HOTSPOT_LAYER}
                    opacity={1}
                    attribution="EFFIS / Copernicus"
                  />
                </>
              ) : null}
              {on("vincoli")
                ? geoscopio.map((layer, i) => (
                    <WmsLayer
                      key={`${layer.url}-${layer.layer}`}
                      id={`vincoli-${i}`}
                      url={layer.url}
                      layers={layer.layer}
                      opacity={0.55}
                      attribution={layer.attribution || "Geoportale regionale"}
                    />
                  ))
                : null}

              <PolygonLayer
                id="sezioni"
                data={sezioni}
                fillColor={coloreTematismo(tematismo)}
                fillOpacity={0.6}
                lineColor="#5b6f82"
                lineWidth={0.6}
                visible={on("sezioni")}
              />
              <PolygonLayer
                id="catasto"
                data={catasto}
                fillColor="#666666"
                fillOpacity={0.03}
                lineColor="#555555"
                lineWidth={["interpolate", ["linear"], ["zoom"], 13, 0.2, 17, 1]}
                visible={on("catasto")}
              />

              <PointsLayer
                id="civici"
                data={data.layers.civici}
                color="#0066CC"
                radius={["interpolate", ["linear"], ["zoom"], 12, 1.5, 16, 4]}
                strokeWidth={0}
                opacity={0.6}
                visible={on("civici")}
                popup={(p) => (
                  <>
                    {String(p.odonimo ?? "")} {String(p.civico ?? "")}
                    {p.esponente ? `/${String(p.esponente)}` : ""}
                  </>
                )}
              />
              <PointsLayer
                id="ev"
                data={data.layers.ev}
                color={["case", ["to-boolean", ["get", "attivo"]], "#008758", "#D9364F"]}
                radius={7}
                visible={on("ev")}
                popup={(p) => (
                  <>
                    <strong>{p.attivo === true || p.attivo === "true" ? t("Attivo") : t("Non attivo")}</strong>
                    <br />
                    {String(p.indirizzo ?? "")}
                    <br />
                    {String(p.cpo ?? "")}
                    {p.potenza_kw != null ? ` · ${String(p.potenza_kw)} kW` : ""}
                  </>
                )}
              />
              <PointsLayer
                id="beni"
                data={data.layers.beni_culturali}
                color="#5B2C6F"
                radius={8}
                visible={on("beni") && !beniUnavailable}
                popup={(p) => <>{String(p.nome ?? t("Bene culturale"))}</>}
              />
              <PointsLayer
                id="farmacie"
                data={data.layers.sanita}
                color="#CC7A00"
                radius={8}
                visible={on("farmacie")}
                popup={(p) => (
                  <>
                    <strong>{String(p.nome ?? "")}</strong>
                    <br />
                    {String(p.tipo ?? "")}
                    <br />
                    {String(p.indirizzo ?? "")}
                  </>
                )}
              />
              <PointsLayer
                id="alberi"
                data={alberi}
                color="#2E7D32"
                radius={8}
                visible={on("alberi")}
                popup={(p) => <>{String(p.nome ?? p.specie ?? t("Albero monumentale"))}</>}
              />
              <PointsLayer
                id="punto-scelto"
                data={puntoGeo}
                color="#D9364F"
                radius={7}
                strokeWidth={3}
                visible={punto != null}
              />
            </MapView>

            {on("sezioni") ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-[#d9e6f2] bg-[#f5f6f7] px-3 py-2 text-xs text-[#5b6f82]">
                <span className="font-semibold">{t(tema.label)}</span>
                {tema.stops.map((s, i) => (
                  <span key={s} className="inline-flex items-center gap-1">
                    <span
                      aria-hidden
                      className="inline-block h-3 w-4 rounded-sm border border-[#d9e6f2]"
                      style={{ background: tema.colori[i] }}
                    />
                    {i === tema.stops.length - 1 ? `≥ ${s}` : s}
                    {tema.unita}
                  </span>
                ))}
                <span>· {t("ISTAT, Censimento permanente")}</span>
              </div>
            ) : null}
            {data.layers.civici?.meta?.truncated ? (
              <p className="m-0 border-t border-[#d9e6f2] bg-[#f5f6f7] px-3 py-2 text-xs text-[#5b6f82]">
                {t("Civici: campione troncato lato server")} ({String(data.layers.civici.features.length)}{" "}
                {t("punti mostrati")}
                {data.layers.civici.meta.n_civici_kpi
                  ? ` ${t("su")} ${String(data.layers.civici.meta.n_civici_kpi)} ${t("totali")}`
                  : ""}
                ).
              </p>
            ) : null}
          </div>

          {punto ? (
            <LuogoScheda
              punto={punto}
              particella={particella}
              catastoCaricato={catasto != null}
              sezione={sezione}
              onClose={() => setPunto(null)}
            />
          ) : (
            <p className="m-0 rounded-lg border border-dashed border-[#d9e6f2] p-3 text-sm text-[var(--pa-muted)]">
              {t(
                "Clicca un punto della mappa: vedrai quota, particella catastale, sezione di censimento, rischi e vincoli in quel punto.",
              )}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
