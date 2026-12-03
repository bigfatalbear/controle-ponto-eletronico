import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store'
}
Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  const fail = (status: number, error: string) => Response.json({ error }, { status, headers: cors })
  if (request.method !== 'POST') return fail(405, 'Método não permitido.')
  const url = Deno.env.get('SUPABASE_URL')!
  const auth = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: request.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false }
  })
  const { data: session } = await auth.auth.getUser()
  if (!session.user) return fail(401, 'Não autenticado.')
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: profile } = await admin.from('perfis_usuarios').select('role, ativo').eq('id', session.user.id).maybeSingle()
  if (!profile?.ativo || profile.role !== 'admin') return fail(403, 'Acesso negado.')
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return fail(400, 'Dados inválidos.') }
  const name = String(body.nome_completo ?? '').trim()
  const cpf = String(body.cpf ?? '').replace(/\D/g, '')
  const email = String(body.email ?? '').trim()
  const password = String(body.password ?? '')
  if (!name || !/^\d{11}$/.test(cpf) || !email || password.length < 8 || password.length > 1024) return fail(400, 'Preencha nome, CPF, e-mail e senha válida.')
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error || !data.user) return fail(400, 'Não foi possível criar o usuário. Confira os dados e se o e-mail já está cadastrado.')
  const { error: insertError } = await admin.from('perfis_usuarios').insert({ id: data.user.id, nome_completo: name, cpf, role: 'funcionario' })
  if (insertError) {
    const { error: cleanupError } = await admin.auth.admin.deleteUser(data.user.id)
    if (cleanupError) console.error('Falha ao remover usuário recém-criado após erro de perfil:', cleanupError.message)
    return fail(400, cleanupError ? 'Falha no perfil; solicite ao administrador técnico a remoção da conta incompleta.' : 'Falha no cadastro do perfil. Confira se o CPF já existe.')
  }
  return Response.json({ ok: true }, { headers: cors })
})
