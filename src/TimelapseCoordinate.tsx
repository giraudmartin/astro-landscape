import { useEffect, useState } from 'react'

export function Coordinate({ label, value, altitude, change }: {
  label: string
  value: number
  altitude?: boolean
  change: (value: number) => void
}) {
  const [draft, setDraft] = useState(value.toFixed(2))
  useEffect(() => setDraft(value.toFixed(2)), [value])
  return (
    <label>
      <small>{label}</small>
      <input type="number" step="0.01" min={altitude ? -85 : 0} max={altitude ? 85 : 360}
        value={draft} onChange={event => setDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
        onBlur={event => {
          const n = event.target.valueAsNumber
          const next = !Number.isFinite(n) ? value : altitude
            ? Math.max(-85, Math.min(85, n)) : ((n % 360) + 360) % 360
          const rounded = Number(next.toFixed(2)) % 360
          setDraft(rounded.toFixed(2))
          if (rounded !== Number(value.toFixed(2))) change(rounded)
        }} />
    </label>
  )
}
