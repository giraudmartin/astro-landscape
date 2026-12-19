import '../src/index.css'
import '../src/App.css'
import {createRoot} from 'react-dom/client'
import {LocaleProvider} from '../src/i18n'
import {ImmersiveView} from '../src/ImmersiveView'
localStorage.setItem('astro-landscape.settings.v1',JSON.stringify({locale:'fr',immersive:{orientation:'portrait',focalMm:35,timelapse:{poseS:20,intervalS:30},terrainQuality:'low',terrainQualityChosen:true, panorama:{enabled:true,columns:9,rows:2,overlapPercent:40}}}))
const noop=()=>{}
createRoot(document.querySelector('#root')).render(<LocaleProvider initialLocale="fr"><ImmersiveView lat={45.9813} lon={6.8878} groundElevationM={2352} bearingDeg={173} initialPitchDeg={70} skyUtcMs={Date.parse('2026-05-16T00:42:00Z')} date="2026-05-16" selectedCelestial={null} onSelectCelestial={noop} onExit={noop} onTripodPlaceRequest={noop} flatTerrain terrainQuality="low" alignment={{}} railWidthPx={360} onRailWidthChange={noop} initialView={{panoMode:true,strip:false,stripProjection:'mercator',focalMm:35}} /></LocaleProvider>)
