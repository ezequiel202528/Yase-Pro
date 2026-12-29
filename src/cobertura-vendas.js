import {
  aggregateCnpjsForRotaAtiva,
  buildGreenLegendModel,
  buildUrbanBairroCellsFromOsmNodes,
  formatCnpjDigits,
  getGeometryBbox,
  isValidCnpjStrict,
  normalizarNomeBairro,
  normalizarSlugBairro,
  normalizarTextoBasico,
  parseIbgeMunicipiosResponse,
  pointInGeometry,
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
const BRAZIL_CENTER = [-51.9253, -14.235];

const IBGE_UF_CODE_TO_SIGLA = {
  11: "RO", 12: "AC", 13: "AM", 14: "RR", 15: "PA", 16: "AP", 17: "TO",
  21: "MA", 22: "PI", 23: "CE", 24: "RN", 25: "PB", 26: "PE", 27: "AL", 28: "SE", 29: "BA",
  31: "MG", 32: "ES", 33: "RJ", 35: "SP",
  41: "PR", 42: "SC", 43: "RS",
  50: "MS", 51: "MT", 52: "GO", 53: "DF",
};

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
  selectedMunicipio: "TODOS",
  municipiosBrasil: [],
  rotaAtiva: null,
  registrosReaisRotaAtiva: [],
  cidadeAtivaGeom: null,
  cityContornosCache: {},
  cityBairrosCache: {},
  cityBairrosPromises: {},
  realtimeChannel: null,
  dbRealtimeChannel: null,
  map: null,
  mapLoaded: false,
  mapInitializing: false,
  isVectorBaseMap: false,
  statesGeoJson: null,
  munGeoJson: null,
  hoveredBairroId: null,
  hoverTooltip: null,
  mapClickBound: false,
  enderecosAtivos: false,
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

  if (target === "mapa" && state.map) {
    setTimeout(() => state.map.resize(), 60);
  }
  window.alternarAside(false);
}

/* ============================================================================
 * INDEXEDDB CACHE PARA MALHAS OFICIAIS DO IBGE / BAIRROS
 * ========================================================================== */

