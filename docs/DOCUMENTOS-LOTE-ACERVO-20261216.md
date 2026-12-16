# Documentos em lote + Acervo automático + PDF — implementação backend (16/12/2026)

Evolução do motor de documentos (mockup B aprovado): checklist pré-geração,
geração em lote (modelos × clientes), salvamento automático no Acervo
(Google Drive) na pasta do cliente, PDF opcional e kits. Sem SQL executado,
sem mudança de auth/permissões/financeiro. Homologação em
`environment='test'`; tudo escopado por `organization_id` + `environment`.

## O que foi corrigido do diagnóstico v2

1. **Bindings respeitados** — a geração carrega `template_variable_bindings`
   da versão e monta `data[tag] = contexto[sourceKey]`
   (`lib/documents/bindings.ts`). Tag livre mapeada na tela preenche.
2. **Vínculo processo/contrato × cliente** validado no serviço
   (`validateEntityLinks`): processo/contrato de outro cliente (ou sem
   cliente vinculado) bloqueia com erro claro em pt-BR. Vale para o 2º
   cliente. Produto/advogado divergentes do contrato/processo também
   bloqueiam; quando não informados, são derivados do contrato/processo.
3. **Tag sem valor** — checklist (`readiness`) lista pendências antes de
   gerar. No lote, item com pendência é `blocked` (não gera em branco
   silencioso) e pode ser destravado com `manualValues` (chave = tag ou
   sourceKey; variável calculada de representação não aceita valor manual).
   A geração avulsa mantém compatibilidade: gera e retorna `missingTags`
   (header `X-Missing-Tags`, como antes).
4. **Catálogo** — `responsavel.*`, `responsavel2.*`, `representacao.*` e
   `menor.*` expostas com label/categoria/exemplo (marcadas `computed`).
   Máscaras aplicadas: CPF/CNPJ (`clients.document`, `client2.document`,
   `responsavel.cpf`, `menor.cpf`, frase/qualificação) e CEP
   (`clients.cep`, endereço do responsável). Moeda já era formatada.
5. **Acervo automático** — servidor envia o buffer ao Drive em
   `Acervo/<Org>/Documentos/<Cliente (id)>/`, nome
   `Tipo - Nome do Cliente.ext` (ou `fileName` do item), duplicidade vira
   `(2)`, `(3)` consultando o índice `files`, sem sobrescrever. Grava
   `files` + vínculo em `generated_documents` na mesma operação lógica.
   Falha do Drive ⇒ `acervoStatus: 'pending'` e o documento não se perde:
   `retry-acervo` reenvia de forma idempotente (nome alocado antes do
   upload; arquivo já indexado com esse nome é reaproveitado).
6. **Kits** — sem tabela: presets no código (`lib/documents/kits.ts`)
   casando por categoria/nome do modelo publicado; `GET
   /api/documents/templates` passa a devolver `kits` resolvidos com
   `missingPieces`. Kit editável pelo usuário exigiria tabela + tela —
   fica para quando houver demanda.

## Contrato das rotas (fixo com o frontend)

Permissão `doc_generation.create` nas três rotas de escrita/checklist,
origem validada e rate-limit por usuário+IP (readiness 60/min, lote
10/min, retry 30/min, geração avulsa continua 30/min). Limite de
**100 itens** por lote/checklist, com erro claro.

### POST /api/documents/readiness

```jsonc
// entrada
{ "items": [{ "templateId": "uuid-do-modelo", "clientId": 10,
  "secondClientId": null, "processId": 100, "contractId": null,
  "productId": null, "lawyerId": null, "manualValues": { "tag": "valor" } }] }
// saída
{ "success": true, "items": [{ "index": 0, "ready": true,
  "pendencies": [{ "code": "MISSING_TAG", "message": "Falta valor para…", "field": "tag" }],
  "missingTags": ["tag"], "fileNameSuggestion": "Procuracao - Maria Silva",
  "minor": { "isMinor": true, "kind": "impubere",
             "guardianName": "Helena Silva", "guardianRelation": "mãe" } }] }
```

`templateId` é o id do **modelo**; o backend resolve a versão publicada
(também aceita id da versão). `minor` só vem para menor/curatelado;
`kind` é `impubere` (<16), `pubere` (16–18, assistência) ou `curatelado`.
Códigos de pendência: `TEMPLATE_NOT_FOUND`, `TEMPLATE_NOT_PUBLISHED`,
`CLIENT_NOT_FOUND`, `PROCESS_NOT_FOUND`, `CONTRACT_NOT_FOUND`,
`PRODUCT_NOT_FOUND`, `LAWYER_NOT_FOUND`, `PROCESS_CLIENT_MISMATCH`,
`CONTRACT_CLIENT_MISMATCH`, `PROCESS_CLIENT_UNLINKED`,
`CONTRACT_CLIENT_UNLINKED`, `CONTRACT_PRODUCT_MISMATCH`,
`LAWYER_MISMATCH`, `SAME_CLIENT`, `GUARDIAN_REQUIRED`,
`GUARDIAN_CPF_MISSING`, `BIRTH_DATE_MISSING`, `MISSING_TAG`,
`UNMAPPED_TAG`, `TEMPLATE_UNAVAILABLE`, `BINDINGS_QUERY_FAILED`.

### POST /api/documents/generate-batch

