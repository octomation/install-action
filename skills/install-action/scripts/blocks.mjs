// The blocks a hub action keeps in a publisher's AGENTS.md: the common
// block hub:presentation, word for word, and the block of the channel. The
// rules are the same in the skill of every hub, so that the four hub skills
// give one file in any order:
//
// - the section is the first heading "## …" or "### …" outside code whose
//   text holds "releas" in any ASCII case, or "релиз" / "Релиз"; none:
//   "## Before a release" at the end;
// - a new group goes right after the section's heading: the common block,
//   then the channel blocks in the alphabetical order of their channels,
//   one blank line between blocks and around the group;
// - a block in the file stays where it is; a new channel block goes right
//   after the channel block before it in the alphabet, else right after the
//   common block; a new common block goes right before the first channel
//   block, if there is one;
// - headings inside a block sit one level below the section they are in;
//   comparing a block with ours ignores that level, and a block of our
//   version and text is left at the level it has;
// - a block of our version and text is left alone; an older version, or
//   text changed by hand, is replaced (and the change is told); a newer
//   version is left alone and told.
//
// No dependencies: the skill is copied on its own.

const OPEN = /^<!-- hub:([a-z]+) v(\d+) -->$/
const CLOSE = (name) => `<!-- /hub:${name} -->`
const FENCE = /^ {0,3}(`{3,}|~{3,})/
const HEADING = /^(#{1,6})[ \t]+(.*?)[ \t]*$/

// parseBlock reads a block file: its name, version and lines.
export function parseBlock(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  const m = OPEN.exec(lines[0])
  if (!m || lines.at(-1) !== CLOSE(m[1])) throw new Error('a block opens with <!-- hub:<name> vN --> and closes with <!-- /hub:<name> -->')
  return { name: m[1], version: Number(m[2]), lines }
}

// scan finds the headings outside code and the hub blocks of a file.
function scan(lines) {
  const headings = []
  const blocks = []
  const strays = []
  let fence = null
  let fenceStart = -1
  let open = null
  lines.forEach((line, i) => {
    // code first, inside a block or not: a marker or a heading in code is
    // text, and a block that closes while its code is open leaves the fence
    // unclosed (a refusal)
    const f = FENCE.exec(line)
    if (fence) {
      // a closing fence: the same character, at least as many, nothing after
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^ {0,3}(`+|~+)[ \t]*$/.test(line)) fence = null
      return
    }
    // an opening fence of backticks has no backtick after it (CommonMark):
    // ```x``` is inline code, not a fence
    if (f && !(f[1][0] === '`' && line.slice(line.indexOf(f[1]) + f[1].length).includes('`'))) {
      fence = f[1]
      fenceStart = i
      return
    }
    if (open) {
      if (line === CLOSE(open.name)) {
        blocks.push({ ...open, end: i })
        open = null
      } else if (OPEN.test(line) || /^<!-- \/hub:[a-z]+ -->$/.test(line)) {
        // a marker inside a block: an opening one, or the close of another
        // block, has no pair the rules can trust (a refusal)
        strays.push(i)
      }
      return
    }
    if (/^<!-- \/hub:[a-z]+ -->$/.test(line)) {
      strays.push(i)
      return
    }
    const m = OPEN.exec(line)
    if (m) {
      open = { name: m[1], version: Number(m[2]), start: i }
      return
    }
    const h = HEADING.exec(line)
    if (h) headings.push({ level: h[1].length, text: h[2], line: i, section: /^#{2,3} /.test(line) })
  })
  return { headings, blocks, unclosed: open, strays, fence: fence ? fenceStart : -1 }
}

// levelAt is the level of the section a line is in: the last heading before
// it, 2 when there is none.
function levelAt(headings, line) {
  let level = 2
  for (const h of headings) if (h.line < line) level = h.level
  return level
}

