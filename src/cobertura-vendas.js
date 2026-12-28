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

const GEOCODE_CACHE_KEY = "yase_cobertura_geocode_v1";

const state = {
  sb: null,
  empresaId: null,
  user: null,
  fiscal: {},
  areasAtendimento: [],
  bairrosHeatmap: [],
  vendidosMes: [],
  vencendoMes: [],
  eventosRecentes: [],
  selectedMunicipio: "TODOS",
  selectedBairro: "",
  realtimeChannel: null,
  map: null,
  heatLayerGroup: null,
  geocodeCache: loadGeocodeCache(),
  geocodeQueueRunning: false,
  capturasAoVivoCount: 0,
};

function loadGeocodeCache() {
  try {
    return JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveGeocodeCache() {
  try {
    localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(state.geocodeCache));
  } catch {
    // ignore quota
  }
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
        ? "bg-indigo-950/95 border-indigo-500/40 text-indigo-200"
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
    badge.innerHTML = `<span class="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>${esc(label || "Broadcast Ao Vivo (Zero sobrecarga DB)")}`;
  } else {
    badge.className =
      "inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-black text-amber-300";
    badge.innerHTML = `<span class="h-1.5 w-1.5 rounded-full bg-amber-400"></span>${esc(label || "Reconectando...")}`;
  }
}

/* ============================================================================
 * MAPA DE CALOR LEAFLET + GEOCODIFICAÇÃO COM CACHE LOCAL
 * ========================================================================== */

function inicializarMapa() {
  const el = document.getElementById("mapaCalorBairros");
  if (!el || !window.L || state.map) return;

  state.map = window.L.map(el, {
    center: [-23.5505, -46.6333],
    zoom: 11,
    zoomControl: true,
  });

  window.L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
    attribution: "&copy; OpenStreetMap &copy; CARTO",
    subdomains: "abcd",
    maxZoom: 19,
  }).addTo(state.map);

  state.heatLayerGroup = window.L.layerGroup().addTo(state.map);
}

