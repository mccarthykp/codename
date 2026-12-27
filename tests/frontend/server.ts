import { HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

export const server = setupServer()
const pending = new Set<(response: Response) => void>()

// Vitest runs onTestFinished after afterEach. Unblock unresolved handlers
// before the teardown waits for fetches, even if an assertion failed.
export function releasePendingRequests() {
  for (const resolve of pending) resolve(HttpResponse.error())
  pending.clear()
}

// Advance a request only when the test has observed the pending UI.
export function pendingRequest() {
  let receive!: (request: Request) => void
  let resolveReply!: (response: Response) => void
  const request = new Promise<Request>(resolve => { receive = resolve })
  const reply = new Promise<Response>(resolve => { resolveReply = resolve })
  pending.add(resolveReply)
  return {
    request,
    respond(response: Response) {
      pending.delete(resolveReply)
      resolveReply(response)
    },
    handle({request}: {request: Request}) {
      receive(request)
      return reply
    },
  }
}
