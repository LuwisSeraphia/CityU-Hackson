import { ArticleDOMRegistry } from '../src/dom/extract.js';
const registry = new ArticleDOMRegistry(), output = document.querySelector('#results'); output.replaceChildren();
const href = 'https://www.zhihu.com/question/123/answer/456';
const results = [];
function check(name, condition) { const item = document.createElement('div'); item.className = condition ? 'pass' : 'fail'; item.textContent = `${condition ? 'PASS' : 'FAIL'} · ${name}`; output.append(item); results.push({ name, pass: Boolean(condition) }); }
const body = document.querySelector('.RichText');
let result = registry.extract(document, href);
check('从真实 DOM 提取标题、作者、层级、段落与图片说明', result.status === 'ready' && result.article.title === '测试：植物如何获取能量？' && result.article.author === '测试作者' && result.article.blocks[0].level === 2 && result.article.images[0].caption === '叶片示意说明');
check('隐藏文字不会进入结果；引述容器不重复正文', result.article.blocks.filter(b => b.kind === 'paragraph').length === 3 && !result.article.blocks.some(b => b.text.includes('不应被读取')));
const original = body.querySelector('p'), originalId = result.article.blocks.find(b => b.text === original.textContent).id;
check('段落 ID 保留原始 DOM 引用', registry.getElement(originalId) === original);
const inserted = document.createElement('p'); inserted.textContent = '动态新增的段落。'; body.prepend(inserted);
result = registry.extract(document, href);
check('前方插入不同段落后，原 ID 保持稳定', registry.getElement(originalId) === original && result.article.blocks.some(b => b.text === inserted.textContent));
const clone = original.cloneNode(true); original.replaceWith(clone); registry.extract(document, href);
check('SPA 替换 DOM 后，同一内容 ID 指向新节点', registry.getElement(originalId) === clone);
const duplicate = clone.cloneNode(true); body.append(duplicate); result = registry.extract(document, href);
check('重复文字的两个段落拥有不同 ID', new Set(result.article.blocks.filter(b => b.text === clone.textContent).map(b => b.id)).size === 2);
clone.remove(); duplicate.remove(); registry.extract(document, href);
check('被移除的段落引用会清理', registry.getElement(originalId) === null);
const gate = document.createElement('div'); gate.className = 'SignFlow'; gate.textContent = '需要登录'; document.body.append(gate);
check('登录门禁存在时停止读取，不绕过访问限制', registry.extract(document, href).status === 'restricted'); gate.remove();
check('首页、搜索、问题列表不冒充独立文章', registry.extract(document, 'https://www.zhihu.com/').status === 'unsupported' && registry.nodes.size === 0);
result = registry.extract(document, href);
const other = registry.extract(document, 'https://www.zhihu.com/question/123/answer/789');
check('SPA 切换文章后清除旧文章引用', result.article.blocks.every(block => registry.getElement(block.id) === null) && other.article.key.endsWith('/789'));
registry.clear(); check('清理生命周期释放所有 DOM 引用', registry.nodes.size === 0 && registry.current === null);
document.querySelector('#report').textContent = JSON.stringify({ fixture: true, tests: results.length, passed: results.filter(r => r.pass).length, snapshot: result }, null, 2);
output.dataset.status = results.every(r => r.pass) ? 'passed' : 'failed';

// Exercise the exact observer/navigation lifecycle used by the built content script.
output.dataset.status = 'running';
const { createDOMProbe } = await import('../src/dom/probe.js');
let simulatedHref = href; const snapshots = [];
const probe = createDOMProbe({ document, getHref: () => simulatedHref, onSnapshot: value => snapshots.push(value), scanDelayMs: 10, navigationIntervalMs: 20 });
const until = async predicate => {
  const start = performance.now();
  while (!predicate()) { if (performance.now() - start > 1500) return false; await new Promise(resolve => setTimeout(resolve, 10)); }
  return true;
};
const dynamic = document.createElement('p'); dynamic.textContent = '由 MutationObserver 自动发现。'; body.append(dynamic);
const observedMutation = await until(() => snapshots.at(-1)?.article?.blocks.some(block => block.text === dynamic.textContent));
simulatedHref = 'https://www.zhihu.com/question/123/answer/999';
const observedNavigation = await until(() => snapshots.at(-1)?.article?.key.endsWith('/999'));
simulatedHref = 'https://www.zhihu.com/search?q=test';
const leftArticle = await until(() => snapshots.at(-1)?.status === 'unsupported' && probe.registry.nodes.size === 0);
probe.dispose(); const afterDispose = snapshots.length; dynamic.textContent = '清理后不应触发扫描';
await new Promise(resolve => setTimeout(resolve, 60));
check('MutationObserver 自动发现动态插入的正文', observedMutation);
check('无 DOM 变化的 SPA URL 切换也会重新检测', observedNavigation);
check('离开独立文章时清除旧快照和引用', leftArticle);
check('dispose 停止观察器和导航计时器', snapshots.length === afterDispose && probe.registry.nodes.size === 0);
output.dataset.status = results.every(r => r.pass) ? 'passed' : 'failed';
document.querySelector('#report').textContent = JSON.stringify({ fixture: true, tests: results.length, passed: results.filter(r => r.pass).length, snapshot: result }, null, 2);
