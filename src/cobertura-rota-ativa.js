/**
 * Lógica pura e determinística para Cobertura de Vendas por Rota Ativa (IBGE),
 * normalização de bairros, deduplicação idempotente de CNPJs reais e escala verde.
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
  return normalizarTextoBasico(valor);
}

export function normalizarSlugBairro(valor) {
  return normalizarTextoBasico(valor).replace(/[^a-z0-9]/g, "");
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
 * Garante isolamento estrito entre rotas: só aceita registros pertencentes à cidade/IBGE ativa.
 */
export function recordMatchesRotaAtiva(record, rotaAtiva) {
  if (!record || !rotaAtiva) return false;

  const recIbge = String(record.municipio_ibge || record.codigo_ibge || "").trim();
  const rotaIbge = String(rotaAtiva.codigo_ibge || "").trim();
  if (recIbge && rotaIbge) {
    return recIbge === rotaIbge;
  }

  const ufSuffixRe = /(?:\s*[/\-]\s*|\s+)(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*$/i;
  const rawCity = String(record.cidade || record.municipio || "").replace(ufSuffixRe, "");
  const recCitySlug = normalizarSlugBairro(rawCity);
  const rotaCitySlug = normalizarSlugBairro(rotaAtiva.municipio || rotaAtiva.nome);
  if (!recCitySlug || !rotaCitySlug || recCitySlug !== rotaCitySlug) return false;

  const recUf = String(record.uf || "").trim().toUpperCase();
  const rotaUf = String(rotaAtiva.uf || "").trim().toUpperCase();
  if (recUf && rotaUf && recUf !== rotaUf) return false;

  return true;
}

/**
 * Escala coroplética fixa (polígonos preenchidos):
 * - 0 pedidos (não atendido): Vermelho destaque (#dc2626)
 * - > 0 pedidos (atendido):   Azul variando gradativamente de claro/translúcido até azul intenso/denso:
 *   - >= 80%: #1e3a8a (fillOpacity 0.82)
 *   - >= 60%: #1d4ed8 (fillOpacity 0.72)
 *   - >= 40%: #3b82f6 (fillOpacity 0.62)
 *   - >= 20%: #60a5fa (fillOpacity 0.52)
 *   - > 0%:   #93c5fd (fillOpacity 0.42)
 */
export function getChoroplethStyleForVolume(count, maxCount) {
  const qtd = Number(count || 0);
  if (qtd <= 0 || !Number.isFinite(qtd)) {
    return {
      fillColor: "#dc2626",
      fillOpacity: 0.4,
      strokeColor: "rgba(255, 255, 255, 0.35)",
    };
  }

  const maxVal = Math.max(1, Number(maxCount || 1));
  const ratio = Math.min(1, qtd / maxVal);

  if (ratio >= 0.8) return { fillColor: "#1e3a8a", fillOpacity: 0.72, strokeColor: "rgba(255, 255, 255, 0.35)" };
  if (ratio >= 0.6) return { fillColor: "#1d4ed8", fillOpacity: 0.62, strokeColor: "rgba(255, 255, 255, 0.35)" };
  if (ratio >= 0.4) return { fillColor: "#3b82f6", fillOpacity: 0.52, strokeColor: "rgba(255, 255, 255, 0.35)" };
  if (ratio >= 0.2) return { fillColor: "#60a5fa", fillOpacity: 0.44, strokeColor: "rgba(255, 255, 255, 0.35)" };
  return { fillColor: "#93c5fd", fillOpacity: 0.36, strokeColor: "rgba(255, 255, 255, 0.35)" };
}

export function getElectoralHeatmapColor(count, maxCount) {
  return getChoroplethStyleForVolume(count, maxCount).fillColor;
}

export function getGreenHeatmapColor(count, maxCount) {
  return getElectoralHeatmapColor(count, maxCount);
}

/**
 * Gera faixas reais dinâmicas para a legenda coroplética azul + vermelho com base no máximo atual.
 */
export function buildGreenLegendModel(maxCount, totalCnpjs, bairrosComVenda, rotaAtiva) {
  const maxVal = Math.max(0, Number(maxCount || 0));
  const tLider = maxVal > 0 ? Math.max(1, Math.ceil(maxVal * 0.8)) : 0;
  const tForte = maxVal > 0 ? Math.max(1, Math.ceil(maxVal * 0.6)) : 0;
  const tMedio = maxVal > 0 ? Math.max(1, Math.ceil(maxVal * 0.4)) : 0;
  const tBaixo = maxVal > 0 ? Math.max(1, Math.ceil(maxVal * 0.2)) : 0;

  return {
    titulo: rotaAtiva
      ? `${rotaAtiva.municipio} (${rotaAtiva.uf})`
      : "Cobertura por Bairro",
    codigoIbge: rotaAtiva?.codigo_ibge || "",
    totalCnpjs: Number(totalCnpjs || 0),
    bairrosComVenda: Number(bairrosComVenda || 0),
    maxCount: maxVal,
    faixas: {
      lider: maxVal > 0 ? `${tLider} – ${maxVal}` : "—",
      forte: maxVal > tForte ? `${tForte} – ${Math.max(tForte, tLider - 1)}` : maxVal > 0 ? `${maxVal}` : "—",
      medio: maxVal > tMedio ? `${tMedio} – ${Math.max(tMedio, tForte - 1)}` : maxVal > 0 ? `${maxVal}` : "—",
      baixo: maxVal > tBaixo ? `${tBaixo} – ${Math.max(tBaixo, tMedio - 1)}` : maxVal > 0 ? `${maxVal}` : "—",
      menor: maxVal > 0 ? `1 – ${Math.max(1, tBaixo - 1)}` : "—",
      semVenda: "0",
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

/**
 * Cruza exclusivamente CNPJs reais e idempotentes da rota ativa contra a malha oficial de bairros.
 * Nunca cria polígonos sintéticos quando não existe malha oficial.
 */
export function aggregateCnpjsForRotaAtiva({ records, rotaAtiva, bairrosOficiais }) {
  if (!rotaAtiva) {
    return {
      totalCnpjsRota: 0,
      bairrosComVenda: 0,
      maxCnpjsBairro: 0,
      uniqueRecords: [],
      features: [],
    };
  }

  // 1) Filtra apenas registros da rota ativa com CNPJ real e deduplica por CNPJ de 14 dígitos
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
      // Enriquece coordenadas/bairro caso um registro posterior do mesmo CNPJ traga mais detalhe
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
    if (!matched && rec.bairroSlug && rec.bairroSlug.length >= 4) {
      matched =
        buckets.find(
          (b) =>
            b.slug.length >= 4 &&
            (b.slug.includes(rec.bairroSlug) || rec.bairroSlug.includes(b.slug)),
        ) || null;
    }
    if (!matched && rec.lat != null && rec.lng != null) {
      matched = buckets.find((b) => pointInGeometry(rec.lng, rec.lat, b.ob.geometry)) || null;
    }
    if (!matched && rec.lat != null && rec.lng != null) {
      // Fallback próximo caso coordenada esteja na borda de um polígono urbano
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
  for (const bkt of buckets) {
    const qtd = bkt.cnpjSet.size;
    if (qtd > 0) bairrosComVenda += 1;
    if (qtd > maxCnpjsBairro) maxCnpjsBairro = qtd;
  }

  const features = buckets.map((bkt) => {
    const cnpjsCount = bkt.cnpjSet.size;
    const style = getChoroplethStyleForVolume(cnpjsCount, maxCnpjsBairro);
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
    maxCnpjsBairro,
    uniqueRecords,
    features,
  };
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

function clipRingLinearHalfPlane(ring, a, b, c) {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const open =
    ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring.slice();
  if (open.length < 3) return [];

  // Fast-path: evita alocações se todo o polígono já estiver dentro ou fora do semiplano
  let allIn = true;
  let allOut = true;
  for (let i = 0; i < open.length; i += 1) {
    const val = a * open[i][0] + b * open[i][1] - c;
    if (val > 1e-11) allIn = false;
    else allOut = false;
    if (!allIn && !allOut) break;
  }
  if (allOut) return [];
  if (allIn) return ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring : [...open, [open[0][0], open[0][1]]];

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

function buildUrbanEnvelopeFromNodes(nodes) {
  if (!Array.isArray(nodes) || !nodes.length) return null;
  const rKm = nodes.length <= 3 ? 1.2 : nodes.length <= 7 ? 0.72 : 0.48;
  const cloud = [];
  for (const s of nodes) {
    const latDeg = rKm / 111.32;
    const cosLat = Math.max(0.25, Math.cos((s.lat * Math.PI) / 180));
    const lngDeg = rKm / (111.32 * cosLat);
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      cloud.push([s.lng + Math.cos(a) * lngDeg, s.lat + Math.sin(a) * latDeg]);
    }
  }
  const hull = computeConvexHull(cloud);
  return hull.length >= 4 ? { type: "Polygon", coordinates: [hull] } : null;
}

function clipSingleRingVoronoi(baseRing, site, allSites, useRadialLimit) {
  let ring = baseRing;
  if (!ring || ring.length < 4) return null;

  if (useRadialLimit) {
    // Limita o alcance radial apenas quando não há contorno urbano côncavo da malha viária
    const maxKm = allSites.length >= 12 ? 1.65 : 2.3;
    const latDeg = maxKm / 111.32;
    const cosLat = Math.max(0.25, Math.cos((site.lat * Math.PI) / 180));
    const lngDeg = maxKm / (111.32 * cosLat);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const nx = Math.cos(a) / lngDeg;
      const ny = Math.sin(a) / latDeg;
      const c = nx * site.lng + ny * site.lat + 1.0;
      ring = clipRingLinearHalfPlane(ring, nx, ny, c);
      if (ring.length < 4) return null;
    }
  }

  for (const other of allSites) {
    if (other === site) continue;
    const dx = other.lng - site.lng;
    const dy = other.lat - site.lat;
    if (Math.hypot(dx, dy) < 1e-7) continue;
    const c = (other.lng * other.lng + other.lat * other.lat - (site.lng * site.lng + site.lat * site.lat)) / 2;
    ring = clipRingLinearHalfPlane(ring, dx, dy, c);
    if (ring.length < 4) return null;
  }
  return ring.length >= 4 ? ring : null;
}

function buildVoronoiCellFromSites(envelopeGeom, site, allSites, useRadialLimit = true) {
  if (!envelopeGeom?.coordinates || !site) return null;
  const baseRings =
    envelopeGeom.type === "MultiPolygon"
      ? envelopeGeom.coordinates.map((poly) => poly?.[0]).filter((r) => Array.isArray(r) && r.length >= 4)
      : envelopeGeom.type === "Polygon"
        ? [envelopeGeom.coordinates[0]].filter((r) => Array.isArray(r) && r.length >= 4)
        : [];
  if (!baseRings.length) return null;

  const clippedPolys = [];
  for (const baseRing of baseRings) {
    const clipped = clipSingleRingVoronoi(baseRing, site, allSites, useRadialLimit);
    if (clipped && clipped.length >= 4) {
      clippedPolys.push([clipped]);
    }
  }
  if (!clippedPolys.length) return null;
  return clippedPolys.length === 1
    ? { type: "Polygon", coordinates: clippedPolys[0] }
    : { type: "MultiPolygon", coordinates: clippedPolys };
}

function chaikinSmoothClosedRing(ring, passes = 2) {
  let pts =
    ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1)
      : ring.slice();
  if (pts.length < 3) return ring;

  for (let p = 0; p < passes; p += 1) {
    const next = [];
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
      next.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    pts = next;
  }
  return [...pts, [pts[0][0], pts[0][1]]];
}

/**
 * Constrói o contorno côncavo natural do perímetro urbano usando Turf.js (concave hull) quando disponível,
 * ou envelope polar angular contínuo (72 setores) sem degraus quadriculados/retangulares.
 */
export function buildConcaveUrbanContourFromPoints(points, turfLib = null) {
  const valid = (points || []).filter(
    (p) => Number.isFinite(Number(p?.lat)) && Number.isFinite(Number(p?.lng)),
  );
  if (valid.length < 12) return null;

  // Remove outliers rurais distantes do centro urbano
  const lngs = valid.map((p) => Number(p.lng)).sort((a, b) => a - b);
  const lats = valid.map((p) => Number(p.lat)).sort((a, b) => a - b);
  const medLng = lngs[Math.floor(lngs.length / 2)];
  const medLat = lats[Math.floor(lats.length / 2)];
  const maxUrbanRadiusDeg = valid.length >= 2500 ? 0.14 : 0.095;
  let pts = valid
    .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) }))
    .filter((p) => Math.hypot(p.lng - medLng, p.lat - medLat) <= maxUrbanRadiusDeg);
  if (pts.length < 10) pts = valid.map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) }));

  // 1) Se Turf.js estiver carregado, calcula hull côncavo natural diretamente dos vértices reais (zero degraus de grade)
  if (
    turfLib &&
    typeof turfLib.point === "function" &&
    typeof turfLib.featureCollection === "function" &&
    typeof turfLib.concave === "function"
  ) {
    try {
      const samplePts =
        pts.length > 900
          ? pts.filter((_, idx) => idx % Math.ceil(pts.length / 900) === 0)
          : pts;
      const fc = turfLib.featureCollection(samplePts.map((p) => turfLib.point([p.lng, p.lat])));
      for (const maxEdgeKm of [2.0, 3.0, 4.2]) {
        const hull = turfLib.concave(fc, { maxEdge: maxEdgeKm, units: "kilometers" });
        if (hull?.geometry && (hull.geometry.type === "Polygon" || hull.geometry.type === "MultiPolygon")) {
          if (hull.geometry.type === "Polygon") {
            return hull.geometry;
          }
          const largest = hull.geometry.coordinates
            .slice()
            .sort((a, b) => (b?.[0]?.length || 0) - (a?.[0]?.length || 0))[0];
          if (largest?.[0]?.length >= 4) {
            return { type: "Polygon", coordinates: largest };
          }
        }
      }
    } catch {
      // segue para o envelope polar sem degraus
    }
  }

  // 2) Fallback geométrico puro: envelope polar côncavo por setores angulares (traçado diagonal contínuo sem degraus)
  const sectorsCount = 60;
  const maxDistPerSector = new Float64Array(sectorsCount);
  const sectorPt = new Array(sectorsCount).fill(null);

  for (const p of pts) {
    const dx = p.lng - medLng;
    const dy = p.lat - medLat;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) continue;
    let ang = Math.atan2(dy, dx);
    if (ang < 0) ang += Math.PI * 2;
    const idx = Math.min(sectorsCount - 1, Math.floor((ang / (Math.PI * 2)) * sectorsCount));
    if (dist > maxDistPerSector[idx]) {
      maxDistPerSector[idx] = dist;
      sectorPt[idx] = { lat: p.lat, lng: p.lng, dist };
    }
  }

  // Preenche setores sem ponto interpolando radialmente apenas entre vizinhos válidos adjacentes
  const radii = new Float64Array(sectorsCount);
  for (let i = 0; i < sectorsCount; i += 1) {
    if (maxDistPerSector[i] > 0) {
      radii[i] = maxDistPerSector[i];
      continue;
    }
    let prevDist = 0;
    let nextDist = 0;
    for (let step = 1; step < sectorsCount; step += 1) {
      const pIdx = (i - step + sectorsCount) % sectorsCount;
      if (!prevDist && maxDistPerSector[pIdx] > 0) prevDist = maxDistPerSector[pIdx];
      const nIdx = (i + step) % sectorsCount;
      if (!nextDist && maxDistPerSector[nIdx] > 0) nextDist = maxDistPerSector[nIdx];
      if (prevDist && nextDist) break;
    }
    radii[i] = Math.max(0.004, ((prevDist || nextDist || 0.01) + (nextDist || prevDist || 0.01)) * 0.48);
  }

  // Garante margem externa mínima (0.0022°) para que os sites urbanos internos nunca fiquem exatamente sobre a linha de corte
  const padDeg = 0.0022;
  const rawRing = [];
  for (let i = 0; i < sectorsCount; i += 1) {
    const a = ((i + 0.5) / sectorsCount) * Math.PI * 2;
    const sp = sectorPt[i];
    if (sp && sp.dist >= radii[i] - 1e-6) {
      const scale = (sp.dist + padDeg) / sp.dist;
      rawRing.push([medLng + (sp.lng - medLng) * scale, medLat + (sp.lat - medLat) * scale]);
    } else {
      const r = radii[i] + padDeg;
      rawRing.push([medLng + Math.cos(a) * r, medLat + Math.sin(a) * r]);
    }
  }
  if (rawRing.length < 4) return null;
  rawRing.push([rawRing[0][0], rawRing[0][1]]);

  const smooth = chaikinSmoothClosedRing(rawRing, 1);
  if (smooth.length < 4) return null;
  return { type: "Polygon", coordinates: [smooth] };
}

