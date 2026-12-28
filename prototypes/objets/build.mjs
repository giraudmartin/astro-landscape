import {build} from 'esbuild'
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const read = file => readFileSync(file, 'utf8')
const tokens = read('../../src/App.css').match(/:root\s*\{[^}]+\}/)[0]
const models = [
  ['observateur','Bras vers le ciel','Pointing skyward'],
  ['arbre-mort','Arbre mort','Dead tree'],
  ['cactus','Cactus géant','Giant cactus'],
  ['cairn','Cairn','Cairn'],
  ['van','Van vintage','Vintage van'],
  ['expedition','4×4 expédition','Expedition 4×4'],
  ['chapelle','Chapelle','Chapel'],
  ['eolienne','Éolienne','Wind turbine'],
  ['banc','Banc en bois','Wooden bench'],
  ['panneau','Panneau','Trail sign'],
  ['croix','Croix de sommet','Summit cross'],
  ['refuge','Refuge','Mountain hut'],
  ['bivouac','Bivouac','Tent'],
  ['sapin','Sapin','Fir'],
  ['granite','Granite','Granite']
].map(([id,fr,en])=>({id,fr,en,data:readFileSync('models/'+id+'.glb').toString('base64')}))
const bundle = await build({absWorkingDir:process.cwd(),entryPoints:['studio.js'], bundle:true,loader:{'.jpg':'dataurl'},minify:true,write:false,define:{MODELS:JSON.stringify(models)}})
mkdirSync('../../artifacts/objets',{recursive:true})
writeFileSync('../../artifacts/objets/index.html',read('studio.html').replace('/* tokens */',tokens).replace('/* bundle */',()=>bundle.outputFiles[0].text))
