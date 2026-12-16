// Completar dado faltante na geração grava de volta no cadastro.
//
// Regra (pedido de Al na homologação): se a conferência do lote detecta campo
// vazio do cliente (ex.: nacionalidade, profissão) e a pessoa completa na
// tela, o valor é persistido no cadastro daquele cliente — não vale só para
// o documento. Campo manual ("perguntar ao gerar") e texto fixo NÃO gravam.
//
// Integridade:
//  - Só colunas da lista branca abaixo, só quando o cadastro está vazio
//    (update condicional: não sobrescreve dado existente nem apaga com vazio).
//  - Escopo explícito environment + organization_id em leitura e escrita.
//  - Exige permissão de editar cliente (clients.update), conferida pela rota
//    e injetada aqui; sem ela, nada é gravado e o item é bloqueado.
//  - Falha de gravação/validação bloqueia a geração do item: o documento não
//    finge que o cadastro foi atualizado.
//  - Idempotente: gerar de novo encontra o campo preenchido e não regrava.

import { logAccessAudit } from '@/lib/access-audit'
import { isValidCnpj, isValidCpf, normalizeDocument } from '@/lib/parceiros/document'
import type { TemplateBinding } from './bindings'
import { CATALOG_BY_SOURCE } from './catalog'
import { DocumentTemplateError } from './types'

/** Colunas de clients que completar na geração pode gravar. */
export const COMPLETABLE_CLIENT_COLUMNS: Readonly<Record<string, string>> = {
  name: 'Nome completo',
  document: 'CPF/CNPJ',
  birthDate: 'Data de nascimento',
  civilStatus: 'Estado civil',
  nationality: 'Nacionalidade',
  profession: 'Profissão',
  email: 'E-mail',
  phone: 'Telefone',
  address: 'Logradouro',
  addressNumber: 'Número',
  addressComplement: 'Complemento',
  neighborhood: 'Bairro',
  city: 'Cidade',
  uf: 'UF',
  cep: 'CEP',
  pisNisNit: 'PIS/NIS/NIT',
  rg: 'RG',
}

export interface SavedClientField {
  clientId: number
  /** Nome de quem teve o cadastro atualizado (cliente, 2º cliente ou responsável). */
  clientName: string
  column: string
  label: string
  /** Valor efetivamente gravado (normalizado), para a tela conferir. */
  value?: string
}

export interface CompletionTarget {
  /** Chave do campo na tela (tag/sourceKey), para replaceFrom. */
  key: string
  /** clients | client2 | responsavel | responsavel2 | menor */
  owner: string
  clientId: number
  column: string
  label: string
  value: string
}

/**
 * Para onde um sourceKey do catálogo grava, se gravar. null = não grava
 * (processo, contrato, datas, frase de representação, endereço composto...).
 */
export function completionColumnForSourceKey(
  sourceKey: string
): { owner: string; column: string; label: string } | null {
  const [prefix, field] = sourceKey.split('.', 2)
  if (!field) return null
  if (prefix === 'clients' || prefix === 'client2') {
    const label = COMPLETABLE_CLIENT_COLUMNS[field]
    return label ? { owner: prefix, column: field, label } : null
  }
  if (prefix === 'menor') {
    const map: Record<string, string> = { nome: 'name', cpf: 'document', nascimento: 'birthDate' }
    const column = map[field]
    return column ? { owner: 'clients', column, label: COMPLETABLE_CLIENT_COLUMNS[column] } : null
  }
  if (prefix === 'responsavel' || prefix === 'responsavel2') {
    const map: Record<string, string> = { nome: 'name', cpf: 'document', rg: 'rg' }
    const column = map[field]
    return column
      ? { owner: prefix, column, label: `${COMPLETABLE_CLIENT_COLUMNS[column]} do responsável legal` }
      : null
  }
  return null
}

/** A pendência dessa tag, ao ser completada, atualiza o cadastro? (para a tela avisar) */
export function tagSavesToRegistry(tag: string, bindings: TemplateBinding[]): boolean {
  const binding = bindings.find((item) => item.tag === tag)
  if (binding && binding.kind !== 'catalog') return false
  const sourceKey = binding?.sourceKey ?? tag
  return completionColumnForSourceKey(sourceKey) !== null
}

function fail(message: string): never {
  throw new DocumentTemplateError(message, [
    { level: 'error', code: 'CLIENT_DATA_SAVE_FAILED', message },
  ])
}

