// The templates of a GoReleaser configuration that reach an installer, read
// symbolically: a closed subset of Go's text/template, in which the release
// decides nothing. Every value carries whether it depends on the release:
// .Version and .Tag do, and so does what is made of them. Such a value may
// only be written out, where it becomes ${VERSION} or ${TAG} of the
// installer; a condition, a comparison or a function that takes one is
// refused. Every branch is checked, taken or not. See docs/content/docs/model.md.

import { RefusedError } from './artifacts.mjs'

// FIELDS an installer reproduces, by their GoReleaser names. A site offers
// a subset of them, the ones GoReleaser sets there.
export const FIELDS = ['ProjectName', 'Binary', 'Os', 'Arch', 'Arm', 'Arm64', 'Amd64', 'I386', 'Mips', 'Ppc64', 'Riscv64', 'Version', 'Tag']
// RUST_FIELDS are the fields GoReleaser offers the names of a Rust build
// only: an installer reproduces none of them.
const RUST_FIELDS = ['Vendor', 'Libc']
export const FUNCTIONS = ['eq', 'ne', 'and', 'or', 'not', 'title', 'tolower', 'toupper', 'replace', 'trimprefix', 'trimsuffix', 'trim']

// the placeholders of the installer, by the field that makes them
const PLACEHOLDER = { Version: '${VERSION}', Tag: '${TAG}' }

const SPACE = /[ \t\r\n]/

class Refusal extends RefusedError {}

// --- lexing and parsing --------------------------------------------------------------

// tokens of one action, from text[start] to its closing delimiter: { tokens,
// end, trimRight }.
function lexAction(text, start, fail) {
  const tokens = []
  let p = start
  for (;;) {
    while (p < text.length && SPACE.test(text[p])) p++
    if (p >= text.length) fail('an action without its closing }}')
    if (text.startsWith('-}}', p) && p > start && SPACE.test(text[p - 1])) return { tokens, end: p + 3, trimRight: true }
    if (text.startsWith('}}', p)) return { tokens, end: p + 2, trimRight: false }
    const c = text[p]
    if (c === '"') {
      let q = p + 1
      while (q < text.length && text[q] !== '"') {
        if (text[q] === '\n') fail('a string across lines')
        q += text[q] === '\\' ? 2 : 1
      }
      if (q >= text.length) fail('a string without its closing quote')
      let s
      try {
        s = JSON.parse(text.slice(p, q + 1))
      } catch {
        fail(`the string ${text.slice(p, q + 1)}, with an escape the action does not read`)
      }
      tokens.push({ t: 'string', v: s })
      p = q + 1
    } else if (c === '`') {
      const q = text.indexOf('`', p + 1)
      if (q < 0) fail('a raw string without its closing `')
      tokens.push({ t: 'string', v: text.slice(p + 1, q) })
      p = q + 1
    } else if ('()|,'.includes(c)) {
      tokens.push({ t: c })
      p++
    } else if (c === ':' && text[p + 1] === '=') {
      tokens.push({ t: ':=' })
      p += 2
    } else if (c === '=') {
      tokens.push({ t: '=' })
      p++
    } else if (c === '.' || c === '$' || /[A-Za-z_]/.test(c)) {
      const m = /^(\$[A-Za-z0-9_]*|\.?[A-Za-z_][A-Za-z0-9_]*|\.)((\.[A-Za-z_][A-Za-z0-9_]*)*)/.exec(text.slice(p))
      const [word, head, chain] = m
      if (head.startsWith('$')) tokens.push({ t: 'variable', v: word })
      else if (head === '.') tokens.push(chain ? { t: 'field', v: chain, chain: chain.slice(1).split('.') } : { t: 'dot' })
      else if (head.startsWith('.')) tokens.push({ t: 'field', v: word, chain: word.slice(1).split('.') })
      else if (chain) fail(`${word}, a call the action does not read`)
      else tokens.push({ t: 'word', v: word })
      p += word.length
    } else if (/[0-9+-]/.test(c)) {
      const m = /^[+-]?[0-9][0-9A-Za-z_.+-]*/.exec(text.slice(p))
      fail(`the number ${m ? m[0] : c}; compare with strings`)
    } else if (c === "'") {
      fail('a character constant')
    } else {
      fail(`the character ${JSON.stringify(c)}`)
    }
  }
}

