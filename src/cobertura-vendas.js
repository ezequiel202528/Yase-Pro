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

const state = {
  sb: null,
  empresaId: null,
  user: null,
  fiscal: {},
  areasAtendimento: [],
  bairrosHeatmap: [],
  cargasFinalizadas: [],
  vendidosMes: [],
  vencendoMes: [],
  eventosRecentes: [],
  auditLogs: [],
  selectedMunicipio: "TODOS",
  realtimeChannel: null,
  map: null,
  mapLoaded: false,
  geocodeCache: loadJsonCache(GEOCODE_CACHE_KEY),
  geocodeQueueRunning: false,
  autoCnpjSyncRunning: false,
  cnpjsJaSincronizados: new Set(),
  capturasAoVivoCount: 0,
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
        ? "bg-emerald-950/95 border-emerald-400/40 text-emerald-200"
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

function atualizarStatusRealtimeUI(connected, label = "") {
  const badge = document.getElementById("badgeRealtimeStatus");
  if (!badge) return;
  if (connected) {
    badge.className =
      "inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-black text-emerald-300";
    badge.innerHTML = `<span class="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>${esc(label || "Broadcast Ao Vivo (Baixa Carga DB)")}`;
  } else {
    badge.className =
      "inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-black text-amber-300";
    badge.innerHTML = `<span class="h-1.5 w-1.5 rounded-full bg-amber-400"></span>${esc(label || "Reconectando...")}`;
  }
}

/* ============================================================================
 * MAPA DE CALOR 2D EM TONS DE VERDE (MapLibre GL JS plano 2D — ZERO barras 3D)
 * ========================================================================== */

function getGreenHeatColor(ratio) {
  if (ratio >= 0.7) return { fill: "#a3e635", stroke: "#ecfccb", label: "Alta Concentração" };
  if (ratio >= 0.35) return { fill: "#22c55e", stroke: "#bbf7d0", label: "Média Densidade" };
  return { fill: "#34d399", stroke: "#a7f3d0", label: "Baixo Volume" };
}

function inicializarMapa2DVerde() {
  const el = document.getElementById("mapaCalorBairros");
  if (!el || !window.maplibregl || state.map) return;

  const fallbackStyle = {
    version: 8,
    sources: {
      "dark-raster": {
        type: "raster",
        tiles: ["https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png"],
        tileSize: 256,
        attribution: "&copy; OpenStreetMap &copy; CARTO",
      },
    },
    layers: [{ id: "dark-raster-layer", type: "raster", source: "dark-raster" }],
  };

  state.map = new window.maplibregl.Map({
    container: el,
    style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
    center: BRAZIL_CENTER,
    zoom: 3.65,
    pitch: 0,
    bearing: 0,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    antialias: true,
  });

  state.map.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), "top-right");

  state.map.on("error", (ev) => {
    if (!state.mapLoaded && ev?.error) {
      state.map.setStyle(fallbackStyle);
    }
  });

  state.map.on("load", async () => {
    state.mapLoaded = true;
    await adicionarContornoBrasil2D();
    configurarCamadaHeatmap2DVerde();
    renderizarMapaCalor2D();
  });
}

async function adicionarContornoBrasil2D() {
  if (!state.map) return;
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

  if (!geojson || !state.map) return;

  if (!state.map.getSource("brazil-states")) {
    state.map.addSource("brazil-states", { type: "geojson", data: geojson });
  }
  if (!state.map.getLayer("brazil-states-fill")) {
    state.map.addLayer({
      id: "brazil-states-fill",
      type: "fill",
      source: "brazil-states",
      paint: {
        "fill-color": "#064e3b",
        "fill-opacity": 0.1,
      },
    });
  }
  if (!state.map.getLayer("brazil-states-line")) {
    state.map.addLayer({
      id: "brazil-states-line",
      type: "line",
      source: "brazil-states",
      paint: {
        "line-color": "#10b981",
        "line-width": ["interpolate", ["linear"], ["zoom"], 3, 1.1, 8, 0.7],
        "line-opacity": 0.38,
      },
    });
  }
}

