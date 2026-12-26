import {createServer} from 'node:http'
import {once} from 'node:events'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {scanHandler} from '../server/scans.ts'
import {fetchScan} from '../src/scanSession.ts'
import {scanParts} from '../src/sadr3d.ts'
import assert from 'node:assert/strict'

// Standalone local smoke test with the same origin and prefix stripping as Caddy.
const origin='https://sphere.sadr3d.com'
const keyFile=process.env.SADR_KEY_FILE??join(homedir(),'Sadr3D-Private/Namib.sadrkey')
const server=createServer(scanHandler({root:'src/namib',keyFile,origin}))
server.listen(0,'127.0.0.1')
await once(server,'listening')
const native=globalThis.fetch
const base='http://127.0.0.1:'+server.address().port
globalThis.fetch=(path,init)=>native(base+path.slice('/api/scans'.length),{...init,headers:{...init.headers,origin,'sec-fetch-site':'same-origin'}})
try{
  for(let i=1;i<=6;i++){
    const id='namib0'+i
    const mesh=await fetchScan(id)
    assert(mesh)
    console.log(id,scanParts(mesh).index.length/3,'triangles')
  }
  assert.equal((await native(base+'/namib06',{method:'POST',headers:{origin:'https://example.com','content-type':'application/octet-stream'}})).status,403)
}finally{
  globalThis.fetch=native
  server.close()
}
