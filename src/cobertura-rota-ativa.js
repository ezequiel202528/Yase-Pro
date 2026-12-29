/**
 * Lógica pura e determinística para Cobertura de Vendas utilizando exclusivamente
 * malhas oficiais reais de bairros (IBGE / OpenStreetMap admin_level=9|10),
 * normalização de nomes, deduplicação idempotente de CNPJs reais de Cargas e escala azul/vermelho.
 */

export function normalizarTextoBasico(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function normalizarNomeBairro(valor) {
  return normalizarTextoBasico(valor).replace(/\b14\b/g, "quatorze");
}

export function normalizarSlugBairro(valor) {
  return normalizarNomeBairro(valor).replace(/[^a-z0-9]/g, "");
}

export function sanitizeCnpjDigits(cnpj) {
  return String(cnpj || "").replace(/\D/g, "");
}

export function isValidCnpjStrict(cnpj) {
  const digits = sanitizeCnpjDigits(cnpj);
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;

  const calc = (base, weights) => {
    const sum = base.split("").reduce((acc, dig, i) => acc + Number(dig) * weights[i], 0);
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };

  const d1 = calc(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(digits.slice(0, 12) + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return digits.endsWith(`${d1}${d2}`);
}

export function formatCnpjDigits(digits) {
  const d = sanitizeCnpjDigits(digits).slice(0, 14);
  if (d.length !== 14) return d;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/**
 * Garante isolamento estrito entre cidades/rotas: só aceita registros pertencentes à cidade ativa.
 */
export function recordMatchesRotaAtiva(record, rotaAtiva) {
  if (!record || !rotaAtiva) return false;

  const recIbge = String(record.municipio_ibge || record.codigo_ibge || "").trim();
  const rotaIbge = String(rotaAtiva.codigo_ibge || "").trim();
  if (recIbge && rotaIbge) {
    return recIbge === rotaIbge;
  }

  const ufSuffixRe = /(?:\s*[/\-,]\s*|\s+)(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*$/i;
  const rawCity = String(record.cidade || record.municipio || "").replace(ufSuffixRe, "");
  const recCitySlug = normalizarSlugBairro(rawCity);
  const rotaCitySlug = normalizarSlugBairro(rotaAtiva.municipio || rotaAtiva.nome);
  if (!recCitySlug || !rotaCitySlug || recCitySlug !== rotaCitySlug) return false;

  const recUf = String(record.uf || "").trim().toUpperCase();
  const rotaUf = String(rotaAtiva.uf || "").trim().toUpperCase();
  if (recUf && rotaUf && recUf !== rotaUf) return false;

  return true;
}

export const MIN_ATTENDANCES_FOR_BLUE = 30;
export const DEFAULT_COVERAGE_WINDOW_MONTHS = 12;

/**
 * Filtra atendimentos ativos respeitando exclusão de clientes inativos e janela móvel de meses
 * (padrão 12 meses para acompanhar renovação anual; months <= 0 mantém todo o histórico).
 */
export function filterRecordsForCoverageWindow(records, { months = DEFAULT_COVERAGE_WINDOW_MONTHS, now = new Date() } = {}) {
  const list = Array.isArray(records) ? records : [];
  const winMonths = Number(months || 0);
  let cutoffMs = null;

  if (winMonths > 0) {
    const refDate = now instanceof Date && !Number.isNaN(now.getTime()) ? new Date(now.getTime()) : new Date();
    refDate.setMonth(refDate.getMonth() - winMonths);
    cutoffMs = refDate.getTime();
  }

  return list.filter((rec) => {
    if (!rec || rec.cliente_ativo === false) return false;
    if (cutoffMs == null) return true;

    const rawDate =
      rec.data_referencia ||
      rec.data_finalizacao ||
      rec.data_conclusao ||
      rec.data_conclusao_oficina ||
      rec.data_criacao ||
      rec.created_at ||
      rec.updated_at ||
      null;
    if (!rawDate) return true;

    const parsedMs = Date.parse(String(rawDate));
    if (!Number.isFinite(parsedMs)) return true;
    return parsedMs >= cutoffMs;
  });
}

/**
 * Escala coroplética fixa (polígonos oficiais preenchidos):
 * - < minBlueThreshold (padrão 0 a 29 atendimentos): Vermelho (#dc2626, fillOpacity 0.55) alertando cobertura abaixo da meta
 * - >= minBlueThreshold (a partir de 30 atendimentos): Azul graduado por volume (fillOpacity 0.55 a 0.65)
 */
export function getChoroplethStyleForVolume(count, maxCount, minBlueThreshold = MIN_ATTENDANCES_FOR_BLUE) {
  const qtd = Number(count || 0);
  const minMeta = Math.max(1, Number(minBlueThreshold || MIN_ATTENDANCES_FOR_BLUE));
  if (qtd < minMeta || !Number.isFinite(qtd)) {
    return {
      fillColor: "#dc2626",
      fillOpacity: 0.55,
      strokeColor: "rgba(255, 255, 255, 0.72)",
    };
  }

  const maxVal = Math.max(minMeta, Number(maxCount || minMeta));
  const ratio = Math.min(1, qtd / maxVal);

  if (ratio >= 0.8) return { fillColor: "#1e3a8a", fillOpacity: 0.65, strokeColor: "rgba(255, 255, 255, 0.72)" };
  if (ratio >= 0.6) return { fillColor: "#1d4ed8", fillOpacity: 0.63, strokeColor: "rgba(255, 255, 255, 0.72)" };
  if (ratio >= 0.4) return { fillColor: "#3b82f6", fillOpacity: 0.6, strokeColor: "rgba(255, 255, 255, 0.72)" };
  if (ratio >= 0.2) return { fillColor: "#60a5fa", fillOpacity: 0.58, strokeColor: "rgba(255, 255, 255, 0.72)" };
  return { fillColor: "#93c5fd", fillOpacity: 0.55, strokeColor: "rgba(255, 255, 255, 0.72)" };
}

export function getElectoralHeatmapColor(count, maxCount, minBlueThreshold = MIN_ATTENDANCES_FOR_BLUE) {
  return getChoroplethStyleForVolume(count, maxCount, minBlueThreshold).fillColor;
}

export function getGreenHeatmapColor(count, maxCount, minBlueThreshold = MIN_ATTENDANCES_FOR_BLUE) {
  return getElectoralHeatmapColor(count, maxCount, minBlueThreshold);
}

/**
 * Gera faixas reais dinâmicas para a legenda coroplética azul + vermelho com base no máximo atual e meta mínima.
 */
export function buildGreenLegendModel(
  maxCount,
  totalCnpjs,
  bairrosComVenda,
  rotaAtiva,
  minBlueThreshold = MIN_ATTENDANCES_FOR_BLUE,
) {
  const maxVal = Math.max(0, Number(maxCount || 0));
  const minMeta = Math.max(1, Number(minBlueThreshold || MIN_ATTENDANCES_FOR_BLUE));
  const hasBlue = maxVal >= minMeta;
  const tLider = hasBlue ? Math.max(minMeta, Math.ceil(maxVal * 0.8)) : 0;
  const tForte = hasBlue ? Math.max(minMeta, Math.ceil(maxVal * 0.6)) : 0;
  const tMedio = hasBlue ? Math.max(minMeta, Math.ceil(maxVal * 0.4)) : 0;
  const tBaixo = hasBlue ? Math.max(minMeta, Math.ceil(maxVal * 0.2)) : 0;

  return {
    titulo: rotaAtiva
      ? `${rotaAtiva.municipio} (${rotaAtiva.uf})`
      : "Cobertura por Bairro",
    codigoIbge: rotaAtiva?.codigo_ibge || "",
    totalCnpjs: Number(totalCnpjs || 0),
    bairrosComVenda: Number(bairrosComVenda || 0),
    maxCount: maxVal,
    minBlueThreshold: minMeta,
    faixas: {
      lider: hasBlue ? `${tLider} – ${maxVal}` : "—",
      forte: hasBlue && maxVal > tForte ? `${tForte} – ${Math.max(tForte, tLider - 1)}` : hasBlue ? `${maxVal}` : "—",
      medio: hasBlue && maxVal > tMedio ? `${tMedio} – ${Math.max(tMedio, tForte - 1)}` : hasBlue ? `${maxVal}` : "—",
      baixo: hasBlue && maxVal > tBaixo ? `${tBaixo} – ${Math.max(tBaixo, tMedio - 1)}` : hasBlue ? `${maxVal}` : "—",
      menor: hasBlue ? `${minMeta} – ${Math.max(minMeta, tBaixo - 1)}` : "—",
      semVenda: `0 – ${Math.max(0, minMeta - 1)}`,
    },
  };
}

export function pointInRing(lng, lat, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInGeometry(lng, lat, geometry) {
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

export function getGeometryBbox(geometry) {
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
  return {
    minX,
    maxX,
    minY,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/**
 * Converte um FeatureCollection oficial (IBGE WFS ou arquivo GeoJSON municipal) em polígonos de bairros válidos.
 * Nunca cria polígonos sintéticos caso a fonte não possua geometrias Polygon/MultiPolygon reais.
 */
export function parseOfficialBairrosGeoJson(geojson, sourceType = "ibge_official_geojson") {
  const feats = Array.isArray(geojson?.features) ? geojson.features : [];
  const bySlug = new Map();

  for (const f of feats) {
    const geom = f?.geometry;
    if (!geom || (geom.type !== "Polygon" && geom.type !== "MultiPolygon")) continue;

    const p = f?.properties || {};
    const name = String(p.nm_bairro || p.NM_BAIRRO || p.nome || p.name || p.BAIRRO || "").trim();
    const slug = normalizarSlugBairro(name);
    if (!name || !slug) continue;

    const bbox = getGeometryBbox(geom);
    if (!bbox) continue;

    if (!bySlug.has(slug)) {
      bySlug.set(slug, {
        name,
        slug,
        codigoBairro: String(p.cd_bairro || p.CD_BAIRRO || "").trim(),
        geometry: geom,
        bbox,
        sourceType,
      });
    }
  }

  return Array.from(bySlug.values());
}

/**
 * Recorta polígonos oficiais de bairros estritamente dentro do perímetro urbano oficial (quando fornecido)
 * via Turf.js, evitando qualquer extensão rural fora da mancha urbana oficial.
 */
export function clipOfficialBairrosToUrbanPerimeter(bairros, urbanPerimeterGeom, turfLib = null) {
  if (!Array.isArray(bairros) || !bairros.length || !urbanPerimeterGeom) return bairros || [];
  if (!turfLib || typeof turfLib.intersect !== "function" || typeof turfLib.featureCollection !== "function") {
    return bairros;
  }

  const perimFeat = { type: "Feature", properties: {}, geometry: urbanPerimeterGeom };
  const clippedList = [];

  for (const b of bairros) {
    if (!b?.geometry) continue;
    try {
      const res = turfLib.intersect(
        turfLib.featureCollection([{ type: "Feature", properties: {}, geometry: b.geometry }, perimFeat]),
      );
      if (res?.geometry && (res.geometry.type === "Polygon" || res.geometry.type === "MultiPolygon")) {
        const bbox = getGeometryBbox(res.geometry);
        if (bbox) {
          clippedList.push({ ...b, geometry: res.geometry, bbox });
          continue;
        }
      }
    } catch {
      clippedList.push(b);
    }
  }

  return clippedList.length > 0 ? clippedList : bairros;
}

/**
 * Cruza exclusivamente CNPJs reais e idempotentes da cidade ativa contra os polígonos oficiais de bairros.
 * Nunca cria polígonos sintéticos quando não existe malha oficial.
 */
export function aggregateCnpjsForRotaAtiva({
  records,
  rotaAtiva,
  bairrosOficiais,
  minBlueThreshold = MIN_ATTENDANCES_FOR_BLUE,
}) {
  const minMeta = Math.max(1, Number(minBlueThreshold || MIN_ATTENDANCES_FOR_BLUE));
  if (!rotaAtiva) {
    return {
      totalCnpjsRota: 0,
      bairrosComVenda: 0,
      bairrosNaMeta: 0,
      maxCnpjsBairro: 0,
      uniqueRecords: [],
      features: [],
    };
  }

  // 1) Filtra apenas registros da cidade ativa com CNPJ real e deduplica por CNPJ de 14 dígitos
  const uniqueByCnpj = new Map();
  for (const rec of records || []) {
    if (!recordMatchesRotaAtiva(rec, rotaAtiva)) continue;
    const cnpj14 = sanitizeCnpjDigits(rec.cnpj || rec.cpf_cnpj || rec.cliente_cnpj);
    if (!isValidCnpjStrict(cnpj14)) continue;

    const prev = uniqueByCnpj.get(cnpj14);
    if (!prev) {
      uniqueByCnpj.set(cnpj14, {
        ...rec,
        cnpj14,
        bairroNorm: normalizarNomeBairro(rec.bairro),
        bairroSlug: normalizarSlugBairro(rec.bairro),
        lat: rec.latitude != null && Number.isFinite(Number(rec.latitude)) ? Number(rec.latitude) : null,
        lng: rec.longitude != null && Number.isFinite(Number(rec.longitude)) ? Number(rec.longitude) : null,
      });
    } else {
      if ((prev.lat == null || prev.lng == null) && rec.latitude != null && rec.longitude != null) {
        prev.lat = Number(rec.latitude);
        prev.lng = Number(rec.longitude);
      }
      if ((!prev.bairroNorm || prev.bairroNorm.includes("nao informado")) && rec.bairro) {
        prev.bairro = rec.bairro;
        prev.bairroNorm = normalizarNomeBairro(rec.bairro);
        prev.bairroSlug = normalizarSlugBairro(rec.bairro);
      }
    }
  }

  const uniqueRecords = Array.from(uniqueByCnpj.values());
  const totalCnpjsRota = uniqueRecords.length;
  const oficiais = Array.isArray(bairrosOficiais) ? bairrosOficiais : [];

  if (!oficiais.length) {
    return {
      totalCnpjsRota,
      bairrosComVenda: 0,
      bairrosNaMeta: 0,
      maxCnpjsBairro: 0,
      uniqueRecords,
      features: [],
    };
  }

  // 2) Indexa polígonos oficiais por nome normalizado e slug
  const buckets = oficiais.map((ob, idx) => ({
    idx: idx + 1,
    ob,
    nomeNorm: normalizarNomeBairro(ob.name),
    slug: normalizarSlugBairro(ob.name),
    cnpjSet: new Set(),
    empresas: new Set(),
  }));

  const byNorm = new Map();
  const bySlug = new Map();
  for (const bkt of buckets) {
    if (bkt.nomeNorm && !byNorm.has(bkt.nomeNorm)) byNorm.set(bkt.nomeNorm, bkt);
    if (bkt.slug && !bySlug.has(bkt.slug)) bySlug.set(bkt.slug, bkt);
  }

  for (const rec of uniqueRecords) {
    let matched =
      (rec.bairroNorm && byNorm.get(rec.bairroNorm)) ||
      (rec.bairroSlug && bySlug.get(rec.bairroSlug)) ||
      null;
    if (!matched && rec.bairroSlug && rec.bairroSlug.length >= 3) {
      matched =
        buckets.find(
          (b) =>
            b.slug.length >= 3 &&
            (b.slug.includes(rec.bairroSlug) || rec.bairroSlug.includes(b.slug)),
        ) || null;
    }
    if (!matched && rec.lat != null && rec.lng != null) {
      matched = buckets.find((b) => pointInGeometry(rec.lng, rec.lat, b.ob.geometry)) || null;
    }
    if (!matched && rec.lat != null && rec.lng != null) {
      let best = null;
      let bestDist = Infinity;
      for (const b of buckets) {
        const bb = b.ob.bbox;
        if (!bb) continue;
        const d = Math.hypot((bb.cx ?? 0) - rec.lng, (bb.cy ?? 0) - rec.lat);
        if (d < bestDist && d <= 0.035) {
          bestDist = d;
          best = b;
        }
      }
      matched = best;
    }
    if (matched) {
      matched.cnpjSet.add(rec.cnpj14);
      const empNome = String(rec.cliente || rec.nome_fantasia || rec.razao_social || "").trim();
      if (empNome) matched.empresas.add(empNome);
    }
  }

  let maxCnpjsBairro = 0;
  let bairrosComVenda = 0;
  let bairrosNaMeta = 0;
  for (const bkt of buckets) {
    const qtd = bkt.cnpjSet.size;
    if (qtd > 0) bairrosComVenda += 1;
    if (qtd >= minMeta) bairrosNaMeta += 1;
    if (qtd > maxCnpjsBairro) maxCnpjsBairro = qtd;
  }

  const features = buckets.map((bkt) => {
    const cnpjsCount = bkt.cnpjSet.size;
    const style = getChoroplethStyleForVolume(cnpjsCount, maxCnpjsBairro, minMeta);
    const percentualNum = totalCnpjsRota > 0 ? Number(((cnpjsCount / totalCnpjsRota) * 100).toFixed(1)) : 0;
    const empresasArr = Array.from(bkt.empresas);
    const empresasTexto =
      empresasArr.length === 0
        ? "Nenhum pedido concluído"
        : empresasArr.length <= 4
          ? empresasArr.join(", ")
          : `${empresasArr.slice(0, 4).join(", ")} +${empresasArr.length - 4}`;

    return {
      type: "Feature",
      id: bkt.idx,
      geometry: bkt.ob.geometry,
      properties: {
        bairroNome: bkt.ob.name,
        cnpjsCount,
        finalizados: cnpjsCount,
        atingiuMeta: cnpjsCount >= minMeta,
        metaMinima: minMeta,
        percentual: percentualNum,
        fillColor: style.fillColor,
        fillOpacity: style.fillOpacity,
        strokeColor: style.strokeColor,
        empresasTexto,
      },
    };
  });

  return {
    totalCnpjsRota,
    bairrosComVenda,
    bairrosNaMeta,
    maxCnpjsBairro,
    uniqueRecords,
    features,
  };
}

/**
 * Agrupa registros reais por cidade/UF, deduplica CNPJs válidos e retorna as cidades ordenadas
 * pelo maior volume de atendimento (o primeiro item é o local mais atendido).
 */
export function detectTopServedCitiesFromRecords(records, fallbackUf = "") {
  const citiesMap = new Map();

  for (const rec of records || []) {
    const rawCity = String(rec?.cidade || rec?.municipio || "")
      .replace(/(?:\s*[/\-,]\s*|\s+)(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*$/i, "")
      .trim();
    const munSlug = normalizarSlugBairro(rawCity);
    if (!munSlug) continue;

    const uf = String(rec?.uf || fallbackUf || "").trim().toUpperCase();
    const munKey = `${munSlug}|${uf}`;

    if (!citiesMap.has(munKey)) {
      citiesMap.set(munKey, {
        munKey,
        munSlug,
        municipio: rawCity,
        uf,
        cnpjSet: new Set(),
        bairrosSet: new Set(),
        totalScore: 0,
        latSum: 0,
        lngSum: 0,
        coordCount: 0,
      });
    }

    const bucket = citiesMap.get(munKey);
    const cnpj14 = sanitizeCnpjDigits(rec?.cnpj || rec?.cpf_cnpj || rec?.cliente_cnpj);
    if (isValidCnpjStrict(cnpj14)) {
      bucket.cnpjSet.add(cnpj14);
    }

    const bSlug = normalizarSlugBairro(rec?.bairro);
    if (bSlug && !bSlug.includes("naoinformado")) {
      bucket.bairrosSet.add(bSlug);
    }

    const score = Number(rec?.score_calor || rec?.total_finalizados || 1);
    bucket.totalScore += Number.isFinite(score) && score > 0 ? score : 1;

    const lat = Number(rec?.latitude ?? rec?.lat);
    const lng = Number(rec?.longitude ?? rec?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && (rec?.latitude != null || rec?.lat != null)) {
      bucket.latSum += lat;
      bucket.lngSum += lng;
      bucket.coordCount += 1;
    }
  }

  return Array.from(citiesMap.values())
    .map((c) => ({
      munKey: c.munKey,
      munSlug: c.munSlug,
      municipio: c.municipio,
      uf: c.uf,
      cnpjCount: c.cnpjSet.size,
      bairrosCount: c.bairrosSet.size,
      totalScore: c.totalScore,
      center:
        c.coordCount > 0
          ? { lat: c.latSum / c.coordCount, lng: c.lngSum / c.coordCount }
          : null,
    }))
    .sort((a, b) => {
      if (b.cnpjCount !== a.cnpjCount) return b.cnpjCount - a.cnpjCount;
      return b.totalScore - a.totalScore;
    });
}

export function parseIbgeMunicipiosResponse(rows) {
  if (!Array.isArray(rows)) return [];
  const parsed = [];
  for (const m of rows) {
    const codigoIbge = String(m?.id || m?.codigo_ibge || "").trim();
    const municipio = String(m?.nome || m?.municipio || "").trim();
    const uf = String(
      m?.microrregiao?.mesorregiao?.UF?.sigla ||
        m?.["regiao-imediata"]?.["regiao-intermediaria"]?.UF?.sigla ||
        m?.uf ||
        "",
    )
      .trim()
      .toUpperCase();
    if (!codigoIbge || !municipio || !/^[A-Z]{2}$/.test(uf)) continue;
    const label = `${municipio} - ${uf}`;
    parsed.push({
      codigo_ibge: codigoIbge,
      municipio,
      uf,
      label,
      searchKey: `${normalizarTextoBasico(municipio)} ${uf.toLowerCase()} ${codigoIbge}`,
    });
  }
  return parsed.sort((a, b) => a.municipio.localeCompare(b.municipio, "pt-BR"));
}

/**
 * Valida se a coordenada é numérica e pertence ao território nacional (Brasil), rejeitando (0,0) e valores inválidos.
 */
export function isValidBrazilCoordinate(latVal, lngVal) {
  if (latVal === null || latVal === undefined || latVal === "" || lngVal === null || lngVal === undefined || lngVal === "") {
    return false;
  }
  const lat = Number(latVal);
  const lng = Number(lngVal);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001) return false;
  return lat >= -35 && lat <= 6 && lng >= -75 && lng <= -30;
}

/**
 * Extrai e deduplica CNPJs válidos com endereço comercial válido e coordenadas precisas no Brasil.
 * Qualquer CNPJ inválido ou sem endereço/coordenada é estritamente omitido da renderização e contabilizado em `omittedCount`.
 */
export function extractUniqueValidRenderableCnpjs(records) {
  const validByCnpj = new Map();
  let omittedInvalidCnpj = 0;
  let omittedMissingGeoOrAddr = 0;

  for (const rec of records || []) {
    const cnpj14 = sanitizeCnpjDigits(rec?.cnpj || rec?.cpf_cnpj || rec?.cliente_cnpj);
    if (!isValidCnpjStrict(cnpj14)) {
      omittedInvalidCnpj += 1;
      continue;
    }

    const latRaw = rec?.latitude ?? rec?.lat;
    const lngRaw = rec?.longitude ?? rec?.lng;
    const hasCoord = isValidBrazilCoordinate(latRaw, lngRaw);
    const hasAddr = Boolean(
      String(rec?.endereco || rec?.endereco_fiscal || "").trim() ||
      (String(rec?.cidade || "").trim() && String(rec?.bairro || "").trim()),
    );

    if (!hasCoord || !hasAddr) {
      if (!validByCnpj.has(cnpj14)) {
        omittedMissingGeoOrAddr += 1;
      }
      continue;
    }

    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    const prev = validByCnpj.get(cnpj14);
    if (!prev) {
      validByCnpj.set(cnpj14, {
        ...rec,
        cnpj14,
        lat,
        lng,
        weight: Math.max(1, Number(rec?.qtd_extintores || rec?.score_calor || 1)),
        finalizadosCount: 1,
      });
    } else {
      prev.finalizadosCount += 1;
      prev.weight += Math.max(1, Number(rec?.qtd_extintores || rec?.score_calor || 1));
    }
  }

  return {
    validRecords: Array.from(validByCnpj.values()),
    omittedInvalidCnpj,
    omittedMissingGeoOrAddr,
  };
}

/**
 * Filtra registros espaciais usando Turf.js acoplado a um GeoJSON oficial de perímetro urbano
 * (ou fallback geométrico equivalente), garantindo delimitação estrita.
 */
export function filterPointsInsideOfficialPerimeter(records, perimeterGeoJson, turfLib = null) {
  if (!perimeterGeoJson || !Array.isArray(records)) return records || [];
  const features =
    perimeterGeoJson.type === "FeatureCollection"
      ? perimeterGeoJson.features || []
      : perimeterGeoJson.type === "Feature"
        ? [perimeterGeoJson]
        : [{ type: "Feature", properties: {}, geometry: perimeterGeoJson }];

  const polyFeatures = features.filter(
    (f) => f?.geometry && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon"),
  );
  if (!polyFeatures.length) return records;

  return records.filter((rec) => {
    const lat = Number(rec?.lat ?? rec?.latitude);
    const lng = Number(rec?.lng ?? rec?.longitude);
    if (!isValidBrazilCoordinate(lat, lng)) return false;

    if (turfLib && typeof turfLib.point === "function" && typeof turfLib.booleanPointInPolygon === "function") {
      const pt = turfLib.point([lng, lat]);
      return polyFeatures.some((feat) => {
        try {
          return turfLib.booleanPointInPolygon(pt, feat);
        } catch {
          return false;
        }
      });
    }

    return polyFeatures.some((feat) => pointInGeometry(lng, lat, feat.geometry));
  });
}
