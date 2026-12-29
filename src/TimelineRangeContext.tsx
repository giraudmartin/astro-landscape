import { createContext, useContext, useState, type ReactNode } from 'react'

export type TimelineRange = {
  equatorialStart?: { yaw: number, pitch: number, roll: number }
  start: number
  end: number
  initialMinutes: number
  minMinutes: number
  scrub?: (utc: number) => void
  setTime?: (utc: number) => void
  move: (start: number, end: number, edge: 'start' | 'end') => void
}

const Range = createContext<TimelineRange | null>(null)
const Publish = createContext<(range: TimelineRange | null) => void>(() => {})
export const useTimelineRange = () => useContext(Range)
export const usePublishRange = () => useContext(Publish)

export function TimelineRangeProvider({ children }: { children: ReactNode }) {
  const [range, setRange] = useState<TimelineRange | null>(null)
  return <Publish.Provider value={setRange}>
    <Range.Provider value={range}>{children}</Range.Provider>
  </Publish.Provider>
}
