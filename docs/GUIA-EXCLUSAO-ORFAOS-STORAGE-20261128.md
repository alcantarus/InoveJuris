# Guia rápido — excluir os 2 órfãos de `templates` (28/11/2026)

> **Decisão do usuário em 28/11:** sem download, sem backup. Excluir somente
> os dois objetos pela Storage API. O `DELETE` por SQL é bloqueado pela trigger
> `storage.protect_delete()` (`42501`) — não tentar burlá-la.

## Por que não há "referência para apagar"

Os dois arquivos abaixo estão no bucket `templates` mas **não têm linha** em
`document_templates`. Logo, não existe referência em tabela de negócio a ser
removida. O que precisa sair é apenas o objeto do Storage:

1. `1772776048729_clients.docx`
2. `1772776174546_clients1.docx`

Os outros três objetos de `templates` permanecem: `teste01` (production),
`confissao-de-divida` (test) e `Contrato` (production).

## Procedimento

No navegador, **logado no InoveJuris**, abra o Console (F12) e rode:

```js
const paths = [
  '1772776048729_clients.docx',
  '1772776174546_clients1.docx',
];

for (const path of paths) {
  const res = await fetch('/api/storage/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bucket: 'templates', path }),
  });
  console.log(path, res.status, await res.text());
}
```

A rota usa `service_role` **apenas no servidor** e valida a sessão. Nenhuma
credencial é colada no chat.

Esperado para cada linha: `200` com `{"removed":true,"bucket":"templates","path":"..."}`.

**Execução registrada em 28/11:** ambas as linhas retornaram `200` com
`removed: true`. O `undefined` impresso ao final é apenas o valor de retorno do
bloco no console do navegador, não indica falha.

Se aparecer `401`/`403`: sessão inválida ou sem permissão de modelos.
Se aparecer `500`: verificar log da rota antes de seguir.

**Importante:** fazer isso **antes** de publicar o código de prefixo por tenant.
Depois do deploy, a rota passa a esperar `<organization_id>/<arquivo>` e o
comando acima não encontraria o objeto.

## Verificação

Rode `docs/VERIFY-ORFAOS-STORAGE-20261128.sql` no SQL Editor. Esperado:
`orfaos_restantes = 0` e `situacao = OK`.

Depois rode `docs/VERIFY-STORAGE-TENANT-MAPEAMENTO`: em `templates`,
`sem_referencia` deve ser `0`.

## Se precisar desfazer

Não há rollback sem backup. A recuperação exigiria reenviar os arquivos, o que
foi expressamente dispensado.

## Arquivos relacionados

- `FORWARD-DELETE-STORAGE-ORFAOS-TEMPLATES-20261128.sql` — **obsoleto** (SQL bloqueado).
- `ROLLBACK-DELETE-STORAGE-ORFAOS-TEMPLATES-20261128.sql` — **obsoleto**.
- `BACKUP-ORFAOS-STORAGE-20261128.sql` — opcional, **não usar** por decisão do usuário.
- `VERIFY-ORFAOS-STORAGE-20261128.sql` — verificação somente-leitura.
