import test from 'node:test';
import assert from 'node:assert/strict';
import { readEvents, AgentClient } from '../src/AgentClient.js';
import fs from 'node:fs/promises';
test('SSE preserves split UTF-8 and reports terminal server status',async()=>{
  const bytes=new TextEncoder().encode('event: status\r\ndata: {"status":"RUNNING","stage":"工具执行"}\r\n\r\nevent: status\r\ndata: {"status":"SUCCEEDED"}\r\n\r\n');
  const stream=new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=3)c.enqueue(bytes.slice(i,i+3));c.close();}}),events=[];
  const last=await readEvents(stream,e=>events.push(e));assert.equal(last.status,'SUCCEEDED');assert.equal(events[0].stage,'工具执行');
});
test('interrupted stream is an error; world binding and backend failures remain visible',async()=>{
  await assert.rejects(readEvents(new ReadableStream({start(c){c.close();}}),()=>{}),/中断/);
  let body;const client=new AgentClient({fetcher:async(_url,options)=>{body=JSON.parse(options.body);return {ok:true,json:async()=>({run_id:'run-1'})};}});
  await client.start('chat-1','创建办公室','world-1','request-1');assert.equal(body.world_id,'world-1');assert.equal(body.request_id,'request-1');assert.equal(body.conversation_id,'chat-1');
  const offline=new AgentClient({fetcher:async()=>({ok:false,status:409,json:async()=>({error:{message:'世界离线'}})})});await assert.rejects(offline.tools('r'),/世界离线/);
});
test('chat package source and production bundle have no 3D dependencies or embedded secrets',async()=>{
  const pkg=JSON.parse(await fs.readFile(new URL('../package.json',import.meta.url)));assert.ok(!pkg.dependencies?.three&&!pkg.dependencies?.['@dimforge/rapier3d-compat']);
  for(const name of await fs.readdir(new URL('../src/',import.meta.url))){const source=await fs.readFile(new URL(`../src/${name}`,import.meta.url),'utf8');assert.doesNotMatch(source,/from ['"](?:three|@dimforge|.*tree-js)/);assert.doesNotMatch(source,/DASHSCOPE_API_KEY|API_TOKEN/);}
});
