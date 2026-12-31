import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// What the agent did after a block, and allowing one exact command that keeps coming back.
const ROOT = '/work/infra'
const DAY = 86_400_000

function world(on: On, cwd: { at: string } = { at: ROOT }) {
  const clock = mock.clock(on, { now: 100 * DAY })
  mock.store(on)
  on('command.register', () => ({ value: { command: 'guard' } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.root', () => ({ value: ROOT }))
  on('session.cwd', () => ({ value: cwd.at }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('fs.exists', () => ({ value: false }))
  on('tool.call', () => ({ result: {} }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  return clock
}

const start = { cwd: ROOT, surface: 'desktop', isInteractive: true } as const
const done = (answer: string) => ({ answer, durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' }) as const
const PANE = {
  plugin: 'guardrails',
  surface: 'desktop',
  component: 'Pane',
  requestId: 'guardrails',
  props: { title: 'guardrails', isFocused: false, bodyColumns: 90, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

test('a turn that ends with a question counts as asked, a report as moved on', async ($, on) => {
  world(on)
  await $.session.start(start)
  await $.tool.call({ tool: 'Bash', command: 'rm -rf build' })
  await $.turn.complete(done('That was blocked. Should I leave it?'))
  await $.tool.call({ tool: 'Bash', command: 'rm -rf dist' })
  await $.turn.complete(done('Left it in place. Tests pass.'))

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /asked 1 · moved on 1/ })).toBeDefined()
  await ui.unmount()
})

test('an interrupted turn says nothing about the agent', async ($, on) => {
  world(on)
  await $.session.start(start)
  await $.tool.call({ tool: 'Bash', command: 'rm -rf build' })
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: true, turnId: 't', reason: 'aborted' })
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /asked|moved on|tried again/ })).toBeUndefined()
  await ui.unmount()
})

test('a command blocked on three days can be allowed, exactly and only there', async ($, on) => {
  const cwd = { at: ROOT }
  const clock = world(on, cwd)
  const command = 'terraform destroy -target=module.preview'
  const denied = async (c: string) => 'deny' in (await $.tool.call({ tool: 'Bash', command: c }))
  await $.session.start(start)
  for (let day = 0; day < 3; day++) {
    expect(await denied(command)).toBe(true)
    await clock.advance(DAY)
  }

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'allow-0' })
  expect(await denied(command)).toBe(false)
  expect(await denied('terraform destroy')).toBe(true)
  expect(await denied(`${command} && rm -rf /`)).toBe(true)
  cwd.at = `${ROOT}/prod`
  expect(await denied(command)).toBe(true)
  cwd.at = ROOT

  await ui.press({ key: 'unallow-0' })
  expect(await denied(command)).toBe(true)
  await ui.unmount()
})
