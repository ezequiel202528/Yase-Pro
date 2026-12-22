BEGIN;

DO $preflight$
BEGIN
    IF to_regclass('public.empresas') IS NULL THEN
        RAISE EXCEPTION
            'Migração cancelada: tabela public.empresas não existe.';
    END IF;
END;
$preflight$;

ALTER TABLE public.empresas
    ADD COLUMN IF NOT EXISTS razao_social text,
    ADD COLUMN IF NOT EXISTS bairro text,
    ADD COLUMN IF NOT EXISTS uf text,
    ADD COLUMN IF NOT EXISTS ie text,
    ADD COLUMN IF NOT EXISTS registro_inmetro text,
    ADD COLUMN IF NOT EXISTS cep text,
    ADD COLUMN IF NOT EXISTS email_interno text,
    ADD COLUMN IF NOT EXISTS observacoes_internas text;

COMMENT ON COLUMN public.empresas.razao_social IS
    'Razão social exibida na faixa superior da etiqueta de manutenção.';
COMMENT ON COLUMN public.empresas.bairro IS
    'Bairro da empresa usado na composição estruturada do endereço da etiqueta.';
COMMENT ON COLUMN public.empresas.uf IS
    'Unidade Federativa (2 letras) exibida junto à cidade na etiqueta (CIDADE/UF).';
COMMENT ON COLUMN public.empresas.ie IS
    'Inscrição Estadual de uso interno/laudos (não impressa na etiqueta).';
COMMENT ON COLUMN public.empresas.registro_inmetro IS
    'Registro Inmetro de uso interno/relatórios (não impresso na etiqueta).';
COMMENT ON COLUMN public.empresas.cep IS
    'CEP de uso interno/laudos (não impresso na etiqueta).';
COMMENT ON COLUMN public.empresas.email_interno IS
    'E-mail administrativo de uso interno (não impresso na etiqueta).';
COMMENT ON COLUMN public.empresas.observacoes_internas IS
    'Observações administrativas de uso interno (não impressas na etiqueta).';

COMMIT;

NOTIFY pgrst, 'reload schema';