/** Valida e normaliza como o cadastro guarda. Erro legível se inválido. */
export function normalizeCompletionValue(column: string, label: string, raw: string): string {
  const value = raw.trim().replace(/\s+/g, ' ')
  if (!value) fail(`Informe ${label} para atualizar o cadastro.`)
  if (value.length > 500) fail(`${label} está longo demais para o cadastro.`)
  switch (column) {
    case 'document': {
      const digits = normalizeDocument(value) ?? ''
      if (digits.length === 11 && isValidCpf(digits)) return digits
      if (digits.length === 14 && isValidCnpj(digits)) return digits
      return fail(`${label} inválido: confira os dígitos antes de gerar.`)
    }
    case 'cep': {
      const digits = value.replace(/\D/g, '')
      if (digits.length !== 8) fail(`${label} inválido: informe os 8 dígitos.`)
      return digits
    }
    case 'birthDate': {
      const br = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
      const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/)
      const parts = br
        ? { d: br[1], m: br[2], y: br[3] }
        : iso
          ? { d: iso[3], m: iso[2], y: iso[1] }
          : null
      if (!parts) fail(`${label} inválida: use dd/mm/aaaa.`)
      const date = new Date(Date.UTC(Number(parts!.y), Number(parts!.m) - 1, Number(parts!.d)))
      if (
        date.getUTCDate() !== Number(parts!.d) ||
        date.getUTCMonth() !== Number(parts!.m) - 1 ||
        date.getUTCFullYear() !== Number(parts!.y) ||
        date.getTime() > Date.now()
      ) {
        fail(`${label} inválida: confira a data.`)
      }
      return `${parts!.y}-${parts!.m}-${parts!.d}`
    }
    case 'email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail(`${label} inválido.`)
      return value.toLowerCase()
    case 'uf':
      if (!/^[A-Za-z]{2}$/.test(value)) fail(`${label} inválida: informe a sigla com 2 letras.`)
      return value.toUpperCase()
    case 'phone': {
      const digits = value.replace(/\D/g, '')
      if (digits.length < 10 || digits.length > 13) fail(`${label} inválido: confira DDD e número.`)
      return value
    }
    default:
      return value
  }
}

export interface PersistCompletionsInput {
  admin: any
  environment: string
  organizationId: string
  actorId: number
  /** Permissão clients.update já conferida pela rota. */
  canEditClients: boolean
  bindings: TemplateBinding[]
  manualValues: Record<string, string>
  /**
   * Chaves que a pessoa confirmou explicitamente na tela (botão Confirmar).
   * Valor que gravaria no cadastro SEM confirmação bloqueia o item: digitar
   * não grava nada sozinho.
   */
  confirmedFields?: string[]
  client: Record<string, any> | null
  client2: Record<string, any> | null
  /** Vínculos de responsável do cliente principal, em ordem (1º, 2º). */
  guardianClientIds: number[]
  /** Origem para auditoria: lote e/ou modelo. */
  batchId?: string | null
  templateId?: string | null
  /**
   * Correção de valor já confirmado/gravado nesta tela: chave do campo ->
   * valor anterior confirmado. Só substitui se o cadastro ainda tiver
   * exatamente esse valor; qualquer outro conteúdo existente é preservado.
   */
  replaceFrom?: Record<string, string>
  /**
   * Confirmar na tela: campo já preenchido com outro valor é erro legível
   * (nunca sucesso fingido). Na geração, mantém o comportamento antigo de
   * não sobrescrever e seguir com o documento.
   */
  strictExisting?: boolean
}

/**
 * Grava no cadastro os campos completados na geração. Devolve o que foi
 * salvo (para a tela confirmar). Lança DocumentTemplateError se algo que
 * deveria gravar falhar — quem chama bloqueia o item.
 */
