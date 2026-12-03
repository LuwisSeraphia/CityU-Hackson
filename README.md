# 知乎 · 刘看山的知识星球办公室

使用原生 JavaScript（ES Modules）、Three.js、HTML、CSS 和 Vite 构建的交互式 2.5D Agent 办公室。

## 环境要求

- Node.js 22.13 或以上。
- PowerPoint 原版阅读需要安装 LibreOffice。后端会寻找 PATH 中的 `soffice`，Windows 也支持默认安装目录。自定义位置可设置 `LIBREOFFICE_PATH` 指向可执行文件。
- npm（随 Node.js 安装）。
- 支持 WebGL 2 的 Chrome、Edge 或 Firefox，启用硬件加速。
- 首次安装依赖时需要访问 npm 仓库。

## 完整前后端最小框架

已安装依赖后，在 `hackson-cityu` 环境运行：

```bash
python scripts/dev_local.py --demo
```

启动前端、后端与持久化 SQLite 联调库，不需要模型密钥。页面明确标注“本地联调模式”，回答不是云端 AI。配置百炼与 PostgreSQL 后可使用 `--cloud`。运行、测试和人工验收见 [最小框架说明](docs/minimal-chat-framework.md)。

## 下载并启动

```bash
git clone https://github.com/LuwisSeraphia/CityU-Hackson.git
cd CityU-Hackson
npm install
npm run dev
```

如果已经在本项目目录中，直接从 `npm install` 开始。

浏览器打开终端显示的地址，默认是 **http://localhost:5173**。端口被占用时 Vite 会选择下一个可用端口，请以终端输出为准。停止服务按 `Ctrl+C`。

指定端口：

```bash
npm run dev -- --port 3000
```

## 知乎开放平台配置

知识星球的知乎热榜和站内搜索使用仓库自带的服务端代理。前端分别请求 `/api/zhihu/hot` 和 `/api/zhihu/search?q=关键词`，代理在 `scripts/localZhihuApi.mjs` 中，由 `vite.config.js` 加载。

1. 如果还没有 `apps/api/.env`，将 `apps/api/.env.example` 复制为 `apps/api/.env`。
2. 在 `apps/api/.env` 中填写 `ZHIHU_ACCESS_SECRET`。已有配置的用户可以保留原文件。也可以在启动服务的进程环境中设置同名变量。
3. 重启 `npm run dev`，打开「知识星球」，刷新热榜或搜索一个关键词。构建后也可用 `npm run preview -- --host 127.0.0.1` 在本机验证。

上传 GitHub 时，提交 `apps/api/.env.example`、`vite.config.js` 和 `scripts/localZhihuApi.mjs`。模板里的密钥字段保持为空，实际 `.env` 已由 Git 忽略。部署时在服务端环境中设置密钥，避免使用会暴露给浏览器的 `VITE_` 前缀。纯静态托管（例如 GitHub Pages）需要另有服务端处理这两个接口。

## 构建与检查

```bash
npm run check   # JavaScript 语法及相对导入检查
npm test        # 状态、对话存储、模型、拾取、知识检索和走动测试
npm run build   # 生产构建，输出 dist/
npm run preview # 预览生产构建，默认 http://localhost:4173
```

`npm run preview` 前先执行 `npm run build`。部署时将 `dist/` 交给静态网站服务器，不要直接双击 HTML 文件。项目采用相对资源路径，支持静态子目录部署。

## 使用方式

### 办公室

- 左键拖动旋转，右键拖动平移，滚轮缩放。
- 点击 Agent、角色标签或右侧团队成员打开任务面板。
- 输入任务并发送，对应伙伴切换为工作状态；可继续工作、思考、完成或重置。
- 点击任务卡可返回对应伙伴。
- 底部支持动画暂停、变速和视角重置。
- 空闲 Agent 会随机离座、短暂停留后返回；正在工作、思考、被选中或取书的伙伴不会主动闲逛。新任务优先于闲逛。
- 后墙为五区模块化知识墙：人文知识、生活常识、自然知识、技术与创造、待整理。三维分区和下方触控入口都可进入对应知识页，数量直接读取现用知识库。工位及小岛尺寸保持不变。

### 对话与历史

侧边栏点击“新建对话”创建独立会话，办公室折叠，主区域显示消息及对应 Agent 头像。支持选择伙伴、Enter 发送、Shift+Enter 换行。第一条消息自动成为会话标题；侧边栏历史可恢复消息和草稿，点击“返回办公室”展开场景。

### 本地知识库与取书

1. 点击三维知识墙分区或场景下方入口，直接进入该区图书馆；书墙总入口和侧边栏“知识书墙”可进入现有知识页。
2. 添加文本资料，或导入 TXT / Markdown。分区数量与三维书籍实时更新；每区最多展示 16 本书，准确数量仍完整显示。知识图谱与图书馆均支持同一分区筛选。
3. 在知识区选择 Agent 并输入检索问题；也可在对话中勾选“调用图书墙知识区”。
4. 命中资料后，对应 Agent 沿过道去书墙取书，携书返回工位。结果包含书名、原文片段和来源偏移；对话调用的结果会保存到该会话。

知识图谱用实线连接分区与知识点，用虚线连接共享标签与知识点。可拖动画布或节点、缩放、点击节点居中放大，并沿关联跳到其他节点。每页最多显示 24 个知识点，优先显示当前页关联最多的 12 个共享标签。点击共享标签后，可筛出当前分区或全部分区中的同标签知识。

