import {
  aggregateCnpjsForRotaAtiva,
  buildAttendedBairroNodesFromRecords,
  buildConcaveUrbanContourFromPoints,
  buildGreenLegendModel,
  buildUrbanBairroCellsFromOsmNodes,
  buildUrbanFallbackPolygon,
  detectTopServedCitiesFromRecords,
  formatCnpjDigits,
  getGeometryBbox,
  isValidCnpjStrict,
  normalizarNomeBairro,
  normalizarSlugBairro,
  normalizarTextoBasico,
  parseIbgeMunicipiosResponse,
  pointInGeometry,
  recordMatchesRotaAtiva,
  sampleUrbanPointsFromRing,
  sanitizeCnpjDigits,
} from "./cobertura-rota-ativa.js";

const MESES_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const GEOCODE_CACHE_KEY = "yase_cobertura_geocode_v2";
const BRAZIL_STATES_CACHE_KEY = "yase_brazil_states_geojson_v1";
const BRAZIL_CENTER = [-51.9253, -14.235];

const BRAZIL_STATE_NAME_TO_UF = {
  acre: "AC",
  alagoas: "AL",
  amapa: "AP",
  amazonas: "AM",
  bahia: "BA",
  ceara: "CE",
  "distrito federal": "DF",
  "espirito santo": "ES",
  goias: "GO",
  maranhao: "MA",
  "mato grosso": "MT",
  "mato grosso do sul": "MS",
  "minas gerais": "MG",
  para: "PA",
  paraiba: "PB",
  parana: "PR",
  pernambuco: "PE",
  piaui: "PI",
  "rio de janeiro": "RJ",
  "rio grande do norte": "RN",
  "rio grande do sul": "RS",
  rondonia: "RO",
  roraima: "RR",
  "santa catarina": "SC",
  "sao paulo": "SP",
  sergipe: "SE",
  tocantins: "TO",
};

const state = {
  sb: null,
  empresaId: null,
  user: null,
  activeTab: "mapa",
  mapViewMode: "cobertura", // "cobertura" (pinta vendas) | "rota_contorno" (apenas contorno da rota)
  fiscal: {},
  areasAtendimento: [],
  bairrosHeatmap: [],
  cargasFinalizadas: [],
  vendidosMes: [],
  vencendoMes: [],
  recorrenciaClientes: [],
  modalRecorrenciaClienteIdx: null,
  modalRecorrenciaOsFilter: "TODAS",
  selectedMunicipio: "TODOS", // "TODOS" ou "slug|UF"
  registrosReaisEmpresa: [],
  cidadesAtendidas: [],
  topServedCity: null,
  cityBairrosOsmCache: {},
  cityContourCache: {},
  cityCenterCache: {},
  cityBairrosOsmDone: {},
  cityBairrosPromises: {},
  initialAutoFitDone: false,
  realtimeChannel: null,
  dbRealtimeChannel: null,
  map: null,
  mapLoaded: false,
  mapInitializing: false,
  isVectorBaseMap: false,
  statesGeoJson: null,
  hoveredBairroId: null,
  hoverTooltip: null,
  mapClickBound: false,
  enderecosAtivos: false,
  streetViewMode: false,
  geocodeCache: loadJsonCache(GEOCODE_CACHE_KEY),
  ibgeMunicipios: [],
  ibgeCarregando: false,
  ibgeErro: "",
  autoCnpjSyncRunning: false,
  cnpjsJaSincronizados: new Set(),
  ultimoResumoHeatmap: null,
};

function loadJsonCache(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    return {};
  }
}

function saveJsonCache(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota
  }
}

