// Representacao legal do cliente menor (ou curatelado) nos documentos.
// Puro: nao acessa banco. Recebe os vinculos ja carregados de v_client_guardians.

import type { GuardianLink, RelationshipType } from '@/lib/client-guardians'
import {
  evaluateSharedCustody,
  type SharedCustodyWaiver,
} from '@/lib/parceiros/custody'
import { formatCep, formatCpfCnpj, toDateParts } from './format'

export type RepresentationType = 'representacao' | 'assistencia' | 'nenhuma'
export type SignerRole = 'responsavel' | 'responsavel2' | 'menor'

export interface PartyInput {
  name?: string | null
  document?: string | null
  rg?: string | null
  civilStatus?: string | null
  profession?: string | null
  address?: string | null
  addressNumber?: string | null
  addressComplement?: string | null
  neighborhood?: string | null
  city?: string | null
  uf?: string | null
  cep?: string | null
}

export interface GuardianParty extends PartyInput {
  relationshipId: number
  clientId: number
  relationshipType: RelationshipType
  relationshipLabel: string
  guardianshipType: string | null
  isPrimary: boolean
}

export interface PartyVariables {
  nome: string
  cpf: string
  rg: string
  qualificacao: string
  endereco: string
  relacao: string
}

export interface RepresentationIssue {
  level: 'error' | 'warning'
  code: string
  message: string
}

export interface RepresentationContext {
  menor: { nome: string; cpf: string; nascimento: string | null; idade: number | null; qualificacao: string }
  responsavel: PartyVariables | null
  responsavel2: PartyVariables | null
  representacao: { tipo: RepresentationType; precisa: boolean; frase: string }
  /** Adulto com curador vinculado (representacao mesmo com 18+). */
  curatelado: boolean
  guarda: { compartilhada: boolean; tipo: string | null }
  assinaturas: SignerRole[]
  vinculos: Array<{ relationshipId: number; clientId: number; relacao: string }>
  issues: RepresentationIssue[]
}

const RELATION_LABEL: Record<RelationshipType, string> = {
  pai: 'pai', mae: 'mãe', tutor: 'tutor(a)', curador: 'curador(a)', outro: 'responsável legal',
}
const POSSESSIVE: Record<RelationshipType, string> = {
  pai: 'seu pai', mae: 'sua mãe', tutor: 'seu tutor', curador: 'seu curador', outro: 'seu responsável legal',
}

export function ageAt(birthDate: string | null | undefined, reference: Date): number | null {
  const birth = toDateParts(birthDate)
  if (!birth) return null
  let age = reference.getFullYear() - birth.year
  const months = reference.getMonth() + 1 - birth.month
  if (months < 0 || (months === 0 && reference.getDate() < birth.day)) age -= 1
  return age >= 0 && age < 130 ? age : null
}

export function capacityFor(age: number | null, hasCuratorship = false): { tipo: RepresentationType; capacidade: string } {
  if (hasCuratorship) return { tipo: 'representacao', capacidade: 'curatelado' }
  if (age === null || age >= 18) return { tipo: 'nenhuma', capacidade: 'plenamente capaz' }
  if (age >= 16) return { tipo: 'assistencia', capacidade: 'relativamente incapaz' }
  return { tipo: 'representacao', capacidade: 'absolutamente incapaz' }
}

export function isGuardianActive(link: GuardianLink, reference: Date): boolean {
  const from = link.valid_from ? new Date(link.valid_from) : null
  const until = link.valid_until ? new Date(link.valid_until) : null
  if (from && !Number.isNaN(from.getTime()) && from > reference) return false
  if (until && !Number.isNaN(until.getTime()) && until < reference) return false
  return true
}

export function toGuardianParty(link: GuardianLink, party?: PartyInput | null): GuardianParty {
  return {
    ...party,
    name: party?.name ?? link.guardian_name ?? '',
    document: party?.document ?? link.guardian_document ?? null,
    relationshipId: Number(link.id ?? 0),
    clientId: Number(link.related_client_id),
    relationshipType: link.relationship_type,
    relationshipLabel: link.relationship_label || RELATION_LABEL[link.relationship_type],
    guardianshipType: link.guardianship_type || null,
    isPrimary: Boolean(link.is_primary),
  }
}

