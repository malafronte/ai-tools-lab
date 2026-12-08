# OpenCode Orchestrator (Antigravity Plugin)

Plugin portatile per orchestrare **OpenCode CLI** come subagente da Antigravity tramite server MCP stdio (`uv run --quiet`), esponendo **17 tool MCP** per esecuzione headless, comandi slash (`/review`, `/init`, `/goal`), skill, plugin RPC e worktree Git.

- **Configurazione provider, modelli, default e free**: [config.json](./config.json)
- **Server MCP**: [server/opencode_mcp_server.py](./server/opencode_mcp_server.py)
- **Skill operativa**: [skills/opencode-orchestrator/SKILL.md](./skills/opencode-orchestrator/SKILL.md)
- **Subagente proxy**: [agents/opencode-worker.md](./agents/opencode-worker.md)
- **Regola di orchestrazione**: [rules/AGENTS.md](./rules/AGENTS.md)
