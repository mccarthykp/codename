import {expect, test as base} from '@playwright/test'

// The public forms must never send data, even when testing an existing build
// with endpoints configured. Hosted model tests register their exact API
// methods on the page. Everything else must be a local, static resource.
export const test = base.extend({
  serviceWorkers:'block',
  context: async ({context,baseURL},run) => {
    const {origin,pathname} = new URL(baseURL!)
    const staticPages = new Set([pathname,pathname + 'index.html',pathname + 'dashboard.html',pathname + 'mark.svg'])
    const unexpected:string[] = []
    await context.route('**/*',route => {
      const request = route.request()
      const url = new URL(request.url())
      const asset = staticPages.has(url.pathname) || url.pathname.startsWith(pathname + 'assets/')
      if (url.origin === origin && request.method() === 'GET' && !url.search && asset) return route.continue()
      unexpected.push(request.method() + ' ' + (url.origin === origin ? url.pathname : url.origin))
      return route.abort('blockedbyclient')
    })
    await context.routeWebSocket('**/*',socket => {
      unexpected.push('WebSocket ' + new URL(socket.url()).origin)
      return socket.close()
    })
    await run(context)
    // A caught request error still fails the test.
    expect(unexpected,'Unexpected network traffic in a demo build').toEqual([])
  },
})
