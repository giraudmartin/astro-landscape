import { findAlignments, type AlignmentQuery } from './alignmentSearch'

self.onmessage = ({ data }: MessageEvent<AlignmentQuery>) => {
  const hits = findAlignments(data, progress => self.postMessage({ progress }))
  self.postMessage({ progress: 1, hits })
}
