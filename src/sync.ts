// Binding sync engine: ensures every agent harness reaches the canonical
// bootstrap through its NATIVE mechanism (auto-loaded rules, SessionStart
// hooks, config fields). Idempotent — only repairs what's missing.
//
// Consent model (Orca directory review, issue #1): nothing here runs unless
// the user explicitly asks. `syncBindings({ checkOnly: true })` is a pure
// inspection used by activation/status; writes happen only in write mode,
// and `unsyncBindings()` reverts exactly what the sync added.
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { composeBootstrap, harvestSources } from './seed'

export interface BindingResult {
  binding: string
  status: 'OK' | 'FIXED' | 'CREATED' | 'SKIPPED' | 'ERROR' | 'MISSING' | 'REMOVED' | 'LEFT' | 'NOT_FOUND'
  detail?: string
  mechanism?: 'file' | 'json' | 'mcp'
}

const HOME = homedir()
export const CANONICAL = join(HOME, '.agents', 'agent-bootstrap.md')
const CANONICAL_POSIX = CANONICAL.replace(/\\/g, '/')

// The bundled MCP server, self-located — works wherever the plugin is installed.
export const MCP_SERVER = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url))
const MCP_NAME = 'agent-context-bridge'

// The pointer is deliberately minimal: read the canonical file and follow it.
// Everything else (repo napkins, skills, conventions) is the user's content
// decision and belongs in their bootstrap, not in glue text written into
// other tools. Written content is English: the plugin is English-first.
function pointerText(canonical: string): string {
  return `At the start of every session, read \`${canonical}\` and follow it.\n`
}

function cursorMdc(canonical: string): string {
  return `---
description: Cross-agent context bootstrap (canonical rules file)
alwaysApply: true
---
# Agent bootstrap

${pointerText(canonical)}`
}

function agentsMd(canonical: string): string {
  return `# Global instructions\n\n${pointerText(canonical)}`
}

const isWin = process.platform === 'win32'

export interface ClaudePaths {
  dir: string // where Claude Code reads settings.json and the user CLAUDE.md
  stateFile: string // Claude Code's own state file (holds user-scope mcpServers)
  custom: boolean // true when CLAUDE_CONFIG_DIR redirected it
}

// Claude Code reads its user-level config from $CLAUDE_CONFIG_DIR when that
// variable is set: settings.json, CLAUDE.md and its state file .claude.json
// all live inside that directory (verified on 2.1.346 and 2.1.347: with the
// variable set, .claude.json is created at $CLAUDE_CONFIG_DIR/.claude.json,
// never at ~/.claude.json). Unset or empty keeps the historical layout:
// ~/.claude/ plus ~/.claude.json. A leading ~ is expanded against the given
// home. Claude Code itself does NOT expand a literal ~ (a quoted '~/x' that
// reaches it unexpanded is resolved relative to its cwd); shells expand the
// unquoted form before either process sees it. Relative paths resolve
// against the current directory, as Claude Code does.
export function claudePaths(home: string, env: Record<string, string | undefined> = process.env): ClaudePaths {
  const raw = (env.CLAUDE_CONFIG_DIR ?? '').trim()
  if (!raw) return { dir: join(home, '.claude'), stateFile: join(home, '.claude.json'), custom: false }
  let p = raw
  if (p === '~') p = home
  else if (p.startsWith('~/') || p.startsWith('~\\')) p = join(home, p.slice(2))
  const dir = resolve(p)
  return { dir, stateFile: join(dir, '.claude.json'), custom: true }
}

// Tests pass a home to sandbox the run; they must never be redirected into a
// real CLAUDE_CONFIG_DIR inherited from the developer's shell, so an explicit
// home without an explicit env means "no CLAUDE_CONFIG_DIR".
function envFor(opts: { home?: string; env?: Record<string, string | undefined> }): Record<string, string | undefined> {
  return opts.env ?? (opts.home ? {} : process.env)
}

function readJson(p: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(p, 'utf-8'))
  } catch {
    return undefined
  }
}

function writeJson(p: string, data: unknown): void {
  if (existsSync(p)) copyFileSync(p, p + '.bak-agent-context-bridge')
  writeFileSync(p, JSON.stringify(data, null, 2) + '\n', 'utf-8')
}

