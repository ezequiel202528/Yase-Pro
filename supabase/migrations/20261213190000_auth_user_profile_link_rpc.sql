BEGIN;

CREATE OR REPLACE FUNCTION public.link_auth_user_profile(
    p_profile_id uuid,
    p_company_id uuid,
    p_previous_auth_user_id uuid,
    p_auth_user_id uuid
)
RETURNS TABLE (id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    IF p_profile_id IS NULL OR p_company_id IS NULL OR p_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'Dados obrigatórios ausentes para vincular a conta.';
    END IF;

    RETURN QUERY
    UPDATE public.usu_arios AS profile
    SET auth_user_id = p_auth_user_id,
        senha = 'AUTH_ONLY'
    WHERE profile.id = p_profile_id
        AND profile.empresa_id = p_company_id
        AND profile.auth_user_id IS NOT DISTINCT FROM p_previous_auth_user_id
    RETURNING profile.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.link_auth_user_profile(uuid, uuid, uuid, uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_auth_user_profile(uuid, uuid, uuid, uuid)
    TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