// parse turns a template into a tree: text, action, if, with.
function parse(text, fail) {
  const root = { body: [] }
  const stack = [{ node: root, into: root.body }]
  const top = () => stack.at(-1)
  let pos = 0
  let trimNext = false
  while (pos < text.length) {
    const i = text.indexOf('{{', pos)
    let chunk = text.slice(pos, i < 0 ? text.length : i)
    if (trimNext) chunk = chunk.replace(/^[ \t\r\n]+/, '')
    trimNext = false
    if (i < 0) {
      if (chunk) top().into.push({ t: 'text', v: chunk })
      break
    }
    let j = i + 2
    if (text[j] === '-' && SPACE.test(text[j + 1] || '')) {
      chunk = chunk.replace(/[ \t\r\n]+$/, '')
      j += 2
    }
    if (chunk) top().into.push({ t: 'text', v: chunk })
    if (text.startsWith('/*', j)) {
      const k = text.indexOf('*/', j + 2)
      if (k < 0) fail('a comment without its closing */')
      if (text.startsWith(' -}}', k + 2)) {
        pos = k + 6
        trimNext = true
      } else if (text.startsWith('}}', k + 2)) pos = k + 4
      else fail('a comment that does not close its action')
      continue
    }
    const { tokens, end, trimRight } = lexAction(text, j, fail)
    const source = text.slice(i, end)
    pos = end
    trimNext = trimRight
    const failAt = (what) => fail(what, source)
    if (!tokens.length) failAt('an empty action')
    const [first, second] = tokens
    const keyword = first.t === 'word' ? first.v : null
    if (keyword === 'if' || keyword === 'with') {
      const node = keyword === 'if' ? { t: 'if', branches: [{ cond: pipeline(tokens.slice(1), failAt), body: [], source }], otherwise: null } : { t: 'with', pipe: pipeline(tokens.slice(1), failAt), body: [], otherwise: null, source }
      top().into.push(node)
      stack.push({ node, into: keyword === 'if' ? node.branches[0].body : node.body })
    } else if (keyword === 'else') {
      const { node } = top()
      if (node === root || node.otherwise) failAt('an else outside if or with')
      if (second?.t === 'word' && second.v === 'if' && node.t === 'if') {
        const branch = { cond: pipeline(tokens.slice(2), failAt), body: [], source }
        node.branches.push(branch)
        top().into = branch.body
      } else if (tokens.length === 1) {
        node.otherwise = []
        top().into = node.otherwise
      } else failAt(`else ${second.v ?? second.t}`)
    } else if (keyword === 'end') {
      if (tokens.length !== 1) failAt('end with arguments')
      if (stack.length === 1) failAt('an end without if or with')
      stack.pop()
    } else if (['range', 'define', 'template', 'block', 'break', 'continue'].includes(keyword)) {
      failAt(keyword)
    } else {
      top().into.push({ t: 'action', pipe: pipeline(tokens, failAt), source })
    }
  }
  if (stack.length > 1) fail(`an ${stack.at(-1).node.t} without its end`)
  return root.body
}

// pipeline parses commands separated by |.
function pipeline(tokens, fail) {
  if (!tokens.length) fail('an empty pipeline')
  const variable = tokens.find((t) => t.t === 'variable')
  if (variable) fail(`the variable ${variable.v}`)
  if (tokens.some((t) => t.t === ':=' || t.t === '=')) fail('an assignment')
  if (tokens.some((t) => t.t === ',')) fail('a range declaration')
  const commands = []
  let p = 0
  const operand = () => {
    const t = tokens[p++]
    if (!t) fail('a pipeline that ends early')
    if (t.t === '(') {
      let depth = 1
      const start = p
      while (p < tokens.length && depth) {
        if (tokens[p].t === '(') depth++
        if (tokens[p].t === ')') depth--
        p++
      }
      if (depth) fail('a ( without its )')
      return { t: 'paren', pipe: pipeline(tokens.slice(start, p - 1), fail) }
    }
    if (t.t === ')' || t.t === '|') fail(`an unexpected ${t.t}`)
    if (t.t === 'word') {
      if (t.v === 'true' || t.v === 'false') return { t: 'bool', v: t.v === 'true' }
      if (t.v === 'nil') fail('nil')
      return { t: 'function', v: t.v }
    }
    return t
  }
  let command = []
  while (p < tokens.length) {
    if (tokens[p].t === '|') {
      if (!command.length) fail('an empty command in a pipeline')
      commands.push(command)
      command = []
      p++
      continue
    }
    command.push(operand())
  }
  if (!command.length) fail('an empty command in a pipeline')
  commands.push(command)
  return commands
}

