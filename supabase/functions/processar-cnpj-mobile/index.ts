import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-idempotency-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_ANY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RECEITA_CACHE_TTL_DAYS = 30;

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...extraHeaders, "Content-Type": "application/json" },
  });
}

function cleanDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function formatCnpj(digits: string): string {
  if (digits.length !== 14) return digits;
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

function formatCep(value: unknown): string {
  const d = cleanDigits(value);
  if (d.length !== 8) return String(value ?? "").trim();
  return d.replace(/^(\d{5})(\d{3})$/, "$1-$2");
}

function isValidCnpj(cnpj: string): boolean {
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calcDigit = (base: string, weights: number[]) => {
    const sum = base.split("").reduce((acc, dig, idx) => acc + Number(dig) * weights[idx], 0);
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };
  const d1 = calcDigit(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calcDigit(cnpj.slice(0, 12) + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return cnpj.endsWith(`${d1}${d2}`);
}

function parseCoord(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || String(val).trim() === "") return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Number(num.toFixed(7));
}

interface ReceitaPayload {
  razao_social: string;
  nome_fantasia: string;
  logradouro: string;
  numero: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  telefone: string;
  email: string;
  situacao: string;
  fonte: string;
  latitude?: number | null;
  longitude?: number | null;
}

async function fetchWithRetry(url: string, init: RequestInit = {}, timeoutMs = 5500, maxRetries = 2): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          continue;
        }
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }
  throw lastErr || new Error("Timeout na consulta externa");
}

async function consultarReceitaFederal(cnpj: string): Promise<ReceitaPayload | null> {
  try {
    const res = await fetchWithRetry(`https://publica.cnpj.ws/cnpj/${cnpj}`, {
      headers: { Accept: "application/json" },
    });
    if (res.ok) {
      const d = await res.json();
      const est = d?.estabelecimento || {};
      const razao = String(d?.razao_social || "").trim();
      if (razao || est?.nome_fantasia) {
        return {
          razao_social: razao || String(est.nome_fantasia).trim(),
          nome_fantasia: String(est.nome_fantasia || razao).trim(),
          logradouro: [est.tipo_logradouro, est.logradouro].filter(Boolean).join(" ").trim(),
          numero: String(est.numero || "S/N").trim(),
          bairro: String(est.bairro || "").trim(),
          cidade: String(est.cidade?.nome || "").trim(),
          uf: String(est.estado?.sigla || "").trim().toUpperCase(),
          cep: formatCep(est.cep),
          telefone: est.ddd1 && est.telefone1 ? `(${est.ddd1}) ${est.telefone1}` : "",
          email: String(est.email || "").trim(),
          situacao: String(est.situacao_cadastral || "").trim(),
          fonte: "publica.cnpj.ws",
        };
      }
    }
  } catch (_) {}

  try {
    const res = await fetchWithRetry(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
      headers: { Accept: "application/json" },
    });
    if (res.ok) {
      const d = await res.json();
      const razao = String(d?.razao_social || "").trim();
      if (razao || d?.nome_fantasia) {
        return {
          razao_social: razao || String(d.nome_fantasia).trim(),
          nome_fantasia: String(d.nome_fantasia || razao).trim(),
          logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(" ").trim(),
          numero: String(d.numero || "S/N").trim(),
          bairro: String(d.bairro || "").trim(),
          cidade: String(d.municipio || "").trim(),
          uf: String(d.uf || "").trim().toUpperCase(),
          cep: formatCep(d.cep),
          telefone: String(d.ddd_telefone_1 || "").trim(),
          email: String(d.email || "").trim(),
          situacao: String(d.descricao_situacao_cadastral || "").trim(),
          fonte: "brasilapi.com.br",
        };
      }
    }
  } catch (_) {}

  try {
    const res = await fetchWithRetry(`https://minhareceita.org/${cnpj}`, {
      headers: { Accept: "application/json" },
    });
    if (res.ok) {
      const d = await res.json();
      const razao = String(d?.razao_social || "").trim();
      if (razao || d?.nome_fantasia) {
        return {
          razao_social: razao || String(d.nome_fantasia).trim(),
          nome_fantasia: String(d.nome_fantasia || razao).trim(),
          logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(" ").trim(),
          numero: String(d.numero || "S/N").trim(),
          bairro: String(d.bairro || "").trim(),
          cidade: String(d.municipio || "").trim(),
          uf: String(d.uf || "").trim().toUpperCase(),
          cep: formatCep(d.cep),
          telefone: String(d.ddd_telefone_1 || "").trim(),
          email: String(d.email || "").trim(),
          situacao: String(d.descricao_situacao_cadastral || "").trim(),
          fonte: "minhareceita.org",
        };
      }
    }
  } catch (_) {}

  return null;
}

