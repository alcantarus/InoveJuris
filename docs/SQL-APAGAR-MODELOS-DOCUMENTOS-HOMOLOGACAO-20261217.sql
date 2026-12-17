-- Apagar modelos de documentos SOMENTE da homologacao.
-- Escopo fixo e explicito:
--   environment = 'test'
--   organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
--
-- Autorizado por Al em 2026-12-17, sem backup.
-- Apaga: document_templates do escopo, suas versoes
-- (document_template_versions), variaveis das versoes
-- (template_variable_bindings) e variaveis legadas (template_variables).
--
-- Nao apaga: documentos gerados, clientes, arquivos do Acervo/Drive nem
-- registros de producao ou de outra organizacao. Documento gerado do escopo
-- que apontava para uma versao apagada fica preservado e apenas perde esse
-- vinculo (template_version_id = null). Se a coluna nao aceitar null, ou se
-- houver dependencia desconhecida apontando para os modelos/versoes, o SQL
-- aborta inteiro e nada e apagado.
--
-- Rode o arquivo inteiro no SQL Editor do Supabase. O resultado final traz
-- as contagens antes/depois. Rodar de novo e seguro: encontra zero modelos.

begin;

set local lock_timeout = '10s';
set local statement_timeout = '120s';

do $cleanup$
declare
  v_org constant uuid := 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd';
  v_env constant text := 'test';

  v_modelos_antes bigint;
  v_versoes_antes bigint;
  v_bindings_antes bigint;
  v_variaveis_antes bigint;
  v_gerados_antes bigint;
  v_clientes_antes bigint;
  v_arquivos_antes bigint;

  v_gerados_vinculados bigint;
  v_gerados_fora_escopo bigint;
  v_gerados_desvinculados bigint := 0;
  v_template_version_not_null boolean;

  v_bindings_apagados bigint;
  v_variaveis_apagadas bigint;
  v_versoes_apagadas bigint;
  v_modelos_apagados bigint;

  v_modelos_depois bigint;
  v_versoes_depois bigint;
  v_bindings_depois bigint;
  v_variaveis_depois bigint;
  v_gerados_depois bigint;
  v_clientes_depois bigint;
  v_arquivos_depois bigint;

  r record;
  v_dependentes bigint;
  v_temp_alvo text;
