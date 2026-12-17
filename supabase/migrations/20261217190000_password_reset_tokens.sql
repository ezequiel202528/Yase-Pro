BEGIN;

DO $preflight$
BEGIN
    IF to_regclass('public.empresas') IS NULL
       OR to_regclass('public.usu_arios') IS NULL THEN
        RAISE EXCEPTION
            'Migração cancelada: public.empresas e/ou public.usu_arios não existem.';
    END IF;
END;
$preflight$;

ALTER TABLE public.usu_arios
    ADD COLUMN IF NOT EXISTS email text;

DO $check_unique_email$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.usu_arios
        WHERE email IS NOT NULL AND btrim(email) <> ''
        GROUP BY lower(btrim(email))
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION
            'Migração cancelada: existem e-mails duplicados em public.usu_arios.';
    END IF;
END;
$check_unique_email$;

CREATE UNIQUE INDEX IF NOT EXISTS usu_arios_email_uidx
    ON public.usu_arios (lower(btrim(email)))
    WHERE email IS NOT NULL AND btrim(email) <> '';

GRANT SELECT (email), UPDATE (email) ON TABLE public.usu_arios TO authenticated;

CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.usu_arios (id) ON DELETE CASCADE,
    empresa_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
    email text NOT NULL,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_tokens_user_created_idx
    ON public.password_reset_tokens (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS password_reset_tokens_expires_idx
    ON public.password_reset_tokens (expires_at);

ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.password_reset_tokens
    FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.find_user_for_password_reset(p_email text)
RETURNS TABLE (
    id uuid,
    empresa_id uuid,
    nome_completo text,
    codigo_id text,
    email text,
    nivel_permissao text,
    status text,
    auth_user_id uuid,
    nome_fantasia text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT
        u.id,
        u.empresa_id,
        u.nome_completo,
        u.codigo_id,
        lower(btrim(u.email)) AS email,
        u.nivel_permissao,
        u.status,
        u.auth_user_id,
        e.nome_fantasia
    FROM public.usu_arios AS u
    JOIN public.empresas AS e
        ON e.id = u.empresa_id
    WHERE u.email IS NOT NULL
        AND btrim(u.email) <> ''
        AND lower(btrim(u.email)) = lower(btrim(p_email))
    LIMIT 2;
$function$;

CREATE OR REPLACE FUNCTION public.consume_password_reset_token(p_token_hash text)
RETURNS TABLE (
    user_id uuid,
    empresa_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    v_user_id uuid;
    v_empresa_id uuid;
BEGIN
    IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
        RETURN;
    END IF;

    UPDATE public.password_reset_tokens AS t
    SET used_at = now()
    WHERE t.token_hash = lower(p_token_hash)
        AND t.used_at IS NULL
        AND t.expires_at > now()
    RETURNING t.user_id, t.empresa_id
    INTO v_user_id, v_empresa_id;

    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    UPDATE public.password_reset_tokens
    SET used_at = now()
    WHERE public.password_reset_tokens.user_id = v_user_id
        AND used_at IS NULL;

    RETURN QUERY SELECT v_user_id, v_empresa_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.find_user_for_password_reset(text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_user_for_password_reset(text)
    TO service_role;

REVOKE ALL ON FUNCTION public.consume_password_reset_token(text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_password_reset_token(text)
    TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
