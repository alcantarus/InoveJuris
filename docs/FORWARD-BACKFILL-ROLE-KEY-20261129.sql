-- FORWARD — Item 4 / Fase A: backfill de role_key dos vinculos legados
-- Data: 29/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: preenche role_key em EXATAMENTE 2 linhas de user_organizations.
-- Mapeamento medido em 29/11 (VERIFY-ROLES-LEGADOS):
--   role_id 1   -> Alcantara Advocacia (is_demo=false) -> admin
--   role_id 104 -> InoveJuris Demonstracao (is_demo=true) -> viewer
--   (na homologacao, o acesso real vira das permissoes granulares,
--    nao do role_key)
-- O que NAO muda: nenhuma outra linha, nenhuma coluna, nenhum cargo do
--   escritorio do Dr. Anderson (que ainda nao existe no banco).
-- Antes: role_key = null nas 2 linhas; a UI mostra "viewer" para ambos.
-- Depois: admin na producao e viewer na demonstracao.
-- Para desfazer: ROLLBACK-BACKFILL-ROLE-KEY-20261129.sql
-- Nota: a policy de UPDATE exige admin da empresa; no SQL Editor a sessao e
--   postgres, que nao esta sujeita a RLS.
-- PREPARADO, NAO EXECUTADO.

begin;

do $guard$
declare
  v_prod integer;
  v_demo integer;
  v_nulos integer;
begin
  select count(*) into v_prod
    from public.user_organizations
   where user_id = 2
     and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'
     and role_id = 1
     and role_key is null;

  select count(*) into v_demo
    from public.user_organizations
   where user_id = 2
     and organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
     and role_id = 104
     and role_key is null;

  select count(*) into v_nulos
    from public.user_organizations
   where user_id = 2
     and organization_id in (
       'eaf29983-1998-40a4-bd07-03ea09b4adfa',
       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
     )
     and role_key is null;

  if v_prod <> 1 or v_demo <> 1 or v_nulos <> 2 then
    raise exception
      'Abortado: esperado 1 vinculo producao/role_id 1 e 1 demo/role_id 104 com role_key nulo. Encontrados prod=%, demo=%, nulos=%',
      v_prod, v_demo, v_nulos;
  end if;
end
$guard$;

update public.user_organizations
   set role_key = case
         when organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa' then 'admin'
         when organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd' then 'viewer'
       end
 where user_id = 2
   and organization_id in (
     'eaf29983-1998-40a4-bd07-03ea09b4adfa',
     'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
   )
   and role_key is null;

do $guard$
declare
  v_restantes integer;
begin
  select count(*) into v_restantes
    from public.user_organizations
   where user_id = 2
     and organization_id in (
       'eaf29983-1998-40a4-bd07-03ea09b4adfa',
       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
     )
     and role_key is null;

  if v_restantes <> 0 then
    raise exception 'Abortado: restaram % vinculos sem role_key', v_restantes;
  end if;
end
$guard$;

commit;
