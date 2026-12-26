// Injected only by perf-safari.mjs on an isolated local preview port.
;(() => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const ready = async predicate => {
    const start = performance.now()
    while (!predicate()) {
      if (performance.now() - start > 45000) throw Error('Chargement incomplet après 45 secondes')
      await wait(100)
    }
  }
  const settings = {
    'onboarding-intro-seen-v1': 1, 'onboarding-tour-seen-v1': 1,
    'onboarding-immersive-tour-seen-v2': 1, 'onboarding-seeded-v1': 1,
    'phone-terrain-low-v1': 1,
    'settings.v1': { locale: 'fr', immersive: { terrainQualityChosen: true, terrainQuality: 'low' } },
    'onboarding-coach-v1': { seen: ['save','framings','viewfinder','modes','quality','sky','weather','pl','spots','marker'] },
  }
  for (const [k,v] of Object.entries(settings)) localStorage.setItem('astro-landscape.'+k, JSON.stringify(v))
  const show = message => {
    const dialog = document.createElement('dialog')
    const text = document.createElement('pre')
    text.textContent = message
    document.querySelectorAll('style[data-bench]').forEach(el => el.remove())
    dialog.append(text)
    document.body.append(dialog)
    dialog.showModal()
    return dialog
  }
  async function run() {
    await ready(() => window.__astroQaApp)
    window.__astroQaApp.enterImmersive({lat:45.921,lon:6.142,heightM:450,bearingDeg:155,
      pitchDeg:43,date:'2026-07-14',localHour:1,flatTerrain:true})
    await ready(() => window.__astroQaImmersive?.isTerrainReady())
    const app = window.__astroQaImmersive
    const perf = app.getPerf()
    const canvas = document.querySelector('.immersive__canvas canvas')
    const controls = document.documentElement.hasAttribute('data-composition-test')
    const dock = document.querySelector('.moon-timeline-dock')
    if (!controls && (!dock || !getComputedStyle(dock,'::before').borderImageSource.includes('timeline-shadow'))) {
      throw Error('Ouvrir dans Safari avec la barre temporelle dépliée.')
    }
    const result = { browser: navigator.userAgent, width: innerWidth, height: innerHeight,
      scale: devicePixelRatio, runs: [] }
    let interrupted = document.hidden
    document.addEventListener('visibilitychange', () => { interrupted = true })
    window.addEventListener('resize', () => { interrupted = true })
    const expected = perf.snapshot().pixelRatio
    perf.setPixelRatio(expected)
    await wait(3800)

    let phase='actif'
    let counts={}
    let probes=[]
    let tracking=false
    const pixel=new Uint8Array(4)
    const style=document.createElement('style')
    style.dataset.bench = ""
    if (controls) {
      document.head.append(style)
      const gl=canvas.getContext('webgl2')
      const probeGL=Object.fromEntries(['readPixels','fenceSync','flush','clientWaitSync','deleteSync'].map(k=>[k,gl[k].bind(gl)]))
      for (const method of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','clear','blitFramebuffer','invalidateFramebuffer','texStorage2D','texSubImage2D','clientWaitSync','readPixels','finish','flush','fenceSync']) {
        const original=gl[method].bind(gl)
        gl[method]=function(...args){
          if ((phase==='figé'||phase==='figé sans interface')&&/^(clear|draw|blit|invalidate)/.test(method))return
          if (phase==='effacement seul'&&method.startsWith('draw'))return
          if(tracking) counts[method]=(counts[method]||0)+1
          const out=original(...args)
          if(tracking && method==='invalidateFramebuffer' && phase==='lecture 1 pixel'){
            const t=performance.now()
            probeGL.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
            probes.push({read:performance.now()-t,rgba:[...pixel]})
          }
          if(tracking && method==='invalidateFramebuffer' && phase==='barrière GPU'){
            const fence=probeGL.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
            if (fence) {
              const entry={start:performance.now()}
              probes.push(entry)
              probeGL.flush()
              setTimeout(()=>{
                entry.delay=performance.now()-entry.start
                const status=probeGL.clientWaitSync(fence,0,0)
                entry.ready=status===gl.CONDITION_SATISFIED||status===gl.ALREADY_SIGNALED
                entry.status=status
                probeGL.deleteSync(fence)
              },0)
            }
          }
          return out
        }
      }
    }
    const shadow = document.createElement('style')
    shadow.dataset.bench = ""
    shadow.textContent = '.moon-timeline-dock{box-shadow:0 18px 40px #0006,inset 0 1px #ffffff0d!important}.moon-timeline-dock::before{content:none!important}'
    const phases=['échauffement','témoin','effacement seul','figé','sans interface','figé sans interface','lecture 1 pixel','barrière GPU','retour']
    const ms = controls ? 3500 : 4000
    for (const version of (controls ? phases : ['avant','après','après','avant'])) {
      if (version === 'avant') document.head.append(shadow)
      else shadow.remove()
      if(controls){
        phase=version
        style.textContent=phase.includes('sans interface')?'body *{visibility:hidden!important}.immersive__canvas canvas{visibility:visible!important}':''
      }

      app.setLook(155,43)
      await wait(500)
      const bounds = canvas.getBoundingClientRect()
      const fire = (type,elapsed) => canvas.dispatchEvent(new PointerEvent(type,{
        pointerId:7,pointerType:'mouse',isPrimary:true,bubbles:true,
        clientX:bounds.left+bounds.width*.6-.14*elapsed,clientY:bounds.top+bounds.height*.52,
        buttons:type==='pointerup'?0:1,
      }))
      const before = perf.snapshot()
      if (before.pixelRatio !== expected || before.drawingBuffer.height !== Math.floor(bounds.height*expected)) throw Error('Résolution non atteinte. Vérifier la taille de la fenêtre et la mémoire graphique.')
      perf.drainSamples()
      counts={}
      probes=[]
      tracking=true
      const start = performance.now()
      fire('pointerdown',0)
      let elapsed = 0
      do {
        await new Promise(resolve => requestAnimationFrame(resolve))
        elapsed = performance.now()-start
        fire('pointermove',elapsed)
      } while (elapsed<ms)
      fire('pointerup',elapsed)
      tracking=false
      const samples = perf.drainSamples()
      if (document.querySelector('[data-sky-status=missing]')) throw Error('Textures manquantes. Reprendre le test.')
      const times = samples.renderAt
      const gaps = times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
      if (interrupted || document.hidden || !gaps.length || Math.abs(app.getLook().yaw-155)<1) {
        throw Error('Test interrompu. Recharger et garder Safari au premier plan sans changer la fenêtre.')
      }
      result.runs.push({version,ms,phase,counts,probes, fps:+(1000*times.length/elapsed).toFixed(1),
        p95:gaps[Math.floor(.95*(gaps.length-1))], max:gaps.at(-1), before, after:perf.snapshot(), elapsed, samples})
    }
    shadow.remove()
    style.remove()
    window.safariBenchResult = result
    const report = show(result.runs.map(r=>(r.phase==='actif'?r.version:r.phase)+' '+r.after.drawingBuffer.width+'×'+r.after.drawingBuffer.height+'   '+r.fps+' i/s   p95 '+r.p95.toFixed(1)+' ms').join('\n'))
    const link = document.createElement('a')
    link.textContent = 'Télécharger les mesures'
    link.download = 'sphere-safari.json'
    link.href = URL.createObjectURL(new Blob([JSON.stringify(result)],{type:'application/json'}))
    report.append(link)
  }
  window.addEventListener('load', () => run().catch(error => show(error.message)), {once:true})
})()