// --- evaluation ----------------------------------------------------------------------

// A value is { s } for a string, { b } for a boolean; dep lists what of the
// release it is made of ('.Version'), empty when it is the same for every
// release. The s of a dependent string holds ${VERSION} and ${TAG}.
const str = (s, dep = []) => ({ s, dep })
const truth = (v) => ('b' in v ? v.b : v.s !== '')
const show = (v) => ('b' in v ? String(v.b) : JSON.stringify(v.s))

// evaluate renders a template for the fields of one artifact: { s, dep },
// where s is the name with ${VERSION} and ${TAG} in place of the release.
// fields maps the names this site offers to values; where names the key of
// the configuration in messages.
export function evaluate(text, fields, where) {
  if (typeof text !== 'string') throw new Refusal(`${where}: ${JSON.stringify(text)} is not a string`)
  const fail = (what, source) => {
    throw new Refusal(`${where} ${JSON.stringify(text)}: ${source ? `${source}: ` : ''}${what}, which the action does not read: the templates of an installer use ${FIELDS.map((f) => `.${f}`).join(' ')} and ${FUNCTIONS.join(' ')}`)
  }
  const refuse = (source, what) => {
    throw new Refusal(`${where} ${JSON.stringify(text)}: ${source}: ${what}`)
  }
  const tree = parse(text, fail)

  const out = []
  const dep = new Set()
  const write = (v, source) => {
    if ('b' in v) return out.push(String(v.b))
    if (!v.dep.length && v.s.includes('$')) refuse(source, `${JSON.stringify(v.s)} holds $, which an installer cannot write`)
    for (const d of v.dep) dep.add(d)
    out.push(v.s)
  }

  const independent = (v, source, role) => {
    if (v.dep.length) refuse(source, `${role} ${v.dep.join(', ')}, which differs per release; a release must not decide a name, so ${v.dep.length > 1 ? 'they' : 'it'} may only be written out`)
    return v
  }

  const field = (op, dot, source) => {
    const [name, ...rest] = op.chain
    if (rest.length) fail(`.${op.chain.join('.')}`, source)
    if (!FIELDS.includes(name)) fail(RUST_FIELDS.includes(name) ? `.${name}, a field of the builds of Rust` : `.${name}`, source)
    if (!(name in fields)) refuse(source, `.${name} is not set in ${where.replace(/\[\d+\]/g, '[]')}`)
    return fields[name]
  }

  const call = (name, args, source) => {
    if (!FUNCTIONS.includes(name)) fail(`the function ${name}`, source)
    for (const a of args) independent(a, source, `${name} takes`)
    const arity = { eq: [2, Infinity], ne: [2, 2], and: [1, Infinity], or: [1, Infinity], not: [1, 1], title: [1, 1], tolower: [1, 1], toupper: [1, 1], trim: [1, 1], replace: [3, 3], trimprefix: [2, 2], trimsuffix: [2, 2] }[name]
    if (args.length < arity[0] || args.length > arity[1]) refuse(source, `${name} takes ${arity[0] === arity[1] ? arity[0] : `at least ${arity[0]}`} argument(s), not ${args.length}`)
    const strings = () => {
      for (const a of args) if (!('s' in a)) refuse(source, `${name} takes strings, not ${show(a)}`)
      return args.map((a) => a.s)
    }
    const comparable = (a, b) => {
      if ('b' in a !== 'b' in b) refuse(source, `${name} compares ${show(a)} with ${show(b)}, values of different types`)
      return 'b' in a ? a.b === b.b : a.s === b.s
    }
    switch (name) {
      case 'eq':
        return { b: args.slice(1).some((b) => comparable(args[0], b)), dep: [] }
      case 'ne':
        return { b: !comparable(args[0], args[1]), dep: [] }
      case 'and':
        return args.find((a) => !truth(a)) || args.at(-1)
      case 'or':
        return args.find((a) => truth(a)) || args.at(-1)
      case 'not':
        return { b: !truth(args[0]), dep: [] }
      case 'title': {
        // cases.Title(language.English) of GoReleaser, for one word of ASCII
        // letters and digits only: its first letter up, every other letter
        // down, the digits as they are (386sx is 386Sx, macOS is Macos, as
        // x/text v0.44.0 gives them). Words of anything else break by the
        // Unicode rules, which the action does not reimplement: refused.
        const [w] = strings()
        if (!/^[A-Za-z0-9]+$/.test(w)) refuse(source, `title takes ${JSON.stringify(w)}; the action title-cases a single word of ASCII letters and digits`)
        return str(w.toLowerCase().replace(/[a-z]/, (c) => c.toUpperCase()))
      }
      case 'tolower':
        return str(strings()[0].toLowerCase())
      case 'toupper':
        return str(strings()[0].toUpperCase())
      case 'trim':
        return str(strings()[0].trim())
      case 'replace': {
        const [s, from, to] = strings()
        return str(from === '' ? [...s].join(to).replace(/^/, to) + (s ? to : '') : s.split(from).join(to))
      }
      case 'trimprefix': {
        const [s, x] = strings()
        return str(s.startsWith(x) ? s.slice(x.length) : s)
      }
      case 'trimsuffix': {
        const [s, x] = strings()
        return str(x && s.endsWith(x) ? s.slice(0, -x.length) : s)
      }
    }
  }

  const operand = (op, dot, source) => {
    switch (op.t) {
      case 'string':
        return str(op.v)
      case 'bool':
        return { b: op.v, dep: [] }
      case 'field':
        return field(op, dot, source)
      case 'dot':
        if (!dot) refuse(source, 'the dot outside with names the fields of GoReleaser, not a value')
        return dot
      case 'paren':
        return run(op.pipe, dot, source)
      case 'function':
        return call(op.v, [], source)
      default:
        fail(op.t, source)
    }
  }

  const run = (commands, dot, source) => {
    let piped = null
    for (const command of commands) {
      const [head, ...rest] = command
      if (head.t === 'function') {
        const args = rest.map((a) => operand(a, dot, source))
        if (piped) args.push(piped)
        piped = call(head.v, args, source)
      } else {
        if (rest.length) fail(`${head.v ?? head.t} with arguments`, source)
        if (piped) fail(`a value piped into ${head.v ?? head.t}`, source)
        piped = operand(head, dot, source)
      }
    }
    return piped
  }

  // every branch is evaluated, the ones not taken without output: what one
  // refuses, it refuses whichever branch a release would take
  const walk = (nodes, dot, emit) => {
    for (const n of nodes) {
      if (n.t === 'text') {
        if (emit) out.push(n.v)
        if (n.v.includes('$')) refuse(JSON.stringify(n.v), 'text with $, which an installer cannot write')
      } else if (n.t === 'action') {
        const v = run(n.pipe, dot, n.source)
        if (emit) write(v, n.source)
        else if ('s' in v && !v.dep.length && v.s.includes('$')) refuse(n.source, `${JSON.stringify(v.s)} holds $, which an installer cannot write`)
      } else if (n.t === 'if') {
        let taken = false
        for (const b of n.branches) {
          const c = independent(run(b.cond, dot, b.source), b.source, 'a condition over')
          const now = !taken && truth(c)
          walk(b.body, dot, emit && now)
          taken ||= now
        }
        if (n.otherwise) walk(n.otherwise, dot, emit && !taken)
      } else if (n.t === 'with') {
        const v = independent(run(n.pipe, dot, n.source), n.source, 'a condition over')
        walk(n.body, v, emit && truth(v))
        if (n.otherwise) walk(n.otherwise, dot, emit && !truth(v))
      }
    }
  }
  walk(tree, null, true)
  return { s: out.join(''), dep: [...dep] }
}

// releaseFields are the fields of the release itself: a name made of them
// is written with the installer's ${VERSION} and ${TAG}.
export const releaseFields = (project) => ({
  ProjectName: str(project),
  Version: str(PLACEHOLDER.Version, ['.Version']),
  Tag: str(PLACEHOLDER.Tag, ['.Tag']),
})

export { str as value }
