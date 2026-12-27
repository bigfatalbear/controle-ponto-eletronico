import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, Calculator, Camera, RefreshCw, X } from 'lucide-react'
import Capture from './Capture'
import { collectPages, currentMonth, dailyHours, dailyStatus, errorMessage, formatDate, formatMinutes, localInputValue, monthBounds, monthlySummary, supabase, workedMinutes } from './lib'
import { pendingFor, syncPending } from './offline'
import { tipoLabel, tipos, type Ajuste, type Pendente, type SessionProfile, type Registro, type Tipo } from './types'
import { useDialog } from './useDialog'

type Receipt = { record: Registro | Pendente['registro']; pending: boolean; warning?: string }
function ReceiptModal({ receipt, close }: { receipt: Receipt; close: () => void }) {
  const dialog = useDialog(close)
  const { record, pending, warning } = receipt
  return <div ref={dialog} className="fixed inset-0 z-30 overflow-auto bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
    <div className="card printable mx-auto my-6 max-w-lg space-y-3">
      <div className="flex items-center justify-between"><h2 id="receipt-title" className="text-xl font-bold">Comprovante de ponto</h2><button className="btn-secondary no-print" onClick={close} aria-label="Fechar comprovante"><X size={18}/></button></div>
      <p className="font-semibold">{pending ? 'Pendente de sincronização — ainda sem NSR' : `NSR ${'nsr' in record ? record.nsr : ''}`}</p>
      <p>{tipoLabel[record.tipo_batida]} · {formatDate(record.data_hora_dispositivo)}</p>
      <p>Local: {record.latitude != null && record.longitude != null ? `${record.latitude.toFixed(5)}, ${record.longitude.toFixed(5)}` : 'não disponível'}</p>
      <p className="break-all text-sm">SHA-256: {record.hash_integridade}</p>
      {warning && <p role="status" className="text-sm text-amber-800">{warning}</p>}
      {pending && <p className="text-sm text-amber-800">Mantenha os dados deste navegador e entre com esta conta para sincronizar.</p>}
      <button className="btn no-print" onClick={() => window.print()}>Imprimir ou salvar em PDF</button>
    </div>
  </div>
}

