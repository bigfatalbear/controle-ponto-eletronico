import { useCallback, useEffect, useState } from 'react'
import { Download, MapPin, Users, X } from 'lucide-react'
import { collectPages, csvCell, currentMonth, dailyStatus, download, errorMessage, formatDate, formatMinutes, hashRegistro, monthBounds, monthlySummary, supabase } from './lib'
import { tipoLabel, type Ajuste, type Perfil, type Registro } from './types'
import { useDialog } from './useDialog'

function Audit({ record, name, close }: { record: Registro; name: string; close: () => void }) {
  const dialog = useDialog(close)
  const [photo, setPhoto] = useState('')
  const [valid, setValid] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void hashRegistro(record).then(hash => { if (active) setValid(hash === record.hash_integridade) }).catch(e => { if (active) setError(errorMessage(e)) })
    if (record.foto_selfie_url) void supabase.storage.from('evidencias').createSignedUrl(record.foto_selfie_url, 60).then(({ data, error }) => {
      if (!active) return
      if (error) setError(error.message); else setPhoto(data.signedUrl)
    })
    return () => { active = false }
  }, [record])
  const coords = record.latitude != null && record.longitude != null ? `${record.latitude},${record.longitude}` : null
  return <div ref={dialog} className="fixed inset-0 z-30 overflow-auto bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="audit-title"><div className="card mx-auto my-6 max-w-2xl space-y-3">
    <div className="flex items-center justify-between"><h2 id="audit-title" className="text-xl font-bold">Auditoria · NSR {record.nsr}</h2><button className="btn-secondary" onClick={close} aria-label="Fechar"><X size={18}/></button></div>
    <p><strong>{name}</strong> · {tipoLabel[record.tipo_batida]} · {record.status}</p>
    {photo && <img className="max-h-80 rounded-xl" src={photo} alt={`Selfie do registro de ${name}`}/>}
    {!record.foto_selfie_url && <p>Este registro não possui selfie (por exemplo, ajuste administrativo).</p>}
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="font-bold">Hora do dispositivo</dt><dd>{formatDate(record.data_hora_dispositivo)} ({record.fuso_horario})</dd></div>
      <div><dt className="font-bold">Recebido pelo servidor</dt><dd>{formatDate(record.data_hora_servidor)}</dd></div>
      <div><dt className="font-bold">Localização / precisão</dt><dd>{coords ?? 'Não informada'} {record.precisao_gps_metros != null && `· ${Math.round(record.precisao_gps_metros)} m`}</dd></div>
      <div><dt className="font-bold">IP informado</dt><dd>{record.ip_publico || 'Não disponível'}</dd></div>
      <div><dt className="font-bold">Origem</dt><dd>{record.origem_conexao}</dd></div>
      <div><dt className="font-bold">Dispositivo</dt><dd className="break-all">{record.user_agent}</dd></div>
    </dl>
    {coords && <a className="inline-flex items-center gap-1 text-sky-700 underline" href={`https://www.openstreetmap.org/?mlat=${record.latitude}&mlon=${record.longitude}#map=17/${record.latitude}/${record.longitude}`} target="_blank" rel="noreferrer"><MapPin size={16}/> Abrir no OpenStreetMap</a>}
    <p className="break-all text-sm">SHA-256: {record.hash_integridade} · {valid === null ? 'Verificando…' : valid ? 'corresponde aos campos cobertos' : 'DIVERGENTE'}</p>
    <p className="text-xs text-slate-600">O hash cobre identificadores, tipo, hora do dispositivo e fuso; não prova autenticidade da selfie ou GPS.</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </div></div>
}

