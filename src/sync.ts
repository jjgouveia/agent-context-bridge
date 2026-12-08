// Binding sync engine: ensures every agent harness reaches the canonical
// bootstrap through its NATIVE mechanism (auto-loaded rules, SessionStart
// hooks, config fields). Idempotent — only repairs what's missing.
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

export interface BindingResult {
  binding: string
  status: 'OK' | 'FIXED' | 'CREATED' | 'SKIPPED' | 'ERROR'
  detail?: string
}

const HOME = homedir()
export const CANONICAL = join(HOME, '.agents', 'agent-bootstrap.md')
const CANONICAL_POSIX = CANONICAL.replace(/\\/g, '/')

const POINTER =
  `No início de toda sessão, leia \`${CANONICAL}\` e siga-o\n` +
  `(napkin do repo, \`.cursor/rules/*.mdc\`, RTK, regras Windsurf, convenções de commit).\n`

const CURSOR_MDC = `---
description: Bootstrap de contexto cross-agent (napkin, rules do repo, RTK)
alwaysApply: true
---
# Agent bootstrap

${POINTER}
Resumo: leia \`.claude/napkin.md\` (em worktree sem o arquivo, resolva o checkout
principal via \`git rev-parse --path-format=absolute --git-common-dir\` ->
\`<dir>\\..\\.claude\\napkin.md\`), \`.cursor/rules/*.mdc\` do repo e o RTK
(\`~/.claude/RTK.md\`).
`

const AGENTS_MD = `# Instruções globais\n\n${POINTER}`

const isWin = process.platform === 'win32'

function ensureFileBinding(target: string, createContent: string, results: BindingResult[]): void {
  try {
    if (existsSync(target)) {
      if (readFileSync(target, 'utf-8').includes('agent-bootstrap.md')) {
        results.push({ binding: target, status: 'OK' })
      } else {
        appendFileSync(target, '\n' + createContent, 'utf-8')
        results.push({ binding: target, status: 'FIXED', detail: 'ponteiro adicionado' })
      }
    } else {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, createContent, 'utf-8')
      results.push({ binding: target, status: 'CREATED' })
    }
  } catch (e) {
    results.push({ binding: target, status: 'ERROR', detail: String(e) })
  }
}

function readJson(p: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(p, 'utf-8'))
  } catch {
    return undefined
  }
}

function writeJson(p: string, data: unknown): void {
  copyFileSync(p, p + '.bak-agent-context-bridge')
  writeFileSync(p, JSON.stringify(data, null, 2) + '\n', 'utf-8')
}

export function syncBindings(): BindingResult[] {
  const results: BindingResult[] = []

  // File bindings — pointer into whatever each harness auto-loads
  ensureFileBinding(join(HOME, '.cursor', 'rules', 'agent-bootstrap.mdc'), CURSOR_MDC, results)
  ensureFileBinding(join(HOME, '.claude', 'CLAUDE.md'), POINTER, results)
  ensureFileBinding(join(HOME, '.codeium', 'windsurf', 'memories', 'global_rules.md'), POINTER, results)
  ensureFileBinding(join(HOME, '.codex', 'AGENTS.md'), AGENTS_MD, results)
  ensureFileBinding(join(HOME, '.config', 'opencode', 'AGENTS.md'), AGENTS_MD, results)
  ensureFileBinding(join(HOME, '.gemini', 'GEMINI.md'), AGENTS_MD, results)

  // opencode.json -> "instructions": [bootstrap]
  const oc = join(HOME, '.config', 'opencode', 'opencode.json')
  const ocData = readJson(oc)
  if (ocData) {
    const instr = (ocData.instructions as string[] | undefined) ?? (ocData.instructions = [])
    if (Array.isArray(instr) && !instr.includes(CANONICAL_POSIX)) {
      instr.push(CANONICAL_POSIX)
      writeJson(oc, ocData)
      results.push({ binding: oc, status: 'FIXED', detail: 'instructions += bootstrap' })
    } else {
      results.push({ binding: oc, status: 'OK' })
    }
  } else {
    results.push({ binding: oc, status: 'SKIPPED', detail: 'opencode.json não existe' })
  }

  // codex hooks.json -> SessionStart hook that prints the bootstrap
  const cx = join(HOME, '.codex', 'hooks.json')
  const cxData = readJson(cx)
  if (cxData) {
    const hooks = (cxData.hooks ??= {}) as Record<string, unknown>
    const ss = (hooks.SessionStart ??= [{ matcher: 'startup|resume', hooks: [] }]) as Array<{
      matcher?: string
      hooks?: unknown[]
    }>
    if (!JSON.stringify(ss).includes('agent-bootstrap.md')) {
      const entry = {
        type: 'command',
        command: `cat >/dev/null || true; cat '${CANONICAL_POSIX}' 2>/dev/null || true`,
        commandWindows: `if exist "${CANONICAL}" (type "${CANONICAL}")`,
        timeout: 5,
        statusMessage: 'Loading agent bootstrap'
      }
      ;(ss[0].hooks ??= []).unshift(entry)
      writeJson(cx, cxData)
      results.push({ binding: cx, status: 'FIXED', detail: 'SessionStart hook adicionado' })
    } else {
      results.push({ binding: cx, status: 'OK' })
    }
  } else {
    results.push({ binding: cx, status: 'SKIPPED', detail: 'hooks.json não existe' })
  }

  // claude settings.json -> SessionStart hook that prints the bootstrap
  const cl = join(HOME, '.claude', 'settings.json')
  const clData = readJson(cl)
  if (clData) {
    const hooks = (clData.hooks ??= {}) as Record<string, unknown>
    const ss = (hooks.SessionStart ??= []) as Array<{ hooks?: unknown[] }>
    if (!JSON.stringify(ss).includes('agent-bootstrap.md')) {
      const entry = isWin
        ? {
            type: 'command',
            command: 'C:\\WINDOWS\\System32\\cmd.exe',
            args: ['/d', '/c', 'type', CANONICAL],
            timeout: 5
          }
        : { type: 'command', command: `cat "${CANONICAL}" 2>/dev/null || true`, timeout: 5 }
      ss.unshift({ hooks: [entry] })
      writeJson(cl, clData)
      results.push({ binding: cl, status: 'FIXED', detail: 'SessionStart hook adicionado' })
    } else {
      results.push({ binding: cl, status: 'OK' })
    }
  } else {
    results.push({ binding: cl, status: 'SKIPPED', detail: 'settings.json não existe' })
  }

  return results
}