// POSIX single-quote escaping: ' becomes '\'' so the path survives any
// username (spaces, quotes) when interpolated into a shell string.
export function shQuote(p: string): string {
  return `'${p.replace(/'/g, `'\\''`)}'`
}

function ensureFileBinding(
  target: string,
  createContent: string,
  results: BindingResult[],
  write: boolean
): void {
  try {
    if (existsSync(target)) {
      if (readFileSync(target, 'utf-8').includes('agent-bootstrap.md')) {
        results.push({ binding: target, status: 'OK' })
      } else if (write) {
        appendFileSync(target, '\n' + createContent, 'utf-8')
        results.push({ binding: target, status: 'FIXED', detail: 'pointer added' })
      } else {
        results.push({ binding: target, status: 'MISSING', detail: 'pointer missing' })
      }
    } else if (write) {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, createContent, 'utf-8')
      results.push({ binding: target, status: 'CREATED' })
    } else {
      results.push({ binding: target, status: 'MISSING', detail: 'file missing' })
    }
  } catch (e) {
    results.push({ binding: target, status: 'ERROR', detail: String(e) })
  }
}

// Registers the bundled MCP server in a harness's own MCP config so even
// manually-run CLIs get read_agent_context — not only Orca-launched sessions.
function ensureMcpBinding(
  target: string,
  key: string,
  make: () => Record<string, unknown>,
  results: BindingResult[],
  write: boolean,
  createIfMissing = true
): void {
  try {
    const data = readJson(target)
    if (!data) {
      if (!createIfMissing) {
        results.push({ binding: target, status: 'SKIPPED', mechanism: 'mcp', detail: 'config file does not exist' })
        return
      }
      if (!write) {
        results.push({ binding: target, status: 'MISSING', mechanism: 'mcp', detail: 'config file missing' })
        return
      }
      mkdirSync(dirname(target), { recursive: true })
      writeJson(target, { [key]: { [MCP_NAME]: make() } })
      results.push({ binding: target, status: 'CREATED', mechanism: 'mcp' })
      return
    }
    const map = (data[key] ?? {}) as Record<string, unknown>
    const wanted = make()
    const current = map[MCP_NAME]
    if (current !== undefined && JSON.stringify(current) === JSON.stringify(wanted)) {
      results.push({ binding: target, status: 'OK', mechanism: 'mcp' })
      return
    }
    if (!write) {
      results.push({
        binding: target,
        status: 'MISSING',
        mechanism: 'mcp',
        detail: current === undefined ? 'MCP server not registered' : 'MCP server entry outdated'
      })
      return
    }
    data[key] = { ...map, [MCP_NAME]: wanted }
    writeJson(target, data)
    results.push({
      binding: target,
      status: 'FIXED',
      detail: current === undefined ? 'MCP server registered' : 'MCP server repointed',
      mechanism: 'mcp'
    })
  } catch (e) {
    results.push({ binding: target, status: 'ERROR', detail: String(e), mechanism: 'mcp' })
  }
}

const mcpEntry = () => ({ command: 'node', args: [MCP_SERVER] })
const mcpEntryOpencode = () => ({ type: 'local', command: ['node', MCP_SERVER], enabled: true })

// A harness gets bindings only when it is actually installed, detected by its
// config parent directory existing before we touch anything. Creating config
// directories for tools the user doesn't have is the behavior the directory
// review flagged.
function harnessGate(harnessDir: string, target: string, results: BindingResult[]): boolean {
  if (existsSync(harnessDir)) return true
  results.push({ binding: target, status: 'SKIPPED', detail: 'harness not detected' })
  return false
}

export interface SyncOptions {
  checkOnly?: boolean
  home?: string // test hook — defaults to the real home
  env?: Record<string, string | undefined> // test hook — defaults to process.env ({} when home is given)
}

export function syncBindings(opts: SyncOptions = {}): BindingResult[] {
  const write = !opts.checkOnly
  const home = opts.home ?? HOME
  const claude = claudePaths(home, envFor(opts))
  const canonical = join(home, '.agents', 'agent-bootstrap.md')
  const canonicalPosix = canonical.replace(/\\/g, '/')
  const results: BindingResult[] = []

  // The canonical bootstrap itself — seed it on first run so "edit
  // ~/.agents/agent-bootstrap.md" is never a dead end. Harvests the harness
  // instruction files that already exist on this machine (MUST run before
  // the bindings below write pointers into those same files); falls back to
  // the bundled template when there's nothing real to migrate. ~/.agents is
  // ours, so this one is always allowed to be created.
  if (existsSync(canonical)) {
    results.push({ binding: canonical, status: 'OK' })
  } else if (!write) {
    results.push({ binding: canonical, status: 'MISSING', detail: 'bootstrap not seeded yet' })
  } else {
    try {
      const harvested = composeBootstrap(harvestSources(home, claude.custom ? claude.dir : undefined), new Date().toISOString().slice(0, 10))
      const content = harvested || readFileSync(fileURLToPath(new URL('./context/bootstrap.md', import.meta.url)), 'utf-8')
      mkdirSync(dirname(canonical), { recursive: true })
      writeFileSync(canonical, content, 'utf-8')
      results.push({
        binding: canonical,
        status: 'CREATED',
        detail: harvested
          ? 'bootstrap composed from existing machine instructions — review the draft'
          : 'bootstrap seeded from the bundled template'
      })
    } catch (e) {
      results.push({ binding: canonical, status: 'ERROR', detail: String(e) })
    }
  }

  const POINTER = pointerText(canonical)
  const CURSOR_MDC = cursorMdc(canonical)
  const AGENTS_MD = agentsMd(canonical)

  // File bindings — pointer into whatever each harness auto-loads,
  // gated on the harness being installed.
  const cursorDir = join(home, '.cursor')
  if (harnessGate(cursorDir, join(cursorDir, 'rules', 'agent-bootstrap.mdc'), results)) {
    ensureFileBinding(join(cursorDir, 'rules', 'agent-bootstrap.mdc'), CURSOR_MDC, results, write)
  }
  // Claude Code: ~/.claude, or $CLAUDE_CONFIG_DIR when set (see claudePaths).
  const claudeDir = claude.dir
  if (harnessGate(claudeDir, join(claudeDir, 'CLAUDE.md'), results)) {
    ensureFileBinding(join(claudeDir, 'CLAUDE.md'), POINTER, results, write)
  }
  const codeiumDir = join(home, '.codeium')
  if (harnessGate(codeiumDir, join(codeiumDir, 'windsurf', 'memories', 'global_rules.md'), results)) {
    ensureFileBinding(join(codeiumDir, 'windsurf', 'memories', 'global_rules.md'), POINTER, results, write)
  }
  const codexDir = join(home, '.codex')
  if (harnessGate(codexDir, join(codexDir, 'AGENTS.md'), results)) {
    ensureFileBinding(join(codexDir, 'AGENTS.md'), AGENTS_MD, results, write)
  }
  const opencodeDir = join(home, '.config', 'opencode')
  if (harnessGate(opencodeDir, join(opencodeDir, 'AGENTS.md'), results)) {
    ensureFileBinding(join(opencodeDir, 'AGENTS.md'), AGENTS_MD, results, write)
  }
  const geminiDir = join(home, '.gemini')
  if (harnessGate(geminiDir, join(geminiDir, 'GEMINI.md'), results)) {
    ensureFileBinding(join(geminiDir, 'GEMINI.md'), AGENTS_MD, results, write)
  }

  // opencode.json -> "instructions": [bootstrap] — only edited when it exists.
  const oc = join(opencodeDir, 'opencode.json')
  const ocData = readJson(oc)
  if (ocData) {
    const instr = (ocData.instructions as string[] | undefined) ?? []
    const present = Array.isArray(instr) && instr.includes(canonicalPosix)
    if (present) {
      results.push({ binding: oc, status: 'OK' })
    } else if (!write) {
      results.push({ binding: oc, status: 'MISSING', detail: 'instructions entry missing' })
    } else {
      ocData.instructions = [...(Array.isArray(instr) ? instr : []), canonicalPosix]
      writeJson(oc, ocData)
      results.push({ binding: oc, status: 'FIXED', detail: 'instructions += bootstrap' })
    }
  } else {
    results.push({ binding: oc, status: 'SKIPPED', detail: 'opencode.json does not exist' })
  }

  // codex hooks.json -> SessionStart hook that prints the bootstrap.
  const cx = join(codexDir, 'hooks.json')
  const cxData = readJson(cx)
  if (cxData) {
    const hooks = (cxData.hooks ?? {}) as Record<string, unknown>
    const ss = (hooks.SessionStart ?? []) as Array<{ matcher?: string; hooks?: unknown[] }>
    const present = JSON.stringify(ss).includes('agent-bootstrap.md')
    if (present) {
      results.push({ binding: cx, status: 'OK' })
    } else if (!write) {
      results.push({ binding: cx, status: 'MISSING', detail: 'SessionStart hook missing' })
    } else {
      cxData.hooks = cxData.hooks ?? {}
      const list = ((cxData.hooks as Record<string, unknown>).SessionStart ??= [
        { matcher: 'startup|resume', hooks: [] }
      ]) as Array<{ matcher?: string; hooks?: unknown[] }>
      const entry = {
        type: 'command',
        command: `cat >/dev/null || true; cat ${shQuote(canonicalPosix)} 2>/dev/null || true`,
        commandWindows: `if exist "${canonical}" (type "${canonical}")`,
        timeout: 5,
        statusMessage: 'Loading agent bootstrap'
      }
      ;(list[0].hooks ??= []).unshift(entry)
      writeJson(cx, cxData)
      results.push({ binding: cx, status: 'FIXED', detail: 'SessionStart hook added' })
    }
  } else {
    results.push({ binding: cx, status: 'SKIPPED', detail: 'hooks.json does not exist' })
  }

  // claude settings.json -> SessionStart hook that prints the bootstrap.
  const cl = join(claudeDir, 'settings.json')
  const clData = readJson(cl)
  if (clData) {
    const hooks = (clData.hooks ?? {}) as Record<string, unknown>
    const ss = (hooks.SessionStart ?? []) as Array<{ hooks?: unknown[] }>
    const present = JSON.stringify(ss).includes('agent-bootstrap.md')
    if (present) {
      results.push({ binding: cl, status: 'OK' })
    } else if (!write) {
      results.push({ binding: cl, status: 'MISSING', detail: 'SessionStart hook missing' })
    } else {
      clData.hooks = clData.hooks ?? {}
      const list = ((clData.hooks as Record<string, unknown>).SessionStart ??= []) as Array<{ hooks?: unknown[] }>
      const entry = isWin
        ? {
            type: 'command',
            command: 'C:\\WINDOWS\\System32\\cmd.exe',
            args: ['/d', '/c', 'type', canonical],
            timeout: 5
          }
        : { type: 'command', command: `cat ${shQuote(canonicalPosix)} 2>/dev/null || true`, timeout: 5 }
      list.unshift({ hooks: [entry] })
      writeJson(cl, clData)
      results.push({ binding: cl, status: 'FIXED', detail: 'SessionStart hook added' })
    }
  } else {
    results.push({ binding: cl, status: 'SKIPPED', detail: 'settings.json does not exist' })
  }

  // MCP bindings — the bundled server registered in each harness's own MCP
  // config, so manually-run CLIs also get read_agent_context (not only the
  // sessions Orca launches, which get it via contributes.mcpServers).
  if (existsSync(cursorDir)) {
    ensureMcpBinding(join(cursorDir, 'mcp.json'), 'mcpServers', mcpEntry, results, write)
  } else {
    results.push({ binding: join(cursorDir, 'mcp.json'), status: 'SKIPPED', mechanism: 'mcp', detail: 'harness not detected' })
  }
  if (existsSync(codeiumDir)) {
    ensureMcpBinding(join(codeiumDir, 'windsurf', 'mcp_config.json'), 'mcpServers', mcpEntry, results, write)
  } else {
    results.push({ binding: join(codeiumDir, 'windsurf', 'mcp_config.json'), status: 'SKIPPED', mechanism: 'mcp', detail: 'harness not detected' })
  }
  if (existsSync(geminiDir)) {
    ensureMcpBinding(join(geminiDir, 'config', 'mcp_config.json'), 'mcpServers', mcpEntry, results, write)
  } else {
    results.push({ binding: join(geminiDir, 'config', 'mcp_config.json'), status: 'SKIPPED', mechanism: 'mcp', detail: 'harness not detected' })
  }
  // .claude.json is Claude Code's own state file — never created by us.
  // ~/.claude.json by default, $CLAUDE_CONFIG_DIR/.claude.json when set.
  if (existsSync(claudeDir) || existsSync(claude.stateFile)) {
    ensureMcpBinding(claude.stateFile, 'mcpServers', mcpEntry, results, write, false)
  } else {
    results.push({ binding: claude.stateFile, status: 'SKIPPED', mechanism: 'mcp', detail: 'harness not detected' })
  }
  ensureMcpBinding(oc, 'mcp', mcpEntryOpencode, results, write, false)

  return results
}

// ---------------------------------------------------------------------------
// unsync — remove exactly what sync added, nothing else.
// ---------------------------------------------------------------------------

// Lines/blocks we may have written over time. Matching is conservative: exact
// lines from both the current English templates and the legacy Portuguese
// ones (users who installed before the rewrite carry those).
function knownPointerLines(canonical: string): string[] {
  const lines = [
    `At the start of every session, read \`${canonical}\` and follow it.`,
    `No início de toda sessão, leia \`${canonical}\` e siga-o`,
    '(napkin do repo, `.cursor/rules/*.mdc`, RTK, regras Windsurf, convenções de commit).',
    'Resumo: leia `.claude/napkin.md` (em worktree sem o arquivo, resolva o checkout',
    'principal via `git rev-parse --path-format=absolute --git-common-dir` ->',
    '`<dir>\\..\\.claude\\napkin.md`), `.cursor/rules/*.mdc` do repo e o RTK',
    '(`~/.claude/RTK.md`).'
  ]
  return lines
}

