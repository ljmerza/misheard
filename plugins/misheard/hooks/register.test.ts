import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import {
  addToGlossary,
  applyAlways,
  applyChosen,
  askAbout,
  findDoubts,
  parseChosen,
  parseGlossary,
  removeFromGlossary,
} from './glossary'
import { parseNumbers, shouldCheck } from './register'
import { describeSuggestions, readHistory, scan, splitParts } from './scan'

const GLOSSARY = `# Misheard words

## Always

- Jira: giro, local jail
- pay run: pay rent
- Quill: quail
- qpass: quail pass

## Depends

- Jira: gear (when it means tickets)
- Zorvath: general
`
const entries = parseGlossary(GLOSSARY)
const swap = (text: string) => applyAlways(text, entries).text
const typed = (text: string) => ({ text, origin: { kind: 'composer' as const }, wait: false })
const slash = (args: string) => ({
  command: 'misheard',
  args,
  origin: { kind: 'composer' as const },
  presentation: { isFullscreen: false, columns: 120 },
})

function fakeModel(on: On, reply: string) {
  const asked: string[] = []
  on('model.complete', async (_$, e) => {
    asked.push(e.prompt)
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
    return { value: { isAnswered: true, text: reply, usage } }
  })
  return asked
}

function captureSubmit(on: On) {
  const seen: { text: string; context?: readonly string[] }[] = []
  on('prompt.submit', async (_$, e) => {
    seen.push({ text: e.text, context: e.context })
    return { text: e.text }
  })
  return seen
}

const PROJECT = '/work/repo/docs/words.md'
const PERSONAL = '/home/me/.claude/misheard.md'

// Files in memory. The project's glossary sits one folder above the root, behind a link.
function fakeFiles(on: On, start: Record<string, string> = { [PROJECT]: GLOSSARY }, conflicts = 0) {
  const disk = { files: { ...start }, version: 1, misses: conflicts }
  const real = (path: string) => (path === '/work/repo/.claude/misheard.md' ? PROJECT : path)
  mock.env(on, { HOME: '/home/me' })
  on('ui.toast', async () => ({ value: undefined }))
  on('tool.register', async (_$, e) => ({ value: { name: e.name } as never }))
  on('session.root', async () => ({ value: '/work/repo/sub' }))
  on('fs.stat', async (_$, e) => {
    const text = disk.files[real(e.path)]
    if (text === undefined) throw new Error('ENOENT')
    return { value: { kind: 'file' as const, size: text.length, mtimeMs: 1, isLink: false, realPath: real(e.path), version: disk.version } }
  })
  on('fs.read', async (_$, e) => ({ value: (disk.files[real(e.path)] ?? '').slice(e.offset ?? 0) }))
  on('fs.write', async (_$, e) => {
    if (e.path !== real(e.path)) throw new Error('wrote through the link')
    disk.version++
    if (disk.misses > 0) {
      disk.misses--
      return { value: { isSet: false, version: disk.version } }
    }
    disk.files[e.path] = e.text
    return { value: { isSet: true, version: disk.version } }
  })
  return disk
}

test('always forms: whole words, longest first, suffix kept', () => {
  expect(swap('open Giro and quail pass it')).toBe('open Jira and qpass it')
  expect(swap("Quail's two pay rents.")).toBe("Quill's two pay runs.")
  const code = 'giroscope, src/giro/a.py, giro.py, `giro` and --giro'
  expect(swap(code)).toBe(code)
})

test('doubts are numbered in place and only the chosen ones change', () => {
  const text = 'see what general said, the gear ticket is stuck in gear'
  const doubts = findDoubts(text, entries)
  expect(askAbout(text, doubts)).toContain('see what [1: general] said, the [2: gear] ticket is stuck in [3: gear]')
  expect(askAbout(text, doubts)).toContain('2: "gear" or "Jira"? "Jira" means: when it means tickets')
  expect(applyChosen(text, doubts, [1, 2]).text).toBe('see what Zorvath said, the Jira ticket is stuck in gear')
  expect(findDoubts('nothing doubtful', entries)).toEqual([])
})

test('an unusable reply chooses nothing', () => {
  expect(parseChosen('<misheard>1, 3, 9</misheard>', 3)).toEqual([1, 3])
  expect(parseChosen('<misheard>none</misheard>', 3)).toEqual([])
  expect(parseChosen('Sure! 1 and 2.', 3)).toEqual([])
  expect(parseChosen('<misheard>all of them, 1</misheard>', 3)).toEqual([])
})

