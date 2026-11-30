-- Somente leitura — pre-check da correcao do convite (01/12/2026).
-- Confirma que existe perfil RBAC por ambiente para cada role_key da UI.

-- 1) Perfis disponiveis por environment
select environment, string_agg(name || ' (id=' || id || ')', ', ' order by id) as perfis
from public.roles
group by environment
order by environment;

-- 2) Mapeamento que a RPC corretira usara.
--    Esperado: qtd >= 1 para production em admin/lawyer/assistant/viewer
--    (viewer/assistant via Estagiario) e para test em admin/assistant/viewer.
--    lawyer em test cai no fallback Estagiario (id=105).
with mapa(role_key, nome_perfil) as (
  values ('admin','Administrador'), ('lawyer','Advogado'),
         ('assistant','Estagiário'), ('viewer','Estagiário')
)
select m.role_key, m.nome_perfil, r.environment, count(*) as qtd
from mapa m
left join public.roles r on lower(r.name) = lower(m.nome_perfil)
group by m.role_key, m.nome_perfil, r.environment
order by r.environment nulls last, m.role_key;

-- 3) Situacao final (esperado OK)
select case
  when exists (select 1 from public.roles where lower(name)=lower('Administrador') and environment='production')
   and exists (select 1 from public.roles where lower(name)=lower('Advogado') and environment='production')
   and exists (select 1 from public.roles where lower(name)=lower('Estagiário') and environment='production')
   and exists (select 1 from public.roles where lower(name)=lower('Administrador') and environment='test')
   and exists (select 1 from public.roles where lower(name)=lower('Estagiário') and environment='test')
  then 'OK' else 'FALHA'
end as situacao;