function generateUuidV4() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatarCnpjInput(val) {
  const d = sanitizeCnpjDigits(val).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

function mostrarToast(msg, tipo = "sucesso") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const el = document.createElement("div");
  const cls =
    tipo === "erro"
      ? "bg-rose-950/95 border-rose-500/40 text-rose-200"
      : tipo === "info"
        ? "bg-amber-950/95 border-amber-400/40 text-amber-200"
        : "bg-emerald-950/95 border-emerald-500/40 text-emerald-200";
  el.className = `pointer-events-auto rounded-2xl border px-4 py-3 text-xs font-bold shadow-2xl transition-all duration-300 ${cls}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 300);
  }, 4500);
}

window.alternarAside = function alternarAside(abrir) {
  const aside = document.getElementById("menuAside");
  const backdrop = document.getElementById("backdropAside");
  if (!aside || !backdrop) return;
  aside.classList.toggle("-translate-x-full", !abrir);
  backdrop.classList.toggle("hidden", !abrir);
};

function setModalOpen(modalId, open) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.classList.toggle("hidden", !open);
  modal.classList.toggle("flex", open);
}

function switchCoberturaTab(tab) {
  const target =
    tab === "recorrencia" ? "recorrencia" : tab === "rotas" ? "rotas" : "mapa";
  state.activeTab = target;

  document.getElementById("viewMapaCobertura")?.classList.toggle("hidden", target !== "mapa");
  document.getElementById("viewRotasCobertura")?.classList.toggle("hidden", target !== "rotas");
  document.getElementById("viewRecorrenciaAnual")?.classList.toggle("hidden", target !== "recorrencia");

  document.getElementById("btnAsideMapaCobertura")?.classList.toggle("nav-link-active", target === "mapa");
  document.getElementById("btnAsideRotas")?.classList.toggle("nav-link-active", target === "rotas");
  document.getElementById("btnAsideRecorrenciaAnual")?.classList.toggle("nav-link-active", target === "recorrencia");

  const btnToggleCards = document.getElementById("btnToggleCardsCobertura");
  if (btnToggleCards) {
    btnToggleCards.classList.toggle("lg:flex", target === "mapa");
  }

  if (target === "mapa" && state.map) {
    state.map.resize();
    setTimeout(() => state.map?.resize(), 60);
  } else if (target === "rotas") {
    carregarMunicipiosIbgeRotas();
    renderizarViewRotas();
  }
  window.alternarAside(false);
}

/* ============================================================================
 * INDEXEDDB CACHE PARA MALHAS DE BAIRROS OSM
 * ========================================================================== */

function openGeoIdb() {
  return new Promise((resolve) => {
    if (!window.indexedDB) return resolve(null);
    const timer = setTimeout(() => resolve(null), 700);
    try {
      const req = window.indexedDB.open("yase_cobertura_geo_db", 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("geojson")) {
          req.result.createObjectStore("geojson");
        }
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        resolve(req.result);
      };
      req.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      req.onblocked = () => {
        clearTimeout(timer);
        resolve(null);
      };
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

async function readGeoIdb(key) {
  const db = await openGeoIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 700);
    try {
      const tx = db.transaction("geojson", "readonly");
      const req = tx.objectStore("geojson").get(key);
      req.onsuccess = () => {
        clearTimeout(timer);
        resolve(req.result || null);
      };
      req.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

async function writeGeoIdb(key, value) {
  const db = await openGeoIdb();
  if (!db) return;
  try {
    const tx = db.transaction("geojson", "readwrite");
    tx.objectStore("geojson").put(value, key);
  } catch {
    // ignore quota
  }
}

/* ============================================================================
 * GEOMETRIA & OVERPASS (POLÍGONOS OFICIAIS + PONTOS DE BAIRRO OSM)
 * ========================================================================== */

function getEstadoUF(feature) {
  const p = feature?.properties || {};
  const sigla = String(p.sigla || p.SIGLA || p.uf || p.UF || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(sigla)) return sigla;
  const nome = normalizarTextoBasico(p.name || p.nome || p.NAME || p.Estado || "");
  return BRAZIL_STATE_NAME_TO_UF[nome] || "";
}

function stitchOverpassWays(wayGeoms) {
  const segments = (wayGeoms || [])
    .map((g) => (Array.isArray(g) ? g.map((pt) => [Number(pt.lon), Number(pt.lat)]) : []))
    .filter((seg) => seg.length >= 2);
  if (!segments.length) return [];

  const samePt = (a, b) => Math.abs(a[0] - b[0]) < 1e-5 && Math.abs(a[1] - b[1]) < 1e-5;
  const closedRings = [];
  const remaining = segments.slice();

  while (remaining.length) {
    let ring = remaining.shift().slice();
    let changed = true;
    while (changed && !samePt(ring[0], ring[ring.length - 1])) {
      changed = false;
      const tail = ring[ring.length - 1];
      const head = ring[0];
      for (let i = 0; i < remaining.length; i += 1) {
        const seg = remaining[i];
        const sStart = seg[0];
        const sEnd = seg[seg.length - 1];
        if (samePt(tail, sStart)) {
          ring = ring.concat(seg.slice(1));
          remaining.splice(i, 1);
          changed = true;
          break;
        }
        if (samePt(tail, sEnd)) {
          ring = ring.concat(seg.slice(0, -1).reverse());
          remaining.splice(i, 1);
          changed = true;
          break;
        }
        if (samePt(head, sEnd)) {
          ring = seg.slice(0, -1).concat(ring);
          remaining.splice(i, 1);
          changed = true;
          break;
        }
        if (samePt(head, sStart)) {
          ring = seg.slice(1).reverse().concat(ring);
          remaining.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    if (ring.length >= 4) {
      if (!samePt(ring[0], ring[ring.length - 1])) {
        ring.push([ring[0][0], ring[0][1]]);
      }
      closedRings.push(ring);
    }
  }
  return closedRings;
}

function parseOverpassBairrosJson(json, fallbackNodes = [], cityRecords = [], anchorCenter = null) {
  const elements = Array.isArray(json?.elements) ? json.elements : [];
  const osmNodes = [];
  const osmPolygons = [];
  const seenPolySlugs = new Set();
  const streetPoints = [];
  const inUrbanRadius = (lat, lng) => {
    if (!anchorCenter) return true;
    return Math.hypot(Number(lng) - anchorCenter.lng, Number(lat) - anchorCenter.lat) <= 0.105;
  };

  for (const el of elements) {
    const tags = el?.tags || {};
    if (el.type === "node" && tags.place) {
      const name = String(tags.name || "").trim();
      const slug = normalizarSlugBairro(name);
      const lat = Number(el.lat);
      const lng = Number(el.lon);
      if (name && slug && Number.isFinite(lat) && Number.isFinite(lng) && inUrbanRadius(lat, lng)) {
        osmNodes.push({ name, slug, lat, lng });
      }
      continue;
    }

    // Polígonos oficiais de bairros (admin_level=9/10 ou place=suburb|neighbourhood|quarter)
    const ehBairroPoly =
      (tags.boundary === "administrative" && (tags.admin_level === "9" || tags.admin_level === "10")) ||
      /^(suburb|neighbourhood|quarter)$/i.test(String(tags.place || ""));
    if (ehBairroPoly && (el.type === "way" || el.type === "relation")) {
      const name = String(tags.name || "").trim();
      const slug = normalizarSlugBairro(name);
      const rawGeoms =
        el.type === "way" && Array.isArray(el.geometry)
          ? [el.geometry]
          : el.type === "relation" && Array.isArray(el.members)
            ? el.members
                .filter((m) => m?.type === "way" && m.role !== "inner" && Array.isArray(m.geometry))
                .map((m) => m.geometry)
            : [];
      const rings = stitchOverpassWays(rawGeoms);
      if (rings.length && name && slug && !seenPolySlugs.has(slug)) {
        const geometry =
          rings.length === 1
            ? { type: "Polygon", coordinates: [rings[0]] }
            : { type: "MultiPolygon", coordinates: rings.map((r) => [r]) };
        const bbox = getGeometryBbox(geometry);
        if (
          bbox &&
          bbox.maxX - bbox.minX <= 0.11 &&
          bbox.maxY - bbox.minY <= 0.11 &&
          inUrbanRadius(bbox.cy, bbox.cx)
        ) {
          seenPolySlugs.add(slug);
          osmPolygons.push({
            name,
            slug,
            geometry,
            bbox,
            sourceType: "osm_admin_polygon",
          });
          osmNodes.push({ name, slug, lat: bbox.cy, lng: bbox.cx });
          for (const r of rings) {
            streetPoints.push(...sampleUrbanPointsFromRing(r, 0.0022));
          }
          continue;
        }
      }
    }

    // Zonas urbanas consolidadas (residencial, comercial, industrial, aeroporto)
    const ehLanduseUrbano =
      /^(residential|commercial|industrial|retail|institutional|education)$/i.test(String(tags.landuse || "")) ||
      tags.aeroway === "aerodrome";
    if (ehLanduseUrbano && el.type === "way") {
      if (Array.isArray(el.geometry) && el.geometry.length >= 3) {
        const ring = el.geometry.map((pt) => [Number(pt.lon), Number(pt.lat)]);
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
        const bb = getGeometryBbox({ type: "Polygon", coordinates: [ring] });
        if (bb && bb.maxX - bb.minX <= 0.08 && bb.maxY - bb.minY <= 0.08 && inUrbanRadius(bb.cy, bb.cx)) {
          streetPoints.push(...sampleUrbanPointsFromRing(ring, 0.0022));
        }
      } else if (el.center) {
        const lat = Number(el.center.lat);
        const lng = Number(el.center.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng) && inUrbanRadius(lat, lng)) {
          streetPoints.push({ lat, lng });
        }
      }
      continue;
    }

    if (el.type === "way" && tags.highway && el.center) {
      const lat = Number(el.center.lat);
      const lng = Number(el.center.lon);
      if (Number.isFinite(lat) && Number.isFinite(lng) && inUrbanRadius(lat, lng)) {
        streetPoints.push({ lat, lng });
      }
    }
  }

  const clientPts = (cityRecords || [])
    .filter((r) => {
      const lat = Number(r.latitude);
      const lng = Number(r.longitude);
      return r.latitude != null && r.longitude != null && Number.isFinite(lat) && Number.isFinite(lng) && inUrbanRadius(lat, lng);
    })
    .map((r) => ({ lat: Number(r.latitude), lng: Number(r.longitude) }));

  const sitesBase = (fallbackNodes || [])
    .filter((n) => inUrbanRadius(n.lat, n.lng))
    .map((n) => ({ ...n }));

  // O perímetro urbano nasce da união dos bairros oficiais, landuse urbano e vias residenciais
  const contour = buildConcaveUrbanContourFromPoints([
    ...streetPoints,
    ...clientPts,
    ...sitesBase,
  ]);

  if (osmPolygons.length >= 4) {
    return { cells: osmPolygons, contour };
  }

  const seenFallback = new Set(sitesBase.map((s) => normalizarSlugBairro(s.name)));
  for (const s of sitesBase) {
    const matchOsm = osmNodes.find((o) => o.slug === normalizarSlugBairro(s.name));
    if (matchOsm) {
      s.lat = matchOsm.lat;
      s.lng = matchOsm.lng;
    }
  }
  for (const o of osmNodes) {
    if (contour && !pointInGeometry(o.lng, o.lat, contour)) continue;
    if (!seenFallback.has(o.slug)) {
      seenFallback.add(o.slug);
      sitesBase.push(o);
    }
  }

  const cells = sitesBase.length >= 2 ? buildUrbanBairroCellsFromOsmNodes(sitesBase, contour) : [];
  return { cells, contour };
}

async function geocodeLocation(query) {
  const key = normalizarTextoBasico(query);
  if (!key) return null;
  if (state.geocodeCache[key]) return state.geocodeCache[key];

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const rows = await res.json();
    if (Array.isArray(rows) && rows[0]?.lat && rows[0]?.lon) {
      const coords = { lat: Number(rows[0].lat), lng: Number(rows[0].lon) };
      state.geocodeCache[key] = coords;
      saveJsonCache(GEOCODE_CACHE_KEY, state.geocodeCache);
      return coords;
    }
  } catch {
    // falha silenciosa
  }
  return null;
}

async function carregarBairrosOsmCidade(cityObj, attendedNodes = [], cityRecords = []) {
  if (!cityObj?.munKey) return [];
  const code = cityObj.munKey;
  if (
    (Array.isArray(state.cityBairrosOsmCache[code]) && state.cityBairrosOsmCache[code].length > 0) ||
    (state.cityBairrosOsmDone[code] && state.cityContourCache[code])
  ) {
    return state.cityBairrosOsmCache[code] || [];
  }
  if (state.cityBairrosPromises[code]) {
    return state.cityBairrosPromises[code];
  }

  const task = (async () => {
    const idbKey = `bairros_osm_v12_${code}`;
    const cached = await readGeoIdb(idbKey);
    if (cached?.cells?.length > 0 || cached?.contour) {
      if (cached.cells?.length > 0) state.cityBairrosOsmCache[code] = cached.cells;
      if (cached.contour) {
        state.cityContourCache[code] = cached.contour;
        const bb = getGeometryBbox(cached.contour);
        if (bb) state.cityCenterCache[code] = { lat: bb.cy, lng: bb.cx };
      }
      state.cityBairrosOsmDone[code] = true;
      return cached.cells || [];
    }

    // Ancora a busca sempre no centro oficial da cidade para evitar que pontos com coordenadas erradas ampliem o bbox
    let anchorCenter = state.cityCenterCache[code] || cityObj.center || null;
    if (!anchorCenter && cityObj?.municipio) {
      anchorCenter = await geocodeLocation(`${cityObj.municipio}, ${cityObj.uf}, Brasil`);
      if (anchorCenter) {
        state.cityCenterCache[code] = anchorCenter;
        cityObj.center = anchorCenter;
      }
    }

    const urbanNodes = (attendedNodes || []).filter(
      (n) => !anchorCenter || Math.hypot(n.lng - anchorCenter.lng, n.lat - anchorCenter.lat) <= 0.105,
    );

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const n of urbanNodes) {
      if (n.lat < minLat) minLat = n.lat;
      if (n.lat > maxLat) maxLat = n.lat;
      if (n.lng < minLng) minLng = n.lng;
      if (n.lng > maxLng) maxLng = n.lng;
    }

    if (anchorCenter) {
      minLat = Math.min(minLat, anchorCenter.lat - 0.068);
      maxLat = Math.max(maxLat, anchorCenter.lat + 0.068);
      minLng = Math.min(minLng, anchorCenter.lng - 0.078);
      maxLng = Math.max(maxLng, anchorCenter.lng + 0.078);
    }
    if (!Number.isFinite(minLat)) {
      state.cityBairrosOsmDone[code] = true;
      return [];
    }

    const pad = 0.012;
    const south = (minLat - pad).toFixed(5);
    const north = (maxLat + pad).toFixed(5);
    const west = (minLng - pad).toFixed(5);
    const east = (maxLng + pad).toFixed(5);

    const endpoints = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
    ];

    const execOverpass = async (queryStr, timeoutMs = 15000) => {
      for (const ep of endpoints) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const res = await fetch(ep, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
            body: `data=${encodeURIComponent(queryStr)}`,
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (!res.ok) continue;
          const json = await res.json();
          if (json?.remark && /timed out|error/i.test(String(json.remark))) continue;
          if (Array.isArray(json?.elements) && json.elements.length > 0) {
            return json.elements;
          }
        } catch {
          clearTimeout(timer);
        }
      }
      return [];
    };

    // Etapa 1: limites oficiais de bairros (admin_level=9/10 e place=suburb/neighbourhood) com geometria real
    const queryPoligonosBairros = `[out:json][timeout:14];(node["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});relation["boundary"="administrative"]["admin_level"~"9|10"](${south},${west},${north},${east});way["boundary"="administrative"]["admin_level"~"9|10"](${south},${west},${north},${east});relation["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});way["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east}););out geom;`;
    const mergedElements = await execOverpass(queryPoligonosBairros, 14000);
    let parsed = parseOverpassBairrosJson({ elements: mergedElements }, urbanNodes, cityRecords, anchorCenter);

    // Etapa 2: se faltarem polígonos oficiais completos ou contorno contínuo, complementa com landuse urbano + vias residenciais (amostragem rápida)
    if (!parsed.contour || !parsed.cells?.length || parsed.cells[0]?.sourceType !== "osm_admin_polygon") {
      const queryUrbana = `[out:json][timeout:16];(node["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});way["landuse"~"residential|commercial|industrial|retail|institutional|education"](${south},${west},${north},${east});way["aeroway"="aerodrome"](${south},${west},${north},${east});way["highway"~"residential|living_street"](${south},${west},${north},${east}););out qt center 3500;`;
      const extraElements = await execOverpass(queryUrbana, 16000);
      if (extraElements.length > 0) {
        const prevBest = parsed;
        parsed = parseOverpassBairrosJson(
          { elements: [...mergedElements, ...extraElements] },
          urbanNodes,
          cityRecords,
          anchorCenter,
        );
        if (!parsed.contour && prevBest.contour) parsed.contour = prevBest.contour;
        if (!parsed.cells?.length && prevBest.cells?.length) parsed.cells = prevBest.cells;
      }
    }

    state.cityBairrosOsmDone[code] = true;
    if (!parsed.contour && cityObj?.municipio) {
      try {
        const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=5&polygon_geojson=1&countrycodes=br&q=${encodeURIComponent(`${cityObj.municipio}, ${cityObj.uf}, Brasil`)}`;
        const nomRes = await fetch(nomUrl, { headers: { Accept: "application/json" } });
        if (nomRes.ok) {
          const nomRows = await nomRes.json();
          const rowComPoly = (Array.isArray(nomRows) ? nomRows : []).find(
            (r) => r?.geojson && (r.geojson.type === "Polygon" || r.geojson.type === "MultiPolygon"),
          );
          const poly = rowComPoly?.geojson;
          const refRow = rowComPoly || nomRows?.[0];
          if (!cityObj.center && refRow?.lat && refRow?.lon) {
            cityObj.center = { lat: Number(refRow.lat), lng: Number(refRow.lon) };
          }
          if (poly) {
            const bb = getGeometryBbox(poly);
            const spanLng = bb ? bb.maxX - bb.minX : 0;
            const spanLat = bb ? bb.maxY - bb.minY : 0;
            // Evita polígono administrativo rural gigante (fazendas); usa perímetro urbano compacto
            if (bb && (spanLng > 0.11 || spanLat > 0.11)) {
              const centerRef = anchorCenter || cityObj.center || { lat: bb.cy, lng: bb.cx };
              parsed.contour = buildUrbanFallbackPolygon(centerRef.lat, centerRef.lng, 0.040);
            } else {
              parsed.contour = poly;
            }
          }
        }
      } catch {
        // fallback silencioso
      }
    }
    if (!parsed.contour && (anchorCenter || cityObj?.center)) {
      const centerRef = anchorCenter || cityObj.center;
      parsed.contour = buildUrbanFallbackPolygon(centerRef.lat, centerRef.lng, 0.040);
    }

    if (parsed.cells.length > 0 || parsed.contour) {
      if (parsed.cells.length > 0) state.cityBairrosOsmCache[code] = parsed.cells;
      if (parsed.contour) {
        state.cityContourCache[code] = parsed.contour;
        const bb = getGeometryBbox(parsed.contour);
        if (bb) state.cityCenterCache[code] = { lat: bb.cy, lng: bb.cx };
      }
      writeGeoIdb(idbKey, parsed);
      renderizarMapaCalorAutomatico({ fit: state.selectedMunicipio === code });
    } else {
      renderizarMapaCalorAutomatico({ fit: state.selectedMunicipio === code });
    }
    return parsed.cells;
  })();

  state.cityBairrosPromises[code] = task;
  try {
    return await task;
  } finally {
    delete state.cityBairrosPromises[code];
  }
}

/* ============================================================================
 * CARREGAMENTO AUTOMÁTICO DOS REGISTROS REAIS DE CNPJ / CARGAS DA EMPRESA
 * ========================================================================== */

async function carregarRegistrosReaisEmpresa() {
  if (!state.sb || !state.empresaId) {
    state.registrosReaisEmpresa = [];
    state.cargasFinalizadasCompletas = [];
    return [];
  }

  const cargasRows = [];
  const clientesRows = [];

  const paginarTabela = async (tableName, cols, destino, isCargas = false) => {
    const pageSize = 1000;
    let offset = 0;
    while (true) {
      let query = state.sb
        .from(tableName)
        .select(cols)
        .eq("empresa_id", state.empresaId)
        .range(offset, offset + pageSize - 1);

      if (isCargas) {
        query = query.in("status", [
          "concluido",
          "concluído",
          "Concluido",
          "Concluído",
          "CONCLUIDO",
          "CONCLUÍDO",
          "finalizado",
          "finalizada",
          "FINALIZADO",
          "FINALIZADA",
        ]);
      }

      const { data, error } = await query;
      if (error) break;
      const rows = data || [];
      destino.push(...rows);
      if (rows.length < pageSize || destino.length >= 15000) break;
      offset += pageSize;
    }
  };

  await Promise.all([
    paginarTabela(
      "cargas_demandas",
      "id, cliente_id, cliente, cliente_cnpj, endereco_fiscal, bairro, cidade, uf, latitude, longitude, status, data_conclusao_oficina",
      cargasRows,
      true,
    ),
    paginarTabela(
      "clientes",
      "id, razao_social, nome_fantasia, cpf_cnpj, endereco, logradouro, numero, bairro, cidade, uf, latitude, longitude, ativo",
      clientesRows,
      false,
    ),
  ]);

  // Índices de clientes usados exclusivamente para enriquecer cargas finalizadas sem endereço/CNPJ completo
  const clientesById = new Map();
  const clientesByCnpj = new Map();
  const clientesByNome = new Map();
  for (const cli of clientesRows) {
    if (cli.ativo === false) continue;
    if (cli.id) clientesById.set(String(cli.id), cli);
    const cliCnpj = sanitizeCnpjDigits(cli.cpf_cnpj);
    if (cliCnpj.length === 14 && !clientesByCnpj.has(cliCnpj)) {
      clientesByCnpj.set(cliCnpj, cli);
    }
    for (const nomeCand of [cli.nome_fantasia, cli.razao_social]) {
      const slug = normalizarTextoBasico(nomeCand);
      if (slug && !clientesByNome.has(slug)) clientesByNome.set(slug, cli);
    }
  }

  const validBrCoord = (latVal, lngVal) => {
    if (latVal == null || lngVal == null) return { lat: null, lng: null };
    const la = Number(latVal);
    const lo = Number(lngVal);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -35 || la > 6 || lo < -75 || lo > -30) {
      return { lat: null, lng: null };
    }
    return { lat: la, lng: lo };
  };

  // O mapa de calor é alimentado exclusivamente por demandas finalizadas (coluna Finalizados de Cargas)
  const registrosBrutos = [];
  const seenCargaIds = new Set();
  for (const r of cargasRows) {
    const stNorm = normalizarTextoBasico(r.status);
    if (!stNorm.startsWith("concluid") && !stNorm.startsWith("finaliz")) continue;

    const rawCnpj = sanitizeCnpjDigits(r.cliente_cnpj);
    const nomeSlug = normalizarTextoBasico(r.cliente);
    const cliMatch =
      (r.cliente_id && clientesById.get(String(r.cliente_id))) ||
      (rawCnpj.length === 14 && clientesByCnpj.get(rawCnpj)) ||
      (nomeSlug && clientesByNome.get(nomeSlug)) ||
      null;

    const endCli = cliMatch
      ? String(cliMatch.endereco || [cliMatch.logradouro, cliMatch.numero].filter(Boolean).join(", ") || "").trim()
      : "";
    const cnpjFinal = r.cliente_cnpj || cliMatch?.cpf_cnpj || "";
    const rawCoords = validBrCoord(r.latitude, r.longitude);
    const cliCoords = validBrCoord(cliMatch?.latitude, cliMatch?.longitude);
    const latFinal = rawCoords.lat ?? cliCoords.lat;
    const lngFinal = rawCoords.lng ?? cliCoords.lng;

    const reg = {
      id: r.id,
      cnpj: cnpjFinal,
      cliente: r.cliente || cliMatch?.nome_fantasia || cliMatch?.razao_social || "Cliente",
      endereco: String(r.endereco_fiscal || endCli || "").trim(),
      bairro: r.bairro || cliMatch?.bairro || "",
      cidade: r.cidade || cliMatch?.cidade || "",
      uf: r.uf || cliMatch?.uf || state.fiscal?.uf || "",
      latitude: latFinal,
      longitude: lngFinal,
      data_conclusao: r.data_conclusao_oficina || null,
    };
    if (r.id) seenCargaIds.add(String(r.id));
    registrosBrutos.push(reg);
  }

  // Complementa com cargas finalizadas vindas da RPC caso alguma não tenha sido retornada na paginação
  for (const c of state.cargasFinalizadas || []) {
    if (c.id && seenCargaIds.has(String(c.id))) continue;
    if (!c.cidade && !c.cnpj) continue;
    const cCoords = validBrCoord(c.latitude, c.longitude);
    registrosBrutos.push({
      id: c.id,
      cnpj: c.cnpj,
      cliente: c.cliente,
      bairro: c.bairro,
      cidade: c.cidade,
      uf: c.uf || state.fiscal?.uf || "",
      latitude: cCoords.lat,
      longitude: cCoords.lng,
    });
  }

  state.cargasFinalizadasCompletas = registrosBrutos;
  state.registrosReaisEmpresa = registrosBrutos;
  atualizarRankingCidadesAutomatico();
  return registrosBrutos;
}

function atualizarRankingCidadesAutomatico() {
  // Rankeia cidades estritamente a partir das cargas finalizadas (nunca de clientes não faturados)
  const ranked = detectTopServedCitiesFromRecords(
    state.registrosReaisEmpresa || [],
    state.fiscal?.uf || "",
  );

  state.cidadesAtendidas = ranked;
  state.topServedCity = ranked[0] || (state.fiscal?.cidade
    ? {
        munKey: `${normalizarSlugBairro(state.fiscal.cidade)}|${String(state.fiscal.uf || "").toUpperCase()}`,
        munSlug: normalizarSlugBairro(state.fiscal.cidade),
        municipio: state.fiscal.cidade,
        uf: String(state.fiscal.uf || "").toUpperCase(),
        cnpjCount: 0,
        bairrosCount: 0,
        totalScore: 0,
        center: null,
      }
    : null);
}

/* ============================================================================
 * INICIALIZAÇÃO DO MAPA VETORIAL (RUAS E NOMES NÍTIDOS POR CIMA DO VERDE)
 * ========================================================================== */

async function carregarEstiloMapaVetorialOuFallback() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch("https://tiles.openfreemap.org/styles/liberty", {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const styleJson = await res.json();
      if (styleJson && Array.isArray(styleJson.layers)) {
        // Reforça opacidade de matas, vegetação e parques para nunca serem tingidos pelo mapa de calor
        styleJson.layers = styleJson.layers.map((layer) => {
          const lid = String(layer?.id || "").toLowerCase();
          if (
            layer?.type === "fill" &&
            (lid.includes("wood") || lid.includes("forest") || lid.includes("grass") || lid === "park" || lid.includes("wetland"))
          ) {
            return {
              ...layer,
              paint: {
                ...(layer.paint || {}),
                "fill-opacity": lid.includes("wood") || lid === "park" ? 0.94 : 0.88,
              },
            };
          }
          if (layer?.type === "fill" && lid.includes("landuse_residential")) {
            return {
              ...layer,
              maxzoom: 16,
              paint: {
                ...(layer.paint || {}),
                "fill-opacity": 0.08,
              },
            };
          }
          // Deixa as ruas com cores naturais (branco/off-white para ruas locais e pêssego/coral suave só nas rodovias)
          if (
            layer?.type === "line" &&
            !lid.includes("rail") &&
            (lid.includes("road") || lid.includes("bridge") || lid.includes("tunnel") || lid.includes("highway"))
          ) {
            const isCasing = lid.includes("casing");
            const isTrunkOrMotorway = lid.includes("motorway") || lid.includes("trunk");
            const isPrimary = lid.includes("primary");
            const isSecondaryOrTertiary = lid.includes("secondary") || lid.includes("tertiary");

            if (isCasing) {
              return {
                ...layer,
                paint: {
                  ...(layer.paint || {}),
                  "line-color": isTrunkOrMotorway ? "#e08e79" : "#cbd5e1",
                },
              };
            }
            const naturalRoadColor = isTrunkOrMotorway
              ? "#f2998e"
              : isPrimary
                ? "#fef3c7"
                : isSecondaryOrTertiary
                  ? "#fafaf9"
                  : "#ffffff";
            return {
              ...layer,
              paint: {
                ...(layer.paint || {}),
                "line-color": naturalRoadColor,
              },
            };
          }
          return layer;
        });
        return { style: styleJson, isVector: true };
      }
    }
  } catch {
    clearTimeout(timer);
  }

  return {
    isVector: false,
    style: {
      version: 8,
      sources: {
        "world-osm": {
          type: "raster",
          tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
          tileSize: 256,
          attribution: "&copy; OpenStreetMap contributors",
        },
      },
      layers: [
        {
          id: "world-osm-layer",
          type: "raster",
          source: "world-osm",
        },
      ],
    },
  };
}

async function inicializarMapaEleicoes2D() {
  const el = document.getElementById("mapaCalorBairros");
  if (!el || !window.maplibregl || state.map || state.mapInitializing) return;
  state.mapInitializing = true;

  try {
    const { style: mapStyle, isVector } = await carregarEstiloMapaVetorialOuFallback();
    state.isVectorBaseMap = isVector;

    state.map = new window.maplibregl.Map({
      container: el,
      style: mapStyle,
      center: BRAZIL_CENTER,
      zoom: 3.7,
      pitch: 0,
      bearing: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      antialias: true,
      locale: {
        "AttributionControl.ToggleAttribution": "Alternar atribuições",
        "AttributionControl.MapFeedback": "Informar erro no mapa",
        "FullscreenControl.Enter": "Entrar em tela cheia",
        "FullscreenControl.Exit": "Sair da tela cheia",
        "GeolocateControl.FindMyLocation": "Encontrar minha localização",
        "GeolocateControl.LocationNotAvailable": "Localização indisponível",
        "LogoControl.Title": "Logotipo do MapLibre",
        "NavigationControl.ResetBearing": "Redefinir orientação para o norte",
        "NavigationControl.ZoomIn": "Aumentar zoom",
        "NavigationControl.ZoomOut": "Diminuir zoom",
      },
    });
  } finally {
    state.mapInitializing = false;
  }

  state.map.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), "top-right");

  state.map.on("load", async () => {
    state.mapLoaded = true;
    registrarIconeGoogleMapsPin();
    await carregarEstadosBrasilGeoJson();
    configurarCamadasMapaEleitoral();
    renderizarMapaCalorAutomatico({ fit: true });
  });
}

function registrarIconeGoogleMapsPin() {
  if (!state.map || state.map.hasImage("google-maps-red-pin")) return;
  const w = 48;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.ellipse(24, 58, 7, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(24, 57);
  ctx.bezierCurveTo(24, 57, 7, 36, 7, 22);
  ctx.arc(24, 22, 17, Math.PI, 0, false);
  ctx.bezierCurveTo(41, 36, 24, 57, 24, 57);
  ctx.closePath();
  ctx.fillStyle = "#EA4335";
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = "#B31412";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(24, 22, 6.2, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "#991B1B";
  ctx.stroke();
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, w, h);
  state.map.addImage(
    "google-maps-red-pin",
    { width: w, height: h, data: new Uint8Array(imgData.data.buffer) },
    { pixelRatio: 2 },
  );
}

async function carregarEstadosBrasilGeoJson() {
  if (state.statesGeoJson) return state.statesGeoJson;
  let geojson = null;

  try {
    const cached = localStorage.getItem(BRAZIL_STATES_CACHE_KEY);
    if (cached) geojson = JSON.parse(cached);
  } catch {
    geojson = null;
  }

  if (!geojson) {
    try {
      const res = await fetch(
        "https://raw.githubusercontent.com/codeforamerica/click_that_hood/master/public/data/brazil-states.geojson",
      );
      if (res.ok) {
        geojson = await res.json();
        try {
          localStorage.setItem(BRAZIL_STATES_CACHE_KEY, JSON.stringify(geojson));
        } catch {
          // ignore
        }
      }
    } catch {
      geojson = null;
    }
  }

  if (geojson?.features) {
    geojson.features = geojson.features.map((f, idx) => ({
      ...f,
      id: idx + 1,
      properties: { ...f.properties, uf: getEstadoUF(f) },
    }));
  }

  state.statesGeoJson = geojson;
  return geojson;
}

function configurarCamadasMapaEleitoral() {
  if (!state.map) return;

  // Posiciona nossa pintura ACIMA de background/landuse_residential e ABAIXO das ruas/rótulos,
  // e move explicitamente matas, parques, água e aeroporto para ficarem POR CIMA da pintura.
  const styleLayers = state.map.getStyle()?.layers || [];
  const roadOrSymbolLayer =
    styleLayers.find((l) => {
      const lid = String(l.id || "").toLowerCase();
      return (
        lid.includes("road") ||
        lid.includes("highway") ||
        lid.includes("street") ||
        lid.includes("bridge") ||
        lid.includes("tunnel") ||
        lid.includes("transportation")
      );
    }) || styleLayers.find((l) => l.type === "symbol");
  const beforeRoadId = roadOrSymbolLayer ? roadOrSymbolLayer.id : undefined;

  if (!state.map.getSource("cobertura-city-sectors")) {
    state.map.addSource("cobertura-city-sectors", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!state.map.getSource("cidade-urbana-contorno")) {
    state.map.addSource("cidade-urbana-contorno", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!state.map.getSource("enderecos-vendas")) {
    state.map.addSource("enderecos-vendas", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }

  if (!state.map.getLayer("cobertura-city-sectors-fill")) {
    state.map.addLayer(
      {
        id: "cobertura-city-sectors-fill",
        type: "fill",
        source: "cobertura-city-sectors",
        paint: {
          "fill-color": ["coalesce", ["get", "fillColor"], "#7e8cd1"],
          "fill-opacity": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            0.82,
            0.64,
          ],
        },
      },
      beforeRoadId,
    );

    state.map.addLayer(
      {
        id: "cobertura-city-sectors-line",
        type: "line",
        source: "cobertura-city-sectors",
        paint: {
          "line-color": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            "#1e293b",
            "rgba(255, 255, 255, 0.24)",
          ],
          "line-width": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            2.2,
            0.65,
          ],
          "line-opacity": 0.9,
        },
      },
      beforeRoadId,
    );

    // Contorno vermelho em volta apenas da mancha urbana da cidade (idêntico à referência)
    if (!state.map.getLayer("cidade-urbana-contorno-halo")) {
      state.map.addLayer(
        {
          id: "cidade-urbana-contorno-halo",
          type: "line",
          source: "cidade-urbana-contorno",
          paint: {
            "line-color": "#ffffff",
            "line-width": 4.2,
            "line-opacity": 0.85,
          },
        },
        beforeRoadId,
      );
      state.map.addLayer(
        {
          id: "cidade-urbana-contorno-line",
          type: "line",
          source: "cidade-urbana-contorno",
          paint: {
            "line-color": "#dc2626",
            "line-width": 2.6,
            "line-opacity": 0.96,
          },
        },
        beforeRoadId,
      );
    }

    // Garante que matas, parques, lagos, rios e aeroporto fiquem acima da pintura, mas abaixo das ruas e textos
    for (const l of styleLayers) {
      if (l?.type === "symbol") continue;
      const lid = String(l?.id || "").toLowerCase();
      if (
        lid.includes("wood") ||
        lid.includes("forest") ||
        lid.includes("grass") ||
        lid === "park" ||
        lid.startsWith("park_") ||
        lid.includes("wetland") ||
        lid.includes("water") ||
        lid.includes("aeroway")
      ) {
        try {
          state.map.moveLayer(l.id, beforeRoadId);
        } catch {
          // ignore
        }
      }
    }

    if (!state.hoverTooltip) {
      state.hoverTooltip = new window.maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 12,
      });
    }

    state.map.on("mousemove", "cobertura-city-sectors-fill", (e) => {
      if (!e.features?.length) return;
      state.map.getCanvas().style.cursor = "pointer";
      const feat = e.features[0];
      const fid = feat.id;
      if (state.hoveredBairroId !== null && state.hoveredBairroId !== fid) {
        state.map.setFeatureState({ source: "cobertura-city-sectors", id: state.hoveredBairroId }, { hover: false });
      }
      state.hoveredBairroId = fid;
      state.map.setFeatureState({ source: "cobertura-city-sectors", id: fid }, { hover: true });

      const p = feat.properties || {};
      const html = `
        <div style="min-width:190px;font-family:sans-serif;padding:2px 0">
          <p style="font-size:13px;font-weight:900;color:#ffffff;margin:0 0 2px">${esc(p.bairroNome || "Bairro")}</p>
          <p style="font-size:10px;color:#94a3b8;margin:0 0 5px">${esc(p.cidadeLabel || "")}</p>
          <div style="font-size:11px;line-height:1.55;color:#e2e8f0">
            <div>CNPJs atendidos: <strong style="color:#93c5fd">${esc(p.cnpjsCount ?? 0)}</strong></div>
            <div>Participação na cidade: <strong style="color:#bfdbfe">${esc(p.percentual ?? 0)}%</strong></div>
          </div>
        </div>
      `;
      state.hoverTooltip?.setLngLat(e.lngLat).setHTML(html).addTo(state.map);
    });

    state.map.on("mouseleave", "cobertura-city-sectors-fill", () => {
      state.map.getCanvas().style.cursor = "";
      if (state.hoveredBairroId !== null) {
        state.map.setFeatureState({ source: "cobertura-city-sectors", id: state.hoveredBairroId }, { hover: false });
        state.hoveredBairroId = null;
      }
      state.hoverTooltip?.remove();
    });
  }

  if (!state.isVectorBaseMap && !state.map.getLayer("cobertura-bairro-labels")) {
    state.map.addLayer({
      id: "cobertura-bairro-labels",
      type: "symbol",
      source: "cobertura-city-sectors",
      minzoom: 11.5,
      layout: {
        "text-field": ["get", "bairroNome"],
        "text-size": 10.5,
        "text-allow-overlap": false,
      },
      paint: {
        "text-color": "#0f172a",
        "text-halo-color": "#ffffff",
        "text-halo-width": 2.0,
      },
    });
  }

  if (!state.map.getLayer("enderecos-vendas-pins")) {
    registrarIconeGoogleMapsPin();
    state.map.addLayer({
      id: "enderecos-vendas-pins",
      type: "symbol",
      source: "enderecos-vendas",
      layout: {
        "icon-image": "google-maps-red-pin",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 3, 0.55, 10, 0.82, 14, 1.05],
        "icon-anchor": "bottom",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        visibility: state.enderecosAtivos ? "visible" : "none",
      },
    });

    state.map.on("mouseenter", "enderecos-vendas-pins", () => {
      state.map.getCanvas().style.cursor = "pointer";
    });
    state.map.on("mouseleave", "enderecos-vendas-pins", () => {
      state.map.getCanvas().style.cursor = "";
    });
  }

  if (!state.mapClickBound) {
    state.mapClickBound = true;
    state.map.on("click", (e) => {
      if (state.streetViewMode && e?.lngLat) {
        const svLat = Number(e.lngLat.lat).toFixed(6);
        const svLng = Number(e.lngLat.lng).toFixed(6);
        const svUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${svLat},${svLng}`;
        window.open(svUrl, "_blank", "noopener,noreferrer");
        mostrarToast(`Abrindo Street View em ${svLat}, ${svLng}...`, "info");
        return;
      }

      const candidateLayers = ["enderecos-vendas-pins", "cobertura-city-sectors-fill"].filter((id) =>
        Boolean(state.map.getLayer(id)),
      );
      if (!candidateLayers.length) return;
      const hits = state.map.queryRenderedFeatures(e.point, { layers: candidateLayers });
      if (!hits.length) return;

      const top = hits[0];
      const p = top.properties || {};
      const coords =
        top.layer.id === "enderecos-vendas-pins" && top.geometry?.coordinates
          ? { lat: Number(top.geometry.coordinates[1]), lng: Number(top.geometry.coordinates[0]) }
          : { lat: e.lngLat.lat, lng: e.lngLat.lng };
      const streetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`;

      const html =
        top.layer.id === "enderecos-vendas-pins"
          ? `
            <div style="min-width:225px;max-width:310px;font-family:sans-serif;padding:2px 0">
              <p style="font-size:13px;font-weight:900;color:#ffffff;margin:0 0 4px">${esc(p.empresaNome || "Empresa")}</p>
              <div style="font-size:11px;color:#cbd5e1">CNPJ: <strong style="color:#86EFAC">${esc(p.cnpjFmt || "-")}</strong></div>
              <div style="font-size:11px;color:#cbd5e1;margin-top:2px">Endereço: <strong style="color:#f8fafc">${esc(p.enderecoReal || p.bairro || "-")}</strong></div>
              <div style="font-size:11px;color:#94a3b8;margin-top:1px">${esc(p.bairro || "-")} • ${esc(p.cidadeUf || "")}</div>
              <a
                href="${streetViewUrl}"
                target="_blank"
                rel="noopener noreferrer"
                style="display:inline-flex;align-items:center;gap:6px;margin-top:8px;padding:6px 10px;border-radius:8px;background:#FACC15;color:#0f172a;font-size:11px;font-weight:900;text-decoration:none"
              >
                <i class="fa-solid fa-street-view"></i> Ver Rua (Street View)
              </a>
            </div>
          `
          : `
            <div style="min-width:205px;max-width:290px;font-family:sans-serif;padding:2px 0">
              <p style="font-size:13px;font-weight:900;color:#ffffff;margin:0 0 2px">${esc(p.bairroNome || "Bairro")}</p>
              <p style="font-size:10px;color:#94a3b8;margin:0 0 6px">${esc(p.cidadeLabel || "")}</p>
              <div style="font-size:12px;color:#e2e8f0">CNPJs atendidos: <strong style="color:#93c5fd">${esc(p.cnpjsCount ?? 0)}</strong></div>
              <div style="font-size:11px;color:#cbd5e1">Participação: <strong>${esc(p.percentual ?? 0)}%</strong></div>
            </div>
          `;

      new window.maplibregl.Popup({ offset: 12 }).setLngLat(e.lngLat).setHTML(html).addTo(state.map);
    });
  }
}

/* ============================================================================
 * RENDERIZAÇÃO AUTOMÁTICA POR CIDADE MAIS ATENDIDA & HEATMAP VERDE POR BAIRRO
 * ========================================================================== */

function getTargetCitiesForMap() {
  const cities = state.cidadesAtendidas || [];
  const merged = [];
  const seen = new Set();

  for (const c of cities) {
    if (!c?.munKey || seen.has(c.munKey)) continue;
    seen.add(c.munKey);
    merged.push(c);
  }
  for (const a of state.areasAtendimento || []) {
    if (a.ativo === false) continue;
    const slug = normalizarSlugBairro(a.municipio);
    const uf = String(a.uf || "").trim().toUpperCase();
    if (!slug) continue;
    const munKey = `${slug}|${uf}`;
    if (seen.has(munKey)) continue;
    seen.add(munKey);
    merged.push({
      munKey,
      munSlug: slug,
      municipio: a.municipio,
      uf,
      cnpjCount: 0,
      bairrosCount: 0,
      totalScore: 0,
      center: null,
    });
  }

  if (state.selectedMunicipio === "TODOS") {
    return merged.slice(0, 12);
  }
  const hit = merged.find((c) => c.munKey === state.selectedMunicipio);
  if (hit) return [hit];

  const [slug, uf] = state.selectedMunicipio.split("|");
  const cfg = getAllConfiguredMunicipalities().find(
    (m) => normalizarSlugBairro(m.municipio) === slug && (!uf || String(m.uf || "").toUpperCase() === uf),
  );
  if (cfg) {
    return [
      {
        munKey: state.selectedMunicipio,
        munSlug: slug,
        municipio: cfg.municipio,
        uf: String(cfg.uf || "").toUpperCase(),
        cnpjCount: 0,
        bairrosCount: 0,
        totalScore: 0,
        center: null,
      },
    ];
  }
  return merged.slice(0, 1);
}

function focarBairrosNoMapa(features, fallbackCenter = null) {
  if (!state.map || !state.mapLoaded) return;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const f of features || []) {
    const bb = getGeometryBbox(f.geometry);
    if (!bb) continue;
    if (bb.minX < minX) minX = bb.minX;
    if (bb.maxX > maxX) maxX = bb.maxX;
    if (bb.minY < minY) minY = bb.minY;
    if (bb.maxY > maxY) maxY = bb.maxY;
  }

  if (Number.isFinite(minX)) {
    state.map.fitBounds(
      [
        [minX, minY],
        [maxX, maxY],
      ],
      { padding: 55, maxZoom: 12.6, duration: 900 },
    );
  } else if (fallbackCenter) {
    state.map.flyTo({ center: [fallbackCenter.lng, fallbackCenter.lat], zoom: 11.8, duration: 900 });
  }
}

function atualizarLegendaDinamicaMapa(focusCity, resumo) {
  const legendCard = document.getElementById("mapaLegendaDinamica");
  if (legendCard) {
    legendCard.classList.toggle("hidden", state.mapViewMode === "rota_contorno");
  }

  const legend = buildGreenLegendModel(
    resumo?.maxCnpjsBairro || 0,
    resumo?.totalCnpjs || 0,
    resumo?.bairrosComVenda || 0,
    focusCity ? { municipio: focusCity.municipio, uf: focusCity.uf } : null,
  );

  const titEl = document.getElementById("legendaRotaTitulo");
  const fLiderEl = document.getElementById("legendaFaixaLider");
  const fForteEl = document.getElementById("legendaFaixaForte");
  const fMedioEl = document.getElementById("legendaFaixaMedio");
  const fBaixoEl = document.getElementById("legendaFaixaBaixo");
  const fMenorEl = document.getElementById("legendaFaixaMenor");
  const resEl = document.getElementById("legendaRotaResumo");

  if (titEl) titEl.textContent = focusCity ? `${focusCity.municipio} (${focusCity.uf})` : "Cobertura por Bairro";
  if (fLiderEl) fLiderEl.textContent = legend.faixas.lider;
  if (fForteEl) fForteEl.textContent = legend.faixas.forte;
  if (fMedioEl) fMedioEl.textContent = legend.faixas.medio;
  if (fBaixoEl) fBaixoEl.textContent = legend.faixas.baixo;
  if (fMenorEl) fMenorEl.textContent = legend.faixas.menor;
  if (resEl) {
    resEl.textContent = `${legend.totalCnpjs} CNPJ(s) • ${legend.bairrosComVenda} bairro(s) atendido(s)`;
  }
}

function renderizarMapaCalorAutomatico({ fit = false } = {}) {
  const targetCities = getTargetCitiesForMap();
  const focusCity = targetCities[0] || state.topServedCity || null;
  const searchFiltro = normalizarNomeBairro(document.getElementById("filtroBuscaBairro")?.value || "");

  const titMapa = document.getElementById("tituloMapaRotaAtiva");
  if (titMapa) {
    titMapa.textContent = focusCity
      ? `${focusCity.municipio}${focusCity.uf ? `/${focusCity.uf}` : ""}`
      : "Aguardando CNPJs";
  }

  const allFeatures = [];
  const focusFeatures = [];
  const focusContours = [];
  const contourFeatures = [];
  const allUniqueRecords = [];
  let totalCnpjsAll = 0;
  let bairrosComVendaAll = 0;
  let maxCnpjsAll = 0;
  let fidSeq = 1;
  let bairroLider = null;

  for (const city of targetCities) {
    const cityRoute = { municipio: city.municipio, uf: city.uf };
    const cityRecords = (state.registrosReaisEmpresa || []).filter((r) => recordMatchesRotaAtiva(r, cityRoute));
    const anchorCenter = state.cityCenterCache[city.munKey] || city.center || null;
    const rawAttended = buildAttendedBairroNodesFromRecords(cityRecords);
    const attendedNodes = rawAttended.filter(
      (n) => !anchorCenter || Math.hypot(n.lng - anchorCenter.lng, n.lat - anchorCenter.lat) <= 0.11,
    );

    // Malha urbana contornada pelas ruas reais (Overpass street grid) ou fallback imediato pelas coordenadas reais
    let meshBairros = state.cityBairrosOsmCache[city.munKey];
    let contourGeom = state.cityContourCache[city.munKey] || null;
    if (!Array.isArray(meshBairros) || !meshBairros.length) {
      carregarBairrosOsmCidade(city, attendedNodes, cityRecords);
      const clientPts = cityRecords
        .filter((r) => {
          const lat = Number(r.latitude);
          const lng = Number(r.longitude);
          if (r.latitude == null || r.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
          return !anchorCenter || Math.hypot(lng - anchorCenter.lng, lat - anchorCenter.lat) <= 0.11;
        })
        .map((r) => ({ lat: Number(r.latitude), lng: Number(r.longitude) }));
      contourGeom = contourGeom || buildConcaveUrbanContourFromPoints([...clientPts, ...attendedNodes]);
      meshBairros = buildUrbanBairroCellsFromOsmNodes(attendedNodes, contourGeom);
    }

    if (contourGeom) {
      const featContour = {
        type: "Feature",
        geometry: contourGeom,
        properties: { cidade: `${city.municipio}/${city.uf}` },
      };
      contourFeatures.push(featContour);
      if (focusCity && city.munKey === focusCity.munKey) {
        focusContours.push(featContour);
      }
    }

    const agg = aggregateCnpjsForRotaAtiva({
      records: cityRecords,
      rotaAtiva: cityRoute,
      bairrosOficiais: meshBairros,
    });

    totalCnpjsAll += agg.totalCnpjsRota;
    bairrosComVendaAll += agg.bairrosComVenda;
    if (agg.maxCnpjsBairro > maxCnpjsAll) maxCnpjsAll = agg.maxCnpjsBairro;
    allUniqueRecords.push(...agg.uniqueRecords);

    if (state.mapViewMode !== "rota_contorno") {
      for (const feat of agg.features) {
        const bNome = feat.properties?.bairroNome || "";
        if (
          searchFiltro &&
          !normalizarNomeBairro(bNome).includes(searchFiltro) &&
          !normalizarNomeBairro(city.municipio).includes(searchFiltro)
        ) {
          continue;
        }

        const cloned = {
          ...feat,
          id: fidSeq++,
          properties: {
            ...feat.properties,
            cidadeLabel: `${city.municipio}${city.uf ? `/${city.uf}` : ""}`,
          },
        };
        allFeatures.push(cloned);
        if (focusCity && city.munKey === focusCity.munKey) {
          focusFeatures.push(cloned);
        }

        const qtd = Number(feat.properties?.cnpjsCount || 0);
        if (qtd > 0 && (!bairroLider || qtd > bairroLider.qtd)) {
          bairroLider = { nome: bNome, cidade: city.municipio, qtd };
        }
      }
    }
  }

  state.ultimoResumoHeatmap = {
    totalCnpjs: totalCnpjsAll,
    bairrosComVenda: bairrosComVendaAll,
    maxCnpjsBairro: maxCnpjsAll,
    totalPoligonos: allFeatures.length,
    bairroLider,
    uniqueRecords: allUniqueRecords,
    features: allFeatures,
    focusFeatures,
    focusContours,
    focusCity,
  };

  if (state.map && state.mapLoaded) {
    state.map.getSource("cobertura-city-sectors")?.setData({
      type: "FeatureCollection",
      features: allFeatures,
    });
    state.map.getSource("cidade-urbana-contorno")?.setData({
      type: "FeatureCollection",
      features: contourFeatures,
    });

    const cachedFocusCenter = focusCity ? (focusCity.center || state.cityCenterCache[focusCity.munKey] || null) : null;
    if (fit || !state.initialAutoFitDone) {
      if (focusFeatures.length > 0) {
        state.initialAutoFitDone = true;
        focarBairrosNoMapa(focusFeatures, cachedFocusCenter);
      } else if (focusContours.length > 0) {
        state.initialAutoFitDone = true;
        focarBairrosNoMapa(focusContours, cachedFocusCenter);
      } else {
        const focusNodes = buildAttendedBairroNodesFromRecords(
          (state.registrosReaisEmpresa || []).filter((r) =>
            focusCity ? recordMatchesRotaAtiva(r, { municipio: focusCity.municipio, uf: focusCity.uf }) : false,
          ),
        );
        const nodeFeats = focusNodes.map((n) => ({
          geometry: { type: "Polygon", coordinates: [[[n.lng, n.lat], [n.lng, n.lat], [n.lng, n.lat], [n.lng, n.lat]]] },
        }));
        if (nodeFeats.length > 0 || cachedFocusCenter) {
          state.initialAutoFitDone = true;
          focarBairrosNoMapa(nodeFeats, cachedFocusCenter);
        } else if (fit && focusCity?.municipio) {
          const munTarget = focusCity.munKey;
          geocodeLocation(`${focusCity.municipio}, ${focusCity.uf}, Brasil`).then((c) => {
            if (!c) return;
            state.cityCenterCache[munTarget] = c;
            if (state.selectedMunicipio === munTarget || state.ultimoResumoHeatmap?.focusCity?.munKey === munTarget) {
              focarBairrosNoMapa([], c);
            }
          });
        }
      }
    }
  }

  atualizarLegendaDinamicaMapa(focusCity, state.ultimoResumoHeatmap);
  renderizarPinsEnderecosVendas(allUniqueRecords);
  renderizarKpis();

  const statusEl = document.getElementById("statusGeocodificacao");
  if (statusEl) {
    statusEl.textContent = focusCity
      ? state.mapViewMode === "rota_contorno"
        ? `Contorno da rota: ${focusCity.municipio}${focusCity.uf ? `/${focusCity.uf}` : ""} • Clique em "Cobertura de Vendas" no menu ao lado para ver o mapa pintado.`
        : totalCnpjsAll > 0
          ? `Foco principal: ${focusCity.municipio}${focusCity.uf ? `/${focusCity.uf}` : ""} • ${totalCnpjsAll} CNPJ(s) único(s) em ${bairrosComVendaAll} bairro(s) com vendas finalizadas.`
          : `Foco: ${focusCity.municipio}${focusCity.uf ? `/${focusCity.uf}` : ""} • Aguardando vendas finalizadas para pintar o mapa.`
      : "Aguardando demandas finalizadas em Cargas ou cidade selecionada em Rotas.";
  }
}

/* ============================================================================
 * PINOS DE ENDEREÇO (GOOGLE MAPS VERMELHO)
 * ========================================================================== */

function renderizarPinsEnderecosVendas(uniqueRecords = null) {
  if (!state.map || !state.mapLoaded) return;
  const src = state.map.getSource("enderecos-vendas");
  const hasLayer = Boolean(state.map.getLayer("enderecos-vendas-pins"));

  if (hasLayer) {
    state.map.setLayoutProperty(
      "enderecos-vendas-pins",
      "visibility",
      state.enderecosAtivos ? "visible" : "none",
    );
  }
  if (!src) return;
  if (!state.enderecosAtivos) {
    src.setData({ type: "FeatureCollection", features: [] });
    return;
  }

  const base = Array.isArray(uniqueRecords)
    ? uniqueRecords
    : state.ultimoResumoHeatmap?.uniqueRecords || [];
  const searchBairro = normalizarNomeBairro(document.getElementById("filtroBuscaBairro")?.value || "");
  const features = [];

  for (const item of base) {
    if (item.lat == null || item.lng == null) continue;
    if (
      searchBairro &&
      !normalizarNomeBairro(item.bairro).includes(searchBairro) &&
      !normalizarNomeBairro(item.cidade).includes(searchBairro)
    ) {
      continue;
    }

    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [item.lng, item.lat] },
      properties: {
        empresaNome: String(item.cliente || "Empresa atendida").trim(),
        cnpjFmt: formatCnpjDigits(item.cnpj14 || item.cnpj),
        enderecoReal: String(item.endereco || item.bairro || "-").trim(),
        bairro: String(item.bairro || "-").trim(),
        cidadeUf: [item.cidade, item.uf].filter(Boolean).join("/"),
      },
    });
  }

  src.setData({ type: "FeatureCollection", features });
}

function atualizarVisualBotaoAtivarEndereco() {
  const btn = document.getElementById("btnAtivarEnderecos");
  if (!btn) return;
  if (state.enderecosAtivos) {
    btn.className =
      "px-3 py-1.5 rounded-lg bg-rose-500 border border-rose-400 text-white text-[11px] font-black shadow-lg shadow-rose-500/25 hover:bg-rose-400 transition-all flex items-center gap-1.5";
    btn.innerHTML = '<i class="fa-solid fa-location-dot text-white"></i><span>Ativar Endereço (Ativo)</span>';
  } else {
    btn.className =
      "px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] font-black hover:bg-rose-500/25 transition-all flex items-center gap-1.5";
    btn.innerHTML = '<i class="fa-solid fa-location-dot text-[#ea4335]"></i><span>Ativar Endereço</span>';
  }
}

function alternarEnderecosVendasMapa() {
  state.enderecosAtivos = !state.enderecosAtivos;
  atualizarVisualBotaoAtivarEndereco();
  renderizarPinsEnderecosVendas();
  if (state.enderecosAtivos) {
    const qtd = (state.ultimoResumoHeatmap?.uniqueRecords || []).filter((r) => r.lat != null && r.lng != null).length;
    mostrarToast(`${qtd} endereço(s) reais exibidos no mapa!`);
  }
}

function alternarModoPegmanStreetView() {
  state.streetViewMode = !state.streetViewMode;
  const btn = document.getElementById("btnPegmanStreetView");
  const aviso = document.getElementById("avisoModoPegman");
  if (aviso) aviso.classList.toggle("hidden", !state.streetViewMode);
  if (btn) {
    btn.className = state.streetViewMode
      ? "absolute bottom-4 right-3 z-10 w-11 h-11 rounded-xl border-2 border-amber-400 bg-amber-400 text-slate-950 shadow-2xl ring-4 ring-amber-400/35 flex items-center justify-center transition-all"
      : "absolute bottom-4 right-3 z-10 w-11 h-11 rounded-xl border border-amber-500/50 bg-white/95 hover:bg-amber-50 text-amber-500 shadow-2xl flex items-center justify-center transition-all group";
  }
  if (state.map) {
    state.map.getCanvas().style.cursor = state.streetViewMode ? "crosshair" : "";
  }
  if (state.streetViewMode) {
    mostrarToast("Modo Bonequinho ativo! Clique em qualquer rua ou endereço para abrir o Street View.", "info");
  }
}

/* ============================================================================
 * INTEGRAÇÃO EDGE FUNCTION CNPJ MOBILE & RECEITA FEDERAL
 * ========================================================================== */

async function consultarReceitaPorCnpjDireto(cnpjDigits) {
  const providers = [
    async () => {
      const r = await fetch(`https://publica.cnpj.ws/cnpj/${cnpjDigits}`);
      if (!r.ok) throw new Error("cnpj.ws");
      const d = await r.json();
      const est = d?.estabelecimento || {};
      return {
        razaoSocial: String(d?.razao_social || "").trim(),
        nomeFantasia: String(est?.nome_fantasia || d?.razao_social || "").trim(),
        logradouro: [est.tipo_logradouro, est.logradouro].filter(Boolean).join(" ").trim(),
        numero: String(est.numero || "S/N").trim(),
        bairro: String(est.bairro || "").trim(),
        cidade: String(est.cidade?.nome || "").trim(),
        uf: String(est.estado?.sigla || "").trim().toUpperCase(),
        cep: String(est.cep || "").replace(/\D/g, ""),
      };
    },
    async () => {
      const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpjDigits}`);
      if (!r.ok) throw new Error("brasilapi");
      const d = await r.json();
      return {
        razaoSocial: String(d?.razao_social || "").trim(),
        nomeFantasia: String(d?.nome_fantasia || d?.razao_social || "").trim(),
        logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(" ").trim(),
        numero: String(d.numero || "S/N").trim(),
        bairro: String(d.bairro || "").trim(),
        cidade: String(d.municipio || "").trim(),
        uf: String(d.uf || "").trim().toUpperCase(),
        cep: String(d.cep || "").replace(/\D/g, ""),
      };
    },
    async () => {
      const r = await fetch(`https://minhareceita.org/${cnpjDigits}`);
      if (!r.ok) throw new Error("minhareceita");
      const d = await r.json();
      return {
        razaoSocial: String(d?.razao_social || "").trim(),
        nomeFantasia: String(d?.nome_fantasia || d?.razao_social || "").trim(),
        logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(" ").trim(),
        numero: String(d.numero || "S/N").trim(),
        bairro: String(d.bairro || "").trim(),
        cidade: String(d.municipio || "").trim(),
        uf: String(d.uf || "").trim().toUpperCase(),
        cep: String(d.cep || "").replace(/\D/g, ""),
      };
    },
  ];

  for (const fn of providers) {
    try {
      const res = await fn();
      if (res && (res.cidade || res.bairro || res.razaoSocial)) return res;
    } catch {
      // próximo
    }
  }
  return null;
}