begin
  -- Estrutura esperada. Divergencia aborta antes de qualquer delete.
  if to_regclass('public.organizations') is null
     or to_regclass('public.document_templates') is null
     or to_regclass('public.document_template_versions') is null
     or to_regclass('public.template_variable_bindings') is null
     or to_regclass('public.template_variables') is null
     or to_regclass('public.generated_documents') is null
     or to_regclass('public.clients') is null
     or to_regclass('public.files') is null then
    raise exception 'Abortado: tabela esperada ausente. Nada foi apagado.';
  end if;

  if exists (
    select 1
    from (values
      ('document_templates', 'id'),
      ('document_templates', 'organization_id'),
      ('document_templates', 'environment'),
      ('document_template_versions', 'id'),
      ('document_template_versions', 'template_id'),
      ('template_variable_bindings', 'version_id'),
      ('template_variables', 'template_id'),
      ('generated_documents', 'template_version_id'),
      ('generated_documents', 'organization_id'),
      ('generated_documents', 'environment'),
      ('clients', 'organization_id'),
      ('clients', 'environment'),
      ('files', 'organization_id'),
      ('files', 'environment')
    ) as esperado(table_name, column_name)
    where not exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = esperado.table_name
        and c.column_name = esperado.column_name
    )
  ) then
    raise exception 'Abortado: coluna esperada ausente. Nada foi apagado.';
  end if;

  if not exists (select 1 from public.organizations where id = v_org) then
    raise exception 'Abortado: organizacao de homologacao % nao encontrada. Nada foi apagado.', v_org;
  end if;

  -- Trava curta para a contagem e o delete enxergarem o mesmo estado.
  lock table public.document_templates,
             public.document_template_versions,
             public.template_variable_bindings,
             public.template_variables,
             public.generated_documents,
             public.clients,
             public.files
    in share row exclusive mode;

  create temp table _modelos_homologacao_alvo on commit drop as
    select id
    from public.document_templates
    where environment = v_env
      and organization_id = v_org;

  create temp table _versoes_homologacao_alvo on commit drop as
    select v.id
    from public.document_template_versions v
    join _modelos_homologacao_alvo m on m.id = v.template_id;

  select count(*) into v_modelos_antes from _modelos_homologacao_alvo;
  select count(*) into v_versoes_antes from _versoes_homologacao_alvo;

  select count(*) into v_bindings_antes
  from public.template_variable_bindings b
  join _versoes_homologacao_alvo v on v.id = b.version_id;

  select count(*) into v_variaveis_antes
  from public.template_variables tv
  join _modelos_homologacao_alvo m on m.id = tv.template_id;

  select count(*) into v_gerados_antes
  from public.generated_documents
  where environment = v_env and organization_id = v_org;

  select count(*) into v_clientes_antes
  from public.clients
  where environment = v_env and organization_id = v_org;

  select count(*) into v_arquivos_antes
  from public.files
  where environment = v_env and organization_id = v_org;

  -- Documento gerado e preservado. Fora do escopo apontando para versao do
  -- escopo e inconsistencia: aborta em vez de mexer em outra base.
  select count(*) into v_gerados_vinculados
  from public.generated_documents g
  join _versoes_homologacao_alvo v on v.id = g.template_version_id
  where g.environment = v_env and g.organization_id = v_org;

  select count(*) into v_gerados_fora_escopo
  from public.generated_documents g
  join _versoes_homologacao_alvo v on v.id = g.template_version_id
  where g.environment is distinct from v_env
     or g.organization_id is distinct from v_org;

  if v_gerados_fora_escopo > 0 then
    raise exception 'Abortado: % documento(s) gerado(s) fora do escopo apontam para versoes da homologacao. Nada foi apagado.', v_gerados_fora_escopo;
  end if;

  select a.attnotnull into v_template_version_not_null
  from pg_attribute a
  where a.attrelid = 'public.generated_documents'::regclass
    and a.attname = 'template_version_id'
    and not a.attisdropped;

  if v_gerados_vinculados > 0 and coalesce(v_template_version_not_null, true) then
    raise exception 'Abortado: % documento(s) gerado(s) dependem das versoes e generated_documents.template_version_id nao aceita null. Nada foi apagado.', v_gerados_vinculados;
  end if;

  -- Dependencia desconhecida nao pode ser apagada em cascata nem bloquear
  -- no meio do caminho. FK composta desconhecida tambem aborta.
  if exists (
    select 1
    from pg_constraint c
    join pg_class ref on ref.oid = c.confrelid
    join pg_namespace ref_ns on ref_ns.oid = ref.relnamespace
    where c.contype = 'f'
      and ref_ns.nspname = 'public'
      and ref.relname in ('document_templates', 'document_template_versions')
      and coalesce(array_length(c.conkey, 1), 0) <> 1
  ) then
    raise exception 'Abortado: existe FK composta desconhecida para modelos/versoes. Nada foi apagado.';
  end if;

  for r in
    select child_ns.nspname as child_schema,
           child.relname as child_table,
           child_att.attname as child_column,
           ref.relname as ref_table
    from pg_constraint c
    join pg_class child on child.oid = c.conrelid
    join pg_namespace child_ns on child_ns.oid = child.relnamespace
    join pg_attribute child_att
      on child_att.attrelid = c.conrelid
     and child_att.attnum = c.conkey[1]
    join pg_class ref on ref.oid = c.confrelid
    join pg_namespace ref_ns on ref_ns.oid = ref.relnamespace
    where c.contype = 'f'
      and ref_ns.nspname = 'public'
      and ref.relname in ('document_templates', 'document_template_versions')
      and not (
        (child_ns.nspname = 'public' and child.relname = 'document_template_versions'
         and child_att.attname = 'template_id' and ref.relname = 'document_templates')
        or
        (child_ns.nspname = 'public' and child.relname = 'template_variable_bindings'
         and child_att.attname = 'version_id' and ref.relname = 'document_template_versions')
        or
        (child_ns.nspname = 'public' and child.relname = 'template_variables'
         and child_att.attname = 'template_id' and ref.relname = 'document_templates')
        or
        (child_ns.nspname = 'public' and child.relname = 'generated_documents'
         and child_att.attname = 'template_version_id' and ref.relname = 'document_template_versions')
      )
  loop
    v_temp_alvo := case
      when r.ref_table = 'document_templates' then '_modelos_homologacao_alvo'
      else '_versoes_homologacao_alvo'
    end;

    execute format(
      'select count(*) from %I.%I where %I in (select id from %I)',
      r.child_schema, r.child_table, r.child_column, v_temp_alvo
    ) into v_dependentes;

    if v_dependentes > 0 then
      raise exception 'Abortado: dependencia desconhecida %.%.% tem % registro(s) apontando para os modelos/versoes do escopo. Nada foi apagado.',
        r.child_schema, r.child_table, r.child_column, v_dependentes;
    end if;
  end loop;

  -- Ordem segura: variaveis das versoes, desvincula gerados preservados,
  -- variaveis legadas, versoes e, por ultimo, os modelos.
  delete from public.template_variable_bindings b
  using _versoes_homologacao_alvo v
  where b.version_id = v.id;
  get diagnostics v_bindings_apagados = row_count;

  if v_gerados_vinculados > 0 then
    update public.generated_documents g
       set template_version_id = null
      from _versoes_homologacao_alvo v
     where g.template_version_id = v.id
       and g.environment = v_env
       and g.organization_id = v_org;
    get diagnostics v_gerados_desvinculados = row_count;
  end if;

  delete from public.template_variables tv
  using _modelos_homologacao_alvo m
  where tv.template_id = m.id;
  get diagnostics v_variaveis_apagadas = row_count;

  delete from public.document_template_versions v
  using _versoes_homologacao_alvo alvo
  where v.id = alvo.id;
  get diagnostics v_versoes_apagadas = row_count;

  delete from public.document_templates t
  using _modelos_homologacao_alvo alvo
  where t.id = alvo.id
    and t.environment = v_env
    and t.organization_id = v_org;
  get diagnostics v_modelos_apagados = row_count;

  if v_bindings_apagados <> v_bindings_antes
     or v_gerados_desvinculados <> v_gerados_vinculados
     or v_variaveis_apagadas <> v_variaveis_antes
     or v_versoes_apagadas <> v_versoes_antes
     or v_modelos_apagados <> v_modelos_antes then
    raise exception 'Abortado: contagem apagada divergiu da contagem inicial. Transacao desfeita.';
  end if;

  select count(*) into v_modelos_depois
  from public.document_templates
  where environment = v_env and organization_id = v_org;

  select count(*) into v_versoes_depois
  from public.document_template_versions v
  join _modelos_homologacao_alvo m on m.id = v.template_id;

  select count(*) into v_bindings_depois
  from public.template_variable_bindings b
  join _versoes_homologacao_alvo v on v.id = b.version_id;

  select count(*) into v_variaveis_depois
  from public.template_variables tv
  join _modelos_homologacao_alvo m on m.id = tv.template_id;

  select count(*) into v_gerados_depois
  from public.generated_documents
  where environment = v_env and organization_id = v_org;

  select count(*) into v_clientes_depois
  from public.clients
  where environment = v_env and organization_id = v_org;

  select count(*) into v_arquivos_depois
  from public.files
  where environment = v_env and organization_id = v_org;

  if v_modelos_depois <> 0
     or v_versoes_depois <> 0
     or v_bindings_depois <> 0
     or v_variaveis_depois <> 0
     or v_gerados_depois <> v_gerados_antes
     or v_clientes_depois <> v_clientes_antes
     or v_arquivos_depois <> v_arquivos_antes then
    raise exception 'Abortado: conferencia final divergiu. Transacao desfeita.';
  end if;

  create temp table _resultado_apagar_modelos_homologacao on commit drop as
  select
    'APLICADO_OK'::text as decisao,
    v_env as ambiente,
    v_org as organizacao_id,
    v_modelos_antes as modelos_antes,
    v_modelos_apagados as modelos_apagados,
    v_modelos_depois as modelos_depois,
    v_versoes_antes as versoes_antes,
    v_versoes_apagadas as versoes_apagadas,
    v_versoes_depois as versoes_depois,
    v_bindings_antes as variaveis_das_versoes_antes,
    v_bindings_apagados as variaveis_das_versoes_apagadas,
    v_bindings_depois as variaveis_das_versoes_depois,
    v_variaveis_antes as variaveis_legadas_antes,
    v_variaveis_apagadas as variaveis_legadas_apagadas,
    v_variaveis_depois as variaveis_legadas_depois,
    v_gerados_antes as documentos_gerados_antes,
    v_gerados_desvinculados as documentos_gerados_desvinculados,
    v_gerados_depois as documentos_gerados_depois,
    v_clientes_antes as clientes_antes,
    v_clientes_depois as clientes_depois,
    v_arquivos_antes as arquivos_acervo_antes,
    v_arquivos_depois as arquivos_acervo_depois;
end
$cleanup$;

select * from _resultado_apagar_modelos_homologacao;

commit;
