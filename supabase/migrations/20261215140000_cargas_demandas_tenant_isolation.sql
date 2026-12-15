BEGIN;

DO $preflight$
BEGIN
    IF to_regclass('public.cargas_demandas') IS NULL THEN
        RAISE EXCEPTION
            'Migração cancelada: public.cargas_demandas não existe.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name = 'cargas_demandas'
            AND column_name = 'empresa_id'
    ) THEN
        RAISE EXCEPTION
            'Migração cancelada: public.cargas_demandas.empresa_id não existe.';
    END IF;
END;
$preflight$;

ALTER TABLE public.cargas_demandas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cargas_demandas
    FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.cargas_demandas
    TO authenticated;

DROP POLICY IF EXISTS cargas_demandas_tenant_access
    ON public.cargas_demandas;
CREATE POLICY cargas_demandas_tenant_access
    ON public.cargas_demandas
    FOR ALL
    TO authenticated
    USING (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    )
    WITH CHECK (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    );

DROP POLICY IF EXISTS cargas_demandas_tenant_scope
    ON public.cargas_demandas;
CREATE POLICY cargas_demandas_tenant_scope
    ON public.cargas_demandas
    AS RESTRICTIVE
    FOR ALL
    TO authenticated
    USING (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    )
    WITH CHECK (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    );

COMMIT;
