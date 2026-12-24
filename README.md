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

Then let it find the words dictation already gets wrong in your past prompts:

```
/misheard scan
```

## Finding words

`/misheard scan` reads your prompts from the last 30 days in this project and lists the names and terms that keep coming out wrong:

```
1. Kubernetes: cooper netties, cuban eats (7×)
2. Jira: gear, guitar (5×, only when it means tickets)
```

Nothing is added until you choose. Say "add one and two", or run `/misheard accept 1 2`, `/misheard accept 1-5` or `/misheard accept all`. Read the list first, because some of it will be wrong. It takes about a minute, and two scans can differ a little.

## Teaching it

Just correct Claude, or ask:

- "No, I said Jira, not gear."
- "Add that to the glossary."

When Claude works out a misheard word by itself, it keeps count quietly. The second time, it asks once whether to add it. Say no and it won't ask about that one again.

By hand:

```
/misheard add giro = Jira
/misheard add everywhere giro = Jira
/misheard add here giro = Jira
/misheard remove giro
/misheard on | off | status
```

## The glossary

There are two, and both are used:

- **This project:** `.claude/misheard.md` in the project, or in any folder above it. It can be a symlink to a file kept elsewhere.
- **Every project:** `~/.claude/misheard.md`.

A new word goes to the project's glossary when it has one, otherwise to yours. Say "everywhere" or "here" to choose. Where the two disagree, the project wins.

```markdown
## Always

- Jira: giro, jiro
- pay run: pay rent

## Depends

- Jira: gear, guitar (when it means tickets)
```

- **Always** forms are never meant literally. They are swapped instantly, as whole words.
- **Depends** forms are ordinary words too. When your prompt contains one, a small, fast model (Haiku) decides from the sentence. The text in brackets is a hint for it.

A project glossary is a plain file in your repo, and names of coworkers end up in it. Decide whether it belongs in git before you commit it.

## What it won't do

- Change anything but the words in your glossary. The model only picks which doubtful words to swap, it never rewrites your prompt.
- Touch paths, URLs, code in backticks, flags or identifiers.
- Run on slash commands, `!` shell input, prompts with a code fence, or prompts over 4,000 characters.
- Do anything when you have no glossary.

When it changes a prompt, Claude also gets your original words, in case a correction was wrong. If the model is slow (8 seconds) or fails, the instant swaps still apply.

## Cost and privacy

Most prompts cost nothing extra. One that contains a "Depends" word makes one short Haiku request on your own Claude Code account.

A scan sends your past prompts from this project (up to about 400,000 characters) to Haiku and one short list to Sonnet, on the same account. It only runs when you ask for it.

## Development

```
claude plugin validate plugins/misheard
claude plugin test plugins/misheard
```

The mod uses Claude Code's function-hook API (`hooks.json` `"modules"`), which can change between releases. Built and tested on Claude Code 2.1.357 and 2.1.358.

## License

MIT
