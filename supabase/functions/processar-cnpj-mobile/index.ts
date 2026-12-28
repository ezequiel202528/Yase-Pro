import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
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
}

async function fetchWithTimeout(url: string, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function consultarReceitaFederal(cnpj: string): Promise<ReceitaPayload | null> {
  // 1) publica.cnpj.ws
  try {
    const res = await fetchWithTimeout(`https://publica.cnpj.ws/cnpj/${cnpj}`);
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
  } catch (_) {
    // fallback abaixo
  }

  // 2) brasilapi.com.br
  try {
    const res = await fetchWithTimeout(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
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
  } catch (_) {
    // fallback abaixo
  }

  // 3) minhareceita.org
  try {
    const res = await fetchWithTimeout(`https://minhareceita.org/${cnpj}`);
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
  } catch (_) {
    // sem retorno
  }

  return null;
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

  // Valida usuário autenticado e extrai empresa_id exclusivamente do JWT
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !authData?.user) {
    return jsonResponse({ error: "Sessão inválida ou expirada." }, 401);
  }

  const empresaId = String(authData.user.app_metadata?.empresa_id || "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(empresaId)) {
    return jsonResponse({ error: "Usuário sem empresa vinculada no token." }, 403);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Confirma empresa ativa e perfil não bloqueado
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

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Payload JSON inválido." }, 400);
  }

  const cnpjDigits = cleanDigits(body.cnpj);
  if (!isValidCnpj(cnpjDigits)) {
    return jsonResponse({ error: "Informe um CNPJ válido com 14 dígitos." }, 400);
  }

  const cnpjFormatted = formatCnpj(cnpjDigits);
  const receita = await consultarReceitaFederal(cnpjDigits);
  if (!receita) {
    return jsonResponse({ error: "Não foi possível localizar o CNPJ na Receita Federal no momento." }, 502);
  }

  const bairroFinal = String(body.bairro || receita.bairro || "Centro").trim().slice(0, 120);
  const cidadeFinal = String(body.municipio || body.cidade || receita.cidade || "").trim().slice(0, 120);
  const ufFinal = String(body.uf || receita.uf || "").trim().toUpperCase().slice(0, 2);
  const enderecoComposto = [receita.logradouro, receita.numero, bairroFinal].filter(Boolean).join(", ");
  const cidadeUfComposto = [cidadeFinal, ufFinal].filter(Boolean).join("/");
  const vendedorNome = String(body.vendedorNome || perfil.nome_completo || "Mobile").trim().slice(0, 120);

  // Upsert em public.clientes isolado por empresa_id
  const { data: existentes } = await adminClient
    .from("clientes")
    .select("id, codigo_cliente")
    .eq("empresa_id", empresaId)
    .or(`cpf_cnpj.eq.${cnpjDigits},cpf_cnpj.eq.${cnpjFormatted}`)
    .limit(1);

  const clienteExistente = existentes?.[0] || null;
  let savedClient: Record<string, unknown> | null = null;

  const clientPayload = {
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

  if (clienteExistente?.id) {
    const { data, error } = await adminClient
      .from("clientes")
      .update(clientPayload)
      .eq("id", clienteExistente.id)
      .eq("empresa_id", empresaId)
      .select("id, codigo_cliente, razao_social, nome_fantasia, cpf_cnpj, bairro, cidade, uf, cidade_uf, vendedor_nome, origem_captura")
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
      .select("id, codigo_cliente, razao_social, nome_fantasia, cpf_cnpj, bairro, cidade, uf, cidade_uf, vendedor_nome, origem_captura")
      .single();
    if (error) return jsonResponse({ error: `Falha ao salvar cliente: ${error.message}` }, 500);
    savedClient = data;
  }

  // Persiste evento leve no histórico de cobertura
  let eventoId: string | null = null;
  try {
    const { data: ev } = await adminClient
      .from("cobertura_eventos")
      .insert([{
        empresa_id: empresaId,
        cliente_id: savedClient?.id ?? null,
        cnpj: cnpjFormatted,
        razao_social: receita.razao_social,
        nome_fantasia: receita.nome_fantasia,
        bairro: bairroFinal,
        cidade: cidadeFinal,
        uf: ufFinal,
        vendedor_id: perfil.id,
        vendedor_nome: vendedorNome,
        origem: "MOBILE",
      }])
      .select("id")
      .single();
    eventoId = ev?.id ? String(ev.id) : null;
  } catch (err) {
    console.warn("Aviso não-crítico ao registrar evento de cobertura:", err);
  }

  // Dispara gatilho em tempo real via Supabase Realtime Broadcast (sem sobrecarga de WAL/Postgres)
  const broadcastPayload = {
    id: eventoId || crypto.randomUUID(),
    cliente_id: savedClient?.id ?? null,
    cnpj: cnpjFormatted,
    razao_social: receita.razao_social,
    nome_fantasia: receita.nome_fantasia,
    bairro: bairroFinal,
    cidade: cidadeFinal,
    uf: ufFinal,
    vendedor_nome: vendedorNome,
    origem: "MOBILE",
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
  } catch (rtErr) {
    console.warn("Falha ao enviar Broadcast Realtime:", rtErr);
  }

  return jsonResponse({
    ok: true,
    updatedExisting: Boolean(clienteExistente?.id),
    broadcastSent,
    cliente: savedClient,
    receita,
    evento: broadcastPayload,
  }, clienteExistente?.id ? 200 : 201);
});
