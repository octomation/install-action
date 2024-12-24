// The workflows of the hubs in a project: the areas of a channel between
// the markers of a region, and the jobs the skills add to the project's own
// workflows. The rules are the same in the skill of every hub, made exact so that the skills of the four hub actions, run in any order,
// give one file byte for byte, and a second run changes nothing:
//
// - a region is the lines between "# hub:<region> begin" and
//   "# hub:<region> end", each once in the file;
// - an area is the lines from "# hub:<kind>:<channel> v<N>" to
//   "# /hub:<kind>:<channel>", inside its region; the areas of a region are
//   in the order of their channels;
// - a new area goes right after the area of the channel before it, else
//   right after the begin marker;
// - an area of the same version and text is left; of the same or an older
//   version and another text, replaced whole; of a newer version, left and
//   named;
// - a region without its pair, or an area twice or unclosed, is a refusal:
//   nothing is written.
//
// Text outside the areas is the project's. The workflows are read as text,
// not as YAML: what the rules cannot see is named, never guessed.

const BEGIN = (region) => `# hub:${region} begin`
const END = (region) => `# hub:${region} end`
const OPEN = /^\s*# hub:([a-z]+):([a-z0-9-]+) v(\d+)\s*$/
const CLOSE = /^\s*# \/hub:([a-z]+):([a-z0-9-]+)\s*$/

// regionOf finds a region in lines: { begin, end } (line indexes) or
// { refusal }; null when the file has no such region.
export function regionOf(lines, region) {
  const begins = lines.flatMap((l, i) => (l.trim() === BEGIN(region) ? [i] : []))
  const ends = lines.flatMap((l, i) => (l.trim() === END(region) ? [i] : []))
  if (!begins.length && !ends.length) return null
  if (begins.length !== 1 || ends.length !== 1 || ends[0] < begins[0]) return { refusal: `the markers ${BEGIN(region)} and ${END(region)} are not one pair, begin before end` }
  return { begin: begins[0], end: ends[0] }
}

// areasOf lists the areas of a region: [{ kind, channel, version, start,
// end }] or { refusal }.
export function areasOf(lines, { begin, end }) {
  const areas = []
  let open = null
  for (let i = begin + 1; i < end; i++) {
    const o = OPEN.exec(lines[i])
    const c = CLOSE.exec(lines[i])
    if (o) {
      if (open) return { refusal: `line ${i + 1}: an area opens inside the area of ${open.channel}` }
      open = { kind: o[1], channel: o[2], version: Number(o[3]), start: i }
    } else if (c) {
      if (!open || c[1] !== open.kind || c[2] !== open.channel) return { refusal: `line ${i + 1}: # /hub:${c[1]}:${c[2]} closes no area` }
      areas.push({ ...open, end: i })
      open = null
    }
  }
  if (open) return { refusal: `line ${open.start + 1}: the area hub:${open.kind}:${open.channel} is never closed` }
  const seen = new Set()
  for (const a of areas) {
    if (seen.has(a.channel)) return { refusal: `line ${a.start + 1}: the area of ${a.channel} a second time` }
    seen.add(a.channel)
  }
  return areas
}

// placeArea keeps the area of a channel in a region: { text, note } or
// { refusal }. area is the whole text of the area, its lines ending in \n.
export function placeArea(text, { region, kind, channel, version, area }) {
  const lines = text.split('\n')
  const where = regionOf(lines, region)
  if (!where) return { refusal: `no region ${BEGIN(region)} … ${END(region)}` }
  if (where.refusal) return where
  const areas = areasOf(lines, where)
  if (areas.refusal) return areas
  const block = area.replace(/\n$/, '').split('\n')
  const ours = areas.find((a) => a.channel === channel)
  if (ours) {
    const now = lines.slice(ours.start, ours.end + 1)
    if (ours.version > version) return { text, note: `the area hub:${kind}:${channel} is v${ours.version}, newer than this skill's v${version}: left as it is` }
    if (now.join('\n') === block.join('\n')) return { text, note: `the area hub:${kind}:${channel}: unchanged` }
    lines.splice(ours.start, ours.end - ours.start + 1, ...block)
    return { text: lines.join('\n'), note: `the area hub:${kind}:${channel}: replaced\n${diff(now, block)}` }
  }
  const before = areas.filter((a) => a.channel < channel).sort((a, b) => (a.channel < b.channel ? 1 : -1))[0]
  const at = before ? before.end + 1 : where.begin + 1
  lines.splice(at, 0, ...block)
  return { text: lines.join('\n'), note: `the area hub:${kind}:${channel}: added` }
}

