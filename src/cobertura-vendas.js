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
  realtimeChannel: null,
  map: null,
  mapLoaded: false,
  statesGeoJson: null,
  munGeoJson: null,
  hoveredStateId: null,
  hoveredMunId: null,
  hoveredSectorId: null,
  mapClickBound: false,
  enderecosAtivos: false,
  todosEnderecosVendas: null,
  cityBairrosCache: {},
  cityBairrosLoading: new Set(),
  rotas: [],
  selectedRotaId: null,
  geocodeCache: loadJsonCache(GEOCODE_CACHE_KEY),
  geocodeQueueRunning: false,
  autoCnpjSyncRunning: false,
  cnpjsJaSincronizados: new Set(),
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

function normalizarTexto(v) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function formatarCnpjInput(val) {
  const d = String(val || "").replace(/\D/g, "").slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

function isValidCnpj(digits) {
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const calc = (base, w) => {
    const sum = base.split("").reduce((acc, dig, i) => acc + Number(dig) * w[i], 0);
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };
  const d1 = calc(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(digits.slice(0, 12) + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return digits.endsWith(`${d1}${d2}`);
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
 * MAPA ESTILO ELEIÇÕES EM ESCALA AZUL POR REGIÃO DA CIDADE + ROTAS CIRCULADAS
 * ========================================================================== */

function normGeoSlug(v) {
  return normalizarTexto(v).replace(/[^a-z0-9]/g, "");
}

function getElectoralTierColor(ratio, score) {
  if (!score || score <= 0) return null; // Sem preenchimento quando não vendido
  if (ratio >= 0.72) return "#26328c";   // Azul marinho intenso (>65% na foto)
  if (ratio >= 0.48) return "#4254b8";   // Azul forte (55-65% na foto)
  if (ratio >= 0.25) return "#7e8cd1";   // Azul médio/suave (50-55% na foto)
  if (ratio >= 0.12) return "#f09ea7";   // Rosa claro (45-50% na foto)
  return "#e65560";                      // Vermelho coral (menor venda na foto)
}

function getRotasStorageKey() {
  return `yase_cobertura_rotas_v1_${state.empresaId || "default"}`;
}

function salvarRotasLocal() {
  saveJsonCache(getRotasStorageKey(), state.rotas || []);
}

function carregarRotasLocal() {
  const saved = loadJsonCache(getRotasStorageKey());
  if (Array.isArray(saved) && saved.length) {
    state.rotas = saved;
  } else {
    state.rotas = [];
  }
  if (!state.selectedRotaId && state.rotas.length) {
    state.selectedRotaId = null; // Mostra todas as rotas ou a selecionada
  }
}

function lookupUfFromMunGeoJson(cidadeNome) {
  const slug = normGeoSlug(cidadeNome);
  if (!slug || !state.munGeoJson?.features?.length) return "";
  const hit = state.munGeoJson.features.find((f) => f.properties?.munSlug === slug && f.properties?.uf);
  return hit?.properties?.uf || "";
}

function parseRotaInput(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return [];

  const parts = raw
    .split(/\s+x\s+|->|→|[|;,]|\s+-\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const stops = [];
  let lastUf = "";

  for (const seg of parts) {
    let municipio = seg;
    let uf = "";

    const slashMatch = seg.match(/^(.+?)\s*[/\-]\s*([A-Za-z]{2})$/);
    const spaceMatch = seg.match(/^(.+?)\s+([A-Za-z]{2})$/);

    if (slashMatch) {
      municipio = slashMatch[1].trim();
      uf = slashMatch[2].toUpperCase();
    } else if (spaceMatch) {
      municipio = spaceMatch[1].trim();
      uf = spaceMatch[2].toUpperCase();
    }

    if (uf) lastUf = uf;
    stops.push({ municipio, uf });
  }

  const defaultUf = lastUf || String(state.fiscal?.uf || "").trim().toUpperCase();
  return stops
    .filter((s) => s.municipio.length >= 2)
    .map((s) => {
      const ufResolved = s.uf || lookupUfFromMunGeoJson(s.municipio) || defaultUf;
      return {
        municipio: s.municipio,
        uf: ufResolved,
        slug: normGeoSlug(s.municipio),
      };
    });
}

function resolveMunicipalityFeature(cidade, uf) {
  if (!state.munGeoJson?.features?.length) return null;
  const slug = normGeoSlug(cidade);
  const ufNorm = String(uf || "").trim().toUpperCase();
  if (!slug) return null;

  if (/^[A-Z]{2}$/.test(ufNorm)) {
    const exact = state.munGeoJson.features.find(
      (f) => f.properties?.munSlug === slug && f.properties?.uf === ufNorm,
    );
    if (exact) return exact;
  }
  return state.munGeoJson.features.find((f) => f.properties?.munSlug === slug) || null;
}

function getGeometryBbox(geometry) {
  if (!geometry?.coordinates) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const visitRing = (ring) => {
    for (const pt of ring || []) {
      const x = Number(pt[0]);
      const y = Number(pt[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  };

  if (geometry.type === "Polygon") {
    visitRing(geometry.coordinates[0]);
  } else if (geometry.type === "MultiPolygon") {
    for (const poly of geometry.coordinates) visitRing(poly[0]);
  }

  if (!Number.isFinite(minX)) return null;
  const w = Math.max(0.02, maxX - minX);
  const h = Math.max(0.02, maxY - minY);
  return {
    minX,
    maxX,
    minY,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    rx: w * 0.19,
    ry: h * 0.19,
    radiusKm: Math.max(10, Math.hypot(w * 111 * Math.cos((((minY + maxY) / 2) * Math.PI) / 180), h * 111) * 0.56),
  };
}

function clipRingHalfPlane(ring, edge, val) {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const inside = (pt) => {
    if (edge === "minX") return pt[0] >= val;
    if (edge === "maxX") return pt[0] <= val;
    if (edge === "minY") return pt[1] >= val;
    return pt[1] <= val;
  };
  const intersect = (a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    if (edge === "minX" || edge === "maxX") {
      if (Math.abs(dx) < 1e-12) return [val, a[1]];
      const t = (val - a[0]) / dx;
      return [val, a[1] + t * dy];
    }
    if (Math.abs(dy) < 1e-12) return [a[0], val];
    const t = (val - a[1]) / dy;
    return [a[0] + t * dx, val];
  };

  const openPts =
    ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring.slice();

  let output = openPts;
  const edges = [[edge, val]];
  for (const [e, v] of edges) {
    if (!output.length) break;
    const input = output;
    output = [];
    let prev = input[input.length - 1];
    let prevIn = inside(prev);
    for (const curr of input) {
      const currIn = inside(curr);
      if (currIn) {
        if (!prevIn) output.push(intersect(prev, curr));
        output.push(curr);
      } else if (prevIn) {
        output.push(intersect(prev, curr));
      }
      prev = curr;
      prevIn = currIn;
    }
  }
  if (output.length < 3) return [];
  output.push([output[0][0], output[0][1]]);
  return output;
}

function clipGeometryToRect(geometry, rect) {
  if (!geometry?.coordinates) return null;
  const polys =
    geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates
        : [];

  const clippedPolys = [];
  for (const poly of polys) {
    let ring = poly[0];
    if (!ring || ring.length < 4) continue;
    if (rect.minX != null) ring = clipRingHalfPlane(ring, "minX", rect.minX);
    if (rect.maxX != null && ring.length >= 4) ring = clipRingHalfPlane(ring, "maxX", rect.maxX);
    if (rect.minY != null && ring.length >= 4) ring = clipRingHalfPlane(ring, "minY", rect.minY);
    if (rect.maxY != null && ring.length >= 4) ring = clipRingHalfPlane(ring, "maxY", rect.maxY);
    if (ring.length >= 4) clippedPolys.push([ring]);
  }

  if (!clippedPolys.length) return null;
  if (clippedPolys.length === 1) {
    return { type: "Polygon", coordinates: clippedPolys[0] };
  }
  return { type: "MultiPolygon", coordinates: clippedPolys };
}

function createCircleRing(lng, lat, radiusKm, steps = 56) {
  const latDeg = radiusKm / 111.32;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const lngDeg = radiusKm / (111.32 * cosLat);
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([lng + Math.cos(a) * lngDeg, lat + Math.sin(a) * latDeg]);
  }
  return pts;
}

function createCirclePolygonGeometry(lng, lat, radiusKm) {
  return { type: "Polygon", coordinates: [createCircleRing(lng, lat, radiusKm)] };
}

function computeConvexHull(points) {
  if (!Array.isArray(points) || points.length < 3) return points || [];
  const sorted = points
    .slice()
    .sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  if (hull.length >= 3) hull.push([hull[0][0], hull[0][1]]);
  return hull;
}

function buildUrbanCityEnvelopeGeometry(sitesArr) {
  if (!Array.isArray(sitesArr) || !sitesArr.length) return null;
  if (sitesArr.length === 1) {
    return createCirclePolygonGeometry(sitesArr[0].lng, sitesArr[0].lat, 2.4);
  }

  // Envolve firmemente apenas a malha urbana onde os bairros da cidade estão (sem invadir área rural regional)
  const cloud = [];
  const rKm = sitesArr.length <= 3 ? 2.2 : 1.15;
  for (const s of sitesArr) {
    const latDeg = rKm / 111.32;
    const cosLat = Math.max(0.25, Math.cos((s.lat * Math.PI) / 180));
    const lngDeg = rKm / (111.32 * cosLat);
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      cloud.push([s.lng + Math.cos(a) * lngDeg, s.lat + Math.sin(a) * latDeg]);
    }
  }
  const hull = computeConvexHull(cloud);
  if (hull.length < 4) {
    return createCirclePolygonGeometry(sitesArr[0].lng, sitesArr[0].lat, 2.4);
  }
  return { type: "Polygon", coordinates: [hull] };
}

function clipRingLinearHalfPlane(ring, a, b, c) {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const open =
    ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring.slice();
  if (open.length < 3) return [];

  const out = [];
  let prev = open[open.length - 1];
  let prevVal = a * prev[0] + b * prev[1] - c;

  for (const curr of open) {
    const currVal = a * curr[0] + b * curr[1] - c;
    const prevIn = prevVal <= 1e-11;
    const currIn = currVal <= 1e-11;
    if (currIn) {
      if (!prevIn) {
        const denom = currVal - prevVal;
        const t = Math.abs(denom) > 1e-14 ? -prevVal / denom : 0.5;
        out.push([prev[0] + t * (curr[0] - prev[0]), prev[1] + t * (curr[1] - prev[1])]);
      }
      out.push(curr);
    } else if (prevIn) {
      const denom = currVal - prevVal;
      const t = Math.abs(denom) > 1e-14 ? -prevVal / denom : 0.5;
      out.push([prev[0] + t * (curr[0] - prev[0]), prev[1] + t * (curr[1] - prev[1])]);
    }
    prev = curr;
    prevVal = currVal;
  }

  if (out.length < 3) return [];
  out.push([out[0][0], out[0][1]]);
  return out;
}

function buildVoronoiCellGeometry(cityGeometry, site, allSites) {
  if (!cityGeometry?.coordinates || !site) return null;
  const polys =
    cityGeometry.type === "Polygon"
      ? [cityGeometry.coordinates]
      : cityGeometry.type === "MultiPolygon"
        ? cityGeometry.coordinates
        : [];

  const clippedPolys = [];
  for (const poly of polys) {
    let ring = poly[0];
    if (!ring || ring.length < 4) continue;
    for (const other of allSites) {
      if (other === site) continue;
      const dx = other.lng - site.lng;
      const dy = other.lat - site.lat;
      if (Math.hypot(dx, dy) < 1e-7) continue;
      const c = (other.lng * other.lng + other.lat * other.lat - (site.lng * site.lng + site.lat * site.lat)) / 2;
      ring = clipRingLinearHalfPlane(ring, dx, dy, c);
      if (ring.length < 4) break;
    }
    if (ring.length >= 4) clippedPolys.push([ring]);
  }

  if (!clippedPolys.length) return null;
  if (clippedPolys.length === 1) return { type: "Polygon", coordinates: clippedPolys[0] };
  return { type: "MultiPolygon", coordinates: clippedPolys };
}

function pointInRing(lng, lat, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInGeometry(lng, lat, geometry) {
  if (!geometry?.coordinates || !Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  if (geometry.type === "Polygon") {
    if (!pointInRing(lng, lat, geometry.coordinates[0])) return false;
    for (let h = 1; h < geometry.coordinates.length; h += 1) {
      if (pointInRing(lng, lat, geometry.coordinates[h])) return false;
    }
    return true;
  }
  if (geometry.type === "MultiPolygon") {
    for (const poly of geometry.coordinates) {
      if (!pointInRing(lng, lat, poly[0])) continue;
      let inHole = false;
      for (let h = 1; h < poly.length; h += 1) {
        if (pointInRing(lng, lat, poly[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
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

function parseOverpassBairrosJson(json) {
  const elements = Array.isArray(json?.elements) ? json.elements : [];
  const byNameMap = new Map();

  for (const el of elements) {
    const name = String(el?.tags?.name || "").trim();
    if (!name) continue;
    const slug = normGeoSlug(name);
    if (!slug) continue;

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
    // Ignora polígonos gigantes (ex: limite do município/estado inteiro com > 0.32 graus)
    if (bbox.maxX - bbox.minX > 0.32 || bbox.maxY - bbox.minY > 0.32) continue;

    // Se houver duplicata do mesmo bairro, prefere relation/polígono mais completo
    const prev = byNameMap.get(slug);
    if (!prev || el.type === "relation") {
      byNameMap.set(slug, { name, slug, geometry, bbox });
    }
  }

  return Array.from(byNameMap.values());
}

async function carregarBairrosReaisCidade(cityKey, sitesArr, metaBbox) {
  if (!cityKey || state.cityBairrosCache[cityKey] || state.cityBairrosLoading.has(cityKey)) return;
  state.cityBairrosLoading.add(cityKey);

  try {
    const idbKey = `bairros_v2_${cityKey}`;
    const cached = await readGeoIdb(idbKey);
    if (Array.isArray(cached) && cached.length) {
      state.cityBairrosCache[cityKey] = cached;
      renderizarMapaEleitoral();
      return;
    }

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const s of sitesArr || []) {
      if (s.lat < minLat) minLat = s.lat;
      if (s.lat > maxLat) maxLat = s.lat;
      if (s.lng < minLng) minLng = s.lng;
      if (s.lng > maxLng) maxLng = s.lng;
    }
    if (!Number.isFinite(minLat) && metaBbox) {
      minLat = metaBbox.minY;
      maxLat = metaBbox.maxY;
      minLng = metaBbox.minX;
      maxLng = metaBbox.maxX;
    }
    if (!Number.isFinite(minLat)) return;

    const pad = 0.045;
    const south = (minLat - pad).toFixed(5);
    const north = (maxLat + pad).toFixed(5);
    const west = (minLng - pad).toFixed(5);
    const east = (maxLng + pad).toFixed(5);

    const overpassQuery = `[out:json][timeout:18];(relation["boundary"="administrative"]["admin_level"~"9|10"](${south},${west},${north},${east});way["boundary"="administrative"]["admin_level"~"9|10"](${south},${west},${north},${east});relation["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east});way["place"~"suburb|neighbourhood|quarter"](${south},${west},${north},${east}););out geom;`;

    const endpoints = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
    ];

    let bairrosPolys = null;
    for (const ep of endpoints) {
      try {
        const res = await fetch(ep, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
          body: `data=${encodeURIComponent(overpassQuery)}`,
        });
        if (!res.ok) continue;
        const json = await res.json();
        const parsed = parseOverpassBairrosJson(json);
        if (parsed.length > 0) {
          bairrosPolys = parsed;
          break;
        }
      } catch {
        // tenta próximo espelho
      }
    }

    if (bairrosPolys && bairrosPolys.length) {
      state.cityBairrosCache[cityKey] = bairrosPolys;
      writeGeoIdb(idbKey, bairrosPolys);
      renderizarMapaEleitoral();
    } else {
      state.cityBairrosCache[cityKey] = [];
    }
  } finally {
    state.cityBairrosLoading.delete(cityKey);
  }
}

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

function getEstadoUF(feature) {
  const p = feature?.properties || {};
  const sigla = String(p.sigla || p.SIGLA || p.uf || p.UF || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(sigla)) return sigla;
  const nome = normalizarTexto(p.name || p.nome || p.NAME || p.Estado || "");
  return BRAZIL_STATE_NAME_TO_UF[nome] || "";
}

function summarizeEmpresasSet(empresasSet, fallbackText = "Nenhuma empresa atendida") {
  const list = Array.from(empresasSet || []).filter(Boolean);
  if (!list.length) return fallbackText;
  if (list.length <= 4) return list.join(", ");
  return `${list.slice(0, 4).join(", ")} +${list.length - 4}`;
}

function formatPopupCardHtml({ empresasText, finalizados }) {
  const empresaFinal = String(empresasText || "").trim() || "Nenhuma empresa atendida";
  const finNum = Number(finalizados || 0);
  return `
    <div style="min-width:205px;max-width:290px;font-family:sans-serif;padding:2px 0">
      <p style="font-size:13px;font-weight:900;color:#ffffff;margin:0 0 6px;line-height:1.35">${esc(empresaFinal)}</p>
      <div style="font-size:12px;color:#e2e8f0">
        Cargas Finalizadas: <strong style="color:${finNum > 0 ? "#4ade80" : "#facc15"}">${esc(finNum)}</strong>
      </div>
    </div>
  `;
}

function buildStateStatsMap() {
  const stats = new Map();
  const ensure = (uf) => {
    const key = String(uf || "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(key)) return null;
    if (!stats.has(key)) {
      stats.set(key, { uf: key, clientes: 0, finalizados: 0, extintores: 0, score: 0, cidades: new Set(), empresas: new Set() });
    }
    return stats.get(key);
  };

  for (const b of getFilteredBairros()) {
    const s = ensure(b.uf || state.fiscal?.uf);
    if (!s) continue;
    s.clientes += Number(b.total_clientes || 0);
    s.finalizados += Number(b.total_finalizados || 0);
    s.extintores += Number(b.total_extintores || 0);
    s.score += Number(b.score_calor || 0);
    if (b.cidade) s.cidades.add(b.cidade);
  }

  for (const c of state.cargasFinalizadas || []) {
    const s = ensure(c.uf || state.fiscal?.uf);
    if (!s) continue;
    if (c.cliente) s.empresas.add(String(c.cliente).trim());
    if (c.cidade) s.cidades.add(c.cidade);
    if (s.finalizados === 0) s.finalizados += 1;
    if (s.score === 0) s.score = 1;
  }

  for (const m of getAllConfiguredMunicipalities()) {
    const s = ensure(m.uf);
    if (!s) continue;
    if (m.municipio) s.cidades.add(m.municipio);
    if (s.score === 0) s.score = 1;
  }

  return stats;
}

function buildMunicipalityStatsMap() {
  const byFullKey = new Map();
  const byCityOnly = new Map();

  const applyRecord = (map, mapKey, cidade, ufNorm, data) => {
    if (!map.has(mapKey)) {
      map.set(mapKey, { cidade, uf: ufNorm, clientes: 0, finalizados: 0, extintores: 0, score: 0, empresas: new Set() });
    }
    const entry = map.get(mapKey);
    entry.clientes += Number(data.clientes || 0);
    entry.finalizados += Number(data.finalizados || 0);
    entry.extintores += Number(data.extintores || 0);
    entry.score += Number(data.score || 0);
    if (data.empresa) entry.empresas.add(String(data.empresa).trim());
  };

  const addRecord = (cidade, uf, data) => {
    const slug = normGeoSlug(cidade);
    if (!slug || slug.includes("naoinformado")) return;
    const ufNorm = String(uf || "").trim().toUpperCase();
    const key = `${slug}|${ufNorm}`;
    if (/^[A-Z]{2}$/.test(ufNorm)) {
      applyRecord(byFullKey, key, cidade, ufNorm, data);
    }
    applyRecord(byCityOnly, slug, cidade, ufNorm, data);
  };

  for (const b of getFilteredBairros()) {
    addRecord(b.cidade, b.uf || state.fiscal?.uf, {
      clientes: b.total_clientes || 0,
      finalizados: b.total_finalizados || 0,
      extintores: b.total_extintores || 0,
      score: b.score_calor || 1,
    });
  }

  for (const c of state.cargasFinalizadas || []) {
    if (!c.cidade) continue;
    const ufNorm = String(c.uf || state.fiscal?.uf || "").trim().toUpperCase();
    const munSel = state.selectedMunicipio;
    if (munSel !== "TODOS" && `${normalizarTexto(c.cidade)}|${ufNorm}` !== munSel) continue;
    const slug = normGeoSlug(c.cidade);
    const key = `${slug}|${ufNorm}`;
    const existingFull = byFullKey.get(key);
    const existingCity = byCityOnly.get(slug);
    if (existingFull || existingCity) {
      if (existingFull) {
        if (c.cliente) existingFull.empresas.add(String(c.cliente).trim());
        if (existingFull.finalizados === 0) existingFull.finalizados += 1;
      }
      if (existingCity) {
        if (c.cliente) existingCity.empresas.add(String(c.cliente).trim());
        if (existingCity.finalizados === 0) existingCity.finalizados += 1;
      }
    } else {
      addRecord(c.cidade, ufNorm, {
        clientes: 1,
        finalizados: 1,
        extintores: Number(c.qtd_extintores || 0),
        score: Math.max(4, Number(c.qtd_extintores || 0)),
        empresa: c.cliente || "",
      });
    }
  }

  for (const m of getAllConfiguredMunicipalities()) {
    const slug = normGeoSlug(m.municipio);
    const ufNorm = String(m.uf || "").trim().toUpperCase();
    const munSel = state.selectedMunicipio;
    if (munSel !== "TODOS" && `${normalizarTexto(m.municipio)}|${ufNorm}` !== munSel) continue;
    if (!byFullKey.has(`${slug}|${ufNorm}`)) {
      addRecord(m.municipio, ufNorm, { clientes: 0, finalizados: 0, extintores: 0, score: 1 });
    }
  }

  return { byFullKey, byCityOnly };
}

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
    renderizarMapaEleitoral();

    // Carrega os 5.570 municípios do Brasil em paralelo sem travar o mapa inicial
    carregarMunicipiosBrasilGeoJson().then((munGeo) => {
      if (munGeo && state.map && state.mapLoaded) {
        configurarCamadasMapaEleitoral();
        renderizarMapaEleitoral();
      }
    });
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

  // Sombra suave na base do pino
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.ellipse(24, 58, 7, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Corpo estilo pino vermelho Google Maps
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

  // Ponto central branco do pino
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

async function carregarMunicipiosBrasilGeoJson() {
  if (state.munGeoJson) return state.munGeoJson;
  let geojson = await readGeoIdb("brazil_mun_v1");

  if (!geojson) {
    try {
      const res = await fetch(
        "https://raw.githubusercontent.com/tbrugz/geodata-br/master/geojson/geojs-100-mun.json",
      );
      if (res.ok) {
        geojson = await res.json();
        writeGeoIdb("brazil_mun_v1", geojson);
      }
    } catch {
      geojson = null;
    }
  }

  if (geojson?.features) {
    geojson.features = geojson.features.map((f, idx) => {
      const p = f.properties || {};
      const ibgeCode = String(p.id || p.codarea || f.id || "");
      const uf = p.uf || IBGE_UF_CODE_TO_SIGLA[ibgeCode.slice(0, 2)] || "";
      const nome = String(p.name || p.nome || p.description || "").trim();
      return {
        ...f,
        id: idx + 1,
        properties: {
          ...p,
          uf,
          munNome: nome,
          munSlug: normGeoSlug(nome),
        },
      };
    });
  }

  state.munGeoJson = geojson;
  return geojson;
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
      properties: {
        ...f.properties,
        uf: getEstadoUF(f),
      },
    }));
  }

  state.statesGeoJson = geojson;
  return geojson;
}

function getPolygonCenter(geometry) {
  if (!geometry) return null;
  const ring =
    geometry.type === "Polygon"
      ? geometry.coordinates[0]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates.reduce((best, poly) => (poly[0].length > best.length ? poly[0] : best), [])
        : null;
  if (!ring || !ring.length) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

function configurarCamadasMapaEleitoral() {
  if (!state.map) return;

  // Insere as camadas de pintura ABAIXO das ruas/avenidas/rótulos do estilo vetorial Liberty
  // garantindo que rodovias, ruas e nomes dos bairros fiquem nítidos por cima exatamente como na foto
  const styleLayers = state.map.getStyle()?.layers || [];
  const roadOrSymbolLayer = styleLayers.find((l) => {
    const lid = String(l.id || "").toLowerCase();
    return (
      l.type === "symbol" ||
      lid.includes("road") ||
      lid.includes("highway") ||
      lid.includes("bridge") ||
      lid.includes("tunnel") ||
      lid.includes("transportation") ||
      lid.includes("rail")
    );
  });
  const beforeRoadId = roadOrSymbolLayer ? roadOrSymbolLayer.id : undefined;

  if (state.statesGeoJson && !state.map.getSource("brazil-states")) {
    state.map.addSource("brazil-states", { type: "geojson", data: state.statesGeoJson });
  }
  if (state.munGeoJson && !state.map.getSource("brazil-municipalities")) {
    state.map.addSource("brazil-municipalities", { type: "geojson", data: state.munGeoJson });
  }
  if (!state.map.getSource("brazil-state-labels")) {
    state.map.addSource("brazil-state-labels", {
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
  if (!state.map.getSource("cobertura-city-outlines")) {
    state.map.addSource("cobertura-city-outlines", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!state.map.getSource("cobertura-sector-labels")) {
    state.map.addSource("cobertura-sector-labels", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!state.map.getSource("rota-circles")) {
    state.map.addSource("rota-circles", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!state.map.getSource("rota-corridor")) {
    state.map.addSource("rota-corridor", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!state.map.getSource("rota-stops")) {
    state.map.addSource("rota-stops", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!state.map.getSource("cobertura-points")) {
    state.map.addSource("cobertura-points", {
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

  // 1) Polígonos dos Bairros da Cidade inseridos ABAIXO das ruas/avenidas vetoriais (estilo exato da foto)
  if (!state.map.getLayer("cobertura-city-sectors-fill")) {
    state.map.addLayer(
      {
        id: "cobertura-city-sectors-fill",
        type: "fill",
        source: "cobertura-city-sectors",
        paint: {
          "fill-color": ["coalesce", ["get", "fillColor"], "#7e8cd1"],
          "fill-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            5.5,
            ["case", ["boolean", ["feature-state", "hover"], false], 0.85, 0.72],
            11,
            ["case", ["boolean", ["feature-state", "hover"], false], 0.78, 0.65],
            14,
            ["case", ["boolean", ["feature-state", "hover"], false], 0.72, 0.58],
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
            "#ffffff",
            "#1e293b",
          ],
          "line-width": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            2.2,
            0.7,
          ],
          "line-opacity": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            0.95,
            0.25,
          ],
        },
      },
      beforeRoadId,
    );

    state.map.on("mousemove", "cobertura-city-sectors-fill", (e) => {
      if (!e.features?.length) return;
      state.map.getCanvas().style.cursor = "pointer";
      const fid = e.features[0].id;
      if (state.hoveredSectorId !== null && state.hoveredSectorId !== fid) {
        state.map.setFeatureState({ source: "cobertura-city-sectors", id: state.hoveredSectorId }, { hover: false });
      }
      state.hoveredSectorId = fid;
      state.map.setFeatureState({ source: "cobertura-city-sectors", id: fid }, { hover: true });
    });

    state.map.on("mouseleave", "cobertura-city-sectors-fill", () => {
      state.map.getCanvas().style.cursor = "";
      if (state.hoveredSectorId !== null) {
        state.map.setFeatureState({ source: "cobertura-city-sectors", id: state.hoveredSectorId }, { hover: false });
        state.hoveredSectorId = null;
      }
    });
  }

  // 2) Municípios transparentes (só contorno sutil e realce no hover)
  if (state.map.getSource("brazil-municipalities") && !state.map.getLayer("brazil-municipalities-fill")) {
    const beforeMunOrder = state.map.getLayer("brazil-states-line") ? "brazil-states-line" : beforeRoadId;

    state.map.addLayer(
      {
        id: "brazil-municipalities-fill",
        type: "fill",
        source: "brazil-municipalities",
        paint: {
          "fill-color": "#38bdf8",
          "fill-opacity": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            0.12,
            0.0,
          ],
        },
      },
      beforeMunOrder,
    );

    state.map.addLayer(
      {
        id: "brazil-municipalities-line",
        type: "line",
        source: "brazil-municipalities",
        paint: {
          "line-color": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            "#ffffff",
            "#475569",
          ],
          "line-width": [
            "case",
            ["boolean", ["feature-state", "hover"], false],
            1.4,
            0.4,
          ],
          "line-opacity": 0.3,
        },
      },
      beforeMunOrder,
    );

    state.map.on("mousemove", "brazil-municipalities-fill", (e) => {
      if (!e.features?.length) return;
      state.map.getCanvas().style.cursor = "pointer";
      const fid = e.features[0].id;
      if (state.hoveredMunId !== null && state.hoveredMunId !== fid) {
        state.map.setFeatureState({ source: "brazil-municipalities", id: state.hoveredMunId }, { hover: false });
      }
      state.hoveredMunId = fid;
      state.map.setFeatureState({ source: "brazil-municipalities", id: fid }, { hover: true });
    });

    state.map.on("mouseleave", "brazil-municipalities-fill", () => {
      state.map.getCanvas().style.cursor = "";
      if (state.hoveredMunId !== null) {
        state.map.setFeatureState({ source: "brazil-municipalities", id: state.hoveredMunId }, { hover: false });
        state.hoveredMunId = null;
      }
    });
  }

  // 3) Divisas entre Estados
  if (state.map.getSource("brazil-states") && !state.map.getLayer("brazil-states-fill")) {
    state.map.addLayer(
      {
        id: "brazil-states-fill",
        type: "fill",
        source: "brazil-states",
        paint: {
          "fill-color": "#38bdf8",
          "fill-opacity": 0,
        },
      },
      beforeRoadId,
    );
  }

  if (state.map.getSource("brazil-states") && !state.map.getLayer("brazil-states-line")) {
    state.map.addLayer(
      {
        id: "brazil-states-line",
        type: "line",
        source: "brazil-states",
        paint: {
          "line-color": "#64748b",
          "line-width": 1.1,
          "line-opacity": 0.45,
        },
      },
      beforeRoadId,
    );
  }

  // 4) Siglas dos estados centralizadas
  if (!state.map.getLayer("brazil-state-labels-layer")) {
    state.map.addLayer({
      id: "brazil-state-labels-layer",
      type: "symbol",
      source: "brazil-state-labels",
      maxzoom: 8,
      layout: {
        "text-field": ["get", "uf"],
        "text-size": 12,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": "#ffffff",
        "text-halo-color": "#020617",
        "text-halo-width": 2.2,
      },
    });
  }

  // 5) Círculos das cidades da Rota + corredor conectando cidades
  if (!state.map.getLayer("rota-circles-fill")) {
    state.map.addLayer({
      id: "rota-circles-fill",
      type: "fill",
      source: "rota-circles",
      paint: {
        "fill-color": "#38bdf8",
        "fill-opacity": 0.07,
      },
    });
  }

  if (!state.map.getLayer("rota-circles-line")) {
    state.map.addLayer({
      id: "rota-circles-line",
      type: "line",
      source: "rota-circles",
      paint: {
        "line-color": "#38bdf8",
        "line-width": 2.4,
        "line-dasharray": [3, 2],
        "line-opacity": 0.95,
      },
    });
  }

  if (!state.map.getLayer("rota-corridor-line")) {
    state.map.addLayer({
      id: "rota-corridor-line",
      type: "line",
      source: "rota-corridor",
      paint: {
        "line-color": "#7dd3fc",
        "line-width": 2.2,
        "line-dasharray": [2, 2],
        "line-opacity": 0.9,
      },
    });
  }

  if (!state.map.getLayer("rota-stops-labels")) {
    state.map.addLayer({
      id: "rota-stops-labels",
      type: "symbol",
      source: "rota-stops",
      layout: {
        "text-field": ["get", "label"],
        "text-size": 12,
        "text-offset": [0, -1.2],
        "text-anchor": "bottom",
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": "#7dd3fc",
        "text-halo-color": "#020617",
        "text-halo-width": 2.0,
      },
    });
  }

  // 6) Rótulos dos bairros apenas no fallback raster (no mapa vetorial Liberty o próprio mapa já exibe os nomes nítidos)
  if (!state.isVectorBaseMap && !state.map.getLayer("cobertura-bairro-labels")) {
    state.map.addLayer({
      id: "cobertura-bairro-labels",
      type: "symbol",
      source: "cobertura-points",
      minzoom: 11,
      layout: {
        "text-field": ["get", "bairro"],
        "text-size": 10.5,
        "text-anchor": "center",
        "text-allow-overlap": false,
      },
      paint: {
        "text-color": "#0f172a",
        "text-halo-color": "#ffffff",
        "text-halo-width": 2.0,
      },
    });
  }

  // 8) Pinos vermelhos estilo Google Maps para TODOS os endereços de vendas realizados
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

  // Handler único de clique (card preto com SOMENTE Nome da Empresa + Cargas Finalizadas)
  if (!state.mapClickBound) {
    state.mapClickBound = true;
    state.map.on("click", (e) => {
      const candidateLayers = [
        "enderecos-vendas-pins",
        "cobertura-city-sectors-fill",
        "rota-circles-fill",
        "brazil-municipalities-fill",
        "brazil-states-fill",
      ].filter((id) => Boolean(state.map.getLayer(id)));
      if (!candidateLayers.length) return;
      const hits = state.map.queryRenderedFeatures(e.point, { layers: candidateLayers });
      if (!hits.length) return;

      const top = hits[0];
      const p = top.properties || {};
      new window.maplibregl.Popup({ offset: 10 })
        .setLngLat(e.lngLat)
        .setHTML(
          formatPopupCardHtml({
            empresasText: p.empresasTexto,
            finalizados: p.finalizados,
          }),
        )
        .addTo(state.map);
    });
  }
}

async function geocodeLocation(query) {
  const key = normalizarTexto(query);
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

function getFilteredBairros() {
  const munSel = state.selectedMunicipio;
  const search = normalizarTexto(document.getElementById("filtroBuscaBairro")?.value || "");

  return (state.bairrosHeatmap || []).filter((item) => {
    const munKey = `${normalizarTexto(item.cidade)}|${String(item.uf || "").toUpperCase()}`;
    if (munSel !== "TODOS" && munKey !== munSel) return false;
    if (search && !normalizarTexto(item.bairro).includes(search) && !normalizarTexto(item.cidade).includes(search)) {
      return false;
    }
    return true;
  });
}

function resolveCoordsForBairro(b) {
  const cacheKey = normalizarTexto(`${b.bairro}, ${b.cidade}, ${b.uf}, Brasil`);
  const cityKey = normalizarTexto(`${b.cidade}, ${b.uf}, Brasil`);

  if (Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng)) && b.lat !== null && b.lng !== null) {
    return { lat: Number(b.lat), lng: Number(b.lng) };
  }
  if (state.geocodeCache[cacheKey]) return state.geocodeCache[cacheKey];
  if (state.geocodeCache[cityKey]) {
    const base = state.geocodeCache[cityKey];
    let hash = 0;
    for (let i = 0; i < String(b.bairro).length; i += 1) {
      hash = (hash * 31 + String(b.bairro).charCodeAt(i)) % 1000;
    }
    return {
      lat: base.lat + ((hash % 40) - 20) * 0.0014,
      lng: base.lng + (((hash >> 3) % 40) - 20) * 0.0014,
    };
  }
  return null;
}

function renderizarMapaEleitoral() {
  if (!state.map || !state.mapLoaded) return;

  const { byFullKey, byCityOnly } = buildMunicipalityStatsMap();
  const stateStats = buildStateStatsMap();

  // 1) Atualiza rótulos dos Estados e dados p/ clique sem cor amarela/verde
  if (state.statesGeoJson && state.map.getSource("brazil-states")) {
    const labelFeatures = [];
    const enrichedFeatures = state.statesGeoJson.features.map((f) => {
      const uf = f.properties?.uf || getEstadoUF(f);
      const st = stateStats.get(uf);
      const center = getPolygonCenter(f.geometry);
      if (center && uf) {
        labelFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: center },
          properties: { uf },
        });
      }
      return {
        ...f,
        properties: {
          ...f.properties,
          uf,
          finalizados: st?.finalizados || 0,
          empresasTexto: summarizeEmpresasSet(st?.empresas),
        },
      };
    });

    state.map.getSource("brazil-states").setData({
      type: "FeatureCollection",
      features: enrichedFeatures,
    });
    state.map.getSource("brazil-state-labels")?.setData({
      type: "FeatureCollection",
      features: labelFeatures,
    });
  }

  // 2) Atualiza metadados dos municípios (transparente sem amarelo/verde)
  if (state.munGeoJson && state.map.getSource("brazil-municipalities")) {
    const enrichedMun = state.munGeoJson.features.map((f) => {
      const p = f.properties || {};
      const fullKey = p.uf ? `${p.munSlug}|${p.uf}` : "";
      const st = (fullKey && byFullKey.get(fullKey)) || (!p.uf ? byCityOnly.get(p.munSlug) : null) || null;
      return {
        ...f,
        properties: {
          ...p,
          finalizados: st?.finalizados || 0,
          empresasTexto: summarizeEmpresasSet(st?.empresas),
        },
      };
    });

    state.map.getSource("brazil-municipalities").setData({
      type: "FeatureCollection",
      features: enrichedMun,
    });
  }

  // 3) Monta lista unificada de ocorrências por bairro (bairrosHeatmap + cargasFinalizadas)
  const empresasPorBairro = new Map();
  const cargasPorBairro = new Map();
  const bairroFallbackMap = new Map();

  const searchBairro = normalizarTexto(document.getElementById("filtroBuscaBairro")?.value || "");
  for (const c of state.cargasFinalizadas || []) {
    if (!c.cidade) continue;
    const bNome = String(c.bairro || "Centro").trim();
    const cNome = String(c.cidade || "").trim();
    const uNome = String(c.uf || state.fiscal?.uf || "").trim().toUpperCase();
    const munSel = state.selectedMunicipio;
    if (munSel !== "TODOS" && `${normalizarTexto(cNome)}|${uNome}` !== munSel) continue;
    if (searchBairro && !normalizarTexto(bNome).includes(searchBairro) && !normalizarTexto(cNome).includes(searchBairro)) {
      continue;
    }

    const k = `${normGeoSlug(bNome)}|${normGeoSlug(cNome)}|${uNome}`;
    if (!empresasPorBairro.has(k)) empresasPorBairro.set(k, new Set());
    if (c.cliente) empresasPorBairro.get(k).add(String(c.cliente).trim());
    cargasPorBairro.set(k, (cargasPorBairro.get(k) || 0) + 1);

    if (!bairroFallbackMap.has(k)) {
      bairroFallbackMap.set(k, {
        bairro: bNome,
        cidade: cNome,
        uf: uNome,
        total_finalizados: 0,
        score_calor: 0,
        lat: c.latitude ?? null,
        lng: c.longitude ?? null,
      });
    }
    const fb = bairroFallbackMap.get(k);
    fb.total_finalizados += 1;
    fb.score_calor += Math.max(4, Number(c.qtd_extintores || 0));
    if (fb.lat == null && c.latitude != null) fb.lat = c.latitude;
    if (fb.lng == null && c.longitude != null) fb.lng = c.longitude;
  }

  const bairrosLista = [...getFilteredBairros()];
  const seenBairroKeys = new Set(
    bairrosLista.map((b) => `${normGeoSlug(b.bairro)}|${normGeoSlug(b.cidade)}|${String(b.uf || "").toUpperCase()}`),
  );
  for (const [k, fb] of bairroFallbackMap.entries()) {
    if (!seenBairroKeys.has(k)) {
      bairrosLista.push(fb);
    }
  }

  // 4) Inteligência Regional Voronoi por Bairro/Região da Cidade (estilo mapa eleitoral do Paraná em azul)
  const citySitesMap = new Map();
  const cityMetaCache = new Map();

  const resolveCityShape = (cidadeNome, ufNome) => {
    const slug = normGeoSlug(cidadeNome);
    const uf = String(ufNome || state.fiscal?.uf || "").trim().toUpperCase();
    const key = `${slug}|${uf}`;
    if (cityMetaCache.has(key)) return cityMetaCache.get(key);

    const munFeat = resolveMunicipalityFeature(cidadeNome, uf);
    let geom = munFeat?.geometry || null;
    let bbox = geom ? getGeometryBbox(geom) : null;

    if (!geom || !bbox) {
      const cityCoords =
        state.geocodeCache[normalizarTexto(`${cidadeNome}, ${uf}, Brasil`)] ||
        state.geocodeCache[normalizarTexto(`${cidadeNome}, Brasil`)];
      if (cityCoords) {
        geom = createCirclePolygonGeometry(cityCoords.lng, cityCoords.lat, 11);
        bbox = getGeometryBbox(geom);
      }
    }

    const meta = geom && bbox ? { key, cidade: munFeat?.properties?.munNome || cidadeNome, uf: munFeat?.properties?.uf || uf, geom, bbox } : null;
    cityMetaCache.set(key, meta);
    return meta;
  };

  const ensureCitySite = (meta, bairroNome, lat, lng) => {
    if (!citySitesMap.has(meta.key)) {
      citySitesMap.set(meta.key, { meta, sites: new Map() });
    }
    const cityGroup = citySitesMap.get(meta.key);
    const bSlug = normGeoSlug(bairroNome) || "centro";
    if (!cityGroup.sites.has(bSlug)) {
      let sLat = Number(lat);
      let sLng = Number(lng);
      if (!Number.isFinite(sLat) || !Number.isFinite(sLng)) {
        // Distribui determinístico dentro do bbox da cidade se o bairro não tiver coordenada
        let hash = 0;
        for (let i = 0; i < bSlug.length; i += 1) hash = (hash * 31 + bSlug.charCodeAt(i)) % 997;
        sLat = meta.bbox.cy + (((hash % 40) - 20) / 40) * (meta.bbox.maxY - meta.bbox.minY) * 0.45;
        sLng = meta.bbox.cx + ((((hash >> 3) % 40) - 20) / 40) * (meta.bbox.maxX - meta.bbox.minX) * 0.45;
      }
      // Garante unicidade espacial mínima (~150m) entre sites distintos para células Voronoi limpas
      let clashIdx = 1;
      for (const existing of cityGroup.sites.values()) {
        if (Math.hypot(existing.lng - sLng, existing.lat - sLat) < 0.0015) {
          const angle = clashIdx * 2.39996;
          sLat += Math.sin(angle) * 0.003 * clashIdx;
          sLng += Math.cos(angle) * 0.003 * clashIdx;
          clashIdx += 1;
        }
      }
      cityGroup.sites.set(bSlug, {
        bSlug,
        bairro: String(bairroNome || "Centro").trim(),
        lat: sLat,
        lng: sLng,
        score: 0,
        finalizados: 0,
        empresas: new Set(),
      });
    }
    return cityGroup.sites.get(bSlug);
  };

  for (const b of bairrosLista) {
    if (!b.cidade) continue;
    const meta = resolveCityShape(b.cidade, b.uf);
    if (!meta) continue;

    const coords = resolveCoordsForBairro(b);
    const site = ensureCitySite(meta, b.bairro, coords?.lat, coords?.lng);
    const kBairro = `${normGeoSlug(b.bairro)}|${normGeoSlug(b.cidade)}|${String(b.uf || state.fiscal?.uf || "").toUpperCase()}`;

    const fin = Math.max(Number(b.total_finalizados || 0), cargasPorBairro.get(kBairro) || 0);
    const pts = Number(b.score_calor || 0) || Math.max(1, fin * 4);
    site.score += pts;
    site.finalizados += fin;
    const empSet = empresasPorBairro.get(kBairro);
    if (empSet) empSet.forEach((n) => site.empresas.add(n));
  }

  for (const c of state.cargasFinalizadas || []) {
    if (!c.cidade) continue;
    const uNome = String(c.uf || state.fiscal?.uf || "").trim().toUpperCase();
    const munSel = state.selectedMunicipio;
    if (munSel !== "TODOS" && `${normalizarTexto(c.cidade)}|${uNome}` !== munSel) continue;

    const meta = resolveCityShape(c.cidade, uNome);
    if (!meta) continue;
    const bNome = String(c.bairro || "Centro").trim();
    const site = ensureCitySite(meta, bNome, c.latitude, c.longitude);
    if (c.cliente) site.empresas.add(String(c.cliente).trim());
    if (site.finalizados === 0) site.finalizados += 1;
    if (site.score === 0) site.score += Math.max(4, Number(c.qtd_extintores || 0));
  }

  const sectorFeatures = [];
  const sectorLabelFeatures = [];
  let sectorFid = 1;

  for (const cg of citySitesMap.values()) {
    const sitesArr = Array.from(cg.sites.values());
    if (!sitesArr.length) continue;

    // Carrega polígonos oficiais dos bairros no OpenStreetMap (estilo Mapa 1) com fallback para Voronoi urbano
    if (!state.cityBairrosCache[cg.meta.key]) {
      carregarBairrosReaisCidade(cg.meta.key, sitesArr, cg.meta.bbox);
    }

    const osmBairros = state.cityBairrosCache[cg.meta.key];
    if (Array.isArray(osmBairros) && osmBairros.length > 0) {
      const osmBuckets = new Map();
      const osmBySlug = new Map(osmBairros.map((ob) => [ob.slug, ob]));
      const unmatchedSites = [];

      const addSiteToOsmBucket = (ob, site) => {
        if (!osmBuckets.has(ob.slug)) {
          osmBuckets.set(ob.slug, {
            ob,
            score: 0,
            finalizados: 0,
            empresas: new Set(),
          });
        }
        const bkt = osmBuckets.get(ob.slug);
        bkt.score += site.score;
        bkt.finalizados += site.finalizados;
        site.empresas.forEach((emp) => bkt.empresas.add(emp));
      };

      for (const site of sitesArr) {
        let matchedOb = osmBySlug.get(site.bSlug) || null;
        if (!matchedOb) {
          matchedOb = osmBairros.find((ob) => pointInGeometry(site.lng, site.lat, ob.geometry)) || null;
        }
        if (matchedOb) {
          addSiteToOsmBucket(matchedOb, site);
        } else {
          unmatchedSites.push(site);
        }
      }

      const maxCityScore = Math.max(
        1,
        ...Array.from(osmBuckets.values()).map((b) => b.score),
        ...unmatchedSites.map((s) => s.score),
      );

      for (const bkt of osmBuckets.values()) {
        const fillColor = getElectoralTierColor(bkt.score / maxCityScore, bkt.score);
        if (!fillColor) continue;
        sectorFeatures.push({
          type: "Feature",
          id: sectorFid++,
          geometry: bkt.ob.geometry,
          properties: {
            cidade: cg.meta.cidade,
            uf: cg.meta.uf,
            sector: bkt.ob.name,
            fillColor,
            score: bkt.score,
            finalizados: bkt.finalizados,
            empresasTexto: summarizeEmpresasSet(bkt.empresas),
          },
        });
      }

      // Se algum bairro não tinha polígono oficial cadastrado no OSM, usa célula urbana local
      if (unmatchedSites.length > 0 && osmBuckets.size === 0) {
        const urbanGeom = buildUrbanCityEnvelopeGeometry(unmatchedSites) || cg.meta.geom;
        if (urbanGeom) {
          for (const site of unmatchedSites) {
            const cellGeom =
              unmatchedSites.length === 1
                ? urbanGeom
                : buildVoronoiCellGeometry(urbanGeom, site, unmatchedSites);
            if (!cellGeom) continue;
            const fillColor = getElectoralTierColor(site.score / maxCityScore, site.score);
            if (!fillColor) continue;
            sectorFeatures.push({
              type: "Feature",
              id: sectorFid++,
              geometry: cellGeom,
              properties: {
                cidade: cg.meta.cidade,
                uf: cg.meta.uf,
                sector: site.bairro,
                fillColor,
                score: site.score,
                finalizados: site.finalizados,
                empresasTexto: summarizeEmpresasSet(site.empresas),
              },
            });
          }
        }
      }
      continue;
    }

    // Fallback instantâneo enquanto Overpass baixa ou para cidades pequenas sem limites de bairro no OSM
    const maxCityScore = Math.max(1, ...sitesArr.map((s) => s.score));
    const urbanGeom = buildUrbanCityEnvelopeGeometry(sitesArr) || cg.meta.geom;
    if (!urbanGeom) continue;

    for (const site of sitesArr) {
      const cellGeom =
        sitesArr.length === 1
          ? urbanGeom
          : buildVoronoiCellGeometry(urbanGeom, site, sitesArr);
      if (!cellGeom) continue;

      const fillColor = getElectoralTierColor(site.score / maxCityScore, site.score);
      if (!fillColor) continue;

      sectorFeatures.push({
        type: "Feature",
        id: sectorFid++,
        geometry: cellGeom,
        properties: {
          cidade: cg.meta.cidade,
          uf: cg.meta.uf,
          sector: site.bairro,
          fillColor,
          score: site.score,
          finalizados: site.finalizados,
          empresasTexto: summarizeEmpresasSet(site.empresas),
        },
      });
    }
  }

  state.map.getSource("cobertura-city-sectors")?.setData({
    type: "FeatureCollection",
    features: sectorFeatures,
  });
  state.map.getSource("cobertura-sector-labels")?.setData({
    type: "FeatureCollection",
    features: sectorLabelFeatures,
  });

  // 5) Círculos e corredores das Rotas Criadas (ex: Cascavel PR x Toledo)
  const rotasVisiveis = state.selectedRotaId
    ? (state.rotas || []).filter((r) => r.id === state.selectedRotaId)
    : state.rotas || [];

  const circleFeatures = [];
  const corridorFeatures = [];
  const stopFeatures = [];

  for (const rota of rotasVisiveis) {
    const lineCoords = [];
    (rota.stops || []).forEach((stop, idx) => {
      const meta = resolveCityShape(stop.municipio, stop.uf);
      const geocodeFallback =
        state.geocodeCache[normalizarTexto(`${stop.municipio}, ${stop.uf}, Brasil`)] ||
        state.geocodeCache[normalizarTexto(`${stop.municipio}, Brasil`)];

      const cx = meta?.bbox?.cx ?? geocodeFallback?.lng ?? null;
      const cy = meta?.bbox?.cy ?? geocodeFallback?.lat ?? null;
      if (cx == null || cy == null) return;

      const radiusKm = Math.max(12, Math.min(36, meta?.bbox?.radiusKm || 16));
      const fullKey = `${stop.slug || normGeoSlug(stop.municipio)}|${String(stop.uf || "").toUpperCase()}`;
      const st = byFullKey.get(fullKey) || byCityOnly.get(stop.slug || normGeoSlug(stop.municipio)) || null;

      circleFeatures.push({
        type: "Feature",
        geometry: createCirclePolygonGeometry(cx, cy, radiusKm),
        properties: {
          rotaNome: rota.nome,
          municipio: stop.municipio,
          uf: stop.uf || "",
          finalizados: st?.finalizados || 0,
          empresasTexto: summarizeEmpresasSet(st?.empresas),
        },
      });

      lineCoords.push([cx, cy]);
      stopFeatures.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [cx, cy] },
        properties: {
          label: `${idx + 1} • ${stop.municipio}${stop.uf ? `/${stop.uf}` : ""}`,
        },
      });
    });

    if (lineCoords.length >= 2) {
      corridorFeatures.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: lineCoords },
        properties: { rotaNome: rota.nome },
      });
    }
  }

  state.map.getSource("rota-circles")?.setData({ type: "FeatureCollection", features: circleFeatures });
  state.map.getSource("rota-corridor")?.setData({ type: "FeatureCollection", features: corridorFeatures });
  state.map.getSource("rota-stops")?.setData({ type: "FeatureCollection", features: stopFeatures });

  // 6) Pontos e rótulos de bairros em escala azul
  const pointSrc = state.map.getSource("cobertura-points");
  if (!pointSrc) return;

  const maxScore = Math.max(1, ...bairrosLista.map((b) => Number(b.score_calor || 1)));
  const pointFeatures = [];

  for (const b of bairrosLista) {
    const coords = resolveCoordsForBairro(b);
    if (!coords) continue;

    const k = `${normGeoSlug(b.bairro)}|${normGeoSlug(b.cidade)}|${String(b.uf || state.fiscal?.uf || "").toUpperCase()}`;
    const score = Number(b.score_calor || 1);
    const ratio = score / maxScore;
    const color = getElectoralTierColor(ratio, score) || "#93c5fd";
    const finalizados = Math.max(Number(b.total_finalizados || 0), cargasPorBairro.get(k) || 0);
    const empresasTexto = summarizeEmpresasSet(empresasPorBairro.get(k));

    pointFeatures.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [coords.lng, coords.lat] },
      properties: {
        weight: Math.max(0.25, ratio),
        bairro: b.bairro,
        cidade: b.cidade,
        uf: b.uf || "",
        finalizados,
        empresasTexto,
        color,
      },
    });
  }

  pointSrc.setData({ type: "FeatureCollection", features: pointFeatures });
  renderizarPinsEnderecosVendas();
}

async function carregarTodosEnderecosVendas(forcar = false) {
  if (!state.sb || !state.empresaId) return [];
  if (Array.isArray(state.todosEnderecosVendas) && !forcar) return state.todosEnderecosVendas;

  const tamanhoPagina = 1000;
  const acum = [];
  let offset = 0;

  while (true) {
    const { data, error } = await state.sb
      .from("cargas_demandas")
      .select("id, cliente, bairro, cidade, uf, latitude, longitude, status")
      .eq("empresa_id", state.empresaId)
      .order("data_criacao", { ascending: false })
      .range(offset, offset + tamanhoPagina - 1);

    if (error) break;
    const rows = data || [];
    for (const r of rows) {
      const st = String(r.status || "").toLowerCase();
      if (st === "concluido" || st === "concluído") {
        acum.push(r);
      }
    }
    if (rows.length < tamanhoPagina || acum.length >= 5000) break;
    offset += tamanhoPagina;
  }

  state.todosEnderecosVendas = acum;
  return acum;
}

function renderizarPinsEnderecosVendas() {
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

  const baseLista = Array.isArray(state.todosEnderecosVendas) && state.todosEnderecosVendas.length
    ? state.todosEnderecosVendas
    : state.cargasFinalizadas || [];

  const searchBairro = normalizarTexto(document.getElementById("filtroBuscaBairro")?.value || "");
  const features = [];

  for (const item of baseLista) {
    const cNome = String(item.cidade || "").trim();
    const uNome = String(item.uf || state.fiscal?.uf || "").trim().toUpperCase();
    const bNome = String(item.bairro || "Centro").trim();

    if (state.selectedMunicipio !== "TODOS" && cNome) {
      const munKey = `${normalizarTexto(cNome)}|${uNome}`;
      if (munKey !== state.selectedMunicipio) continue;
    }
    if (searchBairro && !normalizarTexto(bNome).includes(searchBairro) && !normalizarTexto(cNome).includes(searchBairro)) {
      continue;
    }

    let lat = item.latitude != null ? Number(item.latitude) : null;
    let lng = item.longitude != null ? Number(item.longitude) : null;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      const fallback = resolveCoordsForBairro({ bairro: bNome, cidade: cNome, uf: uNome, lat: null, lng: null });
      if (fallback) {
        lat = fallback.lat;
        lng = fallback.lng;
      }
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lng, lat] },
      properties: {
        empresasTexto: String(item.cliente || "Empresa atendida").trim(),
        finalizados: 1,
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

async function alternarEnderecosVendasMapa() {
  state.enderecosAtivos = !state.enderecosAtivos;
  atualizarVisualBotaoAtivarEndereco();

  if (state.enderecosAtivos) {
    const btn = document.getElementById("btnAtivarEnderecos");
    if (btn) btn.disabled = true;
    try {
      await carregarTodosEnderecosVendas();
      renderizarPinsEnderecosVendas();
      if (state.map && state.map.getZoom() < 7) {
        focarRegioesNoMapa2D();
      }
      const total = (state.todosEnderecosVendas || state.cargasFinalizadas || []).length;
      mostrarToast(`${total} ponto(s) de venda exibidos no mapa!`);
    } finally {
      if (btn) btn.disabled = false;
    }
  } else {
    renderizarPinsEnderecosVendas();
  }
}

function getCoordsParaFocoRota(rota) {
  const coordsList = [];
  for (const stop of rota?.stops || []) {
    const munFeat = resolveMunicipalityFeature(stop.municipio, stop.uf);
    const bbox = munFeat ? getGeometryBbox(munFeat.geometry) : null;
    if (bbox) {
      coordsList.push([bbox.minX, bbox.minY], [bbox.maxX, bbox.maxY]);
      continue;
    }
    const c =
      state.geocodeCache[normalizarTexto(`${stop.municipio}, ${stop.uf}, Brasil`)] ||
      state.geocodeCache[normalizarTexto(`${stop.municipio}, Brasil`)];
    if (c) coordsList.push([c.lng, c.lat]);
  }
  return coordsList;
}

function focarRotaNoMapa(rota) {
  if (!state.map || !rota) return;
  const coordsList = getCoordsParaFocoRota(rota);
  if (!coordsList.length) return;
  if (coordsList.length === 1) {
    state.map.flyTo({ center: coordsList[0], zoom: 10.5, pitch: 0, bearing: 0, duration: 950 });
    return;
  }
  const bounds = new window.maplibregl.LngLatBounds(coordsList[0], coordsList[0]);
  coordsList.forEach((c) => bounds.extend(c));
  state.map.fitBounds(bounds, { padding: 80, maxZoom: 11, pitch: 0, duration: 950 });
}

function focarRegioesNoMapa2D() {
  if (!state.map) return;
  if (state.selectedRotaId) {
    const rota = (state.rotas || []).find((r) => r.id === state.selectedRotaId);
    if (rota) {
      focarRotaNoMapa(rota);
      return;
    }
  }

  const coordsList = [];
  for (const r of state.rotas || []) {
    coordsList.push(...getCoordsParaFocoRota(r));
  }
  for (const b of getFilteredBairros()) {
    const c = resolveCoordsForBairro(b);
    if (c) coordsList.push([c.lng, c.lat]);
  }
  for (const m of getAllConfiguredMunicipalities()) {
    const c = state.geocodeCache[normalizarTexto(`${m.municipio}, ${m.uf}, Brasil`)];
    if (c) coordsList.push([c.lng, c.lat]);
  }
  if (!coordsList.length) return;

  if (coordsList.length === 1) {
    state.map.flyTo({ center: coordsList[0], zoom: 11, pitch: 0, bearing: 0, duration: 1000 });
    return;
  }

  const bounds = new window.maplibregl.LngLatBounds(coordsList[0], coordsList[0]);
  coordsList.forEach((c) => bounds.extend(c));
  state.map.fitBounds(bounds, { padding: 70, maxZoom: 11.5, pitch: 0, duration: 1000 });
}

async function processarFilaGeocodificacao() {
  if (state.geocodeQueueRunning) return;
  state.geocodeQueueRunning = true;

  const statusEl = document.getElementById("statusGeocodificacao");
  const queries = [];

  for (const r of state.rotas || []) {
    for (const stop of r.stops || []) {
      const q = stop.uf ? `${stop.municipio}, ${stop.uf}, Brasil` : `${stop.municipio}, Brasil`;
      if (!state.geocodeCache[normalizarTexto(q)]) queries.push(q);
    }
  }
  for (const m of getAllConfiguredMunicipalities()) {
    const q = `${m.municipio}, ${m.uf}, Brasil`;
    if (!state.geocodeCache[normalizarTexto(q)]) queries.push(q);
  }
  for (const b of (state.bairrosHeatmap || []).slice(0, 25)) {
    if (!b.cidade) continue;
    if (Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng)) && b.lat !== null && b.lng !== null) continue;
    const isUnknown = normalizarTexto(b.bairro).includes("nao informado");
    const q = isUnknown ? `${b.cidade}, ${b.uf}, Brasil` : `${b.bairro}, ${b.cidade}, ${b.uf}, Brasil`;
    if (!state.geocodeCache[normalizarTexto(q)]) queries.push(q);
  }

  const uniqueQueries = Array.from(new Set(queries));
  if (uniqueQueries.length === 0) {
    if (statusEl) statusEl.textContent = "Mapa de rotas e cobertura regional em azul sincronizado.";
    state.geocodeQueueRunning = false;
    renderizarMapaEleitoral();
    return;
  }

  if (statusEl) statusEl.textContent = `Geocodificando ${uniqueQueries.length} região(ões) no mapa...`;

  for (let i = 0; i < uniqueQueries.length; i += 1) {
    await geocodeLocation(uniqueQueries[i]);
    renderizarMapaEleitoral();
    if (i < uniqueQueries.length - 1) {
      await new Promise((r) => setTimeout(r, 1050));
    }
  }

  if (statusEl) statusEl.textContent = "Mapa sincronizado com rotas circuladas e vendas regionais em azul.";
  state.geocodeQueueRunning = false;
}

/* ============================================================================
 * INTEGRAÇÃO AUTOMÁTICA: CARGAS FINALIZADAS -> CNPJ (EDGE FUNCTION + CACHE)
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
  const formattedCnpj = formatarCnpjInput(cnpjDigits);
  const idemKeyFinal = idempotencyKey || generateUuidV4();

  let clienteId = null;
  let infoGeo = null;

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
      clienteId = data?.cliente?.id || null;
      infoGeo = {
        bairro: data?.cliente?.bairro || data?.receita?.bairro || "Centro",
        cidade: data?.cliente?.cidade || data?.receita?.cidade || "",
        uf: data?.cliente?.uf || data?.receita?.uf || "",
        nomeFantasia: data?.cliente?.nome_fantasia || data?.receita?.nome_fantasia || nomeFallback,
        latitude: data?.receita?.latitude ?? data?.cliente?.latitude ?? null,
        longitude: data?.receita?.longitude ?? data?.cliente?.longitude ?? null,
      };
      return infoGeo;
    }
  } catch {
    // fallback direto abaixo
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
    const digits = String(c.cnpj || "").replace(/\D/g, "");
    const faltaGeo =
      !c.bairro ||
      normalizarTexto(c.bairro).includes("nao informado") ||
      !c.cidade ||
      c.latitude == null ||
      c.longitude == null;
    return isValidCnpj(digits) && faltaGeo && !state.cnpjsJaSincronizados.has(digits);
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
      const digits = String(carga.cnpj || "").replace(/\D/g, "");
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
      mostrarToast(`${atualizados} endereço(s) mapeado(s) no Mapa Nacional!`);
    }
  } finally {
    state.autoCnpjSyncRunning = false;
  }
}

/* ============================================================================
 * CARREGAMENTO PRINCIPAL VIA RPC AGREGADA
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
    const dupFiscal = fCidade && normalizarTexto(a.municipio) === normalizarTexto(fCidade) && String(a.uf).toUpperCase() === fUf;
    if (!dupFiscal) {
      list.push({ ...a, isFiscal: false });
    }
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
    state.todosEnderecosVendas = null;
    if (state.enderecosAtivos) {
      carregarTodosEnderecosVendas(true).then(() => renderizarPinsEnderecosVendas());
    }

    renderizarTudo();
    processarFilaGeocodificacao();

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

function renderizarRotasPills() {
  const container = document.getElementById("listaRotasSalvas");
  if (!container) return;

  const rotas = state.rotas || [];
  if (!rotas.length) {
    container.innerHTML = `<span class="text-[11px] text-slate-400 italic">Nenhuma rota circulada ainda.</span>`;
    return;
  }

  const allActive = !state.selectedRotaId;
  const pillsHtml = [
    `<button type="button" data-select-rota-id="TODAS" class="px-2.5 py-1.5 rounded-xl text-[11px] font-black border transition-all ${
      allActive
        ? "bg-sky-500 text-slate-950 border-sky-400"
        : "bg-slate-900/70 text-slate-300 border-white/10 hover:bg-white/10"
    }">Todas as rotas (${rotas.length})</button>`,
    ...rotas.map((r) => {
      const active = state.selectedRotaId === r.id;
      return `
        <div class="inline-flex items-center rounded-xl border ${
          active
            ? "border-sky-400 bg-sky-500/20 text-sky-200"
            : "border-white/10 bg-slate-900/70 text-slate-300"
        } overflow-hidden">
          <button type="button" data-select-rota-id="${esc(r.id)}" class="px-3 py-1.5 text-[11px] font-bold hover:bg-white/5 flex items-center gap-1.5">
            <i class="fa-solid fa-route text-[10px] text-sky-400"></i>
            <span>${esc(r.nome)}</span>
          </button>
          <button type="button" data-delete-rota-id="${esc(r.id)}" title="Remover rota" class="px-2 py-1.5 border-l border-white/10 text-slate-400 hover:text-rose-400 hover:bg-white/5 text-[10px]">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      `;
    }),
  ];

  container.innerHTML = pillsHtml.join("");
}

async function criarNovaRota(e) {
  e.preventDefault();
  const input = document.getElementById("inputCriarRota");
  const texto = String(input?.value || "").trim();
  const stops = parseRotaInput(texto);

  if (!stops.length) {
    mostrarToast("Informe as cidades da rota. Ex: Cascavel PR x Toledo", "erro");
    return;
  }

  const nome = stops
    .map((s) => `${s.municipio}${s.uf ? `/${s.uf}` : ""}`)
    .join(" x ");

  const novaRota = {
    id: generateUuidV4(),
    nome,
    stops,
    createdAt: new Date().toISOString(),
  };

  state.rotas = [novaRota, ...(state.rotas || [])];
  state.selectedRotaId = novaRota.id;
  salvarRotasLocal();

  if (input) input.value = "";
  renderizarRotasPills();
  renderizarMapaEleitoral();

  // Garante coordenadas das cidades da rota para circular no mapa imediatamente
  for (const stop of stops) {
    const hasMunFeat = Boolean(resolveMunicipalityFeature(stop.municipio, stop.uf));
    const q = stop.uf ? `${stop.municipio}, ${stop.uf}, Brasil` : `${stop.municipio}, Brasil`;
    if (!hasMunFeat && !state.geocodeCache[normalizarTexto(q)]) {
      await geocodeLocation(q);
    }
  }

  renderizarMapaEleitoral();
  focarRotaNoMapa(novaRota);
  mostrarToast(`Rota circulada no mapa: ${nome}`);
}

function renderizarTudo() {
  renderizarKpis();
  renderizarPillsMunicipios();
  renderizarRotasPills();
  renderizarTabelaFinalizados();
  renderizarTabelaRecorrencia();
  renderizarModalAreas();
  renderizarMapaEleitoral();
}

function renderizarKpis() {
  const bairros = getFilteredBairros();
  const muns = getAllConfiguredMunicipalities();
  const lider = bairros[0];

  const kpiFin = document.getElementById("kpiCargasFinalizadas");
  const kpiFinSub = document.getElementById("kpiCargasFinalizadasSub");
  const finList = state.cargasFinalizadas || [];
  const comCnpj = finList.filter((f) => isValidCnpj(String(f.cnpj || "").replace(/\D/g, ""))).length;
  if (kpiFin) kpiFin.textContent = String(finList.length);
  if (kpiFinSub) kpiFinSub.textContent = `${comCnpj} com CNPJ vinculado`;

  const kpiBairros = document.getElementById("kpiBairrosMapeados");
  const kpiLider = document.getElementById("kpiBairroLider");
  if (kpiBairros) kpiBairros.textContent = String(bairros.length);
  if (kpiLider) {
    kpiLider.textContent = lider
      ? `Líder: ${lider.bairro} (${lider.score_calor} pts)`
      : "Sem bairros mapeados nesta área";
  }

  const kpiMuns = document.getElementById("kpiMunicipiosCobertos");
  const kpiFiscal = document.getElementById("kpiMunicipioFiscal");
  if (kpiMuns) kpiMuns.textContent = String(Math.max(1, muns.length));
  if (kpiFiscal) {
    kpiFiscal.textContent = state.fiscal?.cidade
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
  const isAll = state.selectedMunicipio === "TODOS";
  let html = `
    <button type="button" data-mun-filter="TODOS" class="px-3 py-1.5 rounded-xl text-xs font-black transition-all ${
      isAll
        ? "bg-amber-400 text-slate-950"
        : "bg-slate-900/70 text-slate-300 border border-white/10 hover:bg-white/10"
    }">
      Todas as áreas (${muns.length || 1})
    </button>
  `;

  for (const m of muns) {
    const key = `${normalizarTexto(m.municipio)}|${String(m.uf || "").toUpperCase()}`;
    const active = state.selectedMunicipio === key;
    html += `
      <button type="button" data-mun-filter="${esc(key)}" class="px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
        active
          ? "bg-indigo-500 text-white"
          : "bg-slate-900/70 text-slate-300 border border-white/10 hover:bg-white/10"
      }">
        <i class="fa-solid ${m.isFiscal ? "fa-building text-amber-400" : "fa-location-dot text-indigo-400"} text-[10px]"></i>
        ${esc(m.municipio)}${m.uf ? `/${esc(m.uf)}` : ""}
      </button>
    `;
  }

  container.innerHTML = html;
}

function renderizarTabelaFinalizados() {
  const tbody = document.getElementById("tabelaFinalizadosBody");
  const countEl = document.getElementById("contadorCargasFinalizadas");
  if (!tbody) return;

  const lista = (state.cargasFinalizadas || []).filter((c) => {
    if (state.selectedMunicipio === "TODOS") return true;
    const munKey = `${normalizarTexto(c.cidade)}|${String(c.uf || "").toUpperCase()}`;
    return !c.cidade || munKey === state.selectedMunicipio;
  });

  if (countEl) countEl.textContent = `${lista.length} finalizado(s)`;

  if (!lista.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="px-5 py-8 text-center text-slate-400">Nenhuma carga finalizada encontrada em Controle de Cargas.</td></tr>`;
    return;
  }

  tbody.innerHTML = lista
    .map((c) => {
      const dtFin = c.data_finalizacao ? new Date(c.data_finalizacao).toLocaleString("pt-BR") : "—";
      const digits = String(c.cnpj || "").replace(/\D/g, "");
      const hasValidCnpj = isValidCnpj(digits);
      const hasGeo = Boolean(c.bairro && !normalizarTexto(c.bairro).includes("nao informado") && c.cidade && c.latitude != null);
      const hasErro = String(c.status_geo || "").startsWith("ERRO");

      const cnpjHtml = hasValidCnpj
        ? `<span class="font-mono text-amber-300 font-bold">${esc(formatarCnpjInput(digits))}</span>`
        : `<span class="text-slate-500 italic">Sem CNPJ</span>`;

      const localHtml = hasErro
        ? `<span class="text-rose-300 font-semibold">${esc(c.erro_geo || "Erro na consulta CNPJ/Geo")}</span>`
        : c.cidade
          ? `<span class="text-emerald-300 font-semibold">${esc(c.bairro || "Centro")}</span><span class="block text-[10px] text-slate-400">${esc(c.cidade)}${c.uf ? ` / ${esc(c.uf)}` : ""}</span>`
          : `<span class="text-slate-400">${esc(c.endereco || "Endereço pendente de consulta CNPJ")}</span>`;

      const acaoHtml = hasValidCnpj
        ? `<button type="button" data-enrich-carga-id="${esc(c.id)}" data-enrich-cnpj="${esc(digits)}" data-enrich-nome="${esc(c.cliente)}" class="px-3 py-1.5 rounded-lg border ${hasGeo ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-amber-400/40 bg-amber-400/15 text-amber-300"} font-bold text-[11px] hover:opacity-90">
             <i class="fa-solid ${hasGeo ? "fa-check" : "fa-magnifying-glass"} mr-1"></i>${hasGeo ? "Mapeado" : "Buscar Endereço"}
           </button>`
        : `<button type="button" data-bind-cnpj-carga-id="${esc(c.id)}" data-bind-cnpj-nome="${esc(c.cliente)}" class="px-3 py-1.5 rounded-lg border border-indigo-400/35 bg-indigo-500/15 text-indigo-200 font-bold text-[11px] hover:bg-indigo-500/25">
             <i class="fa-solid fa-plus mr-1"></i>Informar CNPJ
           </button>`;

      return `
        <tr class="hover:bg-white/[0.02] transition-colors">
          <td class="px-4 py-3 whitespace-nowrap text-slate-400">${esc(dtFin)}</td>
          <td class="px-4 py-3 font-mono font-bold text-white whitespace-nowrap">${esc(c.nota_fiscal)}</td>
          <td class="px-4 py-3 font-bold text-white">${esc(c.cliente)}</td>
          <td class="px-4 py-3 whitespace-nowrap">${cnpjHtml}</td>
          <td class="px-4 py-3">${localHtml}</td>
          <td class="px-4 py-3 text-center font-black text-amber-300">${c.qtd_extintores || 0}x</td>
          <td class="px-4 py-3 text-right whitespace-nowrap">${acaoHtml}</td>
        </tr>
      `;
    })
    .join("");
}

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
  const busca = normalizarTexto(document.getElementById("inputRecorrenciaBusca")?.value || "");
  const mes = Number(document.getElementById("selectRecorrenciaMes")?.value || new Date().getMonth() + 1);
  const ano = Number(document.getElementById("inputRecorrenciaAno")?.value || new Date().getFullYear());

  const base = modo === "vencendo_mes" ? state.vencendoMes : state.vendidosMes;
  const filtrada = (base || []).filter((it) => {
    const munKey = `${normalizarTexto(it.cidade)}|${String(it.uf || "").toUpperCase()}`;
    if (state.selectedMunicipio !== "TODOS" && munKey !== state.selectedMunicipio) return false;
    if (tipoFiltro === "NOVO" && it.status_servico !== "NOVO") return false;
    if (tipoFiltro === "APROVADO" && !["APROVADO", "APR"].includes(it.status_servico)) return false;
    if (busca) {
      const hay = normalizarTexto(`${it.cliente_nome} ${it.bairro} ${it.cidade} ${it.uf} ${it.vendedor} ${it.os_number}`);
      if (!hay.includes(busca)) return false;
    }
    return true;
  });

  const gruposMap = new Map();
  for (const it of filtrada) {
    const nomeCli = String(it.cliente_nome || "Cliente não vinculado").trim();
    const key = it.cliente_id ? `id:${it.cliente_id}` : `nome:${normalizarTexto(nomeCli)}`;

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
      g.osMap.set(osNum, {
        os_number: osNum,
        data_venda: it.data_venda || null,
        qtd: 0,
      });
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
        cli.osList.length === 1
          ? `1 OS (#${cli.osList[0].os_number})`
          : `${cli.osList.length} OS`;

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
      const bairrosTxt = Array.isArray(a.bairros_foco) && a.bairros_foco.length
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
 * TEMPO REAL VIA SUPABASE BROADCAST
 * ========================================================================== */

function conectarRealtimeBroadcast() {
  if (!state.sb || !state.empresaId) return;
  if (state.realtimeChannel) {
    state.sb.removeChannel(state.realtimeChannel);
    state.realtimeChannel = null;
  }

  const channel = state.sb.channel(`cobertura:${state.empresaId}`, {
    config: { broadcast: { self: true } },
  });

  channel
    .on("broadcast", { event: "cnpj_mobile_processado" }, ({ payload }) => {
      if (!payload) return;
      const bairro = String(payload.bairro || "Centro").trim();
      const cidade = String(payload.cidade || state.fiscal?.cidade || "Município Fiscal").trim();
      const uf = String(payload.uf || state.fiscal?.uf || "").trim().toUpperCase();

      const idx = state.bairrosHeatmap.findIndex(
        (b) =>
          normalizarTexto(b.bairro) === normalizarTexto(bairro) &&
          normalizarTexto(b.cidade) === normalizarTexto(cidade),
      );
      if (idx >= 0) {
        state.bairrosHeatmap[idx].total_clientes = Number(state.bairrosHeatmap[idx].total_clientes || 0) + 1;
        state.bairrosHeatmap[idx].score_calor = Number(state.bairrosHeatmap[idx].score_calor || 0) + 2;
        if (payload.latitude != null && payload.longitude != null) {
          state.bairrosHeatmap[idx].lat = payload.latitude;
          state.bairrosHeatmap[idx].lng = payload.longitude;
        }
      } else {
        state.bairrosHeatmap.unshift({
          bairro,
          cidade,
          uf,
          total_clientes: 1,
          total_demandas: 0,
          total_finalizados: 0,
          total_extintores: 0,
          score_calor: 2,
          lat: payload.latitude ?? null,
          lng: payload.longitude ?? null,
        });
      }
      state.bairrosHeatmap.sort((a, b) => Number(b.score_calor || 0) - Number(a.score_calor || 0));

      renderizarTudo();
      processarFilaGeocodificacao();
      mostrarToast(`CNPJ capturado (${payload.nome_fantasia || payload.cnpj}) em ${bairro}!`, "info");
    })
    .on("broadcast", { event: "carga_finalizada" }, () => {
      carregarResumoCobertura();
      mostrarToast("Nova carga finalizada detectada no Controle de Cargas!", "info");
    })
    .on("broadcast", { event: "area_atualizada" }, () => carregarResumoCobertura({ skipAutoCnpjSync: true }))
    .on("broadcast", { event: "demanda_mobile" }, () => carregarResumoCobertura())
    .subscribe();

  state.realtimeChannel = channel;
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
    mostrarToast(`Município ${municipio}/${uf} adicionado ao Mapa!`);
  } catch (err) {
    mostrarToast(err?.message || "Erro ao adicionar município.", "erro");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function enviarCnpjMobileEdgeFunction(e) {
  e.preventDefault();
  const cnpj = String(document.getElementById("inputMobileCnpj")?.value || "").replace(/\D/g, "");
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

  if (!isValidCnpj(cnpj)) {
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
    await carregarResumoCobertura({ skipAutoCnpjSync: true });
    mostrarToast(`CNPJ mapeado: ${geo?.nomeFantasia || cnpj} (${geo?.bairro || "Centro"} - ${geo?.cidade || ""})!`);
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
    elAvatar.textContent = nome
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

  carregarRotasLocal();
  preencherOperadorAside(auth.user);
  preencherMesAnoIniciais();
  if (window.location.hash === "#recorrencia") {
    switchCoberturaTab("recorrencia");
  }
  inicializarMapaEleicoes2D();
  conectarRealtimeBroadcast();
  await carregarResumoCobertura();

  document.getElementById("formCriarRota")?.addEventListener("submit", criarNovaRota);

  document.getElementById("btnAtualizarCobertura")?.addEventListener("click", () => carregarResumoCobertura());
  document.getElementById("btnAtualizarRecorrencia")?.addEventListener("click", () => carregarResumoCobertura({ skipAutoCnpjSync: true }));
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
  document.getElementById("btnVisaoBrasil2D")?.addEventListener("click", () => {
    state.map?.flyTo({ center: BRAZIL_CENTER, zoom: 3.7, pitch: 0, bearing: 0, duration: 900 });
  });
  document.getElementById("btnCentralizarMapa")?.addEventListener("click", focarRegioesNoMapa2D);

  document.getElementById("formNovaArea")?.addEventListener("submit", salvarNovaArea);
  document.getElementById("formCapturaCnpjMobile")?.addEventListener("submit", enviarCnpjMobileEdgeFunction);

  document.getElementById("inputMobileCnpj")?.addEventListener("input", (e) => {
    e.target.value = formatarCnpjInput(e.target.value);
    const keyInput = document.getElementById("inputMobileIdempotencyKey");
    if (keyInput && !keyInput.value) keyInput.value = generateUuidV4();
  });

  document.getElementById("filtroBuscaBairro")?.addEventListener("input", () => {
    renderizarMapaEleitoral();
  });

  document.getElementById("selectRecorrenciaMes")?.addEventListener("change", () => carregarResumoCobertura({ skipAutoCnpjSync: true }));
  document.getElementById("inputRecorrenciaAno")?.addEventListener("change", () => carregarResumoCobertura({ skipAutoCnpjSync: true }));
  document.getElementById("selectRecorrenciaModo")?.addEventListener("change", renderizarTabelaRecorrencia);
  document.getElementById("selectRecorrenciaTipoFiltro")?.addEventListener("change", renderizarTabelaRecorrencia);
  document.getElementById("inputRecorrenciaBusca")?.addEventListener("input", renderizarTabelaRecorrencia);

  document.addEventListener("click", async (e) => {
    const tabBtn = e.target.closest("[data-cobertura-tab]");
    if (tabBtn) {
      switchCoberturaTab(tabBtn.getAttribute("data-cobertura-tab"));
      return;
    }

    const selectRotaBtn = e.target.closest("[data-select-rota-id]");
    if (selectRotaBtn) {
      const rid = selectRotaBtn.getAttribute("data-select-rota-id");
      state.selectedRotaId = rid === "TODAS" ? null : rid;
      renderizarRotasPills();
      renderizarMapaEleitoral();
      if (state.selectedRotaId) {
        const rObj = (state.rotas || []).find((r) => r.id === state.selectedRotaId);
        if (rObj) focarRotaNoMapa(rObj);
      } else {
        focarRegioesNoMapa2D();
      }
      return;
    }

    const delRotaBtn = e.target.closest("[data-delete-rota-id]");
    if (delRotaBtn) {
      const rid = delRotaBtn.getAttribute("data-delete-rota-id");
      state.rotas = (state.rotas || []).filter((r) => r.id !== rid);
      if (state.selectedRotaId === rid) state.selectedRotaId = null;
      salvarRotasLocal();
      renderizarRotasPills();
      renderizarMapaEleitoral();
      mostrarToast("Rota removida do mapa.");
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
      if (Number.isFinite(idx)) {
        abrirModalDetalhesClienteRecorrencia(idx);
      }
      return;
    }

    const munBtn = e.target.closest("[data-mun-filter]");
    if (munBtn) {
      state.selectedMunicipio = munBtn.getAttribute("data-mun-filter") || "TODOS";
      renderizarTudo();
      if (state.selectedMunicipio === "TODOS") {
        state.map?.flyTo({ center: BRAZIL_CENTER, zoom: 3.7, pitch: 0, bearing: 0, duration: 900 });
      } else {
        focarRegioesNoMapa2D();
      }
      return;
    }

    const enrichBtn = e.target.closest("[data-enrich-carga-id]");
    if (enrichBtn) {
      const cargaId = enrichBtn.getAttribute("data-enrich-carga-id");
      const cnpj = enrichBtn.getAttribute("data-enrich-cnpj");
      const nome = enrichBtn.getAttribute("data-enrich-nome") || "";
      enrichBtn.disabled = true;
      try {
        const geo = await processarCnpjParaCargaECliente(cnpj, { cargaId, nomeFallback: nome });
        await carregarResumoCobertura({ skipAutoCnpjSync: true });
        mostrarToast(`Endereço mapeado pelo CNPJ: ${geo?.bairro || "-"} (${geo?.cidade || "-"}/${geo?.uf || ""})`);
      } catch (err) {
        mostrarToast(err?.message || "Erro ao consultar CNPJ.", "erro");
      } finally {
        enrichBtn.disabled = false;
      }
      return;
    }

    const bindBtn = e.target.closest("[data-bind-cnpj-carga-id]");
    if (bindBtn) {
      const cargaId = bindBtn.getAttribute("data-bind-cnpj-carga-id");
      const nome = bindBtn.getAttribute("data-bind-cnpj-nome") || "";
      document.getElementById("inputMobileCargaId").value = cargaId;
      document.getElementById("inputMobileIdempotencyKey").value = generateUuidV4();
      document.getElementById("inputMobileCnpj").value = "";
      document.getElementById("inputMobileObs").value = `Serviço finalizado: ${nome}`;
      document.getElementById("tituloModalCnpj").textContent = `Vincular CNPJ — ${nome}`;
      setModalOpen("modalCapturaCnpjMobile", true);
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
        mostrarToast("Município removido da cobertura.");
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
});
