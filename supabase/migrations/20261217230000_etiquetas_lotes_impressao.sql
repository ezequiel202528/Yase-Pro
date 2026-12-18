BEGIN;

DO $preflight$
BEGIN
    IF to_regclass('public.itens_os') IS NULL THEN
        RAISE EXCEPTION 'Migração cancelada: tabela public.itens_os não existe.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
            AND table_name = 'itens_os'
            AND column_name = 'empresa_id'
    ) THEN
        RAISE EXCEPTION 'Migração cancelada: public.itens_os.empresa_id não existe.';
    END IF;
END;
$preflight$;

ALTER TABLE public.itens_os
    ADD COLUMN IF NOT EXISTS etiqueta_impressa boolean NOT NULL DEFAULT false;

ALTER TABLE public.itens_os
    ADD COLUMN IF NOT EXISTS etiqueta_impressa_em timestamptz;

ALTER TABLE public.itens_os
    ADD COLUMN IF NOT EXISTS etiqueta_lote_id uuid;

CREATE INDEX IF NOT EXISTS itens_os_empresa_etiqueta_impressa_idx
    ON public.itens_os (empresa_id, etiqueta_impressa, created_at DESC);

CREATE TABLE IF NOT EXISTS public.lotes_etiquetas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    empresa_id uuid NOT NULL,
    os_number text,
    codigo_lote text NOT NULL,
    tipo_origem text NOT NULL DEFAULT 'LOTE',
    quantidade_extintores integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'pendente',
    operador text,
    created_at timestamptz NOT NULL DEFAULT now(),
    impresso_em timestamptz
);

ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS empresa_id uuid;
ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS os_number text;
ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS codigo_lote text;
ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS tipo_origem text NOT NULL DEFAULT 'LOTE';
ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS quantidade_extintores integer NOT NULL DEFAULT 0;
ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pendente';
ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS operador text;
ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.lotes_etiquetas
    ADD COLUMN IF NOT EXISTS impresso_em timestamptz;

CREATE INDEX IF NOT EXISTS lotes_etiquetas_empresa_created_idx
    ON public.lotes_etiquetas (empresa_id, created_at DESC);

DO $create_lotes_itens$
DECLARE
    v_id_type text;
BEGIN
    SELECT format_type(a.atttypid, a.atttypmod)
    INTO v_id_type
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
        AND c.relname = 'itens_os'
        AND a.attname = 'id'
        AND a.attnum > 0
        AND NOT a.attisdropped;

    IF v_id_type IS NULL THEN
        v_id_type := 'uuid';
    END IF;

    IF to_regclass('public.lotes_etiquetas_itens') IS NULL THEN
        EXECUTE format(
            'CREATE TABLE public.lotes_etiquetas_itens (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                empresa_id uuid NOT NULL,
                lote_id uuid NOT NULL REFERENCES public.lotes_etiquetas(id) ON DELETE CASCADE,
                extintor_id %s NOT NULL REFERENCES public.itens_os(id) ON DELETE CASCADE,
                os_number text,
                selo_inmetro text,
                prefixo_selo text,
                nr_cilindro text,
                cod_barras text,
                tipo_carga text,
                capacidade text,
                nivel_manutencao integer,
                prox_recarga text,
                prox_reteste text,
                impresso boolean NOT NULL DEFAULT false,
                impresso_em timestamptz,
                created_at timestamptz NOT NULL DEFAULT now()
            )',
            v_id_type
        );
    END IF;
END;
$create_lotes_itens$;

ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS empresa_id uuid;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS os_number text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS selo_inmetro text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS prefixo_selo text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS nr_cilindro text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS cod_barras text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS tipo_carga text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS capacidade text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS nivel_manutencao integer;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS prox_recarga text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS prox_reteste text;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS impresso boolean NOT NULL DEFAULT false;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS impresso_em timestamptz;
ALTER TABLE public.lotes_etiquetas_itens
    ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS lotes_etiquetas_itens_empresa_lote_idx
    ON public.lotes_etiquetas_itens (empresa_id, lote_id);
CREATE INDEX IF NOT EXISTS lotes_etiquetas_itens_empresa_extintor_idx
    ON public.lotes_etiquetas_itens (empresa_id, extintor_id);

ALTER TABLE public.lotes_etiquetas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lotes_etiquetas_itens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.lotes_etiquetas FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lotes_etiquetas TO authenticated;

REVOKE ALL ON TABLE public.lotes_etiquetas_itens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lotes_etiquetas_itens TO authenticated;

DROP POLICY IF EXISTS lotes_etiquetas_tenant_access ON public.lotes_etiquetas;
CREATE POLICY lotes_etiquetas_tenant_access
    ON public.lotes_etiquetas
    FOR ALL
    TO authenticated
    USING (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    )
    WITH CHECK (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    );

DROP POLICY IF EXISTS lotes_etiquetas_itens_tenant_access ON public.lotes_etiquetas_itens;
CREATE POLICY lotes_etiquetas_itens_tenant_access
    ON public.lotes_etiquetas_itens
    FOR ALL
    TO authenticated
    USING (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    )
    WITH CHECK (
        empresa_id::text = (auth.jwt() -> 'app_metadata' ->> 'empresa_id')
    );

NOTIFY pgrst, 'reload schema';

COMMIT;
