const names = new Intl.Collator('en', { sensitivity: 'accent' })

export function compareNames(a: { name: string }, b: { name: string }) {
  return names.compare(a.name, b.name)
}
