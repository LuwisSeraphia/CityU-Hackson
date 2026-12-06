"""Run frontend + backend together; demo mode is explicit and separate from cloud config."""

import argparse
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--demo",
        action="store_true",
        help="Explicit local SQLite integration mode, no model calls",
    )
    mode.add_argument(
        "--cloud",
        action="store_true",
        help="Use apps/api/.env, PostgreSQL and the configured model",
    )
    mode.add_argument("--local-model", action="store_true", help="Use the chat model with the local SQLite library")
    parser.add_argument("--env-file", type=Path, default=ROOT / "apps/api/.env")
    parser.add_argument("--port", type=int, default=5173)
    parser.add_argument("--api-port", type=int, default=8000)
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=None,
        help="Persistent demo data directory",
    )
    args = parser.parse_args()
    if args.port == args.api_port or not all(
        1024 <= p <= 65535 for p in (args.port, args.api_port)
    ):
        parser.error("请选择两个不同的 1024—65535 端口。")
    npm = shutil.which("npm")
    if not npm or not (ROOT / "node_modules/vite").exists():
        parser.error("请先激活 Conda 环境并在项目根目录执行 npm ci。")
    try:
        import uvicorn  # noqa: F401
        from dotenv import dotenv_values
    except ImportError:
        parser.error("请先安装 apps/api/requirements.lock 中的 Python 依赖。")
    env = dict(os.environ)
    if args.demo or args.local_model:
        data = (args.data_dir or ROOT / "apps/api/.data/local-demo").resolve()
        data.mkdir(parents=True, exist_ok=True)
        demo_env = data / ".env"
        legacy_token = data / "api-token"
        if not demo_env.exists():
            token = (
                legacy_token.read_text(encoding="utf-8").strip()
                if legacy_token.is_file()
                else secrets.token_hex(32)
            )
            if not re.fullmatch(r"[0-9a-fA-F]{64}", token):
                parser.error("旧联调令牌格式不符，未迁移。")
            with demo_env.open("x", encoding="utf-8") as file:
                file.write(f"API_TOKEN={token}\n")
            demo_env.chmod(0o600)
        token = dotenv_values(demo_env).get("API_TOKEN")
        if not token:
            parser.error("本地联调的 .env 缺少 API_TOKEN。")
        if legacy_token.is_file() and legacy_token.read_text(encoding="utf-8").strip() == token:
            legacy_token.unlink()
        env["API_TOKEN"] = token
        env["LOCAL_DEMO_DB"] = str(data / "chat.sqlite")
        env["LOCAL_CHAT_MODEL_ENABLED"] = "1" if args.local_model else "0"
        if args.local_model:
            values = {**dotenv_values(args.env_file), **os.environ}
            for name in ("DASHSCOPE_API_KEY", "QWEN_BASE_URL", "CHAT_MODEL"):
                if values.get(name):
                    env[name] = values[name]
            if not env.get("DASHSCOPE_API_KEY"):
                parser.error("Missing DASHSCOPE_API_KEY")
        app = "app.local_demo:app_factory"
    else:
        values = {**dotenv_values(args.env_file), **os.environ}
        if not all(
            values.get(k) for k in ("API_TOKEN", "DATABASE_URL", "DASHSCOPE_API_KEY")
        ):
            parser.error(
                "云模型模式需要在 apps/api/.env 配置 API_TOKEN、DATABASE_URL 和 DASHSCOPE_API_KEY。"
            )
        env.update({k: str(v) for k, v in values.items() if v is not None})
        app = "app.main:app"
    for port in (args.port, args.api_port):
        try:
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", port))
        except OSError:
            parser.error(
                f"端口 {port} 不可用，请停止占用服务或指定其他 --port / --api-port。"
            )
    env["AGENT_API_URL"] = f"http://127.0.0.1:{args.api_port}"
    api_cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        app,
        "--app-dir",
        str(ROOT / "apps/api"),
        "--host",
        "127.0.0.1",
        "--port",
        str(args.api_port),
        "--no-access-log",
    ]
    if args.demo or args.local_model:
        api_cmd.append("--factory")
    children = []
    try:
        children.append(subprocess.Popen(api_cmd, cwd=ROOT, env=env))
        import urllib.request

        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(100):
            if children[0].poll() is not None:
                raise RuntimeError("后端启动失败，请查看上方提示。")
            try:
                with opener.open(
                    env["AGENT_API_URL"] + "/api/v1/health/ready", timeout=0.5
                ) as response:
                    import json

                    health = json.load(response)
                if not health["database"] or not health["api_token_configured"]:
                    raise RuntimeError(
                        "后端未就绪：" + (health.get("message") or "请检查配置。")
                    )
                if not health["worker_required"] or health["worker"]:
                    break
            except (OSError, ValueError):
                time.sleep(0.1)
        else:
            raise RuntimeError("等待后端启动超时。")
        children.append(
            subprocess.Popen(
                [npm, "run", "dev", "--", "--port", str(args.port), "--strictPort"],
                cwd=ROOT,
                env=env,
            )
        )
        label = "本地联调模式（非云模型）" if args.demo else "云模型模式"
        print(
            f"\n{label}：http://127.0.0.1:{args.port}，按 Ctrl+C 同时停止前后端。\n",
            flush=True,
        )
        while all(child.poll() is None for child in children):
            time.sleep(0.2)
        raise RuntimeError("一个服务已退出，正在停止另一个服务。")
    except KeyboardInterrupt:
        pass
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    finally:
        for child in children:
            if child.poll() is None:
                child.terminate()
        for child in children:
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
