# Semântica dos helpers de RLS — decisão formal (27/11/2026)

> Documento de decisão. Não altera banco nem código por si só.
> Banco único: `production` e `test` são valores de `environment`.

## 1. `_rls_organization_id()`

**Contrato:** devolver a organização da sessão validada como `uuid`, ou `NULL`
quando não houver sessão/claim utilizável.

| Situação | Retorno | Motivo |
|---|---|---|
| Claim JWT válida com `organization_id` | UUID da claim | Fonte única autorizada |
| Sem claim / `request.jwt.claims = {}` | `NULL` | Fail-closed: sem sessão, sem tenant |
| `organization_id` vazia ou inválida | `NULL` | Fail-closed: nunca lançar exceção dentro de policy |
| GUC legado `custom.organization_id` preenchido | `NULL` se não houver claim | Fonte legada **não** é mais usada |
| Parâmetro enviado pelo front | Ignorado | Nunca aceitar org do cliente |

Implementação original: `nullif(public._rls_claims()->>'organization_id','')::uuid`.
O `VERIFY` de 27/11 mostrou que isso **lança 22P02** em claim malformada, em vez
de devolver `NULL`. Para cumprir o contrato, a função passou a capturar
`invalid_text_representation` e retornar `NULL` — o mesmo padrão já usado em
`get_auth_organization()`. Arquivos:
`FORWARD/VERIFY/ROLLBACK-HELPER-ORG-ID-CAST-SEGURO-20261127.sql`.

Não há fallback para `users.organization_id`: esse era exatamente o bug corrigido
em `49cfb21` (claim errada) e `4ac2595` (`get_auth_organization()` lendo claim).

## 2. `_rls_test_shared()`

**Contrato:** dizer se a homologação é compartilhada entre organizações.

| Situação | Retorno | Motivo |
|---|---|---|
| `tenant_test_scope` em `production` com `mode = 'shared'` | `true` | Decisão atual |
| `mode = 'dedicated'` | `false` | Volta a filtrar `test` por `organization_id` |
| Linha ausente ou valor inesperado | `false` | Fail-closed |
| Sem claim / claim inválida | Não altera o retorno | É configuração global, não estado da sessão |

Implementação atual: lê explicitamente a linha canônica
`system_settings WHERE key = 'tenant_test_scope' AND environment = 'production'`
e compara `value->>'mode' = 'shared'`. **Não filtra `organization_id`**: isso é
intencional, porque o trigger `trg_fill_organization_id` preenche essa coluna no
`INSERT` mesmo quando o forward passa `null`. O estado medido em 27/11 é:
1 linha, em `production`, `mode = shared`, com `organization_id` preenchido —
portanto **canônico e correto**. Nenhuma mudança de código ou dado é necessária.

Trocar `shared` por `dedicated` é mudança de configuração: exige
`FORWARD`/`VERIFY`/`ROLLBACK` próprios, nunca `UPDATE` direto.

## 3. Como as policies devem combinar os helpers

Formato canônico (já previsto em `MODELO-ESCOPO-AMBIENTE-TENANT`):

```sql
public._rls_can_access(environment)
and (
  (environment = 'production' and organization_id = public._rls_organization_id())
  or
  (environment = 'test' and public._rls_test_shared())
)
```

- **Produção:** só vê linhas da org da claim. Sem claim → `NULL` → nenhuma linha.
- **Teste compartilhado:** qualquer sessão válida vê/edita registros de `test`,
  independente da org. `_rls_can_access(environment)` continua sendo a primeira
  barreira — claim inválida não entra.
- **Superadmin:** não há exceção genérica. Um bypass, se desejado, precisa de
  lista explícita e decisão separada.

## 4. Limites atuais

- Ainda não existe `organization_members` (membership real). Hoje a org vem da
  claim, que por sua vez vem do ambiente (`lib/organization.ts`).
- Quando membership for implantado, o **contrato destes helpers continua o
  mesmo**: `_rls_organization_id()` deve continuar devolvendo a org ativa da
  sessão; muda apenas a origem interna (claim enriquecida com membership).
- `test` compartilhado é uma decisão transitória de homologação, não desenho
  definitivo de multi-tenant.

## 5. Verificação

`docs/VERIFY-SEMANTICA-HELPERS-RLS-20261127.sql` (somente leitura, GUCs com
escopo de transação e `rollback`) cobre: produção, teste, sem claim, claim
inválida, GUC legado ignorado, modo `shared`, grants e definição das funções.

## 6. Status do passo 6 do roadmap

**Decisão formal concluída.** O `VERIFY` encontrou uma divergência real
(`_rls_organization_id()` lançava exceção em claim inválida) e o forward de
correção está preparado para execução pelo usuário. Nenhuma policy ou dado de
negócio foi alterado. `_rls_test_shared()` já atendia ao contrato sem mudança.
