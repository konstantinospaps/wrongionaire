export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    // Older browsers, and pages not served over HTTPS.
    const box = document.createElement('textarea')
    box.value = value
    box.style.cssText = 'position:fixed;opacity:0'
    const host = document.querySelector('dialog[open]') ?? document.body
    host.append(box)
    box.select()
    const copied = document.execCommand('copy')
    box.remove()
    return copied
  }
}
