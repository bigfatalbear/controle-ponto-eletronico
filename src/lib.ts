import { createClient } from '@supabase/supabase-js'
import type { Registro, Tipo } from './types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const isPasswordLink = (hash: string) => /(?:^|[&#])type=(?:recovery|invite)(?:&|$)/.test(hash)
export const initialPasswordLink = typeof window !== 'undefined' && isPasswordLink(window.location.hash)
export const configured = Boolean(url && key && !url.includes('SEU-PROJETO') && !key.includes('SUA_CHAVE'))
export const supabase = createClient(configured ? url! : 'https://example.supabase.co', configured ? key! : 'configuration-missing')

export interface LocalPermitido {
  tipo_batida: Tipo
  latitude: number
  longitude: number
  raio_metros: number
  descricao: string
}
export const LOCAL_ENTRADA_PADRAO: LocalPermitido = {
  tipo_batida: 'ENTRADA', latitude: -26.2332096, longitude: -52.6713791, raio_metros: 150,
  descricao: 'Palmasnet - R. Tamóio, 76, Centro, Pato Branco - PR'
}
export function distanciaMetros(lat1: number, lon1: number, lat2: number, lon2: number) {
  const toRad = (value: number) => value * Math.PI / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)))
}
export async function locaisPermitidos(): Promise<LocalPermitido[]> {
  try {
    const { data, error } = await supabase.from('locais_permitidos').select('tipo_batida, latitude, longitude, raio_metros, descricao').eq('ativo', true)
    if (error || !data?.length) return [LOCAL_ENTRADA_PADRAO]
    return (data as LocalPermitido[]).map(item => ({
      ...item, latitude: Number(item.latitude), longitude: Number(item.longitude), raio_metros: Number(item.raio_metros)
    }))
  } catch {
    return [LOCAL_ENTRADA_PADRAO]
  }
}

export async function collectPages<T>(load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const all: T[] = []
  for (let from = 0; ; from += 1000) {
    const result = await load(from, from + 999)
    if (result.error) throw new Error(result.error.message)
    const page = result.data ?? []
    all.push(...page)
    if (page.length < 1000) return all
  }
}

