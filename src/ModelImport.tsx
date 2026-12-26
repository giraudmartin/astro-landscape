import {useEffect,useRef,useState} from 'react'
import * as T from 'three'
import {useT} from './i18n'
import {limits,objectPrompt,saveModel,type LocalModel} from './localModels'
import {ImportError,parseModel,releaseModel} from './glbImport'

type Preview=Awaited<ReturnType<typeof parseModel>> & {file:File}

function ModelPreview({model,onThumb}:{model:Preview;onThumb:(url:string)=>void}){
  const host=useRef<HTMLDivElement>(null)
  const t=useT()
  useEffect(()=>{
    const {size,root}=model
    const holder=host.current!
    const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
    const canvas=renderer.domElement
    holder.append(canvas)
    const scene=new T.Scene()
    const pivot=new T.Group()
    pivot.add(root)
    pivot.position.y=-size.y/2
    const key=new T.DirectionalLight(0xfff4e3,2.4)
    key.position.set(-4,6,3)
    scene.add(pivot,key,new T.HemisphereLight(0xf4f8ff,0xd9cdb8,2))
    const r=size.length()*.54
    const camera=new T.OrthographicCamera(-r,r,r,-r,.01,30)
    camera.position.set(0,2,7)
    camera.lookAt(0,0,0)
    // Fit the model in a unit sphere independently of its real dimensions.
    scene.scale.setScalar(1/r)
    function draw(width:number,height:number){
      renderer.setSize(width,height,false)
      camera.left=-width/height
      camera.right=width/height
      camera.top=1
      camera.bottom=-1
      camera.updateProjectionMatrix()
      renderer.render(scene,camera)
    }
    pivot.rotation.y=-.55
    draw(160,160)
    onThumb(canvas.toDataURL('image/webp',.86))
    const render=()=>{if(holder.clientHeight)draw(Math.round(320*holder.clientWidth/holder.clientHeight),320)}
    const observer=new ResizeObserver(render)
    observer.observe(holder)
    render()
    const rotate=(angle:number)=>{pivot.rotation.y+=angle;render()}
    let lastX=0
    canvas.onpointerdown=e=>{lastX=e.clientX;canvas.setPointerCapture(e.pointerId)}
    canvas.onpointermove=e=>{
      if(canvas.hasPointerCapture(e.pointerId)){rotate((e.clientX-lastX)*.017);lastX=e.clientX}
    }
    canvas.onkeydown=e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault()
        e.stopPropagation()
        rotate(e.key==='ArrowLeft'?-.3:.3)
      }
    }
    canvas.tabIndex=0
    canvas.setAttribute('aria-label',t('imports.orbit'))
    return ()=>{
      observer.disconnect()
      pivot.remove(root)
      canvas.remove()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  },[model,onThumb,t])
  return <div className="fg-preview" ref={host}><span>{t('imports.orbit')}</span></div>
}

function Prompt(){
  const t=useT()
  const [subject,setSubject]=useState('')
  const [dimensions,setDimensions]=useState('')
  const [status,setStatus]=useState('')
  const result=useRef<HTMLTextAreaElement>(null)
  const prompt=subject.trim()?objectPrompt(subject,dimensions):''
  async function copy(){
    try{await navigator.clipboard.writeText(prompt);setStatus(t('imports.copied'))}
    catch{result.current?.select();setStatus(t('imports.manual'))}
  }
  return <details className="fg-prompt" onInput={()=>setStatus('')}>
    <summary>{t('imports.prompt')}</summary>
    <p>{t('imports.instructions')}</p>
    <label>{t('imports.subject')}
      <textarea rows={3} maxLength={1500} placeholder={t('imports.example')} value={subject} onChange={e=>setSubject(e.target.value)}/>
    </label>
    <label>{t('imports.dimensions')}
      <input maxLength={100} placeholder="3 × 2 × 1.5 m" value={dimensions} onChange={e=>setDimensions(e.target.value)}/>
    </label>
    {prompt&&<textarea ref={result} readOnly aria-label={t('imports.result')} rows={4} value={prompt}/>}
    <div className="fg-import-actions">
      <button disabled={!prompt} onClick={copy}>{t('imports.copy')}</button>
      <a href="https://www.meshy.ai/" target="_blank" rel="noopener noreferrer">Meshy ↗</a>
    </div>
    {status&&<p role="status">{status}</p>}
  </details>
}

