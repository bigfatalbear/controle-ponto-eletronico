// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InstallApp from './InstallApp'

let container: HTMLDivElement
let root: Root
let standalone = false

beforeEach(() => {
  standalone = false
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  window.matchMedia = vi.fn(() => ({
    matches: standalone, media: '(display-mode: standalone)', onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn()
  }))
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<InstallApp/>))
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})
describe('instalação do aplicativo', () => {
  it('exibe instruções quando o navegador não oferece instalação direta', () => {
    act(() => container.querySelector('button')!.click())
    expect(container.textContent).toContain('Adicionar à Tela de Início')
    expect(container.textContent).toContain('Android')
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Fechar instruções"]')!.click())
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })
  it('abre o instalador do navegador e oculta o botão após instalar', async () => {
    const prompt = vi.fn().mockResolvedValue(undefined)
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt, userChoice: Promise.resolve({ outcome: 'accepted' })
    })
    act(() => window.dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    await act(async () => { container.querySelector('button')!.click() })
    expect(prompt).toHaveBeenCalledOnce()
    act(() => window.dispatchEvent(new Event('appinstalled')))
    expect(container.textContent).not.toContain('Instale o app')
  })
  it('mostra instruções se o instalador falhar', async () => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: vi.fn().mockRejectedValue(new Error('falhou')), userChoice: Promise.resolve({ outcome: 'dismissed' })
    })
    act(() => window.dispatchEvent(event))
    await act(async () => { container.querySelector('button')!.click() })
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível')
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
  })
})
