type LoaderProgressProps = {
  progress: number
  label: string
  active?: boolean
}

export function LoaderProgress({ progress, label, active = true }: LoaderProgressProps) {
  const percent = Math.round(progress * 100)
  return (
    <div
      className="immersive__loader-track"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div
        className={`immersive__loader-fill${active ? ' immersive__loader-fill--active' : ''}`}
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}