async function processarCnpjParaCargaECliente(
  cnpjDigits,
  { idempotencyKey = null, cargaId = null, nomeFallback = "", bairroOverride = "", obsOverride = "", latitude = null, longitude = null } = {},
) {
  const token = (await state.sb.auth.getSession())?.data?.session?.access_token;
  const supabaseUrl = window.YaseSession?.SUPABASE_URL || "";
  const formattedCnpj = formatCnpjDigits(cnpjDigits);
  const idemKeyFinal = idempotencyKey || generateUuidV4();

  try {
    const edgeRes = await fetch(`${supabaseUrl}/functions/v1/processar-cnpj-mobile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "x-idempotency-key": idemKeyFinal,
      },
      body: JSON.stringify({
        idempotencyKey: idemKeyFinal,
        cargaId: cargaId || undefined,
        cnpj: cnpjDigits,
        latitude: latitude ?? undefined,
        longitude: longitude ?? undefined,
        bairro: bairroOverride || undefined,
        observacoes: obsOverride || undefined,
        vendedorNome: state.user?.nome_completo || "Cobertura",
      }),
    });
    if (edgeRes.ok) {
      const data = await edgeRes.json();
      return {
        cnpj: cnpjDigits,
        bairro: data?.cliente?.bairro || data?.receita?.bairro || "Centro",
        cidade: data?.cliente?.cidade || data?.receita?.cidade || "",
        uf: data?.cliente?.uf || data?.receita?.uf || "",
        nomeFantasia: data?.cliente?.nome_fantasia || data?.receita?.nome_fantasia || nomeFallback,
        latitude: data?.receita?.latitude ?? data?.cliente?.latitude ?? null,
        longitude: data?.receita?.longitude ?? data?.cliente?.longitude ?? null,
      };
    }
  } catch {
    // fallback direto
  }

  const receita = await consultarReceitaPorCnpjDireto(cnpjDigits);
  if (!receita) {
    if (cargaId) {
      await state.sb
        .from("cargas_demandas")
        .update({ status_geo: "ERRO_CNPJ", erro_geo: "Receita Federal indisponível ou CNPJ inválido." })
        .eq("id", cargaId)
        .eq("empresa_id", state.empresaId)
        .then(() => {})
        .catch(() => {});
    }
    throw new Error("Não foi possível consultar este CNPJ na Receita Federal.");
  }

  const bairroFinal = String(bairroOverride || receita.bairro || "Centro").trim();
  const cidadeFinal = String(receita.cidade || "").trim();
  const ufFinal = String(receita.uf || "").trim().toUpperCase();
  const enderecoComp = [receita.logradouro, receita.numero, bairroFinal].filter(Boolean).join(", ");
  const cidadeUfComp = [cidadeFinal, ufFinal].filter(Boolean).join("/");

  const geoRes =
    latitude !== null && longitude !== null
      ? { lat: Number(latitude), lng: Number(longitude) }
      : (await geocodeLocation([receita.logradouro, receita.numero, bairroFinal, cidadeFinal, ufFinal, "Brasil"].filter(Boolean).join(", "))) ||
        (await geocodeLocation([bairroFinal, cidadeFinal, ufFinal, "Brasil"].filter(Boolean).join(", "))) ||
        (await geocodeLocation([cidadeFinal, ufFinal, "Brasil"].filter(Boolean).join(", ")));

  const latFinal = geoRes?.lat ?? null;
  const lngFinal = geoRes?.lng ?? null;

  const { data: existentes } = await state.sb
    .from("clientes")
    .select("id")
    .eq("empresa_id", state.empresaId)
    .or(`cpf_cnpj.eq.${cnpjDigits},cpf_cnpj.eq.${formattedCnpj}`)
    .limit(1);

  const clientData = {
    razao_social: receita.razaoSocial || nomeFallback || "Cliente",
    nome_fantasia: receita.nomeFantasia || nomeFallback,
    cpf_cnpj: formattedCnpj,
    endereco: enderecoComp,
    logradouro: receita.logradouro,
    numero: receita.numero,
    bairro: bairroFinal,
    cidade: cidadeFinal,
    uf: ufFinal,
    cidade_uf: cidadeUfComp,
    cep: receita.cep,
    ultima_consulta_receita_em: new Date().toISOString(),
  };
  if (latFinal !== null && lngFinal !== null) {
    clientData.latitude = latFinal;
    clientData.longitude = lngFinal;
  }

  let clienteId = null;
  if (existentes?.[0]?.id) {
    clienteId = existentes[0].id;
    await state.sb.from("clientes").update(clientData).eq("id", clienteId).eq("empresa_id", state.empresaId);
  } else {
    const { data: inserted } = await state.sb
      .from("clientes")
      .insert([{ empresa_id: state.empresaId, ...clientData, origem_captura: "CARGAS_FINALIZADAS" }])
      .select("id")
      .single();
    clienteId = inserted?.id || null;
  }

  if (cargaId) {
    await state.sb
      .from("cargas_demandas")
      .update({
        cliente_id: clienteId || undefined,
        cliente_cnpj: formattedCnpj,
        endereco_fiscal: enderecoComp,
        bairro: bairroFinal,
        cidade: cidadeFinal,
        uf: ufFinal,
        cep: receita.cep || null,
        latitude: latFinal,
        longitude: lngFinal,
        status_geo: latFinal !== null ? "MAPEADO" : "ERRO_GEO",
        erro_geo: latFinal !== null ? null : "Geocodificação falhou no navegador.",
      })
      .eq("id", cargaId)
      .eq("empresa_id", state.empresaId)
      .then(() => {})
      .catch(() => {});
  }

  return {
    cnpj: cnpjDigits,
    bairro: bairroFinal,
    cidade: cidadeFinal,
    uf: ufFinal,
    nomeFantasia: receita.nomeFantasia || nomeFallback || formattedCnpj,
    latitude: latFinal,
    longitude: lngFinal,
  };
}

async function sincronizarCargasFinalizadasPorCnpj({ manual = false } = {}) {
  if (state.autoCnpjSyncRunning) return;

  const fonteFinalizadas =
    Array.isArray(state.cargasFinalizadasCompletas) && state.cargasFinalizadasCompletas.length
      ? state.cargasFinalizadasCompletas
      : state.cargasFinalizadas || [];

  const pendentesGeo = fonteFinalizadas.filter((c) => {
    const digits = sanitizeCnpjDigits(c.cnpj);
    const faltaGeo =
      !c.bairro ||
      normalizarTextoBasico(c.bairro).includes("nao informado") ||
      !c.cidade ||
      c.latitude == null ||
      c.longitude == null;
    return isValidCnpjStrict(digits) && faltaGeo && !state.cnpjsJaSincronizados.has(digits);
  });

  if (!pendentesGeo.length) {
    if (manual) {
      mostrarToast("Todos os serviços finalizados com CNPJ já estão mapeados!", "info");
    }
    return;
  }

  state.autoCnpjSyncRunning = true;
  if (manual) {
    mostrarToast(`Consultando ${pendentesGeo.length} CNPJ(s) reais de cargas finalizadas...`, "info");
  }

  let atualizados = 0;
  try {
    for (const carga of pendentesGeo.slice(0, 10)) {
      const digits = sanitizeCnpjDigits(carga.cnpj);
      state.cnpjsJaSincronizados.add(digits);
      try {
        await processarCnpjParaCargaECliente(digits, {
          cargaId: carga.id,
          nomeFallback: carga.cliente,
        });
        atualizados += 1;
      } catch {
        // segue preservando a carga
      }
      await new Promise((r) => setTimeout(r, 700));
    }

    if (atualizados > 0) {
      await carregarResumoCobertura({ skipAutoCnpjSync: true });
      mostrarToast(`${atualizados} endereço(s) atualizado(s) a partir de CNPJs reais!`);
    }
  } finally {
    state.autoCnpjSyncRunning = false;
  }
}

/* ============================================================================
 * CARREGAMENTO PRINCIPAL VIA RPC + KPIs & TERRITÓRIOS AUTOMÁTICOS
 * ========================================================================== */

function getAllConfiguredMunicipalities() {
  const seen = new Set();
  const list = [];
  const pushMun = (municipio, uf, extra = {}) => {
    const mun = String(municipio || "").trim();
    const u = String(uf || "").trim().toUpperCase();
    const slug = normalizarSlugBairro(mun);
    if (!slug) return;
    const key = `${slug}|${u}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ key, municipio: mun, uf: u, ...extra });
  };

  for (const c of state.cidadesAtendidas || []) {
    pushMun(c.municipio, c.uf, { cnpjCount: c.cnpjCount, isTop: true });
  }
  if (state.fiscal?.cidade) {
    pushMun(state.fiscal.cidade, state.fiscal.uf || "", { isFiscal: true });
  }
  for (const a of state.areasAtendimento || []) {
    if (a.ativo === false) continue;
    pushMun(a.municipio, a.uf, { isFiscal: false });
  }
  return list;
}

