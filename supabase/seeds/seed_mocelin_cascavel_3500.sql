
BEGIN;

DO $seed_mocelin$
DECLARE
    -- Opcional: preencha só dígitos (ex: '12345678000199') se quiser forçar um CNPJ específico
    v_cnpj_override text := NULL;

    v_empresa_id uuid;
    v_empresa_nome text;
    v_remessa_id uuid;
    v_prefixo text;
    v_selo_inicio bigint;
    v_selo_fim bigint;
    v_qtd_selos bigint;
    v_primeiro_selo bigint;

    v_nova_os text;
    v_mes_ref text;
    v_cod_base integer;
    v_fab_id bigint;
    v_vendedor_id uuid;
    v_vendedor_nome text := 'Vendedor Cascavel';

    v_total_clientes constant integer := 1050;
    v_total_extintores constant integer := 3500;

    -- Bairros reais de Cascavel/PR distribuídos nas 5 regiões (Centro, Sul, Oeste, Leste, Norte)
    -- Pesos crescentes do Norte (azul mais claro) ao Centro/Sul (azul mais escuro)
    v_bairros text[] := ARRAY[
        -- CENTRO (índices 1..5) — maior densidade -> Azul Eleitoral Escuro
        'Centro', 'Cancelli', 'Neva', 'Ciro Nardi', 'Country',
        -- SUL (índices 6..10) — alta densidade -> Azul Forte
        'Universitário', 'Maria Luiza', 'Santa Felicidade', 'Guarujá', '14 de Novembro',
        -- OESTE (índices 11..15) — densidade média -> Azul Médio
        'Coqueiral', 'Esmeralda', 'Alto Alegre', 'Santo Onofre', 'Pioneiros Catarinenses',
        -- LESTE (índices 16..19) — densidade média -> Azul Médio
        'Cataratas', 'Brasília', 'São Cristóvão', 'Parque Verde',
        -- NORTE (índices 20..25) — menor volume -> Azul Claro
        'Brasmadeira', 'Floresta', 'Interlagos', 'Morumbi', 'Periolo', 'Riviera'
    ];
    v_lats double precision[] := ARRAY[
        -24.9555, -24.9498, -24.9628, -24.9512, -24.9605,
        -24.9832, -24.9720, -24.9885, -24.9910, -24.9795,
        -24.9562, -24.9615, -24.9445, -24.9678, -24.9712,
        -24.9540, -24.9422, -24.9475, -24.9610,
        -24.9185, -24.9145, -24.9210, -24.9265, -24.9310, -24.9090
    ];
    v_lngs double precision[] := ARRAY[
        -53.4552, -53.4628, -53.4660, -53.4435, -53.4602,
        -53.4465, -53.4550, -53.4705, -53.4925, -53.4615,
        -53.4795, -53.5045, -53.4940, -53.4855, -53.4888,
        -53.4125, -53.4285, -53.4205, -53.4310,
        -53.4420, -53.4295, -53.4590, -53.4145, -53.4360, -53.4525
    ];

    v_prefixos_emp text[] := ARRAY[
        'SUPERMERCADO', 'TRANSPORTADORA', 'INDÚSTRIA', 'CONDOMÍNIO',
        'CLÍNICA', 'METALÚRGICA', 'ATACADO', 'AGROPECUÁRIA',
        'POSTO', 'COMERCIAL', 'CONSTRUTORA', 'OFICINA'
    ];
    v_tipos_ext text[] := ARRAY['PQS-ABC', 'PQS-ABC', 'PQS-BC', 'AP', 'CO2', 'EM'];
    v_caps_ext  text[] := ARRAY['4 KG',    '6 KG',    '4 KG',   '10 L', '6 KG', '10 L'];
    v_nbrs_ext  text[] := ARRAY['NBR 15808', 'NBR 15808', 'NBR 15808', 'NBR 15808', 'NBR 15809', 'NBR 15808'];

    v_i integer;
    v_b_idx integer;
    v_rand_pick integer;
    v_cnpj_raw text;
    v_cnpj_fmt text;
    v_base12 text;
    v_sum integer;
    v_rem integer;
    v_d1 integer;
    v_d2 integer;
    v_k integer;
    v_w1 integer[] := ARRAY[5,4,3,2,9,8,7,6,5,4,3,2];
    v_w2 integer[] := ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2];

    v_cli_ids uuid[] := ARRAY[]::uuid[];
    v_carga_ids uuid[] := ARRAY[]::uuid[];
    v_cli_id uuid;
    v_carga_id uuid;
    v_razao text;
    v_bairro text;
    v_lat double precision;
    v_lng double precision;
    v_wpp text;
    v_ext_idx integer;
    v_selo_atual bigint;
    v_tipo_idx integer;
    v_status_item text;
    v_nivel_item integer;
    v_created_ts timestamptz;
