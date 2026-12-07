BEGIN;

DO $preflight$
DECLARE
    v_missing text;
BEGIN
    IF to_regclass('public.ordens_servico') IS NULL
        OR to_regclass('public.itens_os') IS NULL
        OR to_regclass('public.rem_essas') IS NULL THEN
        RAISE EXCEPTION
            'Migração cancelada: ordens_servico, itens_os e rem_essas precisam existir.';
    END IF;

    SELECT string_agg(required.table_name || '.' || required.column_name, ', ')
    INTO v_missing
    FROM (
        VALUES
            ('ordens_servico', 'numero_os', NULL),
            ('itens_os', 'os_number', NULL),
            ('itens_os', 'empresa_id', 'uuid')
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

    IF v_missing IS NOT NULL THEN
        RAISE EXCEPTION
            'Migração cancelada: colunas ausentes ou incompatíveis: %',
            v_missing;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name IN ('ordens_servico', 'rem_essas')
            AND column_name = 'empresa_id'
            AND udt_name <> 'uuid'
    ) THEN
        RAISE EXCEPTION
            'Migração cancelada: ordens_servico.empresa_id e rem_essas.empresa_id devem ser UUID.';
    END IF;
END;
$preflight$;

ALTER TABLE public.ordens_servico
    ADD COLUMN IF NOT EXISTS empresa_id uuid;
ALTER TABLE public.rem_essas
    ADD COLUMN IF NOT EXISTS empresa_id uuid;

WITH unique_os_headers AS (
    SELECT numero_os::text AS os_number
    FROM public.ordens_servico
    WHERE numero_os IS NOT NULL
    GROUP BY numero_os::text
    HAVING count(*) = 1
),
unique_item_companies AS (
    SELECT
        os_number::text AS os_number,
        min(empresa_id::text)::uuid AS empresa_id
    FROM public.itens_os
    WHERE os_number IS NOT NULL
        AND empresa_id IS NOT NULL
    GROUP BY os_number::text
    HAVING count(DISTINCT empresa_id) = 1
)
UPDATE public.ordens_servico AS os
SET empresa_id = item_company.empresa_id
FROM unique_os_headers AS unique_header
JOIN unique_item_companies AS item_company
    ON item_company.os_number = unique_header.os_number
WHERE os.empresa_id IS NULL
    AND os.numero_os::text = unique_header.os_number;

CREATE INDEX IF NOT EXISTS ordens_servico_empresa_status_numero_idx
    ON public.ordens_servico (empresa_id, status, numero_os);
CREATE INDEX IF NOT EXISTS rem_essas_empresa_created_idx
    ON public.rem_essas (empresa_id, created_at DESC);

DO $install_optional_audit_triggers$
BEGIN
    IF to_regprocedure('public.capture_admin_activity()') IS NOT NULL THEN
        EXECUTE 'DROP TRIGGER IF EXISTS admin_activity_audit_changes ON public.ordens_servico';
        EXECUTE 'CREATE TRIGGER admin_activity_audit_changes
            AFTER INSERT OR UPDATE OR DELETE ON public.ordens_servico
            FOR EACH ROW EXECUTE FUNCTION public.capture_admin_activity()';

        EXECUTE 'DROP TRIGGER IF EXISTS admin_activity_audit_changes ON public.rem_essas';
        EXECUTE 'CREATE TRIGGER admin_activity_audit_changes
            AFTER INSERT OR UPDATE OR DELETE ON public.rem_essas
            FOR EACH ROW EXECUTE FUNCTION public.capture_admin_activity()';
    END IF;
END;
$install_optional_audit_triggers$;

NOTIFY pgrst, 'reload schema';

COMMIT;
