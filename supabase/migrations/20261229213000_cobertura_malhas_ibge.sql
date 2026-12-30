-- Cache centralizado de malhas oficiais do IBGE no Supabase
-- Permite atualizar bairros e perímetros pelo Painel Admin sem novo deploy e propagar em tempo real para Cobertura de Vendas.

BEGIN;

CREATE TABLE IF NOT EXISTS public.cobertura_malhas_ibge (
    mun_key text PRIMARY KEY,
    codigo_ibge text,
    municipio text NOT NULL,
    uf text NOT NULL,
    ibge_layer_ref text NOT NULL DEFAULT 'CGMAT:qg_2022_650_bairro_agreg',
    ibge_ano integer NOT NULL DEFAULT 2022,
    bairros_count integer NOT NULL DEFAULT 0,
    cd_bairros jsonb NOT NULL DEFAULT '[]'::jsonb,
    bairros_geojson jsonb NOT NULL,
    perimetro_geojson jsonb,
    ultima_verificacao_em timestamptz NOT NULL DEFAULT now(),
    atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cobertura_malhas_ibge_codigo_idx
    ON public.cobertura_malhas_ibge (codigo_ibge)
    WHERE codigo_ibge IS NOT NULL;

ALTER TABLE public.cobertura_malhas_ibge ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cobertura_malhas_ibge FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.cobertura_malhas_ibge TO authenticated;
GRANT ALL ON TABLE public.cobertura_malhas_ibge TO service_role;

DROP POLICY IF EXISTS cobertura_malhas_ibge_read_auth ON public.cobertura_malhas_ibge;
CREATE POLICY cobertura_malhas_ibge_read_auth
    ON public.cobertura_malhas_ibge
    FOR SELECT
    TO authenticated
    USING (true);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
           SELECT 1
           FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = 'cobertura_malhas_ibge'
       ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.cobertura_malhas_ibge;
    END IF;
END $$;

COMMIT;
