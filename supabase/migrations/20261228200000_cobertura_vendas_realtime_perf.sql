-- Arquitetura em Tempo Real (Broadcast), Cobertura de Vendas, Áreas Adicionais e Auditoria de Performance
-- Multi-tenant estrito por empresa_id
BEGIN;
DO $preflight$ BEGIN IF to_regclass('public.empresas') IS NULL
OR to_regclass('public.clientes') IS NULL THEN RAISE EXCEPTION 'Migração cancelada: public.empresas e public.clientes são obrigatórias.';
END IF;
END $preflight$;
-- 1) Enriquecimento geográfico e de captura mobile em public.clientes
ALTER TABLE public.clientes
ADD COLUMN IF NOT EXISTS logradouro text,
    ADD COLUMN IF NOT EXISTS numero text,
    ADD COLUMN IF NOT EXISTS bairro text,
    ADD COLUMN IF NOT EXISTS cidade text,
    ADD COLUMN IF NOT EXISTS uf text,
    ADD COLUMN IF NOT EXISTS latitude double precision,
    ADD COLUMN IF NOT EXISTS longitude double precision,
    ADD COLUMN IF NOT EXISTS origem_captura text NOT NULL DEFAULT 'WEB',
    ADD COLUMN IF NOT EXISTS vendedor_id uuid,
    ADD COLUMN IF NOT EXISTS vendedor_nome text,
    ADD COLUMN IF NOT EXISTS whatsapp text,
    ADD COLUMN IF NOT EXISTS ultima_consulta_receita_em timestamptz;
-- Backfill seguro de cidade/uf a partir de cidade_uf legado quando vazio
UPDATE public.clientes
SET cidade = COALESCE(
        NULLIF(btrim(cidade), ''),
        NULLIF(
            btrim(
                split_part(
                    regexp_replace(COALESCE(cidade_uf, ''), '\s*-\s*', '/'),
                    '/',
                    1
                )
            ),
            ''
        )
    ),
    uf = COALESCE(
        NULLIF(upper(btrim(uf)), ''),
        NULLIF(
            upper(
                substring(
                    regexp_replace(COALESCE(cidade_uf, ''), '^.*[/\-]\s*', '')
                    FROM '^[A-Za-z]{2}$'
                )
            ),
            ''
        )
    )
WHERE (
        cidade IS NULL
        OR btrim(cidade) = ''
        OR uf IS NULL
        OR btrim(uf) = ''
    )
    AND cidade_uf IS NOT NULL
    AND btrim(cidade_uf) <> '';
-- 2) Enriquecimento geográfico, idempotência e status de erro/geo em public.cargas_demandas
DO $$ BEGIN IF to_regclass('public.cargas_demandas') IS NOT NULL THEN
ALTER TABLE public.cargas_demandas
    ADD COLUMN IF NOT EXISTS idempotency_key uuid,
    ADD COLUMN IF NOT EXISTS cliente_cnpj text,
    ADD COLUMN IF NOT EXISTS endereco_fiscal text,
    ADD COLUMN IF NOT EXISTS bairro text,
    ADD COLUMN IF NOT EXISTS cidade text,
    ADD COLUMN IF NOT EXISTS uf text,
    ADD COLUMN IF NOT EXISTS cep text,
    ADD COLUMN IF NOT EXISTS latitude double precision,
    ADD COLUMN IF NOT EXISTS longitude double precision,
    ADD COLUMN IF NOT EXISTS status_geo text NOT NULL DEFAULT 'PENDENTE',
    ADD COLUMN IF NOT EXISTS erro_geo text;
