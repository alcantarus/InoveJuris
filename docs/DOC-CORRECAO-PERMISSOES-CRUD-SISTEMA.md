# DOC — Correção de segurança e UX: permissões por ação (CRUD) em todo o sistema

**Data:** 30/11/2026 (adibido para próxima etapa)
**Status:** Documento original de 30/11. **Atualização 01/12/2026:** a Fase 3 foi aplicada na homologação/demo (`VERIFY-FASE3` OK); a Fase 3D (produção + RLS granular) **não iniciou**. Estado real e plano por lotes em `docs/ESTADO-ATUAL-20261201.md` e `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`.
**Origem:** Teste com usuário Heitor — permissão apenas de visualizar Dashboard e Clientes, mas conseguiu abrir tela de cadastro de cliente.

---

## 1. Problema identificado

O Heitor tem permissão de **somente leitura** em Clientes (`canAccessClients = true`), mas:

1. O menu lateral mostra "Clientes" (só exige flag de leitura).
2. O botão **"Novo Cliente"** na tela `/clientes` aparece sem checar permissão de criação.
3. A tela de cadastro executa `supabase.from('clients').insert(...)` sem verificar se o usuário tem `clients.create`.
4. Não há RLS na tabela `clients` que impeça um usuário comum de inserir.

**Resultado:** usuário com permissão de leitura consegue acessar tela de cadastro e tentar salvar. Se o banco não barrar, o cadastro é efetivado indevidamente.

---

## 2. O que já está pronto (Fase 3 — código concluído, não aplicado)

### `lib/permissions.ts`
- `MENU_PERMISSION` — rota → chave CRUD de leitura (ex: `/clientes` → `clients.read`)
- `FLAG_PERMISSION` — flag antiga → chave CRUD (ex: `canAccessClients` → `clients.read`)
- `PERMISSION_FLAG` — inverso de `FLAG_PERMISSION`
- `canFromFlags(user, slug)` — avalia pelas flags antigas (produção, até Fase 3D)

### `lib/auth.tsx` (cliente)
- `can(slug)` — retorna `true` se o usuário tem a permissão:
  - Superadmin → sempre `true`
  - Homologação → usa `permissions` do servidor (CRUD)
  - Produção → usa `canFromFlags` (flags antigas)

### `lib/server-auth.ts` (servidor)
- `serverCan(ctx, slug)` — mesma lógica no servidor para rotas de API
- `requireAdminContext(permission)` — protege rotas admin
- `requireSuperadminContext()` — protege operações de superadmin

### `app/organizacao/page.tsx` (MODULES)
- Mapeia todas as ações CRUD por módulo:
  - Clientes: `clients.read`, `clients.create`, `clients.update`, `clients.delete`
  - Processos: `processes.read`, `processes.create`, `processes.update`, `processes.delete`
  - Contratos: `contracts.read`, `contracts.create`, `contracts.update`, `contracts.delete`
  - Contas a Receber: `receivables.read`, `receivables.create`, `receivables.update`
  - Fluxo de Caixa: `cashflow.read`
  - Prazos: `prazos.read`, `prazos.create`, `prazos.update`
  - Calendário: `calendario.read`, `calendario.create`, `calendario.update`
  - Publicações: `publicacoes.read`, `publicacoes.create`, `publicacoes.update`
  - Documentos: `documents.read`, `documents.create`, `documents.update`, `documents.delete`
  - Gestão de Leads: `leads.read`, `leads.create`, `leads.update`
  - Relatórios: `reports.read`, `reports.create`
  - Usuários: `users.read`, `users.create`, `users.update`, `users.delete`
  - Configurações: `settings.read`, `settings.update`
  - Auditoria: `audit.read`

---

## 3. Arquitetura de correção (4 camadas)

### Camada 1 — Guarda de rota por ação
Criar hook reutilizável e componente condicional.

**Arquivo novo:** `lib/use-permission.ts` (ou adicionar em `lib/auth.tsx`)

```tsx
import { useAuth } from '@/lib/auth'

export function useCan(slug: string): boolean {
  const { can } = useAuth()
  return can(slug) === true
}
```

