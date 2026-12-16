import { describe, expect, it } from 'vitest'
import type { GuardianLink } from '@/lib/client-guardians'
import { ageAt, resolveRepresentation } from '@/lib/documents/representation'

const reference = new Date(2026, 11, 15)

const link = (over: Partial<GuardianLink> = {}): GuardianLink => ({
  id: 1,
  related_client_id: 100,
  guardian_name: 'Helena Silva',
  guardian_document: '987.654.321-00',
  relationship_type: 'mae',
  relationship_label: 'mãe',
  guardianship_type: 'guarda unilateral',
  is_primary: true,
  valid_from: null,
  valid_until: null,
  ...over,
})

const menor = (over: Record<string, unknown> = {}) => ({
  name: 'Maria Silva',
  document: '123.456.789-09',
  birthDate: '2012-05-10',
  ...over,
})

describe('ageAt', () => {
  it('calcula a idade na data de referencia', () => {
    expect(ageAt('2012-05-10', reference)).toBe(14)
    expect(ageAt('2009-12-16', reference)).toBe(16)
    expect(ageAt(null, reference)).toBeNull()
  })
})

describe('resolveRepresentation', () => {
  it('representa menor de 16 com um responsavel', () => {
    const ctx = resolveRepresentation({ menor: menor(), links: [link()], reference })

    expect(ctx.representacao.tipo).toBe('representacao')
    expect(ctx.representacao.frase).toContain('representado(a) por sua mãe, Helena Silva')
    expect(ctx.assinaturas).toEqual(['responsavel'])
    expect(ctx.issues).toHaveLength(0)
  })

  it('inclui o segundo responsavel na guarda compartilhada', () => {
    const ctx = resolveRepresentation({
      menor: menor(),
      links: [
        link(),
        link({
          id: 2,
          related_client_id: 101,
          guardian_name: 'Roberto Silva',
          guardian_document: '456.789.123-00',
          relationship_type: 'pai',
          relationship_label: 'pai',
          guardianship_type: 'guarda compartilhada',
          is_primary: false,
        }),
      ],
      reference,
    })

    expect(ctx.responsavel2?.nome).toBe('Roberto Silva')
    expect(ctx.representacao.frase).toContain('e por seu pai')
    expect(ctx.assinaturas).toContain('responsavel2')
  })

  it('trata tutor de menor', () => {
    const ctx = resolveRepresentation({
      menor: menor({ birthDate: '2016-01-01' }),
      links: [link({ relationship_type: 'tutor', relationship_label: 'tutor(a)', guardianship_type: 'tutela' })],
      reference,
    })

    expect(ctx.menor.idade).toBe(10)
    expect(ctx.representacao.tipo).toBe('representacao')
    expect(ctx.representacao.frase).toContain('por seu tutor')
  })

  it('representa adulto curatelado', () => {
    const ctx = resolveRepresentation({
      menor: menor({ birthDate: '1990-01-01' }),
      links: [link({ relationship_type: 'curador', relationship_label: 'curador(a)', guardianship_type: 'curatela' })],
      reference,
    })

    expect(ctx.menor.idade).toBe(36)
    expect(ctx.representacao.tipo).toBe('representacao')
    expect(ctx.assinaturas).toEqual(['responsavel'])
  })

  it('ignora vinculo vencido e exige responsavel', () => {
    const ctx = resolveRepresentation({
      menor: menor(),
      links: [link({ valid_until: '2025-01-01' })],
      reference,
    })

    expect(ctx.responsavel).toBeNull()
    expect(ctx.issues.some((issue) => issue.code === 'GUARDIAN_REQUIRED')).toBe(true)
  })

  it('bloqueia responsavel sem CPF', () => {
    const ctx = resolveRepresentation({
      menor: menor(),
      links: [link({ guardian_document: null })],
      reference,
    })

    expect(ctx.issues.some((issue) => issue.code === 'GUARDIAN_CPF_MISSING')).toBe(true)
  })

  it('assiste menor de 16 a 18 anos e avisa se ele nao assina', () => {
    const ctx = resolveRepresentation({
      menor: menor({ birthDate: '2009-06-01' }),
      links: [link()],
      reference,
      requestedSigners: ['responsavel'],
    })

    expect(ctx.menor.idade).toBe(17)
    expect(ctx.representacao.tipo).toBe('assistencia')
    expect(ctx.assinaturas).toContain('menor')
    expect(ctx.issues.some((issue) => issue.code === 'ASSISTED_MUST_SIGN')).toBe(true)
  })

  it('bloqueia guarda compartilhada sem o segundo responsavel (D5)', () => {
    const ctx = resolveRepresentation({
      menor: menor(),
      links: [link({ guardianship_type: 'guarda compartilhada' })],
      reference,
    })

    const issue = ctx.issues.find((item) => item.code === 'SHARED_CUSTODY_SECOND_MISSING')
    expect(issue?.level).toBe('error')
  })

  it('dispensa registrada libera guarda compartilhada com um responsavel', () => {
    const ctx = resolveRepresentation({
      menor: menor(),
      links: [link({ guardianship_type: 'guarda compartilhada' })],
      reference,
      sharedCustodyWaiver: {
        client_id: 1,
        reason: 'Pai falecido, certidão anexada',
        scope: null,
        valid_from: '2026-01-01',
        valid_until: null,
      },
    })

    expect(ctx.issues.some((issue) => issue.code === 'SHARED_CUSTODY_SECOND_MISSING')).toBe(false)
  })
})