export default function ModelImport({saved}:{saved:(model:LocalModel)=>void}){
  const t=useT()
  const [model,setModel]=useState<Preview|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [name,setName]=useState('')
  const [height,setHeight]=useState('')
  const [drag,setDrag]=useState(false)
  const [thumb,setThumb]=useState('')
  const run=useRef(0)
  useEffect(()=>()=>{run.current++},[])
  useEffect(()=>()=>{if(model)releaseModel(model.root)},[model])
  async function inspect(file?:File){
    if(!file||busy)return
    const ticket=++run.current
    setBusy(true)
    setError('')
    try{
      if(!/\.glb$/i.test(file.name))throw new ImportError('format')
      const parsed=await parseModel(file)
      if(run.current!==ticket){releaseModel(parsed.root);return}
      setName(file.name.slice(0,-4).replaceAll('_',' ').slice(0,64))
      setHeight(String(+parsed.size.y.toFixed(3)))
      setModel({...parsed,file})
    }catch(e){setError(t('imports.'+(e instanceof ImportError?e.code:'format'),limits))}
    finally{setBusy(false)}
  }
  async function save(){
    if(!model||busy||!name.trim()||!thumb)return
    setBusy(true)
    setError('')
    try{
      const meta:LocalModel={id:`local:${crypto.randomUUID()}`,name:name.trim(),height:Number(height),
        thumbnail:thumb,luminous:model.luminous}
      await saveModel(meta,model.file)
      saved(meta)
    }catch{setError(t('imports.storage'));setBusy(false)}
  }
  return <div className="fg-import-body">
    {model?<>
      <ModelPreview model={model} onThumb={setThumb}/>
      <p>{model.size.toArray().map(n=>(n*(Number(height)||model.size.y)/model.size.y).toFixed(2)).join(' × ')} m · {model.triangles.toLocaleString()} triangles</p>
      {model.resize&&<p>{t('imports.optimized')}</p>}
      <form onSubmit={e=>{e.preventDefault();void save()}}>
        <label>{t('imports.name')}<input maxLength={64} required value={name} onChange={e=>setName(e.target.value)}/></label>
        <label>{t('imports.height')}<input type="number" step="any" min=".001" max="1000" required value={height} onChange={e=>setHeight(e.target.value)}/></label>
        <div className="fg-import-actions">
          <button type="button" disabled={busy} onClick={()=>{setModel(null);setThumb('');setError('')}}>{t('imports.change')}</button>
          <button type="submit" className="fg-done" disabled={busy||!name.trim()||!thumb}>{t('imports.save')}</button>
        </div>
      </form>
    </>:<>
      <label className={'fg-drop'+(drag?' dragging':'')}
        onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)}
        onDrop={e=>{e.preventDefault();setDrag(false);void inspect(e.dataTransfer.files[0])}}>
        <input type="file" accept=".glb,model/gltf-binary" disabled={busy} onChange={e=>{void inspect(e.target.files?.[0]);e.target.value=''}}/>
        <svg width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 16V3m-6 6 6-6 6 6M4 15v5h16v-5"/>
        </svg>
        <b>{busy?t('imports.loading'):t('imports.choose')}</b>
        <span>{t('imports.drop',limits)}</span>
      </label>
      <p>{t('imports.requirements',limits)}</p>
    </>}
    {error&&<p role="alert">{error}</p>}
    <p>{t('imports.private')}</p>
    {!model&&<Prompt/>}
  </div>
}
