<p align="center">
  <img src="assets/logo.png" alt="Agent Context Bridge" width="256" />
</p>

# Agent Context Bridge

Ponte entre agentes de coding (Claude Code, Codex, OpenCode, Devin, Cursor,
Windsurf, Antigravity…) e ADEs (como o Orca): **uma fonte canônica de contexto**
— bootstrap, napkins, regras — entregue a qualquer agente pelo mecanismo nativo
de cada harness.

## Como funciona

Você edita um arquivo só (`~/.agents/agent-bootstrap.md`, ou o bundled
`src/context/bootstrap.md` como fallback). O plugin entrega esse conteúdo por
**quatro mecanismos complementares**, cobrindo todos os caminhos pelos quais um
agente pode nascer:

```
~/.agents/agent-bootstrap.md          ← fonte canônica (edite só aqui)
        │
        ├─ 1. Bindings nativos (sync)      → regras auto-carregadas, SessionStart
        │                                     hooks, instructions e MCP configs
        │                                     de cada harness (~/.cursor, ~/.claude,
        │                                     ~/.codex, ~/.gemini, opencode.json…)
        │
        ├─ 2. Hooks do Orca                → agent.prompt.before: envelope com o
        │                                     bootstrap no topo do prompt
        │                                   → agent.launch.before: ponteiro curto
        │                                     no --prompt do CLI + env
        │                                     AGENT_CONTEXT_BOOTSTRAP=<path>
        │                                   → terminal.send: fallback p/ launch
        │                                     prompts entregues via PTY
        │
        ├─ 3. MCP server (src/mcp-server.mjs) → tool read_agent_context +
        │                                        resource context://canonical;
        │                                        entregue pelo Orca a toda sessão
        │                                        que ele lança (terminal E chat
        │                                        structured) e registrado nos
        │                                        configs globais p/ CLIs manuais
        │
        └─ 4. Workspace (opt-in)           → .agents/agent-context.md escrito em
                                             worktree/folder novo, apontando pro
                                             bootstrap canônico
```

### Por que quatro, e não um

Cada mecanismo cobre um caminho que os outros não alcançam:

| Como o agente nasce | Como o contexto chega |
|---|---|
| `orca agent launch` (terminal) | MCP na sessão + ponteiro no `--prompt` + env var |
| `orca agent launch` (chat structured) | MCP na sessão (não há hook nesse pipeline) |
| Dispatch / issue→prompt / `orca terminal send` | Envelope no prompt via `agent.prompt.before` |
| CLI rodado à mão (`agy`, `opencode`, `claude`…) | MCP registrado no config global do harness |
| Qualquer sessão, qualquer harness | Bindings de arquivo (o agente lê o bootstrap sozinho) |

Regras que o plugin segue:

- **Nunca envelopa texto que uma pessoa digitou** — os hooks só veem prompts
  submetidos pelo Orca, e `terminal.send` só toca terminais recém-lançados.
- **Idempotente** — o sync só repara o que falta; re-rodar não duplica nada.
- **Sem deps de rede** — o MCP server é stdio JSON-RPC puro, zero dependências.
- **WSL/SSH** — injeção de env e escrita de arquivo são puladas quando o path
  não é local (um path Windows seria lixo num runtime remoto).

### O MCP server

`src/mcp-server.mjs` expõe, lendo o bootstrap canônico a cada chamada:

- **Tool `read_agent_context`** — o agente chama e recebe o markdown inteiro
  (instrução: chamar uma vez no início da sessão).
- **Resource `context://canonical`** — o mesmo conteúdo como resource MCP.

No Orca, o manifest declara `contributes.mcpServers` e o host entrega o server
a todas as sessões lançadas. O sync escreve o mesmo server (path auto-localizado
via `import.meta.url`) nos `mcpServers` dos configs globais — então até um `agy`
ou `opencode` rodado manualmente ganha a tool.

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

## UI

- **Status bar `ACB N/M`** — N bindings vivos de M totais; hover lista cada
  binding com status (✓/–/!); clique re-roda o sync.
- **Painel "Context Bridge"** (sidebar direito) — detalhe completo: path de cada
  binding, fonte e tamanho do contexto, modo de injeção, terminais já injetados.
  Atualiza ao vivo a cada injeção.
- **Comandos** — `Agent Context Bridge: Sync bindings` e `Show status` na
  command palette.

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