// placeMerge keeps the step Merge the links of cd.hub.yml in the form of
// the skeleton, step (its lines ending in \n, at the indentation of the
// skeleton): the one step of every hub action that gathers the link files
// into one array. A step of another form, the object by channel of the
// earlier skeleton included, is replaced whole. The step is looked for in
// the job links only; no such job, no such step, or two, is a refusal that
// names the line. { text, note } or { refusal }.
export function placeMerge(text, step) {
  const lines = text.split('\n')
  const STEP = /^(\s*)- (?:name:\s*["']?Merge the links["']?|id:\s*["']?merge["']?)\s*(#.*)?$/
  const job = jobsOf(lines).find((j) => j.id === 'links')
  if (!job) return { refusal: 'no job links' }
  const at = lines.flatMap((l, i) => (i > job.start && i < job.end && STEP.test(l) ? [i] : []))
  if (!at.length) return { refusal: 'no step Merge the links (id: merge) in the job links' }
  if (at.length > 1) return { refusal: `line ${at[1] + 1}: a second step Merge the links` }
  const start = at[0]
  const indent = STEP.exec(lines[start])[1].length
  let end = start + 1
  while (end < lines.length && (lines[end].trim() === '' || /^(\s*)/.exec(lines[end])[1].length > indent)) end++
  while (end > start + 1 && lines[end - 1].trim() === '') end--
  const ours = step.replace(/\n$/, '').split('\n')
  const shift = indent - /^(\s*)/.exec(ours[0])[1].length
  const block = ours.map((l) => (l.trim() === '' ? l : shift >= 0 ? ' '.repeat(shift) + l : l.slice(-shift)))
  const now = lines.slice(start, end)
  if (now.join('\n') === block.join('\n')) return { text, note: 'the step Merge the links: unchanged' }
  lines.splice(start, end - start, ...block)
  return { text: lines.join('\n'), note: `the step Merge the links (line ${start + 1}): replaced with the array of the skeleton\n${diff(now, block)}` }
}

// diff is a plain line diff for the notes: the lines removed, then added.
export function diff(was, now) {
  return [...was.map((l) => `- ${l}`), ...now.map((l) => `+ ${l}`)].join('\n')
}

// --- jobs and triggers, read from the text -----------------------------------

// topKeys lists the top-level keys of a workflow: [{ key, line }].
export function topKeys(lines) {
  return lines.flatMap((l, i) => {
    const m = /^([A-Za-z_][A-Za-z0-9_-]*|"on"|'on'):(\s|$)/.exec(l)
    return m ? [{ key: m[1].replace(/["']/g, ''), line: i }] : []
  })
}

// section is the lines of a top-level key, to the next one: [start, end).
export function section(lines, key) {
  const keys = topKeys(lines)
  const i = keys.findIndex((k) => k.key === key)
  if (i < 0) return null
  return [keys[i].line, i + 1 < keys.length ? keys[i + 1].line : lines.length]
}

// jobsOf lists the jobs of a workflow: [{ id, start, end }], the lines of
// each, by the indentation of the first job.
export function jobsOf(lines) {
  const s = section(lines, 'jobs')
  if (!s) return []
  const body = []
  let indent = null
  for (let i = s[0] + 1; i < s[1]; i++) {
    const m = /^( +)([A-Za-z_][A-Za-z0-9_-]*):\s*$/.exec(lines[i])
    if (!m) continue
    if (indent === null) indent = m[1].length
    if (m[1].length === indent) body.push({ id: m[2], start: i })
  }
  return body.map((j, k) => ({ ...j, end: k + 1 < body.length ? body[k + 1].start : s[1] }))
}

// triggers reads the events of a workflow: { pullRequest, pushTags }.
export function triggers(lines) {
  const s = section(lines, 'on')
  const text = s ? lines.slice(s[0], s[1]).join('\n') : ''
  const inline = s ? lines[s[0]].replace(/^[^:]+:/, '') : ''
  return {
    pullRequest: /\bpull_request\b(?!_)/.test(text) || /\bpull_request\b(?!_)/.test(inline),
    pushTags: /^\s+push:/m.test(text) && /^\s+tags:/m.test(text),
  }
}

// appendJob puts the text of a job at the end of the jobs of a workflow
// after the last line of the last job that is not empty, the job
// text starting with its one empty line; before a top-level key that follows
// jobs: exactly one empty line; at the end of the file one newline.
export function appendJob(text, job) {
  const lines = text.split('\n')
  const s = section(lines, 'jobs')
  if (!s) return null
  let at = s[1]
  while (at > s[0] + 1 && lines[at - 1].trim() === '') at--
  const head = lines.slice(0, at)
  const block = job.replace(/\n+$/, '').split('\n')
  if (s[1] < lines.length) return [...head, ...block, '', ...lines.slice(s[1])].join('\n')
  return [...head, ...block, ''].join('\n')
}