CREATE UNIQUE INDEX IF NOT EXISTS cargas_demandas_empresa_idem_uidx ON public.cargas_demandas (empresa_id, idempotency_key)
WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS cargas_demandas_empresa_cnpj_idx ON public.cargas_demandas (empresa_id, cliente_cnpj)
WHERE cliente_cnpj IS NOT NULL;
END IF;
END $$;
-- 2.1) Cache global de consultas CNPJ na Receita Federal + coordenadas geocodificadas (evita chamadas redundantes)
CREATE TABLE IF NOT EXISTS public.cnpj_receita_cache (
    cnpj text PRIMARY KEY,
    razao_social text,
    nome_fantasia text,
    logradouro text,
    numero text,
    bairro text,
    cidade text,
    uf text,
    cep text,
    telefone text,
    email text,
    situacao_cadastral text,
    latitude double precision,
    longitude double precision,
    fonte text,
    updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cnpj_receita_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cnpj_receita_cache
FROM PUBLIC,
    anon,
    authenticated;
GRANT SELECT,
    INSERT,
    UPDATE ON TABLE public.cnpj_receita_cache TO service_role;
GRANT SELECT ON TABLE public.cnpj_receita_cache TO authenticated;
DROP POLICY IF EXISTS cnpj_receita_cache_read_auth ON public.cnpj_receita_cache;
CREATE POLICY cnpj_receita_cache_read_auth ON public.cnpj_receita_cache FOR
SELECT TO authenticated USING (true);
-- 2.2) Logs de auditoria por etapa (Cargas -> Receita -> Geocodificação -> Mapa 2D)
CREATE TABLE IF NOT EXISTS public.cobertura_audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
    carga_id uuid,
    idempotency_key uuid,
    cnpj text,
    etapa text NOT NULL,
    status text NOT NULL,
    mensagem text,
    detalhes jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cobertura_audit_empresa_created_idx ON public.cobertura_audit_logs (empresa_id, created_at DESC);
ALTER TABLE public.cobertura_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cobertura_audit_logs
FROM PUBLIC,
    anon,
    authenticated;
GRANT SELECT,
    INSERT ON TABLE public.cobertura_audit_logs TO authenticated,
    service_role;
DROP POLICY IF EXISTS cobertura_audit_tenant_access ON public.cobertura_audit_logs;
CREATE POLICY cobertura_audit_tenant_access ON public.cobertura_audit_logs FOR ALL TO authenticated USING (
    empresa_id::text = (auth.jwt()->'app_metadata'->>'empresa_id')
) WITH CHECK (
    empresa_id::text = (auth.jwt()->'app_metadata'->>'empresa_id')
);
-- 3) Áreas de atendimento adicionais além do município fiscal
CREATE TABLE IF NOT EXISTS public.areas_atendimento (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
    uf text NOT NULL,
    municipio text NOT NULL,
    bairros_foco text [] NOT NULL DEFAULT '{}',
    observacoes text,
    ativo boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT areas_atendimento_uf_check CHECK (uf ~ '^[A-Za-z]{2}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS areas_atendimento_empresa_mun_uidx ON public.areas_atendimento (empresa_id, lower(uf), lower(btrim(municipio)));
CREATE INDEX IF NOT EXISTS areas_atendimento_empresa_ativo_idx ON public.areas_atendimento (empresa_id, ativo);
ALTER TABLE public.areas_atendimento ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.areas_atendimento
FROM PUBLIC,
    anon,
    authenticated;
GRANT SELECT,
    INSERT,
    UPDATE,
    DELETE ON TABLE public.areas_atendimento TO authenticated;
DROP POLICY IF EXISTS areas_atendimento_tenant_access ON public.areas_atendimento;
CREATE POLICY areas_atendimento_tenant_access ON public.areas_atendimento FOR ALL TO authenticated USING (
    empresa_id::text = (auth.jwt()->'app_metadata'->>'empresa_id')
) WITH CHECK (
    empresa_id::text = (auth.jwt()->'app_metadata'->>'empresa_id')
);
-- 4) Feed de eventos de captura CNPJ via Mobile / Edge Function (persistência leve para histórico do painel Broadcast)
CREATE TABLE IF NOT EXISTS public.cobertura_eventos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
    cliente_id uuid REFERENCES public.clientes(id) ON DELETE
    SET NULL,
        cnpj text NOT NULL,
        razao_social text,
        nome_fantasia text,
        bairro text,
        cidade text,
        uf text,
        vendedor_id uuid,
        vendedor_nome text,
        origem text NOT NULL DEFAULT 'MOBILE',
        created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cobertura_eventos_empresa_created_idx ON public.cobertura_eventos (empresa_id, created_at DESC);
ALTER TABLE public.cobertura_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cobertura_eventos
FROM PUBLIC,
    anon,
    authenticated;
GRANT SELECT,
    INSERT ON TABLE public.cobertura_eventos TO authenticated;
DROP POLICY IF EXISTS cobertura_eventos_tenant_access ON public.cobertura_eventos;
CREATE POLICY cobertura_eventos_tenant_access ON public.cobertura_eventos FOR ALL TO authenticated USING (
    empresa_id::text = (auth.jwt()->'app_metadata'->>'empresa_id')
) WITH CHECK (
    empresa_id::text = (auth.jwt()->'app_metadata'->>'empresa_id')
);
-- 5) Índices compostos e parciais identificados na Auditoria de Performance
CREATE INDEX IF NOT EXISTS clientes_empresa_geo_idx ON public.clientes (
    empresa_id,
    upper(coalesce(uf, '')),
    lower(coalesce(cidade, '')),
    lower(coalesce(bairro, ''))
);
CREATE INDEX IF NOT EXISTS clientes_empresa_cpfcnpj_digits_idx ON public.clientes (
    empresa_id,
    regexp_replace(coalesce(cpf_cnpj, ''), '\D', '', 'g')
);
DO $$ BEGIN IF to_regclass('public.itens_os') IS NOT NULL THEN CREATE INDEX IF NOT EXISTS itens_os_empresa_created_idx ON public.itens_os (empresa_id, created_at DESC);
CREATE INDEX IF NOT EXISTS itens_os_empresa_os_idx ON public.itens_os (empresa_id, os_number);
CREATE INDEX IF NOT EXISTS itens_os_empresa_avulsos_idx ON public.itens_os (empresa_id, created_at DESC)
WHERE carga_id IS NULL;
END IF;
IF to_regclass('public.cargas_demandas') IS NOT NULL THEN CREATE INDEX IF NOT EXISTS cargas_demandas_empresa_criacao_idx ON public.cargas_demandas (empresa_id, data_criacao DESC);
CREATE INDEX IF NOT EXISTS cargas_demandas_empresa_vendedor_idx ON public.cargas_demandas (empresa_id, vendedor_id, data_criacao DESC);
CREATE INDEX IF NOT EXISTS cargas_demandas_empresa_geo_idx ON public.cargas_demandas (
    empresa_id,
    lower(coalesce(cidade, '')),
    lower(coalesce(bairro, ''))
);
CREATE INDEX IF NOT EXISTS cargas_demandas_empresa_status_idx ON public.cargas_demandas (empresa_id, lower(coalesce(status, '')));
END IF;
END $$;
-- 6) RPC agregada para Cobertura de Vendas + Mapa de Calor por Bairro + Recorrência Anual (1 chamada indexada em vez de varredura total no navegador)
CREATE OR REPLACE FUNCTION public.get_cobertura_vendas_resumo(
        p_mes integer DEFAULT EXTRACT(
            MONTH
            FROM now()
        )::integer,
        p_ano integer DEFAULT EXTRACT(
            YEAR
            FROM now()
        )::integer
    ) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog,
    public AS $rpc$
