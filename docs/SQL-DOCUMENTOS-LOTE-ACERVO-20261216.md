# SQL — Lote e Acervo automático de documentos (16/12/2026)

**Status: NÃO executado.** Arquivo para o usuário revisar e executar
manualmente, primeiro em homologação (`environment='test'`), depois em
produção. O código **degrada sem estas colunas**: enquanto o SQL não roda, o
estado do lote/Acervo fica em `generated_documents.status`/`storage_path` e
no meta interno `data_snapshot.__acervo`, e o retry funciona igual. As
colunas novas servem para consultar/filtrar (pendentes de Acervo, documentos
de um lote) sem abrir o snapshot.

Antes de executar, confirme o que já existe (VERIFY abaixo). Se alguma
coluna já existir com outro tipo, pare e ajuste — não force.

## FORWARD

```sql
begin;

alter table public.generated_documents
  add column if not exists acervo_status text,
  add column if not exists acervo_file_id uuid references public.files(id) on delete set null,
  add column if not exists acervo_pdf_file_id uuid references public.files(id) on delete set null,
  add column if not exists batch_id uuid,
  add column if not exists file_name text,
  add column if not exists output_format text;

-- Valores usados pelo código: saved | pending | skipped | failed.
-- Se já houver constraint com esse nome, o bloco abaixo falha de propósito:
-- revise os valores existentes antes de seguir.
alter table public.generated_documents
  add constraint generated_documents_acervo_status_check
  check (acervo_status is null or acervo_status in ('saved','pending','skipped','failed'));

alter table public.generated_documents
  add constraint generated_documents_output_format_check
  check (output_format is null or output_format in ('docx','pdf','both'));

create index if not exists generated_documents_batch_id_idx
  on public.generated_documents (batch_id)
  where batch_id is not null;

create index if not exists generated_documents_acervo_pending_idx
  on public.generated_documents (organization_id, environment, created_at)
  where acervo_status = 'pending';

commit;
```

Observações:

- Nenhuma coluna existente é alterada; `status` continua como está
  (`generated`, `attached`, `acervo_pending`). Se `status` tiver CHECK
  constraint que não aceite `acervo_pending`, o código já degrada (grava só o
  snapshot) — mas vale incluir o valor na constraint numa manutenção
  separada, com o mesmo ritual FORWARD/VERIFY/ROLLBACK.
- `acervo_file_id`/`acervo_pdf_file_id` apontam para o índice `files`
  (Acervo). `on delete set null`: excluir o arquivo do Acervo não apaga o
  histórico de geração.
- RLS/permissões não são tocadas: as rotas usam service role com escopo
  `organization_id` + `environment` no código, como o restante do módulo.

## VERIFY

```sql
-- Colunas e tipos
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'generated_documents'
  and column_name in ('acervo_status','acervo_file_id','acervo_pdf_file_id',
                      'batch_id','file_name','output_format','status','storage_path')
order by column_name;

-- Constraints de status existentes (conferir se aceita 'acervo_pending')
select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.generated_documents'::regclass
  and contype = 'c';

-- Índices criados
select indexname from pg_indexes
where schemaname = 'public' and tablename = 'generated_documents'
  and indexname like 'generated_documents_%_idx';

-- Sanidade pós-uso (homologação): pendentes devem ser poucos e recentes
select environment, acervo_status, count(*)
from public.generated_documents
where acervo_status is not null
group by environment, acervo_status
order by environment, acervo_status;
```

## ROLLBACK

Só se for preciso desfazer. Apaga as colunas novas (e os dados só nelas);
o código volta a degradar para `status`/`storage_path`/snapshot sem mudança.

```sql
begin;

drop index if exists public.generated_documents_acervo_pending_idx;
drop index if exists public.generated_documents_batch_id_idx;

alter table public.generated_documents
  drop constraint if exists generated_documents_output_format_check,
  drop constraint if exists generated_documents_acervo_status_check;

alter table public.generated_documents
  drop column if exists output_format,
  drop column if exists file_name,
  drop column if exists batch_id,
  drop column if exists acervo_pdf_file_id,
  drop column if exists acervo_file_id,
  drop column if exists acervo_status;

commit;
```
