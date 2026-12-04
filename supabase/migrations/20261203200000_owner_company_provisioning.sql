BEGIN;

DO $preflight$
DECLARE
    v_issues text;
    v_unknown_policies text;
BEGIN
    IF to_regclass('public.empresas') IS NULL
       OR to_regclass('public.usu_arios') IS NULL THEN
        RAISE EXCEPTION
            'Migração cancelada: public.empresas e/ou public.usu_arios não existem.';
    END IF;

    SELECT string_agg(
        format('%s.%s', required.table_name, required.column_name),
        ', '
    )
    INTO v_issues
    FROM (
        VALUES
            ('empresas', 'id', 'uuid'),
            ('empresas', 'cnpj', NULL),
            ('empresas', 'nome_fantasia', NULL),
            ('usu_arios', 'id', 'uuid'),
            ('usu_arios', 'empresa_id', 'uuid'),
            ('usu_arios', 'nome_completo', NULL),
            ('usu_arios', 'codigo_id', NULL),
            ('usu_arios', 'senha', NULL),
            ('usu_arios', 'nivel_permissao', NULL),
            ('usu_arios', 'status', NULL),
            ('usu_arios', 'permissoes_telas', NULL)
    ) AS required(table_name, column_name, expected_type)
    LEFT JOIN information_schema.columns AS actual
        ON actual.table_schema = 'public'
        AND actual.table_name = required.table_name
        AND actual.column_name = required.column_name
    WHERE actual.column_name IS NULL
        OR (
            required.expected_type IS NOT NULL
            AND actual.udt_name <> required.expected_type
        );

    IF v_issues IS NOT NULL THEN
        RAISE EXCEPTION
            'Migração cancelada: colunas ausentes ou tipos incompatíveis: %',
            v_issues;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name = 'usu_arios'
            AND column_name = 'auth_user_id'
            AND udt_name <> 'uuid'
    ) THEN
        RAISE EXCEPTION
            'Migração cancelada: usu_arios.auth_user_id já existe e não é UUID.';
    END IF;

    SELECT string_agg(
        format('%s.%s', tablename, policyname),
        ', '
    )
    INTO v_unknown_policies
    FROM pg_policies
    WHERE schemaname = 'public'
        AND tablename IN ('empresas', 'usu_arios')
        AND NOT (
            (
                tablename = 'empresas'
                AND policyname IN (
                    'empresas_select_tenant',
                    'empresas_update_manager',
                    'Acesso Total Empresas'
                )
            )
            OR
            (
                tablename = 'usu_arios'
                AND policyname IN (
                    'usu_arios_select_tenant',
                    'usu_arios_insert_manager',
                    'usu_arios_update_manager',
                    'usu_arios_delete_manager',
                    'Acesso Total Usuários'
                )
            )
        );

    IF v_unknown_policies IS NOT NULL THEN
        RAISE EXCEPTION
            'Migração cancelada: políticas existentes precisam ser revisadas antes de substituí-las: %',
            v_unknown_policies;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.empresas
        WHERE cnpj IS NOT NULL
        GROUP BY upper(regexp_replace(cnpj::text, '[^0-9A-Za-z]', '', 'g'))
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION
            'Migração cancelada: há CNPJs duplicados após normalização.';
    END IF;
END;
$preflight$;

ALTER TABLE public.usu_arios
    ADD COLUMN IF NOT EXISTS auth_user_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS usu_arios_auth_user_id_uidx
    ON public.usu_arios (auth_user_id)
    WHERE auth_user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS empresas_cnpj_normalizado_uidx
    ON public.empresas (
        upper(regexp_replace(cnpj::text, '[^0-9A-Za-z]', '', 'g'))
    )
    WHERE cnpj IS NOT NULL;

ALTER TABLE public.empresas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usu_arios ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.empresas
    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.usu_arios
    FROM PUBLIC, anon, authenticated;

DO $revoke_user_columns$
DECLARE
    v_column record;
