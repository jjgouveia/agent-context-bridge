# Agent Context Bridge

Ponte entre agentes de coding (Claude Code, Codex, OpenCode, Devin, Cursor,
Windsurf, Antigravity…) e ADEs (como o Orca): **uma fonte canônica de contexto**
— bootstrap, napkins, regras — entregue a qualquer agente pelo mecanismo nativo
de cada harness.

## As três camadas

```
src/context/bootstrap.md            ← fonte canônica (edite só aqui)
        │
        ├─ Orca plugin (este repo)     → injeção upstream:
        │   agent.prompt.before        → envelope de contexto no prompt
        │   agent.launch.before        → env AGENT_CONTEXT_BOOTSTRAP=<path>
        │   workspace.create.after     → .agents/agent-context.md (opt-in)
        │   comando "Sync bindings"    → grava/repara os bindings nativos
        │
        └─ cli/sync-agent-context.py   → standalone p/ quem não usa Orca:
            escreve pointers nos arquivos que cada harness auto-carrega
            (~/.cursor/rules, ~/.claude/CLAUDE.md, ~/.codex/AGENTS.md,
            opencode.json instructions, SessionStart hooks, GEMINI.md…)
```

## Install (Orca)

```bash
orca plugin install jjgouveia/agent-context-bridge --json
```

Requires approval (`trusted-worker`): it intercepts agent prompts/launches and
runs binding sync on your machine. Review `orca plugin inspect` output first.

## Install (no Orca)

```bash
python cli/sync-agent-context.py        # grava todos os bindings
```

Then edit `~/.agents/agent-bootstrap.md` — it's the deployed canonical file.

## Settings (Settings → Plugins → Agent Context Bridge)

| Key | Default | O que faz |
|---|---|---|
| `injectPrompts` | `first-per-terminal` | quando injetar: primeiro prompt por terminal, só launches, todo prompt automatizado, ou nunca |
| `writeWorkspaceFile` | `false` | escreve `.agents/agent-context.md` em worktree/folder workspace novo |
| `contextPath` | _(vazio)_ | path absoluto pro bootstrap; vazio = `~/.agents/agent-bootstrap.md` → fallback bundled |

## O que NÃO passa pelo hook

- Prompts que **uma pessoa digita** (chat ou terminal) — o hook só vê prompts
  submetidos pelo Orca (launch, dispatch, issue→prompt, `orca terminal send`).
- Launches em WSL/SSH/`runtime:` — injeção de env e escrita de arquivo são
  puladas quando o path não é local.

## Bindings (o que `sync` escreve)

| Harness | Mecanismo | Alvo |
|---|---|---|
| Cursor + Devin | regras globais + MCP | `~/.cursor/rules/agent-bootstrap.mdc`, `~/.cursor/mcp.json` |
| Windsurf | global rules + MCP | `~/.codeium/windsurf/memories/global_rules.md`, `~/…/mcp_config.json` |
| Claude Code | `SessionStart` hook + `CLAUDE.md` + MCP | `~/.claude/settings.json`, `~/.claude.json` |
| Codex | `SessionStart` hook + `AGENTS.md` | `~/.codex/hooks.json` |
| OpenCode | `instructions` + `AGENTS.md` + MCP | `~/.config/opencode/opencode.json` |
| Antigravity/Gemini | global instructions + MCP | `~/.gemini/GEMINI.md`, `~/.gemini/config/mcp_config.json` |

Todos os bindings MCP apontam para o `src/mcp-server.mjs` bundled (path
auto-localizado via `import.meta.url`) — serve `read_agent_context` +
`context://canonical` a qualquer harness que rode à mão, sem passar pelo Orca.

## Desenvolvimento

```bash
orca plugin dev watch . --json   # hot-reload + logs
orca plugin test . --json        # testes do worker (hooks)
orca plugin validate . --json    # manifest check
npx tsc -p .                     # typecheck
```

## Publicar

Bump `version` em `orca-plugin.json`, commit, `git tag v<x.y.z>`, push, e o
tópico `orca-plugin` no repo.

## License

MIT
