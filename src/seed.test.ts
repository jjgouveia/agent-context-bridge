// Pure-composition tests for the bootstrap harvest — no Orca runtime needed.
import { assert, test } from 'orca/testing'
import { composeBootstrap } from './seed'

test('harvested content is composed with provenance sections', () => {
  const out = composeBootstrap(
    [{ label: '~/.claude/CLAUDE.md', content: '# Minhas regras\n\n- commits sem trailer de IA\n- respostas em pt-BR\n' }],
    '2026-12-08'
  )
  assert.ok(out.includes('## Migrado de ~/.claude/CLAUDE.md'), 'section keeps provenance')
  assert.ok(out.includes('commits sem trailer de IA'), 'real content migrated')
  assert.ok(out.includes('2026-12-08'), 'dated draft')
  assert.ok(out.includes('Revise'), 'asks for review')
})

test('pointers back to the bootstrap are never harvested (circularity guard)', () => {
  const out = composeBootstrap(
    [{
      label: '~/.gemini/GEMINI.md',
      content: '# Regras\n\nNo início de toda sessão, leia `~/.agents/agent-bootstrap.md` e siga-o.\n- prefira respostas diretas e curtas\n'
    }],
    '2026-12-08'
  )
  assert.ok(!out.includes('leia `~/.agents/agent-bootstrap.md`'), 'pointer line filtered out')
  assert.ok(out.includes('prefira respostas diretas'), 'real rule kept')
})

test('identical files copied across harnesses are migrated once', () => {
  const same = '# Instruções globais\n\n- use conventional commits sempre\n'
  const out = composeBootstrap(
    [
      { label: '~/.codex/AGENTS.md', content: same },
      { label: '~/.gemini/GEMINI.md', content: same }
    ],
    '2026-12-08'
  )
  assert.ok(out.includes('~/.codex/AGENTS.md'), 'first copy kept')
  assert.ok(!out.includes('~/.gemini/GEMINI.md'), 'duplicate dropped')
})

test('yaml frontmatter is stripped from cursor rules', () => {
  const out = composeBootstrap(
    [{ label: '~/.cursor/rules/no-ai-in-commits.mdc', content: '---\ndescription: x\nalwaysApply: true\n---\n# Commits sem menção a IA\n\n- nunca escreva Co-authored-by\n' }],
    '2026-12-08'
  )
  assert.ok(!out.includes('alwaysApply'), 'frontmatter gone')
  assert.ok(out.includes('nunca escreva Co-authored-by'), 'rule body kept')
})

test('nothing real to migrate yields empty string (caller falls back to template)', () => {
  assert.equal(composeBootstrap([], '2026-12-08'), '')
  assert.equal(
    composeBootstrap([{ label: 'x', content: 'leia agent-bootstrap.md\n' }], '2026-12-08'),
    '',
    'pure-pointer files do not count as content'
  )
})
