import { searchAlignments, type AlignmentQuery } from './alignmentSearch'

self.onmessage = ({ data }: MessageEvent<AlignmentQuery>) => {
  const result = searchAlignments(data, progress => self.postMessage({ progress }))
  self.postMessage({ progress: 1, ...result })
}
