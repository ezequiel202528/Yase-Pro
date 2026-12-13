BEGIN;

ALTER TABLE public.rem_essas
    ADD COLUMN IF NOT EXISTS tipo_selo text;

UPDATE public.rem_essas
SET tipo_selo = 'NUMÉRICO'
WHERE tipo_selo IS NULL OR btrim(tipo_selo) = '';

ALTER TABLE public.rem_essas
    ALTER COLUMN tipo_selo SET DEFAULT 'NUMÉRICO',
    ALTER COLUMN tipo_selo SET NOT NULL;

NOTIFY pgrst, 'reload schema';

COMMIT;
