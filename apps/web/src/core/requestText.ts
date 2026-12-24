export function shortText(value: string): string {
  if (typeof value !== 'string' || value.trim().length > 240) throw new Error('Use up to 240 characters.')
  return value.trim()
}
