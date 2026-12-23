// Writes the guide and the list of words to docs/, from the same source the app uses.
import { writeFileSync } from 'node:fs'
import { GUIDE, STEP_HELP } from '../src/guide.ts'
import { FUNCS, KEYWORDS, MODS, SETTINGS, SOUNDS, VALUES } from '../src/lang/words.ts'

export function pages(): Record<string, string> {
  const made = '<!-- Written by `pnpm run docs`. Change src/guide.ts or src/lang/words.ts instead. -->\n'
  const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-')
  const guide = `${made}# The stru guide\n\nThe app has this too, under **Guide**. There, every example opens in the editor with one click, and \`#guide/${GUIDE[2].id}\` at the end of the address goes straight to a chapter. Here is [every word there is](words.md).\n\n${GUIDE.map(c => `- [${c.title}](#${slug(c.title)}): ${c.about}`).join('\n')}\n\n${GUIDE.map(c => `## ${c.title}\n\n${c.blocks.map(b => (typeof b === 'string' ? b : `\`\`\`\n${b.code.trim()}\n\`\`\``)).join('\n\n')}`).join('\n\n')}\n`
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/`/g, ''), code = (s: string) => (s ? `\`${s.replace(/\|/g, '\\|')}\`` : '')
  const table = (title: string, rows: [string, string, string][]) => `## ${title}\n\n| Write | What it does | For example |\n| --- | --- | --- |\n${rows.map(([a, b, c]) => `| ${code(a)} | ${cell(b)} | ${code(c)} |`).join('\n')}`
  const from = (g: Record<string, { about: string; eg: string }>, keep = (_: string) => true) => Object.keys(g).filter(keep).map((k): [string, string, string] => [k, g[k].about, g[k].eg])
  const groups: [string, string][] = [['tone', 'Change the tone'], ['space', 'Loudness and space'], ['time', 'Change the timing'], ['pitch', 'Change the notes'], ['chance', 'Leave it to chance'], ['see', 'See it'], ['track', 'Tracks']]
  const words = `${made}# Every word in stru\n\nIn the app, under **Guide** and then **Every word**, a click opens an example of each. The [guide](guide.md) explains how they fit together.\n\n${[
    table('Inside [ ]', STEP_HELP.map(([a, b, c]) => [a, b, c.split('\n').at(-1)!])),
    `## Sounds\n\n| Name | What it is |\n| --- | --- |\n${Object.entries(SOUNDS).map(([k, s]) => `| \`${k}\` | ${cell(s.about)} |`).join('\n')}`,
    ...groups.map(([g, title]) => table(title, from(MODS, k => MODS[k].group === g))),
    table('Settings', from(SETTINGS)), table('Things to ask', from(VALUES)), table('Functions', from(FUNCS)), table('Structure', from(KEYWORDS)),
  ].join('\n\n')}\n`
  return { 'guide.md': guide, 'words.md': words }
}
if (process.argv[1]?.endsWith('docs.ts')) for (const [name, text] of Object.entries(pages())) writeFileSync(new URL(`../docs/${name}`, import.meta.url), text)