async function carregarResumoCobertura({ skipAutoCnpjSync = false } = {}) {
  if (!state.sb || !state.empresaId) return;

  const mes = Number(document.getElementById("selectRecorrenciaMes")?.value || new Date().getMonth() + 1);
  const ano = Number(document.getElementById("inputRecorrenciaAno")?.value || new Date().getFullYear());

  try {
    const { data, error } = await state.sb.rpc("get_cobertura_vendas_resumo", {
      p_mes: mes,
      p_ano: ano,
    });

    if (error) throw error;

    document.getElementById("avisoMigrationCobertura")?.classList.add("hidden");

    state.fiscal = data?.fiscal || {};
    state.areasAtendimento = Array.isArray(data?.areas_atendimento) ? data.areas_atendimento : [];
    state.bairrosHeatmap = Array.isArray(data?.bairros_heatmap) ? data.bairros_heatmap : [];
    state.cargasFinalizadas = Array.isArray(data?.cargas_finalizadas) ? data.cargas_finalizadas : [];
    state.vendidosMes = Array.isArray(data?.vendidos_mes) ? data.vendidos_mes : [];
    state.vencendoMes = Array.isArray(data?.vencendo_mes) ? data.vencendo_mes : [];

    await carregarRegistrosReaisEmpresa();
    renderizarTudo();
    renderizarMapaCalorAutomatico({ fit: !state.initialAutoFitDone });

    if (!skipAutoCnpjSync) {
      sincronizarCargasFinalizadasPorCnpj({ manual: false });
    }
  } catch (err) {
    console.error("Erro ao carregar resumo de cobertura:", err);
    const msg = String(err?.message || "").toLowerCase();
    if (
      err?.code === "42P01" ||
      err?.code === "PGRST202" ||
      msg.includes("could not find the function") ||
      (err?.code === "42883" && msg.includes("function"))
    ) {
      document.getElementById("avisoMigrationCobertura")?.classList.remove("hidden");
    }
    mostrarToast(`Falha ao carregar cobertura: ${err?.message || "Erro"}`, "erro");
  }
}

