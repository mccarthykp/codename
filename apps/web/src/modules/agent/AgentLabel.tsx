// Round caps turn each zero-length stroke into a separate dot.
// Five rows keep the dots legible at the same cap height as the other tabs.
const letters = [
  '.##. .### ### #..# ###',
  '#..# #... #.. ##.# .#.',
  '#### #.## ### #.## .#.',
  '#..# #..# #.. #..# .#.',
  '#..# .##. ### #..# .#.',
].flatMap((row, y) => [...row].map((cell, x) =>
  cell === '#' ? `M${2 * x + 1} ${2 * y + 1}h0` : ''
)).join('')

export function AgentLabel() {
  return <span className="icon-label agent-label">
    <span className="sr-only">Agent</span>
    <svg aria-hidden="true" viewBox="0 0 44 10" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round">
      <path d={letters}/>
    </svg>
  </span>
}
