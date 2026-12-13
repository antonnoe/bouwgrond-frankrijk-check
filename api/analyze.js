// /api/analyze.js
import { fetchCatnat, fetchRisques, fetchNiveaus, catnatMessage, buildSummary } from "../lib/georisques.js";
import { fetchIsRnu, bepaalPlu } from "../lib/plu.js";

export const config = { runtime: "nodejs" };

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=3600");

  const url = new URL(req.url, `https://${req.headers.host}`);
  const lat = parseFloat(url.searchParams.get("lat"));
  const lon = parseFloat(url.searchParams.get("lon"));
  const adresse = url.searchParams.get("adresse") || "";

  if (!lat || !lon || isNaN(lat) || isNaN(lon)) {
    return res.status(200).json({
      ok: false,
      error: "Ongeldige coördinaten. Geef lat en lon mee.",
    });
  }

  const results = {
    ok: true,
    coords: { lat, lon },
    adresse: adresse,
    georisques: null,
    plu: null,
    cadastre: null,
    errors: [],
  };

  // GeoJSON Point voor API Carto calls
  const geoJsonPoint = {
    type: "Point",
    coordinates: [lon, lat],
  };

  // ========== EERST CADASTRE (voor commune/INSEE info) ==========
  let communeNaam = "";
  let codeInsee = "";

  try {
    const cadUrl = `https://apicarto.ign.fr/api/cadastre/parcelle?geom=${encodeURIComponent(
      JSON.stringify(geoJsonPoint)
    )}`;

    const cadRes = await fetch(cadUrl);

    if (cadRes.ok) {
      const cad = await cadRes.json();
      if (cad.features?.length) {
        const props = cad.features[0].properties;
        communeNaam = props.nom_com || "";
        codeInsee =
          props.code_dep && props.code_com
            ? props.code_dep + props.code_com
            : props.code_insee || "";

        results.cadastre = {
          status: "ok",
          commune: communeNaam,
          codeInsee: codeInsee,
          section: props.section || null,
          numero: props.numero || null,
          contenance: props.contenance || null,
          feuille: props.feuille || null,
          reference: `${props.section || ""}${props.numero || ""}`,
          message: `Parcelle ${props.section || ""}${props.numero || ""} - ${communeNaam || "Onbekend"}`,
          sourceUrl: `https://www.cadastre.gouv.fr/scpc/rechercherPlan.do`,
        };
      } else {
        results.cadastre = {
          status: "no_data",
          message: "Geen kadasterdata op dit punt",
          sourceUrl: "https://www.cadastre.gouv.fr/",
        };
      }
    } else {
      throw new Error(`HTTP ${cadRes.status}`);
    }
  } catch (e) {
    results.errors.push("cadastre: " + e.message);
    results.cadastre = {
      status: "error",
      message: "Kadaster-check niet beschikbaar",
      sourceUrl: "https://www.cadastre.gouv.fr/",
    };
  }

  // ========== LIGT HET PUNT IN FRANKRIJK? (INSEE-code) ==========
  if (!codeInsee) {
    codeInsee = await zoekInsee(lat, lon);
  }
  if (!codeInsee) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      ok: false,
      code: "buiten_frankrijk",
      error:
        "Deze locatie ligt niet in Frankrijk, of we kunnen er geen Franse gemeente bij vinden. Deze tool werkt alleen voor adressen, percelen en gemeenten in Frankrijk. Kies een Frans adres, of klik op de kaart op een plek in Frankrijk.",
    });
  }

  // ========== GEORISQUES: CATNAT + RISQUES (op gemeente, gelijk aan Georisques zelf) ==========
  try {
    const [catnat, risques, niveaus] = await Promise.all([
      fetchCatnat(codeInsee),
      fetchRisques(codeInsee),
      fetchNiveaus(codeInsee, lat, lon),
    ]);

    const geoRisquesUrl = buildGeorisquesUrl(lat, lon, adresse, communeNaam, codeInsee);

    results.georisques = {
      status: "ok",
      codeInsee,
      catnat: {
        count: catnat.count,
        recentYears: catnat.recentYears,
        types: catnat.types,
        message: catnatMessage(catnat),
      },
      risques: {
        count: risques.count,
        types: risques.types,
        message:
          risques.count > 0
            ? `${risques.count} risico(s) bekend in deze gemeente`
            : "Geen risico's geregistreerd in GASPAR voor deze gemeente",
      },
      niveaus,
      sourceUrl: geoRisquesUrl,
    };
  } catch (e) {
    results.errors.push("georisques: " + e.message);
    results.georisques = {
      status: "error",
      message:
        "Géorisques gaf nu geen antwoord, dus we kunnen deze risico's niet beoordelen. Bekijk ze zelf bij Géorisques.",
      sourceUrl: buildGeorisquesUrl(lat, lon, adresse, communeNaam, codeInsee),
    };
  }

  // ========== API CARTO GPU: PLU ZONE ==========
  try {
    const gpuUrl = `https://apicarto.ign.fr/api/gpu/zone-urba?geom=${encodeURIComponent(
      JSON.stringify(geoJsonPoint)
    )}`;

    const gpuRes = await fetch(gpuUrl);

    if (gpuRes.ok) {
      const gpu = await gpuRes.json();
      // Een leeg resultaat betekent niet automatisch RNU: dat staat alleen in municipality (is_rnu)
      const isRnu = gpu.features?.length ? null : await fetchIsRnu(codeInsee);
      const gpuSourceUrl = `https://www.geoportail-urbanisme.gouv.fr/map/#/center/${lon}/${lat}/zoom/${gpu.features?.length ? 17 : 14}`;
      results.plu = bepaalPlu(gpu.features, isRnu, gpuSourceUrl);
    } else {
      throw new Error(`HTTP ${gpuRes.status}`);
    }
  } catch (e) {
    results.errors.push("plu: " + e.message);
    results.plu = {
      status: "error",
      message: "PLU-check niet beschikbaar",
      sourceUrl: "https://www.geoportail-urbanisme.gouv.fr/",
    };
  }

  // ========== SAMENVATTING ==========
  if (results.errors.length) res.setHeader("Cache-Control", "no-store");
  results.summary = buildSummary(results);
  results.disclaimer =
    "Indicatief. Geen bouwrecht. Definitieve zekerheid uitsluitend via Certificat d'Urbanisme bij de mairie.";

  return res.status(200).json(results);
}

