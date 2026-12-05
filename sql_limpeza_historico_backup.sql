-- ============================================================================
-- Limpeza do historico de backups - linhas com "-"
-- Data: 05/12/2026
--
-- Contexto: a tela Historico mescla backup_catalog (rico) + backup_logs
-- (minimo). Registros de sucesso em backup_logs SEM par no catalogo aparecem
-- como linhas fantasma com "-" em Tipo/Tamanho/Integridade/Destinos.
--
-- O que este script faz:
--   * Apaga SOMENTE backup_logs com status='success' sem par no catalogo
--     (mesma regra de 5 minutos usada pela API do historico).
--   * PRESERVA todas as falhas (status='error') e todo o backup_catalog.
--   * Nao apaga nenhum arquivo local nem do Google Drive - so registros
--     de historico.
--   * Arquiva o que apagar em public.backup_logs_lixeira_20261205
--     (para reverter: INSERT INTO backup_logs SELECT * FROM
--      backup_logs_lixeira_20261205;)
--
-- Rodar no Supabase SQL Editor. Pode rodar de novo: na segunda vez nao
-- encontra mais registros (preview = 0).
-- ============================================================================

-- 1) PREVIEW: quantos e quais registros serao apagados
SELECT count(*) AS apagaveis
FROM public.backup_logs l
WHERE l.status = 'success'
  AND NOT EXISTS (
    SELECT 1
      FROM public.system_settings s,
           LATERAL jsonb_array_elements(
             CASE
               WHEN jsonb_typeof(s.value) = 'array'  THEN s.value
               WHEN jsonb_typeof(s.value) = 'string' THEN (s.value #>> '{}')::jsonb
               ELSE '[]'::jsonb
             END
           ) AS c
     WHERE s.key = 'backup_catalog'
       AND (c ->> 'file_name') = l.file_name
       AND abs(extract(epoch FROM (l.created_at - (c ->> 'created_at')::timestamptz))) <= 300
  );

BEGIN;

-- 2) Arquiva (reversivel) os registros que serao apagados
CREATE TABLE IF NOT EXISTS public.backup_logs_lixeira_20261205 (LIKE public.backup_logs INCLUDING DEFAULTS);

INSERT INTO public.backup_logs_lixeira_20261205
SELECT l.*
  FROM public.backup_logs l
 WHERE l.status = 'success'
   AND NOT EXISTS (
     SELECT 1
       FROM public.system_settings s,
            LATERAL jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(s.value) = 'array'  THEN s.value
                WHEN jsonb_typeof(s.value) = 'string' THEN (s.value #>> '{}')::jsonb
                ELSE '[]'::jsonb
              END
            ) AS c
      WHERE s.key = 'backup_catalog'
        AND (c ->> 'file_name') = l.file_name
        AND abs(extract(epoch FROM (l.created_at - (c ->> 'created_at')::timestamptz))) <= 300
   );

-- 3) Apaga as linhas "-" de sucesso sem par no catalogo
DELETE FROM public.backup_logs l
 WHERE l.status = 'success'
   AND NOT EXISTS (
     SELECT 1
       FROM public.system_settings s,
            LATERAL jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(s.value) = 'array'  THEN s.value
                WHEN jsonb_typeof(s.value) = 'string' THEN (s.value #>> '{}')::jsonb
                ELSE '[]'::jsonb
              END
            ) AS c
      WHERE s.key = 'backup_catalog'
        AND (c ->> 'file_name') = l.file_name
        AND abs(extract(epoch FROM (l.created_at - (c ->> 'created_at')::timestamptz))) <= 300
   );

COMMIT;

-- 4) VERIFICACAO: o que restou (falhas devem continuar) + arquivados
SELECT status, count(*) AS restantes
  FROM public.backup_logs
 GROUP BY status
 ORDER BY status;

SELECT count(*) AS arquivados_na_lixeira
  FROM public.backup_logs_lixeira_20261205;
