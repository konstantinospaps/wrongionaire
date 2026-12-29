import type { ReactNode } from 'react'
import { t } from '../copy'
import { FullscreenToggle, SoundToggle } from './Controls'
import { Wordmark } from './Wordmark'

export const TopBar = ({ onHome, plain, children }: { onHome?: () => void; plain?: boolean; children?: ReactNode }) => (
  <header className="gutter mx-auto flex w-full max-w-6xl items-center justify-between gap-2 py-2">
    {plain ? <span /> : onHome ? (
      <button type="button" onClick={onHome} aria-label={t.controls.home} className="min-h-11 rounded-lg"><Wordmark className="text-xl max-[389px]:text-base max-[359px]:text-xs sm:text-2xl" /></button>
    ) : (
      <Wordmark className="text-xl max-[389px]:text-base max-[359px]:text-xs sm:text-2xl" />
    )}
    <div className="flex items-center">
      {children}
      <SoundToggle />
      <FullscreenToggle />
    </div>
  </header>
)
