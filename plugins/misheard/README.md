# misheard

A Claude Code mod that fixes the words voice dictation gets wrong, before Claude reads your prompt.

Dictation mishears the same names and jargon the same way every time. You keep a short glossary, and misheard corrects your prompts with it. When you correct Claude about a word, it goes in the glossary too.

```
you say:      ask Quill to check the Jira ticket
dictation:    ask quail to check the giro ticket
Claude reads: ask Quill to check the Jira ticket
toast:        🎙 misheard: quail→Quill, giro→Jira
```

## Install

```
/plugin marketplace add ljmerza/misheard
/plugin install misheard@misheard
```

Then add your first word:

```
/misheard add giro = Jira
```

This creates `.claude/misheard.md` in your project. Restart any session that was already open.

## The glossary

`.claude/misheard.md` in your project, or in any folder above it. It can be a symlink to a file kept elsewhere.

```markdown
## Always

- Jira: giro, jiro
- pay run: pay rent

## Depends

- Jira: gear, guitar (when it means tickets)
```

- **Always** forms are never meant literally. They are swapped instantly, as whole words.
- **Depends** forms are ordinary words too. When your prompt contains one, a small, fast model (Haiku) decides from the sentence. The text in brackets is a hint for it.

It is a plain file in your project, so check it's not something you want to keep out of git before you commit it. Names of coworkers end up in here.

## Teaching it

Just correct Claude, or ask:

- "No, I said Jira, not gear."
- "Add that to the glossary."

Claude adds the word with the mod's `glossary` tool, and a toast shows what was added. By hand:

```
/misheard add giro = Jira
/misheard remove giro
/misheard on | off | status
```

## What it won't do

- Change anything but the words in your glossary. The model only picks which doubtful words to swap, it never rewrites your prompt.
- Touch paths, URLs, code in backticks, flags or identifiers.
- Run on slash commands, `!` shell input, prompts with a code fence, or prompts over 4,000 characters.
- Do anything in a project without a glossary.

When it changes a prompt, Claude also gets your original words, in case a correction was wrong. If the model is slow (8 seconds) or fails, the instant swaps still apply.

## Cost and privacy

Most prompts cost nothing extra. One that contains a "Depends" word makes one short Haiku request on your own Claude Code account.

## Development

```
claude plugin validate plugins/misheard
claude plugin test plugins/misheard
```

The mod uses Claude Code's function-hook API (`hooks.json` `"modules"`), which can change between releases. Built and tested on Claude Code 2.1.357.

## License

MIT
