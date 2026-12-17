# Padrão de pastas do Acervo no Google Drive

Data: 2026-12-17. Decisão de Al: toda gravação no Acervo usa nome da
organização e ambiente legível. Nunca pasta com `organization_id` cru,
`production` ou `test`. No mesmo dia Al aprovou melhorar a árvore:
tudo do cliente numa pasta só (`Clientes/<Cliente>` com `Anexos`,
`Documentos gerados` e `Contratos`), com `Modelos` e `Marketing` no
nível do ambiente — arquivo do mesmo cliente não fica mais espalhado
em Clientes, Documentos e Contratos.

## Árvore canônica

```text
Meu Drive
└── InoveJuris
    ├── Acervo
    │   └── <Nome da organização>
    │       ├── Produção
    │       │   ├── Clientes
    │       │   │   └── <Cliente> (<id>)
    │       │   │       ├── Anexos
    │       │   │       ├── Documentos gerados
    │       │   │       └── Contratos
    │       │   ├── Modelos
    │       │   └── Marketing
    │       └── Homologação
    │           └── ... mesma estrutura
    └── Backups
```

A pasta da organização é o **nome exato**, sem trecho de id. Se ela já
existe no Acervo — ex.: `Alcântara Advocacia` e `InoveJuris Demonstração`
— é reaproveitada e marcada com o `organization_id` em `appProperties`
do Drive. Sufixo com trecho do id só nasce se a pasta com o nome exato
estiver comprovadamente marcada como de **outra** organização na mesma
conta; nunca por precaução. Produção e homologação nunca dividem pasta.

## Auditoria dos gravadores

| Módulo/rotina | Gravador | Conta nesta fase | Caminho novo |
|---|---|---|---|
| Acervo manual: anexos do cliente, modelos do fluxo antigo e Marketing | `app/api/files/route.ts` | Conta do escritório quando a chave está ligada; legada só nas organizações de Al quando desligada | Anexo: Organização/ambiente/Clientes/Cliente/Anexos; modelo: Organização/ambiente/Modelos; arte: Organização/ambiente/Marketing |
| Comprovante de despesa financiada | `app/api/files/route.ts` via `lib/despesas-financiadas.ts` | Conta do escritório quando a chave está ligada; legada só nas organizações de Al quando desligada | Mesma árvore, em Clientes/Cliente/Contratos |
| Documento gerado avulso e em lote, incluindo retry do Acervo | `lib/documents/acervo-save.ts` | Legada, sem migração OAuth nesta fase | Organização/ambiente legível/Clientes/Cliente/Documentos gerados |
| Modelo e versão do editor/upload Word | `lib/documents/template-versions.ts` | Legada, sem migração OAuth nesta fase | Organização/ambiente legível/Modelos |
| Upload em blocos | `app/api/files/chunk/route.ts` | Não escolhe pasta | Repassa blocos para a sessão criada por `/api/files`; herda a árvore canônica |
| Pastas padrão da integração Google | `lib/google/connection.ts` | Conta do escritório | Cria/reaproveita somente `InoveJuris/Acervo` e `InoveJuris/Backups` (plural, nome histórico do Backup), preservando pasta escolhida; os segmentos do Acervo seguem a árvore canônica |
| Backup web e agente local | `lib/google-drive.ts` e `local-agent.js` | Conta/configuração atual do Backup | Fora do Acervo: `InoveJuris/Backups` (plural histórico nos dois); não migrado nesta fase |
| Templates/imagens de Marketing (artes dos cards) | `components/settings/MarketingTab.tsx` via `uploadStorageFile('marketing')` em `lib/storage-client.ts` → `/api/files` módulo `marketing` | Legada, sem migração OAuth nesta fase | Organização/ambiente legível/`Marketing` (sem pasta de cliente). O banco guarda `drive://<id>` em `birthday_templates.image_url` e o índice em `files`. Supabase Storage bucket `marketing/templates/...` é só reserva quando o Drive não está configurado (503) e legado de leitura |

