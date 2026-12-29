import { t } from '../copy'

export interface CardContent {
  heading: string
  big: string
  line: string
  /** Instead of one result: a row for everybody, as [who, what]. */
  rows?: [string, string][]
}

const W = 1200
const HEIGHT = 630
const ROW = 74

/** Draws the branded results card and returns it as a PNG. */
export async function drawShareCard({ heading, big, line, rows }: CardContent): Promise<Blob> {
  const H = rows ? 400 + rows.length * ROW : HEIGHT
  await Promise.all([
    document.fonts.load('italic 800 90px "Bodoni Moda Variable"'),
    document.fonts.load('800 90px "Bodoni Moda Variable"'),
    document.fonts.load('600 30px "Hanken Grotesk Variable"'),
  ]).catch(() => {})

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d')
  if (!c) throw new Error('No canvas')

  const back = c.createRadialGradient(W / 2, 220, 40, W / 2, 260, 760)
  back.addColorStop(0, '#26307a')
  back.addColorStop(0.55, '#0c1130')
  back.addColorStop(1, '#060817')
  c.fillStyle = back
  c.fillRect(0, 0, W, H)

  // The two searchlights, crossing behind the result.
  for (const [from, to] of [[80, 1010], [W - 80, 190]] as const) {
    const beam = c.createLinearGradient(from, H, to, 0)
    beam.addColorStop(0, 'rgba(255,226,150,.42)')
    beam.addColorStop(1, 'rgba(255,214,120,0)')
    c.fillStyle = beam
    c.beginPath()
    c.moveTo(from - 14, H)
    c.lineTo(from + 14, H)
    c.lineTo(to + 170, 0)
    c.lineTo(to - 170, 0)
    c.fill()
  }

  c.strokeStyle = gold(c, 20, H - 20)
  c.lineWidth = 5
  c.beginPath()
  c.roundRect(22, 22, W - 44, H - 44, 26)
  c.stroke()

  c.textAlign = 'center'
  c.textBaseline = 'alphabetic'
  drawWordmark(c, 128)

  c.fillStyle = '#aeb6dc'
  text(c, heading, 248, 'normal 600', 38, '"Hanken Grotesk Variable", system-ui, sans-serif')
  if (rows) {
    rows.forEach(([who, what], i) => {
      const y = 340 + i * ROW
      c.fillStyle = '#f8f3e6'
      c.textAlign = 'right'
      text(c, who, y, 'normal 600', 40, '"Hanken Grotesk Variable", system-ui, sans-serif', W / 2 - 40, 430)
      c.fillStyle = gold(c, y - 40, y + 8)
      c.textAlign = 'left'
      text(c, what, y, 'normal 800', 48, '"Bodoni Moda Variable", Didot, serif', W / 2, 510)
    })
    c.textAlign = 'center'
  } else {
    c.fillStyle = gold(c, 290, 410)
    text(c, big, 392, 'normal 800', 128, '"Bodoni Moda Variable", Didot, serif')
    c.fillStyle = '#f8f3e6'
    text(c, line, 478, 'normal 600', 40, '"Hanken Grotesk Variable", system-ui, sans-serif')
  }
  c.fillStyle = '#f0c257'
  text(c, t.share.tagline, H - 64, 'normal 600', 27, '"Hanken Grotesk Variable", system-ui, sans-serif')

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Canvas export failed'))), 'image/png'),
  )
}

function gold(c: CanvasRenderingContext2D, top: number, bottom: number) {
  const g = c.createLinearGradient(0, top, 0, bottom)
  g.addColorStop(0, '#fff3c9')
  g.addColorStop(0.45, '#f3c861')
  g.addColorStop(0.65, '#b9802a')
  g.addColorStop(1, '#f4ce78')
  return g
}

/** Centred text that shrinks until it fits. */
function text(c: CanvasRenderingContext2D, value: string, y: number, style: string, size: number, family: string, x = W / 2, room = W - 160) {
  do c.font = `${style} ${size}px ${family}`
  while (c.measureText(value).width > room && (size -= 2) > 16)
  c.fillText(value, x, y)
}

function drawWordmark(c: CanvasRenderingContext2D, y: number) {
  const size = 78
  c.font = `italic 800 ${size}px "Bodoni Moda Variable", Didot, serif`
  const coin = size * 0.78
  const left = c.measureText('WR').width
  const total = left + coin + 8 + c.measureText('NGIONAIRE').width
  let x = (W - total) / 2
  c.textAlign = 'left'
  c.fillStyle = gold(c, y - size * 0.8, y + 8)
  c.fillText('WR', x, y)
  x += left + 4
  const cx = x + coin / 2
  const cy = y - size * 0.34
  c.beginPath()
  c.arc(cx, cy, coin / 2, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#0c1130'
  c.beginPath()
  c.arc(cx, cy, coin * 0.39, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = '#f0c257'
  c.lineWidth = coin * 0.13
  const r = coin * 0.2
  c.beginPath()
  c.moveTo(cx - r, cy - r)
  c.lineTo(cx + r, cy + r)
  c.moveTo(cx + r, cy - r)
  c.lineTo(cx - r, cy + r)
  c.stroke()
  c.fillStyle = gold(c, y - size * 0.8, y + 8)
  c.fillText('NGIONAIRE', x + coin + 4, y)
  c.textAlign = 'center'
}