DECLARE v_empresa_id uuid;
v_mes integer := greatest(
    1,
    least(
        12,
        coalesce(
            p_mes,
            EXTRACT(
                MONTH
                FROM now()
            )::integer
        )
    )
);
v_ano integer := coalesce(
    p_ano,
    EXTRACT(
        YEAR
        FROM now()
    )::integer
);
v_fiscal jsonb := '{}'::jsonb;
v_areas jsonb := '[]'::jsonb;
v_bairros jsonb := '[]'::jsonb;
v_cargas_finalizadas jsonb := '[]'::jsonb;
v_vendidos_mes jsonb := '[]'::jsonb;
v_vencendo_mes jsonb := '[]'::jsonb;
v_eventos jsonb := '[]'::jsonb;
v_audit_logs jsonb := '[]'::jsonb;
BEGIN v_empresa_id := nullif(
    btrim(auth.jwt()->'app_metadata'->>'empresa_id'),
    ''
)::uuid;
IF v_empresa_id IS NULL THEN RAISE EXCEPTION 'Sessão sem empresa_id autenticado.';
END IF;
SELECT jsonb_build_object(
        'id',
        e.id,
        'nome_fantasia',
        coalesce(e.nome_fantasia, ''),
        'razao_social',
        coalesce(to_jsonb(e)->>'razao_social', ''),
        'cidade',
        coalesce(to_jsonb(e)->>'cidade', ''),
        'uf',
        upper(coalesce(to_jsonb(e)->>'uf', '')),
        'bairro',
        coalesce(to_jsonb(e)->>'bairro', ''),
        'endereco',
        coalesce(to_jsonb(e)->>'endereco', '')
    ) INTO v_fiscal
