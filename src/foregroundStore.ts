import {requestRender} from './renderInvalidation'
import {placement,type ModelId,type Placement} from './foreground'

type State={
  items:Placement[]
  panel:'more'|'library'|'import'|null
  pending:ModelId|null
  selected:string|null
  error:'ground'|'failed'|null
  sizes:Partial<Record<ModelId,number[]>>
}
const closed={panel:null,pending:null,selected:null,error:null}
export class ForegroundStore {
  readonly plans=new Map<ModelId,string>()
  private state:State={items:[],sizes:{},...closed}
  private listeners=new Set<()=>void>()
  read=()=>this.state
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify)
    return ()=>{this.listeners.delete(notify)}
  }
  update=(patch:Partial<State>)=>{
    this.state={...this.state,...patch}
    this.listeners.forEach(fn=>fn())
    requestRender()
  }
  close=()=>this.update(closed)
  restore=(items:Placement[]=[])=>this.update({...closed,items})
  select=(selected:string)=>this.update({...closed,selected})
  edit=(id:string,patch:Partial<Placement>)=>{
    this.update({items:this.state.items.map(x=>x.id===id?{...x,...patch}:x)})
  }
  add=(point:{lat:number;lon:number})=>{
    if(!this.state.pending)return
    const item=placement(this.state.pending,point)
    const source=this.state.items.find(x=>x.id===this.state.selected)
    const next=source?{...source,id:item.id,lat:item.lat,lon:item.lon}:item
    this.update({...closed,items:[...this.state.items,next],selected:item.id})
  }
  remove=(id:string)=>this.update({...closed,items:this.state.items.filter(x=>x.id!==id)})
}
