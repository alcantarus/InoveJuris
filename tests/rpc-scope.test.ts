import { describe, expect, it, vi } from 'vitest'
import {
  isMissingRpcSignature,
  isMissingScopeColumn,
  rpcScoped,
  selectViewScoped,
} from '@/lib/rpc-scope'

const ORG = '00000000-0000-4000-8000-000000000001'

describe('isMissingRpcSignature / isMissingScopeColumn', () => {
  it('reconhece assinatura inexistente por código e por mensagem', () => {
    expect(isMissingRpcSignature({ code: 'PGRST202' })).toBe(true)
    expect(isMissingRpcSignature({ code: '42883' })).toBe(true)
    expect(isMissingRpcSignature({ message: 'Could not find the function public.x in the schema cache' })).toBe(true)
    expect(isMissingRpcSignature({ message: 'Parcela já quitada' })).toBe(false)
    expect(isMissingRpcSignature(null)).toBe(false)
  })

  it('reconhece coluna de escopo inexistente sem confundir erro de negócio', () => {
    expect(isMissingScopeColumn({ code: '42703' })).toBe(true)
    expect(isMissingScopeColumn({ message: 'column vw.organization_id does not exist' })).toBe(true)
    expect(isMissingScopeColumn({ message: 'permission denied for view vw' })).toBe(false)
    expect(isMissingScopeColumn(null)).toBe(false)
  })
})

describe('rpcScoped', () => {
  it('pós-SQL: envia environment+organization explícitos numa chamada só', async () => {
    const rpc = vi.fn(async () => ({ data: { ok: true }, error: null }))
    const result = await rpcScoped({ rpc }, 'grant_client_role', { p_client_id: 1, p_environment: 'test' }, { p_organization_id: ORG })
    expect(result.error).toBeNull()
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('grant_client_role', { p_client_id: 1, p_environment: 'test', p_organization_id: ORG })
  })

  it('pré-SQL: assinatura desconhecida degrada para os argumentos legados', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
      .mockResolvedValueOnce({ data: { ok: true }, error: null })
    const result = await rpcScoped({ rpc }, 'get_financial_summary', { p_environment: 'production' }, { p_organization_id: ORG })
    expect(result.error).toBeNull()
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(rpc).toHaveBeenLastCalledWith('get_financial_summary', { p_environment: 'production' })
  })

  it('erro de negócio não degrada nem repete a escrita', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: 'P0001', message: 'Parcela já quitada' } }))
    const result = await rpcScoped({ rpc }, 'rpc_receber_parcela_com_metodo', { p_installment_id: 9 }, { p_environment: 'test', p_organization_id: ORG })
    expect(result.error?.message).toBe('Parcela já quitada')
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('sem organização na sessão, chama a forma legada direto', async () => {
    const rpc = vi.fn(async () => ({ data: [], error: null }))
    await rpcScoped({ rpc }, 'search_all', { p_term: 'ana', p_environment: 'test' }, { p_organization_id: null })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('search_all', { p_term: 'ana', p_environment: 'test' })
  })
})

describe('selectViewScoped', () => {
  it('pós-SQL: filtra organization_id', async () => {
    const makeQuery = vi.fn(async (withOrganization: boolean) => ({ data: [{ withOrganization }], error: null }))
    const result = await selectViewScoped(makeQuery, ORG)
    expect(result.data).toEqual([{ withOrganization: true }])
    expect(makeQuery).toHaveBeenCalledTimes(1)
  })

  it('pré-SQL: view sem organization_id repete sem o filtro', async () => {
    const makeQuery = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { code: '42703', message: 'column organization_id does not exist' } })
      .mockResolvedValueOnce({ data: [{ id: 1 }], error: null })
    const result = await selectViewScoped(makeQuery, ORG)
    expect(result.data).toEqual([{ id: 1 }])
    expect(makeQuery).toHaveBeenNthCalledWith(1, true)
    expect(makeQuery).toHaveBeenNthCalledWith(2, false)
  })

  it('erro real da view não é mascarado pelo fallback', async () => {
    const makeQuery = vi.fn(async () => ({ data: null, error: { code: '42501', message: 'permission denied' } }))
    const result = await selectViewScoped(makeQuery, ORG)
    expect(result.error?.message).toBe('permission denied')
    expect(makeQuery).toHaveBeenCalledTimes(1)
  })

  it('sem organização, lê só com o escopo de quem chama', async () => {
    const makeQuery = vi.fn(async () => ({ data: [], error: null }))
    await selectViewScoped(makeQuery, null)
    expect(makeQuery).toHaveBeenCalledWith(false)
  })
})
