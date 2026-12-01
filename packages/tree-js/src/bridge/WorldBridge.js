/** No model keys in the browser: the existing Vite proxy adds backend auth. */
export class WorldBridge {
  constructor(world,{base='/api/v1/worlds',socketFactory=url=>new WebSocket(url),fetcher=globalThis.fetch.bind(globalThis)}={}) {
    this.world=world;this.base=base;this.socketFactory=socketFactory;this.fetcher=fetcher;this.connected=false;this.sessionId=null;this.socket=null;
    this.unsubscribe=world.events.subscribe(event=>{if(event.type==='command:executed'&&this.connected)this.sendSnapshot();});
  }
  async connect(){
    this.disconnect();const id=this.world.state.worldId;
    const response=await this.fetcher(`${this.base}/${encodeURIComponent(id)}/ticket`,{method:'POST'}),data=await response.json();
    if(!response.ok)throw new Error(data.error?.message||'无法获取世界连接票据');
    const url=new URL(`${this.base}/${encodeURIComponent(id)}/connect`,location.href);url.protocol=url.protocol==='https:'?'wss:':'ws:';url.searchParams.set('ticket',data.ticket);
    const socket=this.socketFactory(url.href);this.socket=socket;
    socket.onmessage=async event=>{
      try {
        const packet=JSON.parse(event.data);
        if(packet.type==='session'){this.sessionId=packet.sessionId;this.send({type:'ready',snapshot:this.world.serialization.snapshot()});}
        if(packet.type==='connected'){this.connected=true;this.world.events.emit('bridge:connected',{sessionId:this.sessionId});}
        if(packet.type==='command'){
          if(packet.sessionId!==this.sessionId||packet.worldId!==id)throw new Error('世界会话不匹配');
          let result;
          try{result=await this.world.commands.execute({...packet,source:'backend'});}catch(error){result={ok:false,worldId:id,commandId:packet.commandId,revision:this.world.state.revision,error:{code:error.code||'EXECUTION_FAILED',message:error.message}};}
          this.send({type:'result',commandId:packet.commandId,result,...(result.ok?{snapshot:this.world.serialization.snapshot()}: {})});
        }
      }catch(error){this.world.events.emit('bridge:error',{message:error.message});}
    };
    socket.onclose=event=>{if(this.socket!==socket)return;this.connected=false;this.world.events.emit('bridge:disconnected',{code:event.code,reason:event.reason||'连接已断开；后端不会返回未执行的成功结果'});};
    socket.onerror=()=>this.world.events.emit('bridge:error',{message:'无法连接世界 WebSocket'});
    this.timer=setInterval(()=>{if(this.connected)this.sendSnapshot();},2500);
  }
  send(data){if(this.socket?.readyState===1)this.socket.send(JSON.stringify({...data,sessionId:this.sessionId}));}
  sendSnapshot(){this.send({type:'snapshot',snapshot:this.world.serialization.snapshot()});}
  disconnect(){clearInterval(this.timer);if(this.socket){this.socket.close();this.socket=null;}this.connected=false;}
  dispose(){this.disconnect();this.unsubscribe();}
}
