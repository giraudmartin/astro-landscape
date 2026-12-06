import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initAnalytics } from './analytics/umami'
import { loadAppSettings, patchAppSettings } from './appSettings'
import { LocaleProvider } from './i18n'
import { installNetworkBytesMeter } from './networkBytesMeter'
import { startTileStoreMaintenance } from './tileStore'
import { tileStoreCapBytes } from './tileStoreBudget'

installNetworkBytesMeter()
startTileStoreMaintenance({ capBytes: tileStoreCapBytes() })
initAnalytics()

// Mark the shell as interactive so the static SEO fallback can hide (see index.html).
document.documentElement.classList.add('js-app')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider
      initialLocale={loadAppSettings().locale}
      onLocaleChange={(locale) => patchAppSettings({ locale })}
    >
      <App />
    </LocaleProvider>
  </StrictMode>,
)