function buildGeorisquesUrl(lat, lon, adresse, city, codeInsee) {
  const params = new URLSearchParams({
    "form-adresse": "true",
    isCadastre: "false",
    lon: lon.toString(),
    lat: lat.toString(),
    go_back: "/",
    propertiesType: "street",
    typeForm: "adresse",
  });

  if (city) params.set("city", city);
  if (codeInsee) params.set("codeInsee", codeInsee);
  if (adresse) params.set("adresse", adresse);

  return `https://www.georisques.gouv.fr/mes-risques/connaitre-les-risques-pres-de-chez-moi/rapport2?${params.toString()}`;
}

// Zoekt de Franse gemeente (INSEE) bij een punt via de IGN-geocoder; leeg buiten Frankrijk.
async function zoekInsee(lat, lon) {
  try {
    const r = await fetch(
      `https://data.geopf.fr/geocodage/reverse?lon=${lon}&lat=${lat}&limit=1&index=address`
    );
    if (r.ok) {
      const j = await r.json();
      const c = j.features?.[0]?.properties?.citycode;
      const code = Array.isArray(c) ? c[0] : c;
      if (/^(\d{5}|2[AB]\d{3})$/.test(code || "")) return code;
    }
  } catch {
    // val terug op percelen
  }
  try {
    const r = await fetch(
      `https://data.geopf.fr/geocodage/reverse?lon=${lon}&lat=${lat}&limit=1&index=parcel`
    );
    if (r.ok) {
      const j = await r.json();
      const p = j.features?.[0]?.properties;
      if (p?.departmentcode && p?.municipalitycode) return p.departmentcode + p.municipalitycode;
    }
  } catch {
    // geen gemeente gevonden
  }
  return "";
}
