import { AgentClient } from '../api/AgentClient.js';
import { escapeText as e } from '../ui/WorkspacePanel.js';
import { creatorInspirationRecipes, MiniMeAvatarStore, WorkflowRunStore } from './MiniMeAvatarStore.js';
import { cardRelations } from './MiniMeCards.js';
import { normalizeEdge } from './MiniMeWorkflowEngine.js';
import { moduleOf, TOOLS } from './MiniMeWorkflowNodes.js';
import { MiniMeWorkflowBoard } from './MiniMeWorkflowBoard.js';
import { documentReadingBlocks } from './readingAnchors.js';

const agentWorkflows = { browser: 'reuse', computer: 'alchemy', file: 'custom' };
const miniMeAvatar = '<svg viewBox="0 0 100 144" aria-hidden="true"><circle cx="50" cy="46" r="44" fill="#d1e1f2" stroke="#729bd0" stroke-width="2"/><rect x="14" y="86" width="72" height="55" rx="23" fill="#93b6d9"/><g fill="#34495c"><circle cx="33" cy="44" r="5"/><circle cx="67" cy="44" r="5"/></g><path d="M37 65q13 12 26 0" fill="none" stroke="#34495c" stroke-width="3" stroke-linecap="round"/></svg>';

function downloadJSON(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class MiniMeView {
  constructor({ agents, cards, knowledge, deskService, onTab, onSource, onOpenDoc, onConversation, onSendToChat, notify }) {
    this.agents = agents;
    this.cards = cards;
    this.knowledge = knowledge;
    this.onTab = onTab;
    this.onConversation = onConversation;
    this.onSendToChat = onSendToChat;
    this.notify = notify;
    this.task = 'reuse';
    this.settingsOpen = false;
    this.avatarNotice = '';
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
        const avatar = this.avatarStore.get(this.task);
        this.onSendToChat?.(avatar?.agentId || 'browser', text);
      },
    };

    this.board = new MiniMeWorkflowBoard({
      avatarStore: this.avatarStore,
      runStore: this.runStore,
      cards,
      services: this.services,
      onSource,
      onOpenDoc,
    });
  }

  avatars() {
    return this.avatarStore.list();
  }

  mount(root) {
    this.root = root;
    root.onclick = event => {
      if (event.target.closest('[data-mini-chat]')) {
        const avatar = this.avatarStore.get(this.task);
        this.onConversation?.(avatar?.agentId ?? Object.keys(agentWorkflows).find(id => agentWorkflows[id] === this.task));
        return;
      }
      const tab = event.target.closest('[data-agent-workflow]');
      if (tab) {
        this.settingsOpen = false;
        this.avatarNotice = '';
        this.onTab(tab.dataset.agentWorkflow);
        root.querySelector('[aria-pressed="true"][data-agent-workflow]')?.focus({ preventScroll: true });
        return;
      }
      const actionBtn = event.target.closest('[data-avatar-action]');
      if (actionBtn) {
        this.handleAvatarAction(actionBtn.dataset.avatarAction);
        return;
      }
      const recipeBtn = event.target.closest('[data-creator-recipe]');
      if (recipeBtn) {
        try {
          const created = this.avatarStore.applyCreatorRecipe(recipeBtn.dataset.creatorRecipe);
          this.settingsOpen = false;
          this.avatarNotice = `已载入创作者灵感配方「${created.name}」，双击卡牌可填入网址/主题后运行。`;
          this.onTab(created.id);
        } catch (error) {
          this.avatarNotice = error.message || '载入配方失败。';
          this.open(this.task);
        }
      }
    };
    root.onsubmit = event => {
      const form = event.target.closest('[data-avatar-settings-form]');
      if (!form) return;
      event.preventDefault();
      this.saveAvatarSettings(form);
    };
  }

  handleAvatarAction(action) {
    this.avatarNotice = '';
    const current = this.avatarStore.get(this.task);
    try {
      if (action === 'toggle-settings') {
        this.settingsOpen = !this.settingsOpen;
        this.open(this.task);
      } else if (action === 'new') {
        const created = this.avatarStore.create({ name: `自定义分身 ${this.avatarStore.list().length - 2}` });
        this.settingsOpen = true;
        this.avatarNotice = `已新建分身「${created.name}」。`;
        this.onTab(created.id);
      } else if (action === 'duplicate' && current) {
        const copy = this.avatarStore.duplicate(current.id);
        this.avatarNotice = `已复制为「${copy.name}」。`;
        this.onTab(copy.id);
      } else if (action === 'reset' && current?.preset) {
        this.avatarStore.resetPreset(current.id);
        this.avatarNotice = `已重置预设分身「${current.name}」。`;
        this.open(this.task);
      } else if (action === 'delete' && current && !current.preset) {
        this.avatarStore.remove(current.id);
        this.settingsOpen = false;
        this.avatarNotice = `已删除分身「${current.name}」。`;
        this.onTab('reuse');
      } else if (action === 'export' && current) {
        const json = this.avatarStore.exportJSON(current.id);
        const filename = `${current.name.replace(/[<>:"/\\|?*]/g, '-')}-template.json`;
        downloadJSON(filename, json);
        this.avatarNotice = `已导出模板 ${filename}。`;
        this.open(this.task);
      } else if (action === 'import') {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = async () => {
          const file = input.files?.[0];
          if (!file) return;
          try {
            if (file.size > 500_000) throw new Error('模板文件不能超过 500 KB。');
            const imported = this.avatarStore.importJSON(await file.text());
            this.settingsOpen = false;
            this.avatarNotice = `已安全导入分身模板「${imported.name}」。`;
            this.onTab(imported.id);
          } catch (error) {
            this.avatarNotice = error.message || '导入模板失败。';
            this.notify?.(this.avatarNotice);
            this.open(this.task);
          }
        };
        input.click();
      }
    } catch (error) {
      this.avatarNotice = error.message || '操作失败。';
      this.open(this.task);
    }
  }

  saveAvatarSettings(form) {
    const data = new FormData(form);
    const tools = data.getAll('tools').map(String);
    const categories = String(data.get('categories') ?? '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
    try {
      this.avatarStore.update(this.task, {
        name: String(data.get('name') ?? '').trim(),
        role: String(data.get('role') ?? '').trim(),
        description: String(data.get('description') ?? '').trim(),
        systemPrompt: String(data.get('systemPrompt') ?? ''),
        defaultModel: String(data.get('defaultModel') ?? 'qwen-plus'),
        tools,
        knowledge: {
          scope: data.get('knowledgeScope') === 'categories' ? 'categories' : 'all',
          categories,
          includeDemo: Boolean(data.get('includeDemo')),
        },
      });
      this.avatarNotice = '分身模板配置已保存。';
      this.settingsOpen = false;
      this.open(this.task);
    } catch (error) {
      this.avatarNotice = error.message || '保存分身配置失败。';
      this.open(this.task);
    }
  }

  openAgent(agentId, doc, selection) {
    const task = agentWorkflows[agentId] ?? agentId;
    if (!this.avatarStore.get(task)) return;
    const context = doc && selection
      ? { ...this.cards.mark(doc, selection.quote, selection.block), kind: 'selection', text: selection.quote }
      : doc
        ? { id: 'doc:' + doc.id, documentId: doc.id, title: doc.title, sourceUrl: doc.sourceUrl, kind: 'full', text: doc.text, quote: doc.text.slice(0, 200) }
        : null;
    this.board.setContext(task, context);
    this.onTab(task);
  }

  openAvatar(avatarId, payload) {
    const avatar = this.avatarStore.get(avatarId);
    if (!avatar) return;
    this.board.setContext(avatar.id, payload);
    this.onTab(avatar.id);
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

  settingsMarkup(avatar) {
    if (!this.settingsOpen || !avatar) return '';
    const models = [...new Set([avatar.defaultModel, ...(this.board.availableModels ?? [])].filter(Boolean))];
    return `<form class="mini-avatar-settings" data-avatar-settings-form>
      <div class="mini-avatar-settings-grid">
        <label>分身名称<input name="name" required maxlength="60" value="${e(avatar.name)}"></label>
        <label>角色定位<input name="role" maxlength="60" value="${e(avatar.role || '')}"></label>
        <label>默认模型<select name="defaultModel">${models.map(model =>
          `<option value="${e(model)}" ${model === avatar.defaultModel ? 'selected' : ''}>${e(model)}</option>`).join('')}</select></label>
        <label>知识库范围<select name="knowledgeScope">
          <option value="all" ${avatar.knowledge?.scope !== 'categories' ? 'selected' : ''}>全部知识库</option>
          <option value="categories" ${avatar.knowledge?.scope === 'categories' ? 'selected' : ''}>按分类限定</option>
        </select></label>
      </div>
      <label>简介<input name="description" maxlength="300" value="${e(avatar.description || '')}"></label>
      <label>System Prompt<textarea name="systemPrompt" rows="3" maxlength="4000">${e(avatar.systemPrompt || '')}</textarea></label>
      <div class="mini-avatar-settings-grid">
        <label>限定分类（逗号分隔）<input name="categories" value="${e((avatar.knowledge?.categories ?? []).join(', '))}"></label>
        <label class="mini-board-check"><input type="checkbox" name="includeDemo" ${avatar.knowledge?.includeDemo ? 'checked' : ''}>包含示例知识卡</label>
      </div>
      <fieldset class="mini-avatar-tools"><legend>工具权限</legend>
        ${Object.entries(TOOLS).map(([key, label]) =>
          `<label class="mini-board-check"><input type="checkbox" name="tools" value="${e(key)}" ${avatar.tools?.includes(key) ? 'checked' : ''}>${e(label)}</label>`).join('')}
      </fieldset>
      <div class="mini-avatar-settings-actions">
        <button type="submit" class="knowledge-primary">保存分身配置</button>
        ${avatar.preset ? '<button type="button" class="knowledge-secondary" data-avatar-action="reset">恢复默认预设</button>'
          : '<button type="button" class="knowledge-danger" data-avatar-action="delete">删除此分身</button>'}
        <button type="button" class="knowledge-secondary" data-avatar-action="toggle-settings">收起</button>
      </div>
    </form>`;
  }

  open(task) {
    if (!this.root || task === 'library') return;
    const avatar = this.avatarStore.get(task);
    this.task = avatar?.id ?? 'reuse';
    this.root.innerHTML = `<header class="mini-workflow-toolbar">
      <div class="mini-workflow-identity">
        <span aria-hidden="true">${miniMeAvatar}</span>
        <div>
          <h2>分身白板 · ${e(avatar.name)}</h2>
          <p class="mini-workflow-role">${e(avatar.role || '')}${avatar.description ? ` · ${e(avatar.description)}` : ''}</p>
        </div>
        <button type="button" class="knowledge-secondary" data-mini-chat>打开共享对话</button>
      </div>
      <div class="mini-workflow-tasks" role="group" aria-label="分身工作流">${this.avatarStore.list().map(item =>
        `<button type="button" data-agent-workflow="${e(item.id)}" aria-pressed="${this.task === item.id}">${e(item.name)}</button>`).join('')}</div>
      <div class="mini-avatar-actions" role="group" aria-label="分身模板管理">
        <button type="button" class="knowledge-secondary" data-avatar-action="toggle-settings" aria-expanded="${this.settingsOpen}">分身设置</button>
        <button type="button" class="knowledge-secondary" data-avatar-action="new">新建</button>
        <button type="button" class="knowledge-secondary" data-avatar-action="duplicate">复制</button>
        <button type="button" class="knowledge-secondary" data-avatar-action="export">导出 JSON</button>
        <button type="button" class="knowledge-secondary" data-avatar-action="import">导入 JSON</button>
      </div>
    </header>
    <section class="mini-recipe-bar" aria-label="创作者灵感配方">
      <span class="mini-recipe-label">✨ 创作者灵感配方</span>
      <div class="mini-recipe-grid">${creatorInspirationRecipes().map(recipe => `
        <button type="button" class="mini-recipe-card" data-creator-recipe="${e(recipe.id)}" aria-pressed="${this.task === recipe.id}">
          <span class="mini-recipe-badge">${e(recipe.badge)}</span>
          <strong>${e(recipe.name)}</strong>
          <small>${e(recipe.description)}</small>
        </button>`).join('')}</div>
    </section>
    ${this.avatarNotice ? `<p class="mini-avatar-notice" role="status">${e(this.avatarNotice)}</p>` : ''}
    ${this.settingsMarkup(avatar)}
    <div data-workflow-host></div>`;
    this.board.mount(this.root.querySelector('[data-workflow-host]'), this.task);
  }
}
