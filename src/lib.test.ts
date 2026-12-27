import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { csvCell, dailyHours, distanciaMetros, formatMinutes, hashRegistro, isPasswordLink, LOCAL_ENTRADA_PADRAO, workedMinutes, monthlySummary } from './lib'
import type { Registro, Tipo } from './types'

function record(id: string, type: Tipo, date: string, status: Registro['status'] = 'VALIDO'): Registro {
  return {
    id, nsr: 1, usuario_id: 'user', tipo_batida: type, data_hora_dispositivo: date,
    data_hora_servidor: date, fuso_horario: 'UTC', latitude: null, longitude: null,
    precisao_gps_metros: null, endereco_aproximado: null, foto_selfie_url: null, ip_publico: null,
    user_agent: '', origem_conexao: 'ONLINE', hash_integridade: '', status, observacao: null
  }
}

describe('integridade e relatórios', () => {
  it('calcula o hash canônico equivalente ao formato SQL', async () => {
    const r = record('0f97b933-486a-4208-a526-05d475fc307e', 'ENTRADA', '2026-01-01T10:00:00.123Z')
    r.usuario_id = '5f97b933-486a-4208-a526-05d475fc307e'
    const expected = createHash('sha256').update(`${r.id}|${r.usuario_id}|ENTRADA|1767261600123|UTC`).digest('hex')
    expect(await hashRegistro(r)).toBe(expected)
    expect(await hashRegistro({ ...r, tipo_batida: 'SAIDA' })).not.toBe(expected)
  })
  it('soma apenas pares completos do mesmo dia e ignora originais alterados', () => {
    const data = [
      record('1', 'ENTRADA', '2026-01-01T09:00:00'),
      record('2', 'SAIDA_ALMOCO', '2026-01-01T12:00:00'),
      record('3', 'VOLTA_ALMOCO', '2026-01-01T13:00:00'),
      record('4', 'SAIDA', '2026-01-01T17:00:00'),
      record('5', 'ENTRADA', '2026-01-02T09:00:00'),
      record('6', 'SAIDA', '2026-01-03T17:00:00'),
      record('7', 'SAIDA', '2026-01-02T17:00:00', 'ALTERADO')
    ]
    expect(workedMinutes(data)).toBe(360) // almoço fixo 11:30-13:30 desconta 30min de cada trecho
  })
  it('detalha as batidas e as horas de cada dia em ordem cronológica', () => {
    const data = [
      record('1', 'SAIDA', '2026-01-02T17:00:00'),
      record('2', 'ENTRADA', '2026-01-01T09:00:00'),
      record('3', 'SAIDA_ALMOCO', '2026-01-01T12:00:00'),
      record('4', 'VOLTA_ALMOCO', '2026-01-01T13:00:00'),
      record('5', 'SAIDA', '2026-01-01T18:00:00'),
      record('6', 'ENTRADA', '2026-01-02T09:00:00', 'ALTERADO')
    ]
    const days = dailyHours(data)
    expect(days.map(d => d.key)).toEqual(['2026-01-01', '2026-01-02'])
    expect(days[0].batidas.map(b => b.id)).toEqual(['2', '3', '4', '5'])
    expect(days[0].minutos).toBe(420)
    expect(days[1].batidas.map(b => b.id)).toEqual(['1'])
    expect(days[1].minutos).toBe(0)
    expect(formatMinutes(days[0].minutos)).toBe('7h 0min')
  })
  it('mede a distância até o local de entrada permitido', () => {
    const { latitude, longitude, raio_metros } = LOCAL_ENTRADA_PADRAO
    expect(distanciaMetros(latitude, longitude, latitude, longitude)).toBe(0)
    expect(distanciaMetros(latitude, longitude, latitude + 0.001, longitude)).toBeLessThan(raio_metros)
    expect(distanciaMetros(latitude, longitude, latitude + 0.01, longitude)).toBeGreaterThan(raio_metros)
  })
  it('escapa fórmulas e aspas no CSV', () => {
    expect(csvCell('=2+2')).toBe(`"'=2+2"`)
    expect(csvCell('A "B"')).toBe('"A ""B"""')
  })
  it('identifica links de convite e recuperação sem confundir outros logins', () => {
    expect(isPasswordLink('#access_token=example&type=invite')).toBe(true)
    expect(isPasswordLink('#access_token=example&type=recovery')).toBe(true)
    expect(isPasswordLink('#access_token=example&type=signup')).toBe(false)
  })
})

describe('resumo mensal Isaías', () => {
  it('desconta almoço 11:30-13:30 sem batida de almoço e sem desconto dobrado', () => {
    expect(workedMinutes([record('1','ENTRADA','2026-01-05T07:00:00'),record('2','SAIDA','2026-01-05T17:00:00')])).toBe(480)
    expect(workedMinutes([record('1','ENTRADA','2026-01-05T07:00:00'),record('2','SAIDA_ALMOCO','2026-01-05T11:30:00'),record('3','VOLTA_ALMOCO','2026-01-05T13:30:00'),record('4','SAIDA','2026-01-05T17:00:00')])).toBe(480)
  })
  it('total geral e faltas em dias úteis até hoje', () => {
    const r=monthlySummary([record('a','ENTRADA','2026-01-01T07:00:00'),record('b','SAIDA','2026-01-01T17:00:00'),record('c','ENTRADA','2026-01-02T07:00:00'),record('d','SAIDA','2026-01-02T17:00:00'),record('1','ENTRADA','2026-01-05T07:00:00'),record('2','SAIDA','2026-01-05T17:00:00')],'2026-01',new Date('2026-01-07T12:00:00'))
    expect(r.totalMinutos).toBe(1440); expect(r.faltas).toBe(2); expect(r.datasFaltas).toEqual(['2026-01-06','2026-01-07'])
  })
  it('não conta falta antes do início do funcionário nem em feriado', () => {
    const recs=[record('1','ENTRADA','2026-12-21T07:00:00'),record('2','SAIDA','2026-12-21T17:00:00')]
    const r=monthlySummary(recs,'2026-12',new Date('2026-12-28T12:00:00'),'2026-12-21T08:00:00')
    expect(r.datasFaltas).toEqual(['2026-12-22','2026-12-23','2026-12-24','2026-12-28'])
  })
  it('feriado móvel (Sexta-feira Santa) não é falta e dia útil normal é', () => {
    const recs=[record('1','ENTRADA','2026-04-01T07:00:00'),record('2','SAIDA','2026-04-01T17:00:00')]
    const r=monthlySummary(recs,'2026-04',new Date('2026-04-06T12:00:00'))
    expect(r.datasFaltas).toEqual(['2026-04-02','2026-04-06'])
  })
})
