import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig(({mode})=>{
  const env=loadEnv(mode,fileURLToPath(new URL('../../apps/api/',import.meta.url)),'');
  return {root:fileURLToPath(new URL('./examples/',import.meta.url)),base:'./',server:{host:'127.0.0.1',port:5181,proxy:{'/api':{target:process.env.AGENT_API_URL||env.AGENT_API_URL||'http://127.0.0.1:8000',headers:{Authorization:`Bearer ${process.env.API_TOKEN||env.API_TOKEN||''}`},configure(proxy){proxy.on('error',(_error,_request,response)=>{if(response.writeHead&&!response.headersSent){response.writeHead(503,{'Content-Type':'application/json'});response.end(JSON.stringify({error:{code:'BACKEND_UNAVAILABLE',message:'Agent 后端未启动。'}}));}});}}}},build:{target:'es2022',outDir:'../dist'}};
});
