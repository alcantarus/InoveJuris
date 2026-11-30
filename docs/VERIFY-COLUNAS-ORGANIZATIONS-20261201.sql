-- Somente leitura — colunas reais de public.organizations (01/12/2026).
-- Serve para decidir se CNPJ/cidade podem entrar no assistente de empresa.

select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'organizations'
order by ordinal_position;
