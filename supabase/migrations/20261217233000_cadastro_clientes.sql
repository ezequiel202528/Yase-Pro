BEGIN;

DO $preflight$
BEGIN
    IF to_regclass('public.empresas') IS NULL THEN
        RAISE EXCEPTION 'Migração cancelada: tabela public.empresas não existe.';
    END IF;
END;
$preflight$;

CREATE TABLE IF NOT EXISTS public.clientes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    empresa_id uuid NOT NULL,
    codigo_cliente integer,
    razao_social text NOT NULL,
    nome_fantasia text,
    cpf_cnpj text,
    inscricao_estadual text,
    endereco text,
    cidade_uf text,
    cep text,
    telefone text,
    email text,
    responsavel text,
    observacoes text,
    ativo boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Caso public.clientes já existisse antes no banco sem algumas colunas (inclusive sem "id")
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
UPDATE public.clientes SET id = gen_random_uuid() WHERE id IS NULL;
ALTER TABLE public.clientes ALTER COLUMN id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS clientes_id_uidx ON public.clientes (id);

ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS empresa_id uuid;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS codigo_cliente integer;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS razao_social text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS nome_fantasia text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS cpf_cnpj text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS inscricao_estadual text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS endereco text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS cidade_uf text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS cep text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS telefone text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS responsavel text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS observacoes text;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true;
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS clientes_empresa_razao_idx
    ON public.clientes (empresa_id, razao_social);

CREATE INDEX IF NOT EXISTS clientes_empresa_codigo_idx
    ON public.clientes (empresa_id, codigo_cliente);

CREATE INDEX IF NOT EXISTS clientes_empresa_cpfcnpj_idx
    ON public.clientes (empresa_id, cpf_cnpj);

ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.clientes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.clientes TO authenticated;

DROP POLICY IF EXISTS clientes_tenant_access ON public.clientes;
CREATE POLICY clientes_tenant_access
    ON public.clientes
    FOR ALL
    TO authenticated
    USING (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    )
    WITH CHECK (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    );

DO $ordens_servico_cols$
DECLARE
    v_cli_id_type text;
BEGIN
    IF to_regclass('public.ordens_servico') IS NOT NULL THEN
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

        IF NOT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
                AND table_name = 'ordens_servico'
                AND column_name = 'cliente_id'
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.ordens_servico ADD COLUMN cliente_id %s REFERENCES public.clientes(id) ON DELETE SET NULL',
                v_cli_id_type
            );
        END IF;

        ALTER TABLE public.ordens_servico
            ADD COLUMN IF NOT EXISTS cliente_cnpj text;
        ALTER TABLE public.ordens_servico
            ADD COLUMN IF NOT EXISTS cliente_endereco text;
    END IF;
END;
$ordens_servico_cols$;

DO $install_optional_audit$
BEGIN
    IF to_regprocedure('public.capture_admin_activity()') IS NOT NULL THEN
        EXECUTE 'DROP TRIGGER IF EXISTS admin_activity_audit_changes ON public.clientes';
        EXECUTE 'CREATE TRIGGER admin_activity_audit_changes
            AFTER INSERT OR UPDATE OR DELETE ON public.clientes
            FOR EACH ROW EXECUTE FUNCTION public.capture_admin_activity()';
    END IF;
END;
$install_optional_audit$;

NOTIFY pgrst, 'reload schema';

COMMIT;