FROM public.empresas AS e
WHERE e.id = v_empresa_id
LIMIT 1;
SELECT coalesce(
        jsonb_agg(
            to_jsonb(a)
            ORDER BY a.uf ASC,
                a.municipio ASC
        ),
        '[]'::jsonb
    ) INTO v_areas
FROM public.areas_atendimento AS a
WHERE a.empresa_id = v_empresa_id;
SELECT coalesce(
        jsonb_agg(
            to_jsonb(ev)
            ORDER BY ev.created_at DESC
        ),
        '[]'::jsonb
    ) INTO v_eventos
FROM (
        SELECT id,
            cliente_id,
            cnpj,
            razao_social,
            nome_fantasia,
            bairro,
            cidade,
            uf,
            vendedor_nome,
            origem,
            created_at
        FROM public.cobertura_eventos
        WHERE empresa_id = v_empresa_id
        ORDER BY created_at DESC
        LIMIT 30
    ) AS ev;
SELECT coalesce(
        jsonb_agg(
            to_jsonb(al)
            ORDER BY al.created_at DESC
        ),
        '[]'::jsonb
    ) INTO v_audit_logs
FROM (
        SELECT id,
            carga_id,
            idempotency_key,
            cnpj,
            etapa,
            status,
            mensagem,
            created_at
        FROM public.cobertura_audit_logs
        WHERE empresa_id = v_empresa_id
        ORDER BY created_at DESC
        LIMIT 40
    ) AS al;