BEGIN
    IF to_regclass('public.empresas') IS NULL
       OR to_regclass('public.clientes') IS NULL
       OR to_regclass('public.ordens_servico') IS NULL
       OR to_regclass('public.itens_os') IS NULL
       OR to_regclass('public.rem_essas') IS NULL THEN
        RAISE EXCEPTION 'Tabelas obrigatórias ausentes. Execute as migrations antes deste seed.';
    END IF;

    -- 1) Localiza a empresa Mocelin
    IF NULLIF(btrim(coalesce(v_cnpj_override, '')), '') IS NOT NULL THEN
        SELECT id, coalesce(nullif(nome_fantasia, ''), razao_social, 'Mocelin')
        INTO v_empresa_id, v_empresa_nome
        FROM public.empresas
        WHERE regexp_replace(coalesce(cnpj, ''), '\D', '', 'g') = regexp_replace(v_cnpj_override, '\D', '', 'g')
        LIMIT 1;
    ELSE
        SELECT id, coalesce(nullif(nome_fantasia, ''), razao_social, 'Mocelin')
        INTO v_empresa_id, v_empresa_nome
        FROM public.empresas
        WHERE lower(coalesce(nome_fantasia, '') || ' ' || coalesce(razao_social, '')) LIKE '%mocelin%'
        ORDER BY created_at ASC NULLS LAST
        LIMIT 1;
    END IF;

    IF v_empresa_id IS NULL THEN
        RAISE EXCEPTION 'Empresa "Mocelin" não encontrada em public.empresas. Informe o CNPJ em v_cnpj_override no topo do script.';
    END IF;

    -- 2) Localiza (ou cria) a remessa ABERTO atual e reserva selos sequenciais sem colisão
    SELECT id, prefixo, selo_inicio, selo_fim, qtd_selos
    INTO v_remessa_id, v_prefixo, v_selo_inicio, v_selo_fim, v_qtd_selos
    FROM public.rem_essas
    WHERE empresa_id = v_empresa_id
      AND upper(coalesce(status_lote, '')) = 'ABERTO'
    ORDER BY created_at DESC NULLS LAST
    LIMIT 1;

    IF v_remessa_id IS NULL THEN
        v_prefixo := 'M';
        v_selo_inicio := 10001;
        v_qtd_selos := 10000;
        v_selo_fim := v_selo_inicio + v_qtd_selos - 1;
        INSERT INTO public.rem_essas (
            empresa_id, data_rec, tipo_selo, selo_inicio, selo_fim, qtd_selos, prefixo, documento, status_lote
        ) VALUES (
            v_empresa_id, CURRENT_DATE, 'NUMÉRICO', v_selo_inicio, v_selo_fim, v_qtd_selos, v_prefixo, 'REM-MOCELIN-001', 'ABERTO'
        )
        RETURNING id INTO v_remessa_id;
    END IF;

    SELECT coalesce(
        max(CASE WHEN selo_inmetro::text ~ '^\d+$' THEN selo_inmetro::bigint ELSE NULL END),
        v_selo_inicio - 1
    ) + 1
    INTO v_primeiro_selo
    FROM public.itens_os
    WHERE empresa_id = v_empresa_id
      AND upper(coalesce(prefixo_selo, '')) = upper(coalesce(v_prefixo, ''));

    IF v_primeiro_selo < v_selo_inicio THEN
        v_primeiro_selo := v_selo_inicio;
    END IF;

    -- Se a remessa aberta atual tiver menos de 3.500 selos livres no intervalo, expande o limite final
    IF (v_primeiro_selo + v_total_extintores - 1) > v_selo_fim THEN
        v_selo_fim := v_primeiro_selo + v_total_extintores + 1500;
        v_qtd_selos := (v_selo_fim - v_selo_inicio) + 1;
        UPDATE public.rem_essas
        SET selo_fim = v_selo_fim,
            qtd_selos = v_qtd_selos
        WHERE id = v_remessa_id
          AND empresa_id = v_empresa_id;
    END IF;

    -- 3) Pega próximo número sequencial de OS e abre 1 nova OS ABERTA
    SELECT (
        coalesce(
            max(CASE WHEN numero_os::text ~ '^\d+$' THEN numero_os::bigint ELSE NULL END),
            1000
        ) + 1
    )::text
    INTO v_nova_os
    FROM public.ordens_servico
    WHERE empresa_id = v_empresa_id;

    v_mes_ref := (ARRAY[
        'JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO',
        'JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'
    ])[EXTRACT(MONTH FROM (now() AT TIME ZONE 'America/Sao_Paulo'))::integer];

    INSERT INTO public.ordens_servico (
        empresa_id, numero_os, cod_cliente, cliente, mes_referencia, status, data_abertura
    ) VALUES (
        v_empresa_id,
        v_nova_os,
        0,
        'ATENDIMENTO CASCAVEL - DEMO (' || v_total_extintores || ' EXTINTORES)',
        v_mes_ref,
        'ABERTA',
        now()
    );

    -- Fabricante e vendedor opcionais
    IF to_regclass('public.fabricantes') IS NOT NULL THEN
        SELECT id INTO v_fab_id FROM public.fabricantes ORDER BY id ASC LIMIT 1;
    END IF;
    IF to_regclass('public.vendedores') IS NOT NULL THEN
        SELECT id, coalesce(
            nullif(to_jsonb(v)->>'nome_completo', ''),
            nullif(to_jsonb(v)->>'nome', ''),
            nullif(to_jsonb(v)->>'vendedor_nome', ''),
            'Vendedor Cascavel'
        )
        INTO v_vendedor_id, v_vendedor_nome
        FROM public.vendedores AS v
        WHERE v.empresa_id = v_empresa_id
        ORDER BY v.created_at ASC NULLS LAST
        LIMIT 1;
    END IF;

    SELECT coalesce(max(codigo_cliente), 0) INTO v_cod_base
    FROM public.clientes
    WHERE empresa_id = v_empresa_id;

    -- 4) Gera 1.050 clientes com CNPJs válidos espalhados por Cascavel/PR + cargas finalizadas
    FOR v_i IN 1..v_total_clientes LOOP
        -- Distribuição proposital: Centro (~28%), Sul (~25%), Oeste (~20%), Leste (~17%), Norte (~10%)
        v_rand_pick := ((v_i * 37) % 100);
        IF v_rand_pick < 28 THEN
            v_b_idx := 1 + (v_i % 5);        -- Centro (1..5)
        ELSIF v_rand_pick < 53 THEN
            v_b_idx := 6 + (v_i % 5);        -- Sul (6..10)
        ELSIF v_rand_pick < 73 THEN
            v_b_idx := 11 + (v_i % 5);       -- Oeste (11..15)
        ELSIF v_rand_pick < 90 THEN
            v_b_idx := 16 + (v_i % 4);       -- Leste (16..19)
        ELSE
            v_b_idx := 20 + (v_i % 6);       -- Norte (20..25) — menos vendido -> azul claro
        END IF;

        v_bairro := v_bairros[v_b_idx];
        v_lat := v_lats[v_b_idx] + (((v_i * 73) % 100) - 50) * 0.00011;
        v_lng := v_lngs[v_b_idx] + (((v_i * 41) % 100) - 50) * 0.00011;

        -- Gera CNPJ válido via Módulo 11 (8 dígitos raiz única + 0001 + 2 dígitos verificadores)
        v_base12 := lpad((70000000 + v_cod_base + v_i)::text, 8, '0') || '0001';
        v_sum := 0;
        FOR v_k IN 1..12 LOOP
            v_sum := v_sum + substring(v_base12, v_k, 1)::integer * v_w1[v_k];
        END LOOP;
        v_rem := v_sum % 11;
        v_d1 := CASE WHEN v_rem < 2 THEN 0 ELSE 11 - v_rem END;

        v_sum := 0;
        FOR v_k IN 1..12 LOOP
            v_sum := v_sum + substring(v_base12, v_k, 1)::integer * v_w2[v_k];
        END LOOP;
        v_sum := v_sum + v_d1 * v_w2[13];
        v_rem := v_sum % 11;
        v_d2 := CASE WHEN v_rem < 2 THEN 0 ELSE 11 - v_rem END;

        v_cnpj_raw := v_base12 || v_d1::text || v_d2::text;
        v_cnpj_fmt := format(
            '%s.%s.%s/%s-%s',
            substring(v_cnpj_raw, 1, 2),
            substring(v_cnpj_raw, 3, 3),
            substring(v_cnpj_raw, 6, 3),
            substring(v_cnpj_raw, 9, 4),
            substring(v_cnpj_raw, 13, 2)
        );

        v_razao := v_prefixos_emp[1 + ((v_i - 1) % array_length(v_prefixos_emp, 1))]
                   || ' ' || upper(v_bairro) || ' #' || lpad(v_i::text, 4, '0') || ' LTDA';
        v_wpp := format('(45) 99%s-%s', lpad(((100 + v_i) % 900 + 100)::text, 3, '0'), lpad(((1000 + v_i * 7) % 9000 + 1000)::text, 4, '0'));

        INSERT INTO public.clientes (
            empresa_id, codigo_cliente, razao_social, nome_fantasia, cpf_cnpj,
            endereco, logradouro, numero, bairro, cidade, uf, cidade_uf, cep,
            telefone, whatsapp, vendedor_id, vendedor_nome,
            latitude, longitude, origem_captura, ativo, created_at, updated_at
        ) VALUES (
            v_empresa_id,
            v_cod_base + v_i,
            v_razao,
            v_razao,
            v_cnpj_fmt,
            'AV. BRASIL, Nº ' || (100 + v_i) || ' - ' || upper(v_bairro),
            'AV. BRASIL',
            (100 + v_i)::text,
            v_bairro,
            'Cascavel',
            'PR',
            'CASCAVEL - PR',
            '8580' || lpad((v_i % 9000)::text, 4, '0'),
            v_wpp,
            v_wpp,
            v_vendedor_id,
            v_vendedor_nome,
            v_lat,
            v_lng,
            'SEED_CASCAVEL',
            true,
            now() - ((v_i % 15) || ' days')::interval,
            now()
        )
        RETURNING id INTO v_cli_id;

        v_cli_ids := array_append(v_cli_ids, v_cli_id);

        INSERT INTO public.cargas_demandas (
            empresa_id, vendedor_id, vendedor_nome, nota_fiscal, cliente,
            cliente_id, cliente_cnpj, endereco_fiscal, bairro, cidade, uf, cep,
            latitude, longitude, status_geo, itens, status, data_criacao, data_conclusao_oficina
        ) VALUES (
            v_empresa_id,
            v_vendedor_id,
            v_vendedor_nome,
            'OS-' || v_nova_os,
            v_razao,
            v_cli_id,
            v_cnpj_fmt,
            'AV. BRASIL, Nº ' || (100 + v_i) || ', ' || v_bairro,
            v_bairro,
            'Cascavel',
            'PR',
            '8580' || lpad((v_i % 9000)::text, 4, '0'),
            v_lat,
            v_lng,
            'MAPEADO',
            jsonb_build_array(jsonb_build_object('tipo', 'PQS-ABC 4 KG', 'qtd', CASE WHEN v_i <= 350 THEN 4 ELSE 3 END)),
            'concluido',
            now() - ((v_i % 15) || ' days')::interval,
            now() - ((v_i % 10) || ' hours')::interval
        )
        RETURNING id INTO v_carga_id;

        v_carga_ids := array_append(v_carga_ids, v_carga_id);
    END LOOP;

    -- 5) Insere 3.500 extintores na nova OS utilizando os selos sequenciais da remessa atual
    FOR v_ext_idx IN 1..v_total_extintores LOOP
        v_i := 1 + ((v_ext_idx - 1) % v_total_clientes);
        -- Mantém peso menor nos bairros do Norte (recebem menos extintores extras)
        IF v_ext_idx > (v_total_clientes * 3) AND (((v_i * 37) % 100) >= 90) THEN
            v_i := 1 + (v_ext_idx % 300);
        END IF;

        v_selo_atual := v_primeiro_selo + (v_ext_idx - 1);
        v_tipo_idx := 1 + ((v_ext_idx - 1) % array_length(v_tipos_ext, 1));
        v_status_item := CASE
            WHEN v_ext_idx % 100 = 0 THEN 'INUTILIZADO'
            WHEN v_ext_idx % 25 = 0 THEN 'REPROVADO'
            WHEN v_ext_idx % 6 = 0 THEN 'NOVO'
            ELSE 'APROVADO'
        END;
        v_nivel_item := CASE WHEN v_ext_idx % 4 = 0 THEN 3 ELSE 2 END;
        v_created_ts := now() - ((v_ext_idx % 12) || ' hours')::interval;

        INSERT INTO public.itens_os (
            empresa_id, os_number, cliente_id, carga_id, nota_fiscal,
            prefixo_selo, selo_inmetro, cod_barras, nr_cilindro, fabricante_id,
            nbr, tipo_carga, capacidade, ano_fab, ult_reteste, prox_reteste, prox_recarga,
            nivel_manutencao, status_servico, usuario_lancamento, usuario_alteracao,
            etiqueta_impressa, created_at, updated_at
        ) VALUES (
            v_empresa_id,
            v_nova_os,
            v_cli_ids[v_i],
            v_carga_ids[v_i],
            'OS-' || v_nova_os,
            v_prefixo,
            v_selo_atual,
            '21' || lpad(v_selo_atual::text, 6, '0'),
            lpad((100000 + v_ext_idx)::text, 6, '0'),
            v_fab_id,
            v_nbrs_ext[v_tipo_idx],
            v_tipos_ext[v_tipo_idx],
            v_caps_ext[v_tipo_idx],
            2018 + (v_ext_idx % 8),
            2021 + (v_ext_idx % 5),
            2026 + (v_ext_idx % 5),
            (CURRENT_DATE + interval '1 year')::date,
            v_nivel_item,
            v_status_item,
            v_vendedor_nome,
            v_vendedor_nome,
            false,
            v_created_ts,
            v_created_ts
        );
    END LOOP;

    RAISE NOTICE 'Seed concluído para "%" (empresa_id=%): % clientes em Cascavel/PR, Nova OS #%, % extintores (Selos %-% até %-%).',
        v_empresa_nome, v_empresa_id, v_total_clientes, v_nova_os, v_total_extintores, v_prefixo, v_primeiro_selo, v_prefixo, (v_primeiro_selo + v_total_extintores - 1);
END
$seed_mocelin$;

COMMIT;
