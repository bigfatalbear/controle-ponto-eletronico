import { useEffect, useState } from 'react'
import { Download, X } from 'lucide-react'
import { useDialog } from './useDialog'

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true)
}

function Instructions({ close }: { close: () => void }) {
  const dialog = useDialog(close)
  return <div ref={dialog} className="fixed inset-0 z-50 overflow-auto bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="install-title">
    <div className="card mx-auto my-6 max-w-lg space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="install-title" className="text-xl font-bold">Instale o app</h2>
        <button type="button" className="btn-secondary" onClick={close} aria-label="Fechar instruções"><X size={18}/></button>
      </div>
      <p className="text-sm text-slate-700">Abra este site no navegador do seu aparelho e siga as instruções:</p>
      <ul className="list-disc space-y-3 pl-5 text-sm text-slate-700">
        <li><strong>iPhone ou iPad:</strong> no Safari, toque em Compartilhar e depois em <strong>Adicionar à Tela de Início</strong>.</li>
        <li><strong>Android:</strong> no Chrome, abra o menu de três pontos e toque em <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
        <li><strong>Computador:</strong> no Chrome ou Edge, use a opção de instalar na barra de endereço ou no menu do navegador.</li>
      </ul>
      <p className="text-sm text-slate-600">As opções podem variar conforme o navegador e o aparelho.</p>
      <button type="button" className="btn" onClick={close}>Entendi</button>
    </div>
  </div>
}

export default function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(isInstalled)
  const [instructions, setInstructions] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault()
      setPrompt(event as InstallPromptEvent)
    }
    const finish = () => { setInstalled(true); setPrompt(null); setInstructions(false) }
    const display = window.matchMedia('(display-mode: standalone)')
    const updateDisplay = () => setInstalled(isInstalled())
    window.addEventListener('beforeinstallprompt', capture)
    window.addEventListener('appinstalled', finish)
    display.addEventListener('change', updateDisplay)
    return () => {
      window.removeEventListener('beforeinstallprompt', capture)
      window.removeEventListener('appinstalled', finish)
      display.removeEventListener('change', updateDisplay)
    }
  }, [])

  async function install() {
    setError('')
    if (!prompt) { setInstructions(true); return }
    setPrompt(null)
    try {
      await prompt.prompt()
      await prompt.userChoice
    } catch {
      setError('Não foi possível abrir a instalação. Use as instruções abaixo.')
      setInstructions(true)
    }
  }

  if (installed) return null
  return <>
    <div className="bg-sky-700 px-4 py-3 text-center text-white">
      <button type="button" onClick={() => void install()} className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 font-bold text-sky-900 shadow-sm hover:bg-sky-50">
        <Download size={20} aria-hidden="true"/> Instale o app
      </button>
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
    </div>
    {instructions && <Instructions close={() => setInstructions(false)}/>}
  </>
}
