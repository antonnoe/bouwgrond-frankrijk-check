// PLU-/RNU-bepaling voor api/analyze.js. Zuivere functies, zonder netwerk te testen.
// Regel: een leeg resultaat van zone-urba betekent NOOIT automatisch RNU.
// RNU staat uitsluitend vast via apicarto gpu/municipality?insee= (veld is_rnu).

// Haalt is_rnu op. Geeft true, false of null (niet te bepalen).
export async function fetchIsRnu(codeInsee, fetchImpl = fetch) {
  if (!codeInsee) return null;
  try {
    const r = await fetchImpl(
      `https://apicarto.ign.fr/api/gpu/municipality?insee=${encodeURIComponent(codeInsee)}`
    );
    if (!r.ok) return null;
    const j = await r.json();
    const p = j?.features?.[0]?.properties;
    return typeof p?.is_rnu === "boolean" ? p.is_rnu : null;
  } catch {
    return null;
  }
}

// Soort document uit de zone-urba-eigenschappen: PLU, PLUi, PSMV, POS, CC of onbekend.
export function docType(props = {}) {
  const bron = `${props.idurba || ""} ${props.partition || ""}`;
  if (/PSMV/i.test(bron)) return "PSMV";
  // Soms ontbreekt idurba (Sarlat): herken de PSMV dan aan de zonecode of de naam
  const naam = `${props.libelle || ""} ${props.libelong || ""}`;
  if (/(^|[^A-Za-z])PSMV([^A-Za-z]|$)/i.test(naam)) return "PSMV";
  if (/_PLUi?_/i.test(bron)) return /_PLUi_/i.test(bron) ? "PLUi" : "PLU";
  if (/_POS_/i.test(bron)) return "POS";
  if (/_CC_/i.test(bron)) return "CC";
  return null;
}

// Haalt de zones op met een korte time-out en één nieuwe poging bij uitval (fetch failed, time-out of 5xx).
export async function fetchZones(url, fetchImpl = fetch, { eerste = 5000, tweede = 3500, pauze = 300 } = {}) {
  let laatste;
  for (const ms of [eerste, tweede]) {
    try {
      const r = await fetchImpl(url, { signal: AbortSignal.timeout(ms) });
      if (r.ok) return await r.json();
      laatste = new Error(`HTTP ${r.status}`);
      if (r.status < 500) throw laatste;
    } catch (e) {
      laatste = e;
      if (/^HTTP 4/.test(e?.message || "")) throw e;
    }
    await new Promise((res) => setTimeout(res, pauze));
  }
  throw laatste;
}

// features: lijst uit zone-urba (kan leeg zijn); isRnu: true, false of null.
export function bepaalPlu(features, isRnu, sourceUrl) {
  if (features?.length) {
    // Een PSMV (beschermd stadscentrum) gaat voor een gewone PLU-zone
    const gekozen = features.find((f) => docType(f.properties) === "PSMV") || features[0];
    const props = gekozen.properties || {};
    const type = docType(props);
    const zone = props.libelle || props.typezone || "Onbekend";
    return {
      status: "ok",
      docType: type,
      zone,
      typeZone: props.typezone || null,
      destdomi: props.destdomi || null,
      partition: props.partition || null,
      idurba: props.idurba || null,
      message:
        type === "PSMV"
          ? "Dit punt ligt in een PSMV. Dat plan vervangt hier de gewone zones van een PLU."
          : `Zone: ${zone}`,
      sourceUrl,
    };
  }
  if (isRnu === true) {
    return {
      status: "rnu",
      message:
        "Deze gemeente heeft geen eigen plan en valt onder het RNU. Bouwen kan dan in de regel alleen in of direct naast het bebouwde deel van het dorp.",
      sourceUrl,
    };
  }
  if (isRnu === false) {
    return {
      status: "geen_zone",
      message:
        "Deze gemeente heeft wel een eigen plan (dus geen RNU), maar op dit exacte punt geeft de landelijke database geen zone. Het punt ligt mogelijk in een PSMV of buiten de digitale gegevens. Vraag bij de mairie welke regels hier gelden.",
      sourceUrl,
    };
  }
  return {
    status: "onbekend",
    message:
      "We konden niet vaststellen welke regels hier gelden. Kijk zelf op Géoportail de l'Urbanisme of vraag het bij de mairie.",
    sourceUrl,
  };
}

// Samenvatting-regels voor een PLU-resultaat. Geeft { warnings, positives }.
export function pluSamenvatting(plu) {
  const warnings = [];
  const positives = [];
  if (!plu) return { warnings, positives };
  if (plu.status === "ok") {
    if (plu.docType === "PSMV") {
      warnings.push(
        "Dit punt valt onder een PSMV. Daar gelden strenge regels voor bouwen en verbouwen, vaak met advies van de Architecte des Bâtiments de France. Vraag bij de mairie wat hier mag."
      );
      return { warnings, positives };
    }
    const zone = plu.typeZone || plu.zone || "";
    if (zone.startsWith("U")) {
      positives.push(`Zone ${plu.zone} in het PLU: bebouwd gebied`);
    } else if (zone.startsWith("AU")) {
      positives.push(`Zone ${plu.zone} in het PLU: toekomstig bouwgebied`);
    } else if (zone.startsWith("A")) {
      warnings.push(`Zone ${plu.zone} in het PLU: landbouwzone, restrictief`);
    } else if (zone.startsWith("N")) {
      warnings.push(`Zone ${plu.zone} in het PLU: natuurzone, zeer restrictief`);
    } else {
      warnings.push(`Zone ${plu.zone} in het PLU: controleer wat hier mag bij de mairie`);
    }
  } else if (plu.status === "rnu") {
    warnings.push("Deze gemeente valt onder het RNU (geen eigen plan): strengere basisregels, bouwen kan meestal alleen in of naast het bebouwde deel");
  } else if (plu.status === "geen_zone") {
    warnings.push(
      "Op dit punt vonden we geen PLU-zone, ook al heeft de gemeente een eigen plan. Het punt ligt mogelijk in een PSMV of buiten de digitale gegevens. Vraag het na bij de mairie."
    );
  } else if (plu.status === "onbekend") {
    warnings.push("We konden niet vaststellen welke regels hier gelden (PLU of RNU). Vraag het na bij de mairie of kijk op Géoportail de l'Urbanisme.");
  } else if (plu.status === "error") {
    warnings.push("De PLU-zone kon nu niet worden gecontroleerd. Kijk zelf op Géoportail de l'Urbanisme.");
  }
  return { warnings, positives };
}
