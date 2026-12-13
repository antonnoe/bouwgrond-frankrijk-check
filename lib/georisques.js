// Hulpfuncties voor Géorisques (GASPAR): catnat-telling, risico's en samenvatting.
// Los van api/analyze.js zodat ze zonder netwerk te testen zijn.

import { pluSamenvatting } from "./plu.js";

const BASE = "https://www.georisques.gouv.fr/api/v1/gaspar";
const API = "https://www.georisques.gouv.fr/api/v1";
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

// "Inondations et/ou Coulées de Boue" wordt "Inondation en/of modderstroom"; de uitleg van Inondation volgt in de pagina.
export function leesbaarType(naam) {
  return String(naam)
    .replace(/Inondations?/i, "Inondation")
    .replace(/\s+et\/ou\s+/i, " en/of ")
    .replace(/Coulées?\s+de\s+Boue/i, "modderstroom");
}

export function summarizeCatnat(items, total = items.length) {
  const years = items.map((c) => jaarVan(c.date_debut_evt)).filter(Boolean);
  const recentYears = [...new Set(years)].sort((a, b) => b - a).slice(0, 3);
  const typeCount = {};
  for (const c of items) {
    if (c.libelle_risque_jo) {
      const t = leesbaarType(c.libelle_risque_jo);
      typeCount[t] = (typeCount[t] || 0) + 1;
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
  if (c.count === 0) return "Geen erkende natuurrampen volgens de catnat-arrêtés bekend voor deze gemeente";
  const jaren = c.recentYears.length
    ? `, meest recent in ${c.recentYears.join(", ")} (jaar van de gebeurtenis)`
    : "";
  return `${c.count} erkende natuurramp(en) sinds 1982 volgens de catnat-arrêtés${jaren}`;
}

export function buildSummary(r) {
  const warnings = [];
  const positives = [];
  const geo = r.georisques;

  if (geo?.status === "ok") {
    if (geo.catnat.count > 0) {
      const jaren = geo.catnat.recentYears.length
        ? `, recentste jaren: ${geo.catnat.recentYears.join(", ")} (jaar van de gebeurtenis)`
        : "";
      warnings.push(`${geo.catnat.count} erkende natuurramp(en) in deze gemeente volgens de catnat-arrêtés${jaren}`);
    }
    // Catnat-arrêtés zijn nooit "positief"; ontbreken ervan staat alleen in het detailblok.
    if (geo.risques.count > 0) {
      warnings.push(`Risico's in deze gemeente: ${geo.risques.types.join(", ")}`);
    }
    warnings.push(...niveauWaarschuwingen(geo.niveaus));
  } else {
    warnings.push(
      "De risico's (natuurrampen, overstroming, radon enzovoort) konden nu niet worden gecontroleerd. Dat is geen goed nieuws en ook geen slecht nieuws: bekijk ze zelf bij Géorisques."
    );
  }

  const plu = pluSamenvatting(r.plu);
  warnings.push(...plu.warnings);
  positives.push(...plu.positives);

  if (r.cadastre?.status === "ok") {
    positives.push(`Perceel: ${r.cadastre.reference} (${r.cadastre.commune})`);
  }

  return { warnings, positives };
}

// ===== Niveaus per risico (radon, aardbeving, klei, PPR) =====

async function haalJson(url, fetchImpl) {
  const r = await fetchImpl(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

export const RADON_UITLEG = {
  1: { label: "laag (klasse 1 van 3)", uitleg: "De bodem geeft hier weinig radon af. Radon is een radioactief gas uit de grond dat zich in huizen kan ophopen." },
  2: { label: "laag tot middel (klasse 2 van 3)", uitleg: "Meestal weinig radon, maar door breuken in de bodem of oude mijnen kan het in een huis plaatselijk toch hoger uitvallen." },
  3: { label: "hoog (klasse 3 van 3)", uitleg: "Uit de bodem komt hier relatief veel radon, een radioactief gas dat zich in huizen kan ophopen. Laat het meten en zorg bij bouwen voor goede ventilatie en een afgesloten vloer naar de grond." },
};

export const SEISME_UITLEG = {
  1: { label: "zeer laag (zone 1 van 5)", uitleg: "Aardbevingen komen hier zeer zelden voor. Er gelden geen extra bouwregels." },
  2: { label: "laag (zone 2 van 5)", uitleg: "Lichte aardbevingen zijn mogelijk. Voor gewone nieuwe woningen gelden meestal nog geen extra bouwregels." },
  3: { label: "matig (zone 3 van 5)", uitleg: "Aardbevingen kunnen hier schade geven. Voor nieuwe woningen gelden extra bouwvoorschriften (parasismique)." },
  4: { label: "gemiddeld (zone 4 van 5)", uitleg: "Aardbevingen komen hier geregeld voor. Nieuwe woningen moeten aan strengere aardbevingsregels voldoen." },
  5: { label: "hoog (zone 5 van 5)", uitleg: "Hoogste aardbevingsrisico van Frankrijk (overzeese gebieden). Nieuwe woningen moeten aan de strengste aardbevingsregels voldoen." },
};

export const KLEI_UITLEG = {
  1: { label: "laag", uitleg: "De klei in de grond krimpt en zwelt hier weinig. De kans op scheuren in funderingen is klein." },
  2: { label: "middel", uitleg: "Klei in de grond krimpt bij droogte en zwelt bij regen. Dat kan scheuren in muren en fundering geven. Bij bouwgrond is een bodemonderzoek (étude de sol) hier verplicht." },
  3: { label: "hoog", uitleg: "Klei in de grond krimpt bij droogte en zwelt bij regen, hier sterk. Dat geeft vaak scheuren in muren en fundering. Bij bouwgrond is een bodemonderzoek (étude de sol) hier verplicht." },
};

const PPR_SOORT = [
  [/-I$|-I\b/i, "overstroming"],
  [/RGA/i, "klei en droogte"],
  [/Mvt/i, "grondverschuiving"],
  [/Inc/i, "bosbrand"],
  [/Sis/i, "aardbeving"],
  [/Av/i, "lawines"],
  [/Multi/i, "meerdere natuurrisico's"],
];

export function pprSoort(modele = "") {
  if (/^PPRT/i.test(modele)) return "industrieel risico";
  if (/^PPRM/i.test(modele)) return "mijnbouwrisico";
  for (const [re, naam] of PPR_SOORT) if (re.test(modele)) return naam;
  return "natuurrisico";
}

const fout = (e) => ({ status: "error", fout: String(e?.message || e) });

export async function fetchRadon(codeInsee, fetchImpl = fetch) {
  try {
    const j = await haalJson(`${API}/radon?code_insee=${encodeURIComponent(codeInsee)}`, fetchImpl);
    const k = Number(j?.data?.[0]?.classe_potentiel);
    if (!k) return { status: "geen_gegevens" };
    return { status: "ok", klasse: k, ...(RADON_UITLEG[k] || { label: `klasse ${k}`, uitleg: "" }) };
  } catch (e) {
    return fout(e);
  }
}

export async function fetchSeisme(codeInsee, fetchImpl = fetch) {
  try {
    const j = await haalJson(`${API}/zonage_sismique?code_insee=${encodeURIComponent(codeInsee)}`, fetchImpl);
    const z = Number(j?.data?.[0]?.code_zone);
    if (!z) return { status: "geen_gegevens" };
    return { status: "ok", zone: z, ...(SEISME_UITLEG[z] || { label: `zone ${z}`, uitleg: "" }) };
  } catch (e) {
    return fout(e);
  }
}

// Klei (RGA) geldt op het punt zelf. Een leeg antwoord = Géorisques geeft hier geen klasse.
export async function fetchRga(lat, lon, fetchImpl = fetch) {
  try {
    const j = await haalJson(`${API}/rga?latlon=${lon},${lat}`, fetchImpl);
    if (!j || !j.codeExposition) return { status: "geen_klasse" };
    const k = Number(j.codeExposition);
    return { status: "ok", klasse: k, ...(KLEI_UITLEG[k] || { label: j.exposition || `klasse ${k}`, uitleg: "" }) };
  } catch (e) {
    return fout(e);
  }
}

// PPR (risicopreventieplannen) op gemeenteniveau: natuurlijk (pprn), technologisch (pprt), mijnbouw (pprm).
export async function fetchPpr(codeInsee, fetchImpl = fetch) {
  try {
    const lijsten = await Promise.all(
      ["pprn", "pprt", "pprm"].map((t) =>
        haalJson(`${BASE}/${t}?codeInsee=${encodeURIComponent(codeInsee)}&page_size=50`, fetchImpl)
      )
    );
    const items = [];
    for (const j of lijsten) {
      if (!Array.isArray(j?.content)) throw new Error("ppr: onverwacht antwoord");
      for (const c of j.content) {
        items.push({ naam: (c.libPpr || "PPR").trim(), soort: pprSoort(c.modeleProcedure) });
      }
    }
    return { status: "ok", count: items.length, items };
  } catch (e) {
    return fout(e);
  }
}

export async function fetchNiveaus(codeInsee, lat, lon, fetchImpl = fetch) {
  const [radon, seisme, klei, ppr] = await Promise.all([
    fetchRadon(codeInsee, fetchImpl),
    fetchSeisme(codeInsee, fetchImpl),
    fetchRga(lat, lon, fetchImpl),
    fetchPpr(codeInsee, fetchImpl),
  ]);
  return { radon, seisme, klei, ppr };
}

// Hoog of middel komt onder Aandachtspunten.
export function niveauWaarschuwingen(n) {
  const w = [];
  if (!n) return w;
  if (n.radon?.status === "ok" && n.radon.klasse >= 3) {
    w.push(`Radon: ${n.radon.label}. ${n.radon.uitleg}`);
  }
  if (n.seisme?.status === "ok" && n.seisme.zone >= 3) {
    w.push(`Aardbevingen: ${n.seisme.label}. ${n.seisme.uitleg}`);
  }
  if (n.klei?.status === "ok" && n.klei.klasse >= 2) {
    w.push(`Klei (krimp en zwel van de grond): ${n.klei.label}. ${n.klei.uitleg}`);
  }
  if (n.ppr?.status === "ok" && n.ppr.count > 0) {
    const namen = n.ppr.items.slice(0, 3).map((i) => `${i.naam} (${i.soort})`).join("; ");
    const rest = n.ppr.count > 3 ? ` en ${n.ppr.count - 3} andere` : "";
    w.push(
      `Voor deze gemeente bestaat een PPR (risicopreventieplan): ${namen}${rest}. Zo'n plan bepaalt per zone wat je wel en niet mag bouwen. Vraag bij de mairie in welke zone je perceel ligt.`
    );
  }
  const onbekend = ["radon", "seisme", "klei", "ppr"].filter((k) => n[k]?.status === "error");
  if (onbekend.length) {
    w.push("Een deel van de risiconiveaus (radon, aardbevingen, klei of PPR) kon nu niet worden opgehaald. Bekijk ze zelf bij Géorisques.");
  }
  return w;
}
