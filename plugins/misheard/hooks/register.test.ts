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
import { shouldCheck } from './register'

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

// The glossary sits one folder above the project root, behind a link. `text: null` means there is none.
function fakeProject(on: On, start: { text?: string | null; conflicts?: number } = {}) {
  const real = '/work/repo/docs/words.md'
  const file = { path: real, text: start.text === undefined ? GLOSSARY : start.text, version: 1, misses: start.conflicts ?? 0 }
  on('ui.toast', async () => ({ value: undefined }))
  on('tool.register', async (_$, e) => ({ value: { name: e.name } as never }))
  on('session.root', async () => ({ value: '/work/repo/sub' }))
  on('fs.stat', async (_$, e) => {
    const isHere = file.text !== null && (e.path === file.path || (file.path === real && e.path === '/work/repo/.claude/misheard.md'))
    if (!isHere) throw new Error('ENOENT')
    return { value: { kind: 'file' as const, size: 1, mtimeMs: 1, isLink: false, realPath: file.path, version: file.version } }
  })
  on('fs.read', async () => ({ value: file.text ?? '' }))
  on('fs.write', async (_$, e) => {
    if (file.text !== null && e.path !== file.path) throw new Error('wrote through the link')
    file.version++
    if (file.misses > 0) {
      file.misses--
      return { value: { isSet: false, version: file.version } }
    }
    file.path = e.path
    file.text = e.text
    return { value: { isSet: true, version: file.version } }
  })
  return file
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
  fakeProject(on)
  const asked = fakeModel(on, '')
  const seen = captureSubmit(on)
  mock.store(on)

  await $.prompt.submit(typed('send quail the giro link'))

  expect(asked.length).toBe(0)
  expect(seen[0]!.text).toBe('send Quill the Jira link')
  expect(seen[0]!.context?.[0]).toContain('"send quail the giro link"')
})

test('a doubtful word goes to the model, and the instant swaps stand whatever it says', async ($, on) => {
  fakeProject(on)
  const asked = fakeModel(on, '<misheard>1</misheard>')
  const seen = captureSubmit(on)
  mock.store(on)

  await $.prompt.submit(typed('ask general about the pay rent'))

  expect(asked[0]).toContain('ask [1: general] about the pay run')
  expect(seen[0]!.text).toBe('ask Zorvath about the pay run')
})

test('left alone: no glossary, slash commands, code fences, notifications, switched off', async ($, on) => {
  const file = fakeProject(on)
  const seen = captureSubmit(on)
  mock.store(on)

  await $.prompt.submit(typed('fix ```giro```'))
  await $.prompt.submit({ ...typed('giro finished'), origin: { kind: 'task-notification' } })
  await $.command.run(slash('off'))
  await $.prompt.submit(typed('open giro'))
  await $.command.run(slash('on'))
  file.text = null
  await $.prompt.submit(typed('open giro'))

  expect(seen.map(prompt => prompt.text)).toEqual(['fix ```giro```', 'giro finished', 'open giro', 'open giro'])
  expect(seen.every(prompt => prompt.context === undefined)).toBe(true)
  expect(shouldCheck('/misheard off')).toBe(false)
})

test('/misheard add and remove edit the file, retrying when another session wrote first', async ($, on) => {
  const file = fakeProject(on, { conflicts: 2 })
  mock.store(on)

  expect((await $.command.run(slash('add guitar = Jira'))).text).toBe('Added: guitar → Jira.')
  expect(file.text).toContain('- Jira: giro, local jail, guitar\n')
  expect((await $.command.run(slash('remove guitar'))).text).toBe('Removed: guitar → Jira.')
  expect(file.text).toBe(GLOSSARY)
})

test('/misheard add starts a glossary where there is none', async ($, on) => {
  const file = fakeProject(on, { text: null })
  mock.store(on)

  expect((await $.command.run(slash('add giro = Jira'))).text).toBe('Added: giro → Jira.')
  expect(file.path).toBe('/work/repo/sub/.claude/misheard.md')
  expect(file.text).toContain('## Always\n\n- Jira: giro\n')
})
