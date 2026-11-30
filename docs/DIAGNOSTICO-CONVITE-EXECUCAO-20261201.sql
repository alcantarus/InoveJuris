-- Diagnostico do convite com sessao real, SEM gravar nada (ROLLBACK no fim).
-- Rode no SQL Editor e cole apenas a mensagem de erro / o JSON retornado.
-- A transacao e desfeita: nenhum membro e convidado, nenhuma auditoria fica gravada.

begin;

select public.app_org_invite_member(
  (select id from public.user_sessions
    where logout_at is null
    order by login_at desc
    limit 1),
  'marcos@gmail.com',
  'viewer'
) as resultado;

rollback;