function EditProfile({ profile, close, refresh }: { profile: Perfil; close: () => void; refresh: () => void }) {
  const dialog = useDialog(close)
  const [name, setName] = useState(profile.nome_completo)
  const [cargo, setCargo] = useState(profile.cargo)
  const [department, setDepartment] = useState(profile.departamento)
  const [journey, setJourney] = useState(profile.jornada_diaria_minutos)
  const [active, setActive] = useState(profile.ativo)
  const [error, setError] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('perfis_usuarios').update({ nome_completo: name.trim(), cargo, departamento: department, jornada_diaria_minutos: journey, ativo: active }).eq('id', profile.id)
    if (error) setError(error.message); else { refresh(); close() }
  }
  return <div ref={dialog} className="fixed inset-0 z-30 overflow-auto bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-title"><form onSubmit={e => void save(e)} className="card mx-auto my-6 max-w-lg space-y-4">
    <div className="flex justify-between"><h2 id="edit-title" className="text-xl font-bold">Editar colaborador</h2><button className="btn-secondary" type="button" onClick={close} aria-label="Fechar"><X size={18}/></button></div>
    <label>Nome<input required value={name} onChange={e => setName(e.target.value)}/></label>
    <label>Cargo<input value={cargo} onChange={e => setCargo(e.target.value)}/></label>
    <label>Departamento<input value={department} onChange={e => setDepartment(e.target.value)}/></label>
    <label>Jornada diária em minutos<input required type="number" min="1" value={journey} onChange={e => setJourney(Number(e.target.value))}/></label>
    <label className="flex items-center gap-2"><input className="w-auto" type="checkbox" checked={active} onChange={e => setActive(e.target.checked)}/> Conta ativa</label>
    {error && <p role="alert" className="text-red-700">{error}</p>}<button className="btn">Salvar</button>
  </form></div>
}

function CreateProfile({ close, refresh }: { close: () => void; refresh: () => void }) {
  const dialog = useDialog(close)
  const [name, setName] = useState('')
  const [cpf, setCpf] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const { data, error } = await supabase.functions.invoke('criar-colaborador', { body: { nome_completo: name, cpf, email, password } })
      if (error || data?.error) throw new Error(data?.error || error?.message || 'Falha ao criar colaborador.')
      refresh(); close()
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return <div ref={dialog} className="fixed inset-0 z-30 overflow-auto bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="create-title"><form onSubmit={e => void submit(e)} className="card mx-auto my-6 max-w-lg space-y-4">
    <div className="flex justify-between"><h2 id="create-title" className="text-xl font-bold">Novo colaborador</h2><button className="btn-secondary" type="button" onClick={close} aria-label="Fechar"><X size={18}/></button></div>
    <label>Nome completo<input required value={name} onChange={e => setName(e.target.value)}/></label>
    <label>CPF<input required inputMode="numeric" value={cpf} onChange={e => setCpf(e.target.value)}/></label>
    <label>E-mail<input required type="email" autoComplete="off" value={email} onChange={e => setEmail(e.target.value)}/></label>
    <label>Senha temporária<input required type="password" autoComplete="new-password" minLength={8} value={password} onChange={e => setPassword(e.target.value)}/></label>
    <p className="text-sm text-slate-600">Comunique a senha temporária por um canal seguro. O cadastro criado tem perfil de funcionário.</p>
    {error && <p role="alert" className="text-red-700">{error}</p>}<button className="btn" disabled={busy}>{busy ? 'Criando...' : 'Criar colaborador'}</button>
  </form></div>
}

