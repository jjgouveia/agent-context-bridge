// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Button,
  Heading,
  KeyValue,
  List,
  ListItem,
  plugin,
  read,
  Row,
  Separator,
  set,
  Stack,
  Text,
  type IconName,
  type PanelContext
} from 'orca'
import type { AcbBinding, AcbState } from './protocol'

const state = atom<AcbState | null>(null)
const syncing = atom(false)

async function refresh(): Promise<void> {
  set(state, await plugin.request('acb.state'))
}

async function runSync(): Promise<void> {
  set(syncing, true)
  try {
    set(state, await plugin.request('acb.sync'))
  } finally {
    set(syncing, false)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('acb.changed', () => void refresh()))
  void refresh()
}

function bindingIcon(b: AcbBinding): IconName {
  if (b.status === 'OK') return 'check'
  if (b.status === 'SKIPPED') return 'remove'
  if (b.status === 'MISSING') return 'warning'
  if (b.status === 'ERROR') return 'error'
  return 'warning' // FIXED / CREATED — repaired by sync
}

function statusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'OK') return 'success'
  if (status === 'SKIPPED') return 'neutral'
  if (status === 'MISSING') return 'warning'
  if (status === 'ERROR') return 'danger'
  return 'warning'
}

export default function Panel() {
  const s = read(state)
  const busy = read(syncing)
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading>Context Bridge</Heading>
        <Badge tone={s && s.ok === s.total ? 'success' : 'warning'}>
          {s ? `${s.ok}/${s.total} bindings` : '…'}
        </Badge>
      </Row>
      <Text muted size="xs">
        Injeta o bootstrap canônico em prompts que o Orca submete a qualquer agente, e mantém os
        bindings de arquivo de cada harness provisionados.
      </Text>
      <Separator />
      <List label="Bindings">
        {s?.bindings.map((b) => (
          <ListItem
            key={`${b.path}#${b.mechanism ?? "file"}`}
            title={b.label}
            description={`${b.path}${b.detail ? `\n${b.detail}` : ''}`}
            icon={bindingIcon(b)}
          />
        ))}
      </List>
      <Separator />
      <KeyValue
        label="Contexto"
        items={[
          { label: 'Fonte', value: s?.contextPath ?? 'nenhum arquivo encontrado', code: true },
          { label: 'Tamanho', value: s ? `${s.contextBytes} B` : '-' },
          { label: 'Modo de injeção', value: s?.injectPrompts ?? '-' },
          {
            label: 'Terminais injetados',
            value: s?.injectedTerminals ?? 0,
            tone: s && s.injectedTerminals > 0 ? 'accent' : 'neutral'
          }
        ]}
      />
      <Row gap="xs">
        <Button onPress={runSync} disabled={busy}>
          {busy ? 'Syncing…' : 'Re-sync bindings'}
        </Button>
        <Button variant="ghost" onPress={() => void refresh()}>
          Refresh
        </Button>
      </Row>
    </Stack>
  )
}