/**
 * Amostra pontos da borda e do interior de um anel fechado (ex.: polígono oficial de bairro/landuse do OSM)
 * para compor o contorno do perímetro urbano fiel aos limites reais da cidade.
 */
export function sampleUrbanPointsFromRing(ring, stepDeg = 0.0022) {
  if (!Array.isArray(ring) || ring.length < 4) return [];
  const pts = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < ring.length - 1; i += 1) {
    const a = ring[i];
    const b = ring[i + 1];
    if (!Array.isArray(a) || !Array.isArray(b)) continue;
    const ax = Number(a[0]);
    const ay = Number(a[1]);
    const bx = Number(b[0]);
    const by = Number(b[1]);
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) continue;
    if (ax < minX) minX = ax;
    if (ax > maxX) maxX = ax;
    if (ay < minY) minY = ay;
    if (ay > maxY) maxY = ay;

    pts.push({ lat: ay, lng: ax });
    const dist = Math.hypot(bx - ax, by - ay);
    if (dist > stepDeg) {
      const steps = Math.min(25, Math.ceil(dist / stepDeg));
      for (let s = 1; s < steps; s += 1) {
        const t = s / steps;
        pts.push({ lat: ay + (by - ay) * t, lng: ax + (bx - ax) * t });
      }
    }
  }

  if (Number.isFinite(minX) && maxX - minX > stepDeg * 0.8 && maxY - minY > stepDeg * 0.8) {
    const scanStep = Math.max(stepDeg, Math.max(maxX - minX, maxY - minY) / 14);
    for (let lat = minY + scanStep * 0.5; lat < maxY; lat += scanStep) {
      for (let lng = minX + scanStep * 0.5; lng < maxX; lng += scanStep) {
        if (pointInRing(lng, lat, ring)) {
          pts.push({ lat, lng });
        }
      }
    }
  }
  return pts;
}