-- Agregação de calor por bairro/município (clientes + demandas + cargas finalizadas + itens vinculados)
WITH cli_geo AS (
    SELECT c.id,
        c.razao_social,
        c.nome_fantasia,
        c.cpf_cnpj,
        c.telefone,
        c.endereco,
        coalesce(
            nullif(btrim(c.bairro), ''),
            'Centro / Não informado'
        ) AS bairro,
        coalesce(
            nullif(btrim(c.cidade), ''),
            nullif(btrim(v_fiscal->>'cidade'), ''),
            'Município Fiscal'
        ) AS cidade,
        upper(
            coalesce(
                nullif(btrim(c.uf), ''),
                nullif(btrim(v_fiscal->>'uf'), ''),
                ''
            )
        ) AS uf,
        c.latitude,
        c.longitude,
        c.created_at
    FROM public.clientes AS c
    WHERE c.empresa_id = v_empresa_id
        AND c.ativo IS DISTINCT FROM false
),
itens_por_cli AS (
    SELECT i.cliente_id::text AS cliente_id_txt,
        count(*)::integer AS qtd_itens,
        max(i.created_at) AS ultimo_item
    FROM public.itens_os AS i
    WHERE i.empresa_id::text = v_empresa_id::text
        AND i.cliente_id IS NOT NULL
    GROUP BY i.cliente_id::text
),
dem_resolvidas AS (
    SELECT d.id,
        d.nota_fiscal,
        d.cliente,
        d.status,
        d.data_criacao,
        d.data_conclusao_oficina,
        d.itens,
        coalesce(nullif(btrim(d.bairro), ''), nullif(btrim(c_id.bairro), ''), nullif(btrim(c_nome.bairro), ''), nullif(btrim(c_os.bairro), ''), 'Não informado') AS bairro_resolvido,
        coalesce(nullif(btrim(d.cidade), ''), nullif(btrim(c_id.cidade), ''), nullif(btrim(c_nome.cidade), ''), nullif(btrim(c_os.cidade), ''), nullif(btrim(v_fiscal->>'cidade'), ''), 'Município Fiscal') AS cidade_resolvida,
        upper(coalesce(nullif(btrim(d.uf), ''), nullif(btrim(c_id.uf), ''), nullif(btrim(c_nome.uf), ''), nullif(btrim(c_os.uf), ''), nullif(btrim(v_fiscal->>'uf'), ''), '')) AS uf_resolvida,
        (
            SELECT coalesce(sum(greatest(1, coalesce(nullif(it->>'qtd', '')::integer, 1))), 0)::integer
            FROM jsonb_array_elements(coalesce(d.itens, '[]'::jsonb)) AS it
        ) AS qtd_extintores_carga,
        (lower(coalesce(d.status, '')) IN ('concluido', 'concluído')) AS eh_finalizada,
        coalesce(d.latitude, c_id.latitude, c_nome.latitude, c_os.latitude) AS lat_resolvida,
        coalesce(d.longitude, c_id.longitude, c_nome.longitude, c_os.longitude) AS lng_resolvida
    FROM public.cargas_demandas AS d
        LEFT JOIN cli_geo AS c_id ON c_id.id::text = d.cliente_id::text
        LEFT JOIN LATERAL (
            SELECT cg.*
            FROM cli_geo AS cg
            WHERE d.cliente_id IS NULL
                AND (
                    lower(btrim(coalesce(cg.nome_fantasia, ''))) = lower(btrim(coalesce(d.cliente, '')))
                    OR lower(btrim(coalesce(cg.razao_social, ''))) = lower(btrim(coalesce(d.cliente, '')))
                )
            LIMIT 1
        ) AS c_nome ON true
        LEFT JOIN LATERAL (
            SELECT os.cliente_id
            FROM public.ordens_servico AS os
            WHERE os.empresa_id::text = v_empresa_id::text
                AND (
                    os.numero_os::text = regexp_replace(coalesce(d.nota_fiscal, ''), '^OS-', '', 'i')
                    OR EXISTS (
                        SELECT 1
                        FROM public.itens_os AS ix
                        WHERE ix.empresa_id::text = v_empresa_id::text
                            AND ix.carga_id::text = d.id::text
                            AND ix.os_number::text = os.numero_os::text
                    )
                )
            LIMIT 1
        ) AS os_ref ON true
        LEFT JOIN cli_geo AS c_os ON c_os.id::text = os_ref.cliente_id::text
    WHERE d.empresa_id::text = v_empresa_id::text
),
dem_geo AS (
    SELECT dr.bairro_resolvido AS bairro,
        dr.cidade_resolvida AS cidade,
        dr.uf_resolvida AS uf,
        count(*)::integer AS qtd_demandas,
        count(*) FILTER (WHERE dr.eh_finalizada)::integer AS qtd_finalizadas,
        coalesce(sum(dr.qtd_extintores_carga) FILTER (WHERE dr.eh_finalizada), 0)::integer AS qtd_ext_finalizados,
        max(coalesce(dr.data_conclusao_oficina, dr.data_criacao)) AS ultima_demanda,
        avg(dr.lat_resolvida) AS lat,
        avg(dr.lng_resolvida) AS lng
    FROM dem_resolvidas AS dr
    GROUP BY 1,
        2,
        3
),
cli_agg AS (
    SELECT g.bairro,
        g.cidade,
        g.uf,
        count(*)::integer AS qtd_clientes,
        coalesce(sum(ic.qtd_itens), 0)::integer AS qtd_extintores,
        avg(g.latitude) AS lat,
        avg(g.longitude) AS lng,
        max(
            greatest(
                g.created_at,
                coalesce(ic.ultimo_item, g.created_at)
            )
        ) AS ultima_cli
    FROM cli_geo AS g
        LEFT JOIN itens_por_cli AS ic ON ic.cliente_id_txt = g.id::text
    GROUP BY g.bairro,
        g.cidade,
        g.uf
),
merged AS (
    SELECT coalesce(ca.bairro, dg.bairro) AS bairro,
        coalesce(ca.cidade, dg.cidade) AS cidade,
        coalesce(ca.uf, dg.uf) AS uf,
        coalesce(ca.qtd_clientes, 0) AS total_clientes,
        coalesce(dg.qtd_demandas, 0) AS total_demandas,
        coalesce(dg.qtd_finalizadas, 0) AS total_finalizados,
        greatest(coalesce(ca.qtd_extintores, 0), coalesce(dg.qtd_ext_finalizados, 0)) AS total_extintores,
        ca.lat,
        ca.lng,
        dg.lat AS dg_lat,
        dg.lng AS dg_lng,
        greatest(ca.ultima_cli, dg.ultima_demanda) AS ultimo_registro
    FROM cli_agg AS ca
        FULL OUTER JOIN dem_geo AS dg ON lower(ca.bairro) = lower(dg.bairro)
        AND lower(ca.cidade) = lower(dg.cidade)
        AND upper(ca.uf) = upper(dg.uf)
)
SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'bairro',
                m.bairro,
                'cidade',
                m.cidade,
                'uf',
                m.uf,
                'total_clientes',
                m.total_clientes,
                'total_demandas',
                m.total_demandas,
                'total_finalizados',
                m.total_finalizados,
                'total_extintores',
                m.total_extintores,
                'score_calor',
                (m.total_clientes * 2) + (m.total_demandas * 2) + (m.total_finalizados * 4) + m.total_extintores,
                'lat',
                coalesce(m.lat, m.dg_lat),
                'lng',
                coalesce(m.lng, m.dg_lng),
                'ultimo_registro',
                m.ultimo_registro
            )
            ORDER BY (
                    (m.total_clientes * 2) + (m.total_demandas * 2) + (m.total_finalizados * 4) + m.total_extintores
                ) DESC,
                m.bairro ASC
        ),
        '[]'::jsonb
    ) INTO v_bairros
