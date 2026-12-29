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

  const recCitySlug = normalizarSlugBairro(record.cidade || record.municipio);
  const rotaCitySlug = normalizarSlugBairro(rotaAtiva.municipio || rotaAtiva.nome);
  if (!recCitySlug || !rotaCitySlug || recCitySlug !== rotaCitySlug) return false;

  const recUf = String(record.uf || "").trim().toUpperCase();
  const rotaUf = String(rotaAtiva.uf || "").trim().toUpperCase();
  if (recUf && rotaUf && recUf !== rotaUf) return false;

  return true;
}

/**
 * Gradiente oficial de verde conforme volume real na rota ativa:
 * - 0 CNPJs: #E5E7EB
 * - Baixa:   #DCFCE7 -> #86EFAC
 * - Média:   #4ADE80 -> #22C55E
 * - Alta:    #15803D -> #14532D
 */
export function getGreenHeatmapColor(count, maxCount) {
  const qtd = Number(count || 0);
  if (qtd <= 0 || !Number.isFinite(qtd)) return "#E5E7EB";

  const maxVal = Math.max(1, Number(maxCount || 1));
  const ratio = Math.min(1, qtd / maxVal);

  if (ratio <= 0.14) return "#DCFCE7";
  if (ratio <= 0.3) return "#86EFAC";
  if (ratio <= 0.5) return "#4ADE80";
  if (ratio <= 0.72) return "#22C55E";
  if (ratio < 0.88) return "#15803D";
  return "#14532D";
}

/**
 * Gera faixas reais dinâmicas para a legenda com base no máximo atual da rota ativa.
 */
export function buildGreenLegendModel(maxCount, totalCnpjs, bairrosComVenda, rotaAtiva) {
  const maxVal = Math.max(0, Number(maxCount || 0));
  const lowMax = maxVal > 0 ? Math.max(1, Math.floor(maxVal * 0.3)) : 0;
  const midMin = maxVal > lowMax ? lowMax + 1 : lowMax;
  const midMax = maxVal > 0 ? Math.max(midMin, Math.floor(maxVal * 0.72)) : 0;
  const highMin = maxVal > midMax ? midMax + 1 : maxVal;

  return {
    titulo: rotaAtiva
      ? `${rotaAtiva.municipio} (${rotaAtiva.uf})`
      : "Selecione uma cidade",
    codigoIbge: rotaAtiva?.codigo_ibge || "",
    totalCnpjs: Number(totalCnpjs || 0),
    bairrosComVenda: Number(bairrosComVenda || 0),
    maxCount: maxVal,
    faixas: {
      zero: "0 CNPJs",
      baixa: maxVal > 0 ? `1 – ${lowMax}` : "—",
      media: maxVal > lowMax ? `${midMin} – ${midMax}` : maxVal > 0 ? `${maxVal}` : "—",
      alta: maxVal > midMax ? `${highMin} – ${maxVal}` : maxVal > 0 ? `${maxVal}` : "—",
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
    let matched = (rec.bairroNorm && byNorm.get(rec.bairroNorm)) || (rec.bairroSlug && bySlug.get(rec.bairroSlug)) || null;
    if (!matched && rec.lat != null && rec.lng != null) {
      matched = buckets.find((b) => pointInGeometry(rec.lng, rec.lat, b.ob.geometry)) || null;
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
    const percentualNum = totalCnpjsRota > 0 ? Number(((cnpjsCount / totalCnpjsRota) * 100).toFixed(1)) : 0;
    const fillColor = getGreenHeatmapColor(cnpjsCount, maxCnpjsBairro);
    const empresasArr = Array.from(bkt.empresas);
    const empresasTexto =
      empresasArr.length === 0
        ? "Nenhum CNPJ processado"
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
        fillColor,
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