function renderizarTudo() {
  renderizarKpis();
  renderizarPillsMunicipios();
  renderizarTabelaRecorrencia();
  renderizarModalAreas();
  renderizarViewRotas();
}

function renderizarKpis() {
  const resumo = state.ultimoResumoHeatmap || {
    totalCnpjs: 0,
    bairrosComVenda: 0,
    totalPoligonos: 0,
    bairroLider: null,
    focusCity: state.topServedCity,
  };
  const focusCity = resumo.focusCity || state.topServedCity;
  const totalAtendidas = (state.cidadesAtendidas || []).length;

  const kpiFin = document.getElementById("kpiCargasFinalizadas");
  const kpiFinSub = document.getElementById("kpiCargasFinalizadasSub");
  if (kpiFin) kpiFin.textContent = String(resumo.totalCnpjs || 0);
  if (kpiFinSub) {
    const totalFin = Array.isArray(state.cargasFinalizadasCompletas) && state.cargasFinalizadasCompletas.length
      ? state.cargasFinalizadasCompletas.length
      : (state.cargasFinalizadas || []).length;
    kpiFinSub.textContent = focusCity
      ? `${totalFin} cargas finalizadas • Foco: ${focusCity.municipio}/${focusCity.uf}`
      : "Detectados automaticamente pelas cargas finalizadas";
  }

  const kpiBairros = document.getElementById("kpiBairrosMapeados");
  const kpiLider = document.getElementById("kpiBairroLider");
  if (kpiBairros) kpiBairros.textContent = String(resumo.bairrosComVenda || resumo.totalPoligonos || 0);
  if (kpiLider) {
    kpiLider.textContent = resumo.bairroLider
      ? `Líder: ${resumo.bairroLider.nome} (${resumo.bairroLider.qtd} CNPJs)`
      : "Aguardando bairros atendidos...";
  }

  const kpiMuns = document.getElementById("kpiMunicipiosCobertos");
  const kpiFiscal = document.getElementById("kpiMunicipioFiscal");
  if (kpiMuns) {
    kpiMuns.textContent = focusCity
      ? `${focusCity.municipio}${focusCity.uf ? `/${focusCity.uf}` : ""}`
      : "—";
  }
  if (kpiFiscal) {
    kpiFiscal.textContent = state.fiscal?.cidade
      ? `Sede fiscal: ${state.fiscal.cidade}/${state.fiscal.uf || ""} • ${Math.max(1, totalAtendidas)} cidade(s)`
      : `${totalAtendidas} município(s) atendido(s)`;
  }

  const modo = document.getElementById("selectRecorrenciaModo")?.value || "vendidos_mes";
  const clientesAgrupados = getFilteredRecorrenciaClientes();
  const totalExtintores = clientesAgrupados.reduce((acc, c) => acc + c.itens.length, 0);
  const kpiRec = document.getElementById("kpiRecorrenciaMes");
  const kpiRecSub = document.getElementById("kpiRecorrenciaSub");
  const mes = Number(document.getElementById("selectRecorrenciaMes")?.value || new Date().getMonth() + 1);
  const ano = Number(document.getElementById("inputRecorrenciaAno")?.value || new Date().getFullYear());
  if (kpiRec) kpiRec.textContent = String(clientesAgrupados.length);
  if (kpiRecSub) {
    kpiRecSub.textContent =
      modo === "vencendo_mes"
        ? `${totalExtintores} extintor(es) • Vence ${MESES_PT[mes - 1]}/${ano}`
        : `${totalExtintores} extintor(es) • Agendar p/ ${MESES_PT[mes - 1]}/${ano + 1}`;
  }
}

