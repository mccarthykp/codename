// Keep the adaptive SVG as the fallback. Give the browser a distinct transparent
// PNG for each system theme, even when the page uses a saved theme override.
const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
if (icon) {
  const mark = new Image()
  mark.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(mark, 0, 0, canvas.width, canvas.height)
    context.globalCompositeOperation = 'source-in'

    const dark = matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      context.fillStyle = dark.matches ? '#fff' : '#000'
      context.fillRect(0, 0, canvas.width, canvas.height)
      icon.type = 'image/png'
      icon.href = canvas.toDataURL()
    }
    update()
    dark.addEventListener('change', update)
  }
  mark.src = icon.href
}
