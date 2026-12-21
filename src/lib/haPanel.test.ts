import { describe, expect, it, vi } from 'vitest'
import { isScanRoute, replaceHaRoute, routeFromMessage, subscribeHaPanelRoute } from './haPanel'
import type { HaPanelHost } from './haPanel'

function fakeHost({ framed = true } = {}) {
  const listeners: ((e: MessageEvent) => void)[] = []
  const parent = { postMessage: vi.fn() }
  const host: HaPanelHost = {
    parent: null,
    addEventListener: (_t, l) => { listeners.push(l) },
    removeEventListener: (_t, l) => { listeners.splice(listeners.indexOf(l), 1) },
  }
  host.parent = framed ? parent : (host as unknown as HaPanelHost['parent'])
  const send = (data: unknown, source: unknown = parent) =>
    listeners.forEach(l => l({ data, source } as MessageEvent))
  return { host, parent, send, listeners }
}

const props = (path: string) => ({
  type: 'home-assistant/properties', narrow: true, route: { prefix: '/abc_tabulate', path },
})

describe('routeFromMessage', () => {
  it('reads the route from a properties message', () => {
    expect(routeFromMessage(props('/scan'))).toEqual({ prefix: '/abc_tabulate', path: '/scan' })
  })
  it('ignores other messages and malformed routes', () => {
    expect(routeFromMessage({ type: 'something-else', route: { prefix: '', path: '' } })).toBeNull()
    expect(routeFromMessage({ type: 'home-assistant/properties' })).toBeNull()
    expect(routeFromMessage({ type: 'home-assistant/properties', route: { path: 1 } })).toBeNull()
    expect(routeFromMessage('hello')).toBeNull()
    expect(routeFromMessage(null)).toBeNull()
  })
})

describe('isScanRoute', () => {
  it('matches /scan with or without a trailing slash', () => {
    expect(isScanRoute({ prefix: '/x', path: '/scan' })).toBe(true)
    expect(isScanRoute({ prefix: '/x', path: '/scan/' })).toBe(true)
  })
  it('does not match other paths', () => {
    expect(isScanRoute({ prefix: '/x', path: '' })).toBe(false)
    expect(isScanRoute({ prefix: '/x', path: '/' })).toBe(false)
    expect(isScanRoute({ prefix: '/x', path: '/scanner' })).toBe(false)
  })
})

describe('subscribeHaPanelRoute', () => {
  it('subscribes to the parent and reports each route it sends', () => {
    const { host, parent, send } = fakeHost()
    const onRoute = vi.fn()
    subscribeHaPanelRoute(onRoute, host)
    expect(parent.postMessage).toHaveBeenCalledWith({ type: 'home-assistant/subscribe-properties' }, '*')

    send(props(''))
    send(props('/scan'))
    expect(onRoute.mock.calls.map(c => c[0].path)).toEqual(['', '/scan'])
  })

  it('ignores messages that do not come from the parent', () => {
    const { host, send } = fakeHost()
    const onRoute = vi.fn()
    subscribeHaPanelRoute(onRoute, host)
    send(props('/scan'), {})
    expect(onRoute).not.toHaveBeenCalled()
  })

  it('stops listening and unsubscribes when cleaned up', () => {
    const { host, parent, send, listeners } = fakeHost()
    const onRoute = vi.fn()
    const stop = subscribeHaPanelRoute(onRoute, host)
    stop()
    expect(listeners).toHaveLength(0)
    expect(parent.postMessage).toHaveBeenLastCalledWith({ type: 'home-assistant/unsubscribe-properties' }, '*')
    send(props('/scan'))
    expect(onRoute).not.toHaveBeenCalled()
  })

  it('does nothing when not inside an iframe', () => {
    const { host, listeners } = fakeHost({ framed: false })
    subscribeHaPanelRoute(vi.fn(), host)
    expect(listeners).toHaveLength(0)
  })
})

describe('replaceHaRoute', () => {
  it('asks the parent to navigate without a history entry', () => {
    const { host, parent } = fakeHost()
    replaceHaRoute('/abc_tabulate', host)
    expect(parent.postMessage).toHaveBeenCalledWith(
      { type: 'home-assistant/navigate', path: '/abc_tabulate', options: { replace: true } }, '*',
    )
  })
  it('does nothing when not inside an iframe', () => {
    const { host, parent } = fakeHost({ framed: false })
    replaceHaRoute('/abc_tabulate', host)
    expect(parent.postMessage).not.toHaveBeenCalled()
  })
})
