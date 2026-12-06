# Docker 服务器部署指南

本项目已整理为三容器 Docker Compose 架构：

- `postgres`：`pgvector/pgvector:pg17`（向量检索 + 持久化数据库）
- `api`：FastAPI 后端（Python 3.12 + Playwright Chromium 无头网页抓取 + Node 22 & `playwright-core` 支持 Playwriter）
- `web`：生产前端与网关（Vite 构建产物 + 知乎开放平台 `/api/zhihu/*` + BBC 新闻 `/api/news/world` + 服务端 `API_TOKEN` 鉴权代理，支持 SSE 流式输出）

## 1. 准备环境变量

```bash
cp .env.docker.example .env
```

编辑 `.env`，至少填写：
- `POSTGRES_PASSWORD`：数据库密码
- `API_TOKEN`：随机密钥（如 `openssl rand -hex 32`）
- `DASHSCOPE_API_KEY`：阿里云百炼 API Key
- `ZHIHU_ACCESS_SECRET`：知乎开放平台 Access Secret（配置后知乎热榜与站内搜索即刻生效）

## 2. 构建并启动

```bash
docker compose up -d --build
```

检查服务状态：
```bash
docker compose ps
curl http://127.0.0.1:8080/healthz
```

正常返回示例：
```json
{"ok":true,"zhihuConfigured":true,"apiConfigured":true}
```

## 3. 接入 Playwriter（浏览器当前登录标签页抓取）

`api` 容器内置了 Node 22 与 `playwright-core`，通过 `PLAYWRITER_CDP_URL` 连接 Playwriter 中继（默认 `ws://host.docker.internal:19988/cdp`）：

- **本机 Docker 部署**：直接在本机 Chrome 启动 Playwriter 扩展与中继即可，容器会通过 `host.docker.internal:19988` 访问。
- **远程 Linux 服务器部署**：在你本地电脑建立一条 SSH 反向隧道，将本机 Playwriter 的 `19988` 端口映射到服务器：
  ```bash
  ssh -N -R 19988:127.0.0.1:19988 user@your-server-ip
  ```
  如服务器 `GatewayPorts` 仅监听回环地址，可直接在容器里或宿主机确认 `host.docker.internal:19988` 可达，或在 `.env` 中把 `PLAYWRITER_CDP_URL` 指向中继地址。

## 4. 生产 HTTPS 建议

建议在宿主机前端放置 Nginx / Caddy 作为 TLS 反向代理转发到 `127.0.0.1:8080`（并在 `.env` 中设置 `BIND_ADDRESS=127.0.0.1`），对 `/api/v1/agent/runs/` 路径关闭代理缓冲（`proxy_buffering off;`）以保证 SSE 实时推送。
