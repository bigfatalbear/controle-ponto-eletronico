import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store'
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  const failure = () => Response.json({ error: 'CPF ou senha inválidos.' }, { status: 401, headers: cors })
  if (request.method !== 'POST') return failure()
  let cpf: string
  let password: string
  try {
    const body = await request.json()
    cpf = String(body.cpf ?? '').replace(/\D/g, '')
    password = String(body.password ?? '')
  } catch {
    return failure()
  }
  if (!/^\d{11}$/.test(cpf) || !password || password.length > 1024) return failure()
  const url = Deno.env.get('SUPABASE_URL')!
  const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin = createClient(url, secret, { auth: { persistSession: false } })
  const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (!ip) return failure()
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('')
  const { data: permitted, error: limitError } = await admin.rpc('consumir_limite_login', { p_ip: await hash(ip), p_cpf: await hash(cpf) })
  if (limitError || !permitted) return failure()
  const { data: profile, error } = await admin.from('perfis_usuarios').select('id').eq('cpf', cpf).eq('ativo', true).maybeSingle()
  if (error || !profile) return failure()
  const { data: user } = await admin.auth.admin.getUserById(profile.id)
  if (!user.user?.email) return failure()
  const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } })
  const { data, error: loginError } = await client.auth.signInWithPassword({ email: user.user.email, password })
  if (loginError || !data.session) return failure()
  return Response.json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token }, { headers: cors })
})
