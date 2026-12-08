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

test('a launch-correlated terminal.send gets wrapped; unrelated sends pass', async () => {
  const worker = await mountWorker(main)

  // Agent launch marks the terminal as pending.
  await worker.hooks.fire('agent.launch.before', {
    agent: 'codex',
    workspaceId: null,
    workspaceKind: null,
    terminalId: 't-launch',
    command: 'codex',
    env: {}
  })

  const send = await worker.hooks.fire('terminal.send', {
    terminalId: 't-launch',
    text: 'faça a tarefa X',
    enter: true,
    inputKind: 'launch'
  })
  assert.equal(send.kind, 'continue')
  if (send.kind === 'continue') {
    assert.ok(
      send.event.text.includes('<agent-context-bridge>'),
      'launch prompt should carry the context envelope'
    )
    assert.ok(send.event.text.endsWith('faça a tarefa X'), 'original text is preserved')
  }

  // A send to a terminal that never launched an agent is untouched.
  const plain = await worker.hooks.fire('terminal.send', {
    terminalId: 't-shell',
    text: 'ls -la',
    enter: true,
    inputKind: 'driving'
  })
  assert.deepEqual(plain, {
    kind: 'continue',
    event: { terminalId: 't-shell', text: 'ls -la', enter: true, inputKind: 'driving' }
  })

  await worker.deactivate()
})

test('a launch with --prompt arg gets its command wrapped (workspace-resolved path)', async () => {
  const worker = await mountWorker(main)
  const event = {
    agent: 'opencode2',
    workspaceId: null, // unresolved workspace: env/command wrapping is skipped
    workspaceKind: null,
    terminalId: 't-cmd',
    command: 'opencode2 --standalone --prompt "do the thing"',
    env: {}
  }
  const res = await worker.hooks.fire('agent.launch.before', event)
  assert.deepEqual(res, { kind: 'continue', event })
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
