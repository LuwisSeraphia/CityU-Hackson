# main 本地功能验收手册

验收基线为 `main` 的 `a852df9`，本地验收分支为 `codex/main-local-qa`。以下演示使用一次性 SQLite 和隔离的浏览器数据。对话演示回执、模型模拟响应和新闻样例均为测试数据。

## 启动与运行测试

从仓库根目录执行。需要 Node.js 22.13+、Python 3.12 和支持 WebGL 2 的 Chromium。

```sh
npm ci
python -m pip install -r apps/api/requirements.lock
npm exec -- playwright install chromium
python scripts/dev_local.py --demo --port 5196 --api-port 8196 --data-dir /tmp/cityu-local-qa
```

在浏览器中打开 [本地演示](http://127.0.0.1:5196/)。保留服务进程，在另一个终端运行以下检查。

```sh
npm run check
npm test
npm run build
node --test packages/reading-extension/tests/*.test.js
node scripts/build-pages.mjs
node --test tests/*.test.js tests/*.test.mjs
(cd apps/api && python -m pytest -q -rs)
python scripts/evaluate_retrieval.py
AGENT_TEST_URL=http://127.0.0.1:5196/ node scripts/test_chat_http.mjs

export HACKSON_TEST_URL=http://127.0.0.1:5196/
for test in tests/*.browser.mjs; do
  printf '\n%s\n' "$test"
  node "$test"
done
```

如果使用独立浏览器缓存，安装和运行时设置相同的 `PLAYWRIGHT_BROWSERS_PATH`。静态测试读取生成的 `github-pages/`。检索评估默认仅校验 30 条样例，保持默认参数即可避免调用真实模型。

## 功能与人工验收

| 入口 | 验收步骤和预期结果 | 本轮覆盖 |
| --- | --- | --- |
| 办公室 | 左键旋转、右键平移、滚轮缩放。选择伙伴，在任务面板安排任务，验证工作、思考、完成和重置。通过通知回到任务，通过设置更改速度和暂停状态。点击后墙分区打开该区资料。 | 前端实点分区，浏览器验证任务状态、共享对话入口和动画设置，场景与拾取单测 |
| 总控台 | 建两个会话并选不同伙伴。发送普通消息和书墙问题，检查流式状态、来源、会话隔离和刷新恢复。测试停止、重试、附件。 | 前端实点演示问答，HTTP 通过鉴权、幂等、附件、SSE、来源、历史、停止和重试 |
| 知识星球 | 打开内容列表，读取热榜，搜索再返回热榜。切换环绕、星空、书墙连线、世界地图。在地图切换地区，检查有数据和空结果。将文章摘要送到写作台。 | 模拟知乎和 BBC 覆盖视图、热榜、搜索、地区及空列表。真实上游内容未接入 |
| 书墙与图谱 | 打开分区、搜索资料、打开书本并关闭。新增一篇带标签的文本，编辑标题、分区和标签。点图谱节点，建立和取消关联，查看关联节点并关闭卡片。重载确认数据仍在，删除测试资料。 | 前端实点自然知识分区、月相及关闭，自动验证关系增删、资料迁移和编辑同步 |
| 写作台 | 从书墙导入一篇，再建空白文档。输入正文，检查自动保存和字符数。重载确认内容。验证 Markdown 导入、导出和备份，插入标题、表格、图片，拖动段落，切换阅读和编辑。将草稿存入书墙，再打开确认新版内容。 | 前端实点导入和草稿恢复，浏览器验证自动保存、字符数、Markdown、图文顺序及书墙同步 |
| 阅读记忆 | 选择跨段文字并高亮，创建书签和回顾，检查相关白板卡片。阅读侧栏发起对话，切到总控台检查是否共享会话。用手机宽度检查入口。 | 浏览器用例覆盖高亮、书签、前文上下文、白板卡片、共享会话和移动宽度 |
| 看山分身 | 从写作台发送文章到分身。运行结构分析、观点提取和摘要，查看输入与输出。将结果写回 BlockNote，编辑后刷新。检查工作流错误提示并重试。 | 浏览器模拟模型验证工作流和写回；后端测试验证路由 |
| Chrome 导入 | 先按页面提示安装阅读扩展，在文章标签页用扩展读取，再在总控台点「立即拉取已读取文章」。展开附件并在写作台打开，核对标题和图文顺序，刷新后比对书墙。 | 模拟扩展消息覆盖两处入口和图文顺序，扩展另有 12 项单测 |
| 后端知识与检索 | 用测试文本、PDF、DOCX、PPTX 样例检查文档解析、原件、隔离、来源和失败提示。使用单独库检查状态、记忆去重、导入导出、检索和重启恢复。 | 后端测试覆盖上传、解析、分类、图谱、检索、记忆、工作流和 SQLite 持久化。现场文档兼容、真实向量检索及外部账号联调留待真实服务阶段 |
| 独立静态版 | 生成两个 HTML，检查场景和页面脚本，确认在线内容入口给出静态模式提示。 | 静态构建和测试检查内嵌脚本及后端地址。Vite 生产构建通过，仍有包体大小警告 |

## 本轮结果

- JavaScript 语法与导入检查通过，生产构建通过。默认前端单测 95 项和扩展单测 12 项全过。进入总控台后的本地 HTTP 链路验证通过。
- 扩展 JavaScript 套件 98 项通过、1 项失败，后端套件 180 项通过、3 项失败、1 项跳过。4 项失败均为读取缺失的需求文档，分别是 `Personal_Agent_Memory_Module_PRD_v1.0.md` 和 `docs/memory-retrieval-observability-prd.md`。跳过项为 Windows PowerShell 测试。
- 浏览器端到端 4 组通过，覆盖办公室和导航、知识星球与图谱、Chrome 导入、写作台到分身、共享会话和移动端。BlockNote 编辑器用例通过跨段高亮、表格、Markdown 导入和模拟 AI 确认插入，最终卡在拖动后的排序断言。
- 拖动复现步骤为打开较长资料，切至编辑，悬停段落左侧拖柄，将区块拖到另一段附近。期望区块位置变化且保留 ID。单独续跑后续步骤时，跨文档和刷新仍可找到正文，但刷新后的首段 ID 校验失败。按手册复测实际鼠标拖动及刷新后书签定位，两项留作回归。
- 本轮修复写作台加载时提前点击编辑无响应、已保存正文的字符计数过期、Node 读取地图 JSON 失败、静态导出引用服务端地址。同步更新测试，以新版 Chrome 扩展引导为准，并给空白文档和图谱交互添加回归覆盖。

## 真实服务按功能配置

先复制 `apps/api/.env.example` 为 `apps/api/.env`。密钥只保存在服务端环境。推荐先使用独立测试数据库和虚构资料。

| 用途 | 配置及获取方式 |
| --- | --- |
| 总控台真实 AI 对话，也可用于正式模型流程 | 在阿里云百炼开通与项目端点同区域的模型服务。在对应工作空间创建 API Key，写入 `DASHSCOPE_API_KEY`，按模板保留或设置模型与端点。仅验证真实聊天可运行 `python scripts/dev_local.py --local-model`，继续使用 SQLite。[百炼 API Key 指南](https://help.aliyun.com/zh/model-studio/get-api-key) |
| 正式数据库、长期记忆和向量索引 | 创建一个 PostgreSQL 测试库，安装并启用 pgvector，连接串填入 `DATABASE_URL`，采用模板的 `postgresql+psycopg://` 格式。数据库管理员可预先启用 `vector` 扩展。项目 Docker 配置也可用于搭建测试数据库。[PostgreSQL 下载](https://www.postgresql.org/download/) · [pgvector 安装](https://github.com/pgvector/pgvector) |
| 应用后端访问鉴权 | 本机执行 `openssl rand -hex 32`，将随机值写入 `API_TOKEN`。此值由项目自行生成。模型密钥、数据库连接串与此令牌配置完毕后运行 `python scripts/dev_local.py --cloud`。 |
| 知乎热榜与搜索 | 在知乎数据开放平台登录，确认已有项目或申请访问对应接口，将平台提供的访问密钥写入 `ZHIHU_ACCESS_SECRET`。如果个人账号看不到凭据入口，请项目负责人确认已有授权与交接方式，权限和审批以平台页面为准。[知乎数据开放平台](https://developer.zhihu.com/) |
| BBC 世界地图新闻 | 代理读取 BBC 公共 RSS，需要服务端能访问 RSS 源，无 API 密钥。 |
| Chrome 原文导入 | 常规路径使用页面提供的 `reading-extension.zip`，解压后在 Chrome 的扩展管理页启用开发者模式并加载。只在使用本机 Playwriter 备用集成时安装对应扩展、启动服务并批准标签页。[Playwriter](https://playwriter.dev/) |
| PowerPoint 原版阅读 | 安装 LibreOffice，将 `soffice` 加入 PATH，或设置 `LIBREOFFICE_PATH`。无需云服务密钥。[LibreOffice 下载](https://www.libreoffice.org/download/) |

取得上述配置后，在测试库分别验证真实问答与引用、向量索引和重启持久化、知乎热榜与搜索、浏览器扩展权限、BBC RSS，以及 PowerPoint 原版显示。一项一项关闭配置可验证对应的降级提示。
