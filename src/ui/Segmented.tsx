import type { OcticonName } from './Icon'
import { Icon } from './Icon'

/** One choice of a few, the app's segmented control over native radios: arrows move, Tab leaves. */
export function Segmented<T extends string>({ name, label, options, value, small = false, onChange }: {
  name: string; label: string; options: { value: T; name: string; icon?: OcticonName; tone?: string }[]; value: T
  /** Low enough for a panel's title line. */
  small?: boolean
  onChange(v: T): void
}) {
  return (
    <span className={small ? 'st-seg small' : 'st-seg'} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className={o.tone ? `seg ${o.tone}` : 'seg'}>
          <input type="radio" className="vh" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
          {o.icon && <Icon name={o.icon} />}{o.name}
        </label>
      ))}
    </span>
  )
}
