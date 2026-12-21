/**
 * Talking to the Home Assistant panel that hosts Tabulate in an iframe.
 *
 * HA loads an add-on panel at its ingress URL, so a link such as
 * `/<addon>/scan` never reaches Tabulate's own address. HA does pass the rest
 * of its route over postMessage: once the iframe sends
 * `home-assistant/subscribe-properties`, HA replies with
 * `home-assistant/properties` (including `route: { prefix, path }`) and sends
 * it again whenever the route changes, without reloading the iframe.
 * `home-assistant/navigate` asks HA to change its own URL.
 */

export interface HaRoute {
  prefix: string
  path: string
}

/** The subset of `window` used here, so the logic can be tested without a browser. */
export interface HaPanelHost {
  parent: { postMessage(message: unknown, targetOrigin: string): void } | null
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

/** The route from a `home-assistant/properties` message, or null for anything else. */
export function routeFromMessage(data: unknown): HaRoute | null {
  if (typeof data !== 'object' || data === null) return null
  const msg = data as { type?: unknown; route?: unknown }
  if (msg.type !== 'home-assistant/properties') return null
  const route = msg.route as { prefix?: unknown; path?: unknown } | undefined
  if (!route || typeof route.prefix !== 'string' || typeof route.path !== 'string') return null
  return { prefix: route.prefix, path: route.path }
}

/** True when the panel route is the `/scan` launch link (trailing slash allowed). */
export function isScanRoute(route: HaRoute): boolean {
  return route.path.replace(/\/+$/, '') === '/scan'
}

/**
 * Follow the HA panel route. Calls `onRoute` with every route HA sends and
 * returns a function that stops following it. Does nothing outside an iframe.
 */
export function subscribeHaPanelRoute(
  onRoute: (route: HaRoute) => void,
  host: HaPanelHost = window as unknown as HaPanelHost,
): () => void {
  const parent = host.parent
  if (!parent || parent === (host as unknown)) return () => {}

  const listener = (event: MessageEvent) => {
    if (event.source !== (parent as unknown)) return
    const route = routeFromMessage(event.data)
    if (route) onRoute(route)
  }
  host.addEventListener('message', listener)
  parent.postMessage({ type: 'home-assistant/subscribe-properties' }, '*')
  return () => {
    host.removeEventListener('message', listener)
    parent.postMessage({ type: 'home-assistant/unsubscribe-properties' }, '*')
  }
}

/** Ask HA to show `path` without adding a history entry. */
export function replaceHaRoute(path: string, host: HaPanelHost = window as unknown as HaPanelHost): void {
  const parent = host.parent
  if (!parent || parent === (host as unknown)) return
  parent.postMessage({ type: 'home-assistant/navigate', path, options: { replace: true } }, '*')
}
