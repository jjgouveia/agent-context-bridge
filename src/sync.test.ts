// Sync/unsync tests on throwaway HOMEs — the consent model in action:
// checkOnly never writes, write mode only touches detected harnesses, and
// unsync reverts exactly what sync added.
import { assert, test } from 'orca/testing'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { syncBindings, unsyncBindings, shQuote, claudePaths } from './sync'

function freshHome(): string {
  return mkdtempSync(join(tmpdir(), 'acb-home-'))
}

function treeFiles(home: string): string[] {
  try {
    return execSync(`find "${home.replace(/\\/g, '/')}" -type f`, { shell: '/bin/sh' })
      .toString()
      .trim()
      .split('\n')
      .filter(Boolean)
  } catch {
    return []
  }
}

test('checkOnly mode writes nothing anywhere', () => {
  const home = freshHome()
  mkdirSync(join(home, '.claude'), { recursive: true })
  const before = treeFiles(home)
  const results = syncBindings({ checkOnly: true, home })
  assert.equal(treeFiles(home).length, before.length, 'zero files created')
  const missing = results.filter((r) => r.status === 'MISSING')
  assert.ok(missing.length > 0, 'unprovisioned bindings report MISSING')
  assert.ok(
    !results.some((r) => r.status === 'CREATED' || r.status === 'FIXED'),
    'nothing claims to be created or fixed in checkOnly'
  )
  rmSync(home, { recursive: true, force: true })
})

test('harnesses that are not installed are skipped, not created', () => {
  const home = freshHome()
  mkdirSync(join(home, '.claude'), { recursive: true })
  // no .cursor, no .codex, no .gemini, no .codeium, no .config/opencode
  const results = syncBindings({ home })
  const skipped = results.filter((r) => r.detail === 'harness not detected')
  assert.ok(skipped.length >= 5, `absent harnesses skipped (got ${skipped.length})`)
  assert.ok(!existsSync(join(home, '.cursor')), 'no cursor dir created')
  assert.ok(!existsSync(join(home, '.codex')), 'no codex dir created')
  assert.ok(!existsSync(join(home, '.gemini')), 'no gemini dir created')
  assert.ok(existsSync(join(home, '.claude', 'CLAUDE.md')), 'claude binding provisioned (installed)')
  assert.ok(existsSync(join(home, '.agents', 'agent-bootstrap.md')), 'canonical always seeded')
  rmSync(home, { recursive: true, force: true })
})

test('the written pointer says only what it must, in English', () => {
  const home = freshHome()
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(home, '.codex'), { recursive: true })
  syncBindings({ home })
  const claude = readFileSync(join(home, '.claude', 'CLAUDE.md'), 'utf-8')
  assert.ok(claude.includes('agent-bootstrap.md'), 'points at the canonical file')
  assert.ok(!claude.includes('RTK'), 'no machine-specific RTK reference')
  assert.ok(!claude.includes('napkin'), 'no machine-specific napkin reference')
  assert.ok(!/início de toda sessão|Instruções globais/.test(claude), 'no Portuguese glue text')
  const codex = readFileSync(join(home, '.codex', 'AGENTS.md'), 'utf-8')
  assert.ok(codex.includes('At the start of every session'), 'English pointer')
  rmSync(home, { recursive: true, force: true })
})

test('shQuote survives spaces and single quotes in paths', () => {
  assert.equal(shQuote('/home/joao/file.md'), `'/home/joao/file.md'`)
  assert.equal(shQuote(`/home/o'brien/file.md`), `'/home/o'\\''brien/file.md'`)
  const spaced = shQuote('C:/Users/João Silva/.agents/agent-bootstrap.md')
  assert.ok(spaced.startsWith(`'`) && spaced.endsWith(`'`), 'whole path single-quoted')
})

test('unsync reverts a full sync and preserves pre-existing user content', () => {
  const home = freshHome()
  for (const d of ['.claude', '.codex', '.config/opencode']) {
    mkdirSync(join(home, ...d.split('/')), { recursive: true })
  }
  // pre-existing user content in CLAUDE.md — must survive byte-identical
  const userContent = '# My own rules\n\n- be concise\n'
  writeFileSync(join(home, '.claude', 'CLAUDE.md'), userContent, 'utf-8')
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo user-hook' }] }] } }), 'utf-8')
  writeFileSync(join(home, '.codex', 'hooks.json'), '{}', 'utf-8')
  writeFileSync(join(home, '.config', 'opencode', 'opencode.json'), '{}', 'utf-8')

  syncBindings({ home })
  assert.ok(readFileSync(join(home, '.claude', 'CLAUDE.md'), 'utf-8').includes('agent-bootstrap.md'), 'sync wrote the pointer')

  const results = unsyncBindings({ home })

  assert.equal(readFileSync(join(home, '.claude', 'CLAUDE.md'), 'utf-8'), userContent, 'user content byte-identical after unsync')
  const settings = readFileSync(join(home, '.claude', 'settings.json'), 'utf-8')
  assert.ok(!settings.includes('agent-bootstrap'), 'our hook gone from settings.json')
  assert.ok(settings.includes('user-hook'), 'user hook preserved')
  const hooks = readFileSync(join(home, '.codex', 'hooks.json'), 'utf-8')
  assert.ok(!hooks.includes('agent-bootstrap'), 'our hook gone from hooks.json')
  const oc = readFileSync(join(home, '.config', 'opencode', 'opencode.json'), 'utf-8')
  assert.ok(!oc.includes('agent-bootstrap'), 'instructions + mcp entries gone from opencode.json')
  assert.ok(results.some((r) => r.status === 'REMOVED'), 'reports removals')
  // the canonical bootstrap is user content: never removed
  assert.ok(existsSync(join(home, '.agents', 'agent-bootstrap.md')), 'canonical bootstrap left in place')
  rmSync(home, { recursive: true, force: true })
})