function openGeoIdb() {
  return new Promise((resolve) => {
    if (!window.indexedDB) return resolve(null);
    try {
      const req = window.indexedDB.open("yase_cobertura_geo_db", 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("geojson")) {
          req.result.createObjectStore("geojson");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readGeoIdb(key) {
  const db = await openGeoIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("geojson", "readonly");
      const req = tx.objectStore("geojson").get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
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
 * GEOMETRIA & UTILITÁRIOS GEOESPACIAIS
 * ========================================================================== */

function getEstadoUF(feature) {
  const p = feature?.properties || {};
  const sigla = String(p.sigla || p.SIGLA || p.uf || p.UF || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(sigla)) return sigla;
  const nome = normalizarTextoBasico(p.name || p.nome || p.NAME || p.Estado || "");
  return BRAZIL_STATE_NAME_TO_UF[nome] || "";
}

function getPolygonCenter(geometry) {
  const bb = getGeometryBbox(geometry);
  return bb ? [bb.cx, bb.cy] : null;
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

function parseOverpassBairrosJson(json, cityGeom) {
  const elements = Array.isArray(json?.elements) ? json.elements : [];
  const byNameMap = new Map();
  const osmNodes = [];

  for (const el of elements) {
    const name = String(el?.tags?.name || "").trim();
    if (!name) continue;
    const slug = normalizarSlugBairro(name);
    if (!slug) continue;

    if (el.type === "node" && Number.isFinite(Number(el.lat)) && Number.isFinite(Number(el.lon))) {
      const lat = Number(el.lat);
      const lng = Number(el.lon);
      if (!cityGeom || pointInGeometry(lng, lat, cityGeom)) {
        osmNodes.push({ name, slug, lat, lng });
      }
      continue;
    }

    let geometry = null;
    if (el.type === "way" && Array.isArray(el.geometry) && el.geometry.length >= 4) {
      const ring = el.geometry.map((pt) => [Number(pt.lon), Number(pt.lat)]);
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
        ring.push([ring[0][0], ring[0][1]]);
      }
      if (ring.length >= 4) geometry = { type: "Polygon", coordinates: [ring] };
    } else if (el.type === "relation" && Array.isArray(el.members)) {
      const outerGeoms = el.members
        .filter((m) => m.type === "way" && (!m.role || m.role === "outer") && Array.isArray(m.geometry))
        .map((m) => m.geometry);
      const outerRings = stitchOverpassWays(outerGeoms);
      if (outerRings.length === 1) {
        geometry = { type: "Polygon", coordinates: [outerRings[0]] };
      } else if (outerRings.length > 1) {
        geometry = { type: "MultiPolygon", coordinates: outerRings.map((r) => [r]) };
      }
    }

    if (!geometry) continue;
    const bbox = getGeometryBbox(geometry);
    if (!bbox) continue;
    if (bbox.maxX - bbox.minX > 0.32 || bbox.maxY - bbox.minY > 0.32) continue;

    if (cityGeom && !pointInGeometry(bbox.cx, bbox.cy, cityGeom)) {
      continue;
    }

    const prev = byNameMap.get(slug);
    if (!prev || el.type === "relation") {
      byNameMap.set(slug, { name, slug, geometry, bbox, sourceType: "osm_official_polygon" });
    }
  }

  const officialPolys = Array.from(byNameMap.values());
  if (officialPolys.length >= 3) {
    return officialPolys;
  }

  // Quando a cidade (ex.: Cascavel/PR) possui os bairros cadastrados no OSM apenas como nós/pontos,
  // gera as áreas urbanas contíguas a partir dos próprios pontos oficiais de bairro do OSM dentro da cidade.
  if (osmNodes.length >= 2) {
    const urbanCells = buildUrbanBairroCellsFromOsmNodes(osmNodes);
    if (urbanCells.length >= 2) {
      return urbanCells;
    }
  }

  return officialPolys;
}

/* ============================================================================
 * IBGE: TODOS OS MUNICÍPIOS DO BRASIL + MALHAS OFICIAIS DE CONTORNO E BAIRROS
 * ========================================================================== */

async function carregarListaMunicipiosBrasil() {
  if (state.municipiosBrasil.length) return state.municipiosBrasil;

  let lista = await readGeoIdb("ibge_municipios_v1");
  if (!Array.isArray(lista) || !lista.length) {
    try {
      const res = await fetch("https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome");
      if (res.ok) {
        const raw = await res.json();
        lista = parseIbgeMunicipiosResponse(raw);
        if (lista.length) {
          writeGeoIdb("ibge_municipios_v1", lista);
        }
      }
    } catch {
      lista = [];
    }
  }

  if ((!lista || !lista.length) && state.munGeoJson?.features?.length) {
    lista = state.munGeoJson.features
      .map((f) => {
        const p = f.properties || {};
        const codigo = String(p.id || p.codarea || f.id || "").trim();
        const mun = String(p.munNome || p.name || "").trim();
        const uf = String(p.uf || "").trim().toUpperCase();
        if (!codigo || !mun || !uf) return null;
        return {
          codigo_ibge: codigo,
          municipio: mun,
          uf,
          label: `${mun} - ${uf}`,
          searchKey: `${normalizarTextoBasico(mun)} ${uf.toLowerCase()} ${codigo}`,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.municipio.localeCompare(b.municipio, "pt-BR"));
  }

  state.municipiosBrasil = Array.isArray(lista) ? lista : [];
  const input = document.getElementById("inputSeletorCidadeBrasil");
  if (input) {
    input.placeholder = state.municipiosBrasil.length
      ? `Buscar entre ${state.municipiosBrasil.length} cidades do Brasil (ex: Cascavel - PR)...`
      : "Digite o nome da cidade...";
  }
  return state.municipiosBrasil;
}

function encontrarCidadeIbgePorNomeUf(cidadeNome, ufSigla = "") {
  const slug = normalizarSlugBairro(cidadeNome);
  const uf = String(ufSigla || "").trim().toUpperCase();
  if (!slug || !state.municipiosBrasil.length) return null;

  if (/^[A-Z]{2}$/.test(uf)) {
    const exact = state.municipiosBrasil.find(
      (m) => normalizarSlugBairro(m.municipio) === slug && m.uf === uf,
    );
    if (exact) return exact;
  }
  return state.municipiosBrasil.find((m) => normalizarSlugBairro(m.municipio) === slug) || null;
}

async function carregarContornoIbgeMunicipio(rotaAtiva) {
  if (!rotaAtiva?.codigo_ibge) return null;
  const code = String(rotaAtiva.codigo_ibge);
  if (state.cityContornosCache[code]) return state.cityContornosCache[code];

  const idbKey = `city_ibge_bound_v1_${code}`;
  let geom = await readGeoIdb(idbKey);

  if (!geom) {
    try {
      const res = await fetch(
        `https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${encodeURIComponent(code)}?formato=application/vnd.geo+json`,
      );
      if (res.ok) {
        const fc = await res.json();
        const feat = fc?.features?.[0] || (fc?.type === "Feature" ? fc : null);
        if (feat?.geometry) {
          geom = feat.geometry;
          writeGeoIdb(idbKey, geom);
        }
      }
    } catch {
      geom = null;
    }
  }

  if (!geom && state.munGeoJson?.features?.length) {
    const byId = state.munGeoJson.features.find(
      (f) => String(f.properties?.id || f.properties?.codarea || "") === code,
    );
    const byName = byId || state.munGeoJson.features.find(
      (f) =>
        f.properties?.munSlug === normalizarSlugBairro(rotaAtiva.municipio) &&
        f.properties?.uf === rotaAtiva.uf,
    );
    if (byName?.geometry) geom = byName.geometry;
  }

  if (geom) {
    state.cityContornosCache[code] = geom;
  }
  return geom;
}

async function carregarBairrosOficiaisCidade(rotaAtiva, cityGeom) {
  if (!rotaAtiva?.codigo_ibge) return [];
  const code = String(rotaAtiva.codigo_ibge);
  if (Array.isArray(state.cityBairrosCache[code]) && state.cityBairrosCache[code].length > 0) {
    return state.cityBairrosCache[code];
  }
  if (state.cityBairrosPromises[code]) {
    return state.cityBairrosPromises[code];
  }

  const task = (async () => {
    const statusEl = document.getElementById("statusGeocodificacao");
    if (statusEl) statusEl.textContent = `Carregando bairros oficiais para ${rotaAtiva.label}...`;

    const idbKey = `bairros_ibge_v4_${code}`;
    const cached = await readGeoIdb(idbKey);
    if (Array.isArray(cached) && cached.length > 0) {
      state.cityBairrosCache[code] = cached;
      return cached;
    }

    let bbox = cityGeom ? getGeometryBbox(cityGeom) : null;
    if (!bbox) {
      const c = await geocodeLocation(`${rotaAtiva.municipio}, ${rotaAtiva.uf}, Brasil`);
      if (c) {
        bbox = { minX: c.lng - 0.14, maxX: c.lng + 0.14, minY: c.lat - 0.14, maxY: c.lat + 0.14, cx: c.lng, cy: c.lat };
      }
    }
    if (!bbox) return [];

    const pad = 0.015;
    const south = (bbox.minY - pad).toFixed(5);
    const north = (bbox.maxY + pad).toFixed(5);
    const west = (bbox.minX - pad).toFixed(5);
    const east = (bbox.maxX + pad).toFixed(5);

    const overpassQuery = `[out:json][timeout:25];(relation["boundary"="administrative"]["admin_level"~"9|10"](${south},${west},${north},${east});way["boundary"="administrative"]["admin_level"~"9|10"](${south},${west},${north},${east});relation["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});way["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});node["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east}););out geom;`;

    const endpoints = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
    ];

    let bairrosPolys = [];
    for (const ep of endpoints) {
      try {
        const res = await fetch(ep, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
          body: `data=${encodeURIComponent(overpassQuery)}`,
        });
        if (!res.ok) continue;
        const json = await res.json();
        if (json?.remark && /timed out|error/i.test(String(json.remark))) continue;
        bairrosPolys = parseOverpassBairrosJson(json, cityGeom);
        if (Array.isArray(bairrosPolys) && bairrosPolys.length > 0) break;
      } catch {
        // tenta próximo espelho
      }
    }

    state.cityBairrosCache[code] = bairrosPolys;
    if (bairrosPolys.length > 0) {
      writeGeoIdb(idbKey, bairrosPolys);
    }
    return bairrosPolys;
  })();

  state.cityBairrosPromises[code] = task;
  try {
    return await task;
  } finally {
    delete state.cityBairrosPromises[code];
  }
}

/* ============================================================================
 * CARREGAMENTO ISOLADO DE CNPJS REAIS PARA A ROTA ATIVA
 * ========================================================================== */

async function carregarRegistrosReaisRotaAtiva(rotaAtiva) {
  if (!state.sb || !state.empresaId || !rotaAtiva?.municipio) {
    state.registrosReaisRotaAtiva = [];
    return [];
  }

  const cidadeEsc = String(rotaAtiva.municipio || "").replace(/[%_]/g, "");
  const ufTarget = String(rotaAtiva.uf || "").toUpperCase();
  const registrosBrutos = [];

  const paginarPorCidade = async (tableName, cols, extraStatusFilter = false) => {
    const pageSize = 1000;
    let offset = 0;
    while (true) {
      let query = state.sb
        .from(tableName)
        .select(cols)
        .eq("empresa_id", state.empresaId)
        .ilike("cidade", `%${cidadeEsc}%`)
        .range(offset, offset + pageSize - 1);

      if (extraStatusFilter) {
        query = query.in("status", ["concluido", "concluído", "CONCLUIDO", "CONCLUÍDO"]);
      }

      const { data, error } = await query;
      if (error) break;
      const rows = data || [];
      for (const r of rows) {
        if (extraStatusFilter) {
          registrosBrutos.push({
            id: r.id,
            cnpj: r.cliente_cnpj,
            cliente: r.cliente,
            bairro: r.bairro,
            cidade: r.cidade,
            uf: r.uf || ufTarget,
            municipio_ibge: r.municipio_ibge || null,
            latitude: r.latitude,
            longitude: r.longitude,
          });
        } else if (r.ativo !== false) {
          registrosBrutos.push({
            id: r.id,
            cnpj: r.cpf_cnpj,
            cliente: r.nome_fantasia || r.razao_social,
            bairro: r.bairro,
            cidade: r.cidade,
            uf: r.uf || ufTarget,
            municipio_ibge: r.municipio_ibge || null,
            latitude: r.latitude,
            longitude: r.longitude,
          });
        }
      }
      if (rows.length < pageSize || registrosBrutos.length >= 10000) break;
      offset += pageSize;
    }
  };

  await Promise.all([
    paginarPorCidade("cargas_demandas", "id, cliente, cliente_cnpj, bairro, cidade, uf, latitude, longitude, status", true),
    paginarPorCidade("clientes", "id, razao_social, nome_fantasia, cpf_cnpj, bairro, cidade, uf, latitude, longitude, ativo", false),
  ]);

  // Isolamento estrito e deduplicação idempotente por CNPJ real
  const isolados = [];
  for (const r of registrosBrutos) {
    if (recordMatchesRotaAtiva(r, rotaAtiva) && isValidCnpjStrict(r.cnpj)) {
      isolados.push(r);
    }
  }
  state.registrosReaisRotaAtiva = isolados;
  return isolados;
}

/* ============================================================================
 * INICIALIZAÇÃO DO MAPA VETORIAL (RUAS E NOMES NÍTIDOS POR CIMA DA PINTURA VERDE)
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
    if (state.rotaAtiva) {
      await ativarRotaNoMapaEAtualizar(state.rotaAtiva, { fit: true });
    }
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

  if (!state.map.getSource("cidade-ativa-limite")) {
    state.map.addSource("cidade-ativa-limite", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!state.map.getSource("cobertura-city-sectors")) {
    state.map.addSource("cobertura-city-sectors", {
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

  // Contorno externo sutil do município da rota ativa
  if (!state.map.getLayer("cidade-ativa-limite-line")) {
    state.map.addLayer(
      {
        id: "cidade-ativa-limite-line",
        type: "line",
        source: "cidade-ativa-limite",
        paint: {
          "line-color": "#15803D",
          "line-width": 2.0,
          "line-dasharray": [3, 2],
          "line-opacity": 0.75,
        },
      },
      beforeRoadId,
    );
  }

  // Mapa de Calor por Bairros Oficiais em Degradê de Verde + bordas brancas finas + opacidade 0.68
  if (!state.map.getLayer("cobertura-city-sectors-fill")) {
    state.map.addLayer(
      {
        id: "cobertura-city-sectors-fill",
        type: "fill",
        source: "cobertura-city-sectors",
        paint: {
          "fill-color": ["coalesce", ["get", "fillColor"], "#E5E7EB"],
          "fill-opacity": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            0.82,
            0.66,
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
            "#14532D",
            "#FFFFFF",
          ],
          "line-width": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            2.4,
            1.25,
          ],
          "line-opacity": 0.95,
        },
      },
      beforeRoadId,
    );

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
          <p style="font-size:13px;font-weight:900;color:#ffffff;margin:0 0 4px">${esc(p.bairroNome || "Bairro")}</p>
          <div style="font-size:11px;line-height:1.55;color:#e2e8f0">
            <div>CNPJs na rota ativa: <strong style="color:#4ADE80">${esc(p.cnpjsCount ?? 0)}</strong></div>
            <div>Cobertura na rota: <strong style="color:#86EFAC">${esc(p.percentual ?? 0)}%</strong></div>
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

  // Fallback de rótulos apenas se usar tiles raster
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

  // Pinos vermelhos estilo Google Maps (Ativar Endereço) — isolados na rota ativa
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

  // Clique em pino ou bairro mantém card limpo
  if (!state.mapClickBound) {
    state.mapClickBound = true;
    state.map.on("click", (e) => {
      const candidateLayers = ["enderecos-vendas-pins", "cobertura-city-sectors-fill"].filter((id) =>
        Boolean(state.map.getLayer(id)),
      );
      if (!candidateLayers.length) return;
      const hits = state.map.queryRenderedFeatures(e.point, { layers: candidateLayers });
      if (!hits.length) return;

      const top = hits[0];
      const p = top.properties || {};
      const html =
        top.layer.id === "enderecos-vendas-pins"
          ? `
            <div style="min-width:205px;max-width:290px;font-family:sans-serif;padding:2px 0">
              <p style="font-size:13px;font-weight:900;color:#ffffff;margin:0 0 4px">${esc(p.empresaNome || "Empresa")}</p>
              <div style="font-size:11px;color:#cbd5e1">CNPJ: <strong style="color:#86EFAC">${esc(p.cnpjFmt || "-")}</strong></div>
              <div style="font-size:11px;color:#cbd5e1">Bairro: <strong>${esc(p.bairro || "-")}</strong></div>
            </div>
          `
          : `
            <div style="min-width:205px;max-width:290px;font-family:sans-serif;padding:2px 0">
              <p style="font-size:13px;font-weight:900;color:#ffffff;margin:0 0 4px">${esc(p.bairroNome || "Bairro")}</p>
              <div style="font-size:12px;color:#e2e8f0">CNPJs na rota ativa: <strong style="color:#4ADE80">${esc(p.cnpjsCount ?? 0)}</strong></div>
              <div style="font-size:11px;color:#cbd5e1">Cobertura na rota: <strong>${esc(p.percentual ?? 0)}%</strong></div>
            </div>
          `;

      new window.maplibregl.Popup({ offset: 12 }).setLngLat(e.lngLat).setHTML(html).addTo(state.map);
    });
  }
}

/* ============================================================================
 * ATIVAÇÃO DA ROTA NO MAPA, FITBOUNDS, HEATMAP VERDE & LEGENDA DINÂMICA
 * ========================================================================== */

function getRotaStorageKey() {
  return `yase_rota_ativa_v1_${state.empresaId || "default"}`;
}

function persistirRotaAtiva(rotaAtiva) {
  if (!rotaAtiva) return;
  saveJsonCache(getRotaStorageKey(), rotaAtiva);
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("ibge", rotaAtiva.codigo_ibge);
    url.searchParams.set("cidade", rotaAtiva.municipio);
    url.searchParams.set("uf", rotaAtiva.uf);
    window.history.replaceState({}, "", url.toString());
  } catch {
    // ignore
  }
}

function focarCidadeRotaAtiva(cityGeom, bairrosPolys) {
  if (!state.map) return;

  // Prioriza envolver os bairros oficiais (zoom urbano) ou cai para o limite do município
  let targetBb = null;
  if (Array.isArray(bairrosPolys) && bairrosPolys.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const b of bairrosPolys) {
      if (!b.bbox) continue;
      if (b.bbox.minX < minX) minX = b.bbox.minX;
      if (b.bbox.maxX > maxX) maxX = b.bbox.maxX;
      if (b.bbox.minY < minY) minY = b.bbox.minY;
      if (b.bbox.maxY > maxY) maxY = b.bbox.maxY;
    }
    if (Number.isFinite(minX)) {
      targetBb = { minX, maxX, minY, maxY };
    }
  }
  if (!targetBb && cityGeom) {
    targetBb = getGeometryBbox(cityGeom);
  }

  if (targetBb) {
    state.map.fitBounds(
      [
        [targetBb.minX, targetBb.minY],
        [targetBb.maxX, targetBb.maxY],
      ],
      { padding: 55, maxZoom: 12.6, duration: 900 },
    );
  }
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

function atualizarLegendaDinamicaMapa(resumo) {
  const legend = buildGreenLegendModel(
    resumo?.maxCnpjsBairro || 0,
    resumo?.totalCnpjsRota || 0,
    resumo?.bairrosComVenda || 0,
    state.rotaAtiva,
  );

  const titEl = document.getElementById("legendaRotaTitulo");
  const ibgeEl = document.getElementById("legendaRotaIbge");
  const fZeroEl = document.getElementById("legendaFaixaZero");
  const fBaixaEl = document.getElementById("legendaFaixaBaixa");
  const fMediaEl = document.getElementById("legendaFaixaMedia");
  const fAltaEl = document.getElementById("legendaFaixaAlta");
  const resEl = document.getElementById("legendaRotaResumo");

  if (titEl) titEl.textContent = legend.titulo;
  if (ibgeEl) ibgeEl.textContent = legend.codigoIbge ? `IBGE ${legend.codigoIbge}` : "IBGE —";
  if (fZeroEl) fZeroEl.textContent = legend.faixas.zero;
  if (fBaixaEl) fBaixaEl.textContent = legend.faixas.baixa;
  if (fMediaEl) fMediaEl.textContent = legend.faixas.media;
  if (fAltaEl) fAltaEl.textContent = legend.faixas.alta;
  if (resEl) {
    resEl.textContent = `${legend.totalCnpjs} CNPJ(s) reais • ${legend.bairrosComVenda} bairro(s) atendido(s)`;
  }
}

function renderizarMapaCalorRotaAtiva() {
  const rota = state.rotaAtiva;
  const searchBairro = normalizarNomeBairro(document.getElementById("filtroBuscaBairro")?.value || "");
  const code = String(rota?.codigo_ibge || "");
  const bairrosOficiais = code ? state.cityBairrosCache[code] || [] : [];

  const avisoSemMalhaEl = document.getElementById("avisoSemMalhaBairros");
  const avisoSemMalhaTxt = document.getElementById("avisoSemMalhaBairrosTexto");
  const jaConsultado = code && Object.prototype.hasOwnProperty.call(state.cityBairrosCache, code);
  const semMalha = Boolean(rota && jaConsultado && bairrosOficiais.length === 0);

  if (avisoSemMalhaEl) avisoSemMalhaEl.classList.toggle("hidden", !semMalha);
  if (semMalha && avisoSemMalhaTxt) {
    avisoSemMalhaTxt.textContent = `O município ${rota.municipio}/${rota.uf} (IBGE ${rota.codigo_ibge}) não possui malha oficial de bairros cadastrada na fonte OpenStreetMap/IBGE. Nenhum polígono artificial foi inventado.`;
  }

  const resumo = aggregateCnpjsForRotaAtiva({
    records: state.registrosReaisRotaAtiva,
    rotaAtiva: rota,
    bairrosOficiais,
  });
  state.ultimoResumoHeatmap = resumo;

  const featuresFiltradas = searchBairro
    ? resumo.features.filter((f) => normalizarNomeBairro(f.properties?.bairroNome).includes(searchBairro))
    : resumo.features;

  if (state.map && state.mapLoaded) {
    state.map.getSource("cobertura-city-sectors")?.setData({
      type: "FeatureCollection",
      features: featuresFiltradas,
    });

    const limitFeatures = state.cidadeAtivaGeom
      ? [{ type: "Feature", geometry: state.cidadeAtivaGeom, properties: { label: rota?.label || "" } }]
      : [];
    state.map.getSource("cidade-ativa-limite")?.setData({
      type: "FeatureCollection",
      features: limitFeatures,
    });
  }

  atualizarLegendaDinamicaMapa(resumo);
  renderizarPinsEnderecosVendas(resumo.uniqueRecords);
  renderizarKpis();

  const statusEl = document.getElementById("statusGeocodificacao");
  if (statusEl && rota) {
    statusEl.textContent = semMalha
      ? `${rota.label}: sem malha oficial de bairros disponível (${resumo.totalCnpjsRota} CNPJs reais na rota).`
      : `${rota.label} • ${bairrosOficiais.length} bairros oficiais • ${resumo.totalCnpjsRota} CNPJ(s) reais isolados nesta rota.`;
  }
}

async function ativarRotaNoMapaEAtualizar(cidadeObj, { fit = true } = {}) {
  if (!cidadeObj?.codigo_ibge) return;
  state.rotaAtiva = cidadeObj;
  state.selectedMunicipio = `${normalizarTextoBasico(cidadeObj.municipio)}|${cidadeObj.uf}`;
  state.hoverTooltip?.remove();
  persistirRotaAtiva(cidadeObj);

  const badgeTxt = document.getElementById("badgeRotaAtivaTexto");
  const titMapa = document.getElementById("tituloMapaRotaAtiva");
  const inputCidade = document.getElementById("inputSeletorCidadeBrasil");
  if (badgeTxt) badgeTxt.textContent = `${cidadeObj.municipio}/${cidadeObj.uf} • IBGE ${cidadeObj.codigo_ibge}`;
  if (titMapa) titMapa.textContent = `${cidadeObj.municipio} (${cidadeObj.uf})`;
  if (inputCidade && document.activeElement !== inputCidade) {
    inputCidade.value = cidadeObj.label;
  }

  renderizarPillsMunicipios();

  // Carrega contorno oficial + CNPJs reais da rota + malha oficial de bairros em paralelo
  const [cityGeom] = await Promise.all([
    carregarContornoIbgeMunicipio(cidadeObj),
    carregarRegistrosReaisRotaAtiva(cidadeObj),
  ]);
  state.cidadeAtivaGeom = cityGeom;

  if (fit && state.map && state.mapLoaded) {
    if (cityGeom) {
      focarCidadeRotaAtiva(cityGeom, null);
    } else {
      const coords = await geocodeLocation(`${cidadeObj.municipio}, ${cidadeObj.uf}, Brasil`);
      if (coords) {
        state.map.flyTo({ center: [coords.lng, coords.lat], zoom: 11.5, duration: 900 });
      }
    }
  }

  const bairrosOficiais = await carregarBairrosOficiaisCidade(cidadeObj, cityGeom);
  renderizarMapaCalorRotaAtiva();

  if (fit && state.map && state.mapLoaded && bairrosOficiais.length > 0) {
    focarCidadeRotaAtiva(cityGeom, bairrosOficiais);
  }
}

/* ============================================================================
 * PINOS DE ENDEREÇO (GOOGLE MAPS VERMELHO) ISOLADOS NA ROTA ATIVA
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
    if (searchBairro && !normalizarNomeBairro(item.bairro).includes(searchBairro)) continue;

    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [item.lng, item.lat] },
      properties: {
        empresaNome: String(item.cliente || "Empresa atendida").trim(),
        cnpjFmt: formatCnpjDigits(item.cnpj14 || item.cnpj),
        bairro: String(item.bairro || "-").trim(),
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
    mostrarToast(`${qtd} endereço(s) reais exibidos na rota ativa!`);
  }
}

/* ============================================================================
 * SELETOR PESQUISÁVEL DE CIDADES DO BRASIL (COMBOBOX IBGE)
 * ========================================================================== */

function renderizarDropdownCidadesBrasil(termoRaw = "") {
  const dropdown = document.getElementById("dropdownCidadesBrasil");
  if (!dropdown) return;

  const termo = normalizarTextoBasico(termoRaw);
  const tokens = termo.split(/\s+/).filter(Boolean);

  const lista = (state.municipiosBrasil || [])
    .filter((m) => {
      if (!tokens.length) return true;
      return tokens.every((t) => m.searchKey.includes(t));
    })
    .slice(0, 45);

  if (!lista.length) {
    dropdown.innerHTML = `<div class="px-4 py-3 text-xs text-slate-400 italic">Nenhum município brasileiro encontrado para "${esc(termoRaw)}".</div>`;
    dropdown.classList.remove("hidden");
    return;
  }

  dropdown.innerHTML = lista
    .map((m) => {
      const active = state.rotaAtiva?.codigo_ibge === m.codigo_ibge;
      return `
        <button
          type="button"
          data-ibge-select="${esc(m.codigo_ibge)}"
          class="w-full px-4 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
            active ? "bg-emerald-500/20 text-emerald-200 font-black" : "text-slate-200 hover:bg-white/10"
          }"
        >
          <span>${esc(m.municipio)} <strong class="text-emerald-400">/ ${esc(m.uf)}</strong></span>
          <span class="text-[10px] font-mono text-slate-400">IBGE ${esc(m.codigo_ibge)}</span>
        </button>
      `;
    })
    .join("");
  dropdown.classList.remove("hidden");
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

  const pendentesGeo = (state.cargasFinalizadas || []).filter((c) => {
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
      if (state.rotaAtiva) {
        await carregarRegistrosReaisRotaAtiva(state.rotaAtiva);
        renderizarMapaCalorRotaAtiva();
      }
      mostrarToast(`${atualizados} endereço(s) atualizado(s) a partir de CNPJs reais!`);
    }
  } finally {
    state.autoCnpjSyncRunning = false;
  }
}

/* ============================================================================
 * CARREGAMENTO PRINCIPAL VIA RPC + RESOLUÇÃO DE ROTA ATIVA INICIAL
 * ========================================================================== */

function getAllConfiguredMunicipalities() {
  const list = [];
  const fCidade = String(state.fiscal?.cidade || "").trim();
  const fUf = String(state.fiscal?.uf || "").trim().toUpperCase();
  if (fCidade) {
    list.push({
      id: "FISCAL",
      municipio: fCidade,
      uf: fUf,
      isFiscal: true,
      bairros_foco: state.fiscal?.bairro ? [state.fiscal.bairro] : [],
      ativo: true,
    });
  }
  for (const a of state.areasAtendimento || []) {
    if (a.ativo === false) continue;
    const dupFiscal = fCidade && normalizarTextoBasico(a.municipio) === normalizarTextoBasico(fCidade) && String(a.uf).toUpperCase() === fUf;
    if (!dupFiscal) {
      list.push({ ...a, isFiscal: false });
    }
  }
  return list;
}

function resolverRotaAtivaInicial() {
  if (state.rotaAtiva?.codigo_ibge) return state.rotaAtiva;

  // 1) URL query string
  try {
    const params = new URLSearchParams(window.location.search);
    const ibgeParam = String(params.get("ibge") || "").trim();
    const cidParam = String(params.get("cidade") || "").trim();
    const ufParam = String(params.get("uf") || "").trim().toUpperCase();
    if (ibgeParam) {
      const hit = state.municipiosBrasil.find((m) => m.codigo_ibge === ibgeParam);
      if (hit) return hit;
      if (cidParam && ufParam) {
        return { codigo_ibge: ibgeParam, municipio: cidParam, uf: ufParam, label: `${cidParam} - ${ufParam}` };
      }
    } else if (cidParam) {
      const hit = encontrarCidadeIbgePorNomeUf(cidParam, ufParam);
      if (hit) return hit;
    }
  } catch {
    // ignore
  }

  // 2) Storage da unidade
  const salvo = loadJsonCache(getRotaStorageKey());
  if (salvo?.codigo_ibge && salvo?.municipio) {
    return salvo;
  }

  // 3) Sede fiscal da empresa ou cidade com cargas reais existentes
  const fCidade = String(state.fiscal?.cidade || "").trim();
  const fUf = String(state.fiscal?.uf || "").trim().toUpperCase();
  if (fCidade) {
    const hitFiscal = encontrarCidadeIbgePorNomeUf(fCidade, fUf);
    if (hitFiscal) return hitFiscal;
  }

  for (const area of getAllConfiguredMunicipalities()) {
    const hit = encontrarCidadeIbgePorNomeUf(area.municipio, area.uf);
    if (hit) return hit;
  }

  const primeiraCarga = (state.cargasFinalizadas || []).find((c) => c.cidade);
  if (primeiraCarga) {
    const hit = encontrarCidadeIbgePorNomeUf(primeiraCarga.cidade, primeiraCarga.uf);
    if (hit) return hit;
  }

  return null;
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

    await carregarListaMunicipiosBrasil();

    const rotaInicial = resolverRotaAtivaInicial();
    if (rotaInicial && (!state.rotaAtiva || state.rotaAtiva.codigo_ibge === rotaInicial.codigo_ibge)) {
      await ativarRotaNoMapaEAtualizar(rotaInicial, { fit: !state.rotaAtiva });
    } else if (state.rotaAtiva) {
      await carregarRegistrosReaisRotaAtiva(state.rotaAtiva);
      renderizarMapaCalorRotaAtiva();
    }

    renderizarTudo();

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
    totalCnpjsRota: 0,
    bairrosComVenda: 0,
    features: [],
  };
  const rota = state.rotaAtiva;
  const bairrosOficiaisCount = rota ? (state.cityBairrosCache[String(rota.codigo_ibge)] || []).length : 0;

  let bairroLider = null;
  for (const f of resumo.features || []) {
    const qtd = Number(f.properties?.cnpjsCount || 0);
    if (qtd > 0 && (!bairroLider || qtd > bairroLider.qtd)) {
      bairroLider = { nome: f.properties.bairroNome, qtd };
    }
  }

  const kpiFin = document.getElementById("kpiCargasFinalizadas");
  const kpiFinSub = document.getElementById("kpiCargasFinalizadasSub");
  if (kpiFin) kpiFin.textContent = String(resumo.totalCnpjsRota || 0);
  if (kpiFinSub) {
    kpiFinSub.textContent = rota
      ? `Únicos reais isolados em ${rota.municipio}/${rota.uf}`
      : "Selecione uma cidade brasileira";
  }

  const kpiBairros = document.getElementById("kpiBairrosMapeados");
  const kpiLider = document.getElementById("kpiBairroLider");
  if (kpiBairros) kpiBairros.textContent = String(bairrosOficiaisCount);
  if (kpiLider) {
    kpiLider.textContent = bairroLider
      ? `Líder: ${bairroLider.nome} (${bairroLider.qtd} CNPJs)`
      : bairrosOficiaisCount > 0
        ? "Nenhum CNPJ processado nesta rota"
        : "Selecione uma cidade com malha oficial";
  }

  const kpiMuns = document.getElementById("kpiMunicipiosCobertos");
  const kpiFiscal = document.getElementById("kpiMunicipioFiscal");
  if (kpiMuns) kpiMuns.textContent = rota ? `${rota.municipio}/${rota.uf}` : "—";
  if (kpiFiscal) {
    kpiFiscal.textContent = rota
      ? `Código IBGE: ${rota.codigo_ibge}`
      : state.fiscal?.cidade
        ? `Sede fiscal: ${state.fiscal.cidade}/${state.fiscal.uf || ""}`
        : "Configure cidade/UF em Minha Empresa";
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

  const muns = getAllConfiguredMunicipalities();
  if (!muns.length) {
    container.innerHTML = `<span class="text-[11px] text-slate-400 italic">Use o seletor acima para escolher qualquer cidade do Brasil.</span>`;
    return;
  }

  container.innerHTML = muns
    .map((m) => {
      const ativo =
        state.rotaAtiva &&
        normalizarSlugBairro(state.rotaAtiva.municipio) === normalizarSlugBairro(m.municipio) &&
        (!m.uf || state.rotaAtiva.uf === String(m.uf).toUpperCase());
      return `
        <button
          type="button"
          data-mun-atalho-nome="${esc(m.municipio)}"
          data-mun-atalho-uf="${esc(m.uf || "")}"
          class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
            ativo
              ? "bg-emerald-500 text-slate-950 font-black"
              : "bg-slate-900/70 text-slate-300 border border-white/10 hover:bg-white/10"
          }"
        >
          <i class="fa-solid ${m.isFiscal ? "fa-building" : "fa-location-dot"} text-[10px]"></i>
          ${esc(m.municipio)}${m.uf ? `/${esc(m.uf)}` : ""}
        </button>
      `;
    })
    .join("");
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
          <td class="px-4 py-3.5 text-slate-300">${esc(cli.bairro)}${cli.cidade ? ` • ${esc(cli.cidade)}/${esc(cli.uf)}` : ""}</td>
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
 * ATUALIZAÇÃO INCREMENTAL EM TEMPO REAL (ISOLADA NA ROTA ATIVA)
 * ========================================================================== */

function aplicarAtualizacaoIncrementalCnpj(payload) {
  if (!payload || !state.rotaAtiva) return;
  const cnpjDigits = sanitizeCnpjDigits(payload.cnpj || payload.cpf_cnpj || payload.cliente_cnpj);
  if (!isValidCnpjStrict(cnpjDigits)) return;

  const candidato = {
    id: payload.id || payload.carga_id || payload.cliente_id || cnpjDigits,
    cnpj: cnpjDigits,
    cliente: payload.nome_fantasia || payload.razao_social || payload.cliente || "Empresa",
    bairro: payload.bairro || "",
    cidade: payload.cidade || "",
    uf: payload.uf || "",
    municipio_ibge: payload.municipio_ibge || null,
    latitude: payload.latitude ?? null,
    longitude: payload.longitude ?? null,
  };

  // Isolamento estrito: não vaza dados de outra cidade/rota para a rota ativa
  if (!recordMatchesRotaAtiva(candidato, state.rotaAtiva)) {
    return;
  }

  state.registrosReaisRotaAtiva = [...(state.registrosReaisRotaAtiva || []), candidato];
  renderizarMapaCalorRotaAtiva();
  mostrarToast(`CNPJ atualizado na rota ${state.rotaAtiva.municipio}: ${candidato.bairro || candidato.cidade}`, "info");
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

  channel
    .on("broadcast", { event: "cnpj_mobile_processado" }, ({ payload }) => {
      aplicarAtualizacaoIncrementalCnpj(payload);
    })
    .on("broadcast", { event: "carga_finalizada" }, ({ payload }) => {
      if (payload && recordMatchesRotaAtiva(payload, state.rotaAtiva)) {
        carregarRegistrosReaisRotaAtiva(state.rotaAtiva).then(() => renderizarMapaCalorRotaAtiva());
      }
      mostrarToast("Nova carga finalizada recebida!", "info");
    })
    .on("broadcast", { event: "area_atualizada" }, () => carregarResumoCobertura({ skipAutoCnpjSync: true }))
    .on("broadcast", { event: "demanda_mobile" }, ({ payload }) => {
      if (payload && recordMatchesRotaAtiva(payload, state.rotaAtiva)) {
        carregarRegistrosReaisRotaAtiva(state.rotaAtiva).then(() => renderizarMapaCalorRotaAtiva());
      }
    })
    .subscribe();

  state.realtimeChannel = channel;

  // Assinatura incremental do Postgres filtrada pela empresa ativa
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
      ({ new: row }) => {
        if (row && recordMatchesRotaAtiva(row, state.rotaAtiva)) {
          aplicarAtualizacaoIncrementalCnpj(row);
        }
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
        const st = String(row?.status || "").toLowerCase();
        if (row && (st === "concluido" || st === "concluído") && recordMatchesRotaAtiva(row, state.rotaAtiva)) {
          aplicarAtualizacaoIncrementalCnpj(row);
        }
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
    mostrarToast(`Município ${municipio}/${uf} adicionado aos atalhos!`);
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

  // Eventos do Combobox Seletor de Cidades do Brasil (Rota Ativa)
  const inputCidade = document.getElementById("inputSeletorCidadeBrasil");
  const btnLimparCidade = document.getElementById("btnLimparBuscaCidadeBrasil");
  const dropdownCidade = document.getElementById("dropdownCidadesBrasil");

  inputCidade?.addEventListener("focus", () => {
    renderizarDropdownCidadesBrasil(inputCidade.value);
  });
  inputCidade?.addEventListener("input", () => {
    const val = inputCidade.value;
    btnLimparCidade?.classList.toggle("hidden", !val);
    renderizarDropdownCidadesBrasil(val);
  });
  btnLimparCidade?.addEventListener("click", () => {
    if (inputCidade) {
      inputCidade.value = "";
      inputCidade.focus();
    }
    btnLimparCidade.classList.add("hidden");
    renderizarDropdownCidadesBrasil("");
  });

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
    document.getElementById("tituloModalCnpj").textContent = "Processar CNPJ para a Rota Ativa";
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
  document.getElementById("btnVisaoBrasil2D")?.addEventListener("click", () => {
    state.map?.flyTo({ center: BRAZIL_CENTER, zoom: 3.7, pitch: 0, bearing: 0, duration: 900 });
  });
  document.getElementById("btnCentralizarMapa")?.addEventListener("click", () => {
    const code = String(state.rotaAtiva?.codigo_ibge || "");
    const bairros = code ? state.cityBairrosCache[code] || [] : [];
    focarCidadeRotaAtiva(state.cidadeAtivaGeom, bairros);
  });

  document.getElementById("formNovaArea")?.addEventListener("submit", salvarNovaArea);
  document.getElementById("formCapturaCnpjMobile")?.addEventListener("submit", enviarCnpjMobileEdgeFunction);

  document.getElementById("inputMobileCnpj")?.addEventListener("input", (e) => {
    e.target.value = formatarCnpjInput(e.target.value);
    const keyInput = document.getElementById("inputMobileIdempotencyKey");
    if (keyInput && !keyInput.value) keyInput.value = generateUuidV4();
  });

  document.getElementById("filtroBuscaBairro")?.addEventListener("input", renderizarMapaCalorRotaAtiva);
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
    const boxSeletor = document.getElementById("seletorCidadeBrasilBox");
    if (dropdownCidade && boxSeletor && !boxSeletor.contains(e.target)) {
      dropdownCidade.classList.add("hidden");
    }

    const ibgeBtn = e.target.closest("[data-ibge-select]");
    if (ibgeBtn) {
      const code = ibgeBtn.getAttribute("data-ibge-select");
      const found = (state.municipiosBrasil || []).find((m) => m.codigo_ibge === code);
      dropdownCidade?.classList.add("hidden");
      if (found) {
        if (inputCidade) inputCidade.value = found.label;
        btnLimparCidade?.classList.remove("hidden");
        await ativarRotaNoMapaEAtualizar(found, { fit: true });
      }
      return;
    }

    const atalhoBtn = e.target.closest("[data-mun-atalho-nome]");
    if (atalhoBtn) {
      const mun = atalhoBtn.getAttribute("data-mun-atalho-nome");
      const uf = atalhoBtn.getAttribute("data-mun-atalho-uf") || "";
      const found = encontrarCidadeIbgePorNomeUf(mun, uf);
      if (found) {
        if (inputCidade) inputCidade.value = found.label;
        await ativarRotaNoMapaEAtualizar(found, { fit: true });
      } else {
        mostrarToast(`Município ${mun}/${uf} ainda não carregado na base IBGE.`, "info");
      }
      return;
    }

    const tabBtn = e.target.closest("[data-cobertura-tab]");
    if (tabBtn) {
      switchCoberturaTab(tabBtn.getAttribute("data-cobertura-tab"));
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
        mostrarToast("Município removido dos atalhos.");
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
