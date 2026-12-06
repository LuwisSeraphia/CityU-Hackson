import { documentReadingBlocks, fingerprint } from './readingAnchors.js';

export const demoQuestion = '如何让 AI 节省下来的时间，真正成为自己的时间？';

const reuseExamples = {
  expansion: { title: 'AI与工作负担', node: '任务扩张', read: '3天前阅读', thought: '为什么效率提升后，我们反而承担了更多工作？', reason: '帮助分析效率提升后为何仍然需要承担更多工作。' },
  autonomy: { title: '时间管理与时间自主权', node: '时间自主权', read: '2天前阅读', thought: '省下的时间要如何安排，才不会再次被工作占据？', reason: '帮助理解如何保护个人可支配时间。' },
  attention: { title: '注意力与持续性专注', node: '专注体验', read: '昨天阅读', thought: '连续的专注时间和零碎空闲有什么区别？', reason: '从注意力角度补充对时间质量的理解。' },
};

const demoCards = [
  ['expansion', 'article', '任务扩张与工作边界', '工作与技术', '效率的第二面',
    '完成一项工作所需的时间缩短后，团队可能提高交付频率，节省下来的时间又被新增任务吸收。', ['效率', '任务', '反馈', '边界'], 0],
  ['autonomy', 'paragraph', '时间自主权来自明确的安排', '时间管理', '把时间重新还给自己',
    '如果空出来的时间没有用途，它就更容易被临时消息和下一项任务占据。保护时间也需要明确的边界。', ['时间', '自主', '边界', '效率', '任务'], 0],
  ['queue', 'thought', '吞吐量上升，需求会一起变化吗？', '系统思维', '关于排队与反馈的笔记',
    '系统提高吞吐量以后，使用门槛下降，新增需求可能抵消性能改善；需要同时观察供给与需求的反馈。', ['反馈', '任务', '效率'], 1],
  ['attention', 'paragraph', '给专注留下完整的时间块', '认知科学', '注意力的切换成本',
    '零碎的小段时间难以支撑深度工作；提前保留一个连续的时间块，有助于降低任务切换的成本。', ['时间', '任务', '边界'], 1],
  ['commons', 'article', '给公共空间留出缓冲', '城市设计', '城市空间中的弹性',
    '公共空间如果每一块都被预先分配，就很难应对新的使用需求。留白可以为未知用途提供缓冲。', ['边界', '缓冲', '需求'], 2],
  ['ecosystem', 'thought', '缓冲如何让复杂系统更有韧性？', '生态学', '生态系统的冗余',
    '保留可替代的路径和未被占用的资源，系统在外部条件变化时才有调整余地。', ['缓冲', '反馈', '资源'], 2],
].map(([id, type, title, domain, source, quote, tags, level]) => ({
  id: 'demo:' + id, type, title, domain, source, quote, tags, level, demo: true,
  location: '模拟摘录',
  reuse: reuseExamples[id],
  sourceUrl: reuseExamples[id] ? '#mini-me-reuse-excerpt' : undefined,
}));

const markKey = 'office-mini-me-marks-v1';
const words = text => String(text ?? '').toLowerCase().match(/[a-z0-9]{2,}|[\u3400-\u9fff]{2}/g) || [];

export class MiniMeCardStore {
  constructor(knowledge, readingMemory, findReaderDocument = id => knowledge.documents.find(doc => doc.id === id)) {
    Object.assign(this, { knowledge, readingMemory, findReaderDocument, marks: [] });
    try {
      const data = JSON.parse(localStorage.getItem(markKey) || '[]');
      if (Array.isArray(data)) this.marks = data.filter(mark => mark?.id && typeof mark.quote === 'string');
    } catch { /* Local storage is optional. */ }
  }

  mark(doc, quote, block) {
    const matching = this.marks.find(item => item.documentId === doc.id && item.quote === quote && item.blockId === block?.id);
    if (matching) return matching;
    const card = {
      id: crypto.randomUUID(), type: 'paragraph', title: doc.title, source: doc.title,
      domain: doc.category, tags: doc.tags, quote, documentId: doc.id, sourceUrl: doc.sourceUrl, blockId: block?.id,
      page: block?.page, slide: block?.slide, offset: block?.offset, version: fingerprint(doc.text),
      location: block?.page ? `第 ${block.page} 页` : block?.slide ? `第 ${block.slide} 张幻灯片` : '标记原文',
      savedAt: Date.now(),
    };
    this.marks = [card, ...this.marks];
    try { localStorage.setItem(markKey, JSON.stringify(this.marks)); } catch { /* Keep the card for this session. */ }
    return card;
  }

  saveCard({ title, quote, tags = [], domain = '分身生成', provenance } = {}) {
    const source = provenance?.sources?.[0];
    const card = {
      id: crypto.randomUUID(),
      type: 'thought',
      title: String(title || '知识卡').slice(0, 120),
      source: source?.title || provenance?.avatarName || '分身白板',
      domain,
      tags: Array.isArray(tags) ? tags : [],
      quote: String(quote || '').slice(0, 2000),
      documentId: source?.documentId,
      sourceUrl: source?.url,
      location: provenance?.runId ? `工作流 ${provenance.runId.slice(0, 8)}` : '分身白板',
      provenance,
      savedAt: Date.now(),
    };
    this.marks = [card, ...this.marks];
    try { localStorage.setItem(markKey, JSON.stringify(this.marks)); } catch { /* Keep the card for this session. */ }
    return card;
  }