export async function hashRegistro(record: Pick<Registro, 'id' | 'usuario_id' | 'tipo_batida' | 'data_hora_dispositivo' | 'fuso_horario'>) {
  const canonical = [record.id, record.usuario_id, record.tipo_batida, new Date(record.data_hora_dispositivo).getTime(), record.fuso_horario].join('|')
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('')
}
export const formatDate = (date: string) => new Date(date).toLocaleString('pt-BR')
export const monthBounds = (month: string) => {
  const [year, value] = month.split('-').map(Number)
  return [new Date(year, value - 1, 1).toISOString(), new Date(year, value, 1).toISOString()]
}
export const currentMonth = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}
export const localInputValue = (date = new Date()) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}
export const formatMinutes = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}min`
export interface DailyHours {
  key: string
  batidas: { id: string; tipo: Tipo; dataHora: string }[]
  minutos: number
  descontoAlmocoMinutos: number
}
export const ALMOCO_INICIO = '11:30'
export const ALMOCO_FIM = '13:30'
export function dailyHours(records: Registro[]): DailyHours[] {
  const days = new Map<string, Registro[]>()
  for (const r of records.filter(r => r.status === 'VALIDO')) {
    const key = new Date(r.data_hora_dispositivo).toLocaleDateString('sv-SE')
    days.set(key, [...(days.get(key) || []), r])
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => {
    const sorted = [...list].sort((a, b) => Date.parse(a.data_hora_dispositivo) - Date.parse(b.data_hora_dispositivo))
    let total = 0
    let desconto = 0
    let start: number | null = null
    const almocoInicio = Date.parse(`${key}T${ALMOCO_INICIO}:00`)
    const almocoFim = Date.parse(`${key}T${ALMOCO_FIM}:00`)
    for (const r of sorted) {
      const time = Date.parse(r.data_hora_dispositivo)
      if (r.tipo_batida === 'ENTRADA' || r.tipo_batida === 'VOLTA_ALMOCO') start = time
      else if (start !== null) {
        const bruto = Math.max(0, time - start)
        const sobreposicao = Math.max(0, Math.min(time, almocoFim) - Math.max(start, almocoInicio))
        desconto += sobreposicao
        total += Math.max(0, bruto - sobreposicao)
        start = null
      }
    }
    return { key, batidas: sorted.map(r => ({ id: r.id, tipo: r.tipo_batida, dataHora: r.data_hora_dispositivo })), minutos: Math.floor(total / 60000), descontoAlmocoMinutos: Math.floor(desconto / 60000) }
  })
}
export function workedMinutes(records: Registro[]) {
  return dailyHours(records).reduce((total, day) => total + day.minutos, 0)
}
export function feriadosNacionais(year: number): Set<string> {
  const key = (d: Date) => d.toLocaleDateString('sv-SE')
  const fixos = ['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'].map(md => `${year}-${md}`)
  // Computus (Meeus/Jones/Butcher) para a Páscoa
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1
  const pascoa = new Date(year, mes - 1, dia)
  const moveis = [-48, -47, -2, 60].map(offset => { const dt = new Date(pascoa); dt.setDate(dt.getDate() + offset); return key(dt) })
  return new Set([...fixos, ...moveis])
}
export interface MonthlySummary { dias: DailyHours[]; totalMinutos: number; diasTrabalhados: number; faltas: number; datasFaltas: string[] }
export function monthlySummary(records: Registro[], month: string, today = new Date(), inicioFuncionario?: string | null): MonthlySummary {
  const dias = dailyHours(records)
  const comBatida = new Set(dias.map(d => d.key))
  const [year, value] = month.split('-').map(Number)
  const ultimoDia = new Date(year, value, 0).getDate()
  const hojeKey = today.toLocaleDateString('sv-SE')
  const primeiraBatida = dias.length ? dias[0].key : null
  const inicioKey = inicioFuncionario ? new Date(inicioFuncionario).toLocaleDateString('sv-SE') : primeiraBatida
  const feriados = feriadosNacionais(year)
  const datasFaltas: string[] = []
  if (inicioKey) for (let day = 1; day <= ultimoDia; day++) {
    const date = new Date(year, value - 1, day)
    const key = date.toLocaleDateString('sv-SE')
    if (key > hojeKey) break
    if (key < inicioKey) continue
    if (date.getDay() >= 1 && date.getDay() <= 5 && !feriados.has(key) && !comBatida.has(key)) datasFaltas.push(key)
  }
  return { dias, totalMinutos: dias.reduce((t, d) => t + d.minutos, 0), diasTrabalhados: dias.length, faltas: datasFaltas.length, datasFaltas }
}
export function dailyStatus(records: Pick<Registro, 'status' | 'data_hora_dispositivo' | 'tipo_batida'>[]) {
  const today = new Date().toLocaleDateString('sv-SE')
  const last = records.filter(r => r.status === 'VALIDO' && new Date(r.data_hora_dispositivo).toLocaleDateString('sv-SE') === today)
    .sort((a, b) => Date.parse(b.data_hora_dispositivo) - Date.parse(a.data_hora_dispositivo))[0]
  if (!last) return 'Ausente'
  const statuses: Record<Tipo, string> = { ENTRADA: 'Trabalhando', SAIDA_ALMOCO: 'Em almoço', VOLTA_ALMOCO: 'Trabalhando', SAIDA: 'Encerrado' }
  return statuses[last.tipo_batida]
}
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String(error.message) : 'Ocorreu um erro inesperado.'
}
export function csvCell(value: unknown) {
  const text = String(value ?? '')
  const safe = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}
export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