**Componente condicional:**

```tsx
export function Can({
  slug,
  children,
  fallback,
}: {
  slug: string
  children?: React.ReactNode
  fallback?: React.ReactNode
}) {
  const { can } = useAuth()
  return can(slug) ? children ?? <></> : fallback ?? <></>
}
```

### Camada 2 — Botões de ação condicionais (UX)

Em cada página, botões "Novo", "Editar", "Excluir" aparecem/desabilitam baseado na permissão de **criação/edição/exclusão**.

**Exemplo — `app/clientes/page.tsx`:**

```tsx
import { useCan } from '@/lib/use-permission'

export default function ClientesPage() {
  const { user } = useAuth()
  const canCreateClients = useCan('clients.create')
  const canUpdateClients = useCan('clients.update')
  const canDeleteClients = useCan('clients.delete')

  return (
    <DashboardLayout>
      {/* ... */}
      
      {/* Botão Novo Cliente — só aparece se tem permissão de criar */}
      {canCreateClients && (
        <button
          onClick={() => handleOpenModal()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition-colors shadow-sm"
        >
          <Plus size={20} />
          Novo Cliente
        </button>
      )}

      {!canCreateClients && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-3 text-rose-800">
          <AlertTriangle className="text-rose-500 shrink-0" size={20} />
          <p className="text-sm">
            <strong>Sem permissão:</strong> você não pode cadastrar clientes.
            Solicite acesso ao administrador.
          </p>
        </div>
      )}

      {/* Na tabela, nas ações de cada linha: */}
      {canUpdateClients && <Link href={`/clientes/${client.id}`}>Editar</Link>}
      {canDeleteClients && <button onClick={() => handleDelete(e, client.id)}>Excluir</button>}
    </DashboardLayout>
  )
}
```

### Camada 3 — Validação no frontend antes de salvar

No `executeSubmit` (ou equivalente), verificar permissão **antes** de chamar o Supabase:

```tsx
const handleSave = async () => {
  if (editingClient && !canUpdateClients) {
    alert('Você não tem permissão para editar clientes.')
    return
  }
  if (!editingClient && !canCreateClients) {
    alert('Você não tem permissão para cadastrar clientes.')
    return
  }
  await executeSubmit(clientData)
}
```

### Camada 4 — RLS no banco (última linha de defence)

O frontend pode ser burlando. O banco precisa de policies restritivas por ação.

**Exemplo (ilustrativo, não executar ainda):**

```sql
-- Tabela clients: insert só com permissão de clients.create
create policy "clients insert only with permission" on public.clients
  for insert to authenticated
  with check (
    -- verificar via função user_can_for ou equivalente
    public.user_can_for(auth.uid(), null, 'clients.create')
  );
```

Isso está previsto para a **Fase 3D** (policies granulares por ação). Até lá, o frontend é a guarda principal.

---

## 4. Checklist completo de páginas e chaves CRUD

