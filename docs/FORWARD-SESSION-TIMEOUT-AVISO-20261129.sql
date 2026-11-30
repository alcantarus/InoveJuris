-- FORWARD — Item 4 / aviso de inatividade em producao
-- Data: 29/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- Decisao do usuario (29/11): MANTER o logout por inatividade em 10 minutos
--   em producao e aumentar o aviso de 1 para 5 minutos.
-- O que muda: system_settings.session_timeout da organizacao de producao
--   (warning_seconds 60 -> 300; warning_minutes 1 -> 5).
-- O que NAO muda: enabled, seconds/minutes (600/10), ambiente de teste,
--   nenhuma tabela de dominio, nenhuma policy, nenhuma funcao.
-- Antes: aviso aos 9 min, logout aos 10 min.
-- Depois: aviso aos 5 min, logout aos 10 min.
-- Para desfazer: ROLLBACK-SESSION-TIMEOUT-AVISO-20261129.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

-- Backup fora da transacao: sobrevive a um gate que aborte.
create table if not exists public.backup_session_timeout_20261129 as
select environment,
       organization_id,
       key,
       value,
       now() as copiado_em
  from public.system_settings
 where key = 'session_timeout'
   and environment = 'production'
   and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid;

begin;

do $guard$
declare
  v_total integer;
begin
  select count(*) into v_total
    from public.system_settings
   where key = 'session_timeout'
     and environment = 'production'
     and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid
     and (value->>'seconds')::integer = 600
     and (value->>'warning_seconds')::integer = 60;

  if v_total <> 1 then
    raise exception
      'Abortado: esperada 1 linha de producao com 600s/aviso 60s, encontradas %', v_total;
  end if;
end
$guard$;

-- system_settings nao tem mais a PK antiga (substituida pela unique
-- (key, environment, organization_id)) e esta publicada para UPDATE no
-- Realtime. Sem REPLICA IDENTITY o Postgres bloqueia o UPDATE com 55000.
alter table public.system_settings replica identity full;

update public.system_settings
   set value = jsonb_set(
                 jsonb_set(value, '{warning_seconds}', '300'::jsonb),
                 '{warning_minutes}', '5'::jsonb
               )
 where key = 'session_timeout'
   and environment = 'production'
   and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid;

do $guard$
declare
  v_total integer;
begin
  select count(*) into v_total
    from public.system_settings
   where key = 'session_timeout'
     and environment = 'production'
     and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid
     and (value->>'seconds')::integer = 600
     and (value->>'warning_seconds')::integer = 300
     and (value->>'warning_minutes')::integer = 5;

  if v_total <> 1 then
    raise exception 'Abortado: atualizacao nao produziu 600s/aviso 300s.';
  end if;
end
$guard$;

commit;
