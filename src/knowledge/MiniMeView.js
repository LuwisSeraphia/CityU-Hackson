import { AgentClient } from '../api/AgentClient.js';
import kanshanLogo from '../ui/kanshan-logo.png';
import { escapeText as e } from '../ui/WorkspacePanel.js';
import { creatorFixedFlows, MiniMeAvatarStore, WorkflowRunStore } from './MiniMeAvatarStore.js';
import { cardRelations } from './MiniMeCards.js';
import { normalizeEdge } from './MiniMeWorkflowEngine.js';
import { moduleOf } from './MiniMeWorkflowNodes.js';
import { MiniMeWorkflowBoard } from './MiniMeWorkflowBoard.js';
import { documentReadingBlocks } from './readingAnchors.js';

const agentWorkflows = { browser: 'reuse', computer: 'reuse', file: 'reuse' };
const miniMeAvatar = `<img src="${kanshanLogo}" alt="刘看山" class="mini-kanshan-logo"/>`;

export class MiniMeView {
  constructor({ agents, cards, knowledge, deskService, onTab, onOpenDoc, onConversation, onSendToChat, notify }) {
    this.agents = agents;
    this.cards = cards;
    this.knowledge = knowledge;
    this.onTab = onTab;
    this.onConversation = onConversation;
    this.onSendToChat = onSendToChat;
    this.notify = notify;
    this.task = 'reuse';
    this.flows = creatorFixedFlows();
    this.avatarStore = new MiniMeAvatarStore(knowledge?.storage);
    this.runStore = new WorkflowRunStore(knowledge?.storage);
    const api = new AgentClient(undefined, '/api/knowledge');

    this.services = {
      llm: (payload, signal) => api.request('/workflow/llm', {
        method: 'POST',
        body: JSON.stringify(payload),
        signal,
        timeoutMs: 90000,
      }),
      models: () => api.request('/workflow/models', { timeoutMs: 10000 }),
      importWeb: (url, signal) => api.request('/import-web-preview', {
        method: 'POST',
        body: JSON.stringify({ url }),
        signal,
        timeoutMs: 35000,
      }),
      library: {
        list: () => (this.knowledge?.documents ?? []).map(doc => ({ id: doc.id, title: doc.title })),
        get: id => {
          const doc = this.knowledge?.documents?.find(item => item.id === id);
          return doc ? (this.knowledge.blockDocuments?.project(doc) ?? doc) : null;
        },
      },
      desk: deskService ?? {
        currentId: () => null,
        list: () => [],
        get: () => null,
        highlights: () => '',
        deliver: async () => { throw new Error('写作台服务尚未就绪。'); },
      },
      cards: {
        list: demo => this.cards.list(demo),
        forAvatar: (avatar, demo) => this.cards.forAvatar(avatar, demo),
        locateParagraphs: (docId, kw, limit) => this.cards.locateParagraphs(docId, kw, limit),
        saveCard: payload => this.cards.saveCard(payload),
      },
      sharedChat: text => {
        const flow = this.flowOf(this.task);
        this.onSendToChat?.(flow?.agentId || 'browser', text);
      },
    };

    this.board = new MiniMeWorkflowBoard({
      flowProvider: id => this.flowOf(id),
      runStore: this.runStore,
      services: this.services,
      onOpenDoc,
      onConversation,
    });
  }

  flowOf(id) {
    return this.flows.find(item => item.id === id) ?? this.flows[0];
  }

  avatars() {
    return this.flows;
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
    const task = agentWorkflows[agentId] ?? 'reuse';
    const context = doc && selection
      ? { ...this.cards.mark(doc, selection.quote, selection.block), kind: 'selection', text: selection.quote }
      : doc
        ? { id: 'doc:' + doc.id, documentId: doc.id, title: doc.title, sourceUrl: doc.sourceUrl, kind: 'full', text: doc.text, quote: doc.text.slice(0, 200) }
        : null;
    this.board.setContext(task, context);
    this.onTab(task);
  }

  openAvatar(avatarId, payload) {
    const flow = this.flowOf(avatarId);
    this.board.setContext(flow.id, payload);
    this.onTab(flow.id);
  }

  addMemoryCard(payload) {
    this.board.addMemoryCard(payload);
  }

  readingRelations(agentId, doc, blockId) {
    const task = agentWorkflows[agentId];
    if (!task) return '';
    const blocks = documentReadingBlocks(doc);
    const position = blocks.findIndex(block => block.id === blockId);
    if (position < 0) return '';
    const priorIds = new Set(blocks.slice(0, position + 1).map(block => block.id));
    const graph = this.avatarStore.get(task)?.workflow;
    if (!graph) return '';
    const linkedSources = new Set(graph.edges.map(edge => edge.from));
    const configured = graph.nodes.filter(node => node.type === 'cards' && linkedSources.has(node.id) && node.config?.ids?.length);
    if (!configured.length) return '';
    const available = this.cards.list().filter(card => card.documentId !== doc.id || priorIds.has(card.blockId));
    const priorCardIds = new Set(available.filter(card => card.documentId === doc.id).map(card => card.id));
    const related = configured.filter(node => Array.isArray(node.config.ids) && node.config.ids.some(id => priorCardIds.has(id)));
    if (!related.length) return '';
    const cardIds = new Set(related.flatMap(node => node.config.ids));
    const cards = available.filter(card => cardIds.has(card.id));
    const anchored = cards.filter(card => card.documentId === doc.id);
    const names = new Map(graph.nodes.map(node => [node.id, node.title || moduleOf(node.type)?.label || node.type]));
    const links = graph.edges
      .map(raw => normalizeEdge(graph, raw))
      .filter(edge => edge && related.some(node => node.id === edge.from))
      .map(edge => names.get(edge.from) + ' → ' + names.get(edge.to) + '（' + edge.toPort + '）');
    const others = cards.filter(card => card.documentId !== doc.id);
    const relations = cardRelations([...anchored, ...others].slice(0, 12))
      .filter(relation => relation.a.documentId === doc.id || relation.b.documentId === doc.id).slice(0, 3);
    return ['分身白板连线：' + [...new Set(links)].slice(0, 5).join('、'),
      ...anchored.slice(0, 3).map(card => '本文相连摘录：' + card.quote.slice(0, 140)),
      ...relations.map(({ a, b, label, reason }) => '《' + a.title + '》与《' + b.title + '》 · ' + label + '：' + reason.slice(0, 220)),
    ].join('\n');
  }

  open(task) {
    if (!this.root || task === 'library') return;
    const flow = this.flowOf(task);
    this.task = flow.id;
    this.root.innerHTML = `<section class="mini-desk-sheet" aria-label="看山分身工作台">
      <div class="mini-tab-strip" role="tablist" aria-label="分身流程标签页">${this.flows.map(item =>
        `<button type="button" class="mini-sheet-tab" role="tab" data-agent-workflow="${e(item.id)}" aria-selected="${this.task === item.id}" aria-pressed="${this.task === item.id}">${miniMeAvatar}<span>${e(item.name)}</span></button>`).join('')}</div>
      <div class="mini-sheet-body">
        <header class="mini-sheet-header">
          <span class="mini-sheet-avatar" aria-hidden="true">${miniMeAvatar}</span>
          <div>
            <h2>${e(flow.name)}</h2>
            <p class="mini-workflow-role">${e(flow.description)}</p>
          </div>
        </header>
        <div data-workflow-host></div>
      </div>
    </section>`;
    this.board.mount(this.root.querySelector('[data-workflow-host]'), this.task);
  }
}