Não foi encontrado outro gravador de Acervo em `app/`, `lib/` ou
`components/`: as gravações passam por `folderPath` ou
`tenantAcervoSegments`, ambos em `lib/files/path.ts`. O
`lib/storage-client.ts` é a ponte dos buckets antigos para o Acervo:
`marketing` → módulo Marketing, `templates` → Documentos,
`client_documents` → Clientes; Supabase Storage só entra como reserva
quando o Drive responde não configurado (503).

## Legado e download

Arquivo antigo não é movido nem renomeado. Download, leitura de modelo e
exclusão continuam pelo índice `files` (`drive_file_id` e
`drive_folder_id`), conferindo `organization_id` + `environment` da
sessão. Por isso funcionam arquivos nas árvores antigas
`Acervo/<nome da org>/.../Clientes|Documentos|Contratos/<Cliente>`,
`Acervo/<nome da org>/.../Documentos/Modelos`, `Acervo/<organization_id>/production|test/...`
na pasta `test` do primeiro teste do comprovante e na pasta com sufixo
`InoveJuris Demonstração (cf4c416b)` criada antes desta correção: ela
não é movida nem apagada automaticamente, e o que já foi gravado nela
continua baixável pelo índice. Gravação nova volta para a pasta de nome
exato `InoveJuris Demonstração`.

## Trava

`tests/files/acervo-padrao-pastas.test.ts` confere que conta legada e
conta do escritório montam a mesma árvore, que todo gravador passa
`organizationName` e que o download legado continua pelo índice.


## Singular × plural

A pasta histórica é **`Backups`**. A integração Google por escritório
nasceu criando `Backup` (singular) por erro de padrão; corrigido para
criar/reaproveitar `InoveJuris/Backups`. Se a conexão já aponta para o
antigo padrão singular, o próximo "Usar pasta padrão" (ou a próxima
garantia de pastas padrão) reaponta para a `Backups` existente — ou a
cria se não existir — sem apagar nem mover a pasta singular. Pasta
escolhida manualmente pelo escritório nunca é trocada por essa garantia:
só volta ao padrão se a pessoa clicar em "Usar pasta padrão" naquela
pasta, e isso não toca a outra pasta (Acervo × Backups).

`GOOGLE_DRIVE_BACKUP_FOLDER`, quando definida, continua sendo a escolha
explícita do Backup web/agente local e pode apontar para outro caminho;
sem ela, o padrão dos dois é `InoveJuris/Backups`.

## Conferência código × árvore (2026-12-17, após Al refazer as pastas)

Matriz conferida em teste: Produção e Homologação × Anexos, Documentos
gerados, Contratos, Modelos e Marketing, mais comprovante de despesa em
Clientes/Cliente/Contratos, documento gerado em
Clientes/Cliente/Documentos gerados, modelos em Modelos,
integração criando só `InoveJuris/Acervo` + `InoveJuris/Backups`, Backup
web e agente local em `InoveJuris/Backups`, chunk sem escolher pasta.

Divergência encontrada e corrigida nesta conferência: modelo enviado pelo
fluxo antigo (`uploadStorageFile('templates')`) caía solto em `Documentos`;
`lib/storage-client.ts` marca `document_type='modelo'` e a função central
de caminhos (`lib/files/path.ts`) manda documentos sem cliente para
`Modelos`, convergindo com as versões do editor. Na melhoria da árvore
aprovada depois, nenhum gravador acrescenta `Modelos` por conta própria:
quem decide a pasta é só a função central.

Condições que o código pressupõe e a tela de Armazenamento mostra: a raiz
legada `GOOGLE_DRIVE_ROOT_FOLDER_ID` é a pasta `InoveJuris` (o caminho novo
acrescenta `Acervo/...` abaixo dela); `GOOGLE_DRIVE_BACKUP_FOLDER`, se
definida, é escolha explícita e pode divergir do padrão. Não há gravador
de Acervo do módulo Processos hoje (o rótulo existe em `lib/files/path.ts`,
mas nenhuma rota aceita o módulo).
