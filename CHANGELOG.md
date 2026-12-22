# Changelog

## Non rilasciato

### Correzioni
- Confronto: Sassetta è `049019` (era `049017`, Rosignano Marittimo) e Suvereto è `049020` (era `049019`, Sassetta).
  Il nome del comune ora arriva dalla fonte e la colonna del reddito medio legge il campo giusto.
- Pendolarismo: corretti i nomi di sei codici ISTAT (Rosignano, Sassetta, Suvereto, Firenze, Follonica, Cortona).

### Mappe: da Leaflet a MapLibre
- Tutte le mappe usano MapLibre (`react-map-gl/maplibre`) con base OpenFreeMap Positron, gratuita e senza chiave: CARTO ora richiede una chiave e mostrava la filigrana "API KEY REQUIRED".
- Componenti condivisi in `src/components/map/` (`MapView`, `PointsLayer` con cluster, `PolygonLayer`, `LineLayer`, `WmsLayer`, `RasterTilesLayer`).
- `/mappa`: layer per gruppi, vista e strati accesi nell'indirizzo (`#mappa=…&strati=…`) per condividere il link.
- Nuovi layer: sezioni di censimento ISTAT 2021 con residenti, over 65 e abitazioni non occupate (`npm run sezioni:sync`); edificato 1956–1996 e oggi (Geoscopio); rilievo DTM 1 m; pericolosità frane e alluvioni (ISPRA IdroGEO).
- Scheda del luogo al clic: quota, particella catastale, sezione di censimento, rischi e vincoli nel punto (`/api/luogo`).
- Catasto: corretto il caricamento che restava fermo su "Download…"; ora mostra tutte le particelle.

### Fonti
- EFFIS: il layer `mfwi` non esiste più, ora `mf010.fwi`.
- Treni live: ViaggiaTreno (Akamai) rifiutava lo User-Agent da bot (403).
- IPA: i pacchetti non hanno più CSV; lettura dal datastore CKAN (enti del comune, PEC, codice univoco).
- Farmacie di turno: rotta dinamica con cache CDN di 15 minuti; con l'ISR il primo visitatore dopo giorni vedeva il turno vecchio.
- Percorsi e accessibilità: rotte dinamiche (Overpass faceva fallire la build) e mirror Overpass indipendenti.
- Intestazione: data in Europe/Rome, risolve l'errore di idratazione React #418.

### Layout
- Pagine Progetto (`/partecipa`, `/sostieni`, `/come-funziona`, `/riusa`, `/attribuzioni`, `/fonti-non-disponibili`) usano lo stesso shell della dashboard; la voce attiva in sidebar resta coerente con l’URL.
- Popup Leaflet (mappa DAE e altre): sfondo bianco, larghezza limitata e testo che non esce dal box.

## 0.3.0 — 2026-08-27

Nuove fonti e funzioni sul cruscotto San Vincenzo (il template
`cruscotto-comune` resta da allineare a parte).

### Abitanti equivalenti
- Residenti + presenze turistiche / 365 come secondo denominatore.
- Mostrati insieme al dato per residente in rifiuti, farmacie/1000 e veicoli/1000.

### Fonti nazionali
- DAIT (chi amministra), INGV (terremoti), IPA (domicili digitali), ISTAT D7B
  (bilancio mensile), WMS EFFIS (incendi), alberi monumentali da GeoJSON locale.

### Adattatori (accesi su San Vincenzo)
- WFS stazioni SIR Toscana, ARRR da pagina indice, WMS Geoscopio, PGRA ArcGIS,
  refresh SIT ciclabili/pedonali via script.

### Pagine e export
- `/dati`, `/confronto`, `/chi-amministra`, `/eventi.ics`, `/api/pubblico/*`,
  embed `/embeds/farmacia-di-turno|meteo|balneazione`.
- Telegram: `/allerta`, `/farmacia`, `/balneazione`, `/incendi` (opt-in a comando).
- Snapshot GHA solo `workflow_dispatch`.

### Documentazione
- `docs/fonti-non-disponibili.md` (verifica 27/08/2026).
- `comuni_confronto`: Piombino, Campiglia, Castagneto, Cecina, Bibbona, Sassetta
  (`049017`), Suvereto (`049019`) — codici errati, corretti in seguito (vedi sopra).
