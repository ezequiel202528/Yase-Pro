import {
  aggregateCnpjsForRotaAtiva,
  buildAttendedBairroNodesFromRecords,
  buildConcaveUrbanContourFromPoints,
  buildGreenLegendModel,
  buildLanduseClippedBairrosFromOsm,
  buildStreetNetworkMaskFromLines,
  buildUrbanBairroCellsFromOsmNodes,
  buildUrbanFallbackPolygon,
  buildUrbanMaskWithoutVegetation,
  detectTopServedCitiesFromRecords,
  extractUniqueValidRenderableCnpjs,
  formatCnpjDigits,
  getGeometryBbox,
  isValidBrazilCoordinate,
  isValidCnpjStrict,
  normalizarNomeBairro,
  normalizarSlugBairro,
  normalizarTextoBasico,
  pointInGeometry,
  recordMatchesRotaAtiva,
  sampleUrbanPointsFromRing,
  sanitizeCnpjDigits,
  subtractVegetationFromCells,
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
const BRAZIL_CENTER_LATLNG = [-14.235, -51.9253];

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
  cityRoadsCache: {},
  cityCenterCache: {},
  cityBairrosOsmDone: {},
  cityBairrosPromises: {},
  officialPerimeterCache: {},
  officialSitesCache: {},
  initialAutoFitDone: false,
  realtimeChannel: null,
  dbRealtimeChannel: null,
  map: null,
  mapLoaded: false,
  mapInitializing: false,
  sectorsLayer: null,
  roadsLayer: null,
  pinsLayer: null,
  lastSectorsSignature: "",
  lastRoadsSignature: "",
  ultimaAuditoriaExcecoes: { omittedInvalidCnpj: 0, omittedMissingGeoOrAddr: 0 },
  statesGeoJson: null,
  mapResizeObserver: null,
  enderecosAtivos: false,
  streetViewMode: false,
  geocodeCache: loadJsonCache(GEOCODE_CACHE_KEY),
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
  const target = tab === "recorrencia" ? "recorrencia" : "mapa";
  state.activeTab = target;

  document.getElementById("viewMapaCobertura")?.classList.toggle("hidden", target !== "mapa");
  document.getElementById("viewRecorrenciaAnual")?.classList.toggle("hidden", target !== "recorrencia");

  document.getElementById("btnAsideMapaCobertura")?.classList.toggle("nav-link-active", target === "mapa");
  document.getElementById("btnAsideRecorrenciaAnual")?.classList.toggle("nav-link-active", target === "recorrencia");

  const btnToggleCards = document.getElementById("btnToggleCardsCobertura");
  if (btnToggleCards) {
    btnToggleCards.classList.toggle("lg:flex", target === "mapa");
  }

  if (target === "mapa" && state.map) {
    state.map.invalidateSize({ animate: false });
    setTimeout(() => {
      state.map?.invalidateSize({ animate: false });
    }, 60);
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

function parseOverpassBairrosJson(
  json,
  fallbackNodes = [],
  cityRecords = [],
  anchorCenter = null,
  officialGeomOverride = null,
  officialSitesOverride = [],
) {
  const elements = Array.isArray(json?.elements) ? json.elements : [];
  const osmNodes = [];
  const osmPolygons = [];
  const landusePolys = [];
  const vegetationPolys = [];
  const roadLines = [];
  const residentialLines = [];
  const arterialLines = [];
  const seenPolySlugs = new Set();
  const streetPoints = [];
  const inUrbanRadius = (lat, lng) => {
    if (!anchorCenter) return true;
    return Math.hypot(Number(lng) - anchorCenter.lng, Number(lat) - anchorCenter.lat) <= 0.16;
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

    // Apenas matas densas, rios/lagos, grandes parques e aeroportos sem ruas ficam fora da pintura
    const ehVegetacaoOuNaoUrbano =
      /^(wood|water)$/i.test(String(tags.natural || "")) ||
      /^forest$/i.test(String(tags.landuse || "")) ||
      /^(park|nature_reserve)$/i.test(String(tags.leisure || "")) ||
      tags.aeroway === "aerodrome";
    if (ehVegetacaoOuNaoUrbano && el.type === "way" && Array.isArray(el.geometry) && el.geometry.length >= 3) {
      const ring = el.geometry.map((pt) => [Number(pt.lon), Number(pt.lat)]);
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
      const vegGeom = { type: "Polygon", coordinates: [ring] };
      const bb = getGeometryBbox(vegGeom);
      if (bb && bb.maxX - bb.minX <= 0.14 && bb.maxY - bb.minY <= 0.14 && inUrbanRadius(bb.cy, bb.cx)) {
        vegetationPolys.push(vegGeom);
      }
      continue;
    }

    // Zonas urbanas consolidadas (residencial, comercial, industrial)
    const ehLanduseUrbano =
      /^(residential|commercial|industrial|retail|institutional|education|civic_admin)$/i.test(String(tags.landuse || ""));
    if (ehLanduseUrbano && el.type === "way") {
      if (Array.isArray(el.geometry) && el.geometry.length >= 3) {
        const ring = el.geometry.map((pt) => [Number(pt.lon), Number(pt.lat)]);
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
        const polyGeom = { type: "Polygon", coordinates: [ring] };
        const bb = getGeometryBbox(polyGeom);
        if (bb && bb.maxX - bb.minX <= 0.08 && bb.maxY - bb.minY <= 0.08 && inUrbanRadius(bb.cy, bb.cx)) {
          landusePolys.push(polyGeom);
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

    if (el.type === "way" && tags.highway) {
      const hw = String(tags.highway);
      if (Array.isArray(el.geometry) && el.geometry.length >= 2) {
        const coords = el.geometry.map((pt) => [Number(pt.lon), Number(pt.lat)]);
        const mid = coords[Math.floor(coords.length / 2)];
        if (mid && inUrbanRadius(mid[1], mid[0])) {
          if (/^(motorway|trunk|primary|secondary)$/i.test(hw)) {
            roadLines.push({
              type: "Feature",
              geometry: { type: "LineString", coordinates: coords },
              properties: { highway: hw },
            });
          }
          if (/^(residential|living_street)$/i.test(hw)) {
            residentialLines.push(coords);
          } else if (/^unclassified$/i.test(hw)) {
            const firstPt = coords[0];
            const lastPt = coords[coords.length - 1];
            if (Math.hypot(lastPt[0] - firstPt[0], lastPt[1] - firstPt[1]) <= 0.015) {
              residentialLines.push(coords);
            }
          } else if (/^(tertiary|secondary|primary)$/i.test(hw)) {
            arterialLines.push(coords);
          }
          for (let k = 0; k < coords.length; k += Math.max(1, Math.floor(coords.length / 4))) {
            streetPoints.push({ lat: coords[k][1], lng: coords[k][0] });
          }
        }
      } else if (el.center) {
        const lat = Number(el.center.lat);
        const lng = Number(el.center.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng) && inUrbanRadius(lat, lng)) {
          streetPoints.push({ lat, lng });
        }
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

  // 1) Sempre respeita o perímetro oficial como contorno prioritário antes de filtrar sites não atendidos
  let contour = officialGeomOverride || null;
  if (
    !contour &&
    osmPolygons.length >= 3 &&
    window.turf &&
    typeof window.turf.union === "function" &&
    typeof window.turf.featureCollection === "function"
  ) {
    try {
      const polyFeatures = osmPolygons.map((p) => ({
        type: "Feature",
        properties: {},
        geometry: p.geometry,
      }));
      const merged = window.turf.union(window.turf.featureCollection(polyFeatures));
      if (merged?.geometry && (merged.geometry.type === "Polygon" || merged.geometry.type === "MultiPolygon")) {
        contour = merged.geometry;
      }
    } catch {
      contour = null;
    }
  }
  if (!contour) {
    contour = buildConcaveUrbanContourFromPoints(
      [...streetPoints, ...clientPts, ...sitesBase],
      window.turf || null,
    );
  }

  const seenFallback = new Set(sitesBase.map((s) => normalizarSlugBairro(s.name)));
  for (const s of sitesBase) {
    const matchOsm = osmNodes.find((o) => o.slug === normalizarSlugBairro(s.name));
    if (matchOsm) {
      s.lat = matchOsm.lat;
      s.lng = matchOsm.lng;
    }
  }
  for (const o of [...(officialSitesOverride || []), ...osmNodes]) {
    const oSlug = o.slug || normalizarSlugBairro(o.name);
    if (!oSlug) continue;
    if (!inUrbanRadius(o.lat, o.lng)) continue;
    if (!seenFallback.has(oSlug)) {
      seenFallback.add(oSlug);
      sitesBase.push({ name: o.name, slug: oSlug, lat: o.lat, lng: o.lng });
    }
  }

  // Prioridade máxima: contorno exato gerado diretamente sobre a malha geométrica real das ruas da cidade
  const turfLib = window.turf || null;
  if (residentialLines.length >= 12 || (streetPoints.length >= 40 && !officialGeomOverride)) {
    const streetMask = buildStreetNetworkMaskFromLines({
      residentialLines,
      arterialLines,
      landusePolys,
      streetPoints,
      clientPts,
      vegetationPolys,
      turfLib,
    });
    if (streetMask && sitesBase.length >= 2) {
      const streetCells = buildUrbanBairroCellsFromOsmNodes(sitesBase, streetMask, turfLib);
      if (streetCells.length >= 2) {
        return {
          cells: streetCells,
          contour: streetMask,
          roads: roadLines,
          sourceQuality: "osm_street_mask",
        };
      }
    }
  }

  // Fallback urbano (quando não veio geometria de ruas residenciais): máscara côncava + clusters sem vegetação
  const hasUrbanVectors = streetPoints.length >= 30 || landusePolys.length >= 8 || vegetationPolys.length > 0;
  if (hasUrbanVectors) {
    const maskedUrban = buildUrbanMaskWithoutVegetation({
      landusePolys,
      streetPoints,
      sites: sitesBase,
      vegetationPolys,
      fallbackContour: contour,
      turfLib,
    });
    if (maskedUrban) {
      contour = maskedUrban;
    }
  }

  // Só usa recorte exclusivo de landuse quando o OSM realmente mapeou quase todos os bairros (evita deixar loteamentos em branco)
  if (landusePolys.length >= 25 && sitesBase.length >= 2) {
    const landuseRaw = buildLanduseClippedBairrosFromOsm({ landusePolys, sites: sitesBase });
    if (landuseRaw.length >= Math.max(6, Math.ceil(sitesBase.length * 0.92))) {
      const cleaned = subtractVegetationFromCells(landuseRaw, vegetationPolys, turfLib, streetPoints);
      return { cells: cleaned, contour, roads: roadLines, sourceQuality: "osm_urban_masked" };
    }
  }

  if (osmPolygons.length >= 4 && !officialGeomOverride) {
    const cleanedPolys = subtractVegetationFromCells(osmPolygons, vegetationPolys, turfLib, streetPoints);
    return {
      cells: cleanedPolys,
      contour,
      roads: roadLines,
      sourceQuality: hasUrbanVectors ? "osm_urban_masked" : "osm_admin",
    };
  }

  const cells = sitesBase.length >= 2 ? buildUrbanBairroCellsFromOsmNodes(sitesBase, contour, turfLib) : [];
  return {
    cells,
    contour,
    roads: roadLines,
    sourceQuality: hasUrbanVectors ? "osm_urban_masked" : "fallback",
  };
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

const OFFICIAL_PERIMETER_FILES = {
  "cascavel|PR": "/geojson/cascavel-perimetro-urbano.geojson",
};

async function carregarPerimetroOficialCidade(cityObj) {
  if (!cityObj?.munKey) return null;
  const code = cityObj.munKey;
  if (state.officialPerimeterCache[code]) return state.officialPerimeterCache[code];

  const fileUrl =
    OFFICIAL_PERIMETER_FILES[code] ||
    (cityObj.munSlug === "cascavel" && (!cityObj.uf || cityObj.uf === "PR")
      ? OFFICIAL_PERIMETER_FILES["cascavel|PR"]
      : null);
  if (!fileUrl) return null;

  try {
    const res = await fetch(fileUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const gj = await res.json();
    const feats = Array.isArray(gj?.features) ? gj.features : [];
    const polyFeat = feats.find((f) => f?.geometry?.type === "Polygon" || f?.geometry?.type === "MultiPolygon");
    const geom = polyFeat?.geometry || gj?.geometry || null;
    const officialSites = feats
      .filter((f) => f?.geometry?.type === "Point" && f?.properties?.name && Array.isArray(f.geometry.coordinates))
      .map((f) => ({
        name: String(f.properties.name).trim(),
        slug: normalizarSlugBairro(f.properties.name),
        lng: Number(f.geometry.coordinates[0]),
        lat: Number(f.geometry.coordinates[1]),
      }))
      .filter((s) => s.slug && Number.isFinite(s.lat) && Number.isFinite(s.lng));

    if (geom && (geom.type === "Polygon" || geom.type === "MultiPolygon")) {
      state.officialPerimeterCache[code] = geom;
      state.officialSitesCache[code] = officialSites;
      state.cityContourCache[code] = geom;
      const bb = getGeometryBbox(geom);
      if (bb) state.cityCenterCache[code] = { lat: bb.cy, lng: bb.cx };
      if (officialSites.length >= 2 && !state.cityBairrosOsmCache[code]?.length) {
        state.cityBairrosOsmCache[code] = buildUrbanBairroCellsFromOsmNodes(officialSites, geom);
      }
      return geom;
    }
  } catch {
    // fallback silencioso
  }
  return null;
}

async function carregarBairrosOsmCidade(cityObj, attendedNodes = [], cityRecords = []) {
  if (!cityObj?.munKey) return [];
  const code = cityObj.munKey;
  const officialGeom = await carregarPerimetroOficialCidade(cityObj);
  const officialSites = state.officialSitesCache[code] || [];

  if (
    (Array.isArray(state.cityBairrosOsmCache[code]) &&
      state.cityBairrosOsmCache[code].length > 0 &&
      state.cityBairrosOsmDone[code]) ||
    (state.cityBairrosOsmDone[code] && state.cityContourCache[code])
  ) {
    if (officialGeom) state.cityContourCache[code] = officialGeom;
    return state.cityBairrosOsmCache[code] || [];
  }
  if (state.cityBairrosPromises[code]) {
    return state.cityBairrosPromises[code];
  }

  const task = (async () => {
    const idbKey = `bairros_osm_v18_${code}`;
    const cached = await readGeoIdb(idbKey);
    if (cached?.cells?.length > 0 || cached?.contour) {
      if (cached.cells?.length > 0) state.cityBairrosOsmCache[code] = cached.cells;
      if (Array.isArray(cached.roads) && cached.roads.length > 0) state.cityRoadsCache[code] = cached.roads;
      const ehMaskPrecisa = cached.sourceQuality === "osm_street_mask" || cached.sourceQuality === "osm_urban_masked";
      const contourChosen = (ehMaskPrecisa ? cached.contour : null) || officialGeom || cached.contour;
      if (contourChosen) {
        state.cityContourCache[code] = contourChosen;
        const bb = getGeometryBbox(contourChosen);
        if (bb) state.cityCenterCache[code] = { lat: bb.cy, lng: bb.cx };
      }
      state.cityBairrosOsmDone[code] = true;
      return cached.cells || [];
    }

    // Resolve sempre o centro oficial pelo nome da cidade (evita deslocamento por coordenada errada de cliente)
    let anchorCenter = state.cityCenterCache[code] || null;
    if (!anchorCenter && cityObj?.municipio) {
      anchorCenter = await geocodeLocation(`${cityObj.municipio}, ${cityObj.uf}, Brasil`);
      if (anchorCenter) {
        state.cityCenterCache[code] = anchorCenter;
        cityObj.center = anchorCenter;
      }
    }
    if (!anchorCenter) anchorCenter = cityObj.center || null;

    const urbanNodes = (attendedNodes || []).filter(
      (n) => !anchorCenter || Math.hypot(n.lng - anchorCenter.lng, n.lat - anchorCenter.lat) <= 0.16,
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
      minLat = Math.min(minLat, anchorCenter.lat - 0.095);
      maxLat = Math.max(maxLat, anchorCenter.lat + 0.095);
      minLng = Math.min(minLng, anchorCenter.lng - 0.11);
      maxLng = Math.max(maxLng, anchorCenter.lng + 0.11);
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
    let parsed = parseOverpassBairrosJson(
      { elements: mergedElements },
      urbanNodes,
      cityRecords,
      anchorCenter,
      officialGeom,
      officialSites,
    );

    // Etapa 2: busca geometria completa das ruas reais para contornar exatamente onde terminam as ruas da cidade (com fallback leve para metrópoles gigantes)
    if (parsed.sourceQuality !== "osm_street_mask") {
      const queryUrbanaGeom = `[out:json][timeout:22];(node["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});way["highway"~"residential|living_street|tertiary|secondary|primary|trunk|motorway|unclassified"](${south},${west},${north},${east});way["landuse"~"residential|commercial|industrial|retail|institutional|education|civic_admin|forest"](${south},${west},${north},${east});way["natural"~"wood|water"](${south},${west},${north},${east});way["leisure"~"park|nature_reserve"](${south},${west},${north},${east});way["aeroway"="aerodrome"](${south},${west},${north},${east}););out geom qt;`;
      let extraElements = await execOverpass(queryUrbanaGeom, 22000);
      if (!extraElements.length) {
        const queryUrbanaLite = `[out:json][timeout:18];(node["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});way["landuse"~"residential|commercial|industrial|retail|institutional|education|civic_admin|forest"](${south},${west},${north},${east});way["natural"~"wood|water"](${south},${west},${north},${east});way["leisure"~"park|nature_reserve"](${south},${west},${north},${east});way["aeroway"="aerodrome"](${south},${west},${north},${east});way["highway"~"motorway|trunk|primary|secondary"](${south},${west},${north},${east});)->.areas;.areas out geom;way["highway"~"residential|living_street|tertiary|unclassified"](${south},${west},${north},${east});out qt center 8000;`;
        extraElements = await execOverpass(queryUrbanaLite, 18000);
      }
      if (extraElements.length > 0) {
        const prevBest = parsed;
        parsed = parseOverpassBairrosJson(
          { elements: [...mergedElements, ...extraElements] },
          urbanNodes,
          cityRecords,
          anchorCenter,
          officialGeom,
          officialSites,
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

    if (officialGeom && parsed.sourceQuality !== "osm_urban_masked" && parsed.sourceQuality !== "osm_street_mask") {
      parsed.contour = officialGeom;
      const ehLanduseClipped = parsed.cells?.[0]?.sourceType === "osm_landuse_voronoi";
      const ehAdminPoly = parsed.cells?.[0]?.sourceType === "osm_admin_polygon";
      if (!parsed.cells?.length || (!ehLanduseClipped && !ehAdminPoly)) {
        const combinedSites = [];
        const seenSiteSlugs = new Set();
        for (const s of [...officialSites, ...(urbanNodes.length ? urbanNodes : attendedNodes)]) {
          const slug = s.slug || normalizarSlugBairro(s.name);
          if (!slug || seenSiteSlugs.has(slug)) continue;
          seenSiteSlugs.add(slug);
          combinedSites.push({ name: s.name, slug, lat: s.lat, lng: s.lng });
        }
        if (combinedSites.length >= 2) {
          parsed.cells = buildUrbanBairroCellsFromOsmNodes(combinedSites, officialGeom, window.turf || null);
        }
      }
    } else if (parsed.contour && (!parsed.cells || parsed.cells.length < 2)) {
      // Para cidades pequenas sem bairros cadastrados no OSM, divide o perímetro em setores geográficos (Centro + quadrantes) para destacar áreas não atendidas em vermelho
      const bbC = getGeometryBbox(parsed.contour);
      if (bbC) {
        const fallbackSites = [...urbanNodes];
        const quadCands = [
          { name: `${cityObj.municipio} — Norte`, lat: bbC.cy + (bbC.maxY - bbC.minY) * 0.25, lng: bbC.cx },
          { name: `${cityObj.municipio} — Sul`, lat: bbC.cy - (bbC.maxY - bbC.minY) * 0.25, lng: bbC.cx },
          { name: `${cityObj.municipio} — Leste`, lat: bbC.cy, lng: bbC.cx + (bbC.maxX - bbC.minX) * 0.25 },
          { name: `${cityObj.municipio} — Oeste`, lat: bbC.cy, lng: bbC.cx - (bbC.maxX - bbC.minX) * 0.25 },
        ];
        for (const q of quadCands) {
          if (pointInGeometry(q.lng, q.lat, parsed.contour) && !fallbackSites.some((s) => Math.hypot(s.lng - q.lng, s.lat - q.lat) < 0.012)) {
            fallbackSites.push({ ...q, slug: normalizarSlugBairro(q.name) });
          }
        }
        if (fallbackSites.length >= 2) {
          parsed.cells = buildUrbanBairroCellsFromOsmNodes(fallbackSites, parsed.contour);
        }
      }
    }

    if (parsed.cells.length > 0 || parsed.contour) {
      if (parsed.cells.length > 0) state.cityBairrosOsmCache[code] = parsed.cells;
      if (Array.isArray(parsed.roads) && parsed.roads.length > 0) {
        state.cityRoadsCache[code] = parsed.roads;
      }
      if (parsed.contour) {
        state.cityContourCache[code] = parsed.contour;
        const bb = getGeometryBbox(parsed.contour);
        if (bb) state.cityCenterCache[code] = { lat: bb.cy, lng: bb.cx };
      }
      writeGeoIdb(idbKey, {
        cells: parsed.cells,
        contour: parsed.contour,
        roads: parsed.roads,
        sourceQuality: parsed.sourceQuality,
      });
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
  // Rankeia cidades estritamente a partir dos CNPJs válidos + endereços/geos das cargas finalizadas de Cargas
  const { validRecords } = extractUniqueValidRenderableCnpjs(state.registrosReaisEmpresa || []);
  const ranked = detectTopServedCitiesFromRecords(validRecords, "");
  state.cidadesAtendidas = ranked;
  state.topServedCity = ranked[0] || null;
}

/* ============================================================================
 * INICIALIZAÇÃO DO MAPA LEAFLET COROPLÉTICO + TURF.JS
 * ========================================================================== */

function criarHtmlPinoGoogleMaps() {
  return `
    <div style="width:28px;height:36px;transform:translate(-14px,-34px);filter:drop-shadow(0 3px 4px rgba(0,0,0,0.45));cursor:pointer">
      <svg viewBox="0 0 24 32" width="28" height="36" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 0C5.9 0 1 4.9 1 11c0 7.7 11 20.5 11 20.5S23 18.7 23 11C23 4.9 18.1 0 12 0z" fill="#EA4335" stroke="#B31412" stroke-width="1.3"/>
        <circle cx="12" cy="11" r="4.2" fill="#FFFFFF" stroke="#991B1B" stroke-width="0.9"/>
      </svg>
    </div>
  `;
}

function criarCamadaCoropleticaPersistente() {
  if (!state.map || !window.L) return;

  if (!state.map.getPane("yaseSectorPane")) {
    const pSector = state.map.createPane("yaseSectorPane");
    pSector.style.zIndex = "420";
    pSector.style.mixBlendMode = "multiply";
  }
  if (!state.map.getPane("yaseRoadsPane")) {
    const pRoads = state.map.createPane("yaseRoadsPane");
    pRoads.style.zIndex = "435";
    pRoads.style.pointerEvents = "none";
  }
  if (!state.map.getPane("yasePinsPane")) {
    const pPins = state.map.createPane("yasePinsPane");
    pPins.style.zIndex = "620";
  }

  if (!state.sectorsLayer) {
    state.sectorsLayer = window.L.geoJSON(null, {
      pane: "yaseSectorPane",
      style: (feature) => {
        const p = feature?.properties || {};
        return {
          color: p.strokeColor || "rgba(255, 255, 255, 0.35)",
          weight: 0.65,
          opacity: 0.55,
          fillColor: p.fillColor || "#dc2626",
          fillOpacity: p.fillOpacity ?? 0.4,
        };
      },
      onEachFeature: (feature, layer) => {
        const p = feature?.properties || {};
        const baseOp = p.fillOpacity ?? 0.4;
        layer.on({
          mouseover: (ev) => {
            ev.target.setStyle({ weight: 1.8, color: "#0f172a", opacity: 0.75, fillOpacity: Math.min(0.88, baseOp + 0.14) });
          },
          mouseout: (ev) => {
            state.sectorsLayer?.resetStyle(ev.target);
          },
        });
        layer.bindTooltip(
          `<div style="font-family:sans-serif;min-width:175px">
            <strong>${esc(p.bairroNome || "Bairro")}</strong>
            <div style="font-size:11px;color:#475569">${esc(p.cidadeLabel || "")}</div>
            <div style="font-size:11px;margin-top:3px">${
              Number(p.cnpjsCount || 0) > 0
                ? `Atendido: <b>${esc(p.cnpjsCount)}</b> CNPJ(s) (${esc(p.percentual ?? 0)}%)`
                : `<span style="color:#dc2626;font-weight:700">Região não atendida (0 pedidos)</span>`
            }</div>
          </div>`,
          { sticky: true },
        );
      },
    }).addTo(state.map);
  }

  if (!state.roadsLayer) {
    state.roadsLayer = window.L.geoJSON(null, {
      pane: "yaseRoadsPane",
      interactive: false,
      style: (feature) => {
        const hw = String(feature?.properties?.highway || "");
        if (hw === "motorway" || hw === "trunk") {
          return { color: "#fda4af", weight: 2.6, opacity: 0.88 };
        }
        return { color: "#fef9c3", weight: 1.7, opacity: 0.8 };
      },
    }).addTo(state.map);
  }

  if (!state.pinsLayer) {
    state.pinsLayer = window.L.layerGroup([], { pane: "yasePinsPane" }).addTo(state.map);
  }

  state.map.on("click", (e) => {
    if (!state.streetViewMode || !e?.latlng) return;
    const svLat = Number(e.latlng.lat).toFixed(6);
    const svLng = Number(e.latlng.lng).toFixed(6);
    const svUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${svLat},${svLng}`;
    window.open(svUrl, "_blank", "noopener,noreferrer");
    mostrarToast(`Abrindo Street View em ${svLat}, ${svLng}...`, "info");
  });
}

async function inicializarMapaEleicoes2D() {
  const el = document.getElementById("mapaCalorBairros");
  if (!el || !window.L || state.map || state.mapInitializing) return;
  state.mapInitializing = true;

  try {
    state.map = window.L.map(el, {
      center: BRAZIL_CENTER_LATLNG,
      zoom: 4,
      minZoom: 3,
      maxZoom: 19,
      zoomControl: false,
      preferCanvas: true,
    });

    window.L.control.zoom({ position: "topright" }).addTo(state.map);

    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      subdomains: "abc",
      maxZoom: 19,
    }).addTo(state.map);

    criarCamadaCoropleticaPersistente();

    state.mapLoaded = true;

    if (typeof ResizeObserver === "function" && !state.mapResizeObserver) {
      state.mapResizeObserver = new ResizeObserver(() => {
        state.map?.invalidateSize({ animate: false });
      });
      state.mapResizeObserver.observe(el);
    }

    window.__yaseHeatmapState = () => ({
      engine: "leaflet+turf-choropleth",
      hasTurf: Boolean(window.turf),
      hasPerimeterOutline: false,
      sectorsCount: state.ultimoResumoHeatmap?.totalPoligonos || 0,
      servedSectorsCount: state.ultimoResumoHeatmap?.bairrosComVenda || 0,
      unservedSectorsCount: Math.max(
        0,
        (state.ultimoResumoHeatmap?.totalPoligonos || 0) - (state.ultimoResumoHeatmap?.bairrosComVenda || 0),
      ),
      pointCount: state.ultimoResumoHeatmap?.renderRecordsCount || 0,
      citiesUsed: (state.cidadesAtendidas || []).map((c) => c.munKey),
      omittedInvalidCnpj: state.ultimaAuditoriaExcecoes.omittedInvalidCnpj,
      omittedMissingGeoOrAddr: state.ultimaAuditoriaExcecoes.omittedMissingGeoOrAddr,
    });

    renderizarMapaCalorAutomatico({ fit: true });
  } finally {
    state.mapInitializing = false;
  }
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

/* ============================================================================
 * RENDERIZAÇÃO PERSISTENTE (LEAFLET + TURF.JS) — DISPERSÃO NACIONAL E PERÍMETRO
 * ========================================================================== */

function getTargetCitiesForMap() {
  // Usa estritamente cidades vindas das demandas finalizadas de "Cargas, Logística e Saída"
  const cities = state.cidadesAtendidas || [];
  const merged = [];
  const seen = new Set();

  for (const c of cities) {
    if (!c?.munKey || seen.has(c.munKey)) continue;
    seen.add(c.munKey);
    merged.push(c);
  }

  if (state.selectedMunicipio === "TODOS") {
    return merged;
  }
  const hit = merged.find((c) => c.munKey === state.selectedMunicipio);
  return hit ? [hit] : merged;
}

function focarBairrosNoMapa(features, fallbackCenter = null) {
  if (!state.map || !state.mapLoaded || !window.L) return;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  if (window.turf && Array.isArray(features) && features.length > 0) {
    try {
      const fc = window.turf.featureCollection(features.filter((f) => f?.geometry));
      if (fc.features.length > 0) {
        const bb = window.turf.bbox(fc);
        if (Array.isArray(bb) && bb.length === 4 && bb.every(Number.isFinite)) {
          [minX, minY, maxX, maxY] = bb;
        }
      }
    } catch {
      // fallback manual abaixo
    }
  }

  if (!Number.isFinite(minX)) {
    for (const f of features || []) {
      const bb = getGeometryBbox(f.geometry);
      if (!bb) continue;
      if (bb.minX < minX) minX = bb.minX;
      if (bb.maxX > maxX) maxX = bb.maxX;
      if (bb.minY < minY) minY = bb.minY;
      if (bb.maxY > maxY) maxY = bb.maxY;
    }
  }

  if (Number.isFinite(minX)) {
    const samePoint = Math.abs(maxX - minX) < 1e-4 && Math.abs(maxY - minY) < 1e-4;
    if (samePoint) {
      state.map.flyTo([minY, minX], 13, { animate: true, duration: 0.7 });
      return;
    }
    const bounds = window.L.latLngBounds([
      [minY, minX],
      [maxY, maxX],
    ]);
    state.map.fitBounds(bounds, { padding: [45, 45], maxZoom: 14, animate: true });
  } else if (fallbackCenter && isValidBrazilCoordinate(fallbackCenter.lat, fallbackCenter.lng)) {
    state.map.flyTo([fallbackCenter.lat, fallbackCenter.lng], 12, { animate: true, duration: 0.7 });
  }
}

function atualizarLegendaDinamicaMapa(focusCity, resumo) {
  const legendCard = document.getElementById("mapaLegendaDinamica");
  if (legendCard) legendCard.classList.remove("hidden");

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
  const fSemVendaEl = document.getElementById("legendaFaixaSemVenda");
  const resEl = document.getElementById("legendaRotaResumo");

  if (titEl) {
    titEl.textContent = focusCity
      ? `${focusCity.municipio}/${focusCity.uf}`
      : "Cobertura Coroplética";
  }
  if (fLiderEl) fLiderEl.textContent = legend.faixas.lider;
  if (fForteEl) fForteEl.textContent = legend.faixas.forte;
  if (fMedioEl) fMedioEl.textContent = legend.faixas.medio;
  if (fBaixoEl) fBaixoEl.textContent = legend.faixas.baixo;
  if (fMenorEl) fMenorEl.textContent = legend.faixas.menor;
  if (fSemVendaEl) fSemVendaEl.textContent = legend.faixas.semVenda || "0";
  if (resEl) {
    resEl.textContent = `${resumo?.totalCnpjs || 0} CNPJ(s) de Cargas • ${resumo?.bairrosComVenda || 0} bairro(s) atendido(s)`;
  }
}

function renderizarMapaCalorAutomatico({ fit = false } = {}) {
  const targetCities = getTargetCitiesForMap();
  const focusCity = targetCities[0] || state.topServedCity || null;
  const searchFiltro = normalizarNomeBairro(document.getElementById("filtroBuscaBairro")?.value || "");

  // 1) Validação estrita exclusiva das demandas finalizadas de "Cargas, Logística e Saída"
  const { validRecords, omittedInvalidCnpj, omittedMissingGeoOrAddr } = extractUniqueValidRenderableCnpjs(
    state.registrosReaisEmpresa || [],
  );
  state.ultimaAuditoriaExcecoes = { omittedInvalidCnpj, omittedMissingGeoOrAddr };

  const focusOfficialGeom = focusCity
    ? (state.officialPerimeterCache[focusCity.munKey] || state.cityContourCache[focusCity.munKey] || null)
    : null;

  if (focusCity && !focusOfficialGeom && !state.cityBairrosPromises[focusCity.munKey]) {
    carregarPerimetroOficialCidade(focusCity).then((geom) => {
      if (geom) renderizarMapaCalorAutomatico({ fit: false });
    });
  }

  let renderRecords = validRecords;
  const citiesToRender = targetCities;

  if (searchFiltro) {
    renderRecords = renderRecords.filter(
      (r) =>
        normalizarNomeBairro(r.bairro).includes(searchFiltro) ||
        normalizarNomeBairro(r.cidade).includes(searchFiltro) ||
        normalizarNomeBairro(r.cliente).includes(searchFiltro),
    );
  }

  const titMapa = document.getElementById("tituloMapaRotaAtiva");
  if (titMapa) {
    titMapa.textContent = focusCity
      ? `${focusCity.municipio}${focusCity.uf ? `/${focusCity.uf}` : ""}`
      : "Aguardando Cargas Finalizadas";
  }

  const allFeatures = [];
  const allRoadFeatures = [];
  const focusFeatures = [];
  const focusContours = [];
  const contourFeatures = [];
  let totalCnpjsBairros = 0;
  let bairrosComVendaAll = 0;
  let maxCnpjsAll = 0;
  let fidSeq = 1;
  let bairroLider = null;

  for (const city of citiesToRender) {
    const cityRoute = { municipio: city.municipio, uf: city.uf };
    const cityRecords = renderRecords.filter((r) => recordMatchesRotaAtiva(r, cityRoute));
    const anchorCenter = state.cityCenterCache[city.munKey] || city.center || null;
    const rawAttended = buildAttendedBairroNodesFromRecords(cityRecords);
    const attendedNodes = rawAttended.filter(
      (n) => !anchorCenter || Math.hypot(n.lng - anchorCenter.lng, n.lat - anchorCenter.lat) <= 0.11,
    );

    const cachedRoads = state.cityRoadsCache[city.munKey];
    if (Array.isArray(cachedRoads) && cachedRoads.length > 0) {
      allRoadFeatures.push(...cachedRoads);
    }

    let meshBairros = state.cityBairrosOsmCache[city.munKey];
    let contourGeom = state.officialPerimeterCache[city.munKey] || state.cityContourCache[city.munKey] || null;
    const officialSites = state.officialSitesCache[city.munKey] || [];
    if (!state.cityBairrosOsmDone[city.munKey] && !state.cityBairrosPromises[city.munKey]) {
      carregarBairrosOsmCidade(city, attendedNodes, cityRecords);
    }
    if (!Array.isArray(meshBairros) || !meshBairros.length) {
      const clientPts = cityRecords
        .filter((r) => !anchorCenter || Math.hypot(r.lng - anchorCenter.lng, r.lat - anchorCenter.lat) <= 0.11)
        .map((r) => ({ lat: r.lat, lng: r.lng }));
      contourGeom = contourGeom || buildConcaveUrbanContourFromPoints([...clientPts, ...attendedNodes], window.turf || null);
      const combinedInitial = [...officialSites, ...attendedNodes];
      meshBairros = buildUrbanBairroCellsFromOsmNodes(combinedInitial, contourGeom, window.turf || null);
    }

    // Evita contornos duplicados ou sobrepostos dentro de outra cidade já contornada
    const jaContornado = contourFeatures.some((f) => {
      const a = getGeometryBbox(f.geometry);
      const b = getGeometryBbox(contourGeom);
      return a && b && Math.hypot(a.cx - b.cx, a.cy - b.cy) < 0.03;
    });
    if (contourGeom && jaContornado) {
      contourGeom = null;
    }

    // Caso a cidade atendida tenha polígono de perímetro mas ainda não tenha subdivisão de bairros, preenche o polígono oficial em coroplético
    if ((!Array.isArray(meshBairros) || !meshBairros.length) && contourGeom && cityRecords.length > 0) {
      const bbContour = getGeometryBbox(contourGeom);
      if (bbContour) {
        meshBairros = [
          {
            name: city.municipio,
            slug: city.munSlug || normalizarSlugBairro(city.municipio),
            geometry: contourGeom,
            bbox: bbContour,
            sourceType: "city_official_choropleth",
          },
        ];
      }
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

    totalCnpjsBairros += agg.totalCnpjsRota;
    bairrosComVendaAll += agg.bairrosComVenda;
    if (agg.maxCnpjsBairro > maxCnpjsAll) maxCnpjsAll = agg.maxCnpjsBairro;

    for (const feat of agg.features) {
      const bNome = feat.properties?.bairroNome || "";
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

  const cidadesDistintas = new Set(
    renderRecords.map((r) => `${normalizarSlugBairro(r.cidade)}|${String(r.uf || "").toUpperCase()}`).filter((k) => !k.startsWith("|")),
  ).size;

  state.ultimoResumoHeatmap = {
    totalCnpjs: renderRecords.length,
    renderRecordsCount: renderRecords.length,
    cidadesComVenda: cidadesDistintas,
    bairrosComVenda: bairrosComVendaAll,
    maxCnpjsBairro: maxCnpjsAll,
    totalPoligonos: allFeatures.length,
    bairroLider,
    uniqueRecords: renderRecords,
    features: allFeatures,
    focusFeatures,
    focusContours,
    focusCity,
  };

  if (state.map && state.mapLoaded) {
    const secSig = allFeatures
      .map((f) => `${f.id}:${f.properties?.bairroNome}:${f.properties?.cnpjsCount}:${f.properties?.fillColor}:${f.properties?.fillOpacity}`)
      .join("|");
    if (state.sectorsLayer && secSig !== state.lastSectorsSignature && (allFeatures.length > 0 || !state.lastSectorsSignature)) {
      state.lastSectorsSignature = secSig;
      state.sectorsLayer.clearLayers();
      if (allFeatures.length > 0) {
        state.sectorsLayer.addData({ type: "FeatureCollection", features: allFeatures });
      }
    }

    const roadSig = `${citiesToRender.map((c) => c.munKey).join(",")}:${allRoadFeatures.length}`;
    if (state.roadsLayer && roadSig !== state.lastRoadsSignature) {
      state.lastRoadsSignature = roadSig;
      state.roadsLayer.clearLayers();
      if (allRoadFeatures.length > 0) {
        state.roadsLayer.addData({ type: "FeatureCollection", features: allRoadFeatures });
      }
    }

    const cachedFocusCenter = focusCity ? (focusCity.center || state.cityCenterCache[focusCity.munKey] || null) : null;
    if (fit || !state.initialAutoFitDone) {
      const targetViewFeatures =
        contourFeatures.length > 0 ? contourFeatures : focusFeatures;
      if (targetViewFeatures.length > 0) {
        state.initialAutoFitDone = true;
        focarBairrosNoMapa(targetViewFeatures, cachedFocusCenter);
      } else if (renderRecords.length > 0) {
        const ptFeats = renderRecords.map((r) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [r.lng, r.lat] },
        }));
        state.initialAutoFitDone = true;
        focarBairrosNoMapa(ptFeats, cachedFocusCenter);
      } else if (cachedFocusCenter) {
        state.initialAutoFitDone = true;
        focarBairrosNoMapa([], cachedFocusCenter);
      }
    }
  }

  atualizarLegendaDinamicaMapa(focusCity, state.ultimoResumoHeatmap);
  renderizarPinsEnderecosVendas(renderRecords);
  renderizarKpis();

  const statusEl = document.getElementById("statusGeocodificacao");
  if (statusEl) {
    const omittedTotal = omittedInvalidCnpj + omittedMissingGeoOrAddr;
    const omittedNote = omittedTotal > 0 ? ` • ${omittedTotal} omitido(s) (CNPJ inválido ou sem geo)` : "";
    statusEl.textContent = renderRecords.length > 0
      ? `${renderRecords.length} CNPJ(s) de Cargas finalizadas em ${cidadesDistintas} cidade(s) • Azul gradual = atendido, Vermelho = não atendido${omittedNote}.`
      : `Aguardando demandas finalizadas na tela Cargas com CNPJ válido e coordenadas no Brasil${omittedNote}.`;
  }
}

/* ============================================================================
 * PINOS DE ENDEREÇO (GOOGLE MAPS VERMELHO NO LEAFLET)
 * ========================================================================== */

function renderizarPinsEnderecosVendas(uniqueRecords = null) {
  if (!state.map || !state.mapLoaded || !state.pinsLayer || !window.L) return;
  state.pinsLayer.clearLayers();
  if (!state.enderecosAtivos) return;

  const base = Array.isArray(uniqueRecords)
    ? uniqueRecords
    : state.ultimoResumoHeatmap?.uniqueRecords || [];
  const searchBairro = normalizarNomeBairro(document.getElementById("filtroBuscaBairro")?.value || "");
  const pinIcon = window.L.divIcon({
    className: "yase-gmaps-pin-icon",
    html: criarHtmlPinoGoogleMaps(),
    iconSize: [28, 36],
    iconAnchor: [14, 34],
  });

  for (const item of base.slice(0, 1500)) {
    if (!isValidBrazilCoordinate(item.lat, item.lng)) continue;
    if (
      searchBairro &&
      !normalizarNomeBairro(item.bairro).includes(searchBairro) &&
      !normalizarNomeBairro(item.cidade).includes(searchBairro)
    ) {
      continue;
    }

    const streetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${Number(item.lat).toFixed(6)},${Number(item.lng).toFixed(6)}`;
    const popupHtml = `
      <div style="min-width:225px;max-width:300px;font-family:sans-serif;padding:2px 0">
        <p style="font-size:13px;font-weight:900;color:#0f172a;margin:0 0 4px">${esc(item.cliente || "Empresa atendida")}</p>
        <div style="font-size:11px;color:#334155">CNPJ: <strong style="color:#047857">${esc(formatCnpjDigits(item.cnpj14 || item.cnpj) || "-")}</strong></div>
        <div style="font-size:11px;color:#334155;margin-top:2px">Endereço: <strong>${esc(item.endereco || item.bairro || "-")}</strong></div>
        <div style="font-size:11px;color:#64748b;margin-top:1px">${esc(item.bairro || "-")} • ${esc([item.cidade, item.uf].filter(Boolean).join("/"))}</div>
        <a
          href="${streetViewUrl}"
          target="_blank"
          rel="noopener noreferrer"
          style="display:inline-flex;align-items:center;gap:6px;margin-top:8px;padding:6px 10px;border-radius:8px;background:#FACC15;color:#0f172a;font-size:11px;font-weight:900;text-decoration:none"
        >
          <i class="fa-solid fa-street-view"></i> Ver Rua (Street View)
        </a>
      </div>
    `;

    const marker = window.L.marker([item.lat, item.lng], {
      pane: "yasePinsPane",
      icon: pinIcon,
    });
    marker.bindPopup(popupHtml);
    marker.addTo(state.pinsLayer);
  }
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
    const qtd = (state.ultimoResumoHeatmap?.uniqueRecords || []).filter((r) => isValidBrazilCoordinate(r.lat, r.lng)).length;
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
      ? "absolute bottom-6 right-3 z-[1100] w-11 h-11 rounded-xl border-2 border-amber-400 bg-amber-400 text-slate-950 shadow-2xl ring-4 ring-amber-400/35 flex items-center justify-center transition-all"
      : "absolute bottom-6 right-3 z-[1100] w-11 h-11 rounded-xl border border-amber-500/50 bg-white/95 hover:bg-amber-50 text-amber-500 shadow-2xl flex items-center justify-center transition-all group";
  }
  const mapContainer = state.map?.getContainer?.();
  if (mapContainer) {
    mapContainer.style.cursor = state.streetViewMode ? "crosshair" : "";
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
    for (const carga of pendentesGeo.slice(0, 25)) {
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
    state.map?.flyTo(BRAZIL_CENTER_LATLNG, 4, { animate: true, duration: 0.7 });
  });
  document.getElementById("btnCentralizarMapa")?.addEventListener("click", () => {
    const r = state.ultimoResumoHeatmap;
    const alvos = r?.focusContours?.length
      ? r.focusContours
      : r?.focusFeatures?.length
        ? r.focusFeatures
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

    const tabBtn = e.target.closest("[data-cobertura-tab]");
    if (tabBtn) {
      const tab = tabBtn.getAttribute("data-cobertura-tab");
      switchCoberturaTab(tab);
      if (tab === "mapa") {
        state.selectedMunicipio = "TODOS";
        renderizarMapaCalorAutomatico({ fit: true });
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
