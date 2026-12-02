# Plano operacional — rotação ECC/ES256 do JWT (28/11/2026)

> **Nada foi executado por mim.** Nenhuma chave privada vai ser colada neste
> repositório, no chat nem no histórico do shell. Este plano substitui, para
> execução, a Parte A de `docs/PLANO-ROTACAO-ECC-E-MULTITENANCY-20261123.md`.

> **FECHAMENTO (01/12/2026): rotação concluída.** `vercel env ls` não lista mais
> `SUPABASE_JWT_SECRET` em nenhum dos três ambientes, e confirma
> `SUPABASE_JWT_PRIVATE_JWK` e `SUPABASE_JWT_KID` presentes. O JWKS público só
> publica a Current `6c2af4e9-bacc-45af-8527-138df3cd8169`; `f2a1c7b4…`
> (exposta, revogada em 29/11), `83b7ae9a…` (antiga) e `c73f6852…` (standby que
> bloqueava importação) não aparecem mais. **Não há mais nada para revogar.**
> **Correção aplicada em 01/12:** o `env ls` mostrava entradas duplicadas —
> além da entrada geral (`production,preview,development`, correta), existiam
> entradas específicas obsoletas em Development e Preview apontando para
> `f2a1c7b4…` (chave exposta/revogada em 29/11). As quatro entradas específicas
> foram removidas pela API da Vercel; restou **uma entrada por variável cobrindo
> os três ambientes**. `vercel env pull --environment development` confirmou
> `SUPABASE_JWT_KID = 6c2af4e9-bacc-45af-8527-138df3cd8169` e JWK privado com o
> mesmo `kid` e `x/y` iguais ao JWKS público. Como a única entrada restante
> também cobre Production e Preview, os três ambientes passam a usar a mesma
> chave verificada — sem fallback, mas consistente. **Verificação concluída em
> 01/12:** (a) `vercel env pull --environment development` confirmou `KID` e
> `x/y` do JWK privado; (b) a API da Vercel confirmou **uma única entrada por
> variável** com alvo `production,preview,development`; (c) o JWKS público tem
> apenas `6c2af4e9…`; (d) smoke test funcional em **Production** retornou header
> `alg=ES256`, `kid=6c2af4e9…`. Preview e Development foram verificados por
> configuração (mesma entrada de Production); não houve login nesses ambientes
> (Preview exige SSO da Vercel e o `.env.local` não tem variáveis JWT para
> `next dev`). As seções abaixo são registro histórico da execução; onde dizem
> "Pendente", ler como concluído conforme este bloco.

> **Reconfirmação de 01/12/2026 (R3 — pré-requisito do F4b-2c):** a API da
> Vercel confirma **uma única entrada** para `SUPABASE_JWT_KID` (id
> `aeKOa88OY2d8FpFW`) e para `SUPABASE_JWT_PRIVATE_JWK`, ambas com alvo
> `production,preview,development` — **sem override por ambiente**. As duas são
> do tipo `sensitive`: o CLI grava `[SENSITIVE]` e a API devolve `value` vazio,
> então o valor não pode ser lido de volta. A confirmação é indireta e
> suficiente: (a) o JWKS do projeto único (`jhlxzqsgmudkbjkynqdl`) publica
> **apenas** `6c2af4e9-bacc-45af-8527-138df3cd8169` (ES256/P-256); (b) o smoke
> test de Production (01/12) emitiu header `alg=ES256`, `kid=6c2af4e9…`; (c)
> como a mesma entrada cobre os três ambientes e o app usa o mesmo projeto
> Supabase para production e test, Preview e Development herdam o mesmo `kid`;
> (d) `SUPABASE_JWT_SECRET` tem **0 entradas** nos três ambientes. Status:
> **F4b-2c FECHADO em 02/12/2026** — confirmado por configuração + runtime de
> Production; não houve login em Preview/Development (ressalva de execução, não
> de configuração). O código `lib/jwt.ts` não tem fallback de `kid`/chave.

## 1. Estado confirmado

### Vercel (somente nomes, sem valores)

- `SUPABASE_JWT_SECRET`: presente em **Production, Preview e Development**;
- `SUPABASE_JWT_ROLE`: presente nos três ambientes;
- `SUPABASE_JWT_PRIVATE_JWK`: adicionado em **Production** e **Development**;
  **ausente em Preview**;
- `SUPABASE_JWT_KID`: adicionado em **Production** e **Development**;
  **ausente em Preview**.

### Supabase — JWKS público

```
https://jhlxzqsgmudkbjkynqdl.supabase.co/auth/v1/.well-known/jwks.json
```

