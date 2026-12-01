import { tools, validate } from './validation.js';
import { WorldError, uid } from '../engine/EventSystem.js';
export class CommandSystem {
  constructor(world){this.world=world;this.undoStack=[];this.redoStack=[];this.receipts=new Map();this.queue=Promise.resolve();}
  execute(command) {
    const run=()=>this.run(command);const result=this.queue.then(run,run);this.queue=result.catch(()=>{});return result;
  }
  async run(command) {
    const {name,args={},source='human',expectedRevision}=command,commandId=command.commandId||uid();
    const signature=JSON.stringify({name,args,expectedRevision});
    if(this.receipts.has(commandId)){const cached=this.receipts.get(commandId);if(cached.signature!==signature)throw new WorldError('IDEMPOTENCY_CONFLICT','指令编号已用于不同输入');return {...cached.result,replayed:true};}
    const tool=tools.get(name);if(!tool)throw new WorldError('UNKNOWN_COMMAND',`未实现指令：${name}`);
    validate(tool.inputSchema,args);
    if(expectedRevision!==undefined&&expectedRevision!==this.world.state.revision)throw new WorldError('REVISION_CONFLICT',`期望版本 ${expectedRevision}，实际 ${this.world.state.revision}`);
    if(name==='undo'||name==='redo')return this.history(name,commandId,signature,source);
    const before=tool.mutates?this.world.serialization.snapshot():null;
    try {
      const data=await this.world.dispatch(name,args);
      if(tool.mutates){this.world.state.revision=before.revision+1;this.undoStack.push(before);if(this.undoStack.length>40)this.undoStack.shift();this.redoStack=[];}
      const result={ok:true,worldId:this.world.state.worldId,commandId,revision:this.world.state.revision,data};
      this.remember(commandId,signature,result);this.world.events.emit('command:executed',{commandId,name,args,source,result});return result;
    } catch(error) {
      if(before)await this.world.loadState(before);
      this.world.events.emit('command:failed',{commandId,name,source,error:{code:error.code||'EXECUTION_FAILED',message:error.message}});throw error;
    }
  }
  async history(name,commandId,signature,source){
    const stack=name==='undo'?this.undoStack:this.redoStack,other=name==='undo'?this.redoStack:this.undoStack;
    if(!stack.length)throw new WorldError('HISTORY_EMPTY','没有可撤销或重做的编辑');
    const previous=this.world.serialization.snapshot(),target=stack[stack.length-1];
    await this.world.loadState(target);stack.pop();other.push(previous);this.world.state.revision=previous.revision+1;
    const result={ok:true,worldId:this.world.state.worldId,commandId,revision:this.world.state.revision,data:{action:name}};
    this.remember(commandId,signature,result);this.world.events.emit('command:executed',{commandId,name,source,result});return result;
  }
  remember(id,signature,result){this.receipts.set(id,{signature,result});if(this.receipts.size>256)this.receipts.delete(this.receipts.keys().next().value);}
}