function renderizarPillsMunicipios() {
  const container = document.getElementById("pillsMunicipios");
  if (!container) return;

  const muns = getAllConfiguredMunicipalities().slice(0, 12);
  const btnTodosCls =
    state.selectedMunicipio === "TODOS"
      ? "bg-emerald-500 text-slate-950 font-black"
      : "bg-slate-900/70 text-slate-300 border border-white/10 hover:bg-white/10 font-bold";

  const pillsHtml = muns
    .map((m) => {
      const ativo = state.selectedMunicipio === m.key;
      const badgeQtd = m.cnpjCount > 0 ? ` <span class="opacity-75">(${m.cnpjCount})</span>` : "";
      return `
        <button
          type="button"
          data-mun-filter="${esc(m.key)}"
          class="px-3 py-1.5 rounded-xl text-xs transition-all flex items-center gap-1.5 ${
            ativo
              ? "bg-emerald-500 text-slate-950 font-black"
              : "bg-slate-900/70 text-slate-300 border border-white/10 hover:bg-white/10 font-bold"
          }"
        >
          <i class="fa-solid ${m.isFiscal ? "fa-building" : "fa-location-dot"} text-[10px]"></i>
          <span>${esc(m.municipio)}${m.uf ? `/${esc(m.uf)}` : ""}${badgeQtd}</span>
        </button>
      `;
    })
    .join("");

  container.innerHTML = `
    <button type="button" data-mun-filter="TODOS" class="px-3 py-1.5 rounded-xl text-xs transition-all ${btnTodosCls}">
      Todas as áreas
    </button>
    ${pillsHtml}
  `;
}

/* ============================================================================
 * RECORRÊNCIA ANUAL — CLIENTES DO MÊS + MODAL DE OS/EXTINTORES + WHATSAPP
 * ========================================================================== */

function formatarWhatsAppContato(rawPhone, message) {
  let digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = digits.replace(/^0+/, "");
  const encodedMsg = encodeURIComponent(message || "");
  if (digits.length >= 10) {
    const e164 = digits.startsWith("55") && digits.length >= 12 ? digits : `55${digits}`;
    const local = e164.slice(2);
    const display =
      local.length === 11
        ? local.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3")
        : local.length === 10
          ? local.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3")
          : local;
    return {
      hasPhone: true,
      display,
      href: `https://wa.me/${e164}?text=${encodedMsg}`,
    };
  }
  return {
    hasPhone: false,
    display: "",
    href: `https://wa.me/?text=${encodedMsg}`,
  };
}

function getFilteredRecorrenciaClientes() {
  const modo = document.getElementById("selectRecorrenciaModo")?.value || "vendidos_mes";
  const tipoFiltro = document.getElementById("selectRecorrenciaTipoFiltro")?.value || "TODOS";
  const busca = normalizarTextoBasico(document.getElementById("inputRecorrenciaBusca")?.value || "");
  const mes = Number(document.getElementById("selectRecorrenciaMes")?.value || new Date().getMonth() + 1);
  const ano = Number(document.getElementById("inputRecorrenciaAno")?.value || new Date().getFullYear());

  const base = modo === "vencendo_mes" ? state.vencendoMes : state.vendidosMes;
  const filtrada = (base || []).filter((it) => {
    if (tipoFiltro === "NOVO" && it.status_servico !== "NOVO") return false;
    if (tipoFiltro === "APROVADO" && !["APROVADO", "APR"].includes(it.status_servico)) return false;
    if (busca) {
      const hay = normalizarTextoBasico(`${it.cliente_nome} ${it.bairro} ${it.cidade} ${it.uf} ${it.vendedor} ${it.os_number}`);
      if (!hay.includes(busca)) return false;
    }
    return true;
  });

  const gruposMap = new Map();
  for (const it of filtrada) {
    const nomeCli = String(it.cliente_nome || "Cliente não vinculado").trim();
    const key = it.cliente_id ? `id:${it.cliente_id}` : `nome:${normalizarTextoBasico(nomeCli)}`;

    if (!gruposMap.has(key)) {
      gruposMap.set(key, {
        key,
        cliente_id: it.cliente_id || null,
        cliente_nome: nomeCli,
        bairro: String(it.bairro || "Não informado").trim(),
        cidade: String(it.cidade || "").trim(),
        uf: String(it.uf || "").trim().toUpperCase(),
        vendedores: new Set(),
        whatsappRaw: String(it.cliente_whatsapp || it.cliente_telefone || "").trim(),
        osMap: new Map(),
        itens: [],
        agendarPara:
          modo === "vencendo_mes"
            ? `${MESES_PT[mes - 1]}/${ano}`
            : `${MESES_PT[mes - 1]}/${ano + 1}`,
      });
    }

    const g = gruposMap.get(key);
    if (it.vendedor) g.vendedores.add(String(it.vendedor).trim());
    if (!g.whatsappRaw) {
      g.whatsappRaw = String(it.cliente_whatsapp || it.cliente_telefone || "").trim();
    }
    if ((g.bairro === "Não informado" || !g.bairro) && it.bairro && it.bairro !== "Não informado") {
      g.bairro = String(it.bairro).trim();
    }
    if (!g.cidade && it.cidade) {
      g.cidade = String(it.cidade).trim();
      g.uf = String(it.uf || "").trim().toUpperCase();
    }

    const osNum = String(it.os_number || "-").trim();
    if (!g.osMap.has(osNum)) {
      g.osMap.set(osNum, { os_number: osNum, data_venda: it.data_venda || null, qtd: 0 });
    }
    const osEntry = g.osMap.get(osNum);
    osEntry.qtd += 1;
    if (!osEntry.data_venda && it.data_venda) osEntry.data_venda = it.data_venda;

    g.itens.push(it);
  }

  return Array.from(gruposMap.values())
    .map((g) => ({
      ...g,
      vendedor: Array.from(g.vendedores).filter(Boolean).join(", ") || "Equipe",
      osList: Array.from(g.osMap.values()).sort((a, b) => Number(b.os_number || 0) - Number(a.os_number || 0)),
    }))
    .sort((a, b) => a.cliente_nome.localeCompare(b.cliente_nome, "pt-BR"));
}

function buildRecorrenciaWhatsappCliente(cli) {
  const mes = Number(document.getElementById("selectRecorrenciaMes")?.value || new Date().getMonth() + 1);
  const ano = Number(document.getElementById("inputRecorrenciaAno")?.value || new Date().getFullYear());
  const osTexto = cli.osList.map((o) => `#${o.os_number}`).join(", ");
  const msg = `Olá ${cli.cliente_nome}! Referente ao atendimento realizado em ${MESES_PT[mes - 1]}/${ano} (OS ${osTexto}, ${cli.itens.length} extintor(es)), lembramos que a próxima manutenção anual está prevista para ${cli.agendarPara}. Podemos deixar agendado?`;
  return formatarWhatsAppContato(cli.whatsappRaw, msg);
}

function renderizarModalDetalhesClienteRecorrencia() {
  const idx = state.modalRecorrenciaClienteIdx;
  const cli = idx != null ? state.recorrenciaClientes[idx] : null;
  if (!cli) return;

  const mes = Number(document.getElementById("selectRecorrenciaMes")?.value || new Date().getMonth() + 1);
  const ano = Number(document.getElementById("inputRecorrenciaAno")?.value || new Date().getFullYear());

  const nomeEl = document.getElementById("modalRecClienteNome");
  const subEl = document.getElementById("modalRecClienteSub");
  const btnWpp = document.getElementById("modalRecClienteBtnWhatsapp");
  const btnWppTxt = document.getElementById("modalRecClienteBtnWppTexto");
  const avisoSemWpp = document.getElementById("modalRecAvisoSemWpp");
  const osContainer = document.getElementById("modalRecClienteOsList");
  const qtdExtEl = document.getElementById("modalRecClienteQtdExtintores");
  const filtroAtivoEl = document.getElementById("modalRecFiltroOsAtivo");
  const extBody = document.getElementById("modalRecClienteExtintoresBody");

  const wa = buildRecorrenciaWhatsappCliente(cli);

  if (nomeEl) nomeEl.textContent = cli.cliente_nome;
  if (subEl) {
    const localTxt = `${cli.bairro}${cli.cidade ? ` • ${cli.cidade}/${cli.uf}` : ""}`;
    subEl.textContent = `${localTxt} • Vendedor: ${cli.vendedor} • Referência: ${MESES_PT[mes - 1]}/${ano}`;
  }
  if (btnWpp) btnWpp.href = wa.href;
  if (btnWppTxt) {
    btnWppTxt.textContent = wa.hasPhone ? `Agendar (${wa.display})` : "Agendar no WhatsApp";
  }
  if (avisoSemWpp) avisoSemWpp.classList.toggle("hidden", wa.hasPhone);

  if (osContainer) {
    const allActive = state.modalRecorrenciaOsFilter === "TODAS";
    const pills = [
      `<button type="button" data-modal-os-filter="TODAS" class="px-3 py-2 rounded-xl text-xs font-black transition-all border ${
        allActive
          ? "bg-amber-400 text-slate-950 border-amber-400"
          : "bg-slate-900/80 text-slate-300 border-white/10 hover:bg-white/10"
      }">Todas as OS (${cli.osList.length})</button>`,
      ...cli.osList.map((o) => {
        const active = state.modalRecorrenciaOsFilter === o.os_number;
        const dtStr = o.data_venda ? new Date(o.data_venda).toLocaleDateString("pt-BR") : "—";
        return `
          <div class="inline-flex items-center rounded-xl border ${
            active ? "border-amber-400 bg-amber-400/15" : "border-white/10 bg-slate-900/80"
          } overflow-hidden">
            <button type="button" data-modal-os-filter="${esc(o.os_number)}" class="px-3 py-2 text-left text-xs transition-all hover:bg-white/5">
              <span class="font-mono font-black ${active ? "text-amber-300" : "text-white"}">OS #${esc(o.os_number)}</span>
              <span class="text-[11px] text-slate-400 ml-1.5">${esc(dtStr)} • ${o.qtd}x</span>
            </button>
            <a href="Rastreio_Full.html?os=${encodeURIComponent(o.os_number)}" title="Abrir OS no Rastreio Full" class="px-2.5 py-2 border-l border-white/10 text-slate-400 hover:text-amber-300 hover:bg-white/5 text-xs">
              <i class="fa-solid fa-arrow-up-right-from-square"></i>
            </a>
          </div>
        `;
      }),
    ];
    osContainer.innerHTML = pills.join("");
  }

  const itensFiltrados =
    state.modalRecorrenciaOsFilter === "TODAS"
      ? cli.itens
      : cli.itens.filter((it) => String(it.os_number || "-") === state.modalRecorrenciaOsFilter);

  if (qtdExtEl) qtdExtEl.textContent = String(itensFiltrados.length);
  if (filtroAtivoEl) {
    filtroAtivoEl.textContent =
      state.modalRecorrenciaOsFilter === "TODAS" ? "" : `Filtrando OS #${state.modalRecorrenciaOsFilter}`;
  }

  if (extBody) {
    extBody.innerHTML = itensFiltrados
      .map((it) => {
        const dtVenda = it.data_venda ? new Date(it.data_venda).toLocaleDateString("pt-BR") : "—";
        const badgeCls =
          it.status_servico === "NOVO"
            ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
            : it.status_servico === "REPROVADO" || it.status_servico === "INUTILIZADO"
              ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
              : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";

        return `
          <tr class="hover:bg-white/[0.02]">
            <td class="px-4 py-3 whitespace-nowrap">
              <span class="font-bold text-white">${esc(dtVenda)}</span>
              <span class="block text-[10px] text-amber-300 font-mono">OS #${esc(it.os_number)}</span>
            </td>
            <td class="px-4 py-3 whitespace-nowrap">
              <span class="font-mono font-black text-amber-400">${esc(it.selo)}</span>
              <span class="block text-[10px] text-slate-400">Cil: ${esc(it.nr_cilindro)}</span>
            </td>
            <td class="px-4 py-3 text-indigo-300 font-bold whitespace-nowrap">${esc(it.tipo_carga)} / ${esc(it.capacidade)}</td>
            <td class="px-4 py-3"><span class="px-2 py-0.5 rounded border text-[10px] font-black ${badgeCls}">${esc(it.status_servico)}</span></td>
            <td class="px-4 py-3 text-emerald-300 font-bold whitespace-nowrap">${esc(it.prox_recarga || cli.agendarPara)}</td>
          </tr>
        `;
      })
      .join("");
  }
}

