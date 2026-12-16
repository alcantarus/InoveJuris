# SQL — Editor Visual de modelos (16/12/2026)

**Status: NÃO executado. Opcional, não bloqueante.** Arquivo para revisar e
executar manualmente, primeiro em homologação (`environment='test'`), depois
em produção, no ritual do projeto (VERIFY → FORWARD → VERIFY, com backup).

Sem este SQL o código **degrada com aviso honesto**:

- `document_template_versions.editor_content` ausente → a versão é salva
  pelo DOCX regenerado no Acervo; reabrir a versão relê o arquivo Word.
  O retorno da rota traz `editorContentSaved=false` e a tela avisa.
- `template_variable_bindings.binding_kind/fixed_text/manual_label`
  ausentes → só vínculo de catálogo persiste; texto fixo e "perguntar ao
  gerar" voltam `bindingKindsSaved=false` e a tela avisa (ficam no
  rascunho do navegador).

Com o SQL: conteúdo do editor restaura exatamente como foi salvo, e
fixed/manual valem na geração (manual vira pendência preenchível no lote,
`manualValues[tag]`; fixed entra como texto do modelo).

Antes de executar, rode o VERIFY. Se alguma coluna já existir com outro
tipo, pare e ajuste — não force.

## FORWARD

```sql
begin;

alter table public.document_template_versions
  add column if not exists editor_content jsonb;

alter table public.template_variable_bindings
  add column if not exists binding_kind text not null default 'catalog',
  add column if not exists fixed_text text,
  add column if not exists manual_label text;

-- Valores usados pelo código: catalog | fixed | manual.
-- Se já houver constraint com esse nome, o bloco abaixo falha de propósito:
-- revise os valores existentes antes de seguir.
alter table public.template_variable_bindings
  add constraint template_variable_bindings_kind_check
  check (binding_kind in ('catalog','fixed','manual'));

-- Coerência mínima: fixed sem texto e manual sem pergunta não fazem sentido
-- (o código já normaliza; a constraint é rede de segurança).
alter table public.template_variable_bindings
  add constraint template_variable_bindings_kind_payload_check
  check (
    (binding_kind = 'catalog')
    or (binding_kind = 'fixed' and fixed_text is not null)
    or (binding_kind = 'manual' and manual_label is not null)
  );

commit;
```

Observações:

- Nenhuma coluna existente é alterada. `source_key` continua nulo para
  fixed/manual (o código grava assim).
- `editor_content` é o JSON do editor (Tiptap). A fonte do documento
  gerado continua sendo o DOCX da versão no Acervo (`storage_path`
  `drive://...`); o JSON serve para reabrir/editar sem reler o Word.
- RLS/permissões não são tocadas: as rotas usam service role com escopo
  `organization_id` + `environment` no código, como o restante do módulo.
- Pré-requisito de homologação (não é SQL): confirmar que
  `files.client_id` aceita `NULL` para o DOCX do modelo indexado em
  Acervo/Documentos/Modelos. Se for `NOT NULL`, o salvamento de versão
  falha com mensagem explícita pedindo essa conferência — aí decidir
  (tornar anulável ou pasta/registro próprio) antes de produção.

## VERIFY

```sql
-- Colunas e tipos (antes: não devem existir; depois: jsonb/text)
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'document_template_versions' and column_name = 'editor_content')
    or (table_name = 'template_variable_bindings'
        and column_name in ('binding_kind','fixed_text','manual_label','source_key','tag'))
  )
order by table_name, column_name;

-- Constraints de tipo de vínculo
select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.template_variable_bindings'::regclass
  and contype = 'c';

-- Sanidade pós-uso (homologação)
select environment, binding_kind, count(*)
from public.template_variable_bindings
group by environment, binding_kind
order by environment, binding_kind;

select environment, count(*) as versoes_com_conteudo_editor
from public.document_template_versions
where editor_content is not null
group by environment;
```

## ROLLBACK

Só se for preciso desfazer. Apaga as colunas novas (e os dados só nelas);
o código volta a degradar com aviso, sem mudança. Versões já salvas
continuam gerando pelo DOCX no Acervo; fixed/manual já gravados param de
valer (as etiquetas voltam a sair sem valor até remapear).

```sql
begin;

alter table public.template_variable_bindings
  drop constraint if exists template_variable_bindings_kind_payload_check,
  drop constraint if exists template_variable_bindings_kind_check;

alter table public.template_variable_bindings
  drop column if exists manual_label,
  drop column if exists fixed_text,
  drop column if exists binding_kind;

alter table public.document_template_versions
  drop column if exists editor_content;

commit;
```
