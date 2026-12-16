-- ============================================================================
-- PARCEIROS F3 — FORWARD: histórico de vínculos sem DELETE (16/12/2026).
-- save_client_guardians (mesma assinatura) passa a fazer DIFF:
--   removido da tela -> valid_until + end_reason (nunca DELETE);
--   mantido -> UPDATE pontual; novo -> INSERT.
-- Nova save_client_guardians_v2 aceita motivo/documento comprobatório.
-- Pré-requisito: F0 (organization_id). F1 recomendado (papel responsavel
-- concedido automaticamente ao vincular).
-- ============================================================================
begin;

do $$
begin
  if exists (select 1 from public._parceiros_backup_20261216 where fase = 'F3') then
    raise exception 'Abortado: F3 já aplicado.';
  end if;
end $$;

insert into public._parceiros_backup_20261216 (fase, objeto, definicao)
select 'F3', 'function:save_client_guardians', pg_get_functiondef(p.oid)
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname = 'save_client_guardians';

alter table public.client_relationships
  add column if not exists end_reason text
    check (end_reason is null or end_reason in
      ('troca_guarda','falecimento','maioridade','emancipacao','correcao','outro')),
  add column if not exists proof_document_id text;

-- Unicidade só entre vigentes (permite revincular o mesmo responsável depois).
alter table public.client_relationships
  drop constraint if exists client_relationships_unique;
drop index if exists public.idx_client_relationships_primary;
create unique index if not exists client_relationships_active_unique
  on public.client_relationships (organization_id, environment, client_id, related_client_id, relationship_type)
  where valid_until is null;
create unique index if not exists idx_client_relationships_primary_active
  on public.client_relationships (organization_id, environment, client_id)
  where is_primary and valid_until is null;

create or replace function public.save_client_guardians_v2(
  p_client_id bigint,
  p_environment text,
  p_guardians jsonb default '[]'::jsonb,
  p_edited_by bigint default null,
  p_end_reason text default 'correcao',
  p_proof_document_id text default null
)
returns void
language plpgsql security invoker set search_path = public
as $$
declare
  v_org uuid := public._tenant_claim_organization_id();
  v_item jsonb;
  v_related bigint;
  v_primary_count integer;
  v_reason text := coalesce(nullif(btrim(coalesce(p_end_reason, '')), ''), 'correcao');
