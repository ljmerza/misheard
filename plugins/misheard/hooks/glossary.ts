// A glossary: the right word, then the ways dictation mishears it. One markdown file per project:
//
//   ## Always
//   - Jira: giro, jiro
//   ## Depends
//   - Jira: gear, guitar (when it means tickets)
//
// "Always" forms are swapped by code. "Depends" forms are ordinary words too, so a model decides.

export type Section = 'always' | 'depends'
export type Entry = { section: Section; right: string; heard: string[]; hint: string }

const HEADING = /^##\s+(always|depends)\b/i
const ENTRY = /^-\s+([^:]+):\s*(.+)$/

export function parseGlossary(markdown: string): Entry[] {
  const entries: Entry[] = []
  let section: Section | null = null
  for (const line of markdown.split('\n')) {
    if (/^#{1,6}\s/.test(line)) {
      const heading = line.match(HEADING)
      section = heading ? (heading[1]!.toLowerCase() as Section) : null
      continue
    }
    const entry = section && line.match(ENTRY)
    if (!section || !entry) continue
    const hint = entry[2]!.match(/\(([^)]*)\)\s*$/)
    const forms = hint ? entry[2]!.slice(0, hint.index) : entry[2]!
    entries.push({
      section,
      right: entry[1]!.trim(),
      heard: forms.split(',').map(form => form.trim()).filter(Boolean),
      hint: hint?.[1]?.trim() ?? '',
    })
  }
  return entries
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Whole words only, and never inside a path, a URL, an identifier or a flag.
function formsPattern(forms: string[]): RegExp {
  const longestFirst = [...forms].sort((a, b) => b.length - a.length)
  const body = longestFirst.map(form => escape(form).replace(/\s+/g, '\\s+') + (form.length > 2 ? "(?:'?s)?" : ''))
  return new RegExp(`(?<![\\w/.@#$\`=-])(?:${body.join('|')})(?![\\w/\`=-]|[.:]\\w)`, 'gi')
}

export function countForms(text: string, form: string): number {
  return [...text.matchAll(formsPattern([form]))].length
}

export type Swap = { from: string; to: string }

