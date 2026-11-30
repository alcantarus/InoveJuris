-- Somente leitura — catalogo de roles para corrigir o INSERT de membro (01/12/2026).
-- Mede quais role_ids existem e como se mapeiam aos role_keys usados pela UI.

-- 1) Colunas relevantes e default de role_id
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'user_organizations'
  and column_name in ('role_id', 'role_key', 'is_active', 'invited_by')
order by ordinal_position;

-- 2) Colunas da tabela public.roles
select column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'roles'
order by ordinal_position;

-- 3) Linhas do catalogo de roles (sem assumir nomes de coluna)
select * from public.roles order by 1;

-- 4) Vinculos atuais (role_id x role_key) para inferir o mapeamento
select role_id, role_key, count(*) as qtd
from public.user_organizations
group by role_id, role_key
order by role_id nulls last, role_key;
