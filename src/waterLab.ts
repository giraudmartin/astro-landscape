import * as T from 'three'
export function waterLab(host: HTMLElement, invalidate: () => void) {
  const panel = document.createElement('details')
  panel.open = true
  panel.id = 'water-lab'
  panel.style.cssText = 'position:absolute;z-index:90;top:15%;left:10px;width:min(254px,80vw);max-height:66%;overflow:auto;background:#081621ec;color:white;font:13px/1.6 system-ui;border-radius:12px;padding:10px;pointer-events:auto'
  panel.innerHTML = `<summary style="cursor:pointer">Eau · étude locale</summary>
    <select aria-label="Variante"><option>A · Original</option><option>B · Fresnel</option><option>C · Ciel dynamique</option><option>D · Miroir</option><option selected>Auto</option></select>
    <button>Avant / après</button>
    ${['Vent m/s','Cap °','Rugosité %','Reflet %'].map((s,i)=>`<label style="display:flex;justify-content:space-between">${s}<input style="width:95px" type="range" max="${[20,360,100,150][i]}" value="${[3,110,35,85][i]}"><output style="width:25px"></output></label>`).join('')}
    <label>Résolution D <select><option selected>25%</option><option>50%</option><option>100%</option></select></label><br>
    <label>Type d’eau <select><option>Auto</option><option>Lac</option><option>Baie</option><option>Mer ouverte</option><option>Rivière</option></select></label><br>
    <label><input type="checkbox">Contours</label> <label><input type="checkbox">Masque brut</label>
    <label style="display:flex;justify-content:space-between">Sable mouillé %<input style="width:95px" type="range" min="0" max="100" value="0"><output style="width:25px"></output></label>
    <div></div><div class="water-mode" style="color:#9edff4"></div><small></small><br><a style="color:#9edff4" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · VersaTiles`
  host.append(panel)
  for(const name of ['pointerdown','wheel','dblclick','click']) panel.addEventListener(name,e=>e.stopPropagation())
  const [mode,quality,type] = panel.querySelectorAll('select')
  const [wind,angle,rough,intensity,line,mask,wet] = panel.querySelectorAll('input')
  wet.value=String(T.MathUtils.clamp(Number(new URLSearchParams(location.search).get('wet'))||0,0,100))
  const status = panel.querySelector('div')!
  const label = panel.querySelector('.water-mode')!
  let last=4
  panel.querySelector('button')!.onclick=()=>{
    if(mode.selectedIndex) {last=mode.selectedIndex;mode.selectedIndex=0}
    else mode.selectedIndex=last
    invalidate()
  }
  const refresh=()=>{
    panel.querySelectorAll('output').forEach((o,i)=>o.value=panel.querySelectorAll<HTMLInputElement>('input[type=range]')[i].value)
    invalidate()
  }
  panel.oninput=refresh
  refresh()

  let frames=0, since=performance.now()
  return {
    read(now: number, textures: number) {
      frames++
      if(now-since>700){
        panel.querySelector('small')!.textContent=Math.round(1000*frames/(now-since))+' i/s · '+textures+' textures'
        since=now;frames=0
      }
      return {variant:mode.selectedIndex, typeIndex:type.selectedIndex, quality:25*2**quality.selectedIndex,
        wet:+wet.value, wind:+wind.value, direction:+angle.value, roughness:+rough.value,
        reflection:+intensity.value, lines:line.checked, raw:mask.checked}
    },
    status, label, dispose:()=>panel.remove(),
  }
}
