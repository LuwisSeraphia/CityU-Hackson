/** Test authority: the same WorldManager/Rapier used by the browser, no renderer. */
import { WorldManager } from '../packages/tree-js/src/engine/WorldManager.js';
const base=process.env.WORLD_API_URL||'http://127.0.0.1:8000',worldId=process.env.WORLD_TEST_ID||'mcp-test';
const world=await WorldManager.create({worldId});
const response=await fetch(`${base}/api/v1/worlds/${worldId}/ticket`,{method:'POST',headers:{Authorization:`Bearer ${process.env.API_TOKEN}`}});if(!response.ok)throw new Error('World ticket failed');
const {ticket}=await response.json(),url=new URL(`${base}/api/v1/worlds/${worldId}/connect`);url.protocol='ws:';url.searchParams.set('ticket',ticket);
const socket=new WebSocket(url);let sid;
const send=data=>socket.send(JSON.stringify({...data,sessionId:sid}));
socket.onmessage=async({data})=>{const packet=JSON.parse(data);if(packet.type==='session'){sid=packet.sessionId;send({type:'ready',snapshot:world.serialization.snapshot()});}if(packet.type==='connected')process.stdout.write('WORLD_READY\n');if(packet.type==='command'){let result;try{result=await world.commands.execute(packet);}catch(e){result={ok:false,worldId,commandId:packet.commandId,revision:world.state.revision,error:{code:e.code||'FAILED',message:e.message}};}send({type:'result',commandId:packet.commandId,result,...(result.ok?{snapshot:world.serialization.snapshot()}: {})});}};
socket.onerror=()=>{process.stderr.write('World socket failed\n');process.exit(1);};
const timer=setInterval(()=>world.update(1/60),1000/60);
socket.onclose=()=>{clearInterval(timer);world.dispose();};
process.on('SIGTERM',()=>{socket.close();clearInterval(timer);world.dispose();process.exit();});