FROM merged AS m;
-- Cargas FINALIZADAS (Controle de Cargas -> Cobertura de Vendas) com CNPJ e endereço
SELECT coalesce(
        jsonb_agg(
            row_fin
            ORDER BY row_fin->>'data_finalizacao' DESC
        ),
        '[]'::jsonb
    ) INTO v_cargas_finalizadas
FROM (
        SELECT jsonb_build_object(
                'id', d.id,
                'nota_fiscal', coalesce(d.nota_fiscal, '-'),
                'cliente', coalesce(d.cliente, 'Cliente'),
                'cliente_id', coalesce(d.cliente_id::text, c_nome.id::text, c_os.id::text),
                'cnpj', coalesce(nullif(btrim(d.cliente_cnpj), ''), nullif(btrim(c_id.cpf_cnpj), ''), nullif(btrim(c_nome.cpf_cnpj), ''), nullif(btrim(c_os.cpf_cnpj), ''), nullif(btrim(os_ref.cliente_cnpj), ''), ''),
                'endereco', coalesce(c_id.endereco, c_nome.endereco, c_os.endereco, os_ref.cliente_endereco, ''),
                'bairro', coalesce(nullif(btrim(d.bairro), ''), nullif(btrim(c_id.bairro), ''), nullif(btrim(c_nome.bairro), ''), nullif(btrim(c_os.bairro), ''), ''),
                'cidade', coalesce(nullif(btrim(d.cidade), ''), nullif(btrim(c_id.cidade), ''), nullif(btrim(c_nome.cidade), ''), nullif(btrim(c_os.cidade), ''), ''),
                'uf', upper(coalesce(nullif(btrim(d.uf), ''), nullif(btrim(c_id.uf), ''), nullif(btrim(c_nome.uf), ''), nullif(btrim(c_os.uf), ''), '')),
                'latitude', coalesce(d.latitude, c_id.latitude, c_nome.latitude, c_os.latitude),
                'longitude', coalesce(d.longitude, c_id.longitude, c_nome.longitude, c_os.longitude),
                'status_geo', coalesce(d.status_geo, 'PENDENTE'),
                'erro_geo', coalesce(d.erro_geo, ''),
                'itens', coalesce(d.itens, '[]'::jsonb),
                'qtd_extintores', (
                    SELECT coalesce(sum(greatest(1, coalesce(nullif(it->>'qtd', '')::integer, 1))), 0)::integer
                    FROM jsonb_array_elements(coalesce(d.itens, '[]'::jsonb)) AS it
                ),
                'vendedor_nome', coalesce(d.vendedor_nome, 'Oficina'),
                'data_finalizacao', coalesce(d.data_conclusao_oficina, d.data_criacao)
            ) AS row_fin
        FROM public.cargas_demandas AS d
            LEFT JOIN public.clientes AS c_id ON c_id.id::text = d.cliente_id::text AND c_id.empresa_id::text = v_empresa_id::text
            LEFT JOIN LATERAL (
                SELECT cg.id, cg.cpf_cnpj, cg.endereco, cg.bairro, cg.cidade, cg.uf, cg.latitude, cg.longitude
                FROM public.clientes AS cg
                WHERE cg.empresa_id::text = v_empresa_id::text
                    AND d.cliente_id IS NULL
                    AND (
                        lower(btrim(coalesce(cg.nome_fantasia, ''))) = lower(btrim(coalesce(d.cliente, '')))
                        OR lower(btrim(coalesce(cg.razao_social, ''))) = lower(btrim(coalesce(d.cliente, '')))
                    )
                LIMIT 1
            ) AS c_nome ON true
            LEFT JOIN LATERAL (
                SELECT os.cliente_id, os.cliente_cnpj, os.cliente_endereco
                FROM public.ordens_servico AS os
                WHERE os.empresa_id::text = v_empresa_id::text
                    AND (
                        os.numero_os::text = regexp_replace(coalesce(d.nota_fiscal, ''), '^OS-', '', 'i')
                        OR EXISTS (
                            SELECT 1
                            FROM public.itens_os AS ix
                            WHERE ix.empresa_id::text = v_empresa_id::text
                                AND ix.carga_id::text = d.id::text
                                AND ix.os_number::text = os.numero_os::text
                        )
                    )
                LIMIT 1
            ) AS os_ref ON true
            LEFT JOIN public.clientes AS c_os ON c_os.id::text = os_ref.cliente_id::text AND c_os.empresa_id::text = v_empresa_id::text
        WHERE d.empresa_id::text = v_empresa_id::text
            AND lower(coalesce(d.status, '')) IN ('concluido', 'concluído')
        ORDER BY coalesce(d.data_conclusao_oficina, d.data_criacao) DESC NULLS LAST
        LIMIT 200
    ) AS fin_sub;