function abrirModalDetalhesClienteRecorrencia(idx) {
  state.modalRecorrenciaClienteIdx = idx;
  state.modalRecorrenciaOsFilter = "TODAS";
  renderizarModalDetalhesClienteRecorrencia();
  setModalOpen("modalDetalhesClienteRecorrencia", true);
}

function renderizarTabelaRecorrencia() {
  const tbody = document.getElementById("tabelaRecorrenciaBody");
  if (!tbody) return;

  const mes = Number(document.getElementById("selectRecorrenciaMes")?.value || new Date().getMonth() + 1);
  const ano = Number(document.getElementById("inputRecorrenciaAno")?.value || new Date().getFullYear());

  const clientes = getFilteredRecorrenciaClientes();
  state.recorrenciaClientes = clientes;

  renderizarKpis();

  if (!clientes.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-slate-400">Nenhum cliente encontrado para ${MESES_PT[mes - 1]}/${ano}.</td></tr>`;
    return;
  }

  tbody.innerHTML = clientes
    .map((cli, idx) => {
      const wa = buildRecorrenciaWhatsappCliente(cli);
      const osResume =
        cli.osList.length === 1 ? `1 OS (#${cli.osList[0].os_number})` : `${cli.osList.length} OS`;

      return `
        <tr
          data-recorrencia-cliente-idx="${idx}"
          class="group cursor-pointer hover:bg-white/[0.04] transition-colors"
          title="Clique para visualizar as OS e os extintores atendidos"
        >
          <td class="px-5 py-3.5">
            <div class="font-bold text-white group-hover:text-amber-300 transition-colors flex items-center gap-2">
              <span>${esc(cli.cliente_nome)}</span>
              <i class="fa-solid fa-chevron-right text-[10px] text-slate-500 group-hover:text-amber-300"></i>
            </div>
            <span class="block text-[10px] text-slate-400 mt-0.5">
              ${esc(osResume)} • ${cli.itens.length} extintor(es) atendido(s) — clique para abrir
            </span>
          </td>
          <td class="px-4 py-3.5 text-slate-300">${esc(cli.bairro)}${cli.cidade ? ` • ${cli.cidade}/${cli.uf}` : ""}</td>
          <td class="px-4 py-3.5 font-black text-emerald-300 whitespace-nowrap">${esc(cli.agendarPara)}</td>
          <td class="px-4 py-3.5 text-slate-300">${esc(cli.vendedor)}</td>
          <td class="px-5 py-3.5 text-right whitespace-nowrap">
            <a
              href="${wa.href}"
              target="_blank"
              rel="noopener noreferrer"
              data-stop-row-click="1"
              title="${wa.hasPhone ? `WhatsApp: ${esc(wa.display)}` : "Sem WhatsApp cadastrado — clique para abrir WhatsApp Web"}"
              class="inline-flex items-center gap-1.5 rounded-lg border ${
                wa.hasPhone
                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500 hover:text-slate-950"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-400 hover:text-slate-950"
              } px-3 py-1.5 text-[11px] font-black transition-all"
            >
              <i class="fa-brands fa-whatsapp"></i>${wa.hasPhone ? "Agendar" : "Agendar (s/ nº)"}
            </a>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderizarModalAreas() {
  const baseEl = document.getElementById("modalFiscalBaseText");
  if (baseEl) {
    baseEl.textContent = state.fiscal?.cidade
      ? `${state.fiscal.cidade} / ${state.fiscal.uf || "-"} (${state.fiscal.bairro || "Sem bairro"})`
      : "Configure cidade e UF em Minha Empresa";
  }

  const lista = document.getElementById("listaAreasConfiguradas");
  if (!lista) return;

  if (!state.areasAtendimento.length) {
    lista.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">Nenhum município adicional configurado ainda.</p>`;
    return;
  }

  lista.innerHTML = state.areasAtendimento
    .map((a) => {
      const bairrosTxt =
        Array.isArray(a.bairros_foco) && a.bairros_foco.length
          ? a.bairros_foco.join(", ")
          : "Todos os bairros do município";
      const ativo = a.ativo !== false;

      return `
        <div class="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-xs">
          <div class="min-w-0">
            <p class="font-bold text-white">${esc(a.municipio)} / <span class="text-amber-300">${esc(a.uf)}</span></p>
            <p class="text-[11px] text-slate-400 truncate">${esc(bairrosTxt)}</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-toggle-area-id="${esc(a.id)}"
              class="rounded-lg border px-2.5 py-1 text-[10px] font-black uppercase ${
                ativo
                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                  : "border-slate-600 bg-slate-800 text-slate-400"
              }"
            >
              ${ativo ? "Ativa" : "Inativa"}
            </button>
            <button
              type="button"
              data-delete-area-id="${esc(a.id)}"
              class="rounded-lg border border-rose-500/25 px-2.5 py-1 text-rose-400 hover:bg-rose-500/15"
              title="Remover município"
            >
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

/* ============================================================================
 * MENU ROTAS (BUSCA IBGE BRASIL + CIDADES DE ATENDIMENTO)
 * ========================================================================== */

const IBGE_MUNICIPIOS_CACHE_KEY = "yase_ibge_municipios_v1";

async function carregarMunicipiosIbgeRotas() {
  if (state.ibgeMunicipios.length > 0 || state.ibgeCarregando) {
    renderizarListaIbgeRotas();
    return;
  }

  const cached = loadJsonCache(IBGE_MUNICIPIOS_CACHE_KEY);
  if (Array.isArray(cached?.rows) && cached.rows.length > 5000) {
    state.ibgeMunicipios = cached.rows;
    renderizarListaIbgeRotas();
    return;
  }

  state.ibgeCarregando = true;
  state.ibgeErro = "";
  renderizarListaIbgeRotas();

  try {
    const res = await fetch("https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.json();
    const parsed = parseIbgeMunicipiosResponse(raw);
    state.ibgeMunicipios = parsed;
    saveJsonCache(IBGE_MUNICIPIOS_CACHE_KEY, { rows: parsed, ts: Date.now() });
  } catch (err) {
    console.warn("Falha ao carregar lista IBGE:", err);
    state.ibgeErro = "Não foi possível carregar a lista do IBGE agora.";
  } finally {
    state.ibgeCarregando = false;
    renderizarListaIbgeRotas();
  }
}

function getChavesRotasConfiguradas() {
  const keys = new Set();
  for (const a of state.areasAtendimento || []) {
    const slug = normalizarSlugBairro(a.municipio);
    const uf = String(a.uf || "").trim().toUpperCase();
    if (slug) keys.add(`${slug}|${uf}`);
  }
  return keys;
}

function renderizarListaIbgeRotas() {
  const container = document.getElementById("listaCidadesBrasilRotas");
  const contador = document.getElementById("contadorCidadesIbge");
  if (!container) return;

  if (state.ibgeCarregando) {
    if (contador) contador.textContent = "Carregando IBGE...";
    container.innerHTML = '<p class="text-xs text-slate-400 text-center py-8">Carregando municípios do Brasil (IBGE)...</p>';
    return;
  }

  if (state.ibgeErro && !state.ibgeMunicipios.length) {
    if (contador) contador.textContent = "Indisponível";
    container.innerHTML = `<p class="text-xs text-rose-300 text-center py-8">${esc(state.ibgeErro)}</p>`;
    return;
  }

  const ufFiltro = String(document.getElementById("selectFiltroUfRotas")?.value || "").trim().toUpperCase();
  const busca = normalizarTextoBasico(document.getElementById("inputBuscaCidadeBrasil")?.value || "");
  const chavesAtivas = getChavesRotasConfiguradas();

  const filtrados = state.ibgeMunicipios.filter((m) => {
    if (ufFiltro && m.uf !== ufFiltro) return false;
    if (busca && !m.searchKey.includes(busca)) return false;
    return true;
  });

  if (contador) {
    contador.textContent = `${filtrados.length.toLocaleString("pt-BR")} cidade(s)`;
  }

  const exibir = filtrados.slice(0, 60);
  if (!exibir.length) {
    container.innerHTML = '<p class="text-xs text-slate-500 text-center py-8">Nenhuma cidade encontrada com este filtro.</p>';
    return;
  }

  container.innerHTML = exibir
    .map((m) => {
      const key = `${normalizarSlugBairro(m.municipio)}|${m.uf}`;
      const jaAdicionada = chavesAtivas.has(key);
      return `
        <div class="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-2.5 text-xs">
          <div class="min-w-0">
            <p class="font-bold text-white truncate">${esc(m.municipio)} <span class="text-amber-300">/ ${esc(m.uf)}</span></p>
            <p class="text-[10px] text-slate-500">IBGE: ${esc(m.codigo_ibge)}</p>
          </div>
          ${
            jaAdicionada
              ? `<span class="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-black text-[10px] uppercase shrink-0"><i class="fa-solid fa-check mr-1"></i>Na Rota</span>`
              : `<button type="button" data-add-rota-municipio="${esc(m.municipio)}" data-add-rota-uf="${esc(m.uf)}" class="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[10px] uppercase shrink-0 transition-all"><i class="fa-solid fa-plus mr-1"></i>Atender</button>`
          }
        </div>
      `;
    })
    .join("");
}

function renderizarViewRotas() {
  const fiscalEl = document.getElementById("rotasSedeFiscalTexto");
  if (fiscalEl) {
    fiscalEl.textContent = state.fiscal?.cidade
      ? `${state.fiscal.cidade} / ${state.fiscal.uf || "-"}`
      : "Configure cidade e UF em Minha Empresa";
  }

  const contador = document.getElementById("contadorRotasAtivas");
  const ativasCount = (state.areasAtendimento || []).filter((a) => a.ativo !== false).length;
  if (contador) {
    contador.textContent = `${ativasCount} ${ativasCount === 1 ? "cidade ativa" : "cidades ativas"}`;
  }

  renderizarListaIbgeRotas();

  const lista = document.getElementById("listaRotasConfiguradas");
  if (!lista) return;

  if (!state.areasAtendimento.length) {
    lista.innerHTML = '<p class="text-xs text-slate-500 py-8 text-center">Escolha cidades do Brasil ao lado para adicionar à sua rota de atendimento.</p>';
    return;
  }

  lista.innerHTML = state.areasAtendimento
    .map((a) => {
      const slug = normalizarSlugBairro(a.municipio);
      const uf = String(a.uf || "").trim().toUpperCase();
      const key = `${slug}|${uf}`;
      const cityStats = (state.cidadesAtendidas || []).find((c) => c.munKey === key);
      const cnpjs = Number(cityStats?.cnpjCount || 0);
      const ativo = a.ativo !== false;

      return `
        <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-xs">
          <div class="min-w-0">
            <p class="font-bold text-white">${esc(a.municipio)} / <span class="text-amber-300">${esc(uf)}</span></p>
            <p class="text-[11px] ${cnpjs > 0 ? "text-emerald-300 font-semibold" : "text-slate-400"}">
              ${cnpjs > 0 ? `${cnpjs} CNPJ(s) com venda — Contornada e pintada no mapa` : "Sem vendas ainda — Contornada no mapa"}
            </p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-ver-rota-key="${esc(key)}"
              class="rounded-lg border border-sky-400/35 bg-sky-500/15 hover:bg-sky-500/25 px-2.5 py-1.5 text-[10px] font-black uppercase text-sky-200 transition-all"
              title="Focar esta cidade no mapa"
            >
              <i class="fa-solid fa-map-location-dot mr-1"></i>Ver no Mapa
            </button>
            <button
              type="button"
              data-toggle-area-id="${esc(a.id)}"
              class="rounded-lg border px-2.5 py-1.5 text-[10px] font-black uppercase ${
                ativo
                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                  : "border-slate-600 bg-slate-800 text-slate-400"
              }"
            >
              ${ativo ? "Ativa" : "Inativa"}
            </button>
            <button
              type="button"
              data-delete-area-id="${esc(a.id)}"
              class="rounded-lg border border-rose-500/25 px-2.5 py-1.5 text-rose-400 hover:bg-rose-500/15"
              title="Remover cidade da rota"
            >
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

async function adicionarCidadeRota(municipio, uf) {
  const mun = String(municipio || "").trim();
  const u = String(uf || "").trim().toUpperCase();
  const slug = normalizarSlugBairro(mun);
  if (!slug || !/^[A-Z]{2}$/.test(u)) return;

  if (getChavesRotasConfiguradas().has(`${slug}|${u}`)) {
    mostrarToast(`${mun}/${u} já está na sua rota.`, "info");
    return;
  }

  try {
    const { error } = await state.sb.from("areas_atendimento").insert([
      { empresa_id: state.empresaId, uf: u, municipio: mun, bairros_foco: [], ativo: true },
    ]);
    if (error) throw error;

    state.realtimeChannel?.send({ type: "broadcast", event: "area_atualizada", payload: { uf: u, municipio: mun } });
    await carregarResumoCobertura({ skipAutoCnpjSync: true });
    carregarBairrosOsmCidade({ munKey: `${slug}|${u}`, municipio: mun, uf: u, center: null }, [], []);
    mostrarToast(`${mun}/${u} adicionada à rota!`);
  } catch (err) {
    mostrarToast(err?.message || "Erro ao adicionar cidade à rota.", "erro");
  }
}

/* ============================================================================
 * ATUALIZAÇÃO INCREMENTAL EM TEMPO REAL
 * ========================================================================== */

function aplicarAtualizacaoIncrementalCnpj(payload) {
  if (!payload) return;
  const cnpjDigits = sanitizeCnpjDigits(payload.cnpj || payload.cpf_cnpj || payload.cliente_cnpj);
  if (!isValidCnpjStrict(cnpjDigits)) return;

  const candidato = {
    id: payload.id || payload.carga_id || payload.cliente_id || cnpjDigits,
    cnpj: cnpjDigits,
    cliente: payload.nome_fantasia || payload.razao_social || payload.cliente || "Empresa",
    bairro: payload.bairro || "",
    cidade: payload.cidade || "",
    uf: payload.uf || state.fiscal?.uf || "",
    latitude: payload.latitude ?? null,
    longitude: payload.longitude ?? null,
  };

  state.registrosReaisEmpresa = [...(state.registrosReaisEmpresa || []), candidato];
  atualizarRankingCidadesAutomatico();
  renderizarPillsMunicipios();
  renderizarMapaCalorAutomatico();
  mostrarToast(`CNPJ atualizado no mapa: ${candidato.bairro || candidato.cidade}`, "info");
}

function conectarRealtimeBroadcast() {
  if (!state.sb || !state.empresaId) return;
  if (state.realtimeChannel) {
    state.sb.removeChannel(state.realtimeChannel);
    state.realtimeChannel = null;
  }
  if (state.dbRealtimeChannel) {
    state.sb.removeChannel(state.dbRealtimeChannel);
    state.dbRealtimeChannel = null;
  }

  const channel = state.sb.channel(`cobertura:${state.empresaId}`, {
    config: { broadcast: { self: true } },
  });

  let refreshCoberturaTimer = null;
  const agendarRefreshCobertura = (runSync = false) => {
    if (refreshCoberturaTimer) clearTimeout(refreshCoberturaTimer);
    refreshCoberturaTimer = setTimeout(() => {
      carregarResumoCobertura({ skipAutoCnpjSync: !runSync });
    }, 450);
  };

  channel
    .on("broadcast", { event: "cnpj_mobile_processado" }, () => {
      agendarRefreshCobertura(false);
    })
    .on("broadcast", { event: "carga_finalizada" }, ({ payload }) => {
      if (payload?.cnpj && (payload?.cidade || payload?.latitude != null)) {
        aplicarAtualizacaoIncrementalCnpj(payload);
      }
      agendarRefreshCobertura(true);
      mostrarToast("Nova carga finalizada recebida!", "info");
    })
    .on("broadcast", { event: "area_atualizada" }, () => carregarResumoCobertura({ skipAutoCnpjSync: true }))
    .subscribe();

  state.realtimeChannel = channel;

  const dbChannel = state.sb
    .channel(`cobertura-db:${state.empresaId}`)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "clientes",
        filter: `empresa_id=eq.${state.empresaId}`,
      },
      () => {
        agendarRefreshCobertura(false);
      },
    )
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "cargas_demandas",
        filter: `empresa_id=eq.${state.empresaId}`,
      },
      ({ new: row }) => {
        const st = normalizarTextoBasico(row?.status || "");
        const ehFin = st.startsWith("concluid") || st.startsWith("finaliz");
        if (row && ehFin && row.cliente_cnpj && (row.cidade || row.latitude != null)) {
          aplicarAtualizacaoIncrementalCnpj(row);
        }
        agendarRefreshCobertura(ehFin);
      },
    )
    .subscribe();

  state.dbRealtimeChannel = dbChannel;
}