test('adding and removing entries', () => {
  const add = (heard: string, right: string, isAlways = true, hint?: string) => addToGlossary(GLOSSARY, { heard, right, isAlways, hint })
  expect(add('jiro', 'Jira').markdown).toContain('- Jira: giro, local jail, jiro\n')
  expect(add('ticket board', 'Jira', false, 'the tool').markdown).toContain('- Zorvath: general\n- Jira: ticket board (the tool)\n')
  expect(add('k', 'Quill').message).toContain('only when the sentence fits')
  expect(add('giro', 'Euro').isChanged).toBe(false)
  expect(add('Quill', 'chat').isChanged).toBe(false)
  expect(removeFromGlossary(GLOSSARY, 'GIRO').markdown).toContain('- Jira: local jail\n')
  expect(removeFromGlossary(GLOSSARY, 'pay rent').markdown).not.toContain('pay run')
  expect(removeFromGlossary(GLOSSARY, 'nope').isChanged).toBe(false)
})

test('a prompt with only always forms is corrected without the model, with the original beside it', async ($, on) => {
  fakeFiles(on)
  const asked = fakeModel(on, '')
  const seen = captureSubmit(on)
  mock.store(on)

  await $.prompt.submit(typed('send quail the giro link'))

  expect(asked.length).toBe(0)
  expect(seen[0]!.text).toBe('send Quill the Jira link')
  expect(seen[0]!.context?.[0]).toContain('"send quail the giro link"')
})

test('a doubtful word goes to the model, and the instant swaps stand whatever it says', async ($, on) => {
  fakeFiles(on)
  const asked = fakeModel(on, '<misheard>1</misheard>')
  const seen = captureSubmit(on)
  mock.store(on)

  await $.prompt.submit(typed('ask general about the pay rent'))

  expect(asked[0]).toContain('ask [1: general] about the pay run')
  expect(seen[0]!.text).toBe('ask Zorvath about the pay run')
})

test('left alone: no glossary, slash commands, code fences, notifications, switched off', async ($, on) => {
  const disk = fakeFiles(on)
  const seen = captureSubmit(on)
  mock.store(on)

  await $.prompt.submit(typed('fix ```giro```'))
  await $.prompt.submit({ ...typed('giro finished'), origin: { kind: 'task-notification' } })
  await $.command.run(slash('off'))
  await $.prompt.submit(typed('open giro'))
  await $.command.run(slash('on'))
  disk.files = {}
  await $.prompt.submit(typed('open giro'))

  expect(seen.map(prompt => prompt.text)).toEqual(['fix ```giro```', 'giro finished', 'open giro', 'open giro'])
  expect(seen.every(prompt => prompt.context === undefined)).toBe(true)
  expect(shouldCheck('/misheard off')).toBe(false)
})

test('/misheard add and remove edit the file, retrying when another session wrote first', async ($, on) => {
  const disk = fakeFiles(on, undefined, 2)
  mock.store(on)

  expect((await $.command.run(slash('add guitar = Jira'))).text).toBe('Added: guitar → Jira.')
  expect(disk.files[PROJECT]).toContain('- Jira: giro, local jail, guitar\n')
  expect((await $.command.run(slash('remove guitar'))).text).toBe('Removed: guitar → Jira.')
  expect(disk.files[PROJECT]).toBe(GLOSSARY)
})

test('a new word goes to the project list, the personal one without a project list, or where it is told', async ($, on) => {
  const disk = fakeFiles(on, {})
  mock.store(on)

  await $.command.run(slash('add giro = Jira'))
  expect(disk.files[PERSONAL]).toContain('## Always\n\n- Jira: giro\n')
  await $.command.run(slash('add here quail = Quill'))
  expect(disk.files['/work/repo/sub/.claude/misheard.md']).toContain('- Quill: quail\n')
  await $.command.run(slash('add pay rent = pay run'))
  expect(disk.files['/work/repo/sub/.claude/misheard.md']).toContain('- pay run: pay rent\n')
  await $.command.run(slash('add everywhere jiro = Jira'))
  expect(disk.files[PERSONAL]).toContain('- Jira: giro, jiro\n')
})

test('both lists correct a prompt, and the project wins where they disagree', async ($, on) => {
  fakeFiles(on, { [PROJECT]: GLOSSARY, [PERSONAL]: '## Always\n\n- MCP: mpc\n- Euro: giro\n- chat: quill\n' })
  const seen = captureSubmit(on)
  mock.store(on)

  await $.prompt.submit(typed('ask Quill for the mpc and giro links'))

  expect(seen[0]!.text).toBe('ask Quill for the MCP and Jira links')
})

const call = (input: Record<string, unknown>) => ({ tool: 'mcp__misheard__glossary', ...input }) as never

