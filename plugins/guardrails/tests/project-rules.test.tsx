import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// Per-project rules end to end: the file is read from the project, tool calls obey it,
// and it can't switch the person's own rules off until they allow it.
const ROOT = '/work/infra'
const FILE = `${ROOT}/.claude/guardrails.json`

function world(on: On, files: Record<string, string>, at: { root: string } = { root: ROOT }) {
  mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  on('command.register', () => ({ value: { command: 'guard' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.root', () => ({ value: at.root }))
  on('session.cwd', () => ({ value: at.root }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // the engine hands over an absolute path, with a drive letter on Windows
  const find = (path: string) => Object.entries(files).find(([name]) => path.replace(/\\/g, '/').endsWith(name))?.[1]
  on('fs.exists', (_, e) => ({ value: find(e.path) !== undefined }))
  on('fs.read', (_, e) => ({ value: find(e.path) ?? '' }))
  on('tool.call', () => ({ result: {} }))
}

const start = { cwd: ROOT, surface: 'desktop', isInteractive: true } as const
const PANE = {
  plugin: 'guardrails',
  surface: 'desktop',
  component: 'Pane',
  requestId: 'guardrails',
  props: { title: 'guardrails', isFocused: false, bodyColumns: 90, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

test('without a project file the global rules apply', async ($, on) => {
  world(on, {})
  await $.session.start(start)
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'rm -rf build' }))).toBe(true)
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'npm install lodash' }))).toBe(false)
})

test('a project file adds rules and patterns', async ($, on) => {
  world(on, { [FILE]: JSON.stringify({ enable: ['no-installs'], custom: [{ pattern: 'terraform\\s+apply', note: 'apply goes through CI' }] }) })
  await $.session.start(start)
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'npm install lodash' }))).toBe(true)
  expect(JSON.stringify(await $.tool.call({ tool: 'Bash', command: 'terraform apply' }))).toContain('apply goes through CI')
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'rm -rf build' }))).toBe(true)
})

test('moving to another project loads its rules', async ($, on) => {
  const at = { root: '/work/other' }
  world(on, { [FILE]: '{"enable":["no-installs"]}' }, at)
  await $.session.start(start)
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'npm install lodash' }))).toBe(false)
  at.root = ROOT
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'npm install lodash' }))).toBe(true)
})

test('a project file turns a rule off only after the person allows it in the panel', async ($, on) => {
  world(on, { [FILE]: '{"disable":["no-rm-rf"]}' })
  await $.session.start(start)
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'rm -rf build' }))).toBe(true)

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /Wants to turn off: no-rm-rf/ })).toBeDefined()
  await ui.press({ key: 'trust' })
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'rm -rf build' }))).toBe(false)
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'git push --force' }))).toBe(true)

  await ui.press({ key: 'trust' })
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'rm -rf build' }))).toBe(true)
  await ui.unmount()
})

test('a broken project file is reported and the global rules stay on', async ($, on) => {
  world(on, { [FILE]: '{ nope' })
  await $.session.start(start)
  expect('deny' in (await $.tool.call({ tool: 'Bash', command: 'rm -rf build' }))).toBe(true)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /not valid JSON/ })).toBeDefined()
  await ui.unmount()
})