/* ============================================================================
 * AÇÕES: ÁREAS DE ATENDIMENTO + MODAL CNPJ IDEMPOTENTE
 * ========================================================================== */

async function salvarNovaArea(e) {
  e.preventDefault();
  const uf = String(document.getElementById("inputAreaUf")?.value || "").trim().toUpperCase();
  const municipio = String(document.getElementById("inputAreaMunicipio")?.value || "").trim();
  const bairrosRaw = String(document.getElementById("inputAreaBairros")?.value || "");
  const bairros_foco = bairrosRaw.split(",").map((s) => s.trim()).filter(Boolean);

  if (!/^[A-Z]{2}$/.test(uf) || municipio.length < 2) {
    mostrarToast("Informe UF (2 letras) e nome do município.", "erro");
    return;
  }

  const btn = document.getElementById("btnSalvarArea");
  if (btn) btn.disabled = true;

  try {
    const { error } = await state.sb.from("areas_atendimento").insert([
      { empresa_id: state.empresaId, uf, municipio, bairros_foco, ativo: true },
    ]);
    if (error) throw error;

    document.getElementById("formNovaArea")?.reset();
    state.realtimeChannel?.send({ type: "broadcast", event: "area_atualizada", payload: { uf, municipio } });
    await carregarResumoCobertura({ skipAutoCnpjSync: true });
    mostrarToast(`Município ${municipio}/${uf} adicionado!`);
  } catch (err) {
    mostrarToast(err?.message || "Erro ao adicionar município.", "erro");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function enviarCnpjMobileEdgeFunction(e) {
  e.preventDefault();
  const cnpj = sanitizeCnpjDigits(document.getElementById("inputMobileCnpj")?.value || "");
  const bairro = String(document.getElementById("inputMobileBairro")?.value || "").trim();
  const obs = String(document.getElementById("inputMobileObs")?.value || "").trim();
  const cargaId = String(document.getElementById("inputMobileCargaId")?.value || "").trim() || null;
  const latRaw = document.getElementById("inputMobileLat")?.value;
  const lngRaw = document.getElementById("inputMobileLng")?.value;
  const latitude = latRaw !== "" && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
  const longitude = lngRaw !== "" && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;

  const idemInput = document.getElementById("inputMobileIdempotencyKey");
  if (!idemInput.value) idemInput.value = generateUuidV4();
  const idempotencyKey = idemInput.value;

  if (!isValidCnpjStrict(cnpj)) {
    mostrarToast("Informe um CNPJ válido com 14 dígitos.", "erro");
    return;
  }

  const btn = document.getElementById("btnEnviarCnpjMobile");
  if (btn) btn.disabled = true;

  try {
    const geo = await processarCnpjParaCargaECliente(cnpj, {
      idempotencyKey,
      cargaId,
      bairroOverride: bairro,
      obsOverride: obs,
      latitude,
      longitude,
    });

    document.getElementById("formCapturaCnpjMobile")?.reset();
    document.getElementById("inputMobileCargaId").value = "";
    idemInput.value = generateUuidV4();
    setModalOpen("modalCapturaCnpjMobile", false);

    aplicarAtualizacaoIncrementalCnpj(geo);
    mostrarToast(`CNPJ processado: ${geo?.nomeFantasia || cnpj} (${geo?.bairro || "Centro"} - ${geo?.cidade || ""})`);
  } catch (err) {
    mostrarToast(err?.message || "Falha ao processar CNPJ.", "erro");
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ============================================================================
 * INICIALIZAÇÃO & LISTENERS
 * ========================================================================== */

function preencherMesAnoIniciais() {
  const agora = new Date();
  const selMes = document.getElementById("selectRecorrenciaMes");
  const inpAno = document.getElementById("inputRecorrenciaAno");
  if (selMes) selMes.value = String(agora.getMonth() + 1);
  if (inpAno) inpAno.value = String(agora.getFullYear());
}

function preencherOperadorAside(user) {
  const nome = user?.nome_completo || "Operador";
  const cargo = user?.nivel_permissao || "Operador";
  const elNome = document.getElementById("nomeUsuarioLogado");
  const elCargo = document.getElementById("cargoUsuarioLogado");
  const elAvatar = document.getElementById("avatarUsuarioLogado");
  if (elNome) elNome.textContent = nome;
  if (elCargo) elCargo.textContent = cargo;
  if (elAvatar) {
    elAvatar.textContent =
      nome
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0])
        .join("")
        .toUpperCase() || "US";
  }
}

window.addEventListener("DOMContentLoaded", async () => {
  const sb = window.YaseSession?.createSupabaseClient("unit");
  if (!sb) return;
  state.sb = sb;

  const auth = await window.YaseSession.requireTenantSession(sb, {
    portal: "unit",
    loginUrl: "login.html",
  });
  if (!auth) return;

  state.empresaId = auth.empresaId;
  state.user = auth.user;

  preencherOperadorAside(auth.user);
  preencherMesAnoIniciais();
  if (window.location.hash === "#recorrencia") {
    switchCoberturaTab("recorrencia");
  }

  inicializarMapaEleicoes2D();
  conectarRealtimeBroadcast();
  await carregarResumoCobertura();

  document.getElementById("btnAtualizarCobertura")?.addEventListener("click", () => carregarResumoCobertura());
  document.getElementById("btnAtualizarRecorrencia")?.addEventListener("click", () =>
    carregarResumoCobertura({ skipAutoCnpjSync: true }),
  );
  document.getElementById("btnSyncFinalizadosCnpj")?.addEventListener("click", () => {
    state.cnpjsJaSincronizados.clear();
    sincronizarCargasFinalizadasPorCnpj({ manual: true });
  });
  document.getElementById("btnConfigAreas")?.addEventListener("click", () => setModalOpen("modalAreasAtendimento", true));
  document.getElementById("btnAbrirCapturaCnpj")?.addEventListener("click", () => {
    document.getElementById("inputMobileCargaId").value = "";
    document.getElementById("inputMobileIdempotencyKey").value = generateUuidV4();
    document.getElementById("tituloModalCnpj").textContent = "Processar CNPJ para o Mapa";
    setModalOpen("modalCapturaCnpjMobile", true);
  });

  document.getElementById("btnPreencherGpsModal")?.addEventListener("click", () => {
    if (!navigator.geolocation) {
      mostrarToast("Geolocalização não suportada neste navegador.", "erro");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        document.getElementById("inputMobileLat").value = pos.coords.latitude.toFixed(6);
        document.getElementById("inputMobileLng").value = pos.coords.longitude.toFixed(6);
        mostrarToast("Coordenadas GPS capturadas!");
      },
      () => mostrarToast("Não foi possível obter o GPS.", "erro"),
      { timeout: 6000 },
    );
  });

  document.getElementById("btnAtivarEnderecos")?.addEventListener("click", alternarEnderecosVendasMapa);
  document.getElementById("btnPegmanStreetView")?.addEventListener("click", alternarModoPegmanStreetView);
  document.getElementById("btnVisaoBrasil2D")?.addEventListener("click", () => {
    state.map?.flyTo({ center: BRAZIL_CENTER, zoom: 3.7, pitch: 0, bearing: 0, duration: 900 });
  });
  document.getElementById("btnCentralizarMapa")?.addEventListener("click", () => {
    const r = state.ultimoResumoHeatmap;
    const alvos = r?.focusFeatures?.length
      ? r.focusFeatures
      : r?.focusContours?.length
        ? r.focusContours
        : r?.features || [];
    const centro = r?.focusCity?.center || (r?.focusCity?.munKey ? state.cityCenterCache[r.focusCity.munKey] : null) || null;
    focarBairrosNoMapa(alvos, centro);
  });

  document.getElementById("formNovaArea")?.addEventListener("submit", salvarNovaArea);
  document.getElementById("formCapturaCnpjMobile")?.addEventListener("submit", enviarCnpjMobileEdgeFunction);

  document.getElementById("inputMobileCnpj")?.addEventListener("input", (e) => {
    e.target.value = formatarCnpjInput(e.target.value);
    const keyInput = document.getElementById("inputMobileIdempotencyKey");
    if (keyInput && !keyInput.value) keyInput.value = generateUuidV4();
  });

  document.getElementById("filtroBuscaBairro")?.addEventListener("input", () => renderizarMapaCalorAutomatico());
  document.getElementById("selectFiltroUfRotas")?.addEventListener("change", () => renderizarListaIbgeRotas());
  document.getElementById("inputBuscaCidadeBrasil")?.addEventListener("input", () => renderizarListaIbgeRotas());
  document.getElementById("btnVerTodasRotasMapa")?.addEventListener("click", () => {
    state.mapViewMode = "rota_contorno";
    state.selectedMunicipio = "TODOS";
    switchCoberturaTab("mapa");
    renderizarMapaCalorAutomatico({ fit: true });
  });
  document.getElementById("selectRecorrenciaMes")?.addEventListener("change", () =>
    carregarResumoCobertura({ skipAutoCnpjSync: true }),
  );
  document.getElementById("inputRecorrenciaAno")?.addEventListener("change", () =>
    carregarResumoCobertura({ skipAutoCnpjSync: true }),
  );
  document.getElementById("selectRecorrenciaModo")?.addEventListener("change", renderizarTabelaRecorrencia);
  document.getElementById("selectRecorrenciaTipoFiltro")?.addEventListener("change", renderizarTabelaRecorrencia);
  document.getElementById("inputRecorrenciaBusca")?.addEventListener("input", renderizarTabelaRecorrencia);

  document.addEventListener("click", async (e) => {
    const munBtn = e.target.closest("[data-mun-filter]");
    if (munBtn) {
      state.selectedMunicipio = munBtn.getAttribute("data-mun-filter") || "TODOS";
      renderizarPillsMunicipios();
      renderizarMapaCalorAutomatico({ fit: true });
      return;
    }

    const addRotaBtn = e.target.closest("[data-add-rota-municipio]");
    if (addRotaBtn) {
      addRotaBtn.disabled = true;
      const mun = addRotaBtn.getAttribute("data-add-rota-municipio");
      const uf = addRotaBtn.getAttribute("data-add-rota-uf");
      await adicionarCidadeRota(mun, uf);
      return;
    }

    const verRotaBtn = e.target.closest("[data-ver-rota-key]");
    if (verRotaBtn) {
      const key = verRotaBtn.getAttribute("data-ver-rota-key") || "TODOS";
      state.mapViewMode = "rota_contorno";
      state.selectedMunicipio = key;
      switchCoberturaTab("mapa");
      renderizarMapaCalorAutomatico({ fit: true });
      const target = getTargetCitiesForMap()[0];
      if (target) {
        const cityRecords = (state.registrosReaisEmpresa || []).filter((r) =>
          recordMatchesRotaAtiva(r, { municipio: target.municipio, uf: target.uf }),
        );
        const attendedNodes = buildAttendedBairroNodesFromRecords(cityRecords);
        carregarBairrosOsmCidade(target, attendedNodes, cityRecords).then(() => {
          if (state.selectedMunicipio === key) {
            renderizarMapaCalorAutomatico({ fit: true });
          }
        });
      }
      return;
    }

    const tabBtn = e.target.closest("[data-cobertura-tab]");
    if (tabBtn) {
      const tab = tabBtn.getAttribute("data-cobertura-tab");
      if (tab === "mapa") {
        state.mapViewMode = "cobertura";
        state.selectedMunicipio = "TODOS";
        switchCoberturaTab("mapa");
        renderizarMapaCalorAutomatico({ fit: true });
      } else {
        switchCoberturaTab(tab);
      }
      return;
    }

    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) {
      setModalOpen(closeBtn.getAttribute("data-close-modal"), false);
      return;
    }

    if (e.target.closest("[data-stop-row-click]")) {
      return;
    }

    const modalOsBtn = e.target.closest("[data-modal-os-filter]");
    if (modalOsBtn) {
      state.modalRecorrenciaOsFilter = modalOsBtn.getAttribute("data-modal-os-filter") || "TODAS";
      renderizarModalDetalhesClienteRecorrencia();
      return;
    }

    const recRow = e.target.closest("tr[data-recorrencia-cliente-idx]");
    if (recRow) {
      const idx = Number(recRow.getAttribute("data-recorrencia-cliente-idx"));
      if (Number.isFinite(idx)) abrirModalDetalhesClienteRecorrencia(idx);
      return;
    }

    const toggleAreaBtn = e.target.closest("[data-toggle-area-id]");
    if (toggleAreaBtn) {
      const id = toggleAreaBtn.getAttribute("data-toggle-area-id");
      const area = state.areasAtendimento.find((a) => a.id === id);
      if (!area) return;
      const { error } = await state.sb
        .from("areas_atendimento")
        .update({ ativo: area.ativo === false })
        .eq("id", id)
        .eq("empresa_id", state.empresaId);
      if (error) mostrarToast(error.message, "erro");
      else await carregarResumoCobertura({ skipAutoCnpjSync: true });
      return;
    }

    const delAreaBtn = e.target.closest("[data-delete-area-id]");
    if (delAreaBtn) {
      const id = delAreaBtn.getAttribute("data-delete-area-id");
      const { error } = await state.sb
        .from("areas_atendimento")
        .delete()
        .eq("id", id)
        .eq("empresa_id", state.empresaId);
      if (error) mostrarToast(error.message, "erro");
      else {
        mostrarToast("Município removido!");
        await carregarResumoCobertura({ skipAutoCnpjSync: true });
      }
    }
  });
});

window.addEventListener("pagehide", () => {
  if (state.sb && state.realtimeChannel) {
    state.sb.removeChannel(state.realtimeChannel);
    state.realtimeChannel = null;
  }
  if (state.sb && state.dbRealtimeChannel) {
    state.sb.removeChannel(state.dbRealtimeChannel);
    state.dbRealtimeChannel = null;
  }
});
