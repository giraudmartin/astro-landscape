import { createContext, useContext, useState, type ReactNode } from 'react'

export type TimelineRange = {
  start: number
  end: number
  initialMinutes: number
  minMinutes: number
  move: (start: number, end: number) => void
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
