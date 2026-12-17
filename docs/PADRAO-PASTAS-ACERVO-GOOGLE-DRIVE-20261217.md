# Padrão de pastas do Acervo no Google Drive

Data: 2026-12-17. Decisão de Al: toda gravação no Acervo usa nome da
organização e ambiente legível. Nunca pasta com `organization_id` cru,
`production` ou `test`.

## Árvore canônica

```text
Meu Drive
└── InoveJuris
    └── Acervo
        └── <Nome da organização> (<trecho curto do id>)
            ├── Produção
            │   ├── Clientes/<Cliente> (<id>)
            │   ├── Documentos/<Cliente> (<id>)
            │   ├── Documentos/Modelos
            │   ├── Contratos/<Cliente> (<id>)
            │   └── Marketing
            └── Homologação
                └── ... mesma estrutura de módulos
```

O trecho curto do id só desempata organizações homônimas; o nome da
organização é o que a pessoa reconhece. Produção e homologação nunca
dividem pasta.

## Auditoria dos gravadores

| Módulo/rotina | Gravador | Conta nesta fase | Caminho novo |
|---|---|---|---|
| Acervo manual: Clientes, Documentos, Marketing e Contratos | `app/api/files/route.ts` | Legada, exceto comprovante migrado | Organização/Produção ou Homologação/Módulo/Cliente |
| Comprovante de despesa financiada | `app/api/files/route.ts` via `lib/despesas-financiadas.ts` | Conta do escritório quando a chave está ligada; legada só nas organizações de Al quando desligada | Mesma árvore, em Contratos/Cliente |
| Documento gerado avulso e em lote, incluindo retry do Acervo | `lib/documents/acervo-save.ts` | Legada, sem migração OAuth nesta fase | Organização/ambiente legível/Documentos/Cliente |
| Modelo e versão do editor/upload Word | `lib/documents/template-versions.ts` | Legada, sem migração OAuth nesta fase | Organização/ambiente legível/Documentos/Modelos |
| Upload em blocos | `app/api/files/chunk/route.ts` | Não escolhe pasta | Repassa blocos para a sessão criada por `/api/files`; herda a árvore canônica |
| Pastas padrão da integração Google | `lib/google/connection.ts` | Conta do escritório | Cria somente `InoveJuris/Acervo` e `InoveJuris/Backup`; os segmentos do Acervo seguem a árvore canônica |
| Backup web e agente local | `lib/google-drive.ts` e `local-agent.js` | Conta/configuração atual do Backup | Fora do Acervo: `InoveJuris/Backups`; não migrado nem alterado nesta fase |

Não foi encontrado outro gravador de Acervo em `app/`, `lib/` ou
`components/`: as gravações passam por `folderPath` ou
`tenantAcervoSegments`, ambos em `lib/files/path.ts`.

## Legado e download

Arquivo antigo não é movido nem renomeado. Download, leitura de modelo e
exclusão continuam pelo índice `files` (`drive_file_id` e
`drive_folder_id`), conferindo `organization_id` + `environment` da
sessão. Por isso funcionam arquivos nas árvores antigas
`Acervo/<nome da org>/...`, `Acervo/<organization_id>/production|test/...`
e na pasta `test` criada no primeiro teste do comprovante.

## Trava

`tests/files/acervo-padrao-pastas.test.ts` confere que conta legada e
conta do escritório montam a mesma árvore, que todo gravador passa
`organizationName` e que o download legado continua pelo índice.
