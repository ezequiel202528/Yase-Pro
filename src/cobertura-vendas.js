import {
  DEFAULT_COVERAGE_WINDOW_MONTHS,
  MIN_ATTENDANCES_FOR_BLUE,
  aggregateCnpjsForRotaAtiva,
  buildGreenLegendModel,
  clipOfficialBairrosToUrbanPerimeter,
  detectTopServedCitiesFromRecords,
  extractUniqueValidRenderableCnpjs,
  filterRecordsForCoverageWindow,
  formatCnpjDigits,
  getGeometryBbox,
  isValidBrazilCoordinate,
  isValidCnpjStrict,
  normalizarNomeBairro,
  normalizarSlugBairro,
  normalizarTextoBasico,
  parseIbgeMunicipiosResponse,
  parseOfficialBairrosGeoJson,
  recordMatchesRotaAtiva,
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
  coverageWindowMonths: DEFAULT_COVERAGE_WINDOW_MONTHS, // 12 meses ativos ou 0 (todo histórico)
  registrosReaisEmpresa: [],
  cidadesAtendidas: [],
  topServedCity: null,
  vendedoresTerceirizados: [],
  cargasTerceirizadasBrutas: [],
  terceirizadasCidades: [],
  terceirizadaGeoCache: {},
  terceirizadaGeoDone: {},
  terceirizadaGeoPromises: {},
  cityBairrosOsmCache: {},
  cityContourCache: {},
  cityCenterCache: {},
  cityBairrosOsmDone: {},
  cityBairrosPromises: {},
  officialPerimeterCache: {},
  ibgeMunicipiosCache: {},
  supabaseMalhasMeta: {},
  supabaseMalhasLoaded: false,
  initialAutoFitDone: false,
  realtimeChannel: null,
  dbRealtimeChannel: null,
  map: null,
  mapLoaded: false,
  mapInitializing: false,
  sectorsLayer: null,
  terceirizadoLayer: null,
  pinsLayer: null,
  lastSectorsSignature: "",
  lastTerceirizadoSignature: "",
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

function parseOverpassBairrosOficiaisJson(json, anchorCenter = null) {
  const elements = Array.isArray(json?.elements) ? json.elements : [];
  const osmPolygons = [];
  const seenPolySlugs = new Set();
  const inUrbanRadius = (lat, lng) => {
    if (!anchorCenter) return true;
    return Math.hypot(Number(lng) - anchorCenter.lng, Number(lat) - anchorCenter.lat) <= 0.16;
  };

  for (const el of elements) {
    const tags = el?.tags || {};
    const ehBairroPoly =
      (tags.boundary === "administrative" && (tags.admin_level === "9" || tags.admin_level === "10")) ||
      /^(suburb|neighbourhood|quarter)$/i.test(String(tags.place || ""));
    if (!ehBairroPoly || (el.type !== "way" && el.type !== "relation")) continue;

    const name = String(tags.name || "").trim();
    const slug = normalizarSlugBairro(name);
    if (!name || !slug || seenPolySlugs.has(slug)) continue;

    const rawGeoms =
      el.type === "way" && Array.isArray(el.geometry)
        ? [el.geometry]
        : el.type === "relation" && Array.isArray(el.members)
          ? el.members
              .filter((m) => m?.type === "way" && m.role !== "inner" && Array.isArray(m.geometry))
              .map((m) => m.geometry)
          : [];
    const rings = stitchOverpassWays(rawGeoms);
    if (!rings.length) continue;

    const geometry =
      rings.length === 1
        ? { type: "Polygon", coordinates: [rings[0]] }
        : { type: "MultiPolygon", coordinates: rings.map((r) => [r]) };
    const bbox = getGeometryBbox(geometry);
    if (
      bbox &&
      bbox.maxX - bbox.minX <= 0.18 &&
      bbox.maxY - bbox.minY <= 0.18 &&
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
    }
  }

  return osmPolygons;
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

const OFFICIAL_BAIRROS_FILES = {
  "cascavel|PR": "/geojson/cascavel-bairros-oficiais.geojson",
};

const OFFICIAL_PERIMETER_FILES = {
  "cascavel|PR": "/geojson/cascavel-perimetro-urbano.geojson",
};

const KNOWN_IBGE_CODES = {
  "cascavel|PR": "4104808",
};

async function resolverCodigoIbgeMunicipio(cityObj) {
  if (!cityObj?.munKey) return null;
  if (cityObj.codigo_ibge) return String(cityObj.codigo_ibge).trim();
  if (KNOWN_IBGE_CODES[cityObj.munKey]) return KNOWN_IBGE_CODES[cityObj.munKey];

  const uf = String(cityObj.uf || "").trim().toUpperCase();
  const slugTarget = cityObj.munSlug || normalizarSlugBairro(cityObj.municipio);
  if (!uf || !slugTarget) return null;

  if (!state.ibgeMunicipiosCache[uf]) {
    try {
      const lsKey = `yase_ibge_muns_${uf}`;
      const cached = loadJsonCache(lsKey);
      if (Array.isArray(cached) && cached.length) {
        state.ibgeMunicipiosCache[uf] = cached;
      } else {
        const res = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${encodeURIComponent(uf)}/municipios`);
        if (res.ok) {
          const rows = await res.json();
          const parsed = parseIbgeMunicipiosResponse(rows);
          state.ibgeMunicipiosCache[uf] = parsed;
          saveJsonCache(lsKey, parsed);
        }
      }
    } catch {
      state.ibgeMunicipiosCache[uf] = [];
    }
  }

  const list = state.ibgeMunicipiosCache[uf] || [];
  const hit = list.find((m) => normalizarSlugBairro(m.municipio) === slugTarget);
  return hit?.codigo_ibge || null;
}

async function carregarPerimetroOficialCidade(cityObj) {
  if (!cityObj?.munKey) return null;
  const code = cityObj.munKey;
  if (state.officialPerimeterCache[code]) return state.officialPerimeterCache[code];

  const fileUrl =
    OFFICIAL_PERIMETER_FILES[code] ||
    (cityObj.munSlug === "cascavel" && (!cityObj.uf || cityObj.uf === "PR")
      ? OFFICIAL_PERIMETER_FILES["cascavel|PR"]
      : null);

  let gj = null;
  if (fileUrl) {
    try {
      const res = await fetch(fileUrl, { headers: { Accept: "application/json" } });
      if (res.ok) gj = await res.json();
    } catch {
      gj = null;
    }
  }

  if (!gj) {
    const cdMun = await resolverCodigoIbgeMunicipio(cityObj);
    if (cdMun) {
      try {
        const wfsUrl = `https://geoservicos.ibge.gov.br/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=CGMAT:qg_2022_705_areaurbanapormunicipiopfc_agreg&CQL_FILTER=${encodeURIComponent(`cd_mun='${cdMun}'`)}&outputFormat=application/json`;
        const res = await fetch(wfsUrl, { headers: { Accept: "application/json" } });
        if (res.ok) gj = await res.json();
      } catch {
        gj = null;
      }
    }
  }

  const feats = Array.isArray(gj?.features) ? gj.features : [];
  const polyFeat = feats.find((f) => f?.geometry?.type === "Polygon" || f?.geometry?.type === "MultiPolygon");
  const geom = polyFeat?.geometry || gj?.geometry || null;

  if (geom && (geom.type === "Polygon" || geom.type === "MultiPolygon")) {
    state.officialPerimeterCache[code] = geom;
    state.cityContourCache[code] = geom;
    const bb = getGeometryBbox(geom);
    if (bb) state.cityCenterCache[code] = { lat: bb.cy, lng: bb.cx };
    return geom;
  }
  return null;
}

async function loadSupabaseMalhasMeta(force = false) {
  if (!state.sb || (state.supabaseMalhasLoaded && !force)) return state.supabaseMalhasMeta;
  try {
    const { data, error } = await state.sb
      .from("cobertura_malhas_ibge")
      .select("mun_key, ibge_ano, ibge_layer_ref, atualizado_em");
    if (!error && Array.isArray(data)) {
      const next = {};
      for (const row of data) {
        if (row?.mun_key) next[row.mun_key] = row;
      }
      state.supabaseMalhasMeta = next;
    }
  } catch {
    // Tabela opcional caso migration ainda não tenha sido aplicada
  } finally {
    state.supabaseMalhasLoaded = true;
  }
  return state.supabaseMalhasMeta;
}

async function carregarBairrosOsmCidade(cityObj) {
  if (!cityObj?.munKey) return [];
  const code = cityObj.munKey;

  if (
    (Array.isArray(state.cityBairrosOsmCache[code]) && state.cityBairrosOsmCache[code].length > 0) ||
    state.cityBairrosOsmDone[code]
  ) {
    return state.cityBairrosOsmCache[code] || [];
  }
  if (state.cityBairrosPromises[code]) {
    return state.cityBairrosPromises[code];
  }

  const task = (async () => {
    await loadSupabaseMalhasMeta();
    const sbMeta = state.supabaseMalhasMeta?.[code] || null;

    const idbKey = `bairros_oficiais_ibge_v1_${code}`;
    const cached = await readGeoIdb(idbKey);
    const idbMatchesSupabase = !sbMeta
      ? true
      : (cached?.supabaseUpdatedAt === sbMeta.atualizado_em && Number(cached?.ibgeAno || 0) === Number(sbMeta.ibge_ano || 0));

    if (idbMatchesSupabase && Array.isArray(cached?.cells) && cached.cells.length > 0) {
      state.cityBairrosOsmCache[code] = cached.cells;
      if (cached.contour) {
        state.cityContourCache[code] = cached.contour;
        const bb = getGeometryBbox(cached.contour);
        if (bb) state.cityCenterCache[code] = { lat: bb.cy, lng: bb.cx };
      }
      state.cityBairrosOsmDone[code] = true;
      return cached.cells;
    }

    let officialGeom = null;
    let bairrosOficiais = [];
    let cacheMetaExtras = null;

    // 0) Fonte primária em nuvem: malha oficial armazenada no Supabase (atualizável pelo Painel Admin sem redeploy)
    if (sbMeta && state.sb) {
      try {
        const { data: row, error } = await state.sb
          .from("cobertura_malhas_ibge")
          .select("bairros_geojson, perimetro_geojson, ibge_ano, ibge_layer_ref, atualizado_em")
          .eq("mun_key", code)
          .maybeSingle();
        if (!error && row?.bairros_geojson) {
          bairrosOficiais = parseOfficialBairrosGeoJson(row.bairros_geojson, "ibge_supabase_cache");
          if (row.perimetro_geojson) {
            const pFeats = Array.isArray(row.perimetro_geojson?.features) ? row.perimetro_geojson.features : [];
            const pPoly = pFeats.find((f) => f?.geometry?.type === "Polygon" || f?.geometry?.type === "MultiPolygon");
            const pGeom = pPoly?.geometry || row.perimetro_geojson?.geometry || null;
            if (pGeom && (pGeom.type === "Polygon" || pGeom.type === "MultiPolygon")) {
              officialGeom = pGeom;
              state.officialPerimeterCache[code] = pGeom;
              state.cityContourCache[code] = pGeom;
              const bb = getGeometryBbox(pGeom);
              if (bb) state.cityCenterCache[code] = { lat: bb.cy, lng: bb.cx };
            }
          }
          if (bairrosOficiais.length > 0) {
            cacheMetaExtras = {
              supabaseUpdatedAt: row.atualizado_em,
              ibgeAno: Number(row.ibge_ano || 0),
            };
          }
        }
      } catch {
        bairrosOficiais = [];
      }
    }

    if (!officialGeom) {
      officialGeom = await carregarPerimetroOficialCidade(cityObj);
    }

    // 1) Fallback local estático: GeoJSON oficial de bairros (ex.: Cascavel - PR / IBGE Censo 2022)
    const localUrl =
      OFFICIAL_BAIRROS_FILES[code] ||
      (cityObj.munSlug === "cascavel" && (!cityObj.uf || cityObj.uf === "PR")
        ? OFFICIAL_BAIRROS_FILES["cascavel|PR"]
        : null);
    if (!bairrosOficiais.length && localUrl) {
      try {
        const res = await fetch(localUrl, { headers: { Accept: "application/json" } });
        if (res.ok) {
          const gj = await res.json();
          bairrosOficiais = parseOfficialBairrosGeoJson(gj, "ibge_official_geojson");
        }
      } catch {
        bairrosOficiais = [];
      }
    }

    // 2) Fonte oficial dinâmica nacional: IBGE Censo 2022 WFS (multipolígonos oficiais por município)
    if (!bairrosOficiais.length) {
      const cdMun = await resolverCodigoIbgeMunicipio(cityObj);
      if (cdMun) {
        try {
          const wfsBairrosUrl = `https://geoservicos.ibge.gov.br/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=CGMAT:qg_2022_650_bairro_agreg&CQL_FILTER=${encodeURIComponent(`cd_mun='${cdMun}'`)}&outputFormat=application/json`;
          const res = await fetch(wfsBairrosUrl, { headers: { Accept: "application/json" } });
          if (res.ok) {
            const gj = await res.json();
            bairrosOficiais = parseOfficialBairrosGeoJson(gj, "ibge_wfs_censo2022");
          }
        } catch {
          bairrosOficiais = [];
        }
      }
    }

    // 3) Fallback oficial: limites administrativos OSM/Overpass (exclusivamente polígonos/multipolígonos reais)
    let anchorCenter = state.cityCenterCache[code] || cityObj.center || null;
    if (!bairrosOficiais.length) {
      if (!anchorCenter && cityObj?.municipio) {
        anchorCenter = await geocodeLocation(`${cityObj.municipio}, ${cityObj.uf}, Brasil`);
        if (anchorCenter) {
          state.cityCenterCache[code] = anchorCenter;
          cityObj.center = anchorCenter;
        }
      }

      if (anchorCenter) {
        const south = (anchorCenter.lat - 0.11).toFixed(5);
        const north = (anchorCenter.lat + 0.11).toFixed(5);
        const west = (anchorCenter.lng - 0.125).toFixed(5);
        const east = (anchorCenter.lng + 0.125).toFixed(5);
        const queryPoligonosBairros = `[out:json][timeout:18];(relation["boundary"="administrative"]["admin_level"~"9|10"](${south},${west},${north},${east});way["boundary"="administrative"]["admin_level"~"9|10"](${south},${west},${north},${east});relation["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});way["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east}););out geom;`;

        const endpoints = [
          "https://overpass-api.de/api/interpreter",
          "https://overpass.kumi.systems/api/interpreter",
        ];
        for (const ep of endpoints) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 16000);
          try {
            const res = await fetch(ep, {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
              body: `data=${encodeURIComponent(queryPoligonosBairros)}`,
              signal: ctrl.signal,
            });
            clearTimeout(timer);
            if (!res.ok) continue;
            const json = await res.json();
            if (json?.remark && /timed out|error/i.test(String(json.remark))) continue;
            const polys = parseOverpassBairrosOficiaisJson(json, anchorCenter);
            if (polys.length > 0) {
              bairrosOficiais = polys;
              break;
            }
          } catch {
            clearTimeout(timer);
          }
        }
      }
    }

    // Recorta exclusivamente no perímetro urbano oficial (quando veio de WFS/Overpass e não já da malha IBGE pré-recortada)
    if (bairrosOficiais.length > 0 && officialGeom && bairrosOficiais[0]?.sourceType !== "ibge_official_geojson") {
      bairrosOficiais = clipOfficialBairrosToUrbanPerimeter(bairrosOficiais, officialGeom, window.turf || null);
    }

    state.cityBairrosOsmDone[code] = true;
    if (bairrosOficiais.length > 0) {
      state.cityBairrosOsmCache[code] = bairrosOficiais;
      if (officialGeom) state.cityContourCache[code] = officialGeom;
      writeGeoIdb(idbKey, {
        cells: bairrosOficiais,
        contour: officialGeom || null,
        ...(cacheMetaExtras || {}),
      });
    }
    renderizarMapaCalorAutomatico({ fit: state.selectedMunicipio === code || state.selectedMunicipio === "TODOS" });
    return bairrosOficiais;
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
    let selectCols = cols;
    while (true) {
      let query = state.sb
        .from(tableName)
        .select(selectCols)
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
      if (error) {
        if (selectCols !== "*") {
          selectCols = "*";
          continue;
        }
        console.warn(`Erro ao paginar ${tableName}:`, error.message);
        break;
      }
      const rows = data || [];
      destino.push(...rows);
      if (rows.length < pageSize || destino.length >= 15000) break;
      offset += pageSize;
    }
  };

  await Promise.all([
    paginarTabela(
      "cargas_demandas",
      "id, cliente_id, cliente, cliente_cnpj, endereco_fiscal, bairro, cidade, uf, latitude, longitude, status, vendedor_id, vendedor_nome, itens, data_conclusao_oficina, data_criacao",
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

  // Carrega vendedores terceirizados cadastrados em usu_arios (com fallback seguro se migration ainda não aplicada)
  let terceirizadosRows = [];
  try {
    const vRes = await state.sb
      .from("usu_arios")
      .select("id, nome_completo, status, tipo_vendedor, cidade_atuacao, uf_atuacao")
      .eq("empresa_id", state.empresaId)
      .neq("status", "bloqueado");
    if (!vRes.error && Array.isArray(vRes.data)) {
      terceirizadosRows = vRes.data;
    }
  } catch {
    terceirizadosRows = [];
  }

  const tercById = new Map();
  const tercByNome = new Map();
  const vendedoresTerc = [];
  for (const v of terceirizadosRows) {
    if (String(v?.tipo_vendedor || "").toUpperCase() !== "TERCEIRIZADO") continue;
    const cidadeBase = String(v?.cidade_atuacao || "").trim();
    const ufBase = String(v?.uf_atuacao || "").trim().toUpperCase();
    const munSlug = normalizarSlugBairro(cidadeBase);
    if (!munSlug || ufBase.length !== 2) continue;
    const munKey = `${munSlug}|${ufBase}`;
    const entry = {
      id: String(v.id),
      nome: String(v.nome_completo || "Parceiro Terceirizado").trim(),
      cidade: cidadeBase,
      uf: ufBase,
      munSlug,
      munKey,
    };
    vendedoresTerc.push(entry);
    tercById.set(entry.id, entry);
    const nSlug = normalizarTextoBasico(entry.nome);
    if (nSlug && !tercByNome.has(nSlug)) tercByNome.set(nSlug, entry);
  }
  state.vendedoresTerceirizados = vendedoresTerc;

  // Índices de clientes ativos e inativos para respeitar perda/inativação no mapa
  const clientesById = new Map();
  const clientesByCnpj = new Map();
  const clientesByNome = new Map();
  const inactiveClientIds = new Set();
  const inactiveClientCnpjs = new Set();
  const inactiveClientNames = new Set();

  for (const cli of clientesRows) {
    const cliCnpj = sanitizeCnpjDigits(cli.cpf_cnpj);
    if (cli.ativo === false) {
      if (cli.id) inactiveClientIds.add(String(cli.id));
      if (cliCnpj.length === 14) inactiveClientCnpjs.add(cliCnpj);
      for (const n of [cli.nome_fantasia, cli.razao_social]) {
        const sl = normalizarTextoBasico(n);
        if (sl) inactiveClientNames.add(sl);
      }
      continue;
    }
    if (cli.id) clientesById.set(String(cli.id), cli);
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
  const cargasTerceirizadasBrutas = [];
  const seenCargaIds = new Set();
  for (const r of cargasRows) {
    const stNorm = normalizarTextoBasico(r.status);
    if (!stNorm.startsWith("concluid") && !stNorm.startsWith("finaliz")) continue;

    const tercMatch =
      (r.vendedor_id && tercById.get(String(r.vendedor_id))) ||
      (r.vendedor_nome && tercByNome.get(normalizarTextoBasico(r.vendedor_nome))) ||
      null;

    if (tercMatch) {
      let qtdExt = 0;
      if (Array.isArray(r.itens)) {
        for (const it of r.itens) {
          const q = Number(it?.qtd ?? it?.quantidade ?? 1);
          qtdExt += Number.isFinite(q) && q > 0 ? q : 1;
        }
      }
      cargasTerceirizadasBrutas.push({
        id: r.id,
        vendedorId: tercMatch.id,
        vendedorNome: tercMatch.nome,
        municipio: tercMatch.cidade,
        uf: tercMatch.uf,
        munSlug: tercMatch.munSlug,
        munKey: tercMatch.munKey,
        qtdExtintores: qtdExt,
        cliente_ativo: true,
        data_conclusao: r.data_conclusao_oficina || null,
        data_criacao: r.data_criacao || null,
        created_at: r.created_at || null,
        data_referencia: r.data_conclusao_oficina || r.data_criacao || r.created_at || null,
      });
    }

    const rawCnpj = sanitizeCnpjDigits(r.cliente_cnpj);
    const nomeSlug = normalizarTextoBasico(r.cliente);
    const ehClienteInativo =
      (r.cliente_id && inactiveClientIds.has(String(r.cliente_id))) ||
      (rawCnpj.length === 14 && inactiveClientCnpjs.has(rawCnpj)) ||
      (!r.cliente_id && rawCnpj.length !== 14 && nomeSlug && inactiveClientNames.has(nomeSlug));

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
      cliente_ativo: !ehClienteInativo,
      isTerceirizado: Boolean(tercMatch),
      terceirizadoMunKey: tercMatch?.munKey || null,
      endereco: String(r.endereco_fiscal || endCli || "").trim(),
      bairro: r.bairro || cliMatch?.bairro || "",
      cidade: r.cidade || cliMatch?.cidade || "",
      uf: r.uf || cliMatch?.uf || state.fiscal?.uf || "",
      latitude: latFinal,
      longitude: lngFinal,
      data_conclusao: r.data_conclusao_oficina || null,
      data_criacao: r.data_criacao || null,
      created_at: r.created_at || null,
      data_referencia: r.data_conclusao_oficina || r.data_criacao || r.created_at || null,
    };
    if (r.id) seenCargaIds.add(String(r.id));
    registrosBrutos.push(reg);
  }

  // Complementa com cargas finalizadas vindas da RPC caso alguma não tenha sido retornada na paginação
  for (const c of state.cargasFinalizadas || []) {
    if (c.id && seenCargaIds.has(String(c.id))) continue;
    if (!c.cidade && !c.cnpj) continue;
    const cCnpj = sanitizeCnpjDigits(c.cnpj);
    const cNome = normalizarTextoBasico(c.cliente);
    const ehInativo =
      (c.cliente_id && inactiveClientIds.has(String(c.cliente_id))) ||
      (cCnpj.length === 14 && inactiveClientCnpjs.has(cCnpj)) ||
      (!c.cliente_id && cCnpj.length !== 14 && cNome && inactiveClientNames.has(cNome));
    const cCoords = validBrCoord(c.latitude, c.longitude);
    registrosBrutos.push({
      id: c.id,
      cnpj: c.cnpj,
      cliente: c.cliente,
      cliente_ativo: !ehInativo,
      bairro: c.bairro,
      cidade: c.cidade,
      uf: c.uf || state.fiscal?.uf || "",
      latitude: cCoords.lat,
      longitude: cCoords.lng,
      data_conclusao: c.data_finalizacao || c.data_conclusao_oficina || c.data_conclusao || null,
      data_criacao: c.data_criacao || null,
      created_at: c.created_at || null,
      data_referencia: c.data_finalizacao || c.data_conclusao_oficina || c.data_conclusao || c.data_criacao || c.created_at || null,
    });
  }

  state.cargasFinalizadasCompletas = registrosBrutos;
  state.registrosReaisEmpresa = registrosBrutos;
  state.cargasTerceirizadasBrutas = cargasTerceirizadasBrutas;
  atualizarRankingCidadesAutomatico();
  return registrosBrutos;
}

function atualizarRankingCidadesAutomatico() {
  // Rankeia cidades de venda direta estritamente a partir dos CNPJs ativos válidos na janela configurada
  const directRaw = (state.registrosReaisEmpresa || []).filter((r) => !r.isTerceirizado);
  const activeRecords = filterRecordsForCoverageWindow(directRaw, {
    months: state.coverageWindowMonths,
  });
  const { validRecords } = extractUniqueValidRenderableCnpjs(activeRecords);
  const ranked = detectTopServedCitiesFromRecords(validRecords, "");
  state.cidadesAtendidas = ranked;
  state.topServedCity = ranked[0] || null;

  // Agrupa cidades atendidas por vendedores terceirizados com cargas retiradas na janela ativa
  const activeTerc = filterRecordsForCoverageWindow(state.cargasTerceirizadasBrutas || [], {
    months: state.coverageWindowMonths,
  });
  const tercMap = new Map();
  for (const c of activeTerc) {
    if (!c?.munKey) continue;
    let bucket = tercMap.get(c.munKey);
    if (!bucket) {
      bucket = {
        munKey: c.munKey,
        munSlug: c.munSlug,
        municipio: c.municipio,
        uf: c.uf,
        parceirosSet: new Set(),
        totalCargas: 0,
        totalExtintores: 0,
        isTerceirizada: true,
      };
      tercMap.set(c.munKey, bucket);
    }
    if (c.vendedorNome) bucket.parceirosSet.add(c.vendedorNome);
    bucket.totalCargas += 1;
    bucket.totalExtintores += Number(c.qtdExtintores || 0);
  }
  state.terceirizadasCidades = Array.from(tercMap.values())
    .map((b) => ({
      munKey: b.munKey,
      munSlug: b.munSlug,
      municipio: b.municipio,
      uf: b.uf,
      parceiros: Array.from(b.parceirosSet),
      totalCargas: b.totalCargas,
      totalExtintores: b.totalExtintores,
      isTerceirizada: true,
    }))
    .sort((a, b) => b.totalCargas - a.totalCargas);
}

async function carregarMalhaMunicipioTerceirizado(cityObj) {
  if (!cityObj?.munKey) return null;
  const code = cityObj.munKey;
  if (state.terceirizadaGeoCache[code] || state.terceirizadaGeoDone[code]) {
    return state.terceirizadaGeoCache[code] || null;
  }
  if (state.terceirizadaGeoPromises[code]) {
    return state.terceirizadaGeoPromises[code];
  }

  const task = (async () => {
    const idbKey = `malha_mun_terceirizado_v1_${code}`;
    const cached = await readGeoIdb(idbKey);
    if (cached?.geometry) {
      state.terceirizadaGeoCache[code] = cached.geometry;
      state.terceirizadaGeoDone[code] = true;
      return cached.geometry;
    }

    let geom = null;
    const cdMun = await resolverCodigoIbgeMunicipio(cityObj);
    if (cdMun) {
      const urls = [
        `https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${cdMun}?formato=application/vnd.geo+json&qualidade=intermediaria`,
        `https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${cdMun}?formato=application/vnd.geo+json`,
      ];
      for (const u of urls) {
        try {
          const res = await fetch(u, { headers: { Accept: "application/json, application/vnd.geo+json" } });
          if (!res.ok) continue;
          const gj = await res.json();
          const feat = Array.isArray(gj?.features) ? gj.features[0] : gj;
          const g = feat?.geometry || (gj?.type === "Polygon" || gj?.type === "MultiPolygon" ? gj : null);
          if (g && (g.type === "Polygon" || g.type === "MultiPolygon")) {
            geom = g;
            break;
          }
        } catch {
          // tenta próximo
        }
      }
    }

    state.terceirizadaGeoDone[code] = true;
    if (geom) {
      state.terceirizadaGeoCache[code] = geom;
      writeGeoIdb(idbKey, { geometry: geom });
      renderizarMapaCalorAutomatico({ fit: state.selectedMunicipio === code });
    }
    return geom;
  })();

  state.terceirizadaGeoPromises[code] = task;
  try {
    return await task;
  } finally {
    delete state.terceirizadaGeoPromises[code];
  }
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

  if (!state.map.getPane("yaseTerceirizadoPane")) {
    const pTerc = state.map.createPane("yaseTerceirizadoPane");
    pTerc.style.zIndex = "415";
    pTerc.style.mixBlendMode = "multiply";
  }
  if (!state.map.getPane("yaseSectorPane")) {
    const pSector = state.map.createPane("yaseSectorPane");
    pSector.style.zIndex = "420";
    pSector.style.mixBlendMode = "multiply";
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
          color: p.strokeColor || "rgba(255, 255, 255, 0.72)",
          weight: 0.85,
          opacity: 0.85,
          fillColor: p.fillColor || "#dc2626",
          fillOpacity: p.fillOpacity ?? 0.55,
        };
      },
      onEachFeature: (feature, layer) => {
        const p = feature?.properties || {};
        const baseOp = p.fillOpacity ?? 0.55;
        layer.on({
          mouseover: (ev) => {
            ev.target.setStyle({ weight: 1.8, color: "#0f172a", opacity: 0.9, fillOpacity: Math.min(0.82, baseOp + 0.14) });
          },
          mouseout: (ev) => {
            state.sectorsLayer?.resetStyle(ev.target);
          },
        });
        layer.bindTooltip(
          (() => {
            const qtd = Number(p.cnpjsCount || 0);
            const meta = Number(p.metaMinima || MIN_ATTENDANCES_FOR_BLUE);
            const cor = qtd >= meta ? "#0f172a" : "#dc2626";
            return `<div style="font-family:sans-serif;min-width:150px">
              <strong>${esc(p.bairroNome || "Bairro")}</strong>
              <div style="font-size:11px;margin-top:3px;color:${cor};font-weight:700">Atendimentos: ${esc(qtd)}</div>
            </div>`;
          })(),
          { sticky: true },
        );
      },
    }).addTo(state.map);
  }

  if (!state.terceirizadoLayer) {
    state.terceirizadoLayer = window.L.geoJSON(null, {
      pane: "yaseTerceirizadoPane",
      style: () => ({
        color: "#d97706",
        weight: 2.5,
        opacity: 0.95,
        dashArray: "6, 4",
        fillColor: "#a855f7",
        fillOpacity: 0.34,
      }),
      onEachFeature: (feature, layer) => {
        const p = feature?.properties || {};
        layer.on({
          mouseover: (ev) => {
            ev.target.setStyle({ weight: 3.5, color: "#b45309", fillOpacity: 0.48 });
          },
          mouseout: (ev) => {
            state.terceirizadoLayer?.resetStyle(ev.target);
          },
        });
        layer.bindTooltip(
          `<div style="font-family:sans-serif;min-width:190px">
            <strong>${esc(p.cidadeLabel || "")} — Venda Terceirizada</strong>
            <div style="font-size:11px;margin-top:3px;color:#475569"><b>Parceiro(s):</b> ${esc(p.parceirosTexto || "Terceirizado")}</div>
            <div style="font-size:11px;margin-top:2px;color:#7e22ce;font-weight:700">Volume: ${esc(p.totalCargas || 0)} carga(s) • ${esc(p.totalExtintores || 0)} extintor(es)</div>
          </div>`,
          { sticky: true },
        );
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
      coverageWindowMonths: state.coverageWindowMonths,
      minBlueThreshold: MIN_ATTENDANCES_FOR_BLUE,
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
  if (hit) return [hit];
  const isTercSelected = (state.terceirizadasCidades || []).some((t) => t.munKey === state.selectedMunicipio);
  return isTercSelected ? [] : merged;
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
    MIN_ATTENDANCES_FOR_BLUE,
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
  if (fSemVendaEl) fSemVendaEl.textContent = legend.faixas.semVenda || `0 – ${MIN_ATTENDANCES_FOR_BLUE - 1}`;
  const tercRowEl = document.getElementById("legendaTerceirizadaRow");
  const tercTotalEl = document.getElementById("legendaTerceirizadaTotal");
  const tercs = state.terceirizadasCidades || [];
  if (tercRowEl) tercRowEl.classList.toggle("hidden", tercs.length === 0);
  if (tercTotalEl && tercs.length > 0) {
    const totCargasTerc = tercs.reduce((s, t) => s + Number(t.totalCargas || 0), 0);
    tercTotalEl.textContent = `${tercs.length} cidade(s) • ${totCargasTerc} carga(s)`;
  }
  if (resEl) {
    const janelaTxt = state.coverageWindowMonths > 0 ? `${state.coverageWindowMonths}m` : "Histórico";
    resEl.textContent = `${resumo?.totalCnpjs || 0} CNPJ(s) (${janelaTxt}) • ${resumo?.bairrosNaMeta || 0} bairro(s) na meta (≥${MIN_ATTENDANCES_FOR_BLUE})`;
  }
}

function renderizarMapaCalorAutomatico({ fit = false } = {}) {
  const targetCities = getTargetCitiesForMap();
  const focusCity = targetCities[0] || state.topServedCity || null;
  const searchFiltro = normalizarNomeBairro(document.getElementById("filtroBuscaBairro")?.value || "");

  // 1) Filtra pela janela móvel (12 meses padrão ou histórico) e exclui clientes inativos e cargas terceirizadas, mantendo apenas venda direta
  const directRaw = (state.registrosReaisEmpresa || []).filter((r) => !r.isTerceirizado);
  const activeRecords = filterRecordsForCoverageWindow(directRaw, {
    months: state.coverageWindowMonths,
  });
  const { validRecords, omittedInvalidCnpj, omittedMissingGeoOrAddr } = extractUniqueValidRenderableCnpjs(
    activeRecords,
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
  const focusFeatures = [];
  const focusContours = [];
  const contourFeatures = [];
  let totalCnpjsBairros = 0;
  let bairrosComVendaAll = 0;
  let bairrosNaMetaAll = 0;
  let maxCnpjsAll = 0;
  let fidSeq = 1;
  let bairroLider = null;

  for (const city of citiesToRender) {
    const cityRoute = { municipio: city.municipio, uf: city.uf };
    const cityRecords = renderRecords.filter((r) => recordMatchesRotaAtiva(r, cityRoute));

    const meshBairros = state.cityBairrosOsmCache[city.munKey] || [];
    const contourGeom = state.officialPerimeterCache[city.munKey] || state.cityContourCache[city.munKey] || null;
    if (!state.cityBairrosOsmDone[city.munKey] && !state.cityBairrosPromises[city.munKey]) {
      carregarBairrosOsmCidade(city);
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
      minBlueThreshold: MIN_ATTENDANCES_FOR_BLUE,
    });

    totalCnpjsBairros += agg.totalCnpjsRota;
    bairrosComVendaAll += agg.bairrosComVenda;
    bairrosNaMetaAll += agg.bairrosNaMeta || 0;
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

  // 2) Prepara polígonos inteiros de cidades com Venda Terceirizada ativa na janela
  const tercsAll = state.terceirizadasCidades || [];
  const tercsToRender =
    state.selectedMunicipio === "TODOS"
      ? tercsAll
      : tercsAll.filter((t) => t.munKey === state.selectedMunicipio);

  const terceirizadoFeatures = [];
  for (const tc of tercsToRender) {
    if (!state.terceirizadaGeoDone[tc.munKey] && !state.terceirizadaGeoPromises[tc.munKey]) {
      carregarMalhaMunicipioTerceirizado(tc);
    }
    const tGeom = state.terceirizadaGeoCache[tc.munKey];
    if (!tGeom) continue;
    terceirizadoFeatures.push({
      type: "Feature",
      id: `terc-${tc.munKey}`,
      geometry: tGeom,
      properties: {
        munKey: tc.munKey,
        cidadeLabel: `${tc.municipio}${tc.uf ? `/${tc.uf}` : ""}`,
        parceirosTexto: tc.parceiros?.length ? tc.parceiros.join(", ") : "Vendedor terceirizado",
        totalCargas: tc.totalCargas,
        totalExtintores: tc.totalExtintores,
      },
    });
  }

  state.ultimoResumoHeatmap = {
    totalCnpjs: renderRecords.length,
    renderRecordsCount: renderRecords.length,
    cidadesComVenda: cidadesDistintas,
    cidadesTerceirizadasCount: tercsAll.length,
    bairrosComVenda: bairrosComVendaAll,
    bairrosNaMeta: bairrosNaMetaAll,
    maxCnpjsBairro: maxCnpjsAll,
    totalPoligonos: allFeatures.length,
    bairroLider,
    uniqueRecords: renderRecords,
    features: allFeatures,
    terceirizadoFeatures,
    focusFeatures,
    focusContours,
    focusCity,
  };

  if (state.map && state.mapLoaded) {
    const secSig = allFeatures
      .map((f) => `${f.id}:${f.properties?.bairroNome}:${f.properties?.cnpjsCount}:${f.properties?.fillColor}:${f.properties?.fillOpacity}`)
      .join("|");
    if (state.sectorsLayer && secSig !== state.lastSectorsSignature) {
      state.lastSectorsSignature = secSig;
      state.sectorsLayer.clearLayers();
      if (allFeatures.length > 0) {
        state.sectorsLayer.addData({ type: "FeatureCollection", features: allFeatures });
      }
    }

    const tercSig = terceirizadoFeatures
      .map((f) => `${f.id}:${f.properties?.totalCargas}:${f.properties?.totalExtintores}:${f.properties?.parceirosTexto}`)
      .join("|");
    if (state.terceirizadoLayer && tercSig !== state.lastTerceirizadoSignature) {
      state.lastTerceirizadoSignature = tercSig;
      state.terceirizadoLayer.clearLayers();
      if (terceirizadoFeatures.length > 0) {
        state.terceirizadoLayer.addData({ type: "FeatureCollection", features: terceirizadoFeatures });
      }
    }

    const cachedFocusCenter = focusCity ? (focusCity.center || state.cityCenterCache[focusCity.munKey] || null) : null;
    if (fit || !state.initialAutoFitDone) {
      const selectedIsTerc = tercsToRender.length > 0 && state.selectedMunicipio !== "TODOS" && focusFeatures.length === 0;
      const targetViewFeatures = selectedIsTerc
        ? terceirizadoFeatures
        : focusFeatures.length > 0
          ? focusFeatures
          : focusContours.length > 0
            ? focusContours
            : contourFeatures.length > 0
              ? contourFeatures
              : terceirizadoFeatures;
      if (targetViewFeatures.length > 0) {
        state.initialAutoFitDone = true;
        focarBairrosNoMapa(targetViewFeatures, cachedFocusCenter);
      } else if (renderRecords.length > 0 && state.cityBairrosOsmDone[focusCity?.munKey]) {
        const ptFeats = renderRecords.map((r) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [r.lng, r.lat] },
        }));
        state.initialAutoFitDone = true;
        focarBairrosNoMapa(ptFeats, cachedFocusCenter);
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
    if (renderRecords.length > 0 && allFeatures.length === 0 && focusCity && state.cityBairrosOsmDone[focusCity.munKey]) {
      statusEl.textContent = `${renderRecords.length} CNPJ(s) em ${focusCity.municipio}/${focusCity.uf} • Malha oficial de bairros indisponível no IBGE/OSM para este município${omittedNote}.`;
    } else {
      statusEl.textContent = renderRecords.length > 0
        ? `${renderRecords.length} CNPJ(s) de Cargas finalizadas em ${cidadesDistintas} cidade(s) • Azul gradual = atendido, Vermelho = não atendido${omittedNote}.`
        : `Aguardando demandas finalizadas na tela Cargas com CNPJ válido e coordenadas no Brasil${omittedNote}.`;
    }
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

    await Promise.all([carregarRegistrosReaisEmpresa(), loadSupabaseMalhasMeta(true)]);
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
    kpiFinSub.textContent = String(totalFin);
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
  const muns = (state.cidadesAtendidas || []).slice(0, 20);
  const directKeys = new Set(muns.map((m) => m.munKey));
  const tercs = (state.terceirizadasCidades || []).filter((t) => !directKeys.has(t.munKey)).slice(0, 20);
  const allKeys = new Set([...directKeys, ...tercs.map((t) => t.munKey)]);
  const selCidade = document.getElementById("selectFiltroCidadeMapa");
  if (selCidade) {
    const opts = [
      `<option value="TODOS">Todas as cidades (${muns.length + tercs.length})</option>`,
      ...muns.map(
        (m) =>
          `<option value="${esc(m.munKey)}">${esc(m.municipio)}${m.uf ? `/${esc(m.uf)}` : ""} (${m.cnpjCount} CNPJs)</option>`,
      ),
      ...tercs.map(
        (t) =>
          `<option value="${esc(t.munKey)}">${esc(t.municipio)}${t.uf ? `/${esc(t.uf)}` : ""} (Terceirizada • ${t.totalCargas} cargas)</option>`,
      ),
    ];
    selCidade.innerHTML = opts.join("");
    selCidade.value = allKeys.has(state.selectedMunicipio) ? state.selectedMunicipio : "TODOS";
  }

  const container = document.getElementById("pillsMunicipios");
  if (!container) return;

  const btnTodosCls =
    state.selectedMunicipio === "TODOS"
      ? "bg-emerald-500 text-slate-950 font-black"
      : "bg-slate-900/70 text-slate-300 border border-white/10 hover:bg-white/10 font-bold";

  const pillsHtml = muns
    .map((m) => {
      const ativo = state.selectedMunicipio === m.munKey;
      const badgeQtd = m.cnpjCount > 0 ? ` <span class="opacity-75">(${m.cnpjCount})</span>` : "";
      return `
        <button
          type="button"
          data-mun-filter="${esc(m.munKey)}"
          class="px-3 py-1.5 rounded-xl text-xs transition-all flex items-center gap-1.5 ${
            ativo
              ? "bg-emerald-500 text-slate-950 font-black"
              : "bg-slate-900/70 text-slate-300 border border-white/10 hover:bg-white/10 font-bold"
          }"
        >
          <i class="fa-solid fa-location-dot text-[10px]"></i>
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
        event: "*",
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
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "usu_arios",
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
        table: "cobertura_malhas_ibge",
      },
      ({ new: row }) => {
        const key = row?.mun_key;
        if (!key) return;
        state.supabaseMalhasMeta[key] = {
          mun_key: key,
          ibge_ano: row.ibge_ano,
          ibge_layer_ref: row.ibge_layer_ref,
          atualizado_em: row.atualizado_em,
        };
        delete state.cityBairrosOsmDone[key];
        delete state.cityBairrosOsmCache[key];
        delete state.officialPerimeterCache[key];
        renderizarMapaCalorAutomatico({ fit: false });
        mostrarToast(`Malha IBGE atualizada (${row.municipio || key})!`, "info");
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

  document.getElementById("selectJanelaVidaMapa")?.addEventListener("change", (e) => {
    const rawVal = Number(e.target.value);
    state.coverageWindowMonths = Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 0;
    atualizarRankingCidadesAutomatico();
    renderizarPillsMunicipios();
    renderizarMapaCalorAutomatico({ fit: false });
  });

  document.getElementById("selectFiltroCidadeMapa")?.addEventListener("change", (e) => {
    state.selectedMunicipio = e.target.value || "TODOS";
    renderizarPillsMunicipios();
    renderizarMapaCalorAutomatico({ fit: true });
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
