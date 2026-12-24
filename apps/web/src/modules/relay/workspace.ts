// The host pins the expected workspace for this document. This is a consistency
// check and a local storage namespace. Only the server can authenticate a member.
function expectedWorkspace(): string | undefined {
  const fixed = import.meta.env.VITE_RELAY_WORKSPACE
  if (import.meta.env.VITE_RELAY_HOSTED !== 'true') return fixed || undefined
  const meta = document.head.querySelectorAll<HTMLMetaElement>('meta[name="codename-relay-workspace"]')
  const id = meta[0]?.content
  if (meta.length !== 1 || !id || (fixed && id !== fixed)) {
    throw new Error('Missing or conflicting workspace configuration.')
  }
  return id
}

export const workspace = expectedWorkspace()
