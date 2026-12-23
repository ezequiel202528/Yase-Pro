-- Controle administrativo de status (ativo/bloqueado), motivo e observações da empresa
-- Aplica isolamento e proteção para impedir que usuários da unidade alterem o próprio status.

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.empresas') IS NULL THEN
        RAISE EXCEPTION 'Migração cancelada: tabela public.empresas não existe.';
    END IF;
END $$;

ALTER TABLE public.empresas
    ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ativo',
    ADD COLUMN IF NOT EXISTS motivo_bloqueio text,
    ADD COLUMN IF NOT EXISTS observacoes_admin text,
    ADD COLUMN IF NOT EXISTS bloqueado_em timestamptz;

UPDATE public.empresas
SET status = 'ativo'
WHERE status IS NULL
   OR btrim(status) = ''
   OR lower(status) NOT IN ('ativo', 'bloqueado');

UPDATE public.empresas
SET status = lower(btrim(status))
WHERE status <> lower(btrim(status));

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'empresas_status_check'
          AND conrelid = 'public.empresas'::regclass
    ) THEN
        ALTER TABLE public.empresas
            ADD CONSTRAINT empresas_status_check
            CHECK (status IN ('ativo', 'bloqueado'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_empresas_status
    ON public.empresas (status);

CREATE OR REPLACE FUNCTION public.prevent_tenant_empresa_status_tamper()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
    v_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), auth.role());
BEGIN
    IF v_role IS DISTINCT FROM 'service_role' AND auth.uid() IS NOT NULL THEN
        IF NEW.status IS DISTINCT FROM OLD.status
           OR NEW.motivo_bloqueio IS DISTINCT FROM OLD.motivo_bloqueio
           OR NEW.observacoes_admin IS DISTINCT FROM OLD.observacoes_admin
           OR NEW.bloqueado_em IS DISTINCT FROM OLD.bloqueado_em THEN
            RAISE EXCEPTION 'Apenas o administrador do sistema pode alterar status ou bloqueio da empresa.';
        END IF;
    END IF;
    RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_prevent_tenant_empresa_status_tamper ON public.empresas;
CREATE TRIGGER trg_prevent_tenant_empresa_status_tamper
    BEFORE UPDATE ON public.empresas
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_tenant_empresa_status_tamper();

NOTIFY pgrst, 'reload schema';

COMMIT;