`kid`s publicados hoje:

- `83b7ae9a-4d5b-45c3-b92d-6ff041e5d73f` — Current;
- `c73f6852-eeca-455d-9549-647afae7e493` — segunda chave, que bloqueia nova importação.

### Código

`lib/jwt.ts` já prefere ES256 quando `SUPABASE_JWT_PRIVATE_JWK` existe; usa
`SUPABASE_JWT_KID` para sobrescrever o `kid`. **Não há mudança de código.**

## 2. Ponto crítico

Depois do Bloco 3, sem token válido o app não entra em modo degradado:
`_rls_session_valid()` retorna `false` e as telas ficam vazias/403.

Portanto a ordem é obrigatória:

> **Supabase aceita a chave nova → Vercel passa a assinar com ela.**

O preflight em `lib/jwt.ts:36-70` evita enviar ao navegador um token recusado,
mas isso vira indisponibilidade de dados, não fallback silencioso.

## 3. Execução

### Passo 1 — destravar a standby (painel Supabase)

Em *Project Settings → API → JWT Keys*:

1. Marcar `c73f6852-eeca-455d-9549-647afae7e493` como **Previously used** /
   revogada, liberando o slot de importação.
2. Se a UI não permitir, abrir chamado no Supabase Support pedindo a liberação
   desse `kid`. Estimativa: 10–15 min no painel ou 1–3 dias úteis via Support.
3. Não apagar a chave `83b7ae9a…`; ela precisa permanecer como *Previously used*
   durante toda a validação (tokens antigos expiram em 10 min).

**Execução registrada em 28/11:** o usuário confirmou que
`c73f6852-eeca-455d-9549-647afae7e493` foi marcada como **Previously used**.

### Passo 2 — gerar a chave localmente

Escolher `kid = f2a1c7b4-9e3d-4a6f-8b2c-5d7e9a0c1f34` e gerar localmente:

```powershell
node -e "const {generateKeyPairSync}=require('crypto'); const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'}); const jwk=privateKey.export({format:'jwk'}); console.log(JSON.stringify({...jwk, kid:'f2a1c7b4-9e3d-4a6f-8b2c-5d7e9a0c1f34', alg:'ES256', use:'sig'}))"
```

- Guardar a saída em cofre/secret manager.
- **Não colar a saída no chat, em `docs/`, em commit nem em arquivo versionado.**

**Execução de 28/11:** o usuário forneceu novamente o JWK no chat. O agente
gravou uma cópia corrigida somente em arquivo temporário fora do repositório,
confirmou os campos públicos e não persistiu a chave em `docs/`, Git ou Vercel.
A chave deve ser considerada exposta pelo histórico do chat.

**Correção de 28/11:** o primeiro `kid` tentado (`inovejuris-es256-20261128`)
foi recusado pelo Supabase — `private_jwk.kid: Invalid UUID`. O `kid` correto é
um UUID: `f2a1c7b4-9e3d-4a6f-8b2c-5d7e9a0c1f34`. O material da chave continua o
mesmo; basta trocar o campo `kid` no JWK local e repetir a importação.

**Registro de 28/11:** o usuário compartilhou um JWK privado no chat. O agente
gravou-o apenas em arquivo temporário fora do repositório, leu somente os campos
públicos (`kid`, `alg`, `use`, `crv`, `x`, `y`) e apagou o arquivo imediatamente.
Nada foi persistido em `docs/`, Git ou variáveis. **A chave deve ser tratada como
exposta**: o ideal é gerar outra sem compartilhar; se ela for usada, o risco de
vazamento é conhecido e aceito pelo usuário.

### Passo 3 — importar e promover no Supabase

1. *JWT Keys → Import/Add key*: colar o JWK privado com o mesmo `kid`.
2. Clicar no botão **Rotate key** da página (não é opção do menu `⋮` da linha).
   Isso torna a standby `f2a1c7b4…` a chave **Current**; a antiga passa a
   *Previously used*. Ambas continuam aceitas até a revogação.
3. Aguardar ~5 min se o botão não aparecer: mudanças de estado de chave são
   limitadas a cada ~5 minutos no Supabase.
4. Manter `83b7ae9a…` em *Previously used* durante toda a validação.

**Execução registrada em 28/11:** a chave `f2a1c7b4…` foi importada como
**Standby**, promovida a **Current** pelo botão **Rotate key** e confirmada no
JWKS público. O painel agora mostra `f2a1c7b4…` como Current. O JWKS contém
`f2a1c7b4…`, `83b7ae9a…` (anterior, ainda aceita) e `c73f6852…`. O arquivo
temporário com o JWK foi apagado.
4. Confirmar no JWKS que `f2a1c7b4-9e3d-4a6f-8b2c-5d7e9a0c1f34` aparece:

```powershell
curl https://jhlxzqsgmudkbjkynqdl.supabase.co/auth/v1/.well-known/jwks.json
```

### Passo 4 — configurar a Vercel (somente após o Passo 3)

Usar `vercel env add` interativamente, para não deixar segredo no histórico.
**Registro de 28/11:** as seis variáveis foram adicionadas nos três ambientes,
mas o primeiro redeploy falhou em `/api/auth/session` com
`SyntaxError: Unexpected number in JSON at position 1` em `JSON.parse`. Isso
indica que `SUPABASE_JWT_PRIVATE_JWK` recebeu um valor não-JSON — provavelmente
o próprio UUID do `kid`. Corrigir removendo e readicionando `PRIVATE_JWK` nos
três ambientes com o JWK de uma linha (começa com `{`), mantendo
`SUPABASE_JWT_KID` como UUID.

**Decisão do usuário em 28/11:** **não** fazer rollback para HS256; corrigir o
JWK e manter o caminho ES256. `SUPABASE_JWT_SECRET` permanece temporariamente,
mas o app não deve voltar a assinar com ele.

**Registro de 28/11:** o usuário regravou em `SUPABASE_JWT_PRIVATE_JWK` um
**JWKS público** (`{"keys":[{...}]}`, sem `d`, com `ext:true` e
`key_ops:["verify"]`). Isso está **errado**: `lib/jwt.ts` espera um único JWK
privado, de uma linha, com o campo `d`. O JWKS público serve apenas para
verificação.

**Sequência de regravação registrada em 28/11:** as seis variáveis voltaram a
constar nos três ambientes (`PRIVATE_JWK` recriado; `KID` mantido). Não é
possível confirmar pelo CLI se o valor agora é o JWK privado correto — os
valores são Hidden.

**Validação pós-redeploy (29/11, 01:18Z):** o erro em `/api/auth/session`
evoluiu de `SyntaxError: Unexpected number in JSON at position 1` para
`Error [DataError]: Invalid keyData` / `TypeError: Invalid JWK EC key`
(`ERR_CRYPTO_INVALID_JWK`). Ou seja: o valor agora é JSON válido, mas ainda não
é um JWK privado EC utilizável — muito provavelmente continua sendo o JWKS
público com `keys` ou um JWK sem `d`.

**Correção final registrada em 29/11:** o usuário copiou o JWK privado correto
(com `d`), mas com o `kid` antigo em texto; o agente corrigiu o `kid` para o
UUID em memória, validou os campos públicos e gravou o JWK nos três ambientes
com `vercel env add ... --force --sensitive` via stdin. Nenhum valor secreto foi
impresso. Falta redeploy e teste de login.

**Diagnóstico das imagens (29/11, 01:30Z):** as URLs assinadas do Storage
retornam `400 InvalidJWT / signature verification failed`. O token da URL tem
`kid = 65265902-e7d2-40fe-85a9-544abc07a5e2` e `alg = HS256`. A chave pública
do app em Vercel é `sb_publishable_...`, sem `kid`, e a documentação do Supabase
confirma que a chave de assinatura de URLs do Storage é **separada** da chave
de Auth. Portanto o JWK privado de Auth não interfere nessas imagens. O
problema está na página **Storage → URL Signing Keys** do painel Supabase.

**Resolução registrada em 29/11:** o usuário alterou essa página. A chave ativa
antiga (`65265902-e7d2-40fe-85a9-544abc07a5e2`, `HS512 / Shared secret`) foi
substituída por `8b852fb1-d9cf-47ae-a021-05fd2617c3cd`, **`ES256 (ECC)`**.
Isso invalida as URLs assinadas com a chave antiga — incluindo as que falharam
com `InvalidJWT`. Não é necessário mexer no JWK de Auth nem nas variáveis da
Vercel. Basta recarregar a tela para gerar novas URLs assinadas com a nova
chave. Se alguma URL antiga persistir em cache, purgar o CDN do bucket/objeto.

**Atualização 29/11 (01:48Z):** a URL com `kid 8b852fb1…` foi testada e o erro
evoluiu de `400 InvalidJWT` para **`404 NoSuchKey / The resource was not
found`**. Portanto a assinatura agora é aceita; o JWKS já propagou a nova chave.
O que resta é investigar se o objeto existe no path assinado
(`marketing/eaf29983-1998-40a4-bd07-03ea09b4adfa/templates/0.23123174249657397.png`).