begin
  if v_org is null then
    raise exception 'Organização da sessão não encontrada.' using errcode = '42501';
  end if;
  if v_reason not in ('troca_guarda','falecimento','maioridade','emancipacao','correcao','outro') then
    raise exception 'Motivo de encerramento inválido.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.clients
                  where id = p_client_id and environment = p_environment
                    and organization_id = v_org) then
    raise exception 'Cliente não encontrado neste ambiente/organização.' using errcode = 'P0002';
  end if;

  for v_item in select value from jsonb_array_elements(coalesce(p_guardians, '[]'::jsonb)) loop
    v_related := nullif(btrim(coalesce(v_item->>'related_client_id', '')), '')::bigint;
    if v_related is null or v_related = p_client_id then
      raise exception 'Responsável inválido para o menor.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.clients
                    where id = v_related and environment = p_environment
                      and organization_id = v_org) then
      raise exception 'Responsável não encontrado neste ambiente/organização.' using errcode = 'P0002';
    end if;
  end loop;

  select count(*) into v_primary_count
    from jsonb_array_elements(coalesce(p_guardians, '[]'::jsonb))
   where coalesce((value->>'is_primary')::boolean, false);
  if v_primary_count > 1 then
    raise exception 'Apenas um responsável pode ser principal.' using errcode = '22023';
  end if;

  -- 1) Encerra o que saiu da tela (histórico preservado).
  update public.client_relationships r
     set valid_until = current_date,
         end_reason = v_reason,
         proof_document_id = coalesce(p_proof_document_id, r.proof_document_id),
         is_primary = false,
         updated_by = p_edited_by,
         updated_at = now()
   where r.client_id = p_client_id
     and r.environment = p_environment
     and r.organization_id = v_org
     and r.valid_until is null
     and not exists (
       select 1 from jsonb_array_elements(coalesce(p_guardians, '[]'::jsonb)) item
        where nullif(btrim(coalesce(item->>'related_client_id', '')), '')::bigint = r.related_client_id
          and coalesce(nullif(btrim(coalesce(item->>'relationship_type', '')), ''), 'outro') = r.relationship_type
     );

  -- 1b) Zera principal vigente para a troca não colidir com o índice único.
  update public.client_relationships
     set is_primary = false, updated_at = now()
   where client_id = p_client_id and environment = p_environment
     and organization_id = v_org and valid_until is null and is_primary;

  -- 2) Atualiza mantidos e insere novos.
  insert into public.client_relationships (
    organization_id, environment, client_id, related_client_id, relationship_type,
    relationship_label, guardianship_type, is_primary, valid_from, valid_until,
    created_by, updated_by
  )
  select
    v_org, p_environment, p_client_id,
    nullif(btrim(coalesce(item->>'related_client_id', '')), '')::bigint,
    coalesce(nullif(btrim(coalesce(item->>'relationship_type', '')), ''), 'outro'),
    coalesce(nullif(btrim(coalesce(item->>'relationship_label', '')), ''), 'responsável legal'),
    nullif(btrim(coalesce(item->>'guardianship_type', '')), ''),
    coalesce((item->>'is_primary')::boolean, false),
    coalesce(nullif(btrim(coalesce(item->>'valid_from', '')), '')::date, current_date),
    nullif(btrim(coalesce(item->>'valid_until', '')), '')::date,
    p_edited_by, p_edited_by
  from jsonb_array_elements(coalesce(p_guardians, '[]'::jsonb)) as item
  on conflict (organization_id, environment, client_id, related_client_id, relationship_type)
    where valid_until is null
  do update set
    relationship_label = excluded.relationship_label,
    guardianship_type = excluded.guardianship_type,
    is_primary = excluded.is_primary,
    valid_from = coalesce(public.client_relationships.valid_from, excluded.valid_from),
    updated_by = excluded.updated_by,
    updated_at = now();

  -- 3) Papel responsavel automático (se F1 aplicada).
  if to_regclass('public.client_roles') is not null then
    insert into public.client_roles (organization_id, environment, client_id, role, source)
    select distinct v_org, p_environment,
           nullif(btrim(coalesce(item->>'related_client_id', '')), '')::bigint,
           'responsavel', 'vinculo_responsavel'
      from jsonb_array_elements(coalesce(p_guardians, '[]'::jsonb)) as item
    on conflict do nothing;
  end if;

  update public.clients set updated_by = coalesce(p_edited_by, updated_by)
   where id = p_client_id and organization_id = v_org;
end $$;

-- Assinatura antiga delega para a v2 (compatibilidade total com a tela atual).
create or replace function public.save_client_guardians(
  p_client_id bigint,
  p_environment text,
  p_guardians jsonb default '[]'::jsonb,
  p_edited_by bigint default null
)
returns void
language sql security invoker set search_path = public
as $$
  select public.save_client_guardians_v2(p_client_id, p_environment, p_guardians, p_edited_by, 'correcao', null);
$$;

revoke all on function public.save_client_guardians_v2(bigint, text, jsonb, bigint, text, text) from anon, public;
revoke all on function public.save_client_guardians(bigint, text, jsonb, bigint) from anon, public;
grant execute on function public.save_client_guardians_v2(bigint, text, jsonb, bigint, text, text)
  to authenticated, service_role;
grant execute on function public.save_client_guardians(bigint, text, jsonb, bigint)
  to authenticated, service_role;

-- Sem DELETE pela tela a partir daqui.
drop policy if exists "parceiros relationships delete" on public.client_relationships;
revoke delete on table public.client_relationships from authenticated;

-- View expõe motivo/documento do encerramento (colunas ao fim).
create or replace view public.v_client_guardians as
select
  r.id as relationship_id,
  r.client_id,
  r.environment,
  r.related_client_id as guardian_id,
  g.name as guardian_name,
  g.document as guardian_document,
  r.relationship_type,
  r.relationship_label,
  r.guardianship_type,
  r.is_primary,
  r.valid_from,
  r.valid_until,
  r.organization_id,
  r.end_reason,
  r.proof_document_id
from public.client_relationships r
join public.clients g on g.id = r.related_client_id
where g.organization_id = r.organization_id
  and g.environment = r.environment;
alter view public.v_client_guardians set (security_invoker = true);
revoke all on table public.v_client_guardians from anon;
grant select on table public.v_client_guardians to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
