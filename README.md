<p align="center">
  <img src="assets/logo.png" alt="Agent Context Bridge" width="256" />
</p>

# Agent Context Bridge

**English** | [Português (Brasil)](#português-brasil)

A bridge between coding agents (Claude Code, Codex, OpenCode, Devin, Cursor,
Windsurf, Antigravity…) and ADEs (like Orca): **one canonical source of context**
— bootstrap, napkins, rules — delivered to every agent through each harness's
native mechanism.

## How it works

You edit a single file (`~/.agents/agent-bootstrap.md`, with the bundled
`src/context/bootstrap.md` as fallback). The plugin delivers that content
through **four complementary mechanisms**, covering every path an agent can be
born through:

```
~/.agents/agent-bootstrap.md          ← canonical source (edit only here)
        │
        ├─ 1. Native bindings (sync)       → auto-loaded rules, SessionStart
        │                                     hooks, instructions and MCP configs
        │                                     for each harness (~/.cursor, ~/.claude,
        │                                     ~/.codex, ~/.gemini, opencode.json…)
        │
        ├─ 2. Orca hooks                   → agent.prompt.before: bootstrap
        │                                     envelope at the top of the prompt
        │                                   → agent.launch.before: short pointer
        │                                     in the CLI's --prompt + env
        │                                     AGENT_CONTEXT_BOOTSTRAP=<path>
        │                                   → terminal.send: fallback for launch
        │                                     prompts delivered over the PTY
        │
        ├─ 3. MCP server (src/mcp-server.mjs) → read_agent_context tool +
        │                                        context://canonical resource;
        │                                        delivered by Orca to every
        │                                        session it launches (terminal
        │                                        AND structured chat) and
        │                                        registered in global configs
        │                                        for manually-run CLIs
        │
        └─ 4. Workspace (opt-in)           → .agents/agent-context.md written into
                                             new worktrees/folders, pointing at
                                             the canonical bootstrap
```

### Why four, not one

Each mechanism covers a path the others can't reach:

| How the agent is born | How the context arrives |
|---|---|
| `orca agent launch` (terminal) | MCP in the session + pointer in `--prompt` + env var |
| `orca agent launch` (structured chat) | MCP in the session (no hook exists in that pipeline) |
| Dispatch / issue→prompt / `orca terminal send` | Prompt envelope via `agent.prompt.before` |
| Manually-run CLI (`agy`, `opencode`, `claude`…) | MCP registered in the harness's global config |
| Any session, any harness | File bindings (the agent reads the bootstrap itself) |

Rules the plugin follows:

- **Never wraps text a human typed** — hooks only see prompts submitted by
  Orca, and `terminal.send` only touches freshly-launched terminals.
- **Idempotent** — sync only repairs what's missing; re-running never
  duplicates anything.
- **No network dependencies** — the MCP server is pure stdio JSON-RPC,
  zero dependencies.
- **WSL/SSH** — env injection and file writes are skipped when the path isn't
  local (a Windows path would be garbage in a remote runtime).

### The MCP server

`src/mcp-server.mjs` exposes, re-reading the canonical bootstrap on every call:

- **Tool `read_agent_context`** — the agent calls it and receives the full
  markdown (instructed to call once at session start).
- **Resource `context://canonical`** — the same content as an MCP resource.

In Orca, the manifest declares `contributes.mcpServers` and the host delivers
the server to every launched session. The sync writes the same server
(self-located path via `import.meta.url`) into the `mcpServers` of global
configs — so even a manually-run `agy` or `opencode` gets the tool.

## Install (Orca)

```bash
orca plugin install jjgouveia/agent-context-bridge --json
```

Requires approval (`trusted-worker`): it intercepts agent prompts/launches and
writes bindings on your machine when you ask it to. Review `orca plugin inspect`
output first. Requires Orca ≥ 1.4.276 (`contributes.mcpServers`) and Node.js +
npm on PATH — the MCP server ships as `npx -y github:jjgouveia/agent-context-bridge`,
which downloads the package from this repo on first spawn (cached afterwards).

**Nothing is written on activation.** The plugin only inspects and reports until
you run `Agent Context Bridge: Sync bindings` (command palette) or click Re-sync
in the panel — that's the explicit consent point, and a one-time notification
points you there after install. Sync only touches harnesses actually installed
on your machine (detected by their config directories); it never creates config
folders for tools you don't have. `Agent Context Bridge: Remove bindings`
(`unsync`) reverts exactly what sync added — see [Uninstall](#uninstall).

On first sync the plugin seeds `~/.agents/agent-bootstrap.md` if the file
doesn't exist — and it doesn't start blank: it **harvests the instruction
files already on your machine** (CLAUDE.md, GEMINI.md, cursor rules, AGENTS.md
copies), dedupes them, strips self-referential pointers, and composes a
review-ready draft with provenance sections. Small fragments are migrated by
copy (breaking the circularity, since those same files become pointers);
living documents (RTK, skills, repo napkins) stay pointed-to, never copied.
If nothing exists yet, a minimal template is used instead. Sync never
overwrites an existing bootstrap.

**Verify it works:** launch any agent (terminal or chat) and ask *"do you have
a tool called `read_agent_context`?"* — or make it call the tool and check the
returned content is your bootstrap. In a terminal agent you can also look for
the absence of an "MCP server failed" chip in the UI.

## Install (no Orca)

```bash
git clone https://github.com/jjgouveia/agent-context-bridge
cd agent-context-bridge
python cli/sync-agent-context.py        # writes all bindings, seeds the bootstrap
```

Then edit `~/.agents/agent-bootstrap.md` — it's the deployed canonical file.
The CLI is standalone (stdlib only), idempotent, and safe to re-run: it repairs
missing pointers, registers the MCP server in each harness's global config
(pointing at the repo's `src/mcp-server.mjs`), and backs up every JSON file to
`.bak-agent-context-bridge` before writing. If your `claude` runs with
`CLAUDE_CONFIG_DIR`, run the CLI with the same value (see
[Claude Code and `CLAUDE_CONFIG_DIR`](#claude-code-and-claude_config_dir)).

## UI

- **Status bar `ACB N/M`** — N live bindings out of M; hover lists each binding
  with its status (✓/–/!); click re-runs the sync.
- **"Context Bridge" panel** (right sidebar) — full detail: each binding's
  path, context source and size, injection mode, terminals already injected.
  Updates live on every injection.
- **Commands** — `Sync bindings` (writes), `Show status` (read-only) and
  `Remove bindings` (unsync) in the command palette.

## Settings (Settings → Plugins → Agent Context Bridge)

| Key | Default | What it does |
|---|---|---|
| `injectPrompts` | `first-per-terminal` | when to inject: first prompt per terminal, launches only, every automated prompt, or never |
| `writeWorkspaceFile` | `false` | writes `.agents/agent-context.md` into new worktree/folder workspaces |
| `contextPath` | _(empty)_ | absolute path to your bootstrap; empty = `~/.agents/agent-bootstrap.md` → bundled fallback |

## What does NOT go through a hook

- Prompts **a person types** (chat or terminal) — hooks only see prompts
  submitted by Orca (launch, dispatch, issue→prompt, `orca terminal send`).
- Launches on WSL/SSH/`runtime:` — env injection and file writes are skipped
  when the path isn't local.

## Bindings (what `sync` writes)

| Harness | Mechanism | Target |
|---|---|---|
| Cursor + Devin | global rules + MCP | `~/.cursor/rules/agent-bootstrap.mdc`, `~/.cursor/mcp.json` |
| Windsurf | global rules + MCP | `~/.codeium/windsurf/memories/global_rules.md`, `~/…/mcp_config.json` |
| Claude Code | `SessionStart` hook + `CLAUDE.md` + MCP | `~/.claude/settings.json`, `~/.claude.json` (or `$CLAUDE_CONFIG_DIR/…`, [see below](#claude-code-and-claude_config_dir)) |
| Codex | `SessionStart` hook + `AGENTS.md` | `~/.codex/hooks.json` |
| OpenCode | `instructions` + `AGENTS.md` + MCP | `~/.config/opencode/opencode.json` |
| Antigravity/Gemini | global instructions + MCP | `~/.gemini/GEMINI.md`, `~/.gemini/config/mcp_config.json` |

Every MCP binding points at the bundled `src/mcp-server.mjs` (self-located
path via `import.meta.url`) — serving `read_agent_context` +
`context://canonical` to any manually-run harness, no Orca required.

Before any write to a JSON config, sync saves a `.bak-agent-context-bridge`
copy next to it. Text bindings are append-only (a pointer line) and never
rewritten.

### Claude Code and `CLAUDE_CONFIG_DIR`

When `CLAUDE_CONFIG_DIR` is set (e.g. `CLAUDE_CONFIG_DIR=$HOME/.claude-work`), Claude Code
reads its user config from that folder instead of `~/.claude`, and its state file
moves with it to `$CLAUDE_CONFIG_DIR/.claude.json` (verified on 2.1.346 and 2.1.347).
Sync and unsync (plugin and CLI) follow the same variable:

| `CLAUDE_CONFIG_DIR` | `CLAUDE.md` + `SessionStart` hook | MCP entry |
|---|---|---|
| unset or empty | `~/.claude/CLAUDE.md`, `~/.claude/settings.json` | `~/.claude.json` |
| set | `$CLAUDE_CONFIG_DIR/CLAUDE.md`, `$CLAUDE_CONFIG_DIR/settings.json` | `$CLAUDE_CONFIG_DIR/.claude.json` |

- When the variable is set, `~/.claude` and `~/.claude.json` are left untouched.
- A leading `~` in the value is expanded by the bridge. Claude Code itself does
  **not** expand a literal `~` that reached it inside quotes
  (`CLAUDE_CONFIG_DIR="~/.claude-work"`), so prefer `$HOME/...` or an absolute path.
- Sync is idempotent: re-running it with the same value changes nothing.
- The CLI's Claude hook is now the POSIX `cat` command off Windows. Older versions
  wrote a `cmd.exe` hook on every OS, so it never ran on Linux/macOS; re-running
  the CLI repairs that hook in place.

**Why it matters.** On Claude Code 2.1.347, with `CLAUDE_CONFIG_DIR` set and the
repo inside `$HOME`, `~/.claude/CLAUDE.md` and the global rules silently stopped
reaching the request (exit 0, empty stderr; 2.1.346 still sent them). Older
bridge versions wrote only to `~/.claude` / `~/.claude.json`, so the pointer, the hook
and the MCP entry never reached the session either. With the current version,
the global `CLAUDE.md` content (via the bootstrap + hook), the `agent-bootstrap.md`
pointer and the `read_agent_context` tool reach the session again.

**Recommendations.**

- Run sync with the **same** `CLAUDE_CONFIG_DIR` value your `claude` runs with. A
  process without the variable in its environment (e.g. an Orca worker started
  from a shell that doesn't export it) keeps writing to `~/.claude`:

  ```bash
  CLAUDE_CONFIG_DIR="$HOME/.claude-work" python cli/sync-agent-context.py
  ```

- Pin your Claude Code version and upgrade deliberately; config loading has
  changed between patch releases.
- Keep a canary: a harmless rule in the bootstrap (e.g. "reply with CANARY-OK
  when asked for the canary") and a quick `claude -p` check after every upgrade
  or sync, to confirm the rule actually reached the model.

**Known limits** (tracked in [#3](https://github.com/jjgouveia/agent-context-bridge/issues/3)):

- `~/.claude/rules/` is **not** managed by the bridge. Rules there are not copied
  to `$CLAUDE_CONFIG_DIR`; move what must reach every agent into the bootstrap.
- The content of `~/.claude/CLAUDE.md` (and `$CLAUDE_CONFIG_DIR/CLAUDE.md`) is only
  harvested when `~/.agents/agent-bootstrap.md` is **created**. If the bootstrap
  already exists, later edits to those files are not copied back; edit the
  bootstrap instead.
- `settings.json` and `.claude.json` are only edited when they already exist (start
  `claude` once with the variable set, or create `settings.json` with `{}`).
- Sync must see the same `CLAUDE_CONFIG_DIR` as `claude` (see above).

## When an edit to the bootstrap reaches agents

| Delivery | Picks up changes |
|---|---|
| MCP tool/resource | immediately — the server re-reads the file on every call |
| File bindings (`AGENTS.md`, rules, `instructions`) | next session start |
| SessionStart hooks | next session start |
| Prompt envelope | only what was in the file when the prompt was sent (frozen at send time) |

So: edit the bootstrap any time; agents started later always see the latest.

## Troubleshooting

All of these were hit and solved during development:

- **"MCP server failed" chip in an agent's UI** — the server didn't spawn.
  Historically caused by a *relative* path in the manifest args (agents spawn
  MCP commands with cwd = workspace). This repo now ships `npx -y github:…`,
  which is path-independent. Check that Node.js + npm are on PATH.
- **Agent answers "no, I don't have that tool"** — either the session started
  before the MCP was registered (restart the agent/CLI), or the spawn failed
  (previous item). Sessions don't pick up MCP registration retroactively.
- **First spawn of the MCP is slow** — `npx` downloads the package from
  GitHub once per machine, then it's cached. Later spawns are instant.
- **Agent ignores the pointer in `--prompt`** — the launch pointer is one line
  by design (long envelopes with backticks/`$` break the CLI quoting); if the
  model skips it, the session still has the MCP tool and the file bindings.
- **Sync says SKIPPED for `~/.claude.json` / `opencode.json`** — those files
  are only edited if they already exist (they belong to other tools); the
  plugin never creates them. With `CLAUDE_CONFIG_DIR` set, the file checked is
  `$CLAUDE_CONFIG_DIR/.claude.json`.
- **Claude Code stopped seeing the global `CLAUDE.md`/rules (no error)** — typical
  of 2.1.347 with `CLAUDE_CONFIG_DIR` set. Update the bridge, re-run sync with the
  same `CLAUDE_CONFIG_DIR` as `claude`, and check the canary. Rules in
  `~/.claude/rules/` still won't arrive
  ([#3](https://github.com/jjgouveia/agent-context-bridge/issues/3)).
- **Claude hook never runs on Linux/macOS (CLI)** — older CLI versions wrote a
  `cmd.exe` hook everywhere; re-run `python cli/sync-agent-context.py` to repair it.

## FAQ

- **Does it wrap text I type myself?** No. Hooks only see prompts Orca
  submits (launch, dispatch, issue→prompt, `terminal send`), and the
  `terminal.send` fallback only touches terminals that just launched an agent.
- **Can I use it without Orca?** Yes — `python cli/sync-agent-context.py`
  covers all file bindings and MCP registrations. You lose only the Orca hooks
  (prompt envelope, launch env, workspace file).
- **Does it send anything anywhere?** No. No telemetry, no network calls; the
  only network touch is `npx` fetching this repo's package on first spawn.
- **Where do repo-specific rules live?** The canonical bootstrap is
  machine-global; per-repo context stays in each repo's `AGENTS.md` /
  `.cursor/rules` (the bootstrap tells agents to read those). The optional
  `.agents/agent-context.md` workspace file is opt-in.

## Uninstall

First remove the bindings, then the plugin:

```
Agent Context Bridge: Remove bindings   (command palette — the unsync command)
```

```
orca plugin uninstall jjgouveia/agent-context-bridge
```

`unsync` removes only what the plugin added: pointer lines (current and legacy
formats), the `.mdc` rule file (refuses if you edited it), the `instructions`
entry, the SessionStart hook entries, and the `agent-context-bridge` MCP server
entries — backing up every JSON before writing, never touching anything else.
The canonical `~/.agents/agent-bootstrap.md` is your content and stays; delete
it by hand if unwanted. `.bak-agent-context-bridge` files are left as a safety
net — remove them by hand too, if you like.

## Project structure

```
orca-plugin.json    manifest: hooks, commands, panels, MCP server, settings
src/worker.ts       Orca worker — hooks (prompt/launch/terminal), commands
src/sync.ts         binding engine — idempotent, 15 targets
src/seed.ts         first-run harvest: composes the bootstrap from existing files
src/mcp-server.mjs  MCP server (stdio JSON-RPC, zero deps)
src/panel.tsx       Context Bridge panel UI
src/protocol.ts    shared types (binding status, injection events)
src/context/        bundled bootstrap template
cli/                standalone Python sync (no Orca required)
docs/adr/           architecture decision records
```

Design decisions and the debugging history behind them (path-relativity
trap, workspaceId formats, why pointers and not copies in the seed) live in
[docs/adr/0001](docs/adr/0001-context-delivery-architecture.md).

## Development

```bash
orca plugin dev watch . --json   # hot-reload + logs
orca plugin test . --json        # worker tests (hooks)
orca plugin validate . --json    # manifest check
npx tsc -p .                     # typecheck
python3 -m unittest discover -s cli -p "test_*.py"   # standalone CLI tests
```

## Publish

Bump `version` in `orca-plugin.json`, commit, `git tag v<x.y.z>`, push, and
keep the `orca-plugin` topic on the repo.

---

## Português (Brasil)

Ponte entre agentes de coding (Claude Code, Codex, OpenCode, Devin, Cursor,
Windsurf, Antigravity…) e ADEs (como o Orca): **uma fonte canônica de contexto**
— bootstrap, napkins, regras — entregue a qualquer agente pelo mecanismo nativo
de cada harness.

### Como funciona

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

#### Por que quatro, e não um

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

#### O MCP server

`src/mcp-server.mjs` expõe, lendo o bootstrap canônico a cada chamada:

- **Tool `read_agent_context`** — o agente chama e recebe o markdown inteiro
  (instrução: chamar uma vez no início da sessão).
- **Resource `context://canonical`** — o mesmo conteúdo como resource MCP.

No Orca, o manifest declara `contributes.mcpServers` e o host entrega o server
a todas as sessões lançadas. O sync escreve o mesmo server (path auto-localizado
via `import.meta.url`) nos `mcpServers` dos configs globais — então até um `agy`
ou `opencode` rodado manualmente ganha a tool.

### Instalação (Orca)

```bash
orca plugin install jjgouveia/agent-context-bridge --json
```

Exige aprovação (`trusted-worker`): intercepta prompts/launches de agentes e
escreve bindings na sua máquina quando você pede. Confira `orca plugin inspect`
antes. Requer Orca ≥ 1.4.276 (`contributes.mcpServers`) e Node.js + npm no PATH —
o MCP server é distribuído como `npx -y github:jjgouveia/agent-context-bridge`,
que baixa o pacote deste repo no primeiro spawn (cacheado depois).

**Nada é escrito na ativação.** O plugin só inspeciona e reporta até você rodar
`Agent Context Bridge: Sync bindings` (command palette) ou clicar Re-sync no
painel — esse é o ponto de consentimento explícito, e uma notificação única te
aponta pra ele depois da instalação. O sync só toca em harnesses de fato
instalados na máquina (detectados pelos diretórios de config); nunca cria pasta
de config pra ferramenta que você não tem. `Agent Context Bridge: Remove
bindings` (`unsync`) reverte exatamente o que o sync adicionou — ver
[Desinstalar](#desinstalar).

No primeiro sync o plugin semeia `~/.agents/agent-bootstrap.md` se o arquivo
não existir — e não começa em branco: ele **colhe os arquivos de instrução que
já existem na sua máquina** (CLAUDE.md, GEMINI.md, rules do Cursor, cópias de
AGENTS.md), deduplica, remove ponteiros auto-referentes e compõe um rascunho
pronto pra revisão com seções de proveniência. Fragmentos pequenos são
migrados por cópia (quebrando a circularidade, já que esses mesmos arquivos
viram ponteiros); documentos vivos (RTK, skills, napkins de repo) continuam
apontados, nunca copiados. Se não existir nada ainda, usa-se um template
mínimo. O sync nunca sobrescreve um bootstrap existente.

**Verificação:** lance qualquer agente (terminal ou chat) e pergunte *"você
tem uma tool chamada `read_agent_context`?"* — ou mande chamar a tool e confira
se o conteúdo retornado é o seu bootstrap. Num agente de terminal, também vale
procurar a ausência do chip "MCP server failed" na UI.

### Instalação (sem Orca)

```bash
git clone https://github.com/jjgouveia/agent-context-bridge
cd agent-context-bridge
python cli/sync-agent-context.py        # grava todos os bindings, semeia o bootstrap
```

Depois edite `~/.agents/agent-bootstrap.md` — é o arquivo canônico publicado.
O CLI é standalone (só stdlib), idempotente e seguro de re-rodar: repara
ponteiros faltantes, registra o MCP server nos configs globais de cada harness
(apontando para o `src/mcp-server.mjs` do repo) e faz backup de todo JSON em
`.bak-agent-context-bridge` antes de escrever. Se o seu `claude` roda com
`CLAUDE_CONFIG_DIR`, rode o CLI com o mesmo valor (ver
[Claude Code e `CLAUDE_CONFIG_DIR`](#claude-code-e-claude_config_dir)).

### UI

- **Status bar `ACB N/M`** — N bindings vivos de M totais; hover lista cada
  binding com status (✓/–/!); clique re-roda o sync.
- **Painel "Context Bridge"** (sidebar direito) — detalhe completo: path de cada
  binding, fonte e tamanho do contexto, modo de injeção, terminais já injetados.
  Atualiza ao vivo a cada injeção.
- **Comandos** — `Sync bindings` (escreve), `Show status` (somente leitura) e
  `Remove bindings` (unsync) na command palette.

### Settings (Settings → Plugins → Agent Context Bridge)

| Key | Default | O que faz |
|---|---|---|
| `injectPrompts` | `first-per-terminal` | quando injetar: primeiro prompt por terminal, só launches, todo prompt automatizado, ou nunca |
| `writeWorkspaceFile` | `false` | escreve `.agents/agent-context.md` em worktree/folder workspace novo |
| `contextPath` | _(vazio)_ | path absoluto pro bootstrap; vazio = `~/.agents/agent-bootstrap.md` → fallback bundled |

### O que NÃO passa pelo hook

- Prompts que **uma pessoa digita** (chat ou terminal) — o hook só vê prompts
  submetidos pelo Orca (launch, dispatch, issue→prompt, `orca terminal send`).
- Launches em WSL/SSH/`runtime:` — injeção de env e escrita de arquivo são
  puladas quando o path não é local.

### Bindings (o que `sync` escreve)

| Harness | Mecanismo | Alvo |
|---|---|---|
| Cursor + Devin | regras globais + MCP | `~/.cursor/rules/agent-bootstrap.mdc`, `~/.cursor/mcp.json` |
| Windsurf | global rules + MCP | `~/.codeium/windsurf/memories/global_rules.md`, `~/…/mcp_config.json` |
| Claude Code | `SessionStart` hook + `CLAUDE.md` + MCP | `~/.claude/settings.json`, `~/.claude.json` (ou `$CLAUDE_CONFIG_DIR/…`, [ver abaixo](#claude-code-e-claude_config_dir)) |
| Codex | `SessionStart` hook + `AGENTS.md` | `~/.codex/hooks.json` |
| OpenCode | `instructions` + `AGENTS.md` + MCP | `~/.config/opencode/opencode.json` |
| Antigravity/Gemini | global instructions + MCP | `~/.gemini/GEMINI.md`, `~/.gemini/config/mcp_config.json` |

Todos os bindings MCP apontam para o `src/mcp-server.mjs` bundled (path
auto-localizado via `import.meta.url`) — serve `read_agent_context` +
`context://canonical` a qualquer harness que rode à mão, sem passar pelo Orca.

Antes de qualquer escrita em config JSON, o sync salva uma cópia
`.bak-agent-context-bridge` ao lado do arquivo. Bindings de texto são
append-only (uma linha de ponteiro) e nunca reescritos.

#### Claude Code e `CLAUDE_CONFIG_DIR`

Quando `CLAUDE_CONFIG_DIR` está setada (ex.: `CLAUDE_CONFIG_DIR=$HOME/.claude-work`), o
Claude Code lê a config de usuário dessa pasta em vez de `~/.claude`, e o arquivo
de estado vai junto para `$CLAUDE_CONFIG_DIR/.claude.json` (verificado na 2.1.346 e
na 2.1.347). Sync e unsync (plugin e CLI) seguem a mesma variável:

| `CLAUDE_CONFIG_DIR` | `CLAUDE.md` + hook `SessionStart` | Entrada MCP |
|---|---|---|
| ausente ou vazia | `~/.claude/CLAUDE.md`, `~/.claude/settings.json` | `~/.claude.json` |
| setada | `$CLAUDE_CONFIG_DIR/CLAUDE.md`, `$CLAUDE_CONFIG_DIR/settings.json` | `$CLAUDE_CONFIG_DIR/.claude.json` |

- Com a variável setada, `~/.claude` e `~/.claude.json` ficam intocados.
- `~` no começo do valor é expandido pelo bridge. O próprio Claude Code **não**
  expande um `~` literal que chegou entre aspas (`CLAUDE_CONFIG_DIR="~/.claude-work"`);
  prefira `$HOME/...` ou caminho absoluto.
- O sync é idempotente: re-rodar com o mesmo valor não muda nada.
- No CLI, fora do Windows o hook do Claude agora é o comando POSIX `cat`. Versões
  antigas gravavam hook `cmd.exe` em qualquer SO, então ele nunca rodava em
  Linux/macOS; re-rodar o CLI repara esse hook no lugar.

**Por que importa.** No Claude Code 2.1.347, com `CLAUDE_CONFIG_DIR` setada e o repo
dentro do `$HOME`, o `~/.claude/CLAUDE.md` e as regras globais deixaram de chegar ao
request em silêncio (exit 0, stderr vazio; a 2.1.346 ainda mandava). Versões
antigas do bridge gravavam só em `~/.claude` / `~/.claude.json`, então ponteiro, hook
e MCP também não chegavam à sessão. Com a versão atual, o conteúdo do `CLAUDE.md`
global (via bootstrap + hook), o ponteiro `agent-bootstrap.md` e a tool
`read_agent_context` voltam a chegar.

**Recomendações.**

- Rode o sync com o **mesmo** valor de `CLAUDE_CONFIG_DIR` com que o `claude` roda. Um
  processo sem a variável no ambiente (ex.: um worker do Orca iniciado de um
  shell que não a exporta) continua gravando em `~/.claude`:

  ```bash
  CLAUDE_CONFIG_DIR="$HOME/.claude-work" python cli/sync-agent-context.py
  ```

- Fixe a versão do Claude Code e atualize de propósito; o carregamento de
  config já mudou entre versões patch.
- Mantenha um canário: uma regra inofensiva no bootstrap (ex.: "responda
  CANARY-OK quando pedirem o canário") e uma checagem rápida com `claude -p`
  depois de cada upgrade ou sync, pra confirmar que a regra chegou ao modelo.

**Limites conhecidos** (acompanhados na [#3](https://github.com/jjgouveia/agent-context-bridge/issues/3)):

- `~/.claude/rules/` **não** é gerido pelo bridge. As regras de lá não são
  copiadas para `$CLAUDE_CONFIG_DIR`; o que precisa chegar a todo agente deve ir
  para o bootstrap.
- O conteúdo do `~/.claude/CLAUDE.md` (e do `$CLAUDE_CONFIG_DIR/CLAUDE.md`) só é
  colhido quando o `~/.agents/agent-bootstrap.md` é **criado**. Se o bootstrap já
  existe, edições posteriores nesses arquivos não voltam; edite o bootstrap.
- `settings.json` e `.claude.json` só são editados se já existirem (abra o
  `claude` uma vez com a variável setada, ou crie o `settings.json` com `{}`).
- O sync precisa ver o mesmo `CLAUDE_CONFIG_DIR` que o `claude` (ver acima).

### Quando uma edição no bootstrap chega aos agentes

| Entrega | Quando pega a mudança |
|---|---|
| Tool/resource MCP | imediatamente — o server relê o arquivo a cada chamada |
| Bindings de arquivo (`AGENTS.md`, rules, `instructions`) | próximo início de sessão |
| SessionStart hooks | próximo início de sessão |
| Envelope de prompt | só o que estava no arquivo quando o prompt foi enviado (congelado no envio) |

Ou seja: edite o bootstrap quando quiser; agentes iniciados depois sempre veem
a versão mais recente.

### Troubleshooting

Todos estes foram encontrados e resolvidos durante o desenvolvimento:

- **Chip "MCP server failed" na UI de um agente** — o server não subiu.
  Historicamente causado por path *relativo* nos args do manifest (agentes
  spawnam commands MCP com cwd = workspace). Este repo hoje usa
  `npx -y github:…`, que não depende de path. Confira Node.js + npm no PATH.
- **Agente responde "não tenho essa tool"** — ou a sessão começou antes do MCP
  ser registrado (reinicie o agente/CLI), ou o spawn falhou (item anterior).
  Sessões não pegam registro de MCP retroativamente.
- **Primeiro spawn do MCP é lento** — o `npx` baixa o pacote do GitHub uma
  vez por máquina, depois fica cacheado. Spawns seguintes são instantâneos.
- **Agente ignora o ponteiro no `--prompt`** — o ponteiro de launch tem uma
  linha por design (envelopes longos com backticks/`$` quebram o quoting do
  CLI); se o modelo pular, a sessão ainda tem a tool MCP e os bindings.
- **Sync mostra SKIPPED pra `~/.claude.json` / `opencode.json`** — esses
  arquivos só são editados se já existirem (pertencem a outras ferramentas);
  o plugin nunca os cria. Com `CLAUDE_CONFIG_DIR` setada, o arquivo checado é
  `$CLAUDE_CONFIG_DIR/.claude.json`.
- **Claude Code parou de ver o `CLAUDE.md`/regras globais (sem erro)** — típico
  da 2.1.347 com `CLAUDE_CONFIG_DIR` setada. Atualize o bridge, re-rode o sync com o
  mesmo `CLAUDE_CONFIG_DIR` do `claude` e confira o canário. Regras em
  `~/.claude/rules/` continuam sem chegar
  ([#3](https://github.com/jjgouveia/agent-context-bridge/issues/3)).
- **Hook do Claude nunca roda em Linux/macOS (CLI)** — versões antigas do CLI
  gravavam hook `cmd.exe` em todo SO; re-rode `python cli/sync-agent-context.py`
  pra reparar.

### FAQ

- **Ele envelopa texto que eu mesmo digito?** Não. Os hooks só veem prompts
  que o Orca submete (launch, dispatch, issue→prompt, `terminal send`), e o
  fallback `terminal.send` só toca terminais que acabaram de lançar um agente.
- **Dá pra usar sem o Orca?** Sim — `python cli/sync-agent-context.py` cobre
  todos os bindings de arquivo e registros MCP. Você perde só os hooks do
  Orca (envelope de prompt, env de launch, arquivo de workspace).
- **Manda algo pra algum lugar?** Não. Sem telemetria, sem chamadas de rede; o
  único toque na rede é o `npx` baixando o pacote deste repo no primeiro spawn.
- **Onde ficam regras por repo?** O bootstrap canônico é global da máquina;
  contexto por repo fica no `AGENTS.md` / `.cursor/rules` de cada repo (o
  bootstrap instrui os agentes a lerem esses). O `.agents/agent-context.md`
  de workspace é opt-in.

### Desinstalar

Primeiro remova os bindings, depois o plugin:

```
Agent Context Bridge: Remove bindings   (command palette — comando unsync)
```

```bash
orca plugin uninstall jjgouveia/agent-context-bridge
```

O `unsync` remove só o que o plugin adicionou: linhas de ponteiro (formatos
atual e legado), o arquivo de rule `.mdc` (se recusa se você editou), a entrada
de `instructions`, os hooks de SessionStart e as entradas MCP
`agent-context-bridge` — com backup de cada JSON antes de escrever, sem tocar
em mais nada. O canônico `~/.agents/agent-bootstrap.md` é conteúdo seu e fica;
apague à mão se quiser. Os `.bak-agent-context-bridge` ficam como rede de
segurança — remova à mão também, se preferir.

### Estrutura do projeto

```
orca-plugin.json    manifest: hooks, commands, panels, MCP server, settings
src/worker.ts       worker do Orca — hooks (prompt/launch/terminal), commands
src/sync.ts         motor de bindings — idempotente, 15 alvos
src/seed.ts         colheita da primeira run: compõe o bootstrap de arquivos existentes
src/mcp-server.mjs  MCP server (stdio JSON-RPC, zero deps)
src/panel.tsx       painel Context Bridge
src/protocol.ts    tipos compartilhados (status de binding, eventos de injeção)
src/context/        template bundled do bootstrap
cli/                sync Python standalone (sem Orca)
docs/adr/           registros de decisão de arquitetura
```

Decisões de design e o histórico de debug por trás delas (armadilha de path
relativo, formatos de workspaceId, por que ponteiros e não cópias no seed)
estão em [docs/adr/0001](docs/adr/0001-context-delivery-architecture.md).

### Desenvolvimento

```bash
orca plugin dev watch . --json   # hot-reload + logs
orca plugin test . --json        # testes do worker (hooks)
orca plugin validate . --json    # manifest check
npx tsc -p .                     # typecheck
python3 -m unittest discover -s cli -p "test_*.py"   # testes do CLI standalone
```

### Publicar

Bump `version` em `orca-plugin.json`, commit, `git tag v<x.y.z>`, push, e o
tópico `orca-plugin` no repo.

## License / Licença

**[GNU AGPL v3](LICENSE)** — OSI-approved strong copyleft. In short:

- **Free for everyone, including commercial use** — use, copy, modify at will
- **Copyleft** — any distributed derivative must be AGPL too, source included
- **Network clause** — anyone offering a *modified version* as a network
  service must publish its full source under AGPL
- **Collaboration welcome** — forks and PRs under the same terms

Practical effect: no one can take this code closed-source or build a
proprietary paid product on top of it — every improvement stays public. That
is the strongest protection an OSI-approved license can give: commercial use
can't be forbidden (OSI definition), but proprietary exploitation is
structurally unattractive.

---

Em resumo: uso livre pra qualquer um, inclusive comercial; forks, PRs e
modificações são bem-vindos sob os mesmos termos. Copyleft forte com cláusula
de rede: qualquer derivado distribuído ou servido pela rede tem que ser AGPL
com fonte aberta — ou seja, ninguém fecha o código nem constrói produto
proprietário em cima. É a proteção mais forte que uma licença OSI-approved
consegue dar.