function getColorByHeatRatio(ratio) {
  if (ratio >= 0.7) return { fill: "#ef4444", stroke: "#fca5a5", label: "Alta Demanda" };
  if (ratio >= 0.35) return { fill: "#f59e0b", stroke: "#fde68a", label: "Em Expansão" };
  return { fill: "#10b981", stroke: "#6ee7b7", label: "Cobertura Inicial" };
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
      saveGeocodeCache();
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

function renderizarMapaCalor() {
  if (!state.map || !state.heatLayerGroup) return;
  state.heatLayerGroup.clearLayers();

  const bairros = getFilteredBairros();
  const maxScore = Math.max(1, ...bairros.map((b) => Number(b.score_calor || 1)));
  const plottedPoints = [];

  for (const b of bairros) {
    const cacheKey = normalizarTexto(`${b.bairro}, ${b.cidade}, ${b.uf}, Brasil`);
    const cityKey = normalizarTexto(`${b.cidade}, ${b.uf}, Brasil`);
    let coords = null;

    if (Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng)) && b.lat !== null && b.lng !== null) {
      coords = { lat: Number(b.lat), lng: Number(b.lng) };
    } else if (state.geocodeCache[cacheKey]) {
      coords = state.geocodeCache[cacheKey];
    } else if (state.geocodeCache[cityKey]) {
      // Leve deslocamento determinístico por hash do bairro quando apenas o município está em cache
      const base = state.geocodeCache[cityKey];
      let hash = 0;
      for (let i = 0; i < b.bairro.length; i += 1) hash = (hash * 31 + b.bairro.charCodeAt(i)) % 1000;
      coords = {
        lat: base.lat + ((hash % 40) - 20) * 0.0012,
        lng: base.lng + (((hash >> 3) % 40) - 20) * 0.0012,
      };
    }

    if (!coords) continue;
    plottedPoints.push([coords.lat, coords.lng]);

    const ratio = Number(b.score_calor || 1) / maxScore;
    const palette = getColorByHeatRatio(ratio);
    const radiusPx = 14 + Math.round(ratio * 26);

    // Halo externo suave de calor
    window.L.circleMarker([coords.lat, coords.lng], {
      radius: radiusPx + 10,
      color: "transparent",
      fillColor: palette.fill,
      fillOpacity: 0.18,
    }).addTo(state.heatLayerGroup);

    // Núcleo interativo do bairro
    const marker = window.L.circleMarker([coords.lat, coords.lng], {
      radius: radiusPx * 0.55,
      color: palette.stroke,
      weight: 1.5,
      fillColor: palette.fill,
      fillOpacity: 0.72,
    }).addTo(state.heatLayerGroup);

    marker.bindPopup(`
      <div style="min-width:190px;font-family:sans-serif">
        <p style="font-size:11px;font-weight:800;color:${palette.fill};margin:0 0 2px">${esc(palette.label.toUpperCase())}</p>
        <p style="font-size:14px;font-weight:900;margin:0 0 4px">${esc(b.bairro)}</p>
        <p style="font-size:11px;color:#94a3b8;margin:0 0 8px">${esc(b.cidade)}${b.uf ? ` / ${esc(b.uf)}` : ""}</p>
        <div style="font-size:11px;line-height:1.6">
          <div>Clientes: <strong>${b.total_clientes}</strong></div>
          <div>Demandas Mobile: <strong>${b.total_demandas}</strong></div>
          <div>Extintores: <strong>${b.total_extintores}</strong></div>
          <div>Score de Calor: <strong>${b.score_calor}</strong></div>
        </div>
      </div>
    `);
  }

  // Plota também os municípios de cobertura configurados que ainda não têm clientes no mapa
  const munTargets = getAllConfiguredMunicipalities();
  for (const m of munTargets) {
    const cityKey = normalizarTexto(`${m.municipio}, ${m.uf}, Brasil`);
    const c = state.geocodeCache[cityKey];
    if (!c) continue;
    plottedPoints.push([c.lat, c.lng]);
    window.L.circleMarker([c.lat, c.lng], {
      radius: 6,
      color: m.isFiscal ? "#fbbf24" : "#818cf8",
      weight: 2,
      fillColor: "#0f172a",
      fillOpacity: 0.9,
    })
      .bindTooltip(`${m.municipio}/${m.uf} (${m.isFiscal ? "Sede Fiscal" : "Área Adicional"})`)
      .addTo(state.heatLayerGroup);
  }

  if (plottedPoints.length > 0) {
    const bounds = window.L.latLngBounds(plottedPoints);
    state.map.fitBounds(bounds.pad(0.22), { maxZoom: 13 });
  }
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
  for (const b of (state.bairrosHeatmap || []).slice(0, 20)) {
    if (!b.cidade) continue;
    const isUnknown = normalizarTexto(b.bairro).includes("nao informado");
    const q = isUnknown
      ? `${b.cidade}, ${b.uf}, Brasil`
      : `${b.bairro}, ${b.cidade}, ${b.uf}, Brasil`;
    if (!state.geocodeCache[normalizarTexto(q)]) queries.push(q);
  }

  const uniqueQueries = Array.from(new Set(queries));
  if (uniqueQueries.length === 0) {
    if (statusEl) statusEl.textContent = "Coordenadas geográficas em cache local.";
    state.geocodeQueueRunning = false;
    renderizarMapaCalor();
    return;
  }

  if (statusEl) statusEl.textContent = `Geocodificando ${uniqueQueries.length} região(ões) no mapa...`;

  for (let i = 0; i < uniqueQueries.length; i += 1) {
    await geocodeLocation(uniqueQueries[i]);
    renderizarMapaCalor();
    if (i < uniqueQueries.length - 1) {
      await new Promise((r) => setTimeout(r, 1050));
    }
  }

  if (statusEl) statusEl.textContent = "Mapa de calor sincronizado com áreas fiscais e adicionais.";
  state.geocodeQueueRunning = false;
}

