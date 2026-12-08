// Runs the hooks as Orca would, with this worker as the only plugin in the chain.
import { assert, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const prompt = (text: string, inputKind: 'launch' | 'orchestration' | 'driving' = 'launch') => ({
  agent: 'codex',
  terminalId: 't-abc',
  prompt: text,
  inputKind
})

test('injects context once per terminal, then passes prompts through', async () => {
  const worker = await mountWorker(main)

  const first = await worker.hooks.fire('agent.prompt.before', prompt('faça a tarefa X'))
  assert.equal(first.kind, 'continue')
  if (first.kind === 'continue') {
    assert.ok(
      first.event.prompt.includes('<agent-context-bridge>'),
      'first prompt should carry the context envelope'
    )
    assert.ok(first.event.prompt.endsWith('faça a tarefa X'), 'original prompt is preserved')
  }

  const second = await worker.hooks.fire('agent.prompt.before', prompt('segunda mensagem'))
  assert.deepEqual(second, {
    kind: 'continue',
    event: prompt('segunda mensagem')
  })

  await worker.deactivate()
})

test('a prompt already carrying the context is never re-wrapped', async () => {
  const worker = await mountWorker(main)
  const already = prompt('<agent-context-bridge>\nstuff\n</agent-context-bridge>\n\nwork')
  const res = await worker.hooks.fire('agent.prompt.before', already)
  assert.deepEqual(res, { kind: 'continue', event: already })
  await worker.deactivate()
})

test('launch env injection passes through when the workspace cannot be resolved', async () => {
  const worker = await mountWorker(main)
  const event = {
    agent: 'codex',
    workspaceId: null,
    workspaceKind: null,
    command: 'codex',
    env: {}
  }
  const res = await worker.hooks.fire('agent.launch.before', event)
  assert.deepEqual(res, { kind: 'continue', event })
  await worker.deactivate()
})
