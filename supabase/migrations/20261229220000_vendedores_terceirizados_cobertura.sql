BEGIN;

ALTER TABLE public.usu_arios
    ADD COLUMN IF NOT EXISTS tipo_vendedor text NOT NULL DEFAULT 'INTERNO',
    ADD COLUMN IF NOT EXISTS cidade_atuacao text,
    ADD COLUMN IF NOT EXISTS uf_atuacao text;

UPDATE public.usu_arios
SET tipo_vendedor = 'INTERNO'
WHERE tipo_vendedor IS NULL
   OR upper(btrim(tipo_vendedor)) NOT IN ('INTERNO', 'TERCEIRIZADO');

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.usu_arios'::regclass
          AND conname = 'usu_arios_tipo_vendedor_check'
    ) THEN
        ALTER TABLE public.usu_arios
            ADD CONSTRAINT usu_arios_tipo_vendedor_check
            CHECK (tipo_vendedor IN ('INTERNO', 'TERCEIRIZADO'));
    END IF;
END $$;

GRANT SELECT (tipo_vendedor, cidade_atuacao, uf_atuacao),
      UPDATE (tipo_vendedor, cidade_atuacao, uf_atuacao)
    ON TABLE public.usu_arios TO authenticated;

GRANT SELECT, UPDATE ON TABLE public.usu_arios TO service_role;

CREATE INDEX IF NOT EXISTS usu_arios_empresa_terceirizado_idx
    ON public.usu_arios (empresa_id, tipo_vendedor)
    WHERE tipo_vendedor = 'TERCEIRIZADO';

COMMIT;