```jsonc
// entrada: items como acima (+ "fileName" opcional por item)
{ "items": [/* … */], "format": "docx" | "pdf" | "both", "saveToAcervo": true }
// saída
{ "success": true, "batchId": "uuid", "results": [{ "index": 0,
  "status": "generated" | "blocked" | "error",
  "generatedDocumentId": "uuid", "fileName": "Procuracao - Maria Silva.docx",
  "files": [{ "format": "docx", "fileName": "…", "acervoFileId": "uuid",
              "driveUrl": null, "downloadPath": "/api/files/<id>" }],
  "missingTags": [], "error": "…", "acervoStatus": "saved" | "pending" | "skipped" | "failed" }] }
```

- `blocked`: pendência do checklist; nada foi gerado/registrado.
- `error` com `generatedDocumentId`: documento registrado, mas o formato
  pedido falhou (ex.: PDF sem conversor). Em `both`, o DOCX é entregue e o
  aviso de PDF vem em `error`.
- `downloadPath`: arquivo salvo ⇒ `/api/files/<id>` (permissão
  `documents.read` checada, padrão existente); não salvo ⇒
  `/api/documents/generated/<id>/download?format=docx|pdf` (reemite do
  snapshot, mesma permissão). **`driveUrl` é sempre `null` de propósito**:
  link direto do Drive contorna a permissão do sistema — quem tem o link
  abre, mesmo sem acesso ao módulo, e o link não expira nem é auditado.
  "Abrir no Drive" deve usar `downloadPath`.

### POST /api/documents/generated/[id]/retry-acervo

Reenvia o pendente; idempotente (chamar de novo depois de salvo devolve o
existente). Retorna um item no mesmo formato de `results[]`.

### Geração avulsa (compatível)

`POST /api/documents/generate` continua devolvendo o DOCX binário. Novos
campos opcionais: `saveToAcervo`, `fileName`, `secondClientId` (alias de
`client2Id`) e `manualValues`. Headers novos: `X-Acervo-Status` e
`X-Acervo-File-Id` quando salvo.

## PDF e o conversor (Gotenberg)

Sem `GOTENBERG_URL`, PDF retorna o erro honesto
**"PDF indisponível: conversor não configurado"** — em `both` o DOCX é
entregue normalmente; em `pdf` o item volta `error` com o documento
registrado (dá para baixar o DOCX e converter depois). Nada foi hospedado
nesta etapa e nenhum custo foi assumido. Opções quando forem ativar
(decisão do usuário):

| Opção | Como | Observações |
|---|---|---|
| VPS própria (ex.: a do backup) | Docker `gotenberg/gotenberg:8`, porta só na rede privada/VPN | Controle total; documento jurídico não sai da infraestrutura do escritório. Exige manter a máquina ligada e atualizada. |
| Container gerenciado (Cloud Run, Fly.io, Railway, Render) | Imagem oficial do Gotenberg, `GOTENBERG_URL` apontando para o serviço | Sobe rápido, escala a zero em alguns; o DOCX trafega para um terceiro — avaliar LGPD e exigir autenticação na frente do serviço (o Gotenberg não tem auth própria). |
| PC do escritório | Docker Desktop no DESKTOP-NSBC90C + túnel | Sem custo novo, mas depende do PC ligado e expõe serviço interno; só para homologação. |

Em qualquer opção: `GOTENBERG_URL` é variável **só do servidor**, o serviço
não deve ficar público sem autenticação (ele converte qualquer arquivo que
receber) e vale configurar timeout/limite de tamanho no proxy.

## SQL opcional

`docs/SQL-DOCUMENTOS-LOTE-ACERVO-20261216.md` — colunas
`acervo_status`, `acervo_file_id`, `acervo_pdf_file_id`, `batch_id`,
`file_name`, `output_format` em `generated_documents`, com
FORWARD/VERIFY/ROLLBACK para execução manual. **Não é bloqueante**: o
código degrada sem elas (estado em `status`/`storage_path` +
`data_snapshot.__acervo`). Executar primeiro em homologação.

## Decisões e riscos registrados

- **`is_required` do binding não é opt-out**: a rota de versões grava
  `false` por padrão; tratar como opcional desligaria o checklist. Tag sem
  valor é pendência; resolve-se preenchendo valor manual, corrigindo o
  cadastro ou tirando a tag do modelo.
- **Ambiente do índice `files`**: gravamos `environment` da sessão
  (`test` em homologação), igual ao resto do módulo de documentos. A rota
  manual `/api/files` usa `organizations.is_demo` para decidir — divergência
  pré-existente; se a organização demo não estiver marcada `is_demo`,
  arquivos manuais e automáticos podem cair em ambientes diferentes do
  índice. Vale alinhar numa manutenção separada.
- **Snapshot**: `data_snapshot` ganha a chave interna `__acervo` (meta do
  lote/arquivos). Não é variável de documento e é removida antes de
  renderizar na reemissão/download.
- **`v_client_guardians` sem `organization_id`** (achado v2): mantido;
  os responsáveis são reconferidos em `clients` com organização+ambiente.
- **Prévia continua registrando histórico** (`mode: 'preview'`), como antes;
  fora do escopo desta etapa.
- Rate-limit do lote é por requisição (10/min), não por item; o teto de
  100 itens é a proteção principal de custo/tempo.