function Adjustment({ userId, records, record, onClose, refresh }: { userId: string; records: Registro[]; record?: Registro; onClose: () => void; refresh: () => void }) {
  const dialog = useDialog(onClose)
  const [original, setOriginal] = useState(record?.id ?? '')
  const [tipo, setTipo] = useState<Tipo>(record?.tipo_batida ?? 'ENTRADA')
  const [date, setDate] = useState(localInputValue(record ? new Date(record.data_hora_dispositivo) : undefined))
  const [reason, setReason] = useState('')
  const [attachment, setAttachment] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('')
    try {
      if (!navigator.onLine) throw new Error('Conecte-se para enviar a solicitação.')
      const id = crypto.randomUUID()
      let path: string | null = null
      if (attachment) {
        if (!['image/jpeg', 'image/png', 'application/pdf'].includes(attachment.type) || attachment.size > 5 * 1024 * 1024) throw new Error('O anexo deve ser JPEG, PNG ou PDF de até 5 MB.')
        path = `${userId}/ajustes/${id}`
        const { error } = await supabase.storage.from('evidencias').upload(path, attachment, { contentType: attachment.type })
        if (error) throw error
      }
      const { error } = await supabase.from('solicitacoes_ajuste').insert({
        id, usuario_id: userId, registro_original_id: original || null, tipo_batida: tipo,
        data_hora_solicitada: new Date(date).toISOString(), fuso_horario: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        justificativa: reason.trim(), anexo_path: path
      })
      if (error) throw error
      setMessage('Solicitação enviada para análise.')
      setReason(''); setAttachment(null)
      refresh()
    } catch (e) { setMessage(errorMessage(e)) } finally { setBusy(false) }
  }
  return <div ref={dialog} className="fixed inset-0 z-30 overflow-auto bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="adjust-title">
    <form onSubmit={submit} className="card mx-auto my-6 max-w-lg space-y-4">
      <div className="flex justify-between"><h2 className="text-xl font-bold" id="adjust-title">{record ? 'Editar ponto' : 'Solicitar ajuste'}</h2><button type="button" className="btn-secondary" onClick={onClose} aria-label="Fechar"><X size={18}/></button></div>
      {record && <p className="rounded-lg bg-slate-50 p-3 text-sm">Original: NSR {record.nsr} · {tipoLabel[record.tipo_batida]} · {formatDate(record.data_hora_dispositivo)}</p>}
      <label>{record ? 'Batida a corrigir' : 'Registro original (opcional)'}<select value={original} onChange={e => setOriginal(e.target.value)}><option value="">Inclusão de batida</option>{records.filter(r => r.status === 'VALIDO').map(r => <option key={r.id} value={r.id}>{r.nsr} · {tipoLabel[r.tipo_batida]} · {formatDate(r.data_hora_dispositivo)}</option>)}</select></label>
      <label>Tipo solicitado<select value={tipo} onChange={e => setTipo(e.target.value as Tipo)}>{tipos.map(t => <option key={t} value={t}>{tipoLabel[t]}</option>)}</select></label>
      <label>Data e hora solicitadas<input required type="datetime-local" value={date} onChange={e => setDate(e.target.value)}/></label>
      <label>Motivo da alteração (mínimo 10 caracteres)<textarea required minLength={10} value={reason} onChange={e => setReason(e.target.value)}/></label>
      <label>Anexo opcional (JPEG, PNG ou PDF; até 5 MB)<input type="file" accept="image/jpeg,image/png,application/pdf" onChange={e => setAttachment(e.target.files?.[0] ?? null)}/></label>
      <p className="text-sm text-slate-600">A alteração será analisada pelo administrador; a batida original é preservada na auditoria.</p>
      {message && <p role="status" className="text-sm">{message}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Enviando...' : record ? 'Enviar alteração' : 'Enviar solicitação'}</button>
    </form>
  </div>
}

