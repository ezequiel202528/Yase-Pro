BEGIN;

CREATE TABLE IF NOT EXISTS public.admin_activity (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id uuid NOT NULL,
    actor_auth_user_id uuid,
    actor_name text NOT NULL,
    source text NOT NULL CHECK (source IN ('data', 'access', 'view')),
    action text NOT NULL,
    entity_table text,
    record_id text,
    record_ids text[] NOT NULL DEFAULT '{}',
    record_count integer NOT NULL DEFAULT 0 CHECK (record_count >= 0),
    page text,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_activity
    ADD COLUMN IF NOT EXISTS record_ids text[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS record_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS admin_activity_company_created_idx
    ON public.admin_activity (company_id, created_at DESC, id DESC);

ALTER TABLE public.admin_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_activity FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.admin_activity TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.admin_activity_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.capture_admin_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_row jsonb;
    v_claims jsonb;
    v_company_text text;
    v_company_id uuid;
    v_actor_id uuid;
    v_actor_name text;
    v_role text;
    v_headers jsonb;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_row := to_jsonb(OLD);
    ELSE
        v_row := to_jsonb(NEW);
    END IF;

    v_company_text := coalesce(
        v_row ->> 'empresa_id',
        v_row ->> 'id_empresa',
        v_row ->> 'company_id'
    );
    IF TG_TABLE_NAME = 'empresas' THEN
        v_company_text := v_row ->> 'id';
    END IF;

    v_claims := coalesce(
        nullif(current_setting('request.jwt.claims', true), ''),
        '{}'
    )::jsonb;
    IF v_company_text IS NULL
        OR v_company_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        v_company_text := v_claims #>> '{app_metadata,empresa_id}';
    END IF;
    IF v_company_text IS NULL
        OR v_company_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        IF TG_OP = 'DELETE' THEN
            RETURN OLD;
        END IF;
        RETURN NEW;
    END IF;
    v_company_id := v_company_text::uuid;

    v_actor_id := auth.uid();
    v_actor_name := NULL;
    v_role := coalesce(v_claims ->> 'role', current_setting('request.jwt.claim.role', true));
    IF v_actor_id IS NULL AND v_role = 'service_role' THEN
        v_headers := coalesce(
            nullif(current_setting('request.headers', true), ''),
            '{}'
        )::jsonb;
        IF v_headers ->> 'x-admin-actor-id'
            ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            v_actor_id := (v_headers ->> 'x-admin-actor-id')::uuid;
        END IF;
        v_actor_name := nullif(btrim(v_headers ->> 'x-admin-actor-name'), '');
    END IF;
    IF v_actor_id IS NOT NULL AND v_actor_name IS NULL THEN
        SELECT nullif(btrim(profile.nome_completo), '')
        INTO v_actor_name
        FROM public.usu_arios AS profile
        WHERE profile.auth_user_id = v_actor_id
        LIMIT 1;
        v_actor_name := coalesce(v_actor_name, 'Usuário');
    END IF;
    v_actor_name := coalesce(v_actor_name, 'Sistema');

    INSERT INTO public.admin_activity (
        company_id,
        actor_auth_user_id,
        actor_name,
        source,
        action,
        entity_table,
        record_id,
        record_ids,
        record_count
    )
    VALUES (
        v_company_id,
        v_actor_id,
        v_actor_name,
        'data',
        TG_OP,
        TG_TABLE_NAME,
        v_row ->> 'id',
        CASE
            WHEN v_row ->> 'id' IS NULL THEN '{}'::text[]
            ELSE ARRAY[v_row ->> 'id']
        END,
        CASE WHEN v_row ->> 'id' IS NULL THEN 0 ELSE 1 END
    );

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$function$;

DO $install_audit_triggers$
DECLARE
    v_table_name text;
BEGIN
    FOR v_table_name IN
        SELECT DISTINCT table_info.table_name
        FROM information_schema.tables AS table_info
        WHERE table_info.table_schema = 'public'
            AND table_info.table_type = 'BASE TABLE'
            AND table_info.table_name NOT IN ('admin_activity', 'auth_login_attempts')
            AND (
                table_info.table_name = 'empresas'
                OR EXISTS (
                    SELECT 1
                    FROM information_schema.columns AS table_column
                    WHERE table_column.table_schema = table_info.table_schema
                        AND table_column.table_name = table_info.table_name
                        AND table_column.column_name IN ('empresa_id', 'id_empresa', 'company_id')
                )
            )
    LOOP
        EXECUTE format(
            'DROP TRIGGER IF EXISTS admin_activity_audit_changes ON public.%I',
            v_table_name
        );
        EXECUTE format(
            'CREATE TRIGGER admin_activity_audit_changes
             AFTER INSERT OR UPDATE OR DELETE ON public.%I
             FOR EACH ROW EXECUTE FUNCTION public.capture_admin_activity()',
            v_table_name
        );
    END LOOP;
END;
$install_audit_triggers$;

REVOKE ALL ON FUNCTION public.capture_admin_activity() FROM PUBLIC, anon, authenticated;

COMMIT;
