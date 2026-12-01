# Mensagem de login indevida: "E-mail ou senha inválidos." quando a conta está expirada

**Data:** 01/12/2026  
**Status:** **Documentado para decisão futura. NADA foi implementado nem alterado** (nem frontend, nem banco, nem commit/push/deploy).  
**Pedido do usuário:** hoje, quando a `expiration_date` (Data de Expiração de Acesso) já passou, o login mostra **"E-mail ou senha inválidos."**. Quer mensagem condizente, ex.: **"Usuário com data de acesso expirada"**. Pediu-se apresentar algumas soluções.  
**Regra permanente:** banco **único**; `production`/`test` são valores de `environment`. **Agente não executa SQL** — qualquer alteração no banco é entregue como `FORWARD` + `VERIFY` + `ROLLBACK` e **o usuário executa no SQL Editor do Supabase**. Commit/push/deploy só com pedido explícito. Nunca expor credenciais/secrets.

---

## 1. Causa raiz (o banco sabe, a UI não recebe)

A cadeia de autenticação no `/login` é:

```
app/login/page.tsx (handleValidate)
  → lib/auth.tsx validateCredentials(...)            // lib/auth.tsx ~313
      → postAuth('authenticate', {email,password})   // lib/auth.tsx ~116
          → POST /api/auth/session {action:'authenticate'}
              → app/api/auth/session/route.ts ~137-156
                  → supabase.rpc('app_authenticate', {...})
                    → public.app_authenticate(...)   // SQL
```

### 1.1 O banco JÁ distingue `account_expired`, mas com mensagem errada

`supabase/migrations/20261118150000_auth_session_hardening.sql`, `public.app_authenticate(text,text,text,text)`, ~185–193:

```sql
if v_user.expiration_date is not null and v_user.expiration_date < current_date then
  insert into public.login_attempts (email, ip_address, user_agent, reason, attempted_at)
  values (v_email, p_ip, left(coalesce(p_user_agent, ''), 500), 'Conta expirada', now());
  return jsonb_build_object(
    'success', false,
    'error', 'E-mail ou senha inválidos.',   -- <<<< mensagem indevida
    'code', 'account_expired'                -- <<<< mas o código correto JÁ é devolvido
  );
end if;
```

### 1.2 Onde o `code` é descartado

- **API** `app/api/auth/session/route.ts`:
  - `fail(error, status=400)` (~65): `return NextResponse.json({ success:false, error }, { status })` — **não envia `code`**.
  - `authenticate` (~149): `if (!data?.success) return fail(data?.error || 'E-mail ou senha inválidos.', 401)` — repassa `data.error`, **não repassa `data.code`**.
- **`lib/auth.tsx`** `postAuth` (~116): em `!response.ok`, `throw new Error(data?.error || 'Falha de comunicação...')` — **lança só a mensagem; `code` se perde**.
- **`lib/auth.tsx`** `validateCredentials` (~313): `catch (err) { return { success:false, error: err?.message || ... } }` — **não devolve `code`**; retorno tipado `{ success, user?, challenge?, error? }`.
- **Tela** `app/login/page.tsx` ~159: `setError(result.error || 'E-mail ou senha inválidos.')`.

Resultado: a UI só consegue mostrar o `error` genérico `"E-mail ou senha inválidos."`.

### 1.3 Mensagem indevida ≠ senha errada

- `code='account_expired'` com `error='E-mail ou senha inválidos.'` → usuário acha que errou a senha.
- `code='invalid_credentials'` com mesmo `error` → realmente credenciais inválidas.

---

## 2. Regra de expiração hoje

- Campo `users.expiration_date` (date, nullable). `null` = **nunca expira** ("Nunca expira" na UI).
- Bloqueio quando `v_user.expiration_date is not null and v_user.expiration_date < current_date`.
- **No próprio dia da expiração ainda é permitido entrar**; bloqueia a partir do dia seguinte.
- Campo exposto em `/organizacao` (Passo 1) e `/usuarios`; grava `expiration_date` como `null` ou `YYYY-MM-DD`; `app_admin_save_user` aceita `expiration_date` (`nullif(...,'')::date`, `null` = nunca).
- Edição preserva a data atual; não é mais zerada. Commit de restauração `1ddd080`.
- Reforços existentes no repositório (estado final na instância precisa confirmar por `VERIFY`):  
  - `p1_1` `_auth_session_payload` retorna `null` se `expiration_date < current_date`;  
  - `_rls_session_valid()` exige `(u.expiration_date is null or u.expiration_date >= current_date)`;  
  - `docs/FORWARD-SESSION-TOLERANCIA-20261129.sql` `app_validate_session`; `app_switch_environment`.  
  - `app_complete_login` em `20261118150000` **não** recheca `expiration_date`, mas a sessão criada não valida e `_rls_session_valid` bloqueia; verificar instância.

---

## 3. `code`s que o banco já devolve

