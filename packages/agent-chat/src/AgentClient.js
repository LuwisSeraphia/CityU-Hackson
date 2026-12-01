export async function readEvents(stream,onEvent) {
  const reader=stream.getReader(),decoder=new TextDecoder();let buffer='';
  try{while(true){const {value,done}=await reader.read();buffer+=decoder.decode(value,{stream:!done});buffer=buffer.replace(/\r\n/g,'\n');let end;
    while((end=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,end);buffer=buffer.slice(end+2);const data=frame.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');if(!data)continue;const event=JSON.parse(data);await onEvent(event);if(['SUCCEEDED','FAILED','CANCELLED'].includes(event.status))return event;}
    if(done)throw new Error('状态流中断；请恢复同一个运行，避免重复提交');
  }}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export class AgentClient {
  constructor({base='/api/v1',fetcher=globalThis.fetch.bind(globalThis)}={}){this.base=base;this.fetcher=fetcher;}
  async request(path,options={}) {
    const response=await this.fetcher(this.base+path,{...options,headers:{...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});
    const data=await response.json();if(!response.ok)throw new Error(data.error?.message||`HTTP ${response.status}`);return data;
  }
  create(){return this.request('/conversations',{method:'POST',body:JSON.stringify({request_id:crypto.randomUUID()})});}
  history(id){return this.request(`/conversations/${encodeURIComponent(id)}`);}
  start(conversationId,text,worldId,requestId=crypto.randomUUID()){return this.request('/agent/runs',{method:'POST',body:JSON.stringify({conversation_id:conversationId,text,world_id:worldId,request_id:requestId,memory_policy_override:'skip'})});}
  tools(id){return this.request(`/worlds/runs/${encodeURIComponent(id)}/tools`);}
  cancel(id){return this.request(`/agent/runs/${encodeURIComponent(id)}/cancel`,{method:'POST'});}
  async watch(id,onEvent,signal){const response=await this.fetcher(`${this.base}/agent/runs/${encodeURIComponent(id)}/events`,{signal});if(!response.ok)throw new Error('后端状态流不可用');return readEvents(response.body,onEvent);}
}