function configurarCamadaHeatmap2DVerde() {
  if (!state.map) return;

  if (!state.map.getSource("cobertura-points")) {
    state.map.addSource("cobertura-points", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }

  // Camada 2D pura pintando a superfície em gradiente verde (do verde claro translúcido ao verde intenso vibrante)
  if (!state.map.getLayer("cobertura-heatmap-2d")) {
    state.map.addLayer({
      id: "cobertura-heatmap-2d",
      type: "heatmap",
      source: "cobertura-points",
      paint: {
        "heatmap-weight": ["get", "weight"],
        "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 3, 1.15, 9, 2.2, 13, 3.0],
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 3, 24, 8, 36, 12, 54, 15, 72],
        "heatmap-opacity": 0.9,
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          "rgba(16, 185, 129, 0)",
          0.15,
          "rgba(134, 239, 172, 0.32)",
          0.38,
          "rgba(52, 211, 153, 0.65)",
          0.62,
          "rgba(16, 185, 129, 0.86)",
          0.84,
          "rgba(34, 197, 94, 0.96)",
          1.0,
          "rgba(190, 242, 100, 1)",
        ],
      },
    });
  }

  // Pontos 2D discretos para permitir clique e inspeção do bairro sem alterar o visual de heatmap 2D
  if (!state.map.getLayer("cobertura-2d-hotspots")) {
    state.map.addLayer({
      id: "cobertura-2d-hotspots",
      type: "circle",
      source: "cobertura-points",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 4, 10, 8, 14, 13],
        "circle-color": ["get", "color"],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], 3, 0.25, 10, 0.45],
        "circle-stroke-color": "#ecfccb",
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 3, 0.5, 10, 1.2],
        "circle-stroke-opacity": 0.55,
      },
    });

    state.map.on("mouseenter", "cobertura-2d-hotspots", () => {
      state.map.getCanvas().style.cursor = "pointer";
    });
    state.map.on("mouseleave", "cobertura-2d-hotspots", () => {
      state.map.getCanvas().style.cursor = "";
    });
    state.map.on("click", "cobertura-2d-hotspots", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const p = f.properties || {};
      new window.maplibregl.Popup({ offset: 10 })
        .setLngLat(e.lngLat)
        .setHTML(`
          <div style="min-width:205px;font-family:sans-serif">
            <p style="font-size:10px;font-weight:900;color:#4ade80;margin:0 0 2px">${esc(String(p.tier || "").toUpperCase())}</p>
            <p style="font-size:14px;font-weight:900;margin:0 0 2px">${esc(p.bairro)}</p>
            <p style="font-size:11px;color:#94a3b8;margin:0 0 8px">${esc(p.cidade)}${p.uf ? ` / ${esc(p.uf)}` : ""}</p>
            <div style="font-size:11px;line-height:1.65">
              <div>Cargas Finalizadas: <strong style="color:#34d399">${esc(p.finalizados)}</strong></div>
              <div>Clientes na região: <strong>${esc(p.clientes)}</strong></div>
              <div>Extintores: <strong>${esc(p.extintores)}</strong></div>
              <div>Intensidade: <strong style="color:#a3e635">${esc(p.score)} pts</strong></div>
            </div>
          </div>
        `)
        .addTo(state.map);
    });
  }

  if (!state.map.getLayer("cobertura-2d-labels")) {
    state.map.addLayer({
      id: "cobertura-2d-labels",
      type: "symbol",
      source: "cobertura-points",
      minzoom: 8,
      layout: {
        "text-field": ["get", "bairro"],
        "text-size": 11,
        "text-offset": [0, 1.3],
        "text-anchor": "top",
      },
      paint: {
        "text-color": "#d1fae5",
        "text-halo-color": "#020617",
        "text-halo-width": 1.5,
      },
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

function renderizarMapaCalor2D() {
  if (!state.map || !state.mapLoaded) return;

  const pointSrc = state.map.getSource("cobertura-points");
  if (!pointSrc) return;

  const bairros = getFilteredBairros();
  const maxScore = Math.max(1, ...bairros.map((b) => Number(b.score_calor || 1)));
  const pointFeatures = [];

  for (const b of bairros) {
    const coords = resolveCoordsForBairro(b);
    if (!coords) continue;

    const score = Number(b.score_calor || 1);
    const ratio = score / maxScore;
    const palette = getGreenHeatColor(ratio);

    pointFeatures.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [coords.lng, coords.lat] },
      properties: {
        weight: Math.max(0.25, ratio),
        bairro: b.bairro,
        cidade: b.cidade,
        uf: b.uf || "",
        clientes: b.total_clientes || 0,
        finalizados: b.total_finalizados || 0,
        extintores: b.total_extintores || 0,
        score,
        color: palette.fill,
        tier: palette.label,
      },
    });
  }

  pointSrc.setData({ type: "FeatureCollection", features: pointFeatures });
}

