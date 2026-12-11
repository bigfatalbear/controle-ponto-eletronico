import { useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'
import { distanciaMetros, errorMessage, hashRegistro, LOCAL_ENTRADA_PADRAO, locaisPermitidos, supabase, type LocalPermitido } from './lib'
import { enqueue, syncPending } from './offline'
import { tipoLabel, tipos, type Pendente, type Registro, type Tipo } from './types'
import { useDialog } from './useDialog'

interface Props {
  userId: string
  onClose: () => void
  onSaved: (receipt: Registro | Pendente['registro'], pending: boolean, warning?: string) => void
}

export default function Capture({ userId, onClose, onSaved }: Props) {
  const dialog = useDialog(onClose)
  const [tipo, setTipo] = useState<Tipo>('ENTRADA')
  const [position, setPosition] = useState<GeolocationPosition | null>(null)
  const [locals, setLocals] = useState<LocalPermitido[]>([LOCAL_ENTRADA_PADRAO])
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const closed = useRef(false)
  const localEntrada = tipo === 'ENTRADA' ? locals.find(item => item.tipo_batida === 'ENTRADA') : undefined
  const distancia = position && localEntrada ? distanciaMetros(position.coords.latitude, position.coords.longitude, localEntrada.latitude, localEntrada.longitude) : null
  const foraDoLocal = Boolean(localEntrada && (distancia === null || distancia > localEntrada.raio_metros))
  useEffect(() => {
    closed.current = false
    let active = true
    void locaisPermitidos().then(list => { if (active) setLocals(list) })
    return () => { active = false; closed.current = true; stream.current?.getTracks().forEach(track => track.stop()) }
  }, [])
  async function start() {
    setBusy(true); setError('')
    try {
      if (!navigator.geolocation || !navigator.mediaDevices?.getUserMedia) throw new Error('Câmera ou localização indisponível. Use HTTPS e um navegador compatível.')
      const gps = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }))
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      if (closed.current) { media.getTracks().forEach(track => track.stop()); return }
      stream.current = media
      setPosition(gps); setReady(true)
      if (video.current) { video.current.srcObject = media; await video.current.play() }
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  async function capture() {
    if (!video.current || !position || !video.current.videoWidth) { setError('Aguarde a câmera ficar pronta.'); return }
    if (foraDoLocal && localEntrada) {
      setError(`A entrada só pode ser registrada em ${localEntrada.descricao}. Você está a ${Math.round(distancia ?? 0)} m do local (limite: ${localEntrada.raio_metros} m).`)
      return
    }
    setBusy(true); setError('')
    try {
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 640 / video.current.videoWidth, 480 / video.current.videoHeight)
      canvas.width = Math.round(video.current.videoWidth * scale); canvas.height = Math.round(video.current.videoHeight * scale)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Não foi possível processar a foto.')
      context.drawImage(video.current, 0, 0, canvas.width, canvas.height)
      const foto = canvas.toDataURL('image/jpeg', 0.75)
      const id = crypto.randomUUID()
      let ip: string | null = null
      let warning = ''
      if (navigator.onLine) {
        const result = await supabase.functions.invoke('meu-ip')
        if (result.error) warning = 'Não foi possível obter o IP público.'
        else ip = typeof result.data?.ip === 'string' ? result.data.ip : null
      }
      const record: Pendente['registro'] = {
        id, usuario_id: userId, tipo_batida: tipo, data_hora_dispositivo: new Date().toISOString(),
        fuso_horario: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        latitude: position.coords.latitude, longitude: position.coords.longitude,
        precisao_gps_metros: position.coords.accuracy, endereco_aproximado: null,
        foto_selfie_url: `${userId}/${id}.jpg`, ip_publico: ip, user_agent: navigator.userAgent,
        origem_conexao: navigator.onLine ? 'ONLINE' : 'OFFLINE_SINCRONIZADO', hash_integridade: ''
      }
      record.hash_integridade = await hashRegistro(record)
      await enqueue({ registro: record, foto })
      if (navigator.onLine) {
        try {
          const synced = await syncPending(userId)
          const receipt = synced.find(item => item.id === id)
          if (receipt) { onSaved(receipt, false, warning); return }
        } catch (e) {
          record.origem_conexao = 'OFFLINE_SINCRONIZADO'
          await enqueue({ registro: record, foto })
          onSaved(record, true, `A sincronização falhou: ${errorMessage(e)}`); return
        }
      }
      onSaved(record, true, warning)
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return <div ref={dialog} className="fixed inset-0 z-30 overflow-auto bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="capture-title">
    <div className="card mx-auto my-6 max-w-lg space-y-4">
      <div className="flex items-center justify-between"><h2 id="capture-title" className="text-xl font-bold">Registrar ponto</h2><button className="btn-secondary" onClick={onClose} aria-label="Fechar captura"><X size={18}/></button></div>
      <label>Tipo de batida<select value={tipo} onChange={e => setTipo(e.target.value as Tipo)}>{tipos.map(t => <option key={t} value={t}>{tipoLabel[t]}</option>)}</select></label>
      {localEntrada && <p role="status" className={`text-sm ${foraDoLocal ? 'text-red-700' : 'text-emerald-700'}`}>{foraDoLocal
        ? `Entrada permitida somente em ${localEntrada.descricao} (até ${localEntrada.raio_metros} m). ${distancia !== null ? `Você está a ${Math.round(distancia)} m.` : 'Aguardando localização.'}`
        : `Dentro do local permitido: ${localEntrada.descricao} (${Math.round(distancia ?? 0)} m).`}</p>}
      <p className="text-sm text-slate-600">Sua localização e selfie serão usadas como evidências. Permita o acesso quando solicitado.</p>
      <video ref={video} className={`w-full rounded-xl bg-slate-900 ${ready ? '' : 'hidden'}`} playsInline muted aria-label="Prévia da câmera frontal"/>
      {position && <p className="text-sm">GPS obtido: precisão aproximada de {Math.round(position.coords.accuracy)} m.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!ready ? <button className="btn w-full" onClick={() => void start()} disabled={busy}><Camera size={18}/> {busy ? 'Solicitando permissões...' : 'Ativar câmera e localização'}</button>
        : <button className="btn w-full" onClick={() => void capture()} disabled={busy || foraDoLocal}><Camera size={18}/> {busy ? 'Salvando...' : 'Capturar e registrar'}</button>}
    </div>
  </div>
}