/**
 * Gera um perímetro urbano compacto quando não há resposta do Overpass/OSM.
 */
export function buildUrbanFallbackPolygon(centerLat, centerLng, radiusDeg = 0.040) {
  const lat = Number(centerLat);
  const lng = Number(centerLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const cosLat = Math.max(0.45, Math.cos((lat * Math.PI) / 180));
  const rx = radiusDeg / cosLat;
  const ry = radiusDeg;
  const ring = [];
  const sides = 24;
  for (let i = 0; i < sides; i += 1) {
    const a = (i / sides) * Math.PI * 2;
    const wobble = 1 + 0.08 * Math.sin(a * 3) + 0.05 * Math.cos(a * 5);
    ring.push([lng + Math.cos(a) * rx * wobble, lat + Math.sin(a) * ry * wobble]);
  }
  ring.push([ring[0][0], ring[0][1]]);
  return { type: "Polygon", coordinates: [ring] };
}

/**
 * Gera células urbanas de bairros (Voronoi) exclusivamente a partir de pontos oficiais
 * (`node["place"~"suburb|neighbourhood|quarter"]`) cadastrados no OpenStreetMap dentro do município,
 * recortadas estritamente pelo contorno côncavo da cidade quando disponível.
 */
export function buildUrbanBairroCellsFromOsmNodes(nodes, urbanContourGeometry = null, turfLib = null) {
  if (!Array.isArray(nodes) || nodes.length < 2) return [];

  // Filtra apenas nós urbanos próximos à mancha principal da cidade (remove distritos rurais distantes)
  let urbanNodes = nodes.slice();
  if (urbanNodes.length >= 5) {
    const lngs = urbanNodes.map((n) => n.lng).sort((a, b) => a - b);
    const lats = urbanNodes.map((n) => n.lat).sort((a, b) => a - b);
    const medLng = lngs[Math.floor(lngs.length / 2)];
    const medLat = lats[Math.floor(lats.length / 2)];
    const core = urbanNodes.filter((n) => Math.hypot(n.lng - medLng, n.lat - medLat) <= 0.16);
    if (core.length >= 4) {
      urbanNodes = core;
    }
  }

  // Deduplica por slug e evita coordenadas exatamente sobrepostas
  const deduped = [];
  const seenSlugs = new Set();
  for (const n of urbanNodes) {
    const slug = normalizarSlugBairro(n.name);
    if (!slug || seenSlugs.has(slug)) continue;
    if (!Number.isFinite(n.lat) || !Number.isFinite(n.lng)) continue;
    seenSlugs.add(slug);

    let lat = Number(n.lat);
    let lng = Number(n.lng);
    if (deduped.some((d) => Math.hypot(d.lng - lng, d.lat - lat) < 0.0008)) {
      const angle = deduped.length * 2.39996;
      lat += Math.sin(angle) * 0.0014;
      lng += Math.cos(angle) * 0.0014;
    }
    deduped.push({ name: n.name, slug, lat, lng });
  }

  if (deduped.length < 2) return [];
  const hasContour = Boolean(
    (urbanContourGeometry?.type === "Polygon" && urbanContourGeometry?.coordinates?.[0]?.length >= 4) ||
    (urbanContourGeometry?.type === "MultiPolygon" && urbanContourGeometry?.coordinates?.length >= 1),
  );
  const envelope = hasContour ? urbanContourGeometry : buildUrbanEnvelopeFromNodes(deduped);
  if (!envelope) return [];

  const envelopeHasHolesOrMulti =
    envelope.type === "MultiPolygon" ||
    (envelope.type === "Polygon" && Array.isArray(envelope.coordinates) && envelope.coordinates.length > 1);
  const canTurfIntersect = Boolean(
    envelopeHasHolesOrMulti &&
    turfLib &&
    typeof turfLib.intersect === "function" &&
    typeof turfLib.featureCollection === "function",
  );
  const maskFeature = canTurfIntersect
    ? { type: "Feature", properties: {}, geometry: envelope }
    : null;

  const cells = [];
  for (const site of deduped) {
    let geom = buildVoronoiCellFromSites(envelope, site, deduped, !hasContour);
    if (!geom) continue;
    if (canTurfIntersect && maskFeature) {
      try {
        const clipped = turfLib.intersect(
          turfLib.featureCollection([{ type: "Feature", properties: {}, geometry: geom }, maskFeature]),
        );
        if (clipped?.geometry && (clipped.geometry.type === "Polygon" || clipped.geometry.type === "MultiPolygon")) {
          geom = clipped.geometry;
        } else {
          continue;
        }
      } catch {
        // mantém recorte linear do anel externo em caso de erro topológico
      }
    }
    const bbox = getGeometryBbox(geom);
    if (!bbox) continue;
    cells.push({
      name: site.name,
      slug: site.slug,
      geometry: geom,
      bbox,
      sourceType: "osm_nodes_voronoi",
    });
  }
  return cells;
}

/**
 * Remove polígonos de vegetação, matas, parques, lagos, rios, áreas rurais e aeroportos de uma máscara
 * ou lista de células usando Turf.js, garantindo que nunca se pinte área verde/mato no mapa.
 */
export function subtractVegetationFromGeometry(baseGeom, vegetationPolys, turfLib = null, streetPoints = []) {
  if (!baseGeom || !Array.isArray(vegetationPolys) || !vegetationPolys.length) return baseGeom;
  if (!turfLib || typeof turfLib.difference !== "function" || typeof turfLib.featureCollection !== "function") {
    return baseGeom;
  }

  const baseBb = getGeometryBbox(baseGeom);
  if (!baseBb) return baseGeom;

  const hasStreetCheck = Array.isArray(streetPoints) && streetPoints.length > 0;
  const relevantVeg = [];
  for (const vp of vegetationPolys) {
    const vBb = getGeometryBbox(vp);
    if (!vBb) continue;
    if (
      vBb.maxX < baseBb.minX ||
      vBb.minX > baseBb.maxX ||
      vBb.maxY < baseBb.minY ||
      vBb.minY > baseBb.maxY
    ) {
      continue;
    }
    // Ignora polígonos minúsculos (< ~65m) para manter performance instantânea sem ruído
    if (vBb.maxX - vBb.minX < 0.0006 && vBb.maxY - vBb.minY < 0.0006) continue;

    // Nunca remove áreas onde já existem ruas reais da cidade (garante cobertura de todos os bairros)
    if (hasStreetCheck) {
      let streetsInside = 0;
      for (const sp of streetPoints) {
        if (sp.lng < vBb.minX || sp.lng > vBb.maxX || sp.lat < vBb.minY || sp.lat > vBb.maxY) continue;
        if (pointInGeometry(sp.lng, sp.lat, vp)) {
          streetsInside += 1;
          if (streetsInside >= 2) break;
        }
      }
      if (streetsInside >= 2) continue;
    }
    relevantVeg.push(vp);
  }
  if (!relevantVeg.length) return baseGeom;

  let currentFeat = { type: "Feature", properties: {}, geometry: baseGeom };
  const chunkSize = 20;
  for (let i = 0; i < relevantVeg.length; i += chunkSize) {
    const batch = relevantVeg.slice(i, i + chunkSize).map((g) => ({
      type: "Feature",
      properties: {},
      geometry: g,
    }));
    try {
      const diff = turfLib.difference(turfLib.featureCollection([currentFeat, ...batch]));
      if (diff?.geometry && (diff.geometry.type === "Polygon" || diff.geometry.type === "MultiPolygon")) {
        currentFeat = diff;
      }
    } catch {
      // fallback unitário se alguma geometria OSM individual for degenerada
      for (const single of batch) {
        try {
          const diffOne = turfLib.difference(turfLib.featureCollection([currentFeat, single]));
          if (diffOne?.geometry && (diffOne.geometry.type === "Polygon" || diffOne.geometry.type === "MultiPolygon")) {
            currentFeat = diffOne;
          }
        } catch {
          // ignora polígono inválido do OSM
        }
      }
    }
  }
  return currentFeat.geometry;
}

/**
 * Constrói uma máscara estritamente urbana cobrindo todo o arruamento e loteamentos da cidade
 * (incluindo núcleos periféricos após rodovias/córregos), excluindo apenas matas/lagos/aeroportos sem ruas.
 */
export function buildUrbanMaskWithoutVegetation({
  landusePolys = [],
  streetPoints = [],
  sites = [],
  vegetationPolys = [],
  fallbackContour = null,
  turfLib = null,
} = {}) {
  const urbanPts = [...(streetPoints || [])];
  for (const s of sites || []) {
    if (Number.isFinite(Number(s?.lat)) && Number.isFinite(Number(s?.lng))) {
      urbanPts.push({ lat: Number(s.lat), lng: Number(s.lng) });
    }
  }
  for (const lp of landusePolys || []) {
    if (lp?.type === "Polygon" && Array.isArray(lp.coordinates?.[0])) {
      urbanPts.push(...sampleUrbanPointsFromRing(lp.coordinates[0], 0.0025));
    }
  }

  let baseContour = null;
  if (
    urbanPts.length >= 25 &&
    turfLib &&
    typeof turfLib.point === "function" &&
    typeof turfLib.featureCollection === "function" &&
    typeof turfLib.concave === "function"
  ) {
    try {
      const samplePts =
        urbanPts.length > 2600
          ? urbanPts.filter((_, idx) => idx % Math.ceil(urbanPts.length / 2600) === 0)
          : urbanPts;
      const fc = turfLib.featureCollection(samplePts.map((p) => turfLib.point([p.lng, p.lat])));
      for (const maxEdgeKm of [1.15, 1.55, 2.1, 2.9]) {
        const hull = turfLib.concave(fc, { maxEdge: maxEdgeKm, units: "kilometers" });
        if (hull?.geometry && (hull.geometry.type === "Polygon" || hull.geometry.type === "MultiPolygon")) {
          baseContour = hull.geometry;
          break;
        }
      }

      // Garante que loteamentos periféricos separados por rodovias/rios nunca fiquem fora da pintura
      if (baseContour && typeof turfLib.union === "function") {
        const outsidePts = samplePts.filter((p) => !pointInGeometry(p.lng, p.lat, baseContour));
        if (outsidePts.length >= 4) {
          const buckets = new Map();
          for (const op of outsidePts) {
            const gx = Math.round(op.lng / 0.014);
            const gy = Math.round(op.lat / 0.014);
            const key = `${gx}:${gy}`;
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(op);
          }
          const extraPolys = [];
          for (const grp of buckets.values()) {
            if (grp.length < 3) continue;
            const ringPts = grp.map((p) => [p.lng, p.lat]);
            const hullPts = computeConvexHull(ringPts);
            if (hullPts.length >= 4) {
              extraPolys.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [hullPts] } });
            }
          }
          if (extraPolys.length > 0) {
            try {
              const merged = turfLib.union(
                turfLib.featureCollection([{ type: "Feature", properties: {}, geometry: baseContour }, ...extraPolys]),
              );
              if (merged?.geometry && (merged.geometry.type === "Polygon" || merged.geometry.type === "MultiPolygon")) {
                baseContour = merged.geometry;
              }
            } catch {
              // mantém baseContour
            }
          }
        }
      }
    } catch {
      baseContour = null;
    }
  }

  if (fallbackContour && baseContour && turfLib && typeof turfLib.union === "function") {
    try {
      const mergedFallback = turfLib.union(
        turfLib.featureCollection([
          { type: "Feature", properties: {}, geometry: baseContour },
          { type: "Feature", properties: {}, geometry: fallbackContour },
        ]),
      );
      if (mergedFallback?.geometry && (mergedFallback.geometry.type === "Polygon" || mergedFallback.geometry.type === "MultiPolygon")) {
        baseContour = mergedFallback.geometry;
      }
    } catch {
      // mantém baseContour
    }
  }

  if (!baseContour) baseContour = fallbackContour;
  if (!baseContour) return null;

  return subtractVegetationFromGeometry(baseContour, vegetationPolys, turfLib, urbanPts);
}