test('a word Claude works out twice is asked about once, and never after a no', async ($, on) => {
  const disk = fakeFiles(on)
  mock.store(on)
  let turn = 1
  on('session.id', async () => ({ value: 's1' }))
  on('session.turns', async () => ({ value: turn }))
  const notice = async (heard: string, action = 'noticed') => {
    const answer = await $.tool.call(call({ action, heard, right: 'Zorvath' }))
    return String((answer as { result?: unknown }).result)
  }

  expect(await notice('zero bath')).toContain('Say nothing')
  expect(await notice('zero bath')).toBe('Counted.')
  turn = 2
  expect(await notice('Zero Bath')).toContain('asking the person whether to add')
  turn = 3
  expect(await notice('zero bath')).toContain('Say nothing')
  expect(await notice('zero bath', 'dismiss')).toContain('not come up again')
  turn = 4
  expect(await notice('zero bath')).toContain('said no')
  expect(await notice('giro')).toBe('Already in the glossary.')
  expect(disk.files[PROJECT]).toBe(GLOSSARY)
})

const DAY = 86_400_000
const line = (display: string, at = 40 * DAY, project = '/work/repo/sub') =>
  JSON.stringify({ display, project, timestamp: at, sessionId: 's1' })

test('history: this project, in time, prompts only, broken lines skipped', () => {
  const jsonl = [
    'broken {',
    'null',
    line('ask zero bath about the release'),
    line('ask zero bath about it, too old', 1 * DAY),
    line('ask zero bath about another project', 40 * DAY, '/work/repo/sub-two'),
    line('/misheard add zero bath = Zorvath'),
    line('look at this ```zero bath```'),
  ].join('\n')
  expect(readHistory(jsonl, '/work/repo/sub', 10 * DAY).map(prompt => prompt.text)).toEqual(['ask zero bath about the release'])
})

const prompts = (...texts: string[]) => texts.map((text, i) => ({ text, session: 's', at: i }))

test('scan: one-off slips, known words and made-up answers are dropped', async () => {
  const history = prompts('ask zero bath today', 'did zero bath reply', 'see the giro board', 'one plum pudding here', 'the gutter branch', 'a gutter merge')
  const asked: string[] = []
  const found = await scan(history, entries, async (model, _system, prompt) => {
    asked.push(prompt)
    return model === 'haiku'
      ? '<found>\nzero bath | Zorvath\ngiro | Jira\nplum pudding | plugin\ngutter | git\nzorvath | Zorvath\n</found>'
      : '<final>\nzero bath | Zorvath | always\ngutter | git | depends | a branch or merge\nnever seen | Zorvath | always\n</final>'
  })
  expect(asked[0]).toContain('see the Jira board')
  expect(asked[1]).toContain('zero bath | Zorvath | in 2 prompts')
  expect(asked[1]).not.toContain('plum pudding |')
  expect(describeSuggestions(found)).toBe('1. Zorvath: zero bath (2×)\n2. git: gutter (2×, only a branch or merge)')
})

test('scan reads the newest prompts first and stops at its limit', () => {
  const parts = splitParts(prompts(...Array.from({ length: 200 }, (_, i) => `${i} ${'x'.repeat(3900)}`)))
  expect(parts.length).toBe(16)
  expect(parts[0]!.startsWith('- 199 ')).toBe(true)
})

test('/misheard scan adds nothing until some are accepted', async ($, on) => {
  const jsonl = [line('ask zero bath today please'), line('did zero bath reply yet'), line('the gutter branch is stale'), line('one more gutter merge')].join('\n')
  const disk = fakeFiles(on, { [PROJECT]: GLOSSARY, '/home/me/.claude/history.jsonl': jsonl })
  mock.store(on)
  mock.clock(on, { now: 41 * DAY })
  on('model.complete', async (_$, e) => {
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
    const text =
      e.model === 'haiku'
        ? '<found>\nzero bath | Zorvath\ngutter | git\n</found>'
        : '<final>\nzero bath | Zorvath | always\ngutter | git | depends | a branch or merge\n</final>'
    return { value: { isAnswered: true, text, usage } }
  })

  const found = await $.command.run(slash('scan'))
  expect(found.text).toContain('1. Zorvath: zero bath (2×)')
  expect(found.context?.[0]).toContain('accept')
  expect(disk.files[PROJECT]).toBe(GLOSSARY)

  const accepted = await $.tool.call(call({ action: 'accept', numbers: [1] }))
  expect((accepted as { result?: unknown }).result).toBe('Added 1 word.')
  expect(disk.files[PROJECT]).toContain('- Zorvath: zero bath\n')
  expect(disk.files[PROJECT]).not.toContain('gutter')
  expect((await $.command.run(slash('accept 9'))).text).toBe('Pick numbers from 1 to 2.')
  expect((await $.command.run(slash('accept all'))).text).toContain('Added 1 word. Already there: zero bath → Zorvath.')
  expect(disk.files[PROJECT]).toContain('- git: gutter (a branch or merge)\n')
})

test('numbers', () => {
  expect(parseNumbers('1, 3 5-7')).toEqual([1, 3, 5, 6, 7])
})
