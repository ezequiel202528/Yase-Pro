BEGIN;

DO $preflight$
BEGIN
    IF to_regclass('public.clientes') IS NULL THEN
        RAISE EXCEPTION 'Migração cancelada: execute primeiro a migration 20261217233000_cadastro_clientes.sql.';
    END IF;
END;
$preflight$;

DO $add_cliente_refs$
DECLARE
    v_cli_id_type text;
BEGIN
    SELECT format_type(a.atttypid, a.atttypmod)
    INTO v_cli_id_type
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
        AND c.relname = 'clientes'
        AND a.attname = 'id'
        AND a.attnum > 0
        AND NOT a.attisdropped;

    IF v_cli_id_type IS NULL THEN
        v_cli_id_type := 'uuid';
    END IF;

    IF to_regclass('public.itens_os') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
                AND table_name = 'itens_os'
                AND column_name = 'cliente_id'
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.itens_os ADD COLUMN cliente_id %s REFERENCES public.clientes(id) ON DELETE SET NULL',
                v_cli_id_type
            );
        END IF;

        CREATE INDEX IF NOT EXISTS itens_os_empresa_cliente_idx
            ON public.itens_os (empresa_id, cliente_id);
    END IF;

    IF to_regclass('public.cargas_demandas') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
                AND table_name = 'cargas_demandas'
                AND column_name = 'cliente_id'
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.cargas_demandas ADD COLUMN cliente_id %s REFERENCES public.clientes(id) ON DELETE SET NULL',
                v_cli_id_type
            );
        END IF;
    END IF;
END;
$add_cliente_refs$;

NOTIFY pgrst, 'reload schema';

COMMIT;