/* ============================================================================
 * CARREGAMENTO PRINCIPAL VIA RPC AGREGADA (1 CHAMADA INDEXADA)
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

async function carregarResumoCobertura() {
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
    state.vendidosMes = Array.isArray(data?.vendidos_mes) ? data.vendidos_mes : [];
    state.vencendoMes = Array.isArray(data?.vencendo_mes) ? data.vencendo_mes : [];
    state.eventosRecentes = Array.isArray(data?.eventos_recentes) ? data.eventos_recentes : [];
    state.capturasAoVivoCount = Math.max(state.capturasAoVivoCount, state.eventosRecentes.length);

    renderizarTudo();
    processarFilaGeocodificacao();
  } catch (err) {
    console.error("Erro ao carregar resumo de cobertura:", err);
    const msg = String(err?.message || "").toLowerCase();
    if (err?.code === "42883" || err?.code === "42P01" || err?.code === "PGRST202" || msg.includes("get_cobertura_vendas_resumo")) {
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
  renderizarTabelaRecorrencia();
  renderizarModalAreas();
  renderizarMapaCalor();
}

function renderizarKpis() {
  const bairros = getFilteredBairros();
  const muns = getAllConfiguredMunicipalities();
  const lider = bairros[0];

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

  const kpiCap = document.getElementById("kpiCapturasAoVivo");
  const kpiUltCap = document.getElementById("kpiUltimaCaptura");
  if (kpiCap) kpiCap.textContent = String(state.capturasAoVivoCount);
  if (kpiUltCap && state.eventosRecentes[0]) {
    const ev = state.eventosRecentes[0];
    kpiUltCap.textContent = `Último: ${ev.nome_fantasia || ev.razao_social || ev.cnpj}`;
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

function renderizarListaBairros() {
  const container = document.getElementById("listaCalorBairros");
  const countEl = document.getElementById("contadorBairrosTabela");
  if (!container) return;

  const bairros = getFilteredBairros();
  if (countEl) countEl.textContent = `${bairros.length} bairro(s)`;

  if (!bairros.length) {
    container.innerHTML = `<p class="p-6 text-xs text-slate-400 text-center">Nenhum bairro com clientes ou demandas para o filtro atual.</p>`;
    return;
  }

  const maxScore = Math.max(1, ...bairros.map((b) => Number(b.score_calor || 1)));

  container.innerHTML = bairros
    .map((b) => {
      const score = Number(b.score_calor || 0);
      const pct = Math.max(8, Math.round((score / maxScore) * 100));
      const palette = getColorByHeatRatio(score / maxScore);

      return `
        <div class="p-2.5 rounded-xl hover:bg-white/[0.03] transition-colors">
          <div class="flex items-center justify-between gap-2 text-xs">
            <div class="min-w-0">
              <p class="font-bold text-white truncate">${esc(b.bairro)}</p>
              <p class="text-[10px] text-slate-400 truncate">${esc(b.cidade)}${b.uf ? ` / ${esc(b.uf)}` : ""}</p>
            </div>
            <div class="text-right shrink-0">
              <span class="font-black text-xs" style="color:${palette.fill}">${score} pts</span>
              <span class="block text-[10px] text-slate-400">${b.total_clientes} cli · ${b.total_demandas} dem · ${b.total_extintores} ext</span>
            </div>
          </div>
          <div class="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div class="h-full rounded-full transition-all" style="width:${pct}%;background:${palette.fill}"></div>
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
    container.innerHTML = `<p class="p-6 text-xs text-slate-500 text-center">Nenhum CNPJ recebido do mobile ainda. Clique em "Enviar CNPJ Mobile" para testar ao vivo.</p>`;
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
            <p class="text-[10px] text-amber-300 font-mono">${esc(ev.cnpj)}</p>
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
 * TEMPO REAL VIA SUPABASE BROADCAST (BAIXA CARGA NO POSTGRES)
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

      // Atualiza bucket de calor localmente em memória sem sobrecarregar Postgres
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
        state.bairrosHeatmap[idx].ultimo_registro = payload.created_at || new Date().toISOString();
      } else {
        state.bairrosHeatmap.unshift({
          bairro,
          cidade,
          uf,
          total_clientes: 1,
          total_demandas: 0,
          total_extintores: 0,
          score_calor: 2,
          ultimo_registro: payload.created_at || new Date().toISOString(),
        });
      }
      state.bairrosHeatmap.sort((a, b) => Number(b.score_calor || 0) - Number(a.score_calor || 0));

      renderizarTudo();
      processarFilaGeocodificacao();
      mostrarToast(`Novo CNPJ capturado (${payload.nome_fantasia || payload.cnpj}) em ${bairro}!`, "info");
    })
    .on("broadcast", { event: "area_atualizada" }, () => {
      carregarResumoCobertura();
    })
    .on("broadcast", { event: "demanda_mobile" }, () => {
      carregarResumoCobertura();
    })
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
 * AÇÕES: ÁREAS DE ATENDIMENTO + ENVIO MOBILE (EDGE FUNCTION)
 * ========================================================================== */

