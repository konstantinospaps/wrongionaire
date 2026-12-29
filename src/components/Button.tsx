import type { ButtonHTMLAttributes } from 'react'
import { Icon, type IconName } from './Icon'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: 'gold' | 'outline' | 'quiet'
  size?: 'md' | 'lg'
  icon?: IconName
}

const looks = {
  gold: 'gold-fill text-night shadow-[0_0_32px_-6px_rgb(240_194_87/.7),inset_0_1px_0_#fff8] hover:brightness-110',
  outline: 'border border-gold/60 bg-stage/80 text-gold-light hover:border-gold hover:bg-velvet',
  quiet: 'text-haze hover:bg-velvet/70 hover:text-ivory',
}

export const Button = ({ look = 'gold', size = 'md', icon, className = '', children, ...rest }: Props) => (
  <button
    type="button"
    className={`inline-flex items-center justify-center gap-2 rounded-xl font-bold transition duration-150 active:scale-[.97] disabled:opacity-45 disabled:shadow-none disabled:brightness-75 ${size === 'lg' ? 'min-h-14 px-8 text-lg' : 'min-h-11 px-5'} ${looks[look]} ${className}`}
    {...rest}
  >
    {icon && <Icon name={icon} />}
    {children}
  </button>
)

export const IconButton = ({ icon, label, className = '', ...rest }: { icon: IconName; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" aria-label={label} title={label} className={`grid size-11 shrink-0 place-items-center rounded-xl text-haze transition hover:bg-velvet/80 hover:text-ivory active:scale-95 ${className}`} {...rest}>
    <Icon name={icon} />
  </button>
)