export default function Employee({ profile }: { profile: SessionProfile }) {
  const [now, setNow] = useState(new Date())
  const [month, setMonth] = useState(currentMonth())
  const [records, setRecords] = useState<Registro[]>([])
  const [requests, setRequests] = useState<Ajuste[]>([])
  const [pending, setPending] = useState<Pendente[]>([])
  const [capture, setCapture] = useState(false)
  const [adjust, setAdjust] = useState(false)
  const [editing, setEditing] = useState<Registro | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [message, setMessage] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const refresh = useCallback(async () => {
    try {
      setPending(await pendingFor(profile.id))
      if (!navigator.onLine) return
      const [start, end] = monthBounds(month)
      const [data, adjustments] = await Promise.all([
        collectPages<Registro>((from, to) => supabase.from('registros_ponto').select('*').eq('usuario_id', profile.id)
          .gte('data_hora_dispositivo', start).lt('data_hora_dispositivo', end).order('data_hora_dispositivo', { ascending: false }).order('id').range(from, to)),
        collectPages<Ajuste>((from, to) => supabase.from('solicitacoes_ajuste').select('*').eq('usuario_id', profile.id).order('criado_em', { ascending: false }).order('id').range(from, to))
      ])
      setRecords(data); setRequests(adjustments)
    } catch (e) { setMessage(errorMessage(e)) }
  }, [profile.id, month])
  const sync = useCallback(async () => {
    if (!navigator.onLine) { await refresh(); return }
    try {
      const done = await syncPending(profile.id)
      if (done.length) setMessage(`${done.length} batida(s) sincronizada(s).`)
    } catch (e) { setMessage(`Não foi possível sincronizar: ${errorMessage(e)}`) }
    await refresh()
  }, [profile.id, refresh])
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer) }, [])
  useEffect(() => { void sync() }, [sync])
  useEffect(() => {
    const update = () => { setOnline(navigator.onLine); if (navigator.onLine) void sync() }
    window.addEventListener('online', update); window.addEventListener('offline', update)
    const channel = supabase.channel(`employee-${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'registros_ponto', filter: `usuario_id=eq.${profile.id}` }, () => void refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'solicitacoes_ajuste', filter: `usuario_id=eq.${profile.id}` }, () => void refresh()).subscribe()
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); void supabase.removeChannel(channel) }
  }, [profile.id, refresh, sync])
  const summary = monthlySummary(records, month, new Date(), profile.criado_em)
  const daily = summary.dias
  const minutes = summary.totalMinutos
  const days = daily.length
  const journey = profile.jornada_diaria_minutos || 480
  const balance = minutes - days * journey
  return <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
    <div><p className="text-slate-600">Olá, {profile.nome_completo}</p><h1 className="text-2xl font-bold">Meu ponto</h1></div>
    {!online && <p role="status" className="rounded-lg bg-amber-100 p-3 text-amber-950">Sem conexão. Novas batidas serão salvas neste dispositivo e sincronizadas ao retornar.</p>}
    {message && <p role="status" className="rounded-lg bg-sky-50 p-3 text-sky-900">{message}</p>}
    <section className="grid gap-4 md:grid-cols-3">
      <div className="card md:col-span-2"><p className="text-sm text-slate-600">{now.toLocaleDateString('pt-BR', { dateStyle: 'full' })}</p><p className="my-3 text-4xl font-bold tabular-nums">{now.toLocaleTimeString('pt-BR')}</p><p className="mb-5 text-sm">Status: <strong>{month === currentMonth() ? dailyStatus([...records, ...pending.map(item => ({ ...item.registro, status: 'VALIDO' as const }))]) : 'selecione o mês atual'}</strong></p><button className="btn" onClick={() => setCapture(true)}><Camera size={18}/> Registrar ponto</button></div>
      <div className="card"><h2 className="font-bold">Sincronização</h2><p className="my-3 text-3xl font-bold">{pending.length}</p><p className="text-sm text-slate-600">batida(s) aguardando envio</p><button className="btn-secondary mt-4" onClick={() => void sync()} disabled={!online}><RefreshCw size={16}/> Sincronizar agora</button></div>
    </section>
    <section className="card"><div className="flex flex-wrap items-end justify-between gap-4"><div><h2 className="flex items-center gap-2 text-lg font-bold"><CalendarDays size={20}/> Histórico mensal</h2><p className="mt-1 text-sm text-slate-600">Total geral do mês: {formatMinutes(minutes)} · Faltas: {summary.faltas} · Saldo estimado: {balance < 0 ? '−' : '+'}{formatMinutes(Math.abs(balance))}</p><p className="text-xs text-slate-500">Falta = dia útil (seg–sex, exceto feriado nacional) desde o início do funcionário até hoje sem batida válida; almoço 11:30–13:30 descontado automaticamente.</p></div><div className="flex flex-wrap gap-2"><label>Mês<input type="month" value={month} onChange={e => setMonth(e.target.value || currentMonth())}/></label><button className="btn-secondary self-end" onClick={() => setAdjust(true)}>Solicitar ajuste</button></div></div>
      <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="p-2">NSR</th><th className="p-2">Tipo</th><th className="p-2">Data/hora</th><th className="p-2">Status</th><th className="p-2">Ações</th></tr></thead><tbody>{records.map(r => <tr key={r.id} className="border-b"><td className="p-2">{r.nsr}</td><td className="p-2">{tipoLabel[r.tipo_batida]}</td><td className="p-2">{formatDate(r.data_hora_dispositivo)}</td><td className="p-2">{r.status}</td><td className="p-2"><div className="flex flex-wrap gap-3">{r.status === 'VALIDO' && <button className="text-sky-700 underline" onClick={() => setEditing(r)}>Editar</button>}<button className="text-sky-700 underline" onClick={() => setReceipt({ record: r, pending: false })}>Comprovante</button></div></td></tr>)}</tbody></table>{records.length === 0 && <p className="py-5 text-sm text-slate-600">Nenhuma batida carregada neste mês.</p>}</div>
      {pending.length > 0 && <div className="mt-4"><h3 className="font-semibold">Batidas neste dispositivo aguardando envio</h3>{pending.map(item => <p key={item.registro.id} className="mt-2 text-sm">{tipoLabel[item.registro.tipo_batida]} · {formatDate(item.registro.data_hora_dispositivo)} · <button className="text-sky-700 underline" onClick={() => setReceipt({ record: item.registro, pending: true })}>Comprovante provisório</button></p>)}</div>}
    </section>
    <section className="card">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Calculator size={20}/> Cálculo de horas</h2>
      <p className="mt-1 text-sm text-slate-600">Horas dia a dia e total geral do mês. Almoço das 11:30 às 13:30 é descontado automaticamente, sem desconto dobrado quando há batida de saída/volta do almoço. Batidas sem par não entram no total.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-600">Trabalhado no mês</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatMinutes(minutes)}</p></div>
        <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-600">Faltas no mês</p><p className="mt-1 text-2xl font-bold tabular-nums">{summary.faltas}</p>{summary.datasFaltas.length > 0 && <p className="text-xs text-slate-500">{summary.datasFaltas.map(d => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })).join(', ')}</p>}</div>
        <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-600">Previsto ({days} {days === 1 ? 'dia' : 'dias'} × {formatMinutes(journey)})</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatMinutes(days * journey)}</p></div>
        <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-600">Saldo estimado</p><p className={`mt-1 text-2xl font-bold tabular-nums ${balance < 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{balance < 0 ? '−' : '+'}{formatMinutes(Math.abs(balance))}</p></div>
      </div>
      <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="p-2">Data</th><th className="p-2">Batidas registradas</th><th className="p-2">Desconto almoço</th><th className="p-2">Horas do dia</th></tr></thead><tbody>{daily.map(day => <tr key={day.key} className="border-b"><td className="p-2 whitespace-nowrap">{new Date(`${day.key}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</td><td className="p-2"><div className="flex flex-wrap gap-2">{day.batidas.map(b => <span key={b.id} className="rounded-full bg-slate-100 px-2 py-1 text-xs">{tipoLabel[b.tipo]} {new Date(b.dataHora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>)}</div></td><td className="p-2 tabular-nums">{day.descontoAlmocoMinutos ? `−${formatMinutes(day.descontoAlmocoMinutos)}` : '—'}</td><td className="p-2 font-semibold tabular-nums">{formatMinutes(day.minutos)}</td></tr>)}</tbody></table>{daily.length === 0 && <p className="py-5 text-sm text-slate-600">Nenhuma batida válida neste mês para calcular.</p>}</div>
      <p className="mt-3 text-xs text-slate-500">Total geral soma as horas líquidas de cada dia. Faltas contam dias úteis sem batida válida até hoje; feriados e justificativas aprovadas devem ser conferidos pelo administrador.</p>
    </section>
    <section className="card"><h2 className="text-lg font-bold">Minhas solicitações</h2>{requests.length ? requests.map(a => <p key={a.id} className="border-b py-3 text-sm">{tipoLabel[a.tipo_batida]} · {formatDate(a.data_hora_solicitada)} · <strong>{a.status}</strong>{a.motivo_decisao && ` · Motivo: ${a.motivo_decisao}`}</p>) : <p className="mt-3 text-sm text-slate-600">Nenhuma solicitação carregada.</p>}</section>
    {capture && <Capture userId={profile.id} onClose={() => setCapture(false)} onSaved={(record, isPending, warning) => { setCapture(false); setReceipt({ record, pending: isPending, warning }); void refresh() }}/>}
    {adjust && <Adjustment userId={profile.id} records={records} onClose={() => setAdjust(false)} refresh={() => void refresh()}/>}
    {editing && <Adjustment userId={profile.id} records={records} record={editing} onClose={() => setEditing(null)} refresh={() => void refresh()}/>}
    {receipt && <ReceiptModal receipt={receipt} close={() => setReceipt(null)}/>}
  </main>
}