浏览器中的知识资料继续由 `KnowledgeStore` 保存。图谱接口只处理当前页的编号、标题、分区和标签，以及用于识别跨页关联的标签键；后端不可用时，图谱在浏览器中生成。编辑时主动点击「建议标签」，本地后端会用标题和前 6000 字正文匹配已有标签，并标出命中位置。建议由用户选择，保存后才更新资料。删除或重命名默认分区后，对应三维入口显示“分区已移除”，资料按原分区规则保留。

当前知识检索采用本地关键词匹配，按 480 字符分段、360 字符步长检索。单份资料最多 10 万字符，导入文件限制为 400KB。没有命中时不会播放取书动画。

### 知乎网页窗口

点击“本地知识库 → 知乎网页”，右侧打开知乎风格窗口。展开“网页设置”填写标题、HTTPS 知乎网址及可选正文。支持搜索保存的标题及正文、阅读全文、返回列表、打开原文和移除网页。

只有添加了正文的网页参与知识检索。仅保存 URL 时作为书签，不自动抓取网页，也不代表已读取远程内容。

### 其他侧边栏功能

- **设置**：调整动画速度和播放状态。
- **通知**：查看本次会话中的任务记录。

## 数据与功能边界

| 数据 | 保存位置 | 刷新后 |
| --- | --- | --- |
| 新版对话消息 | 后端数据库，浏览器镜像缓存 | 保留 |
| 草稿、旧版演示对话 | 当前浏览器 localStorage | 保留 |
| 知识资料、知乎链接与正文 | 当前浏览器 localStorage | 保留 |
| 办公室任务状态、临时文件预览 | 内存 | 清除 |

清除网站数据会移除本地保存的资料；知识墙和草稿在不同浏览器或端口之间不共享。后端对话仍可在连接同一后端后恢复。隐私模式或存储空间不足时可能只能在当前会话内保存。

聊天已接后端运行、状态流、历史和引用。云模式使用后端模型；显式联调模式使用确定性回答。Token 为界面估算，办公室手动操作仍为本地演示。真实云端调用需配置并验收。

## 项目结构

```text
index.html                 主页面
vite.config.js             开发与构建配置
src/
  main.js                  初始化、导航与模块联动
  style.css                页面布局、对话与知识阅读窗口
  state/                   任务状态与对话持久化
  knowledge/               本地知识检索、知乎链接与资料管理
  ui/                      侧边栏、任务、聊天和状态面板
packages/tree-js/          独立 Three.js 包（@cityu/tree-js）
  src/core/                渲染、正交摄像机与动画循环
  src/world/               办公家具、角色、书墙及行走路线
  src/interaction/         角色射线拾取与拖动区分
  examples/                不依赖业务前端和后端的演示页
scripts/check.mjs          语法与导入检查
tests/                     自动化测试
screenshoots/              界面和角色参考素材
dist/                      构建产物，不纳入 Git
```

独立调试 3D 办公室：`npm run dev:tree`。包入口、接入方法和控制点见 [packages/tree-js/README.md](packages/tree-js/README.md)。

## 常见问题

- **`vite: not found`**：先在项目根目录执行 `npm install`。
- **安装提示 `EAI_AGAIN`**：检查当前终端的网络、DNS 及 npm 仓库访问。
- **场景空白或提示 WebGL 不可用**：更新浏览器，启用硬件加速并刷新页面。
- **写文件时报 `Read-only file system`**：检查开发工具的工作区挂载权限；修改文件权限无法修复只读挂载。
- **找不到历史对话**：确认使用相同浏览器和相同地址端口，且没有清除网站数据。

## Git 远程

仓库地址：<https://github.com/LuwisSeraphia/CityU-Hackson>

```bash
git remote -v
```

提交与推送使用当前仓库的 Git 配置；请在本机完成 GitHub 认证。

## 合并后的前后端边界

唯一前端为根目录 `index.html`、`src/` 和 `vite.config.js`（知乎 / Three.js）。拉取仓库中的 Next.js / React 前端 `apps/web/` 已移除，根目录 npm 命令运行知乎前端，Three.js 引擎通过 npm workspace 包 `@cityu/tree-js` 引用。

拉取的 FastAPI 后端 `apps/api/`、数据库配置 `infra/` 和相关脚本保留。后端安装与启动见 [本地配置说明](docs/local-setup.md)。当前知乎前端已连接后端聊天、运行状态、取消、重试、历史与引用。主办公室与独立预览已使用带骨骼的刘看山模型；点击伙伴会点头，角色面板支持点头／原地挥手，默认允许自由走动。知识墙仍在本地保存，选中的节选可通过会话附件传给后端；AI 分区可单独调用后端。完整启动见最小框架说明。不要将后端 API_TOKEN、模型密钥或数据库密码放入前端的 VITE 环境变量。

仓库中的 DESIGN.md、PRODUCT.md、UX-CONTRACT.md 及部分 PRD / 验收记录为拉取后端时附带的历史材料，不代表当前知乎界面的实现状态。


### 知乎侧边栏与阅读扩展

“知乎网页”页面提供阅读扩展连接入口。首次在 Chrome 加载扩展后，点击“打开知乎并连接”，在连接标签页正常阅读独立回答，返回侧边栏即可查看 DOM 诊断，或手动点击读取。保存操作复用现有本地知识区，不会自动上传后端。首次安装包可直接在页面下载；`npm run dev` 和 `npm run build` 会先构建 `@cityu/reading-extension` 并生成安装包。首次手动加载、正常知乎登录仍需用户完成。详见 `packages/reading-extension/README.md`。
