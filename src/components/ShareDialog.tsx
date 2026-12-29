import { useEffect, useMemo, useState } from 'react'
import { t } from '../copy'
import { copyText } from '../lib/clipboard'
import { useFlash } from '../lib/hooks'
import { drawShareCard, type CardContent } from '../lib/shareCard'
import { Button } from './Button'
import { Dialog } from './Dialog'

/** Set for the claude.ai preview, whose frame blocks downloads and sharing. */
const FRAMED = import.meta.env.VITE_FRAMED === 'true'

export function ShareDialog({ card, text, onClose }: { card: CardContent; text: string; onClose: () => void }) {
  const [image, setImage] = useState<{ file: File; url: string } | 'failed' | null>(null)
  const [copied, flashCopied] = useFlash()
  const { heading, big, line, rows } = card

  useEffect(() => {
    let live = true
    let url = ''
    drawShareCard({ heading, big, line, rows })
      .then((blob) => {
        if (!live) return
        url = URL.createObjectURL(blob)
        setImage({ file: new File([blob], 'wrongionaire.png', { type: 'image/png' }), url })
      })
      .catch(() => live && setImage('failed'))
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [heading, big, line, rows])

  const ready = image !== null && image !== 'failed' ? image : null
  const link = FRAMED ? '' : location.origin + location.pathname
  const canShare = useMemo(() => !FRAMED && typeof navigator.share === 'function', [])

  const share = async () => {
    const files = ready && navigator.canShare?.({ files: [ready.file] }) ? { files: [ready.file] } : {}
    try {
      await navigator.share({ text, url: link, ...files })
    } catch (error) {
      if ((error as Error).name !== 'AbortError' && (await copyText(`${text} ${link}`))) flashCopied()
    }
  }

  return (
    <Dialog title={t.share.title} onClose={onClose}>
      <div className="aspect-[1200/630] overflow-hidden rounded-xl bg-night">
        {ready && <img src={ready.url} alt={`${heading}. ${big}. ${line}`} className="size-full animate-rise" />}
        {image === 'failed' && <p className="p-6 text-haze">{t.share.failed}</p>}
      </div>
      <p className="mt-4 whitespace-pre-line text-haze">{text}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {canShare && <Button icon="share" onClick={share}>{t.share.native}</Button>}
        <Button look={canShare ? 'outline' : 'gold'} icon={copied ? 'check' : 'copy'} onClick={async () => (await copyText(`${text} ${link}`.trim())) && flashCopied()}>
          {copied ? t.share.copied : t.share.copy}
        </Button>
        {!FRAMED && ready && (
          <a href={ready.url} download="wrongionaire.png" className="inline-flex min-h-11 items-center rounded-xl border border-gold/60 px-5 font-bold text-gold-light hover:bg-velvet">{t.share.download}</a>
        )}
      </div>
      {FRAMED && <p className="mt-3 text-sm text-haze">{t.share.hold}</p>}
    </Dialog>
  )
}