export function applyAlways(text: string, entries: Entry[]): { text: string; swaps: Swap[] } {
  const rightOf = new Map<string, string>()
  for (const entry of entries) {
    if (entry.section === 'always') for (const form of entry.heard) rightOf.set(form.toLowerCase(), entry.right)
  }
  if (rightOf.size === 0) return { text, swaps: [] }

  const swaps: Swap[] = []
  const swapped = text.replace(formsPattern([...rightOf.keys()]), found => {
    const plain = found.toLowerCase().replace(/\s+/g, ' ')
    const suffix = rightOf.has(plain) ? '' : (plain.match(/'?s$/)?.[0] ?? '')
    const right = rightOf.get(suffix ? plain.slice(0, -suffix.length) : plain)
    if (right === undefined) return found
    const to = right + suffix
    if (to !== found) swaps.push({ from: found, to })
    return to
  })
  return { text: swapped, swaps }
}

export type Doubt = { from: string; to: string; hint: string; start: number }

// The "Depends" forms this text holds, in order.
export function findDoubts(text: string, entries: Entry[]): Doubt[] {
  const entryOf = new Map<string, Entry>()
  for (const entry of entries) {
    if (entry.section === 'depends') for (const form of entry.heard) entryOf.set(form.toLowerCase(), entry)
  }
  if (entryOf.size === 0) return []

  const doubts: Doubt[] = []
  for (const match of text.matchAll(formsPattern([...entryOf.keys()]))) {
    const plain = match[0].toLowerCase().replace(/\s+/g, ' ')
    const suffix = entryOf.has(plain) ? '' : (plain.match(/'?s$/)?.[0] ?? '')
    const entry = entryOf.get(suffix ? plain.slice(0, -suffix.length) : plain)
    if (entry) doubts.push({ from: match[0], to: entry.right + suffix, hint: entry.hint, start: match.index })
  }
  return doubts
}

// The question for the model: the text with each doubt numbered in place, then what each may mean.
export function askAbout(text: string, doubts: Doubt[]): string {
  let marked = ''
  let at = 0
  doubts.forEach((doubt, i) => {
    marked += `${text.slice(at, doubt.start)}[${i + 1}: ${doubt.from}]`
    at = doubt.start + doubt.from.length
  })
  marked += text.slice(at)
  const list = doubts.map((doubt, i) => `${i + 1}: "${doubt.from}" or "${doubt.to}"?${doubt.hint ? ` "${doubt.to}" means: ${doubt.hint}` : ''}`)
  return `<text>\n${marked}\n</text>\n<doubts>\n${list.join('\n')}\n</doubts>`
}

// The numbers the model chose, or none when the reply is unusable.
export function parseChosen(reply: string, count: number): number[] {
  const inside = reply.match(/<misheard>([\s\d,]*|\s*none\s*)<\/misheard>/i)?.[1] ?? ''
  const numbers = (inside.match(/\d+/g) ?? []).map(Number)
  return [...new Set(numbers)].filter(n => n >= 1 && n <= count)
}

export function applyChosen(text: string, doubts: Doubt[], chosen: number[]): { text: string; swaps: Swap[] } {
  let result = ''
  let at = 0
  const swaps: Swap[] = []
  doubts.forEach((doubt, i) => {
    if (!chosen.includes(i + 1)) return
    result += text.slice(at, doubt.start) + doubt.to
    at = doubt.start + doubt.from.length
    swaps.push({ from: doubt.from, to: doubt.to })
  })
  return { text: result + text.slice(at), swaps }
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const clean = (text: string) => text.replace(/[\r\n,:()"“”]+/g, ' ').replace(/\s+/g, ' ').trim()

export type Change = { markdown: string; message: string; isChanged: boolean }

export function addToGlossary(
  markdown: string,
  input: { heard: string; right: string; isAlways: boolean; hint?: string },
): Change {
  const heard = clean(input.heard)
  const right = clean(input.right)
  const hint = clean(input.hint ?? '')
  const refuse = (message: string): Change => ({ markdown, message, isChanged: false })
  if (!heard || !right) return refuse('Give both the misheard word and the right one.')
  if (heard.length > 60 || right.length > 60) return refuse('Too long: add a word or a short phrase.')
  if (same(heard, right)) return refuse(`"${heard}" and "${right}" are the same.`)

  const entries = parseGlossary(markdown)
  if (entries.some(entry => same(entry.right, heard))) {
    return refuse(`"${heard}" is itself a right word in the glossary, so it can't be corrected to something else.`)
  }
  const holder = entries.find(entry => entry.heard.some(form => same(form, heard)))
  if (holder) {
    return refuse(
      same(holder.right, right)
        ? `Already there: ${heard} → ${holder.right}.`
        : `"${heard}" already goes to "${holder.right}". Remove it first if that is wrong.`,
    )
  }

  // Short forms collide with too much to swap blindly.
  const section: Section = input.isAlways && heard.length > 3 ? 'always' : 'depends'
  const lines = markdown.split('\n')
  const start = lines.findIndex(line => line.match(HEADING)?.[1]?.toLowerCase() === section)
  if (start === -1) {
    lines.push('', `## ${section === 'always' ? 'Always' : 'Depends'}`, '')
  }
  const from = start === -1 ? lines.length : start + 1
  const next = lines.findIndex((line, i) => i >= from && /^#{1,6}\s/.test(line))
  const end = next === -1 ? lines.length : next

  // A form with its own hint gets its own line, so the hint stays with it.
  const row = lines.findIndex((line, i) => {
    const entry = i >= from && i < end ? line.match(ENTRY) : null
    return entry !== null && same(entry[1]!.trim(), right) && !hint && !/\)\s*$/.test(line)
  })
  if (row !== -1) {
    lines[row] = `${lines[row]!.trimEnd()}, ${heard}`
  } else {
    let at = end
    while (at > from && lines[at - 1]!.trim() === '') at--
    const line = `- ${right}: ${heard}${hint ? ` (${hint})` : ''}`
    lines.splice(at, 0, ...(at === from ? ['', line] : [line]))
  }
  return {
    markdown: lines.join('\n').trimEnd() + '\n',
    message: `Added: ${heard} → ${right}${section === 'depends' ? ' (only when the sentence fits)' : ''}.`,
    isChanged: true,
  }
}

export function removeFromGlossary(markdown: string, form: string): Change {
  const heard = clean(form)
  let removed = ''
  const lines = markdown.split('\n').flatMap(line => {
    const entry = parseGlossary(`## Always\n${line}`)[0]
    if (!entry || !entry.heard.some(other => same(other, heard))) return [line]
    removed = entry.right
    const rest = entry.heard.filter(other => !same(other, heard))
    return rest.length === 0 ? [] : [`- ${entry.right}: ${rest.join(', ')}${entry.hint ? ` (${entry.hint})` : ''}`]
  })
  if (!removed) return { markdown, message: `"${heard}" isn't in the glossary.`, isChanged: false }
  return { markdown: lines.join('\n'), message: `Removed: ${heard} → ${removed}.`, isChanged: true }
}
