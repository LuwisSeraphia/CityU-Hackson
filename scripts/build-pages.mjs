import { build, normalizePath } from 'vite';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'github-pages');
await mkdir(output, { recursive: true });
const staticAdapter = path.join(root, 'scripts/pages/StaticAgentClient.js');
const plugin = {
  name: 'pages-local-mode',
  enforce: 'pre',
  resolveId(source) { if (source.endsWith('/api/AgentClient.js')) return staticAdapter; },
  transform(source, id) {
    if (!id.startsWith(normalizePath(path.join(root, 'src')) + '/')) return;
    if (id.endsWith('/ConversationStore.js')) source = source.replace('office-conversations-v1', 'office-pages-conversations-v1');
    if (id.endsWith('/KnowledgePanel.js')) {
      const start = source.indexOf('          const response = await fetch(');
      const end = source.indexOf('\n        } catch (error)', start);
      if (start < 0 || end < 0) throw new Error('Knowledge classification handler changed; update the static export.');
      source = source.slice(0, start) + `          this.setSuggestion(form, suggestCategory(data.get('title'), data.get('text')), '本地关键词分类完成，未调用 AI。');` + source.slice(end);
      source = source.replaceAll('✦ AI 识别分区', '✦ 静态分类演示').replace('AI 会将标题和前 6000 字正文发送给已配置的模型，并可建议新分区。保存前可调整。', '静态版在浏览器中按关键词分类，不调用 AI。保存前可调整。');
    }
    // Reading APIs require a server; the standalone export must remain offline.
    source = source.replace(/new AgentClient\([^,]+, '\/api\/knowledge'\)/g, 'new AgentClient()');
    if (id.endsWith('/WorldNewsView.js') || id.endsWith('/ZhihuPlanetView.js')) {
      source = source.replace(/const url = query \? '\/api\/zhihu\/search\?'.*;/, '')
        .replace(/await fetch\((?:url|'\/api\/news\/world'), \{ signal: [^}]+\}\)/,
          "await Promise.reject(new Error('静态版无法加载在线内容，请启动本地完整应用。'))");
    }
    const needsReadingApi = /fetch\('\/api\/knowledge\//.test(source);
    source = source.replace(/fetch\('\/api\/knowledge\/[^']*'/g, 'staticReadingUnavailable(null');
    if (needsReadingApi) source = `async function staticReadingUnavailable() {
      return new Response(JSON.stringify({ error: { code: 'STATIC_FEATURE_UNAVAILABLE', message: '静态导出不支持此功能，请启动本地完整应用后使用。' } }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }\n` + source;
    source = source.replace("xhr.open('POST', '/api/knowledge/import-document');", "throw new Error('静态导出不支持文件导入，请启动本地完整应用后使用。');");
    source = source.replaceAll('本地联调模式 · 非云端 AI', 'GitHub Pages · 本地演示 · 非 AI')
      .replaceAll('消息会发送到后端，回答完成后保存在历史中。', '静态演示不调用 AI；任务回执和知识节选保存在当前浏览器。')
      .replaceAll('聊天可连接后端运行。办公室手动操作和定时任务仍为本地演示。', 'GitHub Pages 静态版：所有交互在浏览器中运行，聊天使用演示回执，不调用 AI。')
      .replaceAll('后端', '本地演示');
    return { code: source, map: null };
  },
};

async function bundle(entry, html, filename) {
  const result = await build({ configFile: false, root, plugins: [plugin], logLevel: 'warn',
    build: { write: false, target: 'es2022', minify: true, cssCodeSplit: false,
      lib: { entry: path.join(root, entry), name: 'OfficeStatic', formats: ['iife'] },
      rollupOptions: { output: { inlineDynamicImports: true } } },
  });
  const files = (Array.isArray(result) ? result : [result]).flatMap(result => result.output);
  const js = files.filter(file => file.type === 'chunk').map(file => file.code).join('\n');
  const css = files.filter(file => file.type === 'asset' && file.fileName.endsWith('.css')).map(file => file.source).join('\n');
  html = html.replace(/\s*<script type="module" src="\/src\/main.js"><\/script>/, '')
    .replace('</head>', () => `<style>${css}</style></head>`)
    .replace('</body>', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script></body>`);
  await writeFile(path.join(output, filename), html);
  console.log(`${filename}: ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB (CSS + JavaScript + Three.js embedded)`);
}

await bundle('src/main.js', (await readFile(path.join(root, 'index.html'), 'utf8')).replace('交互体验 <span>DEMO</span>', '静态演示 <span>LOCAL</span>'), 'index.html');
await bundle('src/preview/preview.js', `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>办公室 · 独立预览</title></head><body class="preview-body"><main class="preview-shell"><header class="preview-header"><div class="preview-brand">知乎 · 知识星球</div><div class="preview-title"><div class="preview-live"><i></i>LIVE PREVIEW</div><h1 id="preview-title">办公室</h1><span id="preview-updated"></span></div><button id="preview-reset">重置视角</button></header><section class="preview-canvas-wrap"><div id="preview-canvas" class="preview-canvas"></div><div id="preview-labels" class="preview-labels"></div><div id="preview-message" class="preview-message">正在载入场景…</div><div class="preview-hint">左键旋转 · 右键平移 · 滚轮缩放</div></section><nav id="preview-agent-bar" class="preview-agent-bar"></nav><footer class="preview-footer"><span>知识星球办公室</span><a href="./index.html">返回办公室</a></footer></main></body></html>`, 'preview.html');
await writeFile(path.join(output, '.nojekyll'), '');
