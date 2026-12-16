# Cofre por área — Dados por Área na ficha (16/12/2026)

Desenho aprovado por Al ("adorei" / "Quero essa implementação"), mockup
`inovejuris-cofre-por-area-mockup`.

## O que foi implementado

- **Ficha do parceiro → aba "Dados por Área"**: uma seção por área jurídica
  (Previdenciário, Criminal, Tributário, Trabalhista, Geral…) **só para quem
  tem acesso à área** (grants multiarea existentes). Sem permissão na área,
  a seção não existe para a pessoa — nem o nome aparece.
- **Senha do Meu INSS de volta**, na seção Previdenciário, dentro do cofre:
  mascarada, revelar com confirmação + contagem de 20s para remascarar,
  copiar, trocar senha, consentimento registrado (data/quem cadastrou) e
  histórico de acessos (quem revelou, quando, qual cliente) com filtro.
- **Campos personalizados integrados**: ao criar/editar campo, escolhe-se
  **ÁREA + NÍVEL DE CUIDADO** (Normal/Sensível/Cofre). O campo nasce na seção
  da área (ex.: "Número do BO" em Criminal aparece na seção Criminal).
  Normal aparece para quem vê a área e pode virar variável de documento
  (`[[area.criminal.numero_do_bo]]`, resolvida na geração); Sensível fica
  mascarado; Cofre é cifrado, revelar confirmado + auditado, e **nunca** vai
  para lista/busca/exportação/documento. Campo de cofre/sensível como
  variável é bloqueado na tela, no servidor e por check no banco. Rebaixar
  campo que já é variável ou guarda segredo mostra aviso e pede confirmação.
- **Cadeados em Usuários & Organizações → Acessos → Cadeados sensíveis →
  Cofre por área**: um item por área jurídica habilitada, com
  Trancado / Pode revelar / Revelar e trocar. **Ninguém ganha acesso
  silenciosamente**: perfil pronto (inclusive Sócio) não liga o cofre, e ver
  Parceiros (`clients.*`) não abre cofre nenhum. Concessão inicial: ninguém —
  Al libera pessoa a pessoa. Superadmin continua passando, como nos demais
  cadeados do sistema.

## Segurança

- Segredo cifrado em repouso com **AES-256-GCM** (IV por valor, AAD amarrando
  organização + ambiente + cliente + campo). Decifra só no servidor, ao
  revelar, para quem tem `vault.<area>.read`, com confirmação e **auditoria
  gravada antes** de devolver o valor (se auditar falhar, não revela).
- Chave fora do banco/código: variável de ambiente do servidor
  **`COFRE_CHAVE_MESTRA`** (32 bytes em base64 ou hex de 64 caracteres).
  Sem a chave, o cofre avisa indisponível e **não grava texto puro**.
- Listagens/pickers/busca/exportação nunca recebem segredo: a API de dados
  por área devolve só máscara + metadados; a tabela de valores não tem grant
  para `authenticated` (só `service_role`).
- Documento gerado: contexto só recebe campo **Normal** marcado como
  variável; binding/manual com `inssPassword`/`vault`/`senha` é bloqueado.
- Updates conferem retorno: 0 linhas = erro legível, nunca sucesso fingido.
- Escopo sempre `environment` ('production'/'test') + `organization_id` da
  sessão, em toda query e no SQL.

## Ordem exata para ativar (Al)

1. **SQL FORWARD** no Supabase: `docs/SQL-COFRE-POR-AREA-FORWARD-20261216.sql`
   (cria tabelas + slugs `vault.*` sem conceder a ninguém; não toca na senha
   antiga).
2. **SQL VERIFY**: `docs/SQL-COFRE-POR-AREA-VERIFY-20261216.sql` — conferir
   tabelas, slugs por escopo, **0 concessões automáticas** e a contagem de
   senhas antigas em texto por ambiente/organização.
3. **Chave na Vercel**: gerar 32 bytes aleatórios em base64 (ex.: no seu
   gerenciador de senhas / `openssl rand -base64 32` num terminal seu — não
   cole a chave no chat) e cadastrar como **`COFRE_CHAVE_MESTRA`** nas
   variáveis de ambiente do projeto (Production e Preview/homologação, se
   forem o mesmo projeto). Redeploy. **Guarde cópia da chave fora da Vercel**:
   sem ela, o que está no cofre não decifra.
4. **Liberar áreas e cadeados**: em Usuários & Organizações, conferir o
   acesso por área de cada pessoa e ligar o **Cofre por área** só para quem
   deve revelar/trocar (comece por você, no Previdenciário).
5. **Migrar as senhas antigas** cliente a cliente, na ficha → Dados por
   Área → Previdenciário: "Migrar para o cofre" (cifra e confere, mantendo o
   texto antigo) → revelar para conferir → "Apagar texto antigo" (auditado).
   Repita o VERIFY (bloco 5) até `texto_antigo_restante = 0` em production
   e em test.
6. Homologar em `environment='test'` antes de liberar para a equipe.

Rollback: `docs/SQL-COFRE-POR-AREA-ROLLBACK-20261216.sql` (atenção ao aviso
no arquivo: segredo já migrado e com texto antigo apagado não volta).

## Limites conhecidos

- A paleta do editor visual de modelos ainda não lista as variáveis de área
  dinamicamente; a variável funciona digitando a tag `[[area.<area>.<campo>]]`
  no modelo (a geração resolve e a pendência aparece se estiver vazia).
  Listar na paleta é a próxima evolução natural.
- Área sem código no catálogo usa o nome sem acento como código
  (ex.: "Família e Sucessões" → `familia_e_sucessoes`); o SQL cria slugs dos
  códigos do catálogo + canônicos. Se uma área tiver nome fora disso, o
  cadeado dela avisa "aguardando SQL" ao aplicar — aí é criar o slug
  `vault.<codigo>.read/.update` replicando o escopo de `clients.read`.