async function salvarNovaArea(e) {
  e.preventDefault();
  const uf = String(document.getElementById("inputAreaUf")?.value || "").trim().toUpperCase();
  const municipio = String(document.getElementById("inputAreaMunicipio")?.value || "").trim();
  const bairrosRaw = String(document.getElementById("inputAreaBairros")?.value || "");
  const bairros_foco = bairrosRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (!/^[A-Z]{2}$/.test(uf) || municipio.length < 2) {
    mostrarToast("Informe UF (2 letras) e nome do município.", "erro");
    return;
  }

  const btn = document.getElementById("btnSalvarArea");
  if (btn) btn.disabled = true;

  try {
    const { error } = await state.sb.from("areas_atendimento").insert([
      {
        empresa_id: state.empresaId,
        uf,
        municipio,
        bairros_foco,
        ativo: true,
      },
    ]);
    if (error) throw error;

    document.getElementById("formNovaArea")?.reset();
    state.realtimeChannel?.send({
      type: "broadcast",
      event: "area_atualizada",
      payload: { uf, municipio },
    });
    await carregarResumoCobertura();
    mostrarToast(`Município ${municipio}/${uf} adicionado à cobertura!`);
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
  const observacoes = String(document.getElementById("inputMobileObs")?.value || "").trim();

  if (!isValidCnpj(cnpj)) {
    mostrarToast("Informe um CNPJ válido com 14 dígitos.", "erro");
    return;
  }

  const btn = document.getElementById("btnEnviarCnpjMobile");
  if (btn) btn.disabled = true;

  try {
    const { data: sessData } = await state.sb.auth.getSession();
    const token = sessData?.session?.access_token;
    const supabaseUrl = window.YaseSession?.SUPABASE_URL || "";

    const edgeRes = await fetch(`${supabaseUrl}/functions/v1/processar-cnpj-mobile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        cnpj,
        bairro: bairro || undefined,
        observacoes: observacoes || undefined,
        vendedorNome: state.user?.nome_completo || "Painel Web",
      }),
    });

    const data = await edgeRes.json().catch(() => ({}));
    if (!edgeRes.ok) {
      throw new Error(data?.error || `Edge Function HTTP ${edgeRes.status}`);
    }

    // Se a Edge Function ainda não enviou Broadcast ou self não recebeu, garante atualização local imediata
    if (!data?.broadcastSent && data?.evento) {
      state.realtimeChannel?.send({
        type: "broadcast",
        event: "cnpj_mobile_processado",
        payload: data.evento,
      });
    }

    document.getElementById("formCapturaCnpjMobile")?.reset();
    setModalOpen("modalCapturaCnpjMobile", false);
    mostrarToast(`CNPJ processado pela Edge Function: ${data?.cliente?.nome_fantasia || cnpj}!`);
  } catch (err) {
    mostrarToast(
      `Falha ao chamar Edge Function (verifique se processar-cnpj-mobile foi implantada no Supabase): ${err?.message || ""}`,
      "erro",
    );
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
  inicializarMapa();
  conectarRealtimeBroadcast();
  await carregarResumoCobertura();

  document.getElementById("btnAtualizarCobertura")?.addEventListener("click", carregarResumoCobertura);
  document.getElementById("btnConfigAreas")?.addEventListener("click", () => setModalOpen("modalAreasAtendimento", true));
  document.getElementById("btnAbrirCapturaCnpj")?.addEventListener("click", () => setModalOpen("modalCapturaCnpjMobile", true));
  document.getElementById("btnCentralizarMapa")?.addEventListener("click", renderizarMapaCalor);

  document.getElementById("formNovaArea")?.addEventListener("submit", salvarNovaArea);
  document.getElementById("formCapturaCnpjMobile")?.addEventListener("submit", enviarCnpjMobileEdgeFunction);

  document.getElementById("inputMobileCnpj")?.addEventListener("input", (e) => {
    e.target.value = formatarCnpjInput(e.target.value);
  });

  document.getElementById("filtroBuscaBairro")?.addEventListener("input", () => {
    renderizarListaBairros();
    renderizarMapaCalor();
  });

  document.getElementById("selectRecorrenciaMes")?.addEventListener("change", carregarResumoCobertura);
  document.getElementById("inputRecorrenciaAno")?.addEventListener("change", carregarResumoCobertura);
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
      else await carregarResumoCobertura();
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
        await carregarResumoCobertura();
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