export function subtractVegetationFromCells(cells, vegetationPolys, turfLib = null, streetPoints = []) {
  if (!Array.isArray(cells) || !cells.length || !Array.isArray(vegetationPolys) || !vegetationPolys.length) {
    return cells || [];
  }
  if (!turfLib || typeof turfLib.difference !== "function") return cells;

  const out = [];
  for (const cell of cells) {
    const geom = subtractVegetationFromGeometry(cell.geometry, vegetationPolys, turfLib, streetPoints);
    if (!geom) continue;
    const bbox = getGeometryBbox(geom);
    if (!bbox) continue;
    out.push({ ...cell, geometry: geom, bbox });
  }
  return out.length > 0 ? out : cells;
}

/**
 * Recorta os polígonos reais de uso do solo urbano (landuse residencial/comercial/industrial/universidades
 * vindos do OpenStreetMap) pela divisão de bairros, para que as cores sigam o contorno exato da cidade
 * sem nunca transbordar para áreas rurais ou vazios fora das ruas.
 */
export function buildLanduseClippedBairrosFromOsm({ landusePolys, sites }) {
  if (!Array.isArray(landusePolys) || landusePolys.length < 3) return [];
  if (!Array.isArray(sites) || !sites.length) return [];

  // Deduplica sites urbanos próximos ao núcleo da cidade
  let urbanSites = sites.slice();
  if (urbanSites.length >= 5) {
    const lngs = urbanSites.map((s) => s.lng).sort((a, b) => a - b);
    const lats = urbanSites.map((s) => s.lat).sort((a, b) => a - b);
    const medLng = lngs[Math.floor(lngs.length / 2)];
    const medLat = lats[Math.floor(lats.length / 2)];
    const core = urbanSites.filter((s) => Math.hypot(s.lng - medLng, s.lat - medLat) <= 0.16);
    if (core.length >= 3) urbanSites = core;
  }

  const dedupedSites = [];
  const seenSlugs = new Set();
  for (const s of urbanSites) {
    const slug = normalizarSlugBairro(s.name);
    if (!slug || seenSlugs.has(slug)) continue;
    if (!Number.isFinite(Number(s.lat)) || !Number.isFinite(Number(s.lng))) continue;
    seenSlugs.add(slug);

    let lat = Number(s.lat);
    let lng = Number(s.lng);
    if (dedupedSites.some((d) => Math.hypot(d.lng - lng, d.lat - lat) < 0.0008)) {
      const angle = dedupedSites.length * 2.39996;
      lat += Math.sin(angle) * 0.0014;
      lng += Math.cos(angle) * 0.0014;
    }
    dedupedSites.push({ name: s.name, slug, lat, lng });
  }
  if (!dedupedSites.length) return [];

  // Extrai anéis exteriores válidos de polígonos urbanos dentro do perímetro dos sites
  let sMinX = Infinity;
  let sMaxX = -Infinity;
  let sMinY = Infinity;
  let sMaxY = -Infinity;
  for (const s of dedupedSites) {
    if (s.lng < sMinX) sMinX = s.lng;
    if (s.lng > sMaxX) sMaxX = s.lng;
    if (s.lat < sMinY) sMinY = s.lat;
    if (s.lat > sMaxY) sMaxY = s.lat;
  }
  const margin = 0.032;

  const landuseRings = [];
  for (const geom of landusePolys) {
    if (!geom?.coordinates) continue;
    const rings =
      geom.type === "Polygon"
        ? [geom.coordinates[0]]
        : geom.type === "MultiPolygon"
          ? geom.coordinates.map((p) => p[0])
          : [];
    for (const r of rings) {
      if (!Array.isArray(r) || r.length < 4) continue;
      let rMinX = Infinity;
      let rMaxX = -Infinity;
      let rMinY = Infinity;
      let rMaxY = -Infinity;
      for (const pt of r) {
        if (pt[0] < rMinX) rMinX = pt[0];
        if (pt[0] > rMaxX) rMaxX = pt[0];
        if (pt[1] < rMinY) rMinY = pt[1];
        if (pt[1] > rMaxY) rMaxY = pt[1];
      }
      // Ignora blocos fora do envelope urbano ou polígonos rurais gigantes
      if (rMaxX - rMinX > 0.22 || rMaxY - rMinY > 0.22) continue;
      if (rMaxX < sMinX - margin || rMinX > sMaxX + margin || rMaxY < sMinY - margin || rMinY > sMaxY + margin) {
        continue;
      }
      landuseRings.push(r);
    }
  }

  if (landuseRings.length < 3) return [];

  const result = [];
  for (const site of dedupedSites) {
    const coordsForSite = [];
    for (const baseRing of landuseRings) {
      let clipped = baseRing;
      for (const other of dedupedSites) {
        if (other === site) continue;
        const dx = other.lng - site.lng;
        const dy = other.lat - site.lat;
        if (Math.hypot(dx, dy) < 1e-7) continue;
        const c = (other.lng * other.lng + other.lat * other.lat - (site.lng * site.lng + site.lat * site.lat)) / 2;
        clipped = clipRingLinearHalfPlane(clipped, dx, dy, c);
        if (clipped.length < 4) break;
      }
      if (clipped.length >= 4) {
        coordsForSite.push([clipped]);
      }
    }

    if (coordsForSite.length > 0) {
      const geometry =
        coordsForSite.length === 1
          ? { type: "Polygon", coordinates: coordsForSite[0] }
          : { type: "MultiPolygon", coordinates: coordsForSite };
      const bbox = getGeometryBbox(geometry);
      if (bbox) {
        result.push({
          name: site.name,
          slug: site.slug,
          geometry,
          bbox,
          sourceType: "osm_landuse_voronoi",
        });
      }
    }
  }

  return result;
}