export function formatAddress(party: PartyInput): string {
  const line1 = [party.address, party.addressNumber].filter(Boolean).join(', ')
  const line2 = [party.addressComplement, party.neighborhood].filter(Boolean).join(' · ')
  const line3 = [party.city, party.uf].filter(Boolean).join('/')
  const line4 = party.cep ? `CEP ${formatCep(party.cep)}` : ''
  return [line1, line2, line3, line4].filter(Boolean).join(' · ')
}

export function formatQualification(party: PartyInput): string {
  const parts: string[] = []
  if (party.name) parts.push(party.name)
  if (party.civilStatus) parts.push(party.civilStatus.toLowerCase())
  if (party.profession) parts.push(party.profession.toLowerCase())
  if (party.document) parts.push(`portador(a) do CPF nº ${formatCpfCnpj(party.document)}`)
  if (party.rg) parts.push(`RG nº ${party.rg}`)
  const address = formatAddress(party)
  if (address) parts.push(`residente e domiciliado(a) em ${address}`)
  return parts.join(', ')
}

export function buildRepresentationPhrase(principals: GuardianParty[], tipo: RepresentationType): string {
  if (tipo === 'nenhuma' || principals.length === 0) return ''
  const verb = tipo === 'assistencia' ? 'assistido(a)' : 'representado(a)'
  const people = principals.map((party) => {
    const relation = POSSESSIVE[party.relationshipType]
    const document = party.document ? `, portador(a) do CPF nº ${formatCpfCnpj(party.document)}` : ''
    return `${relation}, ${party.name ?? ''}${document}`
  })
  const joined = people.length === 1 ? people[0] : `${people.slice(0, -1).join('; ')} e por ${people[people.length - 1]}`
  return `, neste ato ${verb} por ${joined}`
}

function partyVariables(party: GuardianParty): PartyVariables {
  return {
    nome: String(party.name ?? ''),
    cpf: formatCpfCnpj(party.document ?? ''),
    rg: String(party.rg ?? ''),
    qualificacao: formatQualification(party),
    endereco: formatAddress(party),
    relacao: party.relationshipLabel,
  }
}

