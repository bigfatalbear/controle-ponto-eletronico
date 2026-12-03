import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pendente } from './types'

const mocks = vi.hoisted(() => ({ upload: vi.fn(), list: vi.fn(), insert: vi.fn(), lookup: vi.fn() }))
vi.mock('./lib', () => ({
  supabase: {
    storage: { from: () => ({ upload: mocks.upload, list: mocks.list }) },
    from: () => ({
      insert: mocks.insert,
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: mocks.lookup }) }) })
    })
  }
}))
import { enqueue, pendingFor, syncPending } from './offline'

function item(id: string, user: string): Pendente {
  return { registro: {
    id, usuario_id: user, tipo_batida: 'ENTRADA', data_hora_dispositivo: '2026-01-01T00:00:00.000Z',
    fuso_horario: 'UTC', latitude: 0, longitude: 0, precisao_gps_metros: 10, endereco_aproximado: null,
    foto_selfie_url: `${user}/${id}.jpg`, ip_publico: null, user_agent: 'test',
    origem_conexao: 'OFFLINE_SINCRONIZADO', hash_integridade: 'x'
  }, foto: 'data:image/jpeg;base64,YQ==' }
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.upload.mockResolvedValue({ error: null })
  mocks.insert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { id: 'one', nsr: 1 }, error: null }) }) })
})
describe('fila offline', () => {
  it('sincroniza apenas a conta autenticada e remove após confirmação', async () => {
    await enqueue(item('one', 'alice')); await enqueue(item('two', 'bob'))
    expect(await syncPending('alice')).toHaveLength(1)
    expect(await pendingFor('alice')).toHaveLength(0)
    expect(await pendingFor('bob')).toHaveLength(1)
  })
  it('ordena batidas da mesma conta pelo momento da captura', async () => {
    const later = item('aaa', 'eve')
    later.registro.data_hora_dispositivo = '2026-01-02T00:00:00.000Z'
    const earlier = item('zzz', 'eve')
    await enqueue(later); await enqueue(earlier)
    expect((await pendingFor('eve')).map(entry => entry.registro.id)).toEqual(['zzz', 'aaa'])
  })
  it('preserva a fila quando o envio falha', async () => {
    await enqueue(item('three', 'carol'))
    mocks.upload.mockResolvedValue({ error: new Error('upload falhou') })
    mocks.list.mockResolvedValue({ data: [], error: null })
    await expect(syncPending('carol')).rejects.toThrow('upload falhou')
    expect(await pendingFor('carol')).toHaveLength(1)
  })
  it('recupera tentativa anterior confirmada pelo servidor', async () => {
    await enqueue(item('four', 'dave'))
    mocks.upload.mockResolvedValue({ error: new Error('arquivo já existe') })
    mocks.list.mockResolvedValue({ data: [{ name: 'four.jpg' }], error: null })
    mocks.insert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: null, error: new Error('duplicado') }) }) })
    mocks.lookup.mockResolvedValue({ data: { id: 'four', nsr: 4 }, error: null })
    expect(await syncPending('dave')).toEqual([{ id: 'four', nsr: 4 }])
    expect(await pendingFor('dave')).toHaveLength(0)
  })
})