  forAvatar(avatar, demoOverride) {
    const useDemo = demoOverride ?? Boolean(avatar?.knowledge?.includeDemo);
    const all = this.list(false);
    const pool = useDemo ? [...all, ...this.list(true)] : all;
    if (avatar?.knowledge?.scope === 'categories' && Array.isArray(avatar.knowledge.categories) && avatar.knowledge.categories.length) {
      const allowed = new Set(avatar.knowledge.categories);
      return pool.filter(card => allowed.has(card.domain));
    }
    return pool;
  }

  locateParagraphs(documentId, keyword, limit) {
    const doc = this.findReaderDocument(documentId);
    if (!doc) return [];
    const query = keyword.trim().toLowerCase();
    const matches = [];
    for (const block of documentReadingBlocks(doc)) {
      if (!block.text.toLowerCase().includes(query)) continue;
      matches.push({
        id: `paragraph:${doc.id}:${block.id}`, type: 'paragraph', title: doc.title,
        domain: doc.category, tags: doc.tags, quote: block.text, documentId: doc.id,
        sourceUrl: doc.sourceUrl, blockId: block.id, offset: block.offset, page: block.page, slide: block.slide,
      });
      if (matches.length >= limit) break;
    }
    return matches;
  }

  list(demo = false) {
    if (demo) return demoCards;
    return [...this.marks, ...this.knowledge.documents.flatMap(source => {
      const doc = this.knowledge.blockDocuments?.project(source) ?? source;
      const checkpoint = this.readingMemory?.get(doc.id);
      if (doc.isExample || !doc.text || !(checkpoint?.savedAt || doc.lastViewedAt)) return [];
      const block = documentReadingBlocks(doc).find(item => checkpoint?.blockId && item.id === checkpoint.blockId);
      const offset = block?.offset ?? checkpoint?.offset ?? 0;
      return [{
        id: 'article:' + doc.id, type: 'article', title: doc.title, source: doc.title, documentId: doc.id, sourceUrl: doc.sourceUrl,
        domain: doc.category, tags: doc.tags, quote: doc.text.slice(offset, offset + 320), offset,
        version: fingerprint(doc.text), blockId: block?.id, page: block?.page ?? checkpoint?.pageNumber, slide: block?.slide ?? checkpoint?.slideNumber,
        location: '已保存正文', savedAt: checkpoint?.savedAt || doc.lastViewedAt,
      }];
    })];
  }
}

export function matchCards(cards, query, level, excluded) {
  const tokens = new Set(words(query));
  if (!tokens.size) return [];
  const isDemo = query.trim() === demoQuestion;
  return cards.flatMap(card => {
    if (excluded && (card.id === excluded.id || card.documentId === excluded.documentId)) return [];
    const searchable = new Set(words([card.title, card.quote, ...(card.tags || [])].join(' ')));
    const overlap = [...tokens].filter(word => searchable.has(word));
    if (card.demo && isDemo && card.level === level) return [{ card, reason: [
      '这条记录直接讨论效率提升后，节省的时间如何被重新分配。',
      '这条记录提供了理解需求反馈或注意力切换的机制。',
      '这条记录可用来探索如何把其他领域的留白与冗余经验迁移到时间安排。',
    ][level] }];
    if (card.demo && isDemo) return [];
    if (level === 0 && overlap.length) {
      return [{ card, reason: `本地匹配词：${overlap.slice(0, 4).join('、')}。可展开核对原文。` }];
    }
    return [];
  });
}

function strongestReaction(a, b) {
  const shared = (a.tags || []).find(tag => b.tags?.includes(tag) && a.quote.includes(tag) && b.quote.includes(tag));
  if (!shared) return null;
  const crossDemo = a.demo && b.demo && a.domain !== b.domain;
  const showsMechanism = card => /导致|所以|以后|就|有助于/.test(card.quote);
  const offersAction = card => /提前|保护|保留|安排|分配/.test(card.quote);
  const basis = `两段原文都提及「${shared}」。`;
  // Evaluate all six perspectives, then show one result for the card pair.
  const candidates = [
    crossDemo && { label: '跨领域交叉点', score: 2, reason: `${basis}这个交叉点可以用来比较「${a.domain}」和「${b.domain}」如何讨论同一概念。` },
    crossDemo && (offersAction(a) || offersAction(b)) && { label: '迁移应用', score: 7, reason: `${basis}可以试着把其中一张卡提出的做法带到另一种情境，再检验是否适用。` },
    crossDemo && { label: '研究问题', score: a.type === 'thought' || b.type === 'thought' ? 8 : 4, reason: `${basis}一个待验证的问题是：两种情境中，它产生影响的条件是否相同？` },
    (showsMechanism(a) || showsMechanism(b)) && { label: '解释线索', score: 5, reason: `${basis}可以比较各自的上下文，看看一个情境里的解释能否照亮另一个情境。` },
    crossDemo && offersAction(a) && offersAction(b) && { label: '组合创意', score: 9, reason: `${basis}两段文字都提到具体做法，可考虑组合后找一个小场景验证。` },
    { label: `共同概念 · ${shared}`, score: 6, reason: `${basis}这为比较两种情境提供了线索；是否存在共同规律，还需要结合原文验证。` },
  ];
  const ranked = candidates.filter(Boolean).sort((left, right) => right.score - left.score);
  const best = ranked[0];
  const followup = crossDemo && best.label !== '研究问题'
    ? ranked.find(item => item.label === '研究问题')?.reason.slice(basis.length) : '';
  return { a, b, label: best.label, reason: best.reason + (followup || '') };
}

export function cardRelations(cards) {
  const relations = [];
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const relation = strongestReaction(cards[i], cards[j]);
      if (relation) relations.push(relation);
    }
  }
  return relations;
}
