import { loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
/** Dev-server-only credentials; this module must never be imported by browser code. */
export function backendProxy(mode) {
  const env=loadEnv(mode,fileURLToPath(new URL('../../../apps/api/',import.meta.url)),'');
  return {'/api':{target:process.env.AGENT_API_URL||env.AGENT_API_URL||'http://127.0.0.1:8000',ws:true,headers:{Authorization:`Bearer ${process.env.API_TOKEN||env.API_TOKEN||''}`},configure(proxy){proxy.on('error',(_error,_request,response)=>{if(response.writeHead&&!response.headersSent){response.writeHead(503,{'Content-Type':'application/json'});response.end(JSON.stringify({error:{code:'BACKEND_UNAVAILABLE',message:'后端未启动；离线编辑仍可使用。'}}));}});}}};
}
