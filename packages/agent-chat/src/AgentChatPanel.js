import { AgentClient } from './AgentClient.js';
export class AgentChatPanel {
  constructor(root,{worldId='planet-local',client=new AgentClient(),subscribeEvents=null}={}) {
    this.root=root;this.worldId=worldId;this.client=client;this.messages=[];this.busy=false;this.disposed=false;
    this.key=`hackson-agent-chat:${worldId}`;
    try{const saved=JSON.parse(localStorage.getItem(this.key)||'{}');this.conversationId=saved.conversationId;this.messages=saved.messages||[];this.pending=saved.pending;}catch{/* Optional local cache. */}
    root.classList.add('agent-chat');
    root.innerHTML=`<header class="ac-head"><div><span class="ac-eyebrow">AGENT WORKSPACE</span><h2>和星球一起思考</h2></div><button type="button" class="ac-collapse" aria-label="折叠 Agent 面板">−</button></header><div class="ac-body"><p class="ac-state" role="status">连接现有 Agent 后端 · 世界工具等待真实回执</p><div class="ac-messages" aria-live="polite"></div><details class="ac-tools" open><summary>世界工具调用记录</summary><div class="ac-tool-log"></div></details><details><summary>世界事件</summary><div class="ac-events"></div></details><form class="ac-form"><textarea aria-label="给 Agent 的世界指令" placeholder="在北部建一间办公室，再放一座图书馆…" maxlength="12000" rows="3"></textarea><div class="ac-form-actions"><button type="button" class="ac-new">新对话</button><button type="button" class="ac-resume">恢复运行</button><button type="button" class="ac-cancel">取消</button><button type="submit">发送 ↗</button></div></form><p class="ac-note">状态实时推送，回答完成后显示。未连接模型时会明确报错；左侧编辑器可离线使用。</p></div>`;
    root.querySelector('.ac-collapse').onclick=()=>root.classList.toggle('collapsed');
    root.querySelector('form').onsubmit=event=>{event.preventDefault();this.send();};
    root.querySelector('.ac-new').onclick=()=>{if(this.busy)return;this.conversationId=null;this.pending=null;this.messages=[];this.save();this.render();};
    root.querySelector('.ac-resume').onclick=()=>{if(this.pending&&!this.busy)this.watch(this.pending);};
    root.querySelector('.ac-cancel').onclick=()=>{if(this.runId)this.client.cancel(this.runId).catch(error=>this.status(error.message));};
    this.unsubscribe=subscribeEvents?.(event=>this.event(event));this.render();
  }
  status(text){if(!this.disposed)this.root.querySelector('.ac-state').textContent=text;}
  save(){try{localStorage.setItem(this.key,JSON.stringify({conversationId:this.conversationId,messages:this.messages,pending:this.pending}));}catch{this.status('本地对话缓存不可用，后端历史仍可保留');}}
  render(){const box=this.root.querySelector('.ac-messages');box.replaceChildren();if(!this.messages.length){const p=document.createElement('p');p.className='ac-empty';p.textContent='说出目标，让 Agent 调用工具。你也可以先在左侧手动创造世界。';box.append(p);}
    for(const message of this.messages){const article=document.createElement('article');article.className=`ac-message ${message.role}`;const label=document.createElement('small');label.textContent=message.role==='user'?'你':'Agent';const text=document.createElement('p');text.textContent=message.content;article.append(label,text);box.append(article);}box.scrollTop=box.scrollHeight;
    this.root.querySelector('.ac-resume').disabled=!this.pending||this.busy;this.root.querySelector('.ac-cancel').disabled=!this.busy;
  }
  async send(){if(this.busy)return;const field=this.root.querySelector('textarea'),text=field.value.trim();if(!text)return;
    this.messages.push({role:'user',content:text});field.value='';this.busy=true;this.render();this.status('正在连接后端…');
    try{if(!this.conversationId)this.conversationId=(await this.client.create()).id;const run=await this.client.start(this.conversationId,text,this.worldId);this.pending=run.run_id;this.save();await this.watch(this.pending);}
    catch(error){this.status(error.message);this.busy=false;this.save();this.render();}
  }
  async watch(id){this.busy=true;this.runId=id;this.abort=new AbortController();this.render();
    try{const result=await this.client.watch(id,async status=>{this.status(`运行 ${status.status} · ${status.active_tool||status.stage||'等待'}`);try{this.renderTools((await this.client.tools(id)).items);}catch{/* Backend may not yet have a tool row. */}},this.abort.signal);
      const history=await this.client.history(this.conversationId);this.messages=(history.messages||[]).map(m=>({role:m.role,content:m.text??m.content}));this.pending=null;this.status(result.status==='SUCCEEDED'?'回答完成，工具结果来自实际世界实例。':`运行结束：${result.error?.message||result.status}`);
    }catch(error){if(!this.disposed)this.status(error.message);}finally{this.busy=false;this.runId=null;if(!this.disposed){this.save();this.render();}}
  }
  renderTools(items){const root=this.root.querySelector('.ac-tool-log');root.replaceChildren();for(const item of items){const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent=`${item.input?.name||item.name} · ${item.status}`;pre.textContent=JSON.stringify({input:item.input,result:item.output,elapsed:item.elapsed},null,2);details.append(summary,pre);root.append(details);}}
  event(event){const root=this.root.querySelector('.ac-events'),p=document.createElement('p');p.textContent=`${event.type} ${event.name||event.entityId||event.message||''}`;root.prepend(p);while(root.children.length>30)root.lastChild.remove();}
  dispose(){this.disposed=true;this.abort?.abort();this.unsubscribe?.();}
}