test('unsync removes legacy Portuguese pointers too', () => {
  const home = freshHome()
  mkdirSync(join(home, '.codex'), { recursive: true })
  const canonical = join(home, '.agents', 'agent-bootstrap.md')
  const legacy =
    '# Instruções globais\n\n' +
    `No início de toda sessão, leia \`${canonical}\` e siga-o\n` +
    '(napkin do repo, `.cursor/rules/*.mdc`, RTK, regras Windsurf, convenções de commit).\n'
  writeFileSync(join(home, '.codex', 'AGENTS.md'), legacy, 'utf-8')
  unsyncBindings({ home })
  const out = readFileSync(join(home, '.codex', 'AGENTS.md'), 'utf-8')
  assert.ok(!out.includes('agent-bootstrap'), 'legacy pointer removed')
  assert.ok(!out.includes('RTK'), 'legacy continuation line removed')
  rmSync(home, { recursive: true, force: true })
})

test('a user-modified mdc is never deleted', () => {
  const home = freshHome()
  mkdirSync(join(home, '.cursor', 'rules'), { recursive: true })
  const mdc = join(home, '.cursor', 'rules', 'agent-bootstrap.mdc')
  writeFileSync(mdc, '# my heavily edited version\n\nwith custom stuff and agent-bootstrap.md mention\n', 'utf-8')
  const results = unsyncBindings({ home })
  assert.ok(existsSync(mdc), 'user-modified file left alone')
  assert.ok(
    results.some((r) => r.binding === mdc && r.status === 'LEFT'),
    'reported as LEFT'
  )
  rmSync(home, { recursive: true, force: true })
})

// --- CLAUDE_CONFIG_DIR -------------------------------------------------------
// Claude Code reads settings.json, CLAUDE.md and .claude.json from
// $CLAUDE_CONFIG_DIR when it is set; the bindings must land there.

function seedClaude(dir: string, stateFile: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'settings.json'), '{}', 'utf-8')
  writeFileSync(stateFile, JSON.stringify({ numStartups: 1 }), 'utf-8')
}

function countHooks(settingsPath: string): number {
  const data = JSON.parse(readFileSync(settingsPath, 'utf-8'))
  return JSON.stringify(data.hooks?.SessionStart ?? []).split('agent-bootstrap.md').length - 1
}

test('claudePaths: unset or empty keeps ~/.claude and ~/.claude.json', () => {
  const home = '/h'
  for (const env of [{}, { CLAUDE_CONFIG_DIR: '' }, { CLAUDE_CONFIG_DIR: '   ' }]) {
    const p = claudePaths(home, env)
    assert.equal(p.dir, join(home, '.claude'))
    assert.equal(p.stateFile, join(home, '.claude.json'))
    assert.equal(p.custom, false)
  }
})

test('claudePaths: expands ~ and puts .claude.json inside the config dir', () => {
  const home = '/h'
  const p = claudePaths(home, { CLAUDE_CONFIG_DIR: '~/.claude-work' })
  assert.equal(p.dir, join(home, '.claude-work'))
  assert.equal(p.stateFile, join(home, '.claude-work', '.claude.json'))
  assert.equal(p.custom, true)
  assert.equal(claudePaths(home, { CLAUDE_CONFIG_DIR: '~' }).dir, home)
  assert.equal(claudePaths(home, { CLAUDE_CONFIG_DIR: '/srv/cc' }).stateFile, join('/srv/cc', '.claude.json'))
})

