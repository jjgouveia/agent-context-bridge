// Agent Context Bridge — Orca worker.
// Injects the canonical context into Orca-submitted agent prompts (any
// harness), exposes a bootstrap path via launch env, optionally writes a
// context pointer into new workspaces, and syncs file-based bindings.
// Orca transpiles this file when it loads: no build step.
import type { OrcaWorkerApi } from 'orca/worker'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { syncBindings, unsyncBindings, CANONICAL } from './sync'
import type { AcbState } from './protocol'

const MARKER = '<agent-context-bridge>'
const BUNDLED = fileURLToPath(new URL('./context/bootstrap.md', import.meta.url))

const WORKSPACE_POINTER = `# Agent context

Leia o bootstrap canônico do usuário em \`~/.agents/agent-bootstrap.md\`
(napkin do repo, \`.cursor/rules/*.mdc\`, regras globais) antes de trabalhar.
`

type Orca = OrcaWorkerApi

interface Cfg {
  injectPrompts: string
  writeWorkspaceFile: boolean
  contextPath: string
}

function isLocalPath(p: string | undefined | null): p is string {
  if (!p) return false
  const lower = p.toLowerCase()
  return !lower.startsWith('\\\\wsl') && !lower.startsWith('//wsl')
}

// Launch prompts ride inside the CLI command as a quoted arg (e.g.
// `opencode2 --prompt "..."), bypassing every prompt hook. Rewriting the arg
// is the only interception point. The full envelope can't go inside quotes —
// raw newlines split the command and markdown metacharacters (backticks, $)
// are shell-special inside double quotes — so the arg carries a short pointer
// that makes the agent read the canonical file itself (it exists locally and
// is also exported as AGENT_CONTEXT_BOOTSTRAP).
const PROMPT_ARG = /(--prompt|--message)\s+("([^"]*)"|'([^']*)')/

function wrapCommandPrompt(command: string): string | null {
  const m = PROMPT_ARG.exec(command)
  if (!m) return null
  const inner = m[3] ?? m[4]
  if (!inner || inner.includes(MARKER) || inner.includes('agent-bootstrap.md')) return null
  const quote = m[2].startsWith('"') ? '"' : "'"
  const pointer = `${MARKER} Antes de qualquer coisa, leia o arquivo canonico de contexto em ${CANONICAL} e siga suas regras. </agent-context-bridge>`
  return (
    command.slice(0, m.index) +
    `${m[1]} ${quote}${pointer} ${inner}${quote}` +
    command.slice(m.index + m[0].length)
  )
}