| `code` | Quando | `error` hoje | Já tem mensagem certa? |
|---|---|---|---|
| `invalid_credentials` | e-mail inexistente **ou** senha errada | `E-mail ou senha inválidos.` | genérico de propósito |
| `account_expired` | `expiration_date < current_date` | `E-mail ou senha inválidos.` | **NÃO — é a falha relatada** |
| `rate_limited` | ≥5 tentativas/10 min | `Muitas tentativas de acesso. Tente novamente em 10 minutos.` | sim |
| `invalid_challenge` | challenge inválido/expirado (`app_complete_login`) | `A validação expirou. Faça login novamente.` | sim |
| (sem code) | `app_complete_login` ambiente sem permissão | `Você não tem permissão para acessar o Ambiente...` | sim |

---

## 4. Achados de segurança relevantes

1. **Expiração checada ANTES da senha** (`app_authenticate`, ~185 antes de ~197 `extensions.crypt`).  
   - `account_expired` é devolvido **sem validar a senha**. Com um e-mail, dá para distinguir “conta expirada” de “senha errada” **sem saber a senha** (enumeração + probing).  
   - Mesmo que a mensagem da UI seja corrigida (Solução 1), a informação já vaza no `code`/HTTP 401.  
   - **Mitigação:** verificar senha primeiro; só então checar `expiration_date`.
2. **`login_attempts` não é gravado no branch `account_expired`.** Só `'Credenciais inválidas'` e `'Senha inválida'` são inseridos; o `reason='Conta expirada'` é inserido (mas, como está, **antes** da senha). Probing de expiração **não conta** para o `rate_limited` (≥5/10min).  
   - **Mitigação:** mover branch para após senha e **inserir `login_attempts`**.
3. **E-mail inexistente vs senha errada já são iguais** (`v_generic`). Bom.
4. **`service_role` bypassa RLS**; a API valida; nada muda aqui.
5. `app_complete_login` (na migration base) não recheca `expiration_date`, mas `_auth_session_payload`/`_rls_session_valid`/`app_validate_session` no repositório bloqueiam. Confirmar com `VERIFY`.
6. **Não revelar `expiration_date`** na resposta salvo Solução 4 + senha válida + considerar LGPD.

---

## 5. Soluções propostas (nenhuma aplicada)

### Solução 1 — Frontend puro, **sem SQL** (mais rápida)

Usar o `code` que **o banco já envia**; só estava sendo descartado.

Arquivos:
- `app/api/auth/session/route.ts`
  - `fail(error, status=400, code?)` incluir `code`.
  - `authenticate`: `fail(msg, 401, data?.code)`.
- `lib/auth.tsx`
  - `postAuth`: lançar erro customizado com `code` (ex.: `class AuthRequestError extends Error { code?: string; status?: number }`) ou **não lançar** para `action==='authenticate'`, devolver o JSON.
  - `validateCredentials`: `{ success, user?, challenge?, error?, code? }`.
- `app/login/page.tsx`
  - `result.code === 'account_expired'` ⇒ mensagem própria; demais `result.error`.

Mensagem sugerida:
> **Usuário com data de acesso expirada.**  
> Seu acesso foi bloqueado pela data de expiração. Procure o administrador do escritório.

**Prós:** sem SQL; rápido.  
**Contras:** **herda a ordem “expirar antes da senha”** → a mensagem pode aparecer mesmo com **senha errada**, e a informação de conta expirada continua **não confiável/enumerável**. Não satisfaz plenamente “mensagem condizente”.

### Solução 2 — **Banco + frontend** (RECOMENDADA)

Inclui **Solução 1** + `FORWARD`/`VERIFY`/`ROLLBACK` reescrevendo **só `public.app_authenticate`** (**o usuário executa**; agente não executa SQL):

Ordem corrigida:
1. valida e-mail/senha (e rate limit);
2. `if not found` / senha inválida → `v_generic`;
3. **só então** `expiration_date` → `account_expired` + `error='Usuário com data de acesso expirada.'` + `code='account_expired'`;
4. `insert login_attempts` reason `'Conta expirada'`;
5. manter `invalid_credentials`, `rate_limited`, `invalid_challenge`.

```sql
-- exemplo de branch após validar senha
if v_user.expiration_date is not null and v_user.expiration_date < current_date then
  insert into public.login_attempts (email, ip_address, user_agent, reason, attempted_at)
  values (v_email, p_ip, left(coalesce(p_user_agent,''),500), 'Conta expirada', now());
  return jsonb_build_object(
    'success', false,
    'error', 'Usuário com data de acesso expirada.',
    'code', 'account_expired'
  );
end if;
```

**Prós:** mensagem correta **e** só aparece a quem tem credenciais válidas mas conta expirada; fecha enumeração/força-bruta; rate-limit aplica.  
**Contras:** exige aplicar SQL; testar regressão de login. **Não altera** regra de expiração nem outras RPCs se guard restrito.

### Solução 3 — **Só SQL** (mínima no banco)

