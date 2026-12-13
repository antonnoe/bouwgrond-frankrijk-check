// Hulpfuncties voor Géorisques (GASPAR): catnat-telling, risico's en samenvatting.
// Los van api/analyze.js zodat ze zonder netwerk te testen zijn.

const BASE = "https://www.georisques.gouv.fr/api/v1/gaspar";
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

// Haalt ALLE catnat-arrêtés van een gemeente op (alle pagina's).
// Het totaal komt uit het veld "results" van Géorisques, niet uit de lengte van één pagina.
export async function fetchCatnat(codeInsee, fetchImpl = fetch) {
  const items = [];
  let total = null;
  let totalPages = 1;
  for (let page = 1; page <= totalPages && page <= MAX_PAGES; page++) {
    const r = await fetchImpl(
      `${BASE}/catnat?code_insee=${encodeURIComponent(codeInsee)}&page=${page}&page_size=${PAGE_SIZE}`
    );
    if (!r.ok) throw new Error(`catnat HTTP ${r.status}`);
    const j = await r.json();
    if (!Array.isArray(j?.data) || typeof j?.results !== "number") {
      throw new Error("catnat: onverwacht antwoord");
    }
    total = j.results;
    totalPages = j.total_pages || 1;
    items.push(...j.data);
  }
  if (items.length < total) throw new Error("catnat: onvolledig opgehaald");
  return summarizeCatnat(items, total);
}

function jaarVan(datum) {
  const m = /(\d{4})\s*$/.exec(datum || "");
  return m ? Number(m[1]) : null;
}

export function summarizeCatnat(items, total = items.length) {
  const years = items.map((c) => jaarVan(c.date_debut_evt)).filter(Boolean);
  const recentYears = [...new Set(years)].sort((a, b) => b - a).slice(0, 3);
  const typeCount = {};
  for (const c of items) {
    if (c.libelle_risque_jo) {
      typeCount[c.libelle_risque_jo] = (typeCount[c.libelle_risque_jo] || 0) + 1;
    }
  }
  const types = Object.entries(typeCount)
    .sort((a, b) => b[1] - a[1])
    .map(([naam, n]) => `${naam} (${n}x)`);
  return { count: total, recentYears, types };
}

export async function fetchRisques(codeInsee, fetchImpl = fetch) {
  const r = await fetchImpl(`${BASE}/risques?code_insee=${encodeURIComponent(codeInsee)}`);
  if (!r.ok) throw new Error(`risques HTTP ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j?.data)) throw new Error("risques: onverwacht antwoord");
  const namen = [];
  for (const gem of j.data) {
    for (const d of gem.risques_detail || []) {
      if (d.num_risque) namen.push(d.libelle_risque_long || d.libelle_risque);
    }
  }
  return { count: namen.length, types: [...new Set(namen.filter(Boolean))] };
}

export function catnatMessage(c) {
  if (c.count === 0) return "Geen erkende natuurrampen (catnat-arrêtés) bekend voor deze gemeente";
  const jaren = c.recentYears.length ? `, meest recent in ${c.recentYears.join(", ")}` : "";
  return `${c.count} erkende natuurramp(en) (catnat-arrêtés) sinds 1982${jaren}`;
}

export function buildSummary(r) {
  const warnings = [];
  const positives = [];
  const geo = r.georisques;

  if (geo?.status === "ok") {
    if (geo.catnat.count > 0) {
      const jaren = geo.catnat.recentYears.length
        ? `, recentste jaren: ${geo.catnat.recentYears.join(", ")}`
        : "";
      warnings.push(`${geo.catnat.count} erkende natuurramp(en) (catnat) in deze gemeente${jaren}`);
    }
    // Catnat-arrêtés zijn nooit "positief"; ontbreken ervan staat alleen in het detailblok.
    if (geo.risques.count > 0) {
      warnings.push(`Risico's in deze gemeente: ${geo.risques.types.join(", ")}`);
    }
  } else {
    warnings.push(
      "De risico's (natuurrampen, overstroming, radon enzovoort) konden nu niet worden gecontroleerd. Dat is geen goed nieuws en ook geen slecht nieuws: bekijk ze zelf bij Géorisques."
    );
  }

  if (r.plu?.status === "ok") {
    const zone = r.plu.typeZone || r.plu.zone || "";
    if (zone.startsWith("U")) {
      positives.push(`PLU-zone ${r.plu.zone} (bebouwd gebied)`);
    } else if (zone.startsWith("AU")) {
      positives.push(`PLU-zone ${r.plu.zone} (toekomstig bouwgebied)`);
    } else if (zone.startsWith("A")) {
      warnings.push(`PLU-zone ${r.plu.zone} (landbouwzone - restrictief)`);
    } else if (zone.startsWith("N")) {
      warnings.push(`PLU-zone ${r.plu.zone} (natuurzone - zeer restrictief)`);
    } else {
      warnings.push(`PLU-zone ${r.plu.zone}: controleer wat hier mag bij de mairie`);
    }
  } else if (r.plu?.status === "no_data") {
    warnings.push("Geen PLU beschikbaar - mogelijk RNU (strenger regime)");
  } else if (r.plu?.status === "error") {
    warnings.push("De PLU-zone kon nu niet worden gecontroleerd. Kijk zelf op Géoportail de l'Urbanisme.");
  }

  if (r.cadastre?.status === "ok") {
    positives.push(`Perceel: ${r.cadastre.reference} (${r.cadastre.commune})`);
  }

  return { warnings, positives };
}
