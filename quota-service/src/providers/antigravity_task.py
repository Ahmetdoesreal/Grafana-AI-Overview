"""Run a text-only Antigravity SDK task and return its final answer as JSON."""

import asyncio
import json
import os
import sys
from pathlib import Path


async def main():
    try:
        from google.antigravity import Agent, CapabilitiesConfig, LocalAgentConfig
    except ImportError:
        print("Antigravity SDK eksik. google-antigravity paketini kurun.", file=sys.stderr)
        return 1

    model = os.environ.get("ANTIGRAVITY_MODEL")
    options = {"model": model} if model else {}
    config = LocalAgentConfig(
        capabilities=CapabilitiesConfig(enabled_tools=[], enable_subagents=False),
        app_data_dir=str(Path.cwd() / "antigravity-data"),
        **options,
    )
    async with Agent(config) as agent:
        response = await agent.chat(sys.stdin.buffer.read().decode("utf-8"))
        print(json.dumps({"text": await response.text(), "model": model or "Antigravity"}))
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