export function resolveRepresentation(input: {
  menor: PartyInput & { birthDate?: string | null; isMinorFlag?: boolean }
  links: GuardianLink[]
  partiesById?: Map<number, PartyInput>
  reference: Date
  requestedSigners?: SignerRole[]
  legacyRepresentative?: string | null
  /** Dispensa registrada (D5) já conferida no escopo org+environment. */
  sharedCustodyWaiver?: SharedCustodyWaiver | null
  /** Escopo do documento para a dispensa: procuração, contrato ou geral. */
  sharedCustodyScope?: 'procuracao' | 'contrato'
}): RepresentationContext {
  const active = input.links
    .filter((link) => isGuardianActive(link, input.reference))
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))

  const hasCuratorship = active.some((link) => link.relationship_type === 'curador')
  const idade = ageAt(input.menor.birthDate, input.reference)
  const { tipo } = capacityFor(idade, hasCuratorship)

  const parties = active.map((link) => toGuardianParty(link, input.partiesById?.get(Number(link.related_client_id))))
  const primary = parties[0] ?? null
  const compartilhada = active.some((link) => /compartilhada/i.test(String(link.guardianship_type || '')))
  const second = compartilhada ? parties[1] ?? null : null
  const principals = [primary, second].filter((party): party is GuardianParty => party !== null)

  const precisa = tipo !== 'nenhuma' || (input.menor.isMinorFlag === true && idade === null)
  const assinaturas: SignerRole[] = tipo === 'assistencia' ? ['responsavel', 'menor'] : tipo === 'representacao' ? ['responsavel'] : []
  if (second) assinaturas.splice(1, 0, 'responsavel2')

  const issues: RepresentationIssue[] = []
  if (precisa && !primary) issues.push({ level: 'error', code: 'GUARDIAN_REQUIRED', message: 'Cliente menor ou curatelado sem responsável legal vinculado.' })
  if (primary && !primary.document) issues.push({ level: 'error', code: 'GUARDIAN_CPF_MISSING', message: 'Responsável legal sem CPF cadastrado.' })
  if (precisa && !primary && input.legacyRepresentative) issues.push({ level: 'warning', code: 'LEGACY_REPRESENTATIVE', message: 'Só existe o representante legal em texto livre; regularize o vínculo.' })
  // D5 (contenção Fase 0): guarda compartilhada incompleta BLOQUEIA a
  // geração de quem precisa de representação/assistência — não é mais só
  // aviso. Só libera com os dois responsáveis vigentes distintos ou com
  // dispensa registrada vigente (shared_custody_waivers).
  if (precisa && compartilhada) {
    const onDate = [
      input.reference.getFullYear(),
      String(input.reference.getMonth() + 1).padStart(2, '0'),
      String(input.reference.getDate()).padStart(2, '0'),
    ].join('-')
    const custody = evaluateSharedCustody({
      links: input.links,
      waiver: input.sharedCustodyWaiver ?? null,
      onDate,
      scope: input.sharedCustodyScope,
    })
    if (custody.blocked) {
      issues.push({
        level: 'error',
        code: 'SHARED_CUSTODY_SECOND_MISSING',
        message:
          'Guarda compartilhada: falta o segundo responsável, então este documento não pode ser gerado ainda. ' +
          'Cadastre o segundo responsável na ficha do cliente ou registre uma dispensa com o motivo na ficha do cliente (em Parceiros) e confira de novo.',
      })
    } else if (second && !second.document) {
      // Segundo responsável presente, mas sem CPF: a qualificação dele
      // sairia incompleta no documento. Completa o cadastro ou registra
      // dispensa e gera só com o responsável principal regularizado.
      issues.push({
        level: 'error',
        code: 'SHARED_CUSTODY_SECOND_CPF_MISSING',
        message:
          'Guarda compartilhada: o segundo responsável está sem CPF cadastrado, então este documento não pode ser gerado ainda. ' +
          'Complete o CPF dele na ficha do cliente (em Parceiros) e confira de novo.',
      })
    }
  }
  if (tipo === 'assistencia' && input.requestedSigners && !input.requestedSigners.includes('menor')) issues.push({ level: 'warning', code: 'ASSISTED_MUST_SIGN', message: 'Menor de 16 a 18 anos deve assinar junto (assistência).' })
  if (idade === null && input.menor.isMinorFlag) issues.push({ level: 'warning', code: 'BIRTH_DATE_MISSING', message: 'Cliente marcado como menor, mas sem data de nascimento.' })
  if (input.menor.isMinorFlag && idade !== null && idade >= 18 && !hasCuratorship) issues.push({ level: 'warning', code: 'MINOR_FLAG_OUTDATED', message: 'Cliente marcado como menor, mas já tem 18 anos ou mais.' })

  return {
    menor: {
      nome: String(input.menor.name ?? ''),
      cpf: formatCpfCnpj(input.menor.document ?? ''),
      nascimento: input.menor.birthDate ?? null,
      idade,
      qualificacao: formatQualification(input.menor),
    },
    responsavel: primary ? partyVariables(primary) : null,
    responsavel2: second ? partyVariables(second) : null,
    representacao: { tipo, precisa, frase: buildRepresentationPhrase(principals, tipo) },
    curatelado: hasCuratorship,
    guarda: { compartilhada, tipo: primary?.guardianshipType ?? null },
    assinaturas,
    vinculos: parties.map((party) => ({ relationshipId: party.relationshipId, clientId: party.clientId, relacao: party.relationshipLabel })),
    issues,
  }
}
