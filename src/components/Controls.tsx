import { useEffect, useState } from 'react'
import { t } from '../copy'
import { sound, useSoundEnabled } from '../lib/sound'
import { IconButton } from './Button'

export function SoundToggle() {
  const on = useSoundEnabled()
  return <IconButton icon={on ? 'sound' : 'mute'} label={on ? t.controls.soundOff : t.controls.soundOn} onClick={sound.toggle} />
}

export function FullscreenToggle() {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const update = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  // iPhones have no fullscreen for pages, so there is nothing to offer them.
  if (!document.fullscreenEnabled) return null
  const toggle = () => void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})
  return <IconButton icon={full ? 'shrink' : 'expand'} label={full ? t.controls.exitFullscreen : t.controls.fullscreen} onClick={toggle} />
}
