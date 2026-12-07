# Evidência · Fase E - validação formal · 07/12/2026

**Escopo:** reexecução dos scripts VERIFY da Fase 3D e smoke final após o Lote 7
(depreciação das flags legadas), consolidando o encerramento técnico do RBAC/RLS.

## Resultados

| Verificação | Resultado |
|---|---|
| Scripts `VERIFY-FASE3D-*.sql` reexecutados (cada um em transação com `ROLLBACK`) | **49 de 49 OK, 0 falhas** |
| Tabelas do schema `public` sem RLS | **0** (144 de 144 com RLS) |
| Policies totalmente permissivas (`USING true` / `WITH CHECK true`) | **0** (464 policies) |
| Grants de `anon` em tabelas internas de backup | **0** (83 revogadas em 02/12/2026) |
| `tsc --noEmit` | **0 erros** |
| ESLint | mesmo baseline pré-existente (20 erros / 10 avisos, todos anteriores) |
| Produção | último deploy READY em https://inove-juris.vercel.app |

Comando de reprodução: executar cada `docs/VERIFY-FASE3D-*.sql` com `psql` dentro de
`begin; ... rollback;` (somente leitura garantida). Resultado salvo em
`verify-fase3d-results.txt` no diretório de trabalho da sessão.

## Janela de observação (Fase E) - pendente de uso real

Checklist a acompanhar em produção:

- [ ] 403 inesperados em telas de uso legítimo
- [ ] Login, expiração de sessão e troca de ambiente
- [ ] Troca de organização
- [ ] Notificações (sino e página)
- [ ] Portal do indicador (link público)
- [ ] Onboarding de cliente (link público)

## Próximos passos registrados

1. Concluir a janela de observação acima (depende de uso real).
2. **Cleanup do legado `canAccess*`** - solicitado pelo usuário em 07/12/2026 para ser
   executado ao final: migrar a decisão de ambiente para os vínculos de organização,
   remover as colunas do payload SQL, simplificar a interface `User` e o schema legado do setup.
3. Passo 11 (restore em banco novo) e Passo 13 (multi-tenant para locação + pen test).
