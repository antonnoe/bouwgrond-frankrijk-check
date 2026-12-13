import test from "node:test";
import assert from "node:assert/strict";
import { fetchCatnat, summarizeCatnat, buildSummary } from "../lib/georisques.js";

const item = (d, t = "Sécheresse") => ({ date_debut_evt: d, libelle_risque_jo: t });

// Nagebootste Géorisques: 250 arrêtés over drie pagina's van 100
function nepFetch(totaal, pageSize = 100) {
  return async (url) => {
    const u = new URL(url);
    const page = Number(u.searchParams.get("page") || 1);
    const alle = Array.from({ length: totaal }, (_, i) => item(`01/01/${2000 + (i % 26)}`));
    return {
      ok: true,
      json: async () => ({
        results: totaal,
        total_pages: Math.ceil(totaal / pageSize),
        data: alle.slice((page - 1) * pageSize, page * pageSize),
      }),
    };
  };
}

test("telt alle pagina's, niet alleen de eerste", async () => {
  const c = await fetchCatnat("23096", nepFetch(250));
  assert.equal(c.count, 250);
});

test("telling komt uit 'results' (9 bij Guéret), jaren aflopend", async () => {
  const c = summarizeCatnat([
    item("01/07/2019"), item("01/01/2025"), item("01/01/2026"), item("25/12/1999"),
    item("25/12/1999", "Mouvement de Terrain"), item("01/04/2022"), item("01/01/2018"),
    item("01/01/2003"), item("01/01/1990"),
  ]);
  assert.equal(c.count, 9);
  assert.deepEqual(c.recentYears, [2026, 2025, 2022]);
});

test("onvolledig antwoord of HTTP-fout geeft een fout, nooit nul", async () => {
  await assert.rejects(fetchCatnat("23096", async () => ({ ok: false, status: 503 })));
  await assert.rejects(
    fetchCatnat("23096", async () => ({ ok: true, json: async () => ({ results: 9, total_pages: 1, data: [item("01/01/2020")] }) }))
  );
});

test("catnat is nooit positief, ook niet bij één erkenning", () => {
  for (const count of [1, 9, 40]) {
    const s = buildSummary({
      georisques: { status: "ok", catnat: { count, recentYears: [2026, 2025] }, risques: { count: 0, types: [] } },
    });
    assert.ok(s.warnings.some((w) => w.includes(`${count} erkende natuurramp`)));
    assert.ok(!s.positives.some((p) => /catnat|natuurramp|risico/i.test(p)));
  }
});

test("Géorisques onbereikbaar: geen 'geen risico's', wel een melding", () => {
  const s = buildSummary({ georisques: { status: "error" } });
  assert.equal(s.positives.length, 0);
  assert.ok(s.warnings[0].includes("konden nu niet worden gecontroleerd"));
});
