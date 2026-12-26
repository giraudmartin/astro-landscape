// Reproduce the original dock shadows once in WebKit. The 64px transparent
// margin and the next 40px form each fixed corner of the nine-slice image.
import { webkit } from '@playwright/test'

const browser = await webkit.launch()
try {
  for (const radius of [14, 16, 18]) {
    const page = await browser.newPage({
      viewport: { width: 256, height: 256 },
      deviceScaleFactor: radius === 14 ? 3 : 2,
    })
    await page.setContent(`<style>
      body { margin: 64px }
      div {
        box-sizing: border-box;
        width: 128px;
        height: 128px;
        border: 1px solid transparent;
        border-radius: ${radius}px;
        box-shadow: 0 18px 40px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.05);
      }
    </style><div></div>`)
    await page.screenshot({
      path: `src/assets/timeline-shadow-${radius}.png`,
      omitBackground: true,
    })
    await page.close()
  }
} finally {
  await browser.close()
}