**Decisão do usuário em 29/11:** vai **refazer os cards de marketing** e
autorizou **excluir sem backup** os 6 objetos de `marketing` sob
`eaf29983-1998-40a4-bd07-03ea09b4adfa/templates/`. Medição prévia:
`birthday_templates` com `image_url` prefixada = 6; `storage.objects` com
prefixo de produção = 33 (destes, 6 referenciados). A exclusão deve ser feita
pela Storage API (`/api/storage/remove`), não por SQL, porque `UPDATE`/`DELETE`
em `storage.objects` não move/apaga o arquivo físico corretamente. Os outros 27
objetos órfãos de marketing **não** foram autorizados para exclusão.

**Script entregue ao usuário (29/11):** `fetch('/api/storage/remove', …)` no
console do navegador, com `bucket: 'marketing'` e `path` já prefixado
(`eaf29983-1998-40a4-bd07-03ea09b4adfa/templates/<arquivo>`) para cada um dos 6
arquivos. A rota valida que o prefixo coincide com o `organizationId` da sessão
(403 se divergir) e chama `storage.from('marketing').remove([path])`. A exclusão
não toca as 6 linhas de `birthday_templates` — o usuário vai recriar os cards e
isso cuida das referências. Verificação pós-exclusão (somente leitura):

```sql
select count(*) as restantes
  from storage.objects
 where bucket_id = 'marketing'
   and name like 'eaf29983-1998-40a4-bd07-03ea09b4adfa/templates/%';
```

Esperado: `0` para os 6 cards. Se algum arquivo físico órfão permanecer na chave
antiga sem prefixo (`templates/<arquivo>`), é inofensivo — a referência quebrada
foi removida e os cards serão recriados.

**Resultado registrado (29/11):** exclusão concluída. A verificação retornou
`restantes = 1`, e o nome era
`eaf29983-1998-40a4-bd07-03ea09b4adfa/templates/.emptyFolderPlaceholder` —
arquivo **interno do Supabase Storage** que representa a pasta vazia. Não faz
parte dos 6 cards autorizados, é inofensivo e **foi mantido** (sem autorização
para excluí-lo). Os 6 cards autorizados foram removidos via Storage API. Próximo
passo: usuário recria os cards em Configurações → Marketing & Relacionamento e
valida as imagens.

**Validação final (29/11):** usuário recriou os cards e confirmou no DevTools do
Firefox:

- `POST /api/auth/session` → **200** (sessão/JWT íntegros após a rotação ES256);
- miniaturas dos cards renderizando na página;
- Console → aba **Erros**: 8 entradas, **todas** `O cookie "__cf_bm" foi
  rejeitado por ter domínio inválido.` (ruído do Cloudflare em contexto
  cross-site). **Nenhum** `InvalidJWT`, `NoSuchKey`, `NS_ERROR_DOM_NETWORK_ERR`
  nem `[jwt] PostgREST recusou o token` / `42501`.

Conclusão: rotação de Auth (JWK `f2a1c7b4…`) e de Storage
(`8b852fb1…`, ES256) funcionando; imagens de marketing recuperadas via recriação
dos cards e exclusão dos 6 objetos quebrados. Rollout funcional fechado. As
ações de segurança após ~24 h de estabilidade também estão **concluídas** (ver
fechamento no topo): ponte HS256 removida, JWK exposto rotacionado e chave
antiga de Auth fora do JWKS.

### Rotação do JWK exposto (29/11)

O JWK de `f2a1c7b4-9e3d-4a6f-8b2c-5d7e9a0c1f34` teve a parte privada (`d`)
colada no chat e foi tratado como exposto. Para rotacionar sem compartilhar
valores:

1. O usuário removeu as chaves antigas do painel (limite de 3 *Previously used*
   impedia incluir nova chave). A tentativa de **Delete** foi bloqueada por
   cooldown de ~30 dias; o caminho correto no painel é o `⋮` → **Move to
   previously used**.
2. O usuário criou uma standby pelo botão do painel, mas chaves geradas pelo
   Supabase **não têm privada extraível** — o app precisa da privada em
   `SUPABASE_JWT_PRIVATE_JWK`, então essa standby não servia.
3. O agente gerou localmente uma chave EC P-256 com `kid` UUID
   `6c2af4e9-bacc-45af-8527-138df3cd8169`, escreveu em arquivo temporário fora
   do repo e colocou a JWK na área de transferência — nenhum valor impresso.
4. O usuário usou **Create Standby Key → Import an existing key** e colou a JWK.
   Depois clicou em **Rotate key**: a nova virou **Current** e `f2a1c7b4…` ficou
   como *Previously used*.