-- Recorrência Anual (1): extintores lançados/vendidos em (p_mes, p_ano) -> agendar ano seguinte
IF to_regclass('public.itens_os') IS NOT NULL THEN
SELECT coalesce(
        jsonb_agg(
            row_data
            ORDER BY row_data->>'data_venda' DESC
        ),
        '[]'::jsonb
    ) INTO v_vendidos_mes
FROM (
        SELECT jsonb_build_object(
                'id',
                i.id,
                'os_number',
                i.os_number,
                'selo',
                coalesce(nullif(i.prefixo_selo, '') || '-', '') || coalesce(i.selo_inmetro::text, '-'),
                'nr_cilindro',
                coalesce(i.nr_cilindro, '-'),
                'tipo_carga',
                coalesce(i.tipo_carga, '-'),
                'capacidade',
                coalesce(i.capacidade, '-'),
                'status_servico',
                upper(
                    coalesce(
                        to_jsonb(i)->>'status_servico',
                        to_jsonb(i)->>'status',
                        'APROVADO'
                    )
                ),
                'data_venda',
                i.created_at,
                'prox_recarga',
                i.prox_recarga,
                'ano_agendamento',
                v_ano + 1,
                'vendedor',
                coalesce(
                    nullif(btrim(c.vendedor_nome), ''),
                    nullif(btrim(to_jsonb(i)->>'usuario_lancamento'), ''),
                    'Equipe'
                ),
                'cliente_id',
                coalesce(i.cliente_id::text, o.cliente_id::text),
                'cliente_nome',
                coalesce(
                    nullif(c.nome_fantasia, ''),
                    nullif(c.razao_social, ''),
                    nullif(o.cliente, ''),
                    'Cliente não vinculado'
                ),
                'cliente_telefone',
                coalesce(c.telefone, ''),
                'cliente_whatsapp',
                coalesce(nullif(btrim(c.whatsapp), ''), nullif(btrim(c.telefone), ''), ''),
                'bairro',
                coalesce(nullif(c.bairro, ''), 'Não informado'),
                'cidade',
                coalesce(nullif(c.cidade, ''), v_fiscal->>'cidade', ''),
                'uf',
                upper(
                    coalesce(nullif(c.uf, ''), v_fiscal->>'uf', '')
                )
            ) AS row_data
        FROM public.itens_os AS i
            LEFT JOIN LATERAL (
                SELECT os.cliente_id,
                    os.cliente
                FROM public.ordens_servico AS os
                WHERE os.empresa_id::text = i.empresa_id::text
                    AND os.numero_os::text = i.os_number::text
                ORDER BY os.data_abertura DESC NULLS LAST
                LIMIT 1
            ) AS o ON true
            LEFT JOIN public.clientes AS c ON c.id::text = coalesce(i.cliente_id::text, o.cliente_id::text)
            AND c.empresa_id::text = i.empresa_id::text
        WHERE i.empresa_id::text = v_empresa_id::text
            AND EXTRACT(
                MONTH
                FROM (i.created_at AT TIME ZONE 'America/Sao_Paulo')
            ) = v_mes
            AND EXTRACT(
                YEAR
                FROM (i.created_at AT TIME ZONE 'America/Sao_Paulo')
            ) = v_ano
        ORDER BY i.created_at DESC
        LIMIT 400
    ) AS sub;
