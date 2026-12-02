# Runbook — rotação da senha do pooler do Supabase (02/12/2026)

> **Motivo:** a senha do pooler foi gravada em texto puro no `.env.example` nos
> commits `b40ae73` e `aa21718` (linha 38). O arquivo atual está limpo, mas o
> segredo permanece no histórico do Git. O parecer de impacto manda tratar a
> credencial como **comprometida**.
>
> **Confirmação de risco (02/12/2026):** a credencial antiga **ainda autentica**.
> Teste de conexão direto ao pooler `aws-1-sa-east-1.pooler.supabase.com`, usuário
> `postgres.jhlxzqsgmudkbjkynqdl`, banco `postgres`: conexão bem-sucedida.
> Portanto não é um falso positivo — a rotação é necessária.

> **Quem executa o quê:** o agente **não executa SQL** e **não acessa o dashboard**
> do Supabase. Os passos abaixo são para o usuário. Nenhuma senha deve ser colada
> no chat, em documento do repo ou no histórico do shell.

---

## 1. Consumidores da credencial

Atualize **todos** após a rotação; qualquer um esquecido para de conectar.

| Consumidor | Onde fica | Observação |
|------------|-----------|------------|
| `local-agent.js` (backup/`pg_dump`) | `DB_URL_POOLER` no ambiente da máquina que roda o agente | Lê a URI completa do pooler (`local-agent.js`, linha 25). |
| `.env.local` de desenvolvimento | máquina local | Se existir `DB_URL_POOLER`, atualizar. |
| Backup/restore scripts | `C:\InoveTecnologia\InoveJuris-Backups\` | Conferir qualquer `.env`/script com a URI antiga. |
| Vercel (se a variável existir) | Project Settings → Environment Variables | Conferir `DB_URL_POOLER` em Production/Preview/Development. |
| Ferramentas manuais (psql, DBeaver, TablePlus etc.) | perfis locais | Remover a senha antiga salva. |

> A `service_role` key, a `anon` key e o JWT de sessão **não** mudam com esta
> rotação. Isto é apenas a senha do **banco** (`postgres.<ref>`).

---

## 2. Rotacionar no dashboard

1. Abrir o projeto no Supabase.
2. **Project Settings → Database**.
3. Em **Database password**, clicar em **Reset database password**.
4. Gerar uma senha forte (gerenciador de senhas; não usar a antiga nem variantes).
5. Copiar a senha **apenas** para o gerenciador de senhas e para os consumidores.
6. Confirmar a operação quando o dashboard pedir.

> O Supabase pode exibir a **nova connection string** já com a senha. Use-a para
> montar a URI do pooler:
> `postgresql://postgres.<ref>:<SENHA_URL_ENCODED>@aws-1-sa-east-1.pooler.supabase.com:5432/postgres`
>
> Se a senha tiver caracteres especiais (`@`, `:`, `/`, `#`, `?`, `&`, `%`),
> faça URL-encode antes de colar.

---

## 3. Atualizar os consumidores

### 3.1 Ambiente local / agente de backup

```powershell
# Não cole a senha no chat nem em arquivo versionado.
# Preferir o gerenciador de variáveis do sistema ou um .env local ignorado pelo Git.
```

- Definir `DB_URL_POOLER` com a URI nova no ambiente onde `local-agent.js` roda.
- Reiniciar o processo do agente (ele lê a variável na inicialização).
- Rodar um ciclo de backup de teste e conferir o log de status.

### 3.2 Vercel (se aplicável)

- Project Settings → Environment Variables → `DB_URL_POOLER`.
- Atualizar **Production**, **Preview** e **Development**.
- Fazer redeploy para o novo valor entrar em vigor.

### 3.3 Ferramentas locais

- Atualizar o perfil salvo (DBeaver/TablePlus/psql/`pgAdmin`).
- Apagar a entrada antiga, não apenas sobrescrever.

---

## 4. Verificação pós-rotação

1. **Senha antiga deve falhar:** tentar conectar com a URI antiga e confirmar erro
   de autenticação (`password authentication failed`).
2. **Senha nova deve funcionar:** conectar com a URI nova ao pooler
   (`...pooler.supabase.com:5432`, usuário `postgres.<ref>`, banco `postgres`).
3. **Agente de backup:** executar um ciclo e confirmar `SUCCESS`/arquivo gerado.
4. **Aplicação:** login, uma leitura e uma escrita simples (ex.: abrir Clientes e
   salvar um registro de teste) para confirmar que o runtime não usa a URI antiga.
5. **Vercel:** conferir logs do deploy mais recente sem erro de conexão.

---

## 5. Higiene do histórico (opcional, depois da rotação)

A rotação resolve o risco de uso da credencial. Reescrever o histórico do Git
(`git filter-repo`/BFG) é **opcional** e **não substitui** a rotação; se for
feito, exige force-push coordenado e quebra clones existentes. Decisão do usuário.

---

## 6. Registro de execução

| Data | Etapa | Resultado |
|------|-------|-----------|
| 02/12/2026 | Confirmação de que a senha antiga ainda autentica | ✅ `CONECTOU_SENHA_ANTIGA_AINDA_VALIDA` |
| — | Reset no dashboard | ⏳ Pendente (usuário) |
| — | Atualização dos consumidores | ⏳ Pendente |
| — | Verificação pós-rotação (antiga falha / nova funciona) | ⏳ Pendente |
