export const demoUserKey = 'forgeworks.session.user.v1'

// Demo convenience only. A customer workspace will own its own sign-in.
export function enterDemo() {
  sessionStorage.setItem(demoUserKey, 'admin')
  window.location.assign('./dashboard.html')
}

export function leaveDemo() {
  try { sessionStorage.removeItem(demoUserKey) } catch { /* Storage can be disabled. */ }
  window.location.replace('./')
}