No branch `account_expired`, trocar `error` hardcoded `'E-mail ou senha inválidos.'` → `'Usuário com data de acesso expirada.'`; manter `code`. Como a API repassa `data.error`, funciona **sem mexer no frontend**.  
**Contras:** **não** resolve ordem senha×expiração nem `login_attempts`. (Solução 1 não é necessária neste caso.)

### Solução 4 — Mensagem enriquecida

SQL retorna `expiration_date` no JSON `account_expired`; UI exibe **“Acesso expirado em DD/MM/AAAA. Fale com o administrador.”**  
**Prós:** ação clara. **Contras:** revelar data exige **senha válida**; considerar LGPD; mais lógica. Requer SQL + frontend.

### Solução 5 — Mensagem única (máxima segurança; por contraste)

Manter `invalid_credentials`; exibir **“E-mail, senha ou conta sem acesso.”**  
**Não atende** o pedido de precisão; listar para comparação. Recomendar só se preferir não revelar motivo.

---

## 6. Recomendação

**Solução 2** (SQL reordenar + propagar `code` + mensagem padronizada), com texto:

> **Usuário com data de acesso expirada.**  
> Seu acesso foi bloqueado pela data de expiração. Procure o administrador do escritório.

- Se quiser só melhorar a UI rápido **aceitando** a ressalva de ordem: **Solução 1**.
- Se preferir mudança mínima no banco sem frontend: **Solução 3**.

---

## 7. Verificação sugerida (quando implementar)

Frontend + (se Solução 2) aplicar SQL pelo usuário e rodar `VERIFY`.

1. `npx tsc --noEmit`; `npx eslint app/login/page.tsx lib/auth.tsx app/api/auth/session/route.ts`.
2. Usuário `expiration_date=null` → entra.
3. `expiration_date` futura → entra.
4. `expiration_date = current_date` → entra (bloqueia a partir do dia seguinte).
5. `expiration_date` passada + **senha correta** → **"Usuário com data de acesso expirada."**; sem sessão; `login_attempts` `reason='Conta expirada'`.
6. `expiration_date` passada + **senha errada** → **"E-mail ou senha inválidos."** (não revelar expirada; Solução 2).
7. E-mail inexistente + qualquer senha → "E-mail ou senha inválidos."
8. ≥5 tentativas/10min → "Muitas tentativas..." (`rate_limited`).
9. `/organizacao` continua salvando `expiration_date`; `null` = Nunca expira.
10. Sessão ativa de conta que expira no meio: `_auth_session_payload`/`_rls_session_valid`/`app_validate_session` derrubam; verificar logout.

---

## 8. Arquivos

| Papel | Arquivo / local |
|---|---|
| Banco `app_authenticate` | `supabase/migrations/20261118150000_auth_session_hardening.sql` (~132–213; expiração ~185–193; senha ~195–201; `v_generic` ~149–153; `rate_limited` ~167–173; attempts ~179–201; `login_challenges` ~203–205) |
| Reforço sessão `p1_1` | `supabase/migrations/p1_1/01_p1_1_session_rls_apply.sql` (`_auth_session_payload` ~76; `_rls_session_valid` ~108) |
| `app_complete_login` | `20261118150000...sql` ~215+ (`invalid_challenge`; verificar `expiration_date` em produção) |
| `app_validate_session` | `docs/FORWARD-SESSION-TOLERANCIA-20261129.sql` |
| `app_admin_save_user` | `docs/FORWARD-ADMIN-TESTENV-20261202.sql`, `supabase/migrations/20261118160000_module_permissions.sql`, `20261118150000...sql` |
| `expiration_date` restaurada | `app/organizacao/page.tsx`, `app/usuarios/page.tsx`; commit `1ddd080` |
| API `authenticate` + `fail` | `app/api/auth/session/route.ts` (~65, ~137–156) |
| `postAuth` / `validateCredentials` | `lib/auth.tsx` (~116, ~313) |
| Tela `/login` | `app/login/page.tsx` (~130–162; erro ~159; `postAuth` throw path) |
| Administrador/Anderson superadmin | `docs/FORWARD-ADMIN-TESTENV-20261202.sql`, `docs/FORWARD-ACESSO-IRRESTRITO-20261202.sql` |
| Multi-tenant pendências | `docs/PENDENCIAS-MULTITENANT-20261130.md`, `docs/ROADMAP-MULTITENANT-20261127.md` |

---

## 9. Nada foi feito

- Nenhuma alteração em `app_authenticate`, `app_complete_login`, `_auth_session_payload`, `_rls_session_valid`, `app_admin_save_user`, frontend, API.
- Nenhum SQL executado (agente não executa SQL; usuário roda `FORWARD`/`VERIFY`/`ROLLBACK`).
- Nenhum commit/push/deploy.
- Nenhuma credencial/secret exibido.

Decidir depois entre **Solução 1 / 2 / 3 / 4 / 5**.
