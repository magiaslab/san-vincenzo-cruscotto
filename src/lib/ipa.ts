/**
 * Indice PA — domicili digitali, PEC, codice IPA e univoco fatturazione.
 * Interroga il datastore CKAN di IndicePA: i pacchetti non hanno più CSV,
 * solo XLSX, ma le stesse righe sono interrogabili con datastore_search.
 */
import { COMUNE, isFeatureEnabled } from "@/lib/comune-config";
import { fetchUa } from "@/lib/http-ua";

export const IPA_FONTE = "IPA — Indice dei domicili digitali della PA";
const CKAN = "https://indicepa.gov.it/ipa-dati/api/3/action";

export type IpaEnte = {
  denominazione: string;
  codiceIpa: string;
  pec: string;
  codiceUnivoco: string;
  comune: string;
};

export type IpaData = {
  enti: IpaEnte[];
  note: string | null;
};

type Row = Record<string, string | null>;

/** Id della risorsa interrogabile del pacchetto (gli id cambiano se IPA ripubblica). */
async function resourceId(pkg: string): Promise<string | null> {
  const res = await fetchUa(`${CKAN}/package_show?id=${pkg}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    result?: { resources?: Array<{ id: string; format?: string; datastore_active?: boolean }> };
  };
  const resources = json.result?.resources ?? [];
  const r =
    resources.find((x) => x.datastore_active) ??
    resources.find((x) => String(x.format).toUpperCase() !== "JSON");
  return r?.id ?? null;
}

async function search(pkg: string, filters: Record<string, string | string[]>): Promise<Row[]> {
  const id = await resourceId(pkg);
  if (!id) throw new Error(`risorsa IPA ${pkg} non trovata`);
  const qs = new URLSearchParams({
    resource_id: id,
    filters: JSON.stringify(filters),
    limit: "100",
  });
  const res = await fetchUa(`${CKAN}/datastore_search?${qs}`, {
    headers: { Accept: "application/json" },
    timeoutMs: 30_000,
  });
  if (!res.ok) throw new Error(`IPA ${pkg} ha risposto ${res.status}`);
  const json = (await res.json()) as { result?: { records?: Row[] } };
  return json.result?.records ?? [];
}

function pecOf(r: Row): string {
  for (let i = 1; i <= 5; i++) {
    if (String(r[`Tipo_Mail${i}`] ?? "").toLowerCase() === "pec" && r[`Mail${i}`]) {
      return String(r[`Mail${i}`]);
    }
  }
  return "";
}

export async function buildIpa(): Promise<IpaData> {
  if (!isFeatureEnabled("ipa")) {
    return { enti: [], note: "Modulo spento (features.ipa)." };
  }
  try {
    const righe = await search("enti", { Codice_comune_ISTAT: COMUNE.istat_code });
    const codici = righe.map((r) => String(r.Codice_IPA ?? "")).filter(Boolean);
    const sfe = codici.length
      ? await search("unita-organizzative-che-ricevono-fatture-elettroniche", {
          Codice_IPA: codici,
        })
      : [];
    // Per ogni ente l'ufficio di fatturazione principale (Uff_eFatturaPA) se c'è.
    const univoco = new Map<string, string>();
    for (const u of sfe) {
      const ipa = String(u.Codice_IPA ?? "");
      const principale = /efatturapa/i.test(String(u.Descrizione_uo ?? ""));
      if (u.Codice_uni_uo && (principale || !univoco.has(ipa))) {
        univoco.set(ipa, String(u.Codice_uni_uo));
      }
    }
    const enti: IpaEnte[] = righe.map((r) => ({
      denominazione: String(r.Denominazione_ente ?? ""),
      codiceIpa: String(r.Codice_IPA ?? ""),
      pec: pecOf(r),
      codiceUnivoco: univoco.get(String(r.Codice_IPA ?? "")) ?? "",
      comune: COMUNE.nome,
    }));
    return {
      enti,
      note: enti.length === 0 ? `Nessun ente IPA trovato per ${COMUNE.nome}.` : null,
    };
  } catch (e) {
    return { enti: [], note: e instanceof Error ? e.message : "IPA non raggiungibile." };
  }
}