export default function Admin() {
  const [month, setMonth] = useState(currentMonth())
  const [profiles, setProfiles] = useState<Perfil[]>([])
  const [records, setRecords] = useState<Registro[]>([])
  const [todayRecords, setTodayRecords] = useState<Registro[]>([])
  const [requests, setRequests] = useState<Ajuste[]>([])
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Registro | null>(null)
  const [editing, setEditing] = useState<Perfil | null>(null)
  const [creating, setCreating] = useState(false)
  const [reason, setReason] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [startTime, setStartTime] = useState('09:00')
  const refresh = useCallback(async () => {
    const [start, end] = monthBounds(month)
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1)
    try {
      const [p, r, t, a] = await Promise.all([
        collectPages<Perfil>((from, to) => supabase.from('perfis_usuarios').select('*').order('nome_completo').order('id').range(from, to)),
        collectPages<Registro>((from, to) => supabase.from('registros_ponto').select('*').gte('data_hora_dispositivo', start).lt('data_hora_dispositivo', end).order('data_hora_dispositivo', { ascending: false }).order('id').range(from, to)),
        collectPages<Registro>((from, to) => supabase.from('registros_ponto').select('*').gte('data_hora_dispositivo', today.toISOString()).lt('data_hora_dispositivo', tomorrow.toISOString()).order('id').range(from, to)),
        collectPages<Ajuste>((from, to) => supabase.from('solicitacoes_ajuste').select('*').order('criado_em', { ascending: false }).order('id').range(from, to))
      ])
      setProfiles(p); setRecords(r); setTodayRecords(t); setRequests(a)
    } catch (e) { setError(errorMessage(e)) }
  }, [month])
  useEffect(() => {
    void refresh()
    const channel = supabase.channel('admin-dashboard')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'registros_ponto' }, () => void refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'solicitacoes_ajuste' }, () => void refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'perfis_usuarios' }, () => void refresh()).subscribe()
    const timer = window.setInterval(() => void refresh(), 60000)
    return () => { clearInterval(timer); void supabase.removeChannel(channel) }
  }, [refresh])
  const name = (id: string) => profiles.find(p => p.id === id)?.nome_completo || id
  const employees = profiles.filter(p => p.role === 'funcionario' && p.ativo)
  const statusOf = (p: Perfil) => dailyStatus(todayRecords.filter(r => r.usuario_id === p.id))
  const working = employees.filter(p => statusOf(p) === 'Trabalhando').length
  const lunch = employees.filter(p => statusOf(p) === 'Em almoço').length
  const absent = employees.filter(p => statusOf(p) === 'Ausente').length
  const now = new Date()
  const [startHour, startMinute] = startTime.split(':').map(Number)
  const late = now.getHours() * 60 + now.getMinutes() > startHour * 60 + startMinute ? absent : 0
  async function decide(id: string, approve: boolean) {
    setBusy(id); setError('')
    try {
      const { error } = await supabase.rpc('decidir_ajuste', { p_id: id, p_aprovar: approve, p_motivo: reason[id] || '' })
      if (error) throw error
      await refresh()
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(null) }
  }
  async function openAttachment(path: string) {
    const { data, error } = await supabase.storage.from('evidencias').createSignedUrl(path, 60)
    if (error) setError(error.message); else window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }
  function exportCsv() {
    const lines = [['NSR', 'Colaborador', 'Tipo', 'Data dispositivo', 'Data servidor', 'Status', 'Origem', 'Hash'],
      ...records.map(r => [r.nsr, name(r.usuario_id), tipoLabel[r.tipo_batida], r.data_hora_dispositivo, r.data_hora_servidor, r.status, r.origem_conexao, r.hash_integridade])]
    download(`ponto-${month}.csv`, '\ufeff' + lines.map(row => row.map(csvCell).join(';')).join('\r\n'), 'text/csv;charset=utf-8')
  }
  return <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
    <div><h1 className="text-2xl font-bold">Painel administrativo</h1><p className="text-slate-600">Acompanhe registros, solicitações e colaboradores.</p></div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
    <section className="grid grid-cols-2 gap-3 md:grid-cols-4">{[['Trabalhando', working], ['Em almoço', lunch], ['Sem batida hoje', absent], ['Possíveis atrasos', late]].map(([label, count]) => <div className="card" key={label}><p className="text-sm text-slate-600">{label}</p><p className="mt-2 text-3xl font-bold">{count}</p></div>)}</section>
    <p className="text-sm text-slate-600">Atrasos são estimados entre pessoas sem batida após o horário de referência, sem considerar escala ou folgas. <label className="inline-block">Referência<input className="ml-2 inline-block w-auto" type="time" value={startTime} onChange={e => setStartTime(e.target.value)}/></label></p>
    <section className="card"><h2 className="text-lg font-bold">Resumo do mês por colaborador</h2><p className="mt-1 text-sm text-slate-600">Horas dia a dia no perfil do colaborador; aqui o total geral, dias trabalhados e faltas (dia útil, exceto feriado nacional, desde o início do funcionário sem batida até hoje). Almoço 11:30–13:30 descontado automaticamente.</p><div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-2">Colaborador</th><th className="p-2">Total geral</th><th className="p-2">Dias trabalhados</th><th className="p-2">Faltas</th></tr></thead><tbody>{employees.map(p => { const r = monthlySummary(records.filter(x => x.usuario_id === p.id), month, new Date(), p.criado_em); return <tr key={p.id} className="border-b"><td className="p-2 font-semibold">{p.nome_completo}</td><td className="p-2 tabular-nums">{formatMinutes(r.totalMinutos)}</td><td className="p-2 tabular-nums">{r.diasTrabalhados}</td><td className="p-2 tabular-nums">{r.faltas}</td></tr> })}</tbody></table>{!employees.length && <p className="py-4 text-slate-600">Nenhum colaborador ativo.</p>}</div></section>
    <section className="card"><div className="flex flex-wrap items-end justify-between gap-3"><h2 className="text-lg font-bold">Registros do mês</h2><div className="flex flex-wrap gap-2"><label>Mês<input type="month" value={month} onChange={e => setMonth(e.target.value || currentMonth())}/></label><button className="btn-secondary self-end" onClick={exportCsv}><Download size={16}/> CSV</button><button className="btn-secondary self-end" onClick={() => window.print()}>Imprimir / PDF</button></div></div>
      <div className="printable mt-4 overflow-x-auto"><h3 className="hidden print:block">Relatório de ponto · {month}</h3><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-2">NSR</th><th className="p-2">Colaborador</th><th className="p-2">Tipo</th><th className="p-2">Data</th><th className="p-2">Status</th><th className="p-2 no-print">Auditoria</th></tr></thead><tbody>{records.map(r => <tr key={r.id} className="border-b"><td className="p-2">{r.nsr}</td><td className="p-2">{name(r.usuario_id)}</td><td className="p-2">{tipoLabel[r.tipo_batida]}</td><td className="p-2">{formatDate(r.data_hora_dispositivo)}</td><td className="p-2">{r.status}</td><td className="p-2 no-print"><button className="text-sky-700 underline" onClick={() => setSelected(r)}>Ver</button></td></tr>)}</tbody></table>{!records.length && <p className="py-4 text-slate-600">Nenhum registro neste mês.</p>}</div>
    </section>
    <section className="card"><h2 className="text-lg font-bold">Central de ajustes</h2><div className="mt-4 space-y-4">{requests.filter(a => a.status === 'PENDENTE').map(a => <div key={a.id} className="rounded-xl border border-slate-200 p-4"><p><strong>{name(a.usuario_id)}</strong> · {tipoLabel[a.tipo_batida]} · {formatDate(a.data_hora_solicitada)}</p><p className="my-2 text-sm">Justificativa: {a.justificativa}</p>{a.registro_original_id && <p className="text-sm">Registro original: {a.registro_original_id}</p>}{a.anexo_path && <button className="text-sm text-sky-700 underline" onClick={() => void openAttachment(a.anexo_path!)}>Abrir anexo</button>}
      <label className="mt-2">Motivo da decisão (mínimo 10 caracteres)<input value={reason[a.id] || ''} onChange={e => setReason({ ...reason, [a.id]: e.target.value })}/></label><div className="mt-3 flex gap-2"><button className="btn" disabled={busy !== null || (reason[a.id] || '').trim().length < 10} onClick={() => void decide(a.id, true)}>Aprovar</button><button className="btn-secondary" disabled={busy !== null || (reason[a.id] || '').trim().length < 10} onClick={() => void decide(a.id, false)}>Rejeitar</button></div></div>)}{!requests.some(a => a.status === 'PENDENTE') && <p className="text-sm text-slate-600">Nenhuma solicitação pendente.</p>}</div></section>
    <section className="card"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-bold"><Users size={20}/> Colaboradores</h2><button className="btn-secondary" onClick={() => setCreating(true)}>Novo colaborador</button></div><div className="mt-4 space-y-2">{profiles.filter(p => p.role === 'funcionario').map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-2"><div><p className="font-semibold">{p.nome_completo}</p><p className="text-sm text-slate-600">{p.cargo || 'Cargo não informado'} · {p.ativo ? statusOf(p) : 'Inativo'}</p></div><button className="btn-secondary" onClick={() => setEditing(p)}>Editar</button></div>)}</div></section>
    {selected && <Audit record={selected} name={name(selected.usuario_id)} close={() => setSelected(null)}/>}
    {editing && <EditProfile profile={editing} close={() => setEditing(null)} refresh={() => void refresh()}/>}
    {creating && <CreateProfile close={() => setCreating(false)} refresh={() => void refresh()}/>}
  </main>
}
