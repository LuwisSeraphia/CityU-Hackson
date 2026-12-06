import { STATE_LABELS } from '../state/AgentStore.js';
import { RUN_STORAGE_KEY } from '../knowledge/MiniMeAvatarStore.js';
import kanshanImg from './kanshan-logo.png';

const AGENT_FLOW = { browser: 'reuse', computer: 'alchemy', file: 'reuse' };

function latestOutputsFor(agentId) {
  try {
    const raw = globalThis.localStorage?.getItem(RUN_STORAGE_KEY);
    const runs = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(runs)) return [];
    const flowId = AGENT_FLOW[agentId];
    return runs
      .filter(run => run && run.status === 'succeeded' && (!flowId || run.avatarId === flowId))
      .slice(0, 3)
      .map(run => {
        const receipt = run.nodes?.['import-desk']?.output;
        const summary = run.nodes?.['kanshan-summary']?.output ?? run.nodes?.['cross-summary']?.output ?? '';
        const text = typeof summary === 'string' ? summary.replace(/[#*`]/g, '').trim().slice(0, 140) : '';
        return {
          title: receipt?.title || run.avatarName || '看山灵感总结',
          preview: text || receipt?.summary || '已生成内容并同步至写作台',
          time: run.finishedAt || run.startedAt,
        };
      });
  } catch {
    return [];
  }
}

export class AgentPanel {
  constructor(container, store) {
    this.container = container;
    this.store = store;
    this.lastId = null;
    container.innerHTML = `
      <div class="agent-panel-heading"><span id="detail-role">伙伴信息</span><button id="close-agent" aria-label="关闭伙伴信息">×</button></div>
      <div class="detail-identity"><span class="avatar large" style="background:#fff;overflow:hidden;padding:2px;"><img src="${kanshanImg}" alt="刘看山" style="width:100%;height:100%;object-fit:cover;display:block;border-radius:50%;"/></span><div><h2 id="detail-name"></h2><span id="detail-state"></span></div></div>
      <section class="detail-task" aria-label="任务"><span>任务</span><p id="detail-task"></p></section>
      <section class="detail-task" aria-label="产出"><span>产出</span><div id="agent-outputs"></div></section>`;
    container.querySelector('#close-agent').onclick = () => store.select(null);
    this.unsubscribe = store.subscribe(snapshot => this.render(snapshot));
  }

  render({ agents, tasks, selectedId }) {
    const agent = agents.find(item => item.id === selectedId);
    this.container.hidden = !agent;
    if (!agent) { this.lastId = null; return; }
    this.container.style.setProperty('--agent-color', agent.color);
    this.container.querySelector('#detail-name').textContent = agent.name;
    this.container.querySelector('#detail-role').textContent = agent.role;
    this.container.querySelector('#detail-state').textContent = STATE_LABELS[agent.state];
    const task = tasks.find(item => item.id === agent.taskId);
    this.container.querySelector('#detail-task').textContent = task?.name || (agent.state === 'completed' ? '任务已完成' : `准备就绪 · ${agent.taskDescription}`);

    const outputsHost = this.container.querySelector('#agent-outputs');
    const outputs = latestOutputsFor(selectedId);
    outputsHost.innerHTML = outputs.length
      ? outputs.map(item => `<p style="margin:6px 0 0;"><strong>${this.escape(item.title)}</strong>${item.time ? ` <small>${new Date(item.time).toLocaleTimeString('zh-CN')}</small>` : ''}<br>${this.escape(item.preview)}</p>`).join('')
      : '<p style="margin:4px 0 0;opacity:.75;">暂无产出，前往「分身」一键生成灵感后将展示在这里。</p>';

    if (this.lastId !== selectedId) this.container.setAttribute('aria-label', `${agent.name} 任务与产出`);
    this.lastId = selectedId;
  }

  escape(value) {
    const node = document.createElement('span');
    node.textContent = value;
    return node.innerHTML;
  }

  dispose() { this.unsubscribe(); }
}