function removePointerFromText(content: string, canonical: string): { out: string; removed: number } {
  const known = new Set(knownPointerLines(canonical).map((l) => l.trim()))
  const lines = content.split(/\r?\n/)
  let removed = 0
  const kept = lines.filter((line) => {
    if (known.has(line.trim())) {
      removed++
      return false
    }
    return true
  })
  // Collapse blank runs left behind and strip trailing blank lines; the
  // caller re-adds exactly one final newline when writing non-empty content.
  const out = kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n+$/, '')
  return { out, removed }
}

// Removes hook entries referencing agent-bootstrap.md from a SessionStart
// list, dropping groups that become empty. Shared shape across codex and
// claude: arrays of { matcher?, hooks: [...] }.
function filterSessionStart(ss: unknown): { out: unknown; removed: number } {
  if (!Array.isArray(ss)) return { out: ss, removed: 0 }
  let removed = 0
  const groups = []
  for (const group of ss) {
    if (group && typeof group === 'object' && Array.isArray((group as { hooks?: unknown[] }).hooks)) {
      const g = group as { hooks: unknown[]; [k: string]: unknown }
      const keptHooks = g.hooks.filter((h) => {
        if (JSON.stringify(h).includes('agent-bootstrap.md')) {
          removed++
          return false
        }
        return true
      })
      if (keptHooks.length > 0) groups.push({ ...g, hooks: keptHooks })
    } else {
      groups.push(group)
    }
  }
  return { out: groups, removed }
}