-- Recorrência Anual (2): itens cuja próxima recarga (ano anterior -> agora) cai em (p_mes, p_ano)
SELECT coalesce(
        jsonb_agg(
            row_data
            ORDER BY row_data->>'prox_recarga' ASC
        ),
        '[]'::jsonb
    ) INTO v_vencendo_mes
FROM (
        SELECT jsonb_build_object(
                'id',
                i.id,
                'os_number',
                i.os_number,
                'selo',
                coalesce(nullif(i.prefixo_selo, '') || '-', '') || coalesce(i.selo_inmetro::text, '-'),
                'nr_cilindro',
                coalesce(i.nr_cilindro, '-'),
                'tipo_carga',
                coalesce(i.tipo_carga, '-'),
                'capacidade',
                coalesce(i.capacidade, '-'),
                'status_servico',
                upper(
                    coalesce(
                        to_jsonb(i)->>'status_servico',
                        to_jsonb(i)->>'status',
                        'APROVADO'
                    )
                ),
                'data_venda',
                i.created_at,
                'prox_recarga',
                i.prox_recarga,
                'vendedor',
                coalesce(
                    nullif(btrim(c.vendedor_nome), ''),
                    nullif(btrim(to_jsonb(i)->>'usuario_lancamento'), ''),
                    'Equipe'
                ),
                'cliente_id',
                coalesce(i.cliente_id::text, o.cliente_id::text),
                'cliente_nome',
                coalesce(
                    nullif(c.nome_fantasia, ''),
                    nullif(c.razao_social, ''),
                    nullif(o.cliente, ''),
                    'Cliente não vinculado'
                ),
                'cliente_telefone',
                coalesce(c.telefone, ''),
                'cliente_whatsapp',
                coalesce(nullif(btrim(c.whatsapp), ''), nullif(btrim(c.telefone), ''), ''),
                'bairro',
                coalesce(nullif(c.bairro, ''), 'Não informado'),
                'cidade',
                coalesce(nullif(c.cidade, ''), v_fiscal->>'cidade', ''),
                'uf',
                upper(
                    coalesce(nullif(c.uf, ''), v_fiscal->>'uf', '')
                )
            ) AS row_data
        FROM public.itens_os AS i
            LEFT JOIN LATERAL (
                SELECT os.cliente_id,
                    os.cliente
                FROM public.ordens_servico AS os
                WHERE os.empresa_id::text = i.empresa_id::text
                    AND os.numero_os::text = i.os_number::text
                ORDER BY os.data_abertura DESC NULLS LAST
                LIMIT 1
            ) AS o ON true
            LEFT JOIN public.clientes AS c ON c.id::text = coalesce(i.cliente_id::text, o.cliente_id::text)
            AND c.empresa_id::text = i.empresa_id::text
        WHERE i.empresa_id::text = v_empresa_id::text
            AND i.prox_recarga IS NOT NULL
            AND (
                (
                    i.prox_recarga::text ~ '^\d{4}-\d{2}'
                    AND substr(i.prox_recarga::text, 1, 7) = format('%s-%s', v_ano, lpad(v_mes::text, 2, '0'))
                )
                OR (
                    i.prox_recarga::text ~ '^\d{2}/\d{2}/\d{4}'
                    AND substr(i.prox_recarga::text, 4, 7) = format('%s/%s', lpad(v_mes::text, 2, '0'), v_ano)
                )
            )
        ORDER BY i.prox_recarga ASC
        LIMIT 400
    ) AS sub2;
END IF;
RETURN jsonb_build_object(
    'mes',
    v_mes,
    'ano',
    v_ano,
    'fiscal',
    coalesce(v_fiscal, '{}'::jsonb),
    'areas_atendimento',
    v_areas,
    'bairros_heatmap',
    v_bairros,
    'cargas_finalizadas',
    v_cargas_finalizadas,
    'vendidos_mes',
    v_vendidos_mes,
    'vencendo_mes',
    v_vencendo_mes,
    'eventos_recentes',
    v_eventos,
    'audit_logs',
    v_audit_logs
);
END;
$rpc$;
REVOKE ALL ON FUNCTION public.get_cobertura_vendas_resumo(integer, integer)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_cobertura_vendas_resumo(integer, integer) TO authenticated;
NOTIFY pgrst,
'reload schema';
COMMIT;