export async function requestUpdates(email: string, signal: AbortSignal) {
  const endpoint = import.meta.env.VITE_UPDATES_ENDPOINT?.trim()
  if (!endpoint) return 'demo'

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email}),
    credentials: 'omit',
    signal,
  })
  if (!response.ok) throw new Error('Signup failed')
  return 'sent'
}
