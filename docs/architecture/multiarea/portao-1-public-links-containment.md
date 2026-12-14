# Portão 1 — contenção dos links públicos

## Estado desta entrega

Preparação de código e SQL em worktree isolado. Em 14/12/2026, a fase A foi simulada com `ROLLBACK` e aplicada no banco como `postgres`: a RPC `app_submit_client_onboarding(text,jsonb)` existe, é `SECURITY DEFINER`, tem `search_path=pg_catalog` e EXECUTE para `service_role`, sem EXECUTE para `anon` ou `authenticated`. Na aplicação inicial, os grants antigos de `anon` permaneceram. O código foi publicado posteriormente no commit `9345a69`.

A ACL anterior também continha `MAINTAIN` para `anon` nos sete objetos públicos. Os prechecks das fases A e B foram atualizados para reconhecer esse grant; a fase B usou `REVOKE ALL` para removê-lo e sua reversão está preparada para restaurá-lo.

Atualização de 14/12/2026: o commit `9345a69` foi publicado. O primeiro smoke encontrou `jsonb_object_length` incompatível com PostgreSQL 17.6. A função instalada foi corrigida para `(SELECT count(*) FROM jsonb_object_keys(p_payload))`; o smoke passou em 24/24 cenários. A fase B foi aplicada e passou em nova rodada de 24/24. O draft A agora reproduz a função corrigida. Evidências: `InoveJuris-Estudo/Plano-Evolucao/Execucao-20261213/PORTAO-1/Resultado-publicacao-portao-1.md`.

## Alterações preparadas

- As páginas públicas de onboarding e portal do indicador passam a chamar APIs de servidor. Elas não inicializam o cliente Supabase no navegador nem recebem o token como credencial de sessão.
- O middleware permite somente essas duas rotas públicas de API sem cookie; cada uma faz sua própria validação obrigatória do token.
- A API de onboarding valida o token, organização e ambiente, devolve uma lista explícita de campos básicos já usados pelo formulário e não seleciona `inssPassword` nem campos personalizados.
- A submissão do onboarding usa uma RPC transacional: bloqueia o token, valida escopo/validade, atualiza apenas os campos do formulário e consome o token na mesma transação.
- A API do indicador verifica token ativo/expiração/escopo, consulta apenas as colunas consumidas pela tela e mantém o registro de último acesso por atualização do servidor.
- O leitor limitado de JSON aplica limite real de bytes mesmo quando o cabeçalho `Content-Length` falta ou não é confiável.
- O draft A cria a RPC com EXECUTE exclusivo de `service_role`, sem alterar os grants de `anon`.
- O draft B revoga o acesso direto de `anon` depois da validação dos links. Cada fase tem reversão própria; os drafts monolíticos foram desativados.

## Sequência futura para aplicação

1. O OpenCode informou typecheck e build completos no Windows, após corrigir o filtro da view. Conferir essa alteração no worktree antes da publicação.
2. Fase A aplicada e ACL verificada no banco compartilhado.
3. Publicar as novas rotas e páginas; validar com cliente, indicador e tokens **sintéticos** no ambiente `test`. O envio do onboarding consome o token, portanto usar outro token sintético na revalidação.
4. Aplicar o draft B como `postgres`, somente após os fluxos funcionarem. Confirmar `anon` sem acesso direto aos objetos, preservando `authenticated` e `service_role`, e repetir o smoke com tokens de `test`.
5. Em caso de falha, reverter B primeiro. Reverter A apenas se a RPC não estiver mais em uso pelas páginas publicadas.

## Limites conhecidos

- Os SQLs são drafts, não migrations registradas; nenhuma fase foi aplicada nesta preparação.
- O onboarding mantém os campos básicos que a tela já solicita, inclusive documento e endereço, pois fazem parte do fluxo público existente. A senha Meu INSS e campos de áreas não entram nesse DTO.
- A autorização do portal continua sendo a posse de um token ativo de indicador. Este trabalho não redesenha o modelo de consentimento nem acrescenta rate limiting distribuído.
- O teste HTTP real depende de links de homologação autorizados. Não usar tokens de produção em smoke.
