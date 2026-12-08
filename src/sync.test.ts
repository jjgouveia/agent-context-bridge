// Sync/unsync tests on throwaway HOMEs — the consent model in action:
// checkOnly never writes, write mode only touches detected harnesses, and
// unsync reverts exactly what sync added.
import { assert, test } from 'orca/testing'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { syncBindings, unsyncBindings, shQuote } from './sync'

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
