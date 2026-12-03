import { escapeText as e } from '../ui/WorkspacePanel.js';
import { MiniMeWorkflowBoard } from './MiniMeWorkflowBoard.js';

const agentWorkflows = { browser: 'reuse', computer: 'alchemy', file: 'custom' };
const miniMeAvatar = '<svg viewBox="0 0 100 144" aria-hidden="true"><circle cx="50" cy="46" r="44" fill="#d1e1f2" stroke="#729bd0" stroke-width="2"/><rect x="14" y="86" width="72" height="55" rx="23" fill="#93b6d9"/><g fill="#34495c"><circle cx="33" cy="44" r="5"/><circle cx="67" cy="44" r="5"/></g><path d="M37 65q13 12 26 0" fill="none" stroke="#34495c" stroke-width="3" stroke-linecap="round"/></svg>';

export class MiniMeView {
  constructor({ agents, cards, onTab, onSource }) {
    Object.assign(this, { agents, cards, onTab, task: 'reuse' });
    this.board = new MiniMeWorkflowBoard({ cards, onSource });
  }

  mount(root) {
    this.root = root;
    root.onclick = event => {
      const tab = event.target.closest('[data-agent-workflow]');
      if (!tab) return;
      this.onTab(tab.dataset.agentWorkflow);
      root.querySelector('[aria-pressed="true"][data-agent-workflow]')?.focus({ preventScroll: true });
    };
  }

  openAgent(agentId, doc, selection) {
    const task = agentWorkflows[agentId];
    if (!task) return;
    const context = doc && selection ? this.cards.mark(doc, selection.quote, selection.block) : null;
    this.board.setContext(task, context);
    this.onTab(task);
  }

  open(task) {
    if (!this.root || task === 'library') return;
    this.task = task;
    this.root.innerHTML = `<header class="mini-workflow-toolbar">
      <div class="mini-workflow-identity"><span aria-hidden="true">${miniMeAvatar}</span><h2>分身白板</h2></div>
      <div class="mini-workflow-tasks" role="group" aria-label="分身工作流">${this.agents.map(agent => {
        const workflow = agentWorkflows[agent.id];
        return `<button type="button" data-agent-workflow="${workflow}" aria-pressed="${task === workflow}">${e(agent.name)}</button>`;
      }).join('')}</div>
    </header>
    <div data-workflow-host></div>`;
    this.board.mount(this.root.querySelector('[data-workflow-host]'), task);
  }
}