function focarRegioesNoMapa2D() {
  if (!state.map) return;
  const coordsList = [];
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
    state.map.flyTo({ center: coordsList[0], zoom: 11.5, pitch: 0, bearing: 0, duration: 1000 });
    return;
  }

  const bounds = new window.maplibregl.LngLatBounds(coordsList[0], coordsList[0]);
  coordsList.forEach((c) => bounds.extend(c));
  state.map.fitBounds(bounds, { padding: 70, maxZoom: 12, pitch: 0, duration: 1000 });
}

async function processarFilaGeocodificacao() {
  if (state.geocodeQueueRunning) return;
  state.geocodeQueueRunning = true;

  const statusEl = document.getElementById("statusGeocodificacao");
  const queries = [];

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
    if (statusEl) statusEl.textContent = "Heatmap 2D em verde sincronizado com coordenadas fiscais e GPS.";
    state.geocodeQueueRunning = false;
    renderizarMapaCalor2D();
    return;
  }

  if (statusEl) statusEl.textContent = `Geocodificando ${uniqueQueries.length} região(ões) no Heatmap 2D...`;

  for (let i = 0; i < uniqueQueries.length; i += 1) {
    await geocodeLocation(uniqueQueries[i]);
    renderizarMapaCalor2D();
    if (i < uniqueQueries.length - 1) {
      await new Promise((r) => setTimeout(r, 1050));
    }
  }

  if (statusEl) statusEl.textContent = "Heatmap 2D em verde sincronizado com Cargas Finalizadas e Áreas Adicionais.";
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
        vendedorNome: state.user?.nome_completo || "Cobertura 2D",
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
        idempotentReplay: Boolean(data?.idempotentReplay),
      };
      return infoGeo;
    }
  } catch {
    // fallback direto abaixo se Edge Function não estiver publicada ainda
  }

  // Fallback direto para quando Edge Function ainda não foi implantada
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
      : await geocodeLocation([receita.logradouro, receita.numero, bairroFinal, cidadeFinal, ufFinal, "Brasil"].filter(Boolean).join(", ")) ||
        await geocodeLocation([bairroFinal, cidadeFinal, ufFinal, "Brasil"].filter(Boolean).join(", ")) ||
        await geocodeLocation([cidadeFinal, ufFinal, "Brasil"].filter(Boolean).join(", "));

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
    idempotentReplay: false,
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
        // segue para próximo preservando carga com erro_geo
      }
      await new Promise((r) => setTimeout(r, 700));
    }

    if (atualizados > 0) {
      await carregarResumoCobertura({ skipAutoCnpjSync: true });
      mostrarToast(`${atualizados} endereço(s) mapeado(s) em 2D pelo CNPJ!`);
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
    state.eventosRecentes = Array.isArray(data?.eventos_recentes) ? data.eventos_recentes : [];
    state.auditLogs = Array.isArray(data?.audit_logs) ? data.audit_logs : [];
    state.capturasAoVivoCount = Math.max(state.capturasAoVivoCount, state.eventosRecentes.length);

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

function renderizarTudo() {
  renderizarKpis();
  renderizarPillsMunicipios();
  renderizarListaBairros();
  renderizarFeedEventos();
  renderizarTabelaFinalizados();
  renderizarTabelaRecorrencia();
  renderizarAuditLogs();
  renderizarModalAreas();
  renderizarMapaCalor2D();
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
  const listaRec = modo === "vencendo_mes" ? state.vencendoMes : state.vendidosMes;
  const kpiRec = document.getElementById("kpiRecorrenciaMes");
  const kpiRecSub = document.getElementById("kpiRecorrenciaSub");
  const mes = Number(document.getElementById("selectRecorrenciaMes")?.value || new Date().getMonth() + 1);
  const ano = Number(document.getElementById("inputRecorrenciaAno")?.value || new Date().getFullYear());
  if (kpiRec) kpiRec.textContent = String(listaRec.length);
  if (kpiRecSub) {
    kpiRecSub.textContent =
      modo === "vencendo_mes"
        ? `Vencimentos em ${MESES_PT[mes - 1]}/${ano}`
        : `Agendar p/ ${MESES_PT[mes - 1]}/${ano + 1}`;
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
        ? "bg-emerald-400 text-slate-950"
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
          ? "bg-emerald-600 text-white"
          : "bg-slate-900/70 text-slate-300 border border-white/10 hover:bg-white/10"
      }">
        <i class="fa-solid ${m.isFiscal ? "fa-building text-emerald-300" : "fa-location-dot text-emerald-400"} text-[10px]"></i>
        ${esc(m.municipio)}${m.uf ? `/${esc(m.uf)}` : ""}
      </button>
    `;
  }

  container.innerHTML = html;
}

function renderizarListaBairros() {
  const container = document.getElementById("listaCalorBairros");
  const countEl = document.getElementById("contadorBairrosTabela");
  if (!container) return;

  const bairros = getFilteredBairros();
  if (countEl) countEl.textContent = `${bairros.length} bairro(s)`;

  if (!bairros.length) {
    container.innerHTML = `<p class="p-6 text-xs text-slate-400 text-center">Nenhum bairro com clientes ou cargas finalizadas para o filtro atual.</p>`;
    return;
  }

  const maxScore = Math.max(1, ...bairros.map((b) => Number(b.score_calor || 1)));

  container.innerHTML = bairros
    .map((b) => {
      const score = Number(b.score_calor || 0);
      const pct = Math.max(8, Math.round((score / maxScore) * 100));
      const palette = getGreenHeatColor(score / maxScore);

      return `
        <div class="p-2.5 rounded-xl hover:bg-white/[0.03] transition-colors">
          <div class="flex items-center justify-between gap-2 text-xs">
            <div class="min-w-0">
              <p class="font-bold text-white truncate">${esc(b.bairro)}</p>
              <p class="text-[10px] text-slate-400 truncate">${esc(b.cidade)}${b.uf ? ` / ${esc(b.uf)}` : ""}</p>
            </div>
            <div class="text-right shrink-0">
              <span class="font-black text-xs" style="color:${palette.fill}">${score} pts</span>
              <span class="block text-[10px] text-slate-400">${b.total_finalizados || 0} fin · ${b.total_clientes || 0} cli · ${b.total_extintores || 0} ext</span>
            </div>
          </div>
          <div class="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div class="h-full rounded-full transition-all" style="width:${pct}%;background:linear-gradient(90deg, #10b981, ${palette.fill})"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderizarFeedEventos() {
  const container = document.getElementById("feedBroadcastCnpjs");
  if (!container) return;

  const eventos = state.eventosRecentes || [];
  if (!eventos.length) {
    container.innerHTML = `<p class="p-6 text-xs text-slate-500 text-center">Nenhum CNPJ recebido do mobile ou cargas ainda.</p>`;
    return;
  }

  container.innerHTML = eventos
    .slice(0, 20)
    .map((ev) => {
      const hora = ev.created_at
        ? new Date(ev.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
        : "Agora";
      return `
        <div class="p-2.5 rounded-xl hover:bg-white/[0.03] flex items-start justify-between gap-2 text-xs">
          <div class="min-w-0">
            <p class="font-bold text-white truncate">${esc(ev.nome_fantasia || ev.razao_social || "Novo Cliente")}</p>
            <p class="text-[10px] text-emerald-300 font-mono">${esc(ev.cnpj)}</p>
            <p class="text-[10px] text-slate-400 truncate">
              ${esc(ev.bairro || "Centro")} · ${esc(ev.cidade || "-")}${ev.uf ? `/${esc(ev.uf)}` : ""} • Por: ${esc(ev.vendedor_nome || "Mobile")}
            </p>
          </div>
          <span class="shrink-0 text-[10px] font-bold text-emerald-400">${esc(hora)}</span>
        </div>
      `;
    })
    .join("");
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
        ? `<span class="font-mono text-emerald-300 font-bold">${esc(formatarCnpjInput(digits))}</span>`
        : `<span class="text-slate-500 italic">Sem CNPJ</span>`;

      const localHtml = hasErro
        ? `<span class="text-rose-300 font-semibold">${esc(c.erro_geo || "Erro na consulta CNPJ/Geo")}</span>`
        : c.cidade
          ? `<span class="text-emerald-300 font-semibold">${esc(c.bairro || "Centro")}</span><span class="block text-[10px] text-slate-400">${esc(c.cidade)}${c.uf ? ` / ${esc(c.uf)}` : ""}</span>`
          : `<span class="text-slate-400">${esc(c.endereco || "Endereço pendente de consulta CNPJ")}</span>`;

      const acaoHtml = hasValidCnpj
        ? `<button type="button" data-enrich-carga-id="${esc(c.id)}" data-enrich-cnpj="${esc(digits)}" data-enrich-nome="${esc(c.cliente)}" class="px-3 py-1.5 rounded-lg border ${hasGeo ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-amber-400/40 bg-amber-400/15 text-amber-300"} font-bold text-[11px] hover:opacity-90">
             <i class="fa-solid ${hasGeo ? "fa-check" : "fa-magnifying-glass"} mr-1"></i>${hasGeo ? "Mapeado 2D" : "Buscar Endereço"}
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
          <td class="px-4 py-3 text-center font-black text-emerald-300">${c.qtd_extintores || 0}x</td>
          <td class="px-4 py-3 text-right whitespace-nowrap">${acaoHtml}</td>
        </tr>
      `;
    })
    .join("");
}

function renderizarTabelaRecorrencia() {
  const tbody = document.getElementById("tabelaRecorrenciaBody");
  if (!tbody) return;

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
      const hay = normalizarTexto(`${it.cliente_nome} ${it.selo} ${it.bairro} ${it.cidade} ${it.os_number} ${it.tipo_carga}`);
      if (!hay.includes(busca)) return false;
    }
    return true;
  });

  renderizarKpis();

  if (!filtrada.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="px-5 py-8 text-center text-slate-400">Nenhum extintor encontrado para ${MESES_PT[mes - 1]}/${ano}.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtrada
    .map((it) => {
      const dtVenda = it.data_venda ? new Date(it.data_venda).toLocaleDateString("pt-BR") : "—";
      const agendarPara = modo === "vencendo_mes" ? `Vence em ${it.prox_recarga || "-"}` : `${MESES_PT[mes - 1]}/${ano + 1}`;
      const badgeCls =
        it.status_servico === "NOVO"
          ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
          : it.status_servico === "REPROVADO" || it.status_servico === "INUTILIZADO"
            ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
            : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";

      const telLimpo = String(it.cliente_telefone || "").replace(/\D/g, "");
      const msgZap = encodeURIComponent(
        `Olá ${it.cliente_nome || ""}! Referente ao extintor ${it.tipo_carga} ${it.capacidade} (Selo ${it.selo}, OS #${it.os_number}), lembramos que a próxima manutenção anual está prevista para ${agendarPara}. Podemos deixar pré-agendado?`,
      );
      const waHref = telLimpo.length >= 10
        ? `https://wa.me/55${telLimpo}?text=${msgZap}`
        : `https://wa.me/?text=${msgZap}`;

      return `
        <tr class="hover:bg-white/[0.02] transition-colors">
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
          <td class="px-4 py-3 font-semibold text-white">${esc(it.cliente_nome)}</td>
          <td class="px-4 py-3 text-slate-300">${esc(it.bairro)}${it.cidade ? ` • ${esc(it.cidade)}/${esc(it.uf)}` : ""}</td>
          <td class="px-4 py-3 font-black text-emerald-300 whitespace-nowrap">${esc(agendarPara)}</td>
          <td class="px-4 py-3 text-slate-300">${esc(it.vendedor)}</td>
          <td class="px-4 py-3 text-right whitespace-nowrap">
            <a
              href="${waHref}"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-black text-emerald-300 hover:bg-emerald-500 hover:text-slate-950 transition-all"
            >
              <i class="fa-brands fa-whatsapp"></i>Agendar
            </a>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderizarAuditLogs() {
  const tbody = document.getElementById("tabelaAuditLogsBody");
  const countEl = document.getElementById("contadorAuditLogs");
  if (!tbody) return;

  const logs = state.auditLogs || [];
  if (countEl) countEl.textContent = `${logs.length} registro(s)`;

  if (!logs.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-6 text-center text-slate-500">Nenhum log de auditoria registrado ainda.</td></tr>`;
    return;
  }

  tbody.innerHTML = logs
    .map((l) => {
      const dt = l.created_at ? new Date(l.created_at).toLocaleString("pt-BR") : "—";
      const stCls =
        l.status === "ERRO"
          ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
          : l.status === "PENDENTE"
            ? "border-amber-500/30 bg-amber-500/15 text-amber-300"
            : "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";

      return `
        <tr class="hover:bg-white/[0.02]">
          <td class="px-4 py-2.5 whitespace-nowrap text-slate-400">${esc(dt)}</td>
          <td class="px-4 py-2.5 font-mono font-bold text-slate-200">${esc(l.etapa)}</td>
          <td class="px-4 py-2.5"><span class="px-2 py-0.5 rounded border text-[10px] font-black ${stCls}">${esc(l.status)}</span></td>
          <td class="px-4 py-2.5 font-mono text-emerald-300">${esc(l.cnpj ? formatarCnpjInput(l.cnpj) : "—")}</td>
          <td class="px-4 py-2.5 text-slate-300">${esc(l.mensagem || "—")}</td>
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
            <p class="font-bold text-white">${esc(a.municipio)} / <span class="text-emerald-300">${esc(a.uf)}</span></p>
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
      state.capturasAoVivoCount += 1;
      const existe = state.eventosRecentes.some((e) => e.id && e.id === payload.id);
      if (!existe) {
        state.eventosRecentes.unshift(payload);
        state.eventosRecentes = state.eventosRecentes.slice(0, 30);
      }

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
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        atualizarStatusRealtimeUI(true);
      } else if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        atualizarStatusRealtimeUI(false, "Desconectado");
      }
    });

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
    mostrarToast(`Município ${municipio}/${uf} adicionado ao Mapa 2D!`);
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
    mostrarToast(`CNPJ mapeado no Heatmap 2D: ${geo?.nomeFantasia || cnpj} (${geo?.bairro || "Centro"} - ${geo?.cidade || ""})!`);
  } catch (err) {
    mostrarToast(err?.message || "Falha ao processar CNPJ (a chave de idempotência foi mantida para retentativa).", "erro");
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

  preencherOperadorAside(auth.user);
  preencherMesAnoIniciais();
  inicializarMapa2DVerde();
  conectarRealtimeBroadcast();
  await carregarResumoCobertura();

  document.getElementById("btnAtualizarCobertura")?.addEventListener("click", () => carregarResumoCobertura());
  document.getElementById("btnSyncFinalizadosCnpj")?.addEventListener("click", () => {
    state.cnpjsJaSincronizados.clear();
    sincronizarCargasFinalizadasPorCnpj({ manual: true });
  });
  document.getElementById("btnConfigAreas")?.addEventListener("click", () => setModalOpen("modalAreasAtendimento", true));
  document.getElementById("btnAbrirCapturaCnpj")?.addEventListener("click", () => {
    document.getElementById("inputMobileCargaId").value = "";
    document.getElementById("inputMobileIdempotencyKey").value = generateUuidV4();
    document.getElementById("tituloModalCnpj").textContent = "Processar CNPJ para o Mapa 2D";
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

  document.getElementById("btnVisaoBrasil2D")?.addEventListener("click", () => {
    state.map?.flyTo({ center: BRAZIL_CENTER, zoom: 3.65, pitch: 0, bearing: 0, duration: 900 });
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
    renderizarListaBairros();
    renderizarMapaCalor2D();
  });

  document.getElementById("selectRecorrenciaMes")?.addEventListener("change", () => carregarResumoCobertura({ skipAutoCnpjSync: true }));
  document.getElementById("inputRecorrenciaAno")?.addEventListener("change", () => carregarResumoCobertura({ skipAutoCnpjSync: true }));
  document.getElementById("selectRecorrenciaModo")?.addEventListener("change", renderizarTabelaRecorrencia);
  document.getElementById("selectRecorrenciaTipoFiltro")?.addEventListener("change", renderizarTabelaRecorrencia);
  document.getElementById("inputRecorrenciaBusca")?.addEventListener("input", renderizarTabelaRecorrencia);

  document.addEventListener("click", async (e) => {
    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) {
      setModalOpen(closeBtn.getAttribute("data-close-modal"), false);
      return;
    }

    const munBtn = e.target.closest("[data-mun-filter]");
    if (munBtn) {
      state.selectedMunicipio = munBtn.getAttribute("data-mun-filter") || "TODOS";
      renderizarTudo();
      if (state.selectedMunicipio === "TODOS") {
        state.map?.flyTo({ center: BRAZIL_CENTER, zoom: 3.65, pitch: 0, bearing: 0, duration: 900 });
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
