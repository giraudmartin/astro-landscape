import { useLayoutEffect, useRef } from 'react'
import { useLocale } from './i18n'
import { pixelPitchUm, type npfLimits } from './npf'
import { normalizeTimelapsePlan, type TimelapsePlan } from './timelapse'
import { CameraPicker } from './CameraPicker'
import { cameraProfile } from './cameraProfiles'
import type { SensorFormat } from './lensFov'

export type NpfResult = ReturnType<typeof npfLimits>

export function CaptureInput({ label, value, min, max, prefix, onChange, step }: {
  step?: number
  label: string
  value: number
  min: number
  max: number
  prefix?: string
  onChange: (value: number) => void
}) {
  const field = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (field.current && document.activeElement !== field.current) field.current.value = String(value)
  }, [value])
  return (
    <label>
      <span className="vf-camera-pop__label">{label}</span>
      <span className="npf-input">
        {prefix}
        <input ref={field} type="number" inputMode="decimal" step={step ?? 'any'} min={min} max={max}
          defaultValue={value}
          onChange={({ currentTarget: input }) => {
            if (input.value && input.validity.valid) onChange(input.valueAsNumber)
          }}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
          onBlur={event => { event.currentTarget.value = String(value) }} />
      </span>
    </label>
  )
}

export function NpfInputs({ plan, crop, onChange, onFormat, sequence }: {
  plan: TimelapsePlan
  crop: number
  onChange: (plan: TimelapsePlan) => void
  onFormat: (format: SensorFormat) => void
  sequence: boolean
}) {
  const { t, locale } = useLocale()
  const pitch = pixelPitchUm(plan, crop).toLocaleString(locale, { maximumFractionDigits: 2 })
  return (
    <>
      <CameraPicker value={plan.cameraModel} choose={cameraModel => {
        const profile = cameraProfile(cameraModel)
        if (profile) onFormat(profile.format)
        onChange(normalizeTimelapsePlan({ ...plan, cameraModel }))
      }} />
      {plan.cameraModel && <small className="camera-specs">
        {plan.megapixels.toLocaleString(locale)} MP · ≈ {pitch} µm
      </small>}
      {(!plan.cameraModel || sequence) && <div className="npf-inputs">
        {!plan.cameraModel && <label>
          <span className="vf-camera-pop__label">{t('viewfinder.tlapse.mp')}</span>
          <span className="npf-input">
            <input key={plan.megapixels} type="number" inputMode="decimal" step="any"
              min={1} max={500} defaultValue={plan.megapixels}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
              onBlur={({ currentTarget: input }) => {
                if (!input.value || !input.validity.valid) input.value = String(plan.megapixels)
                else if (input.valueAsNumber !== plan.megapixels)
                  onChange(normalizeTimelapsePlan({ ...plan, megapixels: input.valueAsNumber }))
              }} />
            <small>≈ {pitch} µm</small>
          </span>
        </label>}
        {sequence && <>
          <CaptureInput label={t('viewfinder.tlapse.aperture')} prefix="f/" min={0.5} max={64}
            value={plan.aperture} onChange={aperture => onChange({ ...plan, aperture })} />
          <label>
            <span className="vf-camera-pop__label">ISO</span>
            <span className="npf-input">
              <input key={plan.iso} type="number" inputMode="numeric" min={25} max={409600} step={1}
                defaultValue={plan.iso} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                onBlur={({ currentTarget: input }) => {
                  if (!input.validity.valid || !input.value) input.value = String(plan.iso)
                  else if (input.valueAsNumber !== plan.iso) onChange({ ...plan, iso: input.valueAsNumber })
                }} />
            </span>
          </label>
        </>}
      </div>}
    </>
  )
}

export function useNpfText(result: NpfResult) {
  const { t, locale } = useLocale()
  if (!result) return null
  const format = (seconds: number) => seconds.toLocaleString(locale, { maximumFractionDigits: 2 })
  const limits = t('viewfinder.tlapse.limits', {
    strict: format(result.strict), standard: format(result.standard),
  })
  const status = result.level === 'strict' ? t('viewfinder.tlapse.strict')
    : result.level === 'standard' ? t('viewfinder.tlapse.standard') : t('viewfinder.tlapse.over')
  return { limits, status, level: result.level }
}
