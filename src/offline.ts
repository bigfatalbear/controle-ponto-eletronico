import { openDB } from 'idb'
import { supabase } from './lib'
import type { Pendente, Perfil, Registro, SessionProfile } from './types'

const db = openDB('ponto-offline', 1, {
  upgrade(database) {
    database.createObjectStore('pendentes', { keyPath: 'registro.id' })
    database.createObjectStore('perfis', { keyPath: 'id' })
  }
})
export async function saveProfile(profile: Perfil) {
  const minimal = {
    id: profile.id, nome_completo: profile.nome_completo, role: profile.role,
    ativo: profile.ativo, jornada_diaria_minutos: profile.jornada_diaria_minutos
  }
  await (await db).put('perfis', minimal)
}
export async function cachedProfile(id: string): Promise<SessionProfile | undefined> {
  return (await db).get('perfis', id)
}
export async function enqueue(item: Pendente) { await (await db).put('pendentes', item) }
export async function pendingFor(userId: string): Promise<Pendente[]> {
  return (await (await db).getAll('pendentes'))
    .filter((item: Pendente) => item.registro.usuario_id === userId)
    .sort((a: Pendente, b: Pendente) =>
      a.registro.data_hora_dispositivo.localeCompare(b.registro.data_hora_dispositivo) || a.registro.id.localeCompare(b.registro.id))
}

async function upload(item: Pendente) {
  const path = item.registro.foto_selfie_url
  if (!path) throw new Error('Foto ausente na fila.')
  const blob = await (await fetch(item.foto)).blob()
  const { error } = await supabase.storage.from('evidencias').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) {
    const { data: files, error: listError } = await supabase.storage.from('evidencias').list(item.registro.usuario_id, { search: `${item.registro.id}.jpg` })
    if (listError || !files?.some(file => file.name === `${item.registro.id}.jpg`)) throw error
  }
}
export async function syncPending(userId: string): Promise<Registro[]> {
  const items = await pendingFor(userId)
  const completed: Registro[] = []
  for (const item of items) {
    await upload(item)
    const { data, error } = await supabase.from('registros_ponto').insert(item.registro).select().single()
    if (error) {
      const { data: existing, error: lookupError } = await supabase.from('registros_ponto').select('*').eq('id', item.registro.id).eq('usuario_id', userId).maybeSingle()
      if (lookupError || !existing) throw error
      completed.push(existing as Registro)
    } else completed.push(data as Registro)
    await (await db).delete('pendentes', item.registro.id)
  }
  return completed
}