| Página | Módulo | Chaves CRUD necessárias |
|--------|--------|------------------------|
| `app/clientes/page.tsx` | Clientes | `clients.read`, `clients.create`, `clients.update`, `clients.delete` |
| `app/clientes/[id]/page.tsx` | Clientes | `clients.read`, `clients.update`, `clients.delete` (tags, interações, etc.) |
| `app/processos/page.tsx` | Processos | `processes.read`, `processes.create`, `processes.update` |
| `app/processos/[id]/page.tsx` | Processos | `processes.read`, `processes.update`, `processes.delete` |
| `app/contratos/page.tsx` | Contratos | `contracts.read`, `contracts.create`, `contracts.update`, `contracts.delete` |
| `app/contas-a-receber/page.tsx` | Contas a Receber | `receivables.read`, `receivables.create`, `receivables.update` |
| `app/fluxo-caixa/page.tsx` | Fluxo de Caixa | `cashflow.read` |
| `app/fluxo-caixa/movimentacoes/page.tsx` | Fluxo de Caixa | `cashflow.read`, `cashflow.create`, `cashflow.update` |
| `app/fluxo-caixa/contas/page.tsx` | Contas | `cashflow.read`, `cashflow.create`, `cashflow.update` |
| `app/fluxo-caixa/categorias/page.tsx` | Categorias | `cashflow.read`, `cashflow.create`, `cashflow.update`, `cashflow.delete` |
| `app/produtos/page.tsx` | Produtos | `products.read` |
| `app/prazos/page.tsx` | Prazos | `prazos.read`, `prazos.create`, `prazos.update` |
| `app/calendario/page.tsx` | Calendário | `calendario.read`, `calendario.create`, `calendario.update` |
| `app/publicacoes/page.tsx` | Publicações | `publicacoes.read`, `publicacoes.create`, `publicacoes.update` |
| `app/documentos/page.tsx` | Documentos | `documents.read`, `documents.create`, `documents.update`, `documents.delete` |
| `app/leads/page.tsx` | Gestão de Leads | `leads.read`, `leads.create`, `leads.update` |
| `app/relatorios/page.tsx` | Relatórios | `reports.read`, `reports.create` |
| `app/advogados/page.tsx` | Advogados | `lawyers.read`, `lawyers.create`, `lawyers.update`, `lawyers.delete` |
| `app/indicadores/page.tsx` | Indicadores | `indicators.read` |
| `app/auditoria/page.tsx` | Auditoria | `audit.read` |
| `app/usuarios/page.tsx` | Usuários | `users.read`, `users.create`, `users.update`, `users.delete` |
| `app/configuracoes/page.tsx` | Configurações | `settings.read`, `settings.update` |

Páginas que usam `DashboardLayout` e já têm proteção de rota por módulo (leitura), mas precisam de proteção por ação:
- Todas acima que possuem botões de cadastro/edição/exclusão.

---

## 5. Ordem de aplicação recomendada

1. **Aplicar Fase 3 no banco** (arquivos SQL já preparados em `docs/`):
   - `VERIFY-FASE3-MEDICAO-20261201.sql`
   - `FORWARD-FASE3-HELPERS-20261201.sql`
   - `FORWARD-FASE3-BACKFILL-DEMO-20261201.sql`
   - `FORWARD-FASE3-RLS-DEMO-20261201.sql`
   - `VERIFY-FASE3-20261201.sql`

2. **Criar hook `useCan(slug)`** e componente `<Can>` em `lib/`

3. **Corrigir páginas uma por uma**, começando por `app/clientes/page.tsx` (caso reportado)

4. **Após Fase 3D**: trocar produção para CRUD também e adicionar RLS restritivo no banco

---

## 6. Arquivos SQL relacionados (já em docs/)

- `docs/FORWARD-FASE3-HELPERS-20261201.sql`
- `docs/FORWARD-FASE3-BACKFILL-DEMO-20261201.sql`
- `docs/FORWARD-FASE3-RLS-DEMO-20261201.sql`
- `docs/VERIFY-FASE3-MEDICAO-20261201.sql`
- `docs/VERIFY-FASE3-20261201.sql`
- `docs/ROLLBACK-FASE3-RLS-DEMO.sql`
- `docs/ROLLBACK-FASE3-BACKFILL.sql`
- `docs/ROLLBACK-FASE3-HELPERS.sql`

---

## 7. Riscos e precauções

- **Não alterar P0 policies existentes.** A Fase 3 adiciona policies restritivas adicionais (`AS RESTRICTIVE`), não remove nem reescreve as P0.
- **Produção continua lendo flags `canAccess*`** até a Fase 3D. A correção de frontend funciona em ambos os ambientes, mas a fonte de verdade no backend ainda é dual-read.
- **RLS restritiva no banco fica para a Fase 3D** — é o passo de maior risco (pode quebrar o app se feita às pressas).
- **O agente não executa SQL.** O usuário roda tudo no SQL Editor do Supabase.

---

## 8. Próxima etapa

Quando decidir executar:
1. Rode os SQL da Fase 3 no SQL Editor (ordem acima).
2. Importe este documento e comece pela correção de `app/clientes/page.tsx`.
3. Valide com o Heitor (ou outro usuário de teste com permissão só de leitura).
