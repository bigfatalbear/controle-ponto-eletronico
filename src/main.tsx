import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { Clock3, LogOut } from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import { configured, errorMessage, initialPasswordLink, supabase } from './lib'
import { cachedProfile, saveProfile } from './offline'
import type { Perfil, SessionProfile } from './types'
import Employee from './Employee'
import Admin from './Admin'
import InstallApp from './InstallApp'
import './index.css'

function Login() {
  const [identity, setIdentity] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      if (identity.includes('@')) {
        const { error } = await supabase.auth.signInWithPassword({ email: identity.trim(), password })
        if (error) throw error
      } else {
        const { data, error } = await supabase.functions.invoke(import.meta.env.VITE_CPF_LOGIN_FUNCTION || 'login-cpf', {
          body: { cpf: identity, password }
        })
        if (error || !data?.access_token || !data?.refresh_token) throw new Error('CPF ou senha inválidos, ou serviço de login indisponível.')
        const result = await supabase.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token })
        if (result.error) throw result.error
      }
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  async function recover() {
    if (!identity.includes('@')) { setError('Informe seu e-mail para recuperar a senha.'); return }
    setBusy(true); setError(''); setNotice('')
    const { error } = await supabase.auth.resetPasswordForEmail(identity.trim(), { redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}` })
    if (error) setError(error.message)
    else setNotice('Se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha.')
    setBusy(false)
  }
  return <main className="mx-auto flex min-h-screen max-w-md items-center p-5"><div className="card w-full space-y-6">
    <div><Clock3 className="mb-4 text-sky-600" size={36}/><h1 className="text-2xl font-bold">Controle de ponto</h1><p className="mt-1 text-slate-600">Acesse sua conta para continuar.</p></div>
    {!configured && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900">Configure as variáveis do Supabase no arquivo .env antes de entrar.</p>}
    <form onSubmit={submit} className="space-y-4">
      <label>E-mail ou CPF<input autoComplete="username" required value={identity} onChange={e => setIdentity(e.target.value)}/></label>
      <label>Senha<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}/></label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-sky-800">{notice}</p>}
      <button className="btn w-full" disabled={busy || !configured}>{busy ? 'Entrando...' : 'Entrar'}</button>
      <button type="button" className="w-full text-sm text-sky-700 underline" disabled={busy || !configured} onClick={() => void recover()}>Esqueci minha senha</button>
    </form>
  </div></main>
}

function SetPassword({ done }: { done: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError('')
    if (password !== confirmation) { setError('As senhas não coincidem.'); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    if (error) setError(error.message); else done()
    setBusy(false)
  }
  return <main className="mx-auto flex min-h-screen max-w-md items-center p-5"><form className="card w-full space-y-4" onSubmit={e => void submit(e)}>
    <h1 className="text-2xl font-bold">Definir senha</h1>
    <p className="text-sm text-slate-600">Escolha uma senha para acessar sua conta.</p>
    <label>Nova senha<input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={e => setPassword(e.target.value)}/></label>
    <label>Confirmar senha<input type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={e => setConfirmation(e.target.value)}/></label>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <button className="btn w-full" disabled={busy}>{busy ? 'Salvando...' : 'Salvar senha'}</button>
  </form></main>
}

function Shell({ session }: { session: Session }) {
  const [profile, setProfile] = useState<SessionProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const navigate = useNavigate()
  useEffect(() => {
    let active = true
    async function load() {
      const { data, error } = await supabase.from('perfis_usuarios').select('*').eq('id', session.user.id).maybeSingle()
      if (!active) return
      if (data) {
        setProfile(data as Perfil)
        try { await saveProfile(data as Perfil) }
        catch { if (active) setNotice('Não foi possível salvar o perfil para uso offline neste navegador.') }
      }
      else if (!navigator.onLine) {
        try {
          const cached = await cachedProfile(session.user.id)
          if (active && cached?.role === 'funcionario' && cached.ativo) setProfile(cached)
          else if (active) setError('Sem perfil local disponível. Conecte-se para entrar.')
        } catch { if (active) setError('Não foi possível acessar o armazenamento offline deste navegador.') }
      } else setError(error?.message || 'Perfil não encontrado ou desativado. Contate o administrador.')
      if (active) setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [session.user.id])
  if (loading) return <p className="p-6" role="status">Carregando perfil...</p>
  if (!profile || !profile.ativo) return <main className="mx-auto max-w-lg p-6"><p role="alert">{error || 'Conta desativada.'}</p><button className="btn mt-4" onClick={() => void supabase.auth.signOut()}>Sair</button></main>
  const home = profile.role === 'admin' ? '/admin' : '/app'
  async function logout() {
    const { error } = await supabase.auth.signOut()
    if (error) setNotice(`Não foi possível sair: ${error.message}`)
  }
  return <>
    <header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
      <button className="flex items-center gap-2 font-bold" onClick={() => navigate(home)}><Clock3 className="text-sky-600"/> Ponto</button>
      <div className="flex items-center gap-3"><span className="hidden text-sm text-slate-600 sm:block">{profile.nome_completo}</span><button className="btn-secondary" onClick={() => void logout()}><LogOut size={16}/> Sair</button></div>
    </div></header>
    {notice && <p role="alert" className="mx-auto max-w-6xl px-4 py-3 text-amber-900">{notice}</p>}
    <Routes>
      <Route path="/app" element={profile.role === 'funcionario' ? <Employee profile={profile}/> : <Navigate to="/admin" replace/>}/>
      <Route path="/admin" element={profile.role === 'admin' ? <Admin/> : <Navigate to="/app" replace/>}/>
      <Route path="*" element={<Navigate to={home} replace/>}/>
    </Routes>
  </>
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [passwordFlow, setPasswordFlow] = useState(initialPasswordLink)
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordFlow(true)
      setSession(session); setReady(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  if (!ready) return <p className="p-6" role="status">Carregando...</p>
  if (session && passwordFlow) return <SetPassword done={() => setPasswordFlow(false)}/>
  return session ? <Shell key={session.user.id} session={session}/> : <Login/>
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><BrowserRouter basename={import.meta.env.BASE_URL}><InstallApp/><App/></BrowserRouter></React.StrictMode>)
