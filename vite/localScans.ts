import {homedir} from 'node:os'
import {join} from 'node:path'
import type {Plugin,PreviewServer,ViteDevServer} from 'vite'
import {scanHandler} from '../server/scans.ts'

export function localScans():Plugin {
  function mount(server:ViteDevServer|PreviewServer){
    server.middlewares.use('/api/scans',scanHandler({
      root:join(server.config.root,'src','namib'),
      keyFile:join(homedir(),'Sadr3D-Private','Namib.sadrkey'),
    }))
  }
  return {name:'local-namib-scans',configureServer:mount,configurePreviewServer:mount}
}