// shift moves the headings of a block to sit one level below the section.
function shift(lines, sectionLevel) {
  const by = sectionLevel + 1 - 3
  return lines.map((line) => {
    const h = /^(#{1,6})([ \t].*)$/.exec(line)
    if (!h) return line
    const level = Math.min(6, Math.max(1, h[1].length + by))
    return '#'.repeat(level) + h[2]
  })
}

// flat is a block's text with every heading at one level, for comparison.
const flat = (lines) => lines.map((l) => l.replace(/^#{1,6}([ \t])/, '#$1')).join('\n')

// splice puts block lines at index i with one blank line around them.
function splice(lines, i, block) {
  const before = lines.slice(0, i)
  const after = lines.slice(i)
  while (before.length && before.at(-1) === '') before.pop()
  while (after.length && after[0] === '') after.shift()
  return [...before, ...(before.length ? [''] : []), ...block, ...(after.length ? [''] : []), ...after]
}

// diff is a short line diff of two texts: what changed by hand.
function diff(theirs, ours) {
  const a = theirs.split('\n')
  const b = ours.split('\n')
  const out = []
  for (const l of a) if (!b.includes(l)) out.push(`- ${l}`)
  for (const l of b) if (!a.includes(l)) out.push(`+ ${l}`)
  return out
}

// apply keeps one block in the text: { text, notes }.
function apply(text, block, { blank = 0 } = {}) {
  const notes = []
  let lines = text.split('\n')
  let { headings, blocks } = scan(lines)
  const there = blocks.find((b) => b.name === block.name)
  const label = `hub:${block.name} v${block.version}`
  if (there) {
    const current = lines.slice(there.start, there.end + 1)
    if (there.version > block.version) {
      notes.push(`kept hub:${block.name} v${there.version}: newer than this skill's v${block.version}`)
      return { text, notes }
    }
    const ours = shift(block.lines, levelAt(headings, there.start))
    // the same version and text, whatever the heading level: left alone
    if (there.version === block.version && flat(current) === flat(block.lines)) return { text, notes }
    if (there.version < block.version) notes.push(`replaced hub:${block.name} v${there.version} with ${label}`)
    else notes.push(`replaced ${label}: its text was changed by hand`, ...diff(flat(current), flat(block.lines)).map((l) => `  ${l}`))
    lines.splice(there.start, current.length, ...ours)
    return { text: lines.join('\n'), notes }
  }

  let at
  let added = false
  if (block.name === 'presentation') {
    const first = blocks.filter((b) => b.name !== 'presentation').sort((a, b) => a.start - b.start)[0]
    if (first) at = first.start
  } else {
    const before = blocks.filter((b) => b.name !== 'presentation' && b.name < block.name).sort((a, b) => (a.name < b.name ? 1 : -1))[0]
    const common = blocks.find((b) => b.name === 'presentation')
    if (before) at = before.end + 1
    else if (common) at = common.end + 1
  }
  if (at === undefined) {
    let section = headings.find((h) => h.section && (/releas/i.test(h.text) || /[рР]елиз/.test(h.text)))
    if (!section) {
      while (lines.length && lines.at(-1) === '') lines.pop()
      // the blank lines the file ended with stay before the heading, at
      // least one; an empty file starts with the heading
      lines.push(...(lines.length ? Array(Math.max(1, blank)).fill('') : []), '## Before a release', '')
      notes.push('added the section "## Before a release" at the end: AGENTS.md had no section about a release')
      added = true
      ;({ headings, blocks } = scan(lines))
      section = headings.at(-1)
    }
    at = section.line + 1
  }
  const ours = shift(block.lines, levelAt(headings, at))
  lines = splice(lines, at, ours)
  notes.push(`inserted ${label}`)
  return { text: lines.join('\n'), notes, added }
}

// insertBlocks keeps the common block and the channel's block in an
// AGENTS.md: { text, notes }. The final newline stays as it was.
export function insertBlocks(text, { common, channel }) {
  // a file the rules cannot place blocks in: nothing is written, the reason
  // and the line are told (a refusal)
  const refusal = refusalOf(text)
  if (refusal) return { text, notes: [`AGENTS.md line ${refusal.line}: ${refusal.why}; nothing changed`], refused: true }
  const source = text
  // the final newlines stay as they were
  const tail = /\n*$/.exec(source)[0]
  let body = source.replace(/\n+$/, '')
  const notes = []
  let added = false
  for (const block of [common, channel]) {
    // the empty lines the file ends with: a trailing "\n" ends the last
    // line, each further one is an empty line
    const r = apply(body, block, { blank: Math.max(0, tail.length - 1) })
    body = r.text
    added ||= r.added
    notes.push(...r.notes)
  }
  // a file made from nothing gets one final newline; when the new section
  // took the file's empty lines, the final newline stays as it was
  let out = body + (source === '' ? '\n' : added ? tail.slice(0, 1) : tail)
  // the picture: the step about the picture for social networks
  // becomes the one about docs/public/thumb.png: og.png is thumb.png in
  // every line outside the hub: blocks, code included; the only change of
  // the text outside the markers, shown as a diff. What else the step says
  // (a size, a check of the geometry) is named, not changed.
  const r8 = thumbOf(out)
  out = r8.text
  notes.push(...r8.notes)
  return { text: out === source ? text : out, notes }
}

const OG = /\bog\.png\b/g
// thumbOf replaces og.png with thumb.png outside the blocks: { text, notes }.
export function thumbOf(text) {
  const lines = text.split('\n')
  const notes = []
  for (let i = 0; i < lines.length; i++) {
    if (!/\bog\.png\b/.test(lines[i]) || insideBlock(lines, i)) continue
    const was = lines[i]
    lines[i] = was.replace(OG, 'thumb.png')
    notes.push(`line ${i + 1}, og.png is thumb.png:\n- ${was}\n+ ${lines[i]}`)
  }
  // what the steps about the picture say against thumb.png: a size other
  // than the two it takes; named, never changed
  if (lines.some((l, i) => /\bthumb\.png\b/.test(l) && !insideBlock(lines, i))) {
    const SIZE = /\(\s*(\d{3,4})\s*,\s*(\d{3,4})\s*\)|\b(\d{3,4})\s*[x×]\s*(\d{3,4})\b/g
    for (let i = 0; i < lines.length; i++) {
      if (insideBlock(lines, i)) continue
      for (const m of lines[i].matchAll(SIZE)) {
        const [w, h] = [m[1] || m[3], m[2] || m[4]].map(Number)
        if ((w === 2400 && h === 1260) || (w === 1200 && h === 630)) continue
        if (!/size|png|image|preview|thumb|×/i.test(lines[i])) continue
        notes.push(`line ${i + 1}: ${w}×${h} against docs/public/thumb.png (PNG, 2400×1260 or 1200×630, at most 2 MiB): the step and the picture disagree; the skill does not change it, settle it with the user\n  ${lines[i].trim()}`)
      }
    }
  }
  return { text: lines.join('\n'), notes }
}

function insideBlock(lines, i) {
  const { blocks } = scan(lines)
  return blocks.some((b) => b.start <= i && i <= b.end)
}

// refusalOf is why blocks cannot go into a file, and the line: a carriage
// return, a code fence never closed, a marker without its pair, a block
// twice; null when none.
function refusalOf(text) {
  const cr = text.indexOf('\r')
  if (cr >= 0) return { line: text.slice(0, cr).split('\n').length, why: 'a carriage return (U+000D); convert the file to \\n line endings first' }
  const { blocks, unclosed, strays, fence } = scan(text.split('\n'))
  if (fence >= 0) return { line: fence + 1, why: 'a code fence that is never closed; a section added at the end would fall inside the code' }
  if (unclosed) return { line: unclosed.start + 1, why: `<!-- hub:${unclosed.name} v${unclosed.version} --> has no <!-- /hub:${unclosed.name} -->; close or remove the marker first` }
  if (strays.length) return { line: strays[0] + 1, why: 'a <!-- hub:… --> marker without its pair (a closing one alone, or one inside another block)' }
  const seen = new Map()
  for (const b of blocks) {
    if (seen.has(b.name)) return { line: b.start + 1, why: `the block hub:${b.name} a second time (first at line ${seen.get(b.name) + 1}); keep one` }
    seen.set(b.name, b.start)
  }
  return null
}