test('without CLAUDE_CONFIG_DIR: CLAUDE.md, hook and MCP go to ~/.claude and ~/.claude.json', () => {
  const home = freshHome()
  seedClaude(join(home, '.claude'), join(home, '.claude.json'))
  syncBindings({ home, env: {} })
  assert.ok(readFileSync(join(home, '.claude', 'CLAUDE.md'), 'utf-8').includes('agent-bootstrap.md'), 'pointer in ~/.claude/CLAUDE.md')
  assert.equal(countHooks(join(home, '.claude', 'settings.json')), 1, 'hook in ~/.claude/settings.json')
  const state = JSON.parse(readFileSync(join(home, '.claude.json'), 'utf-8'))
  assert.ok(state.mcpServers?.['agent-context-bridge'], 'MCP in ~/.claude.json')
  assert.equal(state.numStartups, 1, 'Claude state preserved')
  rmSync(home, { recursive: true, force: true })
})

test('with CLAUDE_CONFIG_DIR=~/.claude-work: bindings land in the config dir, ~/.claude untouched', () => {
  const home = freshHome()
  const work = join(home, '.claude-work')
  seedClaude(work, join(work, '.claude.json'))
  // the old layout also exists — it must not be written to
  mkdirSync(join(home, '.claude'), { recursive: true })
  const legacyRules = '# legacy rules that still live in ~/.claude\n'
  writeFileSync(join(home, '.claude', 'CLAUDE.md'), legacyRules, 'utf-8')
  writeFileSync(join(home, '.claude.json'), '{}', 'utf-8')

  const results = syncBindings({ home, env: { CLAUDE_CONFIG_DIR: '~/.claude-work' } })

  assert.ok(readFileSync(join(work, 'CLAUDE.md'), 'utf-8').includes('agent-bootstrap.md'), 'pointer in $CLAUDE_CONFIG_DIR/CLAUDE.md')
  assert.equal(countHooks(join(work, 'settings.json')), 1, 'hook in $CLAUDE_CONFIG_DIR/settings.json')
  const state = JSON.parse(readFileSync(join(work, '.claude.json'), 'utf-8'))
  assert.ok(state.mcpServers?.['agent-context-bridge'], 'MCP in $CLAUDE_CONFIG_DIR/.claude.json')
  assert.equal(readFileSync(join(home, '.claude', 'CLAUDE.md'), 'utf-8'), legacyRules, '~/.claude/CLAUDE.md untouched')
  assert.equal(readFileSync(join(home, '.claude.json'), 'utf-8'), '{}', '~/.claude.json untouched')
  assert.ok(!results.some((r) => r.binding.startsWith(join(home, '.claude') + '/') || r.binding === join(home, '.claude.json')), 'no binding reported under ~/.claude')
  // the legacy rules are harvested into the seeded bootstrap so they are not lost
  assert.ok(readFileSync(join(home, '.agents', 'agent-bootstrap.md'), 'utf-8').includes('legacy rules'), 'legacy CLAUDE.md harvested')

  // unsync honors the same directory
  unsyncBindings({ home, env: { CLAUDE_CONFIG_DIR: '~/.claude-work' } })
  assert.equal(countHooks(join(work, 'settings.json')), 0, 'hook removed from config dir')
  assert.ok(!readFileSync(join(work, '.claude.json'), 'utf-8').includes('agent-context-bridge'), 'MCP removed from config dir')
  rmSync(home, { recursive: true, force: true })
})

test('sync is idempotent (with and without CLAUDE_CONFIG_DIR): second run changes nothing', () => {
  for (const env of [{}, { CLAUDE_CONFIG_DIR: '~/.claude-work' }]) {
    const home = freshHome()
    const p = claudePaths(home, env)
    seedClaude(p.dir, p.stateFile)
    syncBindings({ home, env })
    const snap = () => [join(p.dir, 'CLAUDE.md'), join(p.dir, 'settings.json'), p.stateFile].map((f) => readFileSync(f, 'utf-8'))
    const first = snap()
    const second = syncBindings({ home, env })
    assert.deepEqual(snap(), first, 'files byte-identical after second sync')
    assert.equal(countHooks(join(p.dir, 'settings.json')), 1, 'exactly one hook')
    assert.equal(readFileSync(join(p.dir, 'CLAUDE.md'), 'utf-8').split('agent-bootstrap.md').length - 1, 1, 'exactly one pointer')
    assert.ok(!second.some((r) => r.status === 'FIXED' || r.status === 'CREATED'), 'second run reports nothing fixed/created')
    rmSync(home, { recursive: true, force: true })
  }
})

test('an explicit home never inherits a real CLAUDE_CONFIG_DIR from the shell', () => {
  const home = freshHome()
  mkdirSync(join(home, '.claude'), { recursive: true })
  const saved = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = join(home, 'must-not-be-used')
  try {
    syncBindings({ home })
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = saved
  }
  assert.ok(!existsSync(join(home, 'must-not-be-used')), 'shell CLAUDE_CONFIG_DIR ignored when home is given')
  assert.ok(existsSync(join(home, '.claude', 'CLAUDE.md')), 'default layout used')
  rmSync(home, { recursive: true, force: true })
})
