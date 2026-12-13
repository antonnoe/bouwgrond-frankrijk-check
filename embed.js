(function () {
  const input = document.getElementById("loc");
  const result = document.getElementById("result");
  const suggestBox = document.getElementById("ban-suggest");
  const checkBtn = document.getElementById("checkBtn");

  const chkOCS = document.getElementById("chk-ocs");
  const chkB = document.getElementById("chk-buildings");
  const chkOrtho = document.getElementById("chk-ortho");
  const chkT = document.getElementById("chk-transport");
  const chkH = document.getElementById("chk-hydro");

  let selectedLat = null;
  let selectedLon = null;
  let selectedLabel = null;

  /* ================= MAP ================= */

  const map = L.map("map").setView([46.6, 2.4], 6);

  // Basislaag: OpenStreetMap
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap",
  }).addTo(map);

  let marker = null;
  function setMarker(lat, lon, label) {
    if (marker) map.removeLayer(marker);
    marker = L.marker([lat, lon]).addTo(map).bindPopup(label).openPopup();
    map.setView([lat, lon], 17);
    selectedLat = lat;
    selectedLon = lon;
    selectedLabel = label;
  }

  /* ===== IGN GEOPLATEFORME WMTS LAYERS ===== */

  const WMTS_URL = "https://data.geopf.fr/wmts";

  // Kadastrale percelen
  const cadastre = L.tileLayer(
    `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=CADASTRALPARCELS.PARCELLAIRE_EXPRESS&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`,
    {
      attribution: "© IGN",
      opacity: 0.7,
      maxZoom: 20,
    }
  ).addTo(map);

  // Plan IGN (bebouwing + wegen + labels)
  const planIgn = L.tileLayer(
    `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`,
    {
      attribution: "© IGN",
      opacity: 0.7,
      maxZoom: 19,
    }
  );

  // Luchtfoto's
  const ortho = L.tileLayer(
    `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`,
    {
      attribution: "© IGN",
      opacity: 1,
      maxZoom: 20,
    }
  );

  // Hydrografie (waterlopen)
  const hydro = L.tileLayer(
    `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=HYDROGRAPHY.HYDROGRAPHY&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`,
    {
      attribution: "© IGN",
      opacity: 0.8,
      maxZoom: 18,
    }
  );

  // Wegen/transport
  const transport = L.tileLayer(
    `${WMTS_URL}?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=TRANSPORTNETWORKS.ROADS&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`,
    {
      attribution: "© IGN",
      opacity: 0.7,
      maxZoom: 18,
    }
  );

  /* ===== LAYER SYNC ===== */

  function syncLayers() {
    // Kadaster
    if (chkOCS && chkOCS.checked) {
      if (!map.hasLayer(cadastre)) map.addLayer(cadastre);
    } else {
      if (map.hasLayer(cadastre)) map.removeLayer(cadastre);
    }

    // Plan IGN
    if (chkB && chkB.checked) {
      if (!map.hasLayer(planIgn)) map.addLayer(planIgn);
    } else {
      if (map.hasLayer(planIgn)) map.removeLayer(planIgn);
    }

    // Luchtfoto
    if (chkOrtho && chkOrtho.checked) {
      if (!map.hasLayer(ortho)) map.addLayer(ortho);
    } else {
      if (map.hasLayer(ortho)) map.removeLayer(ortho);
    }

    // Wegen
    if (chkT && chkT.checked) {
      if (!map.hasLayer(transport)) map.addLayer(transport);
    } else {
      if (map.hasLayer(transport)) map.removeLayer(transport);
    }

    // Waterlopen
    if (chkH && chkH.checked) {
      if (!map.hasLayer(hydro)) map.addLayer(hydro);
    } else {
      if (map.hasLayer(hydro)) map.removeLayer(hydro);
    }
  }

  [chkOCS, chkB, chkOrtho, chkT, chkH].forEach((c) => {
    if (c) c.addEventListener("change", syncLayers);
  });

  // Initiële sync
  syncLayers();

  /* ================= BAN AUTOCOMPLETE ================= */

  let banTimer = null;
  input.addEventListener("input", function () {
    const q = input.value.trim();
    clearTimeout(banTimer);
    if (q.length < 3) {
      suggestBox.style.display = "none";
      return;
    }
    banTimer = setTimeout(async () => {
      try {
        const r = await fetch(
          `https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}&limit=5`
        );
        const d = await r.json();
        if (!d.features?.length) {
          suggestBox.style.display = "none";
          return;
        }
        suggestBox.innerHTML = d.features
          .map(
            (f) => `
          <div data-lat="${f.geometry.coordinates[1]}"
               data-lon="${f.geometry.coordinates[0]}"
               data-label="${f.properties.label}"
               data-city="${f.properties.city || ""}"
               data-postcode="${f.properties.postcode || ""}"
               style="padding:8px 10px;cursor:pointer;border-bottom:1px solid #eee;">
            ${f.properties.label}
            <span style="color:#888;font-size:.85em;"> (${f.properties.postcode || ""} ${f.properties.city || ""})</span>
          </div>`
          )
          .join("");
        suggestBox.style.display = "block";
      } catch {
        suggestBox.style.display = "none";
      }
    }, 300);
  });

  suggestBox.addEventListener("click", (e) => {
    const d = e.target.closest("div");
    if (!d) return;
    const lat = +d.dataset.lat;
    const lon = +d.dataset.lon;
    const label = d.dataset.label || d.textContent.trim();
    input.value = label;
    suggestBox.style.display = "none";
    setMarker(lat, lon, label);
  });

  // Sluit de lijst met Escape en bij scrollen buiten de lijst
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") suggestBox.style.display = "none";
  });
  window.addEventListener(
    "scroll",
    () => {
      suggestBox.style.display = "none";
    },
    { passive: true }
  );

  // Sluit suggesties bij klik buiten
  document.addEventListener("click", (e) => {
    if (!suggestBox.contains(e.target) && e.target !== input) {
      suggestBox.style.display = "none";
    }
  });

  /* ================= ANALYZE BUTTON ================= */

  checkBtn.addEventListener("click", () => {
    if (selectedLat && selectedLon) {
      runAnalysis(selectedLat, selectedLon, selectedLabel);
    } else {
      result.innerHTML = `<p style="color:#800000;"><strong>Selecteer eerst een adres uit de lijst of klik op de kaart.</strong></p>`;
    }
  });

  /* ================= MAP CLICK → ANALYZE ================= */

  map.on("click", async (e) => {
    const lat = e.latlng.lat;
    const lon = e.latlng.lng;
    const label = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    setMarker(lat, lon, label);
    input.value = label;
    runAnalysis(lat, lon, label);
  });

  /* ================= CORE ANALYSIS FUNCTION ================= */

  async function runAnalysis(lat, lon, label) {
    result.innerHTML = `
      <h4 style="color:#800000;">Analyse bezig…</h4>
      <p><strong>Geselecteerd:</strong> ${label || "Onbekend"}</p>
      <p><strong>Coördinaten:</strong> ${lat.toFixed(5)}, ${lon.toFixed(5)}</p>
      <p>Even geduld, gegevens worden opgehaald…</p>
    `;

    try {
      const adresseParam = encodeURIComponent(label || "");
      const res = await fetch(`/api/analyze?lat=${lat}&lon=${lon}&adresse=${adresseParam}`);
      const data = await res.json();

      if (!data.ok) {
        const buiten = data.code === "buiten_frankrijk";
        result.innerHTML = `<div style="background:#fff3cd;border-left:4px solid #ffc107;padding:10px;margin:10px 0;overflow-wrap:anywhere;"><strong>${buiten ? "Deze locatie ligt niet in Frankrijk" : "Dat lukte niet"}</strong><br>${data.error || "Er ging iets mis. Probeer het zo nog eens."}</div>`;
        return;
      }

      data._debug = { lat, lon, label };
      renderResults(data);
    } catch (e) {
      result.innerHTML = `<p style="color:#c00;"><strong>Verbindingsfout:</strong> ${e.message}</p>`;
    }
  }

  /* ================= RENDER RESULTS ================= */

  function renderResults(data) {
    let html = `<h4 style="color:#800000;">Analyseresultaat</h4>`;

    // Debug info - geselecteerde locatie
    if (data._debug) {
      html += `
        <div style="background:#f0f0f0;padding:8px 12px;border-radius:4px;margin-bottom:12px;font-size:.85em;">
          <strong>Geanalyseerd:</strong> ${data._debug.label || "Onbekend"}<br>
          <strong>Coördinaten:</strong> ${data._debug.lat.toFixed(5)}, ${data._debug.lon.toFixed(5)}
        </div>
      `;
    }

    // Samenvatting
    if (data.summary) {
      if (data.summary.warnings?.length) {
        html += `<div style="background:#fff3cd;border-left:4px solid #ffc107;padding:10px;margin:10px 0;">
          <strong>⚠️ Aandachtspunten:</strong>
          <ul style="margin:5px 0 0 0;padding-left:20px;">
            ${data.summary.warnings.map((w) => `<li>${w}</li>`).join("")}
          </ul>
        </div>`;
      }
      if (data.summary.positives?.length) {
        html += `<div style="background:#d4edda;border-left:4px solid #28a745;padding:10px;margin:10px 0;">
          <strong>✓ Positief:</strong>
          <ul style="margin:5px 0 0 0;padding-left:20px;">
            ${data.summary.positives.map((p) => `<li>${p}</li>`).join("")}
          </ul>
        </div>`;
      }
    }

    // Kadaster
    if (data.cadastre) {
      html += renderSection("Kadaster", data.cadastre, "🗺️");
    }

    // PLU
    if (data.plu) {
      html += renderSection(
        data.plu.docType === "PSMV" ? "Beschermd stadscentrum (PSMV)" : "Bestemmingsplan (PLU)",
        data.plu,
        "📋"
      );
    }

    // Georisques
    if (data.georisques) {
      html += renderGeorisques(data.georisques);
    }

    // DVF link
    html += `
      <div style="border:1px solid #ddd;padding:10px;margin:10px 0;border-radius:4px;">
        <strong>💶 Verkoopprijzen (DVF)</strong><br>
        <a href="https://app.dvf.etalab.gouv.fr/?lon=${data.coords.lon}&lat=${data.coords.lat}" 
           target="_blank" style="color:#800000;">
          Bekijk transacties in de omgeving →
        </a>
      </div>
    `;

    // Disclaimer
    html += `
      <p style="font-size:.85em;color:#666;margin-top:15px;padding-top:10px;border-top:1px solid #ddd;">
        ${data.disclaimer}
      </p>
    `;

    result.innerHTML = html;
    voegUitlegToe(result);
  }

  function renderSection(title, section, icon) {
    const geel = ["no_data", "rnu", "geen_zone", "onbekend"].includes(section.status);
    const statusColor = section.status === "ok" ? "#28a745" : geel ? "#ffc107" : "#dc3545";

    return `
      <div style="border:1px solid #ddd;padding:10px;margin:10px 0;border-radius:4px;">
        <strong class="sectietitel">${icon} ${title}</strong>
        <span style="float:right;color:${statusColor};font-size:.85em;">
          ${section.status === "ok" ? "✓" : geel ? "–" : "✗"}
        </span>
        <br>
        <span>${section.message}</span>
        ${section.sourceUrl ? `<br><a href="${section.sourceUrl}" target="_blank" style="font-size:.85em;color:#800000;">Officiële bron →</a>` : ""}
      </div>
    `;
  }

  function niveauRegel(naam, n, geenTekst) {
    let tekst;
    let kleur = "inherit";
    if (!n || n.status === "error") {
      tekst = "Kon nu niet worden opgehaald. Bekijk het zelf bij Géorisques.";
    } else if (n.status === "ok") {
      tekst = `<strong>${n.label}.</strong> ${n.uitleg || ""}`;
      if (n.klasse >= (naam === "Klei (krimp en zwel van de grond)" ? 2 : 3) || n.zone >= 3) kleur = "#b45309";
    } else {
      tekst = geenTekst;
    }
    return `<div style="margin:6px 0;font-size:.9em;overflow-wrap:anywhere;"><span style="color:${kleur};font-weight:600;">${naam}:</span> ${tekst}</div>`;
  }

  function renderNiveaus(n) {
    let h = `<div style="margin-top:8px;padding-top:6px;border-top:1px solid #eee;">`;
    h += niveauRegel("Radon", n.radon, "Geen gegevens voor deze gemeente.");
    h += niveauRegel("Aardbevingen", n.seisme, "Geen gegevens voor deze gemeente.");
    h += niveauRegel(
      "Klei (krimp en zwel van de grond)",
      n.klei,
      "Op dit punt geeft Géorisques geen kleiklasse. Meestal betekent dat dat er geen gevoelige klei zit, maar dat is geen garantie. Controleer het bij Géorisques."
    );
    if (!n.ppr || n.ppr.status === "error") {
      h += niveauRegel("Risicopreventieplannen (PPR)", n.ppr, "");
    } else if (n.ppr.count === 0) {
      h += `<div style="margin:6px 0;font-size:.9em;"><span style="font-weight:600;">Risicopreventieplannen (PPR):</span> Geen PPR gevonden voor deze gemeente.</div>`;
    } else {
      h += `<div style="margin:6px 0;font-size:.9em;overflow-wrap:anywhere;"><span style="color:#b45309;font-weight:600;">Risicopreventieplannen (PPR):</span> ${n.ppr.count} gevonden voor deze gemeente. Zo'n plan bepaalt per zone wat je wel en niet mag bouwen.<ul style="margin:4px 0 0 0;padding-left:20px;">${n.ppr.items
        .slice(0, 6)
        .map((i) => `<li>${i.naam} (${i.soort})</li>`)
        .join("")}</ul></div>`;
    }
    return h + `</div>`;
  }

  /* ===== UITLEG BIJ HET EERSTE GEBRUIK VAN VAKTERMEN ===== */

  const UITLEG = [
    ["catnat-arrêtés", "officiële besluiten waarmee de staat een natuurramp erkent"],
    ["Tassements différentiels", "ongelijke verzakking van de grond, waardoor gebouwen scheuren"],
    ["Inondation", "overstroming"],
    ["RNU", "Règlement National d'Urbanisme: de landelijke basisregels voor gemeenten zonder eigen plan"],
    ["PLU", "plan local d'urbanisme: het bestemmingsplan van de gemeente"],
    ["PSMV", "plan de sauvegarde et de mise en valeur: het plan voor een beschermd stadscentrum"],
    ["mairie", "het gemeentehuis"],
  ];

  function voegUitlegToe(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const gedaan = new Set();
    for (const node of nodes) {
      // Niet in links (kopjes tellen wel mee). Per tekstblok steeds de vroegste term die nog uitleg mist.
      if (node.parentNode.closest("a")) continue;
      let huidig = node;
      while (huidig && gedaan.size < UITLEG.length) {
        let beste = null;
        for (const [term, uitleg] of UITLEG) {
          if (gedaan.has(term)) continue;
          const m = new RegExp(`(^|[^\\p{L}])(${term}s?)(?![\\p{L}-])`, "u").exec(huidig.nodeValue);
          if (!m) continue;
          let einde = m.index + m[1].length + m[2].length;
          // Staat de term tussen haakjes, "(PLU)", zet de uitleg dan achter het sluithaakje
          if (m[1] === "(" && huidig.nodeValue[einde] === ")") einde += 1;
          if (!beste || einde < beste.einde) beste = { term, uitleg, einde };
        }
        if (!beste) break;
        gedaan.add(beste.term);
        const rest = huidig.splitText(beste.einde);
        const span = document.createElement("span");
        span.className = "uitleg";
        span.style.cssText = "font-style:italic;color:#555;font-weight:400;";
        span.textContent = ` (${beste.uitleg})`;
        rest.parentNode.insertBefore(span, rest);
        huidig = rest;
      }
    }
  }

  function renderGeorisques(geo) {
    let html = `
      <div style="border:1px solid #ddd;padding:10px;margin:10px 0;border-radius:4px;">
        <strong>⚠️ Risico's (Georisques)</strong>
        <span style="float:right;color:${geo.status === "ok" ? (geo.catnat.count > 0 || geo.risques.count > 0 ? "#b45309" : "#28a745") : "#dc3545"};font-size:.85em;">
          ${geo.status === "ok" ? (geo.catnat.count > 0 || geo.risques.count > 0 ? "!" : "✓") : "?"}
        </span>
    `;

    if (geo.catnat) {
      const catColor = geo.catnat.count > 0 ? "#b45309" : "inherit";
      html += `<br><span style="font-size:.9em;color:${catColor};">Natuurrampen: ${geo.catnat.message}</span>`;
      if (geo.catnat.types?.length) {
        html += `<br><span style="font-size:.85em;color:#666;">Soorten: ${geo.catnat.types.join(", ")}</span>`;
      }
    }

    if (geo.status !== "ok") {
      html += `<br><span style="font-size:.9em;">${geo.message}</span>`;
    }

    if (geo.niveaus) html += renderNiveaus(geo.niveaus);

    if (geo.risques) {
      html += `<br><span style="font-size:.9em;">Risico's: ${geo.risques.message}</span>`;
      if (geo.risques.types?.length) {
        html += `<br><span style="font-size:.85em;color:#666;">${geo.risques.types.join(", ")}</span>`;
      }
    }

    if (geo.sourceUrl) {
      html += `<br><a href="${geo.sourceUrl}" target="_blank" style="font-size:.85em;color:#800000;">Volledig rapport →</a>`;
    }

    html += `</div>`;
    return html;
  }
})();
