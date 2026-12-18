import { describe, expect, it } from 'vitest'
import { mergeBackupHistory } from '@/lib/backup-history'

const scope = {
  environment: 'production',
  organization_id: 'eaf29983-1998-40a4-bd07-03ea09b4adfa',
}
const failureMessage =
  "EMFILE: too many open files, open 'C:\\Backups\\backup-18-12-2026-16-00-completo.dump'"

describe('histórico de backups', () => {
  it('não duplica catálogo e log da mesma falha e recupera o nome da mensagem', () => {
    const items = mergeBackupHistory(
      [
        {
          ...scope,
          file_name: null,
          status: 'error',
          message: failureMessage,
          created_at: '2026-12-18T19:02:00.000Z',
          size_bytes: null,
          sha256: null,
          integrity_verified: false,
          destinations: ['local'],
          type: 'auto',
          mode: 'completo',
        },
      ],
      [
        {
          ...scope,
          file_name: 'backup',
          status: 'error',
          message: failureMessage,
          created_at: '2026-12-18T19:02:00.000Z',
        },
      ]
    )

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      file_name: 'backup-18-12-2026-16-00-completo.dump',
      status: 'error',
      type: 'auto',
      size_bytes: null,
      sha256: null,
      integrity_verified: null,
      destinations: [],
    })
  })

  it('preserva tentativas repetidas como eventos distintos', () => {
    const catalog = [0, 1, 2].map((minute) => ({
      ...scope,
      file_name: null,
      status: 'error',
      message: failureMessage,
      created_at: `2026-12-18T19:0${minute}:00.000Z`,
      destinations: ['local'],
      type: 'auto',
    }))
    const logs = catalog.map((item) => ({
      ...scope,
      file_name: 'backup',
      status: 'error',
      message: failureMessage,
      created_at: item.created_at,
    }))

    expect(mergeBackupHistory(catalog, logs)).toHaveLength(3)
  })

  it('enriquece log antigo com SHA e Drive registrados na mensagem', () => {
    const sha = 'a'.repeat(64)
    const [item] = mergeBackupHistory(
      [],
      [
        {
          ...scope,
          file_name: 'backup-18-12-2026-16-00-completo.zip',
          status: 'success',
          message: `Backup gerado com sucesso. SHA-256: ${sha} | drive=ok | drive_url=https://drive.example/file`,
          created_at: '2026-12-18T19:00:00.000Z',
        },
      ]
    )

    expect(item.sha256).toBe(sha)
    expect(item.integrity_verified).toBeNull()
    expect(item.destinations).toEqual(['google_drive'])
    expect(item.drive_link).toBe('https://drive.example/file')
  })

  it('não mescla registros de outro ambiente ou organização', () => {
    const items = mergeBackupHistory(
      [
        {
          ...scope,
          file_name: 'backup-18-12-2026-16-00-completo.dump.enc',
          status: 'success',
          created_at: '2026-12-18T19:00:00.000Z',
          destinations: ['local', 'google_drive'],
          type: 'auto',
        },
      ],
      [
        {
          environment: 'test',
          organization_id: 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
          file_name: 'backup-18-12-2026-16-00-completo.dump.enc',
          status: 'success',
          created_at: '2026-12-18T19:00:00.000Z',
        },
      ]
    )

    expect(items).toHaveLength(2)
  })
})
