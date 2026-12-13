import test from "node:test";
import assert from "node:assert/strict";
import { fetchIsRnu, bepaalPlu, docType, pluSamenvatting } from "../lib/plu.js";
import { buildSummary, fetchRga, fetchRadon, fetchPpr, niveauWaarschuwingen } from "../lib/georisques.js";

const gemeente = (is_rnu) => async () => ({
  ok: true,
  json: async () => ({ features: [{ properties: { insee: "33063", is_rnu } }] }),
});

test("RNU-detectie: is_rnu uit municipality, niet uit een leeg zone-urba", async () => {
  assert.equal(await fetchIsRnu("33063", gemeente(false)), false);
  assert.equal(await fetchIsRnu("12345", gemeente(true)), true);
  assert.equal(await fetchIsRnu("33063", async () => ({ ok: false, status: 500 })), null);
  assert.equal(await fetchIsRnu("33063", async () => ({ ok: true, json: async () => ({ features: [] }) })), null);
  assert.equal(await fetchIsRnu("", gemeente(true)), null);
});

test("leeg zone-urba + is_rnu:false (Bordeaux-centrum) is geen RNU", () => {
  const plu = bepaalPlu([], false, "x");
  assert.equal(plu.status, "geen_zone");
  assert.ok(!/RNU-gemeente|mogelijk RNU/.test(plu.message));
  const s = pluSamenvatting(plu);
  assert.ok(s.warnings.every((w) => !/valt onder het RNU/.test(w)));
  assert.ok(s.warnings.some((w) => w.includes("PSMV")));
});

test("leeg zone-urba + is_rnu:true is wel RNU; onbekend blijft onbekend", () => {
  assert.equal(bepaalPlu([], true, "x").status, "rnu");
  assert.equal(bepaalPlu([], null, "x").status, "onbekend");
});

test("PSMV (Toulouse) krijgt eigen label en staat niet onder Positief", () => {
  const f = [{ properties: { libelle: "PSMV", typezone: "U", partition: "PSMV_31555", idurba: "31555_PSMV_20250217" } }];
  assert.equal(docType(f[0].properties), "PSMV");
  const plu = bepaalPlu(f, null, "x");
  assert.equal(plu.docType, "PSMV");
  const s = buildSummary({ plu });
  assert.equal(s.positives.length, 0);
  assert.ok(s.warnings.some((w) => w.includes("PSMV")));
  assert.ok(!s.warnings.concat(s.positives).some((t) => t.includes("PSMV (bebouwd")));
});

test("gewone PLU-zone U blijft positief (Guéret)", () => {
  const f = [{ properties: { libelle: "UA", typezone: "U", partition: "DU_23096", idurba: "23096_PLU_20250116" } }];
  const plu = bepaalPlu(f, null, "x");
  assert.equal(plu.docType, "PLU");
  assert.deepEqual(buildSummary({ plu }).positives, ["Zone UA in het PLU: bebouwd gebied"]);
});

const json = (o) => async () => ({ ok: true, text: async () => (o === null ? "" : JSON.stringify(o)) });

test("niveaus Guéret: radon 3, klei middel, PPR leeg", async () => {
  const radon = await fetchRadon("23096", json({ data: [{ classe_potentiel: "3" }] }));
  assert.equal(radon.klasse, 3);
  const klei = await fetchRga(46.14, 1.84, json({ codeExposition: "2", exposition: "Exposition moyenne" }));
  assert.equal(klei.label, "middel");
  const geen = await fetchRga(46.17, 1.87, json(null));
  assert.equal(geen.status, "geen_klasse");
  const ppr = await fetchPpr("23096", json({ content: [] }));
  assert.equal(ppr.count, 0);
});

test("hoog of middel komt onder Aandachtspunten, laag niet", () => {
  const w = niveauWaarschuwingen({
    radon: { status: "ok", klasse: 3, label: "hoog", uitleg: "u" },
    seisme: { status: "ok", zone: 2, label: "laag", uitleg: "u" },
    klei: { status: "ok", klasse: 2, label: "middel", uitleg: "u" },
    ppr: { status: "ok", count: 1, items: [{ naam: "PPR Bordeaux", soort: "overstroming" }] },
  });
  assert.equal(w.length, 3);
  assert.ok(!w.some((x) => x.startsWith("Aardbevingen")));
  assert.deepEqual(niveauWaarschuwingen({ radon: { status: "ok", klasse: 1 }, klei: { status: "ok", klasse: 1 } }), []);
});

test("jaartallen catnat noemen 'jaar van de gebeurtenis'", () => {
  const s = buildSummary({ georisques: { status: "ok", catnat: { count: 2, recentYears: [2025] }, risques: { count: 0, types: [] } } });
  assert.ok(s.warnings[0].includes("jaar van de gebeurtenis"));
});