async function geocodificarEndereco(
  logradouro: string,
  numero: string,
  bairro: string,
  cidade: string,
  uf: string,
): Promise<{ lat: number; lng: number } | null> {
  const queries = [
    [logradouro, numero && numero !== "S/N" ? numero : "", bairro, cidade, uf, "Brasil"].filter(Boolean).join(", "),
    [bairro, cidade, uf, "Brasil"].filter(Boolean).join(", "),
    [cidade, uf, "Brasil"].filter(Boolean).join(", "),
  ].filter(Boolean);

  for (const q of Array.from(new Set(queries))) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(q)}`;
      const res = await fetchWithRetry(
        url,
        { headers: { Accept: "application/json", "User-Agent": "YaSePro-Cobertura/1.0" } },
        4500,
        1,
      );
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows[0]?.lat && rows[0]?.lon) {
          const lat = Number(Number(rows[0].lat).toFixed(7));
          const lng = Number(Number(rows[0].lon).toFixed(7));
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            return { lat, lng };
          }
        }
      }
    } catch (_) {
      // tenta consulta mais ampla (bairro/cidade)
    }
  }
  return null;
}

async function registrarAuditoria(
  adminClient: ReturnType<typeof createClient>,
  entry: {
    empresa_id: string;
    carga_id?: string | null;
    idempotency_key?: string | null;
    cnpj?: string | null;
    etapa: string;
    status: string;
    mensagem: string;
    detalhes?: Record<string, unknown>;
  },
) {
  try {
    await adminClient.from("cobertura_audit_logs").insert([{
      empresa_id: entry.empresa_id,
      carga_id: entry.carga_id || null,
      idempotency_key: entry.idempotency_key || null,
      cnpj: entry.cnpj || null,
      etapa: entry.etapa,
      status: entry.status,
      mensagem: entry.mensagem.slice(0, 400),
      detalhes: entry.detalhes || {},
    }]);
  } catch (err) {
    console.warn("Aviso não-crítico ao registrar cobertura_audit_logs:", err);
  }
}

async function marcarPendenciaCarga(
  adminClient: ReturnType<typeof createClient>,
  empresaId: string,
  cargaId: string | null,
  statusGeo: string,
  erroGeo: string,
) {
  if (!cargaId || !UUID_ANY_RE.test(cargaId)) return;
  try {
    await adminClient
      .from("cargas_demandas")
      .update({ status_geo: statusGeo, erro_geo: erroGeo.slice(0, 300) })
      .eq("id", cargaId)
      .eq("empresa_id", empresaId);
  } catch (_) {}
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Método não permitido." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Variáveis do Supabase não configuradas na Edge Function." }, 500);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const accessToken = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!accessToken) {
    return jsonResponse({ error: "Token de autenticação ausente." }, 401);
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !authData?.user) {
    return jsonResponse({ error: "Sessão inválida ou expirada." }, 401);
  }

  const empresaId = String(authData.user.app_metadata?.empresa_id || "").trim();
  if (!UUID_ANY_RE.test(empresaId)) {
    return jsonResponse({ error: "Usuário sem empresa vinculada no token." }, 403);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Payload JSON inválido." }, 400);
  }

  const idempotencyKey = String(body.idempotencyKey || req.headers.get("x-idempotency-key") || "").trim();
  if (!UUID_V4_RE.test(idempotencyKey)) {
    return jsonResponse({ error: "Chave de idempotência (idempotencyKey UUID v4) obrigatória." }, 400);
  }

  const cargaId = body.cargaId && UUID_ANY_RE.test(String(body.cargaId)) ? String(body.cargaId) : null;
  const cnpjDigits = cleanDigits(body.cnpj);
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (!isValidCnpj(cnpjDigits)) {
    await marcarPendenciaCarga(adminClient, empresaId, cargaId, "ERRO_CNPJ", "CNPJ inválido (dígitos verificadores não conferem).");
    await registrarAuditoria(adminClient, {
      empresa_id: empresaId,
      carga_id: cargaId,
      idempotency_key: idempotencyKey,
      cnpj: cnpjDigits || String(body.cnpj || ""),
      etapa: "RECEITA_VALIDACAO",
      status: "ERRO",
      mensagem: "CNPJ inválido na validação.",
    });
    return jsonResponse({ error: "Informe um CNPJ válido com 14 dígitos.", status_geo: "ERRO_CNPJ", cargaPreserved: Boolean(cargaId) }, 400);
  }

  // 1) Idempotência estrita por tenant + chave UUID v4
  try {
    const { data: cachedIdem } = await adminClient
      .from("cobertura_idempotency_keys")
      .select("response_status, response_body, cnpj")
      .eq("empresa_id", empresaId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (cachedIdem) {
      if (cachedIdem.cnpj && cachedIdem.cnpj !== cnpjDigits) {
        return jsonResponse({ error: "Chave de idempotência já utilizada para outro CNPJ." }, 409);
      }
      return jsonResponse(
        {
          ...(cachedIdem.response_body as Record<string, unknown>),
          idempotentReplay: true,
          idempotencyKey,
        },
        cachedIdem.response_status || 200,
        { "X-Idempotent-Replay": "true" },
      );
    }
  } catch (_) {}

  const [{ data: empresa }, { data: perfil }] = await Promise.all([
    adminClient.from("empresas").select("id, status").eq("id", empresaId).maybeSingle(),
    adminClient
      .from("usu_arios")
      .select("id, nome_completo, status")
      .eq("empresa_id", empresaId)
      .eq("auth_user_id", authData.user.id)
      .maybeSingle(),
  ]);

  if (!empresa || String(empresa.status || "ativo").toLowerCase() === "bloqueado") {
    return jsonResponse({ error: "Unidade inativa ou bloqueada." }, 403);
  }
  if (!perfil || String(perfil.status || "ativo").toLowerCase() === "bloqueado") {
    return jsonResponse({ error: "Usuário sem permissão ou bloqueado." }, 403);
  }

  // 2) Consulta Cache de CNPJ no Postgres antes de bater na Receita Federal
  let receita: ReceitaPayload | null = null;
  let receitaFromCache = false;
  try {
    const { data: cacheRow } = await adminClient
      .from("cnpj_receita_cache")
      .select("*")
      .eq("cnpj", cnpjDigits)
      .maybeSingle();

    if (cacheRow) {
      const ageDays = (Date.now() - new Date(cacheRow.updated_at).getTime()) / (1000 * 60 * 60 * 24);
      if (ageDays <= RECEITA_CACHE_TTL_DAYS && (cacheRow.razao_social || cacheRow.cidade)) {
        receitaFromCache = true;
        receita = {
          razao_social: cacheRow.razao_social || "",
          nome_fantasia: cacheRow.nome_fantasia || cacheRow.razao_social || "",
          logradouro: cacheRow.logradouro || "",
          numero: cacheRow.numero || "S/N",
          bairro: cacheRow.bairro || "",
          cidade: cacheRow.cidade || "",
          uf: cacheRow.uf || "",
          cep: cacheRow.cep || "",
          telefone: cacheRow.telefone || "",
          email: cacheRow.email || "",
          situacao: cacheRow.situacao_cadastral || "",
          fonte: `${cacheRow.fonte || "cache"} (cache)`,
          latitude: cacheRow.latitude ?? null,
          longitude: cacheRow.longitude ?? null,
        };
      }
    }
  } catch (_) {}

  if (!receita) {
    receita = await consultarReceitaFederal(cnpjDigits);
    if (!receita) {
      const msgErro = "Receita Federal indisponível ou CNPJ não localizado no momento.";
      await marcarPendenciaCarga(adminClient, empresaId, cargaId, "ERRO_CNPJ", msgErro);
      await registrarAuditoria(adminClient, {
        empresa_id: empresaId,
        carga_id: cargaId,
        idempotency_key: idempotencyKey,
        cnpj: cnpjDigits,
        etapa: "RECEITA_CONSULTA",
        status: "ERRO",
        mensagem: msgErro,
      });
      return jsonResponse({ error: msgErro, status_geo: "ERRO_CNPJ", cargaPreserved: Boolean(cargaId) }, 502);
    }
  }

  await registrarAuditoria(adminClient, {
    empresa_id: empresaId,
    carga_id: cargaId,
    idempotency_key: idempotencyKey,
    cnpj: cnpjDigits,
    etapa: receitaFromCache ? "RECEITA_CACHE_HIT" : "RECEITA_CONSULTA",
    status: "OK",
    mensagem: `${receita.razao_social} — ${receita.cidade}/${receita.uf}`,
    detalhes: { fonte: receita.fonte, situacao: receita.situacao },
  });

  if (cargaId) {
    await registrarAuditoria(adminClient, {
      empresa_id: empresaId,
      carga_id: cargaId,
      idempotency_key: idempotencyKey,
      cnpj: cnpjDigits,
      etapa: "CARGA_RECEBIDA",
      status: "OK",
      mensagem: `Pedido vinculado à carga ${cargaId} para processamento geográfico.`,
    });
  }

  const situacaoUpper = String(receita.situacao || "").trim().toUpperCase();
  if (situacaoUpper && !situacaoUpper.includes("ATIVA")) {
    const msgInativo = `CNPJ com situação cadastral '${receita.situacao}' na Receita Federal (apenas CNPJs ativos são mapeados).`;
    await marcarPendenciaCarga(adminClient, empresaId, cargaId, "ERRO_CNPJ", msgInativo);
    await registrarAuditoria(adminClient, {
      empresa_id: empresaId,
      carga_id: cargaId,
      idempotency_key: idempotencyKey,
      cnpj: cnpjDigits,
      etapa: "RECEITA_VALIDACAO",
      status: "ERRO",
      mensagem: msgInativo,
    });
    return jsonResponse(
      { error: msgInativo, cnpjInativo: true, status_geo: "ERRO_CNPJ", cargaPreserved: Boolean(cargaId) },
      422,
    );
  }

  const bairroFinal = String(body.bairro || receita.bairro || "Centro").trim().slice(0, 120);
  const cidadeFinal = String(body.municipio || body.cidade || receita.cidade || "").trim().slice(0, 120);
  const ufFinal = String(body.uf || receita.uf || "").trim().toUpperCase().slice(0, 2);
  const enderecoComposto = [receita.logradouro, receita.numero, bairroFinal].filter(Boolean).join(", ");
  const cidadeUfComposto = [cidadeFinal, ufFinal].filter(Boolean).join("/");
  const cnpjFormatted = formatCnpj(cnpjDigits);
  const vendedorNome = String(body.vendedorNome || perfil.nome_completo || "Mobile").trim().slice(0, 120);

  // 3) Coordenadas: usa coordenadas enviadas pelo mobile, ou cache, ou geocodifica o endereço fiscal
  let latFinal = parseCoord(body.latitude, -90, 90) ?? parseCoord(receita.latitude, -90, 90);
  let lngFinal = parseCoord(body.longitude, -180, 180) ?? parseCoord(receita.longitude, -180, 180);
  let statusGeo = "MAPEADO";
  let erroGeo: string | null = null;

  if (latFinal === null || lngFinal === null) {
    const coords = await geocodificarEndereco(receita.logradouro, receita.numero, bairroFinal, cidadeFinal, ufFinal);
    if (coords) {
      latFinal = coords.lat;
      lngFinal = coords.lng;
      await registrarAuditoria(adminClient, {
        empresa_id: empresaId,
        carga_id: cargaId,
        idempotency_key: idempotencyKey,
        cnpj: cnpjDigits,
        etapa: "GEOCODIFICACAO",
        status: "OK",
        mensagem: `Coordenadas obtidas: ${latFinal}, ${lngFinal}`,
      });
    } else {
      statusGeo = "ERRO_GEO";
      erroGeo = `Endereço salvo (${cidadeFinal}/${ufFinal}), mas geocodificação automática falhou.`;
      await registrarAuditoria(adminClient, {
        empresa_id: empresaId,
        carga_id: cargaId,
        idempotency_key: idempotencyKey,
        cnpj: cnpjDigits,
        etapa: "GEOCODIFICACAO",
        status: "ERRO",
        mensagem: erroGeo,
      });
    }
  } else {
    await registrarAuditoria(adminClient, {
      empresa_id: empresaId,
      carga_id: cargaId,
      idempotency_key: idempotencyKey,
      cnpj: cnpjDigits,
      etapa: "GEOCODIFICACAO",
      status: "OK",
      mensagem: `Coordenadas recebidas/cache: ${latFinal}, ${lngFinal}`,
    });
  }

  // Atualiza cache global de CNPJ com endereço + lat/lng
  try {
    await adminClient.from("cnpj_receita_cache").upsert({
      cnpj: cnpjDigits,
      razao_social: receita.razao_social,
      nome_fantasia: receita.nome_fantasia,
      logradouro: receita.logradouro,
      numero: receita.numero,
      bairro: bairroFinal,
      cidade: cidadeFinal,
      uf: ufFinal,
      cep: receita.cep,
      telefone: receita.telefone || null,
      email: receita.email || null,
      situacao_cadastral: receita.situacao || null,
      latitude: latFinal,
      longitude: lngFinal,
      fonte: receita.fonte.replace(/\s*\(cache\)$/, ""),
      updated_at: new Date().toISOString(),
    });
  } catch (_) {}

  // 4) Upsert cliente multitenant
  const { data: existentes } = await adminClient
    .from("clientes")
    .select("id, codigo_cliente")
    .eq("empresa_id", empresaId)
    .or(`cpf_cnpj.eq.${cnpjDigits},cpf_cnpj.eq.${cnpjFormatted}`)
    .limit(1);

  const clienteExistente = existentes?.[0] || null;
  let savedClient: Record<string, unknown> | null = null;

  const clientPayload: Record<string, unknown> = {
    empresa_id: empresaId,
    razao_social: receita.razao_social,
    nome_fantasia: receita.nome_fantasia,
    cpf_cnpj: cnpjFormatted,
    endereco: enderecoComposto,
    logradouro: receita.logradouro,
    numero: receita.numero,
    bairro: bairroFinal,
    cidade: cidadeFinal,
    uf: ufFinal,
    cidade_uf: cidadeUfComposto,
    cep: receita.cep,
    telefone: receita.telefone || null,
    email: receita.email || null,
    origem_captura: "MOBILE",
    vendedor_id: perfil.id,
    vendedor_nome: vendedorNome,
    ultima_consulta_receita_em: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ativo: true,
    observacoes: body.observacoes ? String(body.observacoes).trim().slice(0, 400) : undefined,
  };
  if (latFinal !== null && lngFinal !== null) {
    clientPayload.latitude = latFinal;
    clientPayload.longitude = lngFinal;
  }

  if (clienteExistente?.id) {
    const { data, error } = await adminClient
      .from("clientes")
      .update(clientPayload)
      .eq("id", clienteExistente.id)
      .eq("empresa_id", empresaId)
      .select("id, codigo_cliente, razao_social, nome_fantasia, cpf_cnpj, bairro, cidade, uf, cidade_uf, latitude, longitude, vendedor_nome, origem_captura")
      .single();
    if (error) return jsonResponse({ error: `Falha ao atualizar cliente: ${error.message}` }, 500);
    savedClient = data;
  } else {
    const { data: maxCodRows } = await adminClient
      .from("clientes")
      .select("codigo_cliente")
      .eq("empresa_id", empresaId)
      .not("codigo_cliente", "is", null)
      .order("codigo_cliente", { ascending: false })
      .limit(1);

    const nextCodigo = Number(maxCodRows?.[0]?.codigo_cliente || 0) + 1;
    const { data, error } = await adminClient
      .from("clientes")
      .insert([{ ...clientPayload, codigo_cliente: nextCodigo }])
      .select("id, codigo_cliente, razao_social, nome_fantasia, cpf_cnpj, bairro, cidade, uf, cidade_uf, latitude, longitude, vendedor_nome, origem_captura")
      .single();
    if (error) return jsonResponse({ error: `Falha ao salvar cliente: ${error.message}` }, 500);
    savedClient = data;
  }

  // Atualiza carga associada (caso cargaId tenha sido enviado), preservando mesmo se geo falhou
  if (cargaId) {
    try {
      await adminClient
        .from("cargas_demandas")
        .update({
          cliente_id: savedClient?.id || null,
          cliente_cnpj: cnpjFormatted,
          endereco_fiscal: enderecoComposto,
          bairro: bairroFinal,
          cidade: cidadeFinal,
          uf: ufFinal,
          cep: receita.cep || null,
          latitude: latFinal,
          longitude: lngFinal,
          status_geo: statusGeo,
          erro_geo: erroGeo,
        })
        .eq("id", cargaId)
        .eq("empresa_id", empresaId);
    } catch (_) {}
  }

  let eventoId: string | null = null;
  try {
    const { data: ev } = await adminClient
      .from("cobertura_eventos")
      .insert([{
        empresa_id: empresaId,
        cliente_id: savedClient?.id ?? null,
        idempotency_key: idempotencyKey,
        cnpj: cnpjFormatted,
        razao_social: receita.razao_social,
        nome_fantasia: receita.nome_fantasia,
        bairro: bairroFinal,
        cidade: cidadeFinal,
        uf: ufFinal,
        latitude: latFinal,
        longitude: lngFinal,
        vendedor_id: perfil.id,
        vendedor_nome: vendedorNome,
        origem: cargaId ? "CARGAS_MOBILE" : "MOBILE",
      }])
      .select("id")
      .single();
    eventoId = ev?.id ? String(ev.id) : null;
  } catch (_) {}

  const broadcastPayload = {
    id: eventoId || crypto.randomUUID(),
    idempotencyKey,
    cargaId,
    cliente_id: savedClient?.id ?? null,
    cnpj: cnpjFormatted,
    razao_social: receita.razao_social,
    nome_fantasia: receita.nome_fantasia,
    bairro: bairroFinal,
    cidade: cidadeFinal,
    uf: ufFinal,
    latitude: latFinal,
    longitude: lngFinal,
    status_geo: statusGeo,
    erro_geo: erroGeo,
    vendedor_nome: vendedorNome,
    origem: cargaId ? "CARGAS_MOBILE" : "MOBILE",
    fonte_receita: receita.fonte,
    situacao_cadastral: receita.situacao,
    created_at: new Date().toISOString(),
  };

  let broadcastSent = false;
  try {
    const rtRes = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            topic: `cobertura:${empresaId}`,
            event: "cnpj_mobile_processado",
            payload: broadcastPayload,
          },
        ],
      }),
    });
    broadcastSent = rtRes.ok;
  } catch (_) {}

  await registrarAuditoria(adminClient, {
    empresa_id: empresaId,
    carga_id: cargaId,
    idempotency_key: idempotencyKey,
    cnpj: cnpjDigits,
    etapa: "MAPA_ATUALIZADO",
    status: statusGeo === "MAPEADO" ? "OK" : "PENDENTE",
    mensagem: `Broadcast=${broadcastSent} • ${bairroFinal}, ${cidadeFinal}/${ufFinal}`,
  });

  const statusCode = clienteExistente?.id ? 200 : 201;
  const responseBody = {
    ok: true,
    idempotentReplay: false,
    idempotencyKey,
    receitaFromCache,
    status_geo: statusGeo,
    erro_geo: erroGeo,
    updatedExisting: Boolean(clienteExistente?.id),
    broadcastSent,
    cliente: savedClient,
    receita: { ...receita, latitude: latFinal, longitude: lngFinal },
    evento: broadcastPayload,
  };

  try {
    await adminClient.from("cobertura_idempotency_keys").upsert(
      {
        empresa_id: empresaId,
        idempotency_key: idempotencyKey,
        cnpj: cnpjDigits,
        response_status: statusCode,
        response_body: responseBody,
      },
      { onConflict: "empresa_id,idempotency_key" },
    );
  } catch (_) {}

  return jsonResponse(responseBody, statusCode);
});