BEGIN
    FOR v_column IN
        SELECT attname
        FROM pg_attribute
        WHERE attrelid = 'public.usu_arios'::regclass
            AND attnum > 0
            AND NOT attisdropped
    LOOP
        EXECUTE format(
            'REVOKE ALL PRIVILEGES (%I) ON TABLE public.usu_arios FROM PUBLIC, anon, authenticated',
            v_column.attname
        );
    END LOOP;
END;
$revoke_user_columns$;

GRANT SELECT, UPDATE ON TABLE public.empresas TO authenticated;

DO $grant_user_columns$
DECLARE
    v_column record;
BEGIN
    FOR v_column IN
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name = 'usu_arios'
            AND column_name IN (
                'id',
                'empresa_id',
                'nome_completo',
                'codigo_id',
                'nivel_permissao',
                'status',
                'permissoes_telas',
                'cargo',
                'perfil',
                'telefone'
            )
    LOOP
        EXECUTE format(
            'GRANT SELECT (%I) ON TABLE public.usu_arios TO authenticated',
            v_column.column_name
        );
    END LOOP;

    FOR v_column IN
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name = 'usu_arios'
            AND column_name IN (
                'nome_completo',
                'codigo_id',
                'nivel_permissao',
                'status',
                'permissoes_telas',
                'telefone'
            )
    LOOP
        EXECUTE format(
            'GRANT UPDATE (%I) ON TABLE public.usu_arios TO authenticated',
            v_column.column_name
        );
    END LOOP;
END;
$grant_user_columns$;

GRANT DELETE ON TABLE public.usu_arios TO authenticated;

CREATE OR REPLACE FUNCTION public.is_active_company_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.usu_arios AS manager
        WHERE manager.auth_user_id = auth.uid()
            AND manager.empresa_id::text =
                (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
            AND lower(coalesce(manager.status, '')) <> 'bloqueado'
            AND lower(coalesce(manager.nivel_permissao, ''))
                IN ('gestor', 'gerente', 'admin')
    );
$function$;

REVOKE ALL ON FUNCTION public.is_active_company_manager()
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_company_manager()
    TO authenticated;

DROP POLICY IF EXISTS "Acesso Total Empresas" ON public.empresas;
DROP POLICY IF EXISTS "Acesso Total Usuários" ON public.usu_arios;

DROP POLICY IF EXISTS empresas_select_tenant ON public.empresas;
DROP POLICY IF EXISTS empresas_update_manager ON public.empresas;
DROP POLICY IF EXISTS usu_arios_select_tenant ON public.usu_arios;
DROP POLICY IF EXISTS usu_arios_insert_manager ON public.usu_arios;
DROP POLICY IF EXISTS usu_arios_update_manager ON public.usu_arios;
DROP POLICY IF EXISTS usu_arios_delete_manager ON public.usu_arios;

CREATE POLICY empresas_select_tenant
    ON public.empresas
    FOR SELECT
    TO authenticated
    USING (
        id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    );

CREATE POLICY empresas_update_manager
    ON public.empresas
    FOR UPDATE
    TO authenticated
    USING (
        id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
        AND public.is_active_company_manager()
    )
    WITH CHECK (
        id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
        AND public.is_active_company_manager()
    );

CREATE POLICY usu_arios_select_tenant
    ON public.usu_arios
    FOR SELECT
    TO authenticated
    USING (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    );

CREATE POLICY usu_arios_update_manager
    ON public.usu_arios
    FOR UPDATE
    TO authenticated
    USING (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
        AND public.is_active_company_manager()
    )
    WITH CHECK (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
        AND public.is_active_company_manager()
    );

CREATE POLICY usu_arios_delete_manager
    ON public.usu_arios
    FOR DELETE
    TO authenticated
    USING (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
        AND public.is_active_company_manager()
    );