export default function activate(orca: Orca): void {
  const injected = new Set<string>() // terminalIds that already got the context
  const pendingLaunch = new Map<string, number>() // terminalIds awaiting their launch prompt
  const cfg: Cfg = { injectPrompts: 'first-per-terminal', writeWorkspaceFile: false, contextPath: '' }

  const ready = (async () => {
    try {
      const [all, saved] = await Promise.all([
        orca.settings.get(),
        orca.storage.get('injected')
      ])
      const s = all as Record<string, unknown>
      cfg.injectPrompts = String(s.injectPrompts ?? cfg.injectPrompts)
      cfg.writeWorkspaceFile = Boolean(s.writeWorkspaceFile ?? cfg.writeWorkspaceFile)
      cfg.contextPath = String(s.contextPath ?? cfg.contextPath)
      for (const id of (saved as string[] | null) ?? []) injected.add(id)
    } catch (e) {
      orca.log(`init read failed (defaults kept): ${e}`)
    }
  })()

  orca.settings.onDidChange(() => {
    void orca.settings.get().then((all) => {
      const s = all as Record<string, unknown>
      cfg.injectPrompts = String(s.injectPrompts ?? cfg.injectPrompts)
      cfg.writeWorkspaceFile = Boolean(s.writeWorkspaceFile ?? cfg.writeWorkspaceFile)
      cfg.contextPath = String(s.contextPath ?? cfg.contextPath)
    })
  })

  function persistInjected(): void {
    void orca.storage.set('injected', [...injected].slice(-500))
  }

  function contextSource(): { path: string | null; bytes: number } {
    for (const p of [cfg.contextPath.trim(), CANONICAL, BUNDLED]) {
      if (p && existsSync(p)) return { path: p, bytes: statSync(p).size }
    }
    return { path: null, bytes: 0 }
  }

  function readContext(): string {
    for (const p of [cfg.contextPath.trim(), CANONICAL, BUNDLED]) {
      if (p && existsSync(p)) {
        try {
          return readFileSync(p, 'utf-8')
        } catch {
          /* fall through to next candidate */
        }
      }
    }
    return ''
  }

  function updateStatusBar(): void {
    let results
    try {
      // checkOnly: activation and status are read-only. Writes happen only
      // on the explicit sync command or the panel Re-sync button.
      results = syncBindings({ checkOnly: true })
    } catch (e) {
      orca.log(`statusBar syncBindings failed: ${e}`)
      return
    }
    const ok = results.filter((r) => r.status === 'OK' || r.status === 'FIXED' || r.status === 'CREATED')
    const tone = ok.length === results.length ? 'success' : 'warning'
    const parts = results.map((r) => {
      const icon = r.status === 'OK' ? '✓' : r.status === 'SKIPPED' ? '–' : '!'
      return `${icon} ${labelOf(r.binding)}`
    })
    let tooltip = `Agent Context Bridge — ${ok.length}/${results.length}\n${parts.join(' · ')}`
    if (tooltip.length > 250) tooltip = tooltip.slice(0, 247) + '…'
    void orca.host
      .call('statusBar.update', {
        id: 'acb-status',
        text: `ACB ${ok.length}/${results.length}`,
        tone,
        tooltip
      })
      .catch((e) => orca.log(`statusBar.update rejected: ${e}`))
  }

  function labelOf(p: string): string {
    const n = p.replace(/\\/g, '/')
    if (n.endsWith('agent-bootstrap.mdc')) return 'cursor rules'
    if (n.endsWith('.claude/CLAUDE.md')) return 'claude.md'
    if (n.endsWith('global_rules.md')) return 'windsurf rules'
    if (n.endsWith('.codex/AGENTS.md')) return 'codex agents.md'
    if (n.endsWith('opencode/AGENTS.md')) return 'opencode agents.md'
    if (n.endsWith('GEMINI.md')) return 'gemini.md'
    if (n.endsWith('opencode.json')) return 'opencode instructions'
    if (n.endsWith('hooks.json')) return 'codex sessionstart'
    if (n.endsWith('settings.json')) return 'claude sessionstart'
    return n.split('/').pop() ?? p
  }

  function mcpLabelOf(p: string): string {
    const n = p.replace(/\\/g, '/')
    if (n.endsWith('opencode.json')) return 'opencode mcp'
    if (n.includes('.cursor')) return 'cursor mcp'
    if (n.includes('windsurf')) return 'windsurf mcp'
    if (n.includes('.gemini')) return 'gemini mcp'
    if (n.endsWith('.claude.json')) return 'claude mcp'
    return `mcp (${n.split('/').pop() ?? p})`
  }

  // --- agent.prompt.before: inject the context into Orca-submitted prompts ---
  orca.hooks.on('agent.prompt.before', async (event, next) => {
    await ready
    const mode = cfg.injectPrompts
    if (mode === 'off') return undefined
    if (mode === 'launch-only' && event.inputKind !== 'launch') return undefined
    if (mode === 'first-per-terminal' && injected.has(event.terminalId)) return undefined
    if (event.prompt.includes(MARKER) || event.prompt.includes('agent-bootstrap.md')) return undefined

    const context = readContext()
    if (!context) return undefined

    injected.add(event.terminalId)
    persistInjected()
    orca.panels.post('acb.changed', {})
    orca.log(`injected context into ${event.agent ?? 'agent'} prompt (${event.inputKind}, ${event.terminalId})`)
    return next({
      ...event,
      prompt: `${MARKER}\n${context}\n</agent-context-bridge>\n\n${event.prompt}`
    })
  })

  // --- agent.launch.before: expose the canonical path via env --------------
  // Only local launches: a Windows path would be meaningless inside WSL/SSH.
  orca.hooks.on('agent.launch.before', async (event, next) => {
    try {
      await ready
      orca.log(`launch.before: agent=${event.agent} ws=${event.workspaceId ?? 'null'} kind=${event.workspaceKind ?? 'null'} cmd=${String(event.command).slice(0, 160)}`)
      if (event.terminalId) pendingLaunch.set(event.terminalId, Date.now())
      if (!event.workspaceId) return undefined
      const res = (await orca.host.call('workspace.list')) as {
        workspaces?: Array<{ id?: string; path?: string; hostId?: string | null }>
      }
      const wsId = event.workspaceId
      // event.workspaceId is "<id>::<path>" for worktrees; workspace.list ids
      // and path separators vary, so match on both, normalized.
      const idPath = wsId.includes('::') ? wsId.slice(wsId.indexOf('::') + 2).replace(/\\/g, '/') : null
      const ws = res.workspaces?.find(
        (w) =>
          w.id === wsId ||
          (w.id !== undefined && wsId.startsWith(w.id + '::')) ||
          (idPath !== null && w.path !== undefined && w.path.replace(/\\/g, '/') === idPath)
      )
      if (!ws || (ws.hostId !== undefined && ws.hostId !== null && ws.hostId !== 'local')) {
        orca.log(`launch.before skip: ws ${ws ? 'found but remote' : 'not found'} (id=${wsId})`)
        return undefined
      }
      if (!isLocalPath(ws.path)) return undefined
      const wrappedCmd = wrapCommandPrompt(event.command)
      orca.log(
        `launch env: AGENT_CONTEXT_BOOTSTRAP -> ${event.agent} (${event.terminalId ?? 'no-terminal'})` +
          (wrappedCmd ? ' + prompt enveloped' : '')
      )
      if (wrappedCmd && event.terminalId) {
        injected.add(event.terminalId)
        persistInjected()
      }
      return next({
        ...event,
        command: wrappedCmd ?? event.command,
        env: { ...event.env, AGENT_CONTEXT_BOOTSTRAP: CANONICAL }
      })
    } catch {
      return undefined // pass-through on failure: injection is best-effort
    }
  })

  // --- terminal.send: catch launch prompts Orca hands to the terminal raw ---
  // A launch prompt arrives as a plain PTY write before the agent is
  // recognized, so it bypasses agent.prompt.before. Correlate with launches:
  // only terminals that just had an agent launch get wrapped, which keeps
  // shells and orchestration sends untouched.
  orca.hooks.on('terminal.send', async (event, next) => {
    await ready
    const launchedAt = pendingLaunch.get(event.terminalId)
    if (launchedAt === undefined) return undefined
    pendingLaunch.delete(event.terminalId)
    if (Date.now() - launchedAt > 60_000) return undefined // stale: not the launch prompt
    if (injected.has(event.terminalId)) return undefined // prompt hook already wrapped it
    if (event.text.includes(MARKER) || event.text.includes('agent-bootstrap.md')) return undefined

    const context = readContext()
    if (!context) return undefined

    injected.add(event.terminalId)
    persistInjected()
    orca.panels.post('acb.changed', {})
    orca.log(`injected context into launch send (${event.inputKind}, ${event.terminalId})`)
    return next({
      ...event,
      text: `${MARKER}\n${context}\n</agent-context-bridge>\n\n${event.text}`
    })
  })

  // --- workspace.create.after: drop a pointer file (opt-in) -----------------
  orca.hooks.on('workspace.create.after', async (event) => {
    await ready
    if (!cfg.writeWorkspaceFile) return undefined
    if (!isLocalPath(event.path)) return undefined
    try {
      const dir = join(event.path, '.agents')
      const target = join(dir, 'agent-context.md')
      if (!existsSync(target)) {
        mkdirSync(dir, { recursive: true })
        writeFileSync(target, WORKSPACE_POINTER, 'utf-8')
        orca.log(`wrote ${target}`)
      }
    } catch (e) {
      orca.log(`workspace file failed: ${e}`)
    }
    return undefined
  })

  // --- panel requests -------------------------------------------------------
  function panelState(): AcbState {
    const results = syncBindings({ checkOnly: true })
    const ok = results.filter((r) => r.status === 'OK' || r.status === 'FIXED' || r.status === 'CREATED')
    const homePrefix = (process.env.USERPROFILE ?? process.env.HOME ?? '') + '\\'
    const ctx = contextSource()
    return {
      ok: ok.length,
      total: results.length,
      bindings: results.map((r) => {
        const b: AcbState['bindings'][number] = {
          label: r.mechanism === 'mcp' ? mcpLabelOf(r.binding) : labelOf(r.binding),
          path: r.binding.startsWith(homePrefix) ? '~/' + r.binding.slice(homePrefix.length) : r.binding,
          status: r.status
        }
        if (r.mechanism !== undefined) b.mechanism = r.mechanism
        if (r.detail !== undefined) b.detail = r.detail
        return b
      }),
      injectedTerminals: injected.size,
      contextPath: ctx.path,
      contextBytes: ctx.bytes,
      injectPrompts: cfg.injectPrompts
    }
  }

  orca.panels.handle('acb.state', () => {
    const s = panelState()
    try {
      orca.log(`acb.state -> ${JSON.stringify(s).slice(0, 600)}`)
    } catch (e) {
      orca.log(`acb.state stringify failed: ${e}`)
    }
    return s
  })
  orca.panels.handle('acb.sync', () => {
    syncBindings() // explicit user action: this is the write path
    const s = panelState()
    updateStatusBar()
    orca.panels.post('acb.changed', {})
    return s
  })

  // --- commands -------------------------------------------------------------
  orca.commands.register('agent-context-bridge.sync', () => {
    const results = syncBindings()
    const fixed = results.filter((r) => r.status !== 'OK')
    void orca.host
      .call('notifications.show', {
        title: 'Agent Context Bridge',
        body: fixed.length
          ? `Sync: ${fixed.map((r) => `${r.binding.split(/[\\/]/).pop()} ${r.status}`).join(', ')}`
          : `Sync: todos os ${results.length} bindings OK`
      })
      .catch(() => {})
    updateStatusBar()
  })

  orca.commands.register('agent-context-bridge.status', () => {
    const results = syncBindings({ checkOnly: true })
    const lines = results.map((r) => `[${r.status}] ${r.binding}`)
    const missing = results.filter((r) => r.status === 'MISSING').length
    void orca.host
      .call('notifications.show', {
        title: 'Agent Context Bridge — status',
        body:
          lines.join('\n').slice(0, 900) +
          (missing ? '\n\nRun "Agent Context Bridge: Sync bindings" to provision the missing ones.' : '')
      })
      .catch(() => {})
    updateStatusBar()
  })

  orca.commands.register('agent-context-bridge.unsync', () => {
    const results = unsyncBindings()
    const removed = results.filter((r) => r.status === 'REMOVED')
    const left = results.filter((r) => r.status === 'LEFT')
    void orca.host
      .call('notifications.show', {
        title: 'Agent Context Bridge',
        body:
          `Unsync: removed ${removed.length} binding(s).` +
          (left.length ? ` Left untouched: ${left.map((r) => r.binding.split(/[\\/]/).pop()).join(', ')}.` : '') +
          ' Restart your harnesses for it to take effect.'
      })
      .catch(() => {})
    orca.panels.post('acb.changed', {})
    updateStatusBar()
  })

  // First-activation guidance: once activation no longer writes, a fresh
  // install would otherwise be invisible. Fire once (storage flag), and only
  // when there's actually something to provision.
  void ready.then(async () => {
    updateStatusBar()
    try {
      const notified = await orca.storage.get('activation-notified')
      if (notified) return
      const missing = syncBindings({ checkOnly: true }).filter((r) => r.status === 'MISSING')
      if (missing.length === 0) return // already provisioned: nothing to say
      await orca.storage.set('activation-notified', true)
      void orca.host
        .call('notifications.show', {
          title: 'Agent Context Bridge',
          body: 'Installed. Run "Agent Context Bridge: Sync bindings" to provision your harness bindings.'
        })
        .catch(() => {})
    } catch (e) {
      orca.log(`activation notification failed: ${e}`)
    }
  })
}
