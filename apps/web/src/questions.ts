export interface Question { text: string; choices: string[]; answer: number }

/**
 * Quiz questions as an instructor would type them: the question, one choice per line, a star before
 * the right one, and an empty line between questions. A JSON list works too.
 */
export function parseQuestions(raw: string): Question[] {
  if (/^\s*\[\s*\{/.test(raw)) {
    try { return JSON.parse(raw) } catch { throw new Error('That JSON has a mistake in it. You can also write the questions as plain text.') }
  }
  return raw.trim().split(/\n\s*\n/).map((part, i) => {
    const [text, ...lines] = part.split('\n').map((l) => l.trim()).filter(Boolean)
    const right = lines.flatMap((l, n) => (l.startsWith('*') ? [n] : []))
    if (lines.length < 2) throw new Error(`Question ${i + 1} needs at least two choices, one per line.`)
    if (right.length !== 1) throw new Error(`Question ${i + 1} needs a star before exactly one choice.`)
    return { text, choices: lines.map((l) => l.replace(/^\*\s*/, '')), answer: right[0] }
  })
}