/**
 * Agrupa registros reais por cidade/UF, deduplica CNPJs válidos e retorna as cidades ordenadas
 * pelo maior volume de atendimento (o primeiro item é o local mais atendido).
 */
export function detectTopServedCitiesFromRecords(records, fallbackUf = "") {
  const citiesMap = new Map();

  for (const rec of records || []) {
    const rawCity = String(rec?.cidade || rec?.municipio || "")
      .replace(/(?:\s*[/\-]\s*|\s+)(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*$/i, "")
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

/**
 * Extrai os nós reais de bairros atendidos a partir dos registros do banco (lat/lng reais),
 * permitindo pintura imediata do mapa mesmo antes ou na ausência da consulta Overpass.
 */
export function buildAttendedBairroNodesFromRecords(records) {
  const bySlug = new Map();
  for (const rec of records || []) {
    const name = String(rec?.bairro || "").trim();
    const slug = normalizarSlugBairro(name);
    if (!slug || slug.includes("naoinformado")) continue;

    const lat = Number(rec?.latitude ?? rec?.lat);
    const lng = Number(rec?.longitude ?? rec?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (rec?.latitude == null && rec?.lat == null)) continue;

    if (!bySlug.has(slug)) {
      bySlug.set(slug, { name, slug, latSum: 0, lngSum: 0, count: 0 });
    }
    const entry = bySlug.get(slug);
    entry.latSum += lat;
    entry.lngSum += lng;
    entry.count += 1;
  }

  return Array.from(bySlug.values()).map((e) => ({
    name: e.name,
    slug: e.slug,
    lat: e.latSum / e.count,
    lng: e.lngSum / e.count,
  }));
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

function signedRingArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area * 0.5;
}

/**
 * Constrói uma máscara poligonal fiel aos limites exatos das ruas da cidade (Marching Squares + Chaikin),
 * contornando onde terminam as ruas urbanas (sem vazar por rodovias rurais nem pintar matas/lagos sem ruas).
 */
export function buildStreetNetworkMaskFromLines({
  residentialLines = [],
  arterialLines = [],
  landusePolys = [],
  streetPoints = [],
  clientPts = [],
  vegetationPolys = [],
  turfLib = null,
} = {}) {
  const resCoords = [];
  const urbPts = [];

  for (const line of residentialLines || []) {
    if (!Array.isArray(line) || line.length < 2) continue;
    resCoords.push(line);
    for (let i = 0; i < line.length; i += Math.max(1, Math.floor(line.length / 3))) {
      urbPts.push({ lng: Number(line[i][0]), lat: Number(line[i][1]) });
    }
  }

  for (const lp of landusePolys || []) {
    if (lp?.type === "Polygon" && Array.isArray(lp.coordinates?.[0])) {
      for (const s of sampleUrbanPointsFromRing(lp.coordinates[0], 0.0018)) {
        urbPts.push(s);
      }
    }
  }

  const hasResGeom = resCoords.length >= 12;
  if (!hasResGeom && (streetPoints || []).length < 25) return null;

  const activeLines = [...resCoords];
  if (hasResGeom && Array.isArray(arterialLines) && arterialLines.length) {
    // Inclui vias arteriais apenas quando passam dentro/junto às ruas residenciais (não estica por rodovias rurais)
    for (const line of arterialLines) {
      if (!Array.isArray(line) || line.length < 2) continue;
      const clippedSegs = [];
      for (let i = 0; i < line.length - 1; i += 1) {
        const mx = (Number(line[i][0]) + Number(line[i + 1][0])) * 0.5;
        const my = (Number(line[i][1]) + Number(line[i + 1][1])) * 0.5;
        const nearUrban = urbPts.some((p) => Math.abs(p.lng - mx) <= 0.0038 && Math.abs(p.lat - my) <= 0.0038);
        if (nearUrban) {
          clippedSegs.push([line[i], line[i + 1]]);
        }
      }
      for (const seg of clippedSegs) activeLines.push(seg);
    }
  }

  // Coleta bounding box de todas as ruas urbanas + landuse + clientes reais
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const expand = (lng, lat) => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    if (lng < minX) minX = lng;
    if (lng > maxX) maxX = lng;
    if (lat < minY) minY = lat;
    if (lat > maxY) maxY = lat;
  };

  for (const line of activeLines) {
    for (const pt of line) expand(Number(pt[0]), Number(pt[1]));
  }
  for (const p of urbPts) expand(p.lng, p.lat);
  if (!hasResGeom) {
    for (const sp of streetPoints || []) expand(Number(sp.lng), Number(sp.lat));
  }
  for (const cp of clientPts || []) {
    if (isValidBrazilCoordinate(cp.lat, cp.lng)) {
      expand(Number(cp.lng), Number(cp.lat));
    }
  }

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null;

  const span = Math.max(maxX - minX, maxY - minY);
  const step = Math.max(0.00088, span / 172);
  const pad = step * 3;
  minX -= pad;
  maxX += pad;
  minY -= pad;
  maxY += pad;

  const cols = Math.min(185, Math.ceil((maxX - minX) / step) + 1);
  const rows = Math.min(185, Math.ceil((maxY - minY) / step) + 1);
  const stepX = (maxX - minX) / Math.max(1, cols - 1);
  const stepY = (maxY - minY) / Math.max(1, rows - 1);
  const grid = new Uint8Array(cols * rows);

  const markBrush = (cx, cy, rad = 1) => {
    const minC = Math.max(1, cx - rad);
    const maxC = Math.min(cols - 2, cx + rad);
    const minR = Math.max(1, cy - rad);
    const maxR = Math.min(rows - 2, cy + rad);
    for (let r = minR; r <= maxR; r += 1) {
      for (let c = minC; c <= maxC; c += 1) {
        grid[r * cols + c] = 1;
      }
    }
  };

  const rasterPoint = (lng, lat, rad = 1) => {
    const c = Math.round((lng - minX) / stepX);
    const r = Math.round((lat - minY) / stepY);
    markBrush(c, r, rad);
  };

  for (const line of activeLines) {
    for (let i = 0; i < line.length - 1; i += 1) {
      const x0 = Number(line[i][0]);
      const y0 = Number(line[i][1]);
      const x1 = Number(line[i + 1][0]);
      const y1 = Number(line[i + 1][1]);
      if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) continue;
      const dist = Math.hypot((x1 - x0) / stepX, (y1 - y0) / stepY);
      const subSteps = Math.max(1, Math.min(120, Math.ceil(dist * 2.2)));
      for (let s = 0; s <= subSteps; s += 1) {
        const t = s / subSteps;
        rasterPoint(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 1);
      }
    }
  }

  for (const lp of landusePolys || []) {
    if (lp?.type === "Polygon" && Array.isArray(lp.coordinates?.[0])) {
      const bb = getGeometryBbox(lp);
      if (!bb) continue;
      const c0 = Math.max(1, Math.floor((bb.minX - minX) / stepX));
      const c1 = Math.min(cols - 2, Math.ceil((bb.maxX - minX) / stepX));
      const r0 = Math.max(1, Math.floor((bb.minY - minY) / stepY));
      const r1 = Math.min(rows - 2, Math.ceil((bb.maxY - minY) / stepY));
      for (let r = r0; r <= r1; r += 1) {
        const lat = minY + r * stepY;
        for (let c = c0; c <= c1; c += 1) {
          const lng = minX + c * stepX;
          if (pointInRing(lng, lat, lp.coordinates[0])) grid[r * cols + c] = 1;
        }
      }
    }
  }

  if (!hasResGeom) {
    for (const sp of streetPoints || []) rasterPoint(Number(sp.lng), Number(sp.lat), 1);
  }
  for (const cp of clientPts || []) {
    if (isValidBrazilCoordinate(cp.lat, cp.lng)) {
      rasterPoint(Number(cp.lng), Number(cp.lat), 1);
    }
  }

  // Fecha pequenos miolos isolados (1 célula) entre ruas paralelas mantendo parques/lagos abertos
  const filled = grid.slice();
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      const idx = r * cols + c;
      if (grid[idx] === 0) {
        const nCount =
          grid[(r - 1) * cols + c] +
          grid[(r + 1) * cols + c] +
          grid[r * cols + (c - 1)] +
          grid[r * cols + (c + 1)];
        if (nCount === 4) filled[idx] = 1;
      }
    }
  }

  // Marching Squares: interior=1 fica sempre à ESQUERDA de cada segmento orientado (outer=CCW, hole=CW)
  const edgeInfo = (c, r, e) => {
    if (e === 0) return { key: `${c * 2 + 1},${r * 2}`, x: minX + (c + 0.5) * stepX, y: minY + r * stepY };
    if (e === 1) return { key: `${(c + 1) * 2},${r * 2 + 1}`, x: minX + (c + 1) * stepX, y: minY + (r + 0.5) * stepY };
    if (e === 2) return { key: `${c * 2 + 1},${(r + 1) * 2}`, x: minX + (c + 0.5) * stepX, y: minY + (r + 1) * stepY };
    return { key: `${c * 2},${r * 2 + 1}`, x: minX + c * stepX, y: minY + (r + 0.5) * stepY };
  };

  const nextEdge = new Map();
  const addSeg = (c, r, eFrom, eTo) => {
    const a = edgeInfo(c, r, eFrom);
    const b = edgeInfo(c, r, eTo);
    nextEdge.set(a.key, { toKey: b.key, x: a.x, y: a.y });
  };

  const CASE_TABLE = [
    [],
    [[0, 3]],
    [[1, 0]],
    [[1, 3]],
    [[2, 1]],
    [[0, 1], [2, 3]],
    [[2, 0]],
    [[2, 3]],
    [[3, 2]],
    [[0, 2]],
    [[3, 0], [1, 2]],
    [[1, 2]],
    [[3, 1]],
    [[0, 1]],
    [[3, 0]],
    [],
  ];

  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const v0 = filled[r * cols + c];
      const v1 = filled[r * cols + c + 1];
      const v2 = filled[(r + 1) * cols + c + 1];
      const v3 = filled[(r + 1) * cols + c];
      const cIdx = v0 | (v1 << 1) | (v2 << 2) | (v3 << 3);
      for (const [eFrom, eTo] of CASE_TABLE[cIdx]) {
        addSeg(c, r, eFrom, eTo);
      }
    }
  }

  const visited = new Set();
  const outerRings = [];
  const holeRings = [];

  for (const startKey of nextEdge.keys()) {
    if (visited.has(startKey)) continue;
    const loop = [];
    let cur = startKey;
    while (cur && !visited.has(cur)) {
      visited.add(cur);
      const node = nextEdge.get(cur);
      if (!node) break;
      loop.push([node.x, node.y]);
      cur = node.toKey;
    }
    if (loop.length < 6) continue;
    loop.push([loop[0][0], loop[0][1]]);
    const area = signedRingArea(loop);
    if (area > 0 && Math.abs(area) >= stepX * stepY * 5) {
      const smoothed = chaikinSmoothClosedRing(loop, 1);
      if (smoothed.length >= 4) outerRings.push({ ring: smoothed, area });
    } else if (area < 0 && Math.abs(area) >= stepX * stepY * 6) {
      const smoothed = chaikinSmoothClosedRing(loop, 1);
      if (smoothed.length >= 4) holeRings.push(smoothed);
    }
  }

  if (!outerRings.length) return null;
  outerRings.sort((a, b) => b.area - a.area);

  const polys = outerRings.map((o) => [o.ring]);
  for (const hole of holeRings) {
    const pt = hole[0];
    const hostIdx = outerRings.findIndex((o) => pointInRing(pt[0], pt[1], o.ring));
    if (hostIdx >= 0) polys[hostIdx].push(hole);
  }

  const rawMask = polys.length === 1
    ? { type: "Polygon", coordinates: polys[0] }
    : { type: "MultiPolygon", coordinates: polys };

  const allStreetCheck = urbPts.length >= 5 ? urbPts : streetPoints;
  return subtractVegetationFromGeometry(rawMask, vegetationPolys, turfLib, allStreetCheck);
}