5. O agente atualizou `SUPABASE_JWT_PRIVATE_JWK` e `SUPABASE_JWT_KID` nos três
   ambientes da Vercel via stdin (`--force --sensitive`) e redeployou
   (`https://inove-juris-ka452x071-alcantarus-projects.vercel.app`, Ready).
6. O JWKS de Auth já publicou `6c2af4e9…`. Validação no navegador: console sem
   `[jwt] PostgREST recusou o token`, `42501`, `Invalid keyData` ou
   `ERR_CRYPTO_INVALID_JWK`; cabeçalho do token de sessão decodificado:
   `{"alg":"ES256","kid":"6c2af4e9-bacc-45af-8527-138df3cd8169"}`.

O arquivo temporário com a JWK privada foi apagado após a validação.

**Revogação da chave exposta (29/11):** o usuário revogou
`f2a1c7b4-9e3d-4a6f-8b2c-5d7e9a0c1f34` no painel. O JWKS ainda a mostrou
logo em seguida por causa do cache de ~10 min do discovery endpoint; a
revogação é instantânea nos produtos Supabase (Auth, Data API, Storage), que
não dependem desse cache. Uma segunda consulta alguns minutos depois ainda
mostrava a chave antiga — a doc indica limpeza de cache em até ~20 min. O
usuário confirmou login normal após a revogação, sem erros no console. Rotação
do JWK exposto concluída e validada.

**Concluído (01/12):** `SUPABASE_JWT_SECRET` foi removido dos três ambientes da
Vercel — `vercel env ls` não lista mais a variável. Não houve redeploy adicional
nesta data porque nenhuma variável mudou. A checagem final do `kid` por ambiente
está registrada no bloco de fechamento no topo deste plano.

```powershell
npx vercel env add SUPABASE_JWT_PRIVATE_JWK production
npx vercel env add SUPABASE_JWT_KID production
npx vercel env add SUPABASE_JWT_PRIVATE_JWK preview
npx vercel env add SUPABASE_JWT_KID preview
npx vercel env add SUPABASE_JWT_PRIVATE_JWK development
npx vercel env add SUPABASE_JWT_KID development
```

- `SUPABASE_JWT_PRIVATE_JWK`: JSON de uma linha gerado no Passo 2.
- `SUPABASE_JWT_KID`: `f2a1c7b4-9e3d-4a6f-8b2c-5d7e9a0c1f34`.
- Manter `SUPABASE_JWT_SECRET` temporariamente.
- Fazer deploy após configurar os três ambientes.

### Passo 5 — validar

1. Login; o `token` devolvido por `/api/auth/session` deve ter:
   - header `alg = ES256`;
   - header `kid = f2a1c7b4-9e3d-4a6f-8b2c-5d7e9a0c1f34`;
   - `role = authenticated`;
   - `session_id`, `environment`, `sub`;
   - `exp - iat = 600`.
2. Decodificar localmente — **não enviar o token para sites de terceiros**.
3. Console sem `[jwt] PostgREST recusou o token`.
4. Testar: login, navegação, heartbeat >10 min, portal do indicador,
   onboarding, RBAC 403, upload/signed-url.
5. Se aparecer mensagem de preflight, **voltar ao Passo 3** antes de seguir.

### Passo 6 — remover a ponte HS256 (após ~24 h estáveis)

```powershell
npx vercel env rm SUPABASE_JWT_SECRET production
npx vercel env rm SUPABASE_JWT_SECRET preview
npx vercel env rm SUPABASE_JWT_SECRET development
```

- Redeploy e repetir a validação. **Concluído (01/12):** a ponte já não existe
  na Vercel e `83b7ae9a…` já não consta no JWKS; a checagem do `kid` por ambiente
  está no bloco de fechamento no topo.

## 4. Rollback

1. Readicionar `SUPABASE_JWT_SECRET` nos três ambientes da Vercel e redeploy.
2. Remover `SUPABASE_JWT_PRIVATE_JWK` e `SUPABASE_JWT_KID` e redeploy.
3. Se necessário, repromover `83b7ae9a…` no Supabase.
4. Não apagar a chave antiga antes da estabilidade.

## 5. Tempo

- Trabalho ativo: **1–1,5 h**.
- Decorrido mínimo: ~1 dia por causa da estabilização de 24 h.
- Se Support for necessário: **1–3 dias úteis** adicionais.

## 6. Restrições

- Nenhuma credencial/chave no chat, docs, commit ou histórico de comando.
- Nenhum SQL de negócio; nenhuma alteração de código.
- Não comitar/publicar sem pedido explícito.
- Não remover a ponte HS256 antes das 24 h de estabilidade.
