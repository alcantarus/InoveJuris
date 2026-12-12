-- O acesso de `authenticated` a public.users e por coluna (grants seletivos).
-- As colunas novas da tela de usuarios precisam do mesmo tratamento; sem isso
-- o PostgREST responde 403 (42501) ao seleciona-las.
--
-- Somente leitura; a escrita continua exclusivamente via app_admin_save_user
-- (SECURITY DEFINER).

grant select (max_concurrent_sessions, is_shared_account)
  on public.users to authenticated;
