import { t } from '../copy'
import { Icon } from './Icon'

export const GuiltyBadge = ({ crime }: { crime: string }) => (
  <span className="mt-0.5 flex w-fit items-start gap-1 rounded-lg bg-miss/15 px-2 py-0.5 text-left text-sm font-semibold text-miss" data-badge>
    <Icon name="gavel" className="mt-0.5 size-4" />
    <span><span className="sr-only">{t.party.guilty}: </span>{crime}</span>
  </span>
)
