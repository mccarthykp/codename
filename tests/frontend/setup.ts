import { cleanup } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { afterAll, afterEach, vi } from 'vitest'
import { releasePendingRequests, server } from './server'

// jsdom has no native modal layer. Playwright exercises focus and dismissal.
HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }

// Reject unexpected traffic, including assets. A fetch rejection alone would
// let the component's own error handling turn a missing handler into a pass.
const failures: Error[] = []
server.events.on('unhandledException', ({error}) => failures.push(error))
server.listen({
  onUnhandledFrame({frame}) {
    const {request} = frame.data as {request?: Request}
    const detail = request ? request.method + ' ' + new URL(request.url).pathname : frame.protocol
    const error = new Error('Unexpected network request: ' + detail)
    failures.push(error)
    throw request ? HttpResponse.error() : error
  },
})

// A component may start a fetch without awaiting it. Keep MSW installed until
// those requests have reached the handlers or been cancelled during unmount.
const requests = vi.spyOn(globalThis, 'fetch')
afterEach(async () => {
  cleanup()
  releasePendingRequests()
  await Promise.allSettled(requests.mock.results.map(result => result.value))
  requests.mockClear()
  server.resetHandlers()
  localStorage.clear()
  sessionStorage.clear()
  if (failures.length) throw new AggregateError(failures.splice(0), 'MSW interception failed')
})

afterAll(() => {
  requests.mockRestore()
  server.close()
})