CREATE OR REPLACE FUNCTION public.provision_company_with_manager(
    p_cnpj text,
    p_nome_fantasia text,
    p_nome_gestor text,
    p_codigo_id text,
    p_auth_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_empresa_id uuid;
    v_usuario_id uuid;
BEGIN
    IF p_cnpj IS NULL OR p_cnpj !~ '^[0-9]{14}$' THEN
        RAISE EXCEPTION 'CNPJ inválido.';
    END IF;

    IF nullif(btrim(p_nome_fantasia), '') IS NULL
        OR nullif(btrim(p_nome_gestor), '') IS NULL
        OR nullif(btrim(p_codigo_id), '') IS NULL
        OR length(btrim(p_codigo_id)) > 40
        OR p_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'Dados obrigatórios ausentes ou inválidos.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM auth.users
        WHERE id = p_auth_user_id
    ) THEN
        RAISE EXCEPTION 'Usuário Auth informado não existe.';
    END IF;

    INSERT INTO public.empresas (cnpj, nome_fantasia)
    VALUES (p_cnpj, btrim(p_nome_fantasia))
    RETURNING id INTO v_empresa_id;

    INSERT INTO public.usu_arios (
        empresa_id,
        nome_completo,
        codigo_id,
        senha,
        nivel_permissao,
        status,
        permissoes_telas,
        auth_user_id
    )
    VALUES (
        v_empresa_id,
        btrim(p_nome_gestor),
        upper(btrim(p_codigo_id)),
        'AUTH_ONLY:' || pg_catalog.gen_random_uuid()::text,
        'Gestor',
        'ativo',
        '[]',
        p_auth_user_id
    )
    RETURNING id INTO v_usuario_id;

    RETURN jsonb_build_object(
        'empresa_id', v_empresa_id,
        'usuario_id', v_usuario_id
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rollback_company_provisioning(
    p_empresa_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF p_empresa_id IS NULL THEN
        RETURN;
    END IF;

    DELETE FROM public.usu_arios
    WHERE empresa_id = p_empresa_id;

    DELETE FROM public.empresas
    WHERE id = p_empresa_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.provision_company_with_manager(
    text, text, text, text, uuid
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rollback_company_provisioning(uuid)
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.provision_company_with_manager(
    text, text, text, text, uuid
) TO service_role;
GRANT EXECUTE ON FUNCTION public.rollback_company_provisioning(uuid)
    TO service_role;

CREATE TABLE IF NOT EXISTS public.auth_login_attempts (
    key_hash text PRIMARY KEY,
    window_started_at timestamptz NOT NULL,
    attempt_count integer NOT NULL CHECK (attempt_count >= 0)
);

DO $rate_table_check$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name = 'auth_login_attempts'
            AND column_name = 'key_hash'
            AND udt_name = 'text'
    ) OR NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name = 'auth_login_attempts'
            AND column_name = 'window_started_at'
            AND udt_name = 'timestamptz'
    ) OR NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name = 'auth_login_attempts'
            AND column_name = 'attempt_count'
            AND udt_name = 'int4'
    ) THEN
        RAISE EXCEPTION
            'Migração cancelada: public.auth_login_attempts existe com estrutura incompatível.';
    END IF;
END;
$rate_table_check$;

ALTER TABLE public.auth_login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_login_attempts
    FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.check_auth_login_rate_limit(p_key_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_attempt_count integer;
BEGIN
    IF p_key_hash IS NULL OR p_key_hash !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'Chave de limite de tentativas inválida.';
    END IF;

    DELETE FROM public.auth_login_attempts
    WHERE window_started_at < now() - interval '1 day';

    INSERT INTO public.auth_login_attempts (
        key_hash,
        window_started_at,
        attempt_count
    )
    VALUES (p_key_hash, now(), 1)
    ON CONFLICT (key_hash) DO UPDATE
    SET window_started_at = CASE
            WHEN public.auth_login_attempts.window_started_at
                <= now() - interval '10 minutes'
            THEN now()
            ELSE public.auth_login_attempts.window_started_at
        END,
        attempt_count = CASE
            WHEN public.auth_login_attempts.window_started_at
                <= now() - interval '10 minutes'
            THEN 1
            ELSE public.auth_login_attempts.attempt_count + 1
        END
    RETURNING attempt_count INTO v_attempt_count;

    RETURN v_attempt_count <= 10;
END;
$function$;

REVOKE ALL ON FUNCTION public.check_auth_login_rate_limit(text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_auth_login_rate_limit(text)
    TO service_role;

COMMIT;