export function unsyncBindings(opts: { home?: string; env?: Record<string, string | undefined> } = {}): BindingResult[] {
  const home = opts.home ?? HOME
  const claude = claudePaths(home, envFor(opts))
  const canonical = join(home, '.agents', 'agent-bootstrap.md')
  const canonicalPosix = canonical.replace(/\\/g, '/')
  const results: BindingResult[] = []

  const push = (binding: string, status: BindingResult['status'], detail?: string, mechanism?: BindingResult['mechanism']) =>
    results.push(mechanism ? { binding, status, detail, mechanism } : { binding, status, detail })

  // The canonical bootstrap itself is user content — never removed.
  push(canonical, 'LEFT', 'canonical bootstrap is yours; delete by hand if unwanted')

  // cursor mdc: entirely ours when untouched; delete only if it still matches
  // a known template exactly. A user-edited file is left alone and reported.
  const mdc = join(home, '.cursor', 'rules', 'agent-bootstrap.mdc')
  if (existsSync(mdc)) {
    const content = readFileSync(mdc, 'utf-8')
    const ours =
      content.trim() === cursorMdc(canonical).trim() ||
      (content.includes('agent-bootstrap.md') && content.trimStart().startsWith('---') && !content.includes('##'))
    try {
      if (ours) {
        rmSync(mdc)
        push(mdc, 'REMOVED')
      } else {
        push(mdc, 'LEFT', 'file was user-modified; refusing to delete')
      }
    } catch (e) {
      push(mdc, 'ERROR', String(e))
    }
  } else {
    push(mdc, 'NOT_FOUND', 'already absent')
  }

  // Text pointers appended to harness files.
  const textTargets = [
    join(claude.dir, 'CLAUDE.md'),
    join(home, '.codeium', 'windsurf', 'memories', 'global_rules.md'),
    join(home, '.codex', 'AGENTS.md'),
    join(home, '.config', 'opencode', 'AGENTS.md'),
    join(home, '.gemini', 'GEMINI.md')
  ]
  for (const target of textTargets) {
    if (!existsSync(target)) {
      push(target, 'SKIPPED', 'file absent')
      continue
    }
    try {
      const content = readFileSync(target, 'utf-8')
      const { out, removed } = removePointerFromText(content, canonical)
      if (removed === 0) {
        push(target, 'OK', 'no pointer found')
      } else {
        copyFileSync(target, target + '.bak-agent-context-bridge')
        writeFileSync(target, out === '' ? out : out + '\n', 'utf-8')
        push(target, 'REMOVED', `removed ${removed} pointer line(s)`)
      }
    } catch (e) {
      push(target, 'ERROR', String(e))
    }
  }

  // opencode.json instructions entry.
  const oc = join(home, '.config', 'opencode', 'opencode.json')
  const ocData = readJson(oc)
  if (ocData) {
    const instr = ocData.instructions
    if (Array.isArray(instr) && instr.includes(canonicalPosix)) {
      ocData.instructions = instr.filter((i) => i !== canonicalPosix)
      writeJson(oc, ocData)
      push(oc, 'REMOVED', 'instructions entry removed')
    } else {
      push(oc, 'OK', 'no instructions entry found')
    }
  } else {
    push(oc, 'SKIPPED', 'opencode.json does not exist')
  }

  // SessionStart hooks (codex + claude).
  for (const target of [join(home, '.codex', 'hooks.json'), join(claude.dir, 'settings.json')]) {
    const data = readJson(target)
    if (!data) {
      push(target, 'SKIPPED', 'config file does not exist')
      continue
    }
    const hooks = data.hooks as Record<string, unknown> | undefined
    const ss = hooks?.SessionStart
    const { out, removed } = filterSessionStart(ss)
    if (removed === 0) {
      push(target, 'OK', 'no hook found')
    } else {
      ;(data.hooks as Record<string, unknown>).SessionStart = out
      writeJson(target, data)
      push(target, 'REMOVED', `removed ${removed} hook(s)`)
    }
  }

  // MCP entries keyed agent-context-bridge.
  const mcpTargets: Array<[string, string]> = [
    [join(home, '.cursor', 'mcp.json'), 'mcpServers'],
    [join(home, '.codeium', 'windsurf', 'mcp_config.json'), 'mcpServers'],
    [join(home, '.gemini', 'config', 'mcp_config.json'), 'mcpServers'],
    [claude.stateFile, 'mcpServers'],
    [oc, 'mcp']
  ]
  for (const [target, key] of mcpTargets) {
    const data = readJson(target)
    if (!data) {
      push(target, 'SKIPPED', 'config file does not exist', 'mcp')
      continue
    }
    const map = data[key] as Record<string, unknown> | undefined
    if (map && typeof map === 'object' && MCP_NAME in map) {
      delete map[MCP_NAME]
      data[key] = map
      writeJson(target, data)
      push(target, 'REMOVED', 'MCP server entry removed', 'mcp')
    } else {
      push(target, 'OK', 'no MCP entry found', 'mcp')
    }
  }

  return results
}