export async function persistCompletedClientData(
  input: PersistCompletionsInput
): Promise<SavedClientField[]> {
  // Resolve cada valor digitado: tag livre mapeada, tag canônica ou manual.
  const targets = new Map<string, CompletionTarget>()
  for (const [key, rawValue] of Object.entries(input.manualValues)) {
    if (typeof rawValue !== 'string' || !rawValue.trim()) continue
    const binding = input.bindings.find((item) => item.tag === key)
    if (binding && binding.kind !== 'catalog') continue // manual/fixo não grava
    const sourceKey = binding?.sourceKey ?? key
    if (!CATALOG_BY_SOURCE.has(sourceKey)) continue // tag livre sem mapeamento
    const mapped = completionColumnForSourceKey(sourceKey)
    if (!mapped) continue
    if (!(input.confirmedFields ?? []).includes(key)) {
      fail(
        `Confirme ${mapped.label} antes de gerar: o valor digitado ainda não foi confirmado e nada foi gravado no cadastro.`
      )
    }
    const clientId =
      mapped.owner === 'clients'
        ? Number(input.client?.id)
        : mapped.owner === 'client2'
          ? Number(input.client2?.id)
          : mapped.owner === 'responsavel'
            ? Number(input.guardianClientIds[0])
            : Number(input.guardianClientIds[1])
    if (!Number.isInteger(clientId) || clientId <= 0) continue
    targets.set(`${clientId}:${mapped.column}`, {
      key,
      owner: mapped.owner,
      clientId,
      column: mapped.column,
      label: mapped.label,
      value: normalizeCompletionValue(mapped.column, mapped.label, rawValue),
    })
  }
  if (targets.size === 0) return []

  if (!input.canEditClients) {
    fail(
      'Você completou dados do cadastro, mas não tem permissão para editar cliente. Peça a quem pode editar ou gere sem completar.'
    )
  }

  const saved: SavedClientField[] = []
  const byClient = new Map<number, CompletionTarget[]>()
  for (const target of targets.values()) {
    byClient.set(target.clientId, [...(byClient.get(target.clientId) ?? []), target])
  }

  for (const [clientId, fields] of byClient) {
    // Estado atual no escopo certo: só grava o que continua vazio.
    const { data: current, error: readError } = await input.admin
      .from('clients')
      .select(['id', 'name', ...fields.map((field) => field.column)].join(', '))
      .eq('id', clientId)
      .eq('organization_id', input.organizationId)
      .eq('environment', input.environment)
      .maybeSingle()
    if (readError || !current) {
      fail('Não foi possível conferir o cadastro para salvar os dados completados.')
    }
    const clientName = String(current.name ?? 'Cliente')

    for (const field of fields) {
      const existing = current[field.column]
      const existingText =
        existing === null || existing === undefined ? '' : String(existing).trim()
      if (existingText !== '' && existingText === field.value) {
        // Já gravado com este valor (confirmar gravou; gerar confere):
        // idempotente, conta como salvo para a tela não fingir pendência.
        saved.push({
          clientId,
          clientName,
          column: field.column,
          label: field.label,
          value: field.value,
        })
        continue
      }
      const replaceFrom = (input.replaceFrom?.[field.key] ?? '').trim()
      const replacing = existingText !== '' && replaceFrom !== '' && existingText === replaceFrom
      if (existingText !== '' && !replacing) {
        if (input.strictExisting) {
          fail(
            `${field.label} já está preenchido no cadastro de ${clientName} com outro valor e não foi sobrescrito. Confira a ficha do cliente.`
          )
        }
        continue // geração: não sobrescreve dado existente
      }
      // Update condicional: vazio, ou exatamente o valor anterior confirmado
      // que a pessoa está corrigindo. Se mudou no meio do caminho, 0 linhas.
      let query = input.admin
        .from('clients')
        .update({ [field.column]: field.value })
        .eq('id', clientId)
        .eq('organization_id', input.organizationId)
        .eq('environment', input.environment)
      query = replacing
        ? query.eq(field.column, existing)
        : query.or(`${field.column}.is.null,${field.column}.eq.`)
      const { data: updated, error: updateError } = await query.select('id')
      if (updateError) {
        fail(
          `Não foi possível salvar ${field.label} no cadastro de ${clientName}. O documento não foi gerado; tente de novo.`
        )
      }
      if (!updated || updated.length === 0) {
        fail(
          `Não foi possível salvar ${field.label} no cadastro de ${clientName}: o registro mudou ou saiu do escopo. Nada foi gravado; confira a ficha e tente de novo.`
        )
      }
      saved.push({
        clientId,
        clientName,
        column: field.column,
        label: field.label,
        value: field.value,
      })
    }

    const savedHere = saved.filter((item) => item.clientId === clientId)
    if (savedHere.length > 0) {
      await logAccessAudit({
        action: 'CLIENT_DATA_COMPLETED_FROM_DOCUMENT',
        resource: 'clients',
        resourceId: String(clientId),
        actorId: input.actorId,
        environment: input.environment,
        organizationId: input.organizationId,
        ok: true,
        meta: {
          fields: savedHere.map((item) => item.column),
          batch_id: input.batchId ?? null,
          template_id: input.templateId ?? null,
          origin: 'document_generation',
        },
      })
    }
  }
  return saved
}
