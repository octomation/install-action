// Pure-JS YAML 1.2 parser for GoReleaser configurations: zero dependencies,
// zero network calls, zero subprocesses. Supports block and flow mappings and
// sequences, single/double-quoted and plain scalars, block scalars (|, >, |-,
// |+, >-, >+ with optional indentation indicators), comments, booleans,
// numbers, nulls, document markers (--- / ...), anchors (&), aliases (*), and
// merge keys (<<).

export class YamlError extends Error {
  constructor(message) {
    super(message)
    this.name = 'YamlError'
  }
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

const DEFAULT_MAX_DEPTH = 64
const DEFAULT_MAX_NODES = 10_000

function setOwn(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true })
}

function fail(line, msg) {
  throw new YamlError(`line ${line + 1}: ${msg}`)
}

function checkDepth(depth, budget, lineNum) {
  if (depth > budget.maxDepth) {
    const msg = `maximum nesting depth (${budget.maxDepth}) exceeded`
    if (lineNum !== undefined) fail(lineNum, msg)
    throw new YamlError(msg)
  }
}

function consumeNode(budget, lineNum) {
  budget.nodes++
  if (budget.nodes > budget.maxNodes) {
    const msg = `maximum YAML node limit (${budget.maxNodes}) exceeded`
    if (lineNum !== undefined) fail(lineNum, msg)
    throw new YamlError(msg)
  }
}

function deepClone(v, budget, depth, lineNum) {
  checkDepth(depth, budget, lineNum)
  consumeNode(budget, lineNum)
  if (Array.isArray(v)) {
    const out = []
    for (let i = 0; i < v.length; i++) {
      out.push(deepClone(v[i], budget, depth + 1, lineNum))
    }
    return out
  }
  if (isPlainObject(v)) {
    const out = Object.create(null)
    for (const [k, val] of Object.entries(v)) {
      setOwn(out, k, deepClone(val, budget, depth + 1, lineNum))
    }
    return out
  }
  return v
}

// stripComment removes an unquoted # comment from a single-line YAML snippet.
// A # starts a comment only at index 0 or when preceded by space/tab.
function stripComment(s) {
  let quote = null
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quote === '"') {
      if (ch === '\\') i++
      else if (ch === '"') quote = null
    } else if (quote === "'") {
      if (ch === "'" && s[i + 1] === "'") i++
      else if (ch === "'") quote = null
    } else {
      if (ch === '"' || ch === "'") quote = ch
      else if (ch === '#' && (i === 0 || s[i - 1] === ' ' || s[i - 1] === '\t')) return s.slice(0, i)
    }
  }
  return s
}

function indentOf(line, lineNum) {
  let i = 0
  while (i < line.length && line[i] === ' ') i++
  if (line[i] === '\t') {
    const rest = line.slice(i).trim()
    if (rest && !rest.startsWith('#')) fail(lineNum, 'tabs are not allowed for indentation')
  }
  return i
}

function isBlankOrComment(line) {
  const t = line.trim()
  return t === '' || t.startsWith('#')
}

function isDocStart(line) {
  return line === '---' || /^---[ \t]+(?:#.*)?$/.test(line)
}

function isDocEnd(line) {
  return line === '...' || /^\.\.\.[ \t]+(?:#.*)?$/.test(line)
}

function isSeqEntry(content) {
  return content === '-' || content.startsWith('- ') || content.startsWith('-\t')
}

// parsePlainScalar decodes an unquoted scalar according to YAML 1.2 Core
// Schema plus Go/CUE numeric literals (underscore separators, binary 0b/0B,
// and leading-zero octal integers).
function parsePlainScalar(raw) {
  const s = raw.trim()
  if (s === '' || s === 'null' || s === 'Null' || s === 'NULL' || s === '~') return null
  if (s === 'true' || s === 'True' || s === 'TRUE') return true
  if (s === 'false' || s === 'False' || s === 'FALSE') return false
  if (/^[+-]?(?:0|[1-9](?:_?[0-9])*)$/.test(s)) {
    const n = Number(s.replaceAll('_', ''))
    if (Number.isSafeInteger(n)) return n
  }
  let m
  if ((m = /^([+-]?)0[xX]_?([0-9a-fA-F](?:_?[0-9a-fA-F])*)$/.exec(s))) {
    const abs = parseInt(m[2].replaceAll('_', ''), 16)
    const n = m[1] === '-' && abs !== 0 ? -abs : abs
    if (Number.isSafeInteger(n)) return n
  }
  if ((m = /^([+-]?)0o_?([0-7](?:_?[0-7])*)$/.exec(s))) {
    const abs = parseInt(m[2].replaceAll('_', ''), 8)
    const n = m[1] === '-' && abs !== 0 ? -abs : abs
    if (Number.isSafeInteger(n)) return n
  }
  if ((m = /^([+-]?)0b_?([01](?:_?[01])*)$/.exec(s))) {
    const abs = parseInt(m[2].replaceAll('_', ''), 2)
    const n = m[1] === '-' && abs !== 0 ? -abs : abs
    if (Number.isSafeInteger(n)) return n
  }
  if (/^[+-]?0B_?[01](?:_?[01])*$/.test(s)) {
    throw new YamlError(`cannot decode ${JSON.stringify(s)} as !!int: illegal number ${JSON.stringify(s)}`)
  }
  if ((m = /^([+-]?)0_?([0-7](?:_?[0-7])*)$/.exec(s))) {
    const abs = parseInt(m[2].replaceAll('_', ''), 8)
    const n = m[1] === '-' && abs !== 0 ? -abs : abs
    if (Number.isSafeInteger(n)) return n
  }
  if (
    /^[+-]?(?:[0-9](?:_?[0-9])*\.(?:[0-9](?:_?[0-9])*)?|\.[0-9](?:_?[0-9])*)(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/.test(s) ||
    /^[+-]?[0-9](?:_?[0-9])*[eE][+-]?[0-9](?:_?[0-9])*$/.test(s)
  ) {
    const n = Number(s.replaceAll('_', ''))
    if (Number.isFinite(n)) return n
  }
  return s
}

function applyTag(tag, value, raw, lineNum) {
  if (!tag) return value
  switch (tag) {
    case '!!str':
      return value === null ? '' : String(raw !== undefined ? raw : value)
    case '!!null':
      return null
    case '!!bool':
      if (typeof value === 'boolean') return value
      if (String(value).toLowerCase() === 'true') return true
      if (String(value).toLowerCase() === 'false') return false
      fail(lineNum, `invalid !!bool value ${JSON.stringify(value)}`)
    case '!!int': {
      const n = Number(value)
      if (!Number.isSafeInteger(n)) fail(lineNum, `invalid !!int value ${JSON.stringify(value)}`)
      return n
    }
    case '!!float': {
      const n = Number(value)
      if (Number.isNaN(n)) fail(lineNum, `invalid !!float value ${JSON.stringify(value)}`)
      return n
    }
    default:
      return value
  }
}

// decodeDoubleQuoted decodes a double-quoted string starting at pos (the opening ").
// Returns { value, end } where end is index right after closing ".
function decodeDoubleQuoted(src, pos, lineNum) {
  let out = ''
  let i = pos + 1
  while (i < src.length) {
    const ch = src[i]
    if (ch === '"') return { value: out, end: i + 1 }
    if (ch === '\\') {
      i++
      if (i >= src.length) fail(lineNum, 'unterminated escape in double-quoted string')
      const esc = src[i]
      switch (esc) {
        case '0': out += '\0'; i++; break
        case 'a': out += '\x07'; i++; break
        case 'b': out += '\b'; i++; break
        case 't': case '\t': out += '\t'; i++; break
        case 'n': out += '\n'; i++; break
        case 'v': out += '\v'; i++; break
        case 'f': out += '\f'; i++; break
        case 'r': out += '\r'; i++; break
        case 'e': out += '\x1b'; i++; break
        case ' ': out += ' '; i++; break
        case '"': out += '"'; i++; break
        case '/': out += '/'; i++; break
        case '\\': out += '\\'; i++; break
        case 'N': out += '\u0085'; i++; break
        case '_': out += '\u00a0'; i++; break
        case 'L': out += '\u2028'; i++; break
        case 'P': out += '\u2029'; i++; break
        case 'x': {
          const hex = src.slice(i + 1, i + 3)
          if (!/^[0-9a-fA-F]{2}$/.test(hex)) fail(lineNum, `invalid \\x escape`)
          out += String.fromCharCode(parseInt(hex, 16))
          i += 3
          break
        }
        case 'u': {
          const hex = src.slice(i + 1, i + 5)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail(lineNum, `invalid \\u escape`)
          out += String.fromCharCode(parseInt(hex, 16))
          i += 5
          break
        }
        case 'U': {
          const hex = src.slice(i + 1, i + 9)
          if (!/^[0-9a-fA-F]{8}$/.test(hex)) fail(lineNum, `invalid \\U escape`)
          out += String.fromCodePoint(parseInt(hex, 16))
          i += 9
          break
        }
        case '\n': {
          // escaped line break: skip newline and leading whitespace on next line
          i++
          while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++
          break
        }
        default:
          fail(lineNum, `unknown escape \\${esc} in double-quoted string`)
      }
    } else if (ch === '\n') {
      // YAML multiline quoted folding: strip trailing spaces before newline,
      // collapse single newline into space, blank lines into newlines
      out = out.replace(/[ \t]+$/, '')
      let blanks = 0
      while (i < src.length && src[i] === '\n') {
        blanks++
        i++
        while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++
      }
      out += blanks === 1 ? ' ' : '\n'.repeat(blanks - 1)
    } else {
      out += ch
      i++
    }
  }
  fail(lineNum, 'unterminated double-quoted string')
}

// decodeSingleQuoted decodes a single-quoted string starting at pos (the opening ').
function decodeSingleQuoted(src, pos, lineNum) {
  let out = ''
  let i = pos + 1
  while (i < src.length) {
    const ch = src[i]
    if (ch === "'") {
      if (src[i + 1] === "'") {
        out += "'"
        i += 2
      } else {
        return { value: out, end: i + 1 }
      }
    } else if (ch === '\n') {
      out = out.replace(/[ \t]+$/, '')
      let blanks = 0
      while (i < src.length && src[i] === '\n') {
        blanks++
        i++
        while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i++
      }
      out += blanks === 1 ? ' ' : '\n'.repeat(blanks - 1)
    } else {
      out += ch
      i++
    }
  }
  fail(lineNum, 'unterminated single-quoted string')
}

// findMappingColon returns the index of the mapping key/value ':' separator in
// a line's content (after leading indent), or -1 if the line is not a block
// mapping entry. Handles quoted keys and avoids colons inside flow brackets or
// colons not followed by space/tab/EOL.
function findMappingColon(content, lineNum) {
  if (!content) return -1
  if (content[0] === '"') {
    let q
    try {
      q = decodeDoubleQuoted(content, 0, lineNum)
    } catch {
      return -1
    }
    let j = q.end
    while (j < content.length && content[j] === ' ') j++
    if (content[j] === ':' && (j + 1 === content.length || content[j + 1] === ' ' || content[j + 1] === '\t')) {
      return j
    }
    return -1
  }
  if (content[0] === "'") {
    let q
    try {
      q = decodeSingleQuoted(content, 0, lineNum)
    } catch {
      return -1
    }
    let j = q.end
    while (j < content.length && content[j] === ' ') j++
    if (content[j] === ':' && (j + 1 === content.length || content[j + 1] === ' ' || content[j + 1] === '\t')) {
      return j
    }
    return -1
  }
  if (content[0] === '[' || content[0] === '{' || content[0] === '*' || content[0] === '&') return -1
  let quote = null
  let depth = 0
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (quote === '"') {
      if (ch === '\\') i++
      else if (ch === '"') quote = null
      continue
    }
    if (quote === "'") {
      if (ch === "'" && content[i + 1] === "'") i++
      else if (ch === "'") quote = null
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === '[' || ch === '{') { depth++; continue }
    if (ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); continue }
    if (depth === 0) {
      if (ch === '#' && (i === 0 || content[i - 1] === ' ' || content[i - 1] === '\t')) return -1
      if (ch === ':' && (i + 1 === content.length || content[i + 1] === ' ' || content[i + 1] === '\t')) {
        return i
      }
    }
  }
  return -1
}

// parseKey decodes a mapping key string (quoted or plain).
function parseKey(raw, lineNum) {
  const s = raw.trim()
  if (s === '') return { key: '', quoted: false }
  if (s[0] === '"') {
    const q = decodeDoubleQuoted(s, 0, lineNum)
    if (q.end !== s.length) fail(lineNum, `unexpected text after double-quoted key`)
    return { key: q.value, quoted: true }
  }
  if (s[0] === "'") {
    const q = decodeSingleQuoted(s, 0, lineNum)
    if (q.end !== s.length) fail(lineNum, `unexpected text after single-quoted key`)
    return { key: q.value, quoted: true }
  }
  return { key: s, quoted: false }
}

// parseNodeProps strips leading &anchor and/or !!tag properties from a snippet.
function parseNodeProps(s) {
  let rest = s.trimStart()
  let anchor = null
  let tag = null
  for (let pass = 0; pass < 2; pass++) {
    if (rest.startsWith('&') && !anchor) {
      const m = /^&([^\s,[\]{}]+)(?:[ \t]+(.*))?$/.exec(rest)
      if (!m) break
      anchor = m[1]
      rest = (m[2] || '').trimStart()
    } else if (rest.startsWith('!') && !tag) {
      const m = /^(!\S*)(?:[ \t]+(.*))?$/.exec(rest)
      if (!m) break
      tag = m[1]
      rest = (m[2] || '').trimStart()
    }
  }
  return { anchor, tag, rest }
}

// parseBlockScalarHeader parses | / > with optional chomp (-/+) and indent (1-9).
function parseBlockScalarHeader(s, lineNum) {
  const clean = stripComment(s).trim()
  const m = /^([|>])([+-]?[1-9]?|[1-9]?[+-]?)$/.exec(clean)
  if (!m) fail(lineNum, `invalid block scalar header ${JSON.stringify(s)}`)
  const style = m[1]
  const mods = m[2]
  let chomp = 'clip'
  let explicitIndent = null
  for (const c of mods) {
    if (c === '-') chomp = 'strip'
    else if (c === '+') chomp = 'keep'
    else explicitIndent = Number(c)
  }
  return { style, chomp, explicitIndent }
}

// applyMerge merges YAML '<<' value (a mapping or sequence of mappings) into
// target without overwriting keys already recorded in explicitKeys.
function applyMerge(target, explicitKeys, merged, budget, depth, lineNum) {
  const sources = Array.isArray(merged) ? merged : [merged]
  for (const src of sources) {
    if (!isPlainObject(src)) fail(lineNum, 'merge key << expects a mapping or sequence of mappings')
    for (const [k, v] of Object.entries(src)) {
      if (!explicitKeys.has(k) && !Object.hasOwn(target, k)) {
        setOwn(target, k, deepClone(v, budget, depth + 1, lineNum))
      }
    }
  }
}

export function parseYaml(text, { maxDepth = DEFAULT_MAX_DEPTH, maxNodes = DEFAULT_MAX_NODES } = {}) {
  if (typeof text !== 'string') throw new YamlError('input must be a string')
  if (!Number.isInteger(maxDepth) || maxDepth < 1) throw new YamlError('maxDepth must be a positive integer')
  if (!Number.isInteger(maxNodes) || maxNodes < 1) throw new YamlError('maxNodes must be a positive integer')
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  // Remove the trailing empty slot produced by a final newline so line count matches file lines
  if (lines.length && lines[lines.length - 1] === '') lines.pop()

  const budget = { maxDepth, maxNodes, nodes: 0 }
  const state = { lines, idx: 0, anchors: new Map() }

  function skipIgnorable() {
    while (state.idx < state.lines.length && isBlankOrComment(state.lines[state.idx])) {
      state.idx++
    }
  }

  function peekNextContentLine() {
    let i = state.idx
    while (i < state.lines.length && isBlankOrComment(state.lines[i])) i++
    if (i >= state.lines.length || isDocEnd(state.lines[i]) || isDocStart(state.lines[i])) return null
    return { idx: i, indent: indentOf(state.lines[i], i), content: state.lines[i].slice(indentOf(state.lines[i], i)) }
  }

  function parseBlockScalar(headerText, parentIndent, headerLine) {
    const { style, chomp, explicitIndent } = parseBlockScalarHeader(headerText, headerLine)
    const rawLines = []
    let baseIndent = explicitIndent !== null ? parentIndent + explicitIndent : null

    // Scan lines belonging to this block scalar
    while (state.idx < state.lines.length) {
      const line = state.lines[state.idx]
      if (isDocEnd(line) || isDocStart(line)) break
      if (line.trim() === '') {
        rawLines.push(line)
        state.idx++
        continue
      }
      // Leading spaces determine indentation (tabs after baseIndent are content!)
      let spaces = 0
      while (spaces < line.length && line[spaces] === ' ') spaces++
      if (baseIndent === null) {
        if (spaces <= parentIndent) break
        baseIndent = spaces
      }
      if (spaces < baseIndent) break
      rawLines.push(line)
      state.idx++
    }

    if (baseIndent === null) baseIndent = parentIndent + 1

    const contentLines = rawLines.map((l) => {
      if (l.trim() === '' && l.length <= baseIndent) return ''
      return l.slice(baseIndent)
    })

    // Count trailing empty lines
    let trailingEmpty = 0
    while (contentLines.length > 0 && contentLines[contentLines.length - 1] === '') {
      contentLines.pop()
      trailingEmpty++
    }

    let body = ''
    if (contentLines.length > 0) {
      if (style === '|') {
        body = contentLines.join('\n')
      } else {
        // Folded scalar (>)
        const isMoreIndented = (l) => l.length > 0 && (l[0] === ' ' || l[0] === '\t')
        let res = contentLines[0]
        let prevMore = isMoreIndented(contentLines[0])
        let emptyCount = 0
        for (let i = 1; i < contentLines.length; i++) {
          const cur = contentLines[i]
          if (cur === '') {
            emptyCount++
            continue
          }
          const curMore = isMoreIndented(cur)
          if (emptyCount > 0) {
            // Blank lines between normal lines fold into that many newlines;
            // adjacent to more-indented lines, keep one extra newline
            res += '\n'.repeat(prevMore || curMore ? emptyCount + 1 : emptyCount)
            emptyCount = 0
          } else if (prevMore || curMore) {
            res += '\n'
          } else {
            res += ' '
          }
          res += cur
          prevMore = curMore
        }
        body = res
      }
    }

    if (chomp === 'strip') return body
    if (chomp === 'keep') {
      if (contentLines.length === 0) return '\n'.repeat(trailingEmpty)
      return body + '\n' + '\n'.repeat(trailingEmpty)
    }
    // clip
    return contentLines.length === 0 ? '' : body + '\n'
  }

  // Flow parser operates over a slice of remaining lines starting from an inline
  // column, advancing state.idx to the line after the flow node ends.
  function parseFlowFrom(firstLineText, startLineNum, startDepth) {
    // Combine from firstLineText + subsequent lines lazily via a cursor object
    const cursor = {
      lineIdx: startLineNum,
      text: firstLineText,
      pos: 0,
    }

    function advanceLine() {
      state.idx++
      if (state.idx >= state.lines.length) return false
      cursor.lineIdx = state.idx
      cursor.text = state.lines[state.idx]
      cursor.pos = 0
      return true
    }

    function skipWS() {
      while (true) {
        while (cursor.pos < cursor.text.length && (cursor.text[cursor.pos] === ' ' || cursor.text[cursor.pos] === '\t')) {
          cursor.pos++
        }
        if (cursor.pos < cursor.text.length && cursor.text[cursor.pos] === '#') {
          // comment to end of line
          cursor.pos = cursor.text.length
        }
        if (cursor.pos < cursor.text.length) return true
        if (!advanceLine()) return false
      }
    }

    function readQuotedFlow(quoteChar) {
      let buf = cursor.text.slice(cursor.pos)
      const qStartLine = cursor.lineIdx
      while (true) {
        try {
          const decoded = quoteChar === '"' ? decodeDoubleQuoted(buf, 0, qStartLine) : decodeSingleQuoted(buf, 0, qStartLine)
          // Advance cursor.pos on the current line
          const consumedOnLastLine = decoded.end - (buf.length - cursor.text.length + (cursor.lineIdx === qStartLine ? cursor.pos : 0))
          cursor.pos = cursor.lineIdx === qStartLine ? cursor.pos + decoded.end : consumedOnLastLine
          return decoded.value
        } catch (err) {
          if (!/unterminated/.test(err.message)) throw err
          if (!advanceLine()) throw err
          buf += '\n' + cursor.text
        }
      }
    }

    function parseFlowValue(inMappingKey = false, depth = startDepth) {
      if (!skipWS()) fail(cursor.lineIdx, 'unexpected end of input in flow collection')
      checkDepth(depth, budget, cursor.lineIdx)
      let anchor = null
      let tag = null
      for (let pass = 0; pass < 2; pass++) {
        if (cursor.text[cursor.pos] === '&' && !anchor) {
          const m = /^&([^\s,[\]{}]+)/.exec(cursor.text.slice(cursor.pos))
          if (!m) fail(cursor.lineIdx, 'invalid anchor in flow collection')
          anchor = m[1]
          cursor.pos += m[0].length
          if (!skipWS()) fail(cursor.lineIdx, 'unexpected end of input after anchor')
        } else if (cursor.text[cursor.pos] === '!' && !tag) {
          const m = /^(!\S*)/.exec(cursor.text.slice(cursor.pos))
          if (!m) break
          tag = m[1]
          cursor.pos += m[0].length
          if (!skipWS()) fail(cursor.lineIdx, 'unexpected end of input after tag')
        }
      }

      const ch = cursor.text[cursor.pos]
      let val
      let rawStr
      if (ch === '[') {
        val = parseFlowSeq(depth)
      } else if (ch === '{') {
        val = parseFlowMap(depth)
      } else if (ch === '"' || ch === "'") {
        if (!inMappingKey) consumeNode(budget, cursor.lineIdx)
        val = readQuotedFlow(ch)
        rawStr = val
      } else if (ch === '*') {
        const m = /^\*([^\s,[\]{}]+)/.exec(cursor.text.slice(cursor.pos))
        if (!m) fail(cursor.lineIdx, 'invalid alias in flow collection')
        cursor.pos += m[0].length
        if (!state.anchors.has(m[1])) fail(cursor.lineIdx, `unknown alias *${m[1]}`)
        val = deepClone(state.anchors.get(m[1]), budget, depth, cursor.lineIdx)
      } else {
        if (!inMappingKey) consumeNode(budget, cursor.lineIdx)
        // Plain scalar inside flow
        const start = cursor.pos
        while (cursor.pos < cursor.text.length) {
          const c = cursor.text[cursor.pos]
          if (c === ',' || c === ']' || c === '}') break
          if (c === '#' && cursor.pos > start && (cursor.text[cursor.pos - 1] === ' ' || cursor.text[cursor.pos - 1] === '\t')) break
          if (inMappingKey && c === ':') {
            const next = cursor.text[cursor.pos + 1]
            if (next === undefined || next === ' ' || next === '\t' || next === ',' || next === '}' || next === ']') break
          }
          cursor.pos++
        }
        rawStr = cursor.text.slice(start, cursor.pos).trim()
        val = inMappingKey ? rawStr : parsePlainScalar(rawStr)
      }

      val = applyTag(tag, val, rawStr, cursor.lineIdx)
      if (anchor) state.anchors.set(anchor, val)
      return val
    }

    function parseFlowSeq(depth) {
      const openLine = cursor.lineIdx
      checkDepth(depth, budget, openLine)
      consumeNode(budget, openLine)
      cursor.pos++ // skip '['
      const arr = []
      while (true) {
        if (!skipWS()) fail(openLine, 'unterminated flow sequence [')
        if (cursor.text[cursor.pos] === ']') {
          cursor.pos++
          return arr
        }
        arr.push(parseFlowValue(false, depth + 1))
        if (!skipWS()) fail(openLine, 'unterminated flow sequence [')
        if (cursor.text[cursor.pos] === ',') {
          cursor.pos++
          continue
        }
        if (cursor.text[cursor.pos] === ']') {
          cursor.pos++
          return arr
        }
        fail(cursor.lineIdx, `expected ',' or ']' in flow sequence, got ${JSON.stringify(cursor.text[cursor.pos])}`)
      }
    }

    function parseFlowMap(depth) {
      const openLine = cursor.lineIdx
      checkDepth(depth, budget, openLine)
      consumeNode(budget, openLine)
      cursor.pos++ // skip '{'
      const obj = Object.create(null)
      const explicitKeys = new Set()
      while (true) {
        if (!skipWS()) fail(openLine, 'unterminated flow mapping {')
        if (cursor.text[cursor.pos] === '}') {
          cursor.pos++
          return obj
        }
        const keyLine = cursor.lineIdx
        const keyQuoted = cursor.text[cursor.pos] === '"' || cursor.text[cursor.pos] === "'"
        const key = String(parseFlowValue(true, depth + 1))
        if ((keyQuoted || key !== '<<') && explicitKeys.has(key)) {
          fail(keyLine, `duplicate key ${JSON.stringify(key)}`)
        }
        if (!skipWS()) fail(openLine, 'unterminated flow mapping {')
        if (cursor.text[cursor.pos] !== ':') {
          fail(cursor.lineIdx, `expected ':' after key ${JSON.stringify(key)} in flow mapping`)
        }
        cursor.pos++ // skip ':'
        if (!skipWS()) fail(openLine, 'unterminated flow mapping {')
        let val
        if (cursor.text[cursor.pos] === ',' || cursor.text[cursor.pos] === '}') {
          checkDepth(depth + 1, budget, cursor.lineIdx)
          consumeNode(budget, cursor.lineIdx)
          val = null
        } else {
          val = parseFlowValue(false, depth + 1)
        }
        if (!keyQuoted && key === '<<') {
          applyMerge(obj, explicitKeys, val, budget, depth, cursor.lineIdx)
        } else {
          setOwn(obj, key, val)
          explicitKeys.add(key)
        }
        if (!skipWS()) fail(openLine, 'unterminated flow mapping {')
        if (cursor.text[cursor.pos] === ',') {
          cursor.pos++
          continue
        }
        if (cursor.text[cursor.pos] === '}') {
          cursor.pos++
          return obj
        }
        fail(cursor.lineIdx, `expected ',' or '}' in flow mapping, got ${JSON.stringify(cursor.text[cursor.pos])}`)
      }
    }

    const result = parseFlowValue(false, startDepth)
    // Verify nothing but whitespace / comment remains on the closing line
    const tail = stripComment(cursor.text.slice(cursor.pos)).trim()
    if (tail) fail(cursor.lineIdx, `unexpected trailing content after flow collection: ${JSON.stringify(tail)}`)
    state.idx++ // advance past the closing line
    return result
  }

  // parseQuotedBlock reads a single- or double-quoted scalar starting at the
  // beginning of inlineText on startLineNum, possibly spanning multiple lines.
  function parseQuotedBlock(inlineText, startLineNum) {
    const quoteChar = inlineText[0]
    let buf = inlineText
    while (true) {
      try {
        const decoded = quoteChar === '"' ? decodeDoubleQuoted(buf, 0, startLineNum) : decodeSingleQuoted(buf, 0, startLineNum)
        const tail = stripComment(buf.slice(decoded.end)).trim()
        if (tail) fail(state.idx, `unexpected trailing content after quoted string: ${JSON.stringify(tail)}`)
        state.idx++
        return decoded.value
      } catch (err) {
        if (!/unterminated/.test(err.message)) throw err
        state.idx++
        if (state.idx >= state.lines.length) throw err
        buf += '\n' + state.lines[state.idx]
      }
    }
  }

  // parseInlineValue parses a value starting on the current line (state.idx)
  // after a mapping colon or sequence dash.
  function parseInlineValue(rawValue, parentIndent, lineNum, { allowSameIndentSeq = false, depth = 0 } = {}) {
    checkDepth(depth, budget, lineNum)
    const { anchor, tag, rest } = parseNodeProps(rawValue)
    const stripped = stripComment(rest).trim()

    let val
    let rawForTag
    if (stripped === '') {
      state.idx++
      const next = peekNextContentLine()
      if (next && (next.indent > parentIndent || (allowSameIndentSeq && next.indent === parentIndent && isSeqEntry(next.content)))) {
        val = parseBlock(next.indent, depth)
      } else {
        consumeNode(budget, lineNum)
        val = null
      }
    } else if (rest[0] === '|' || rest[0] === '>') {
      consumeNode(budget, lineNum)
      state.idx++
      val = parseBlockScalar(rest, parentIndent, lineNum)
      rawForTag = val
    } else if (rest[0] === '[' || rest[0] === '{') {
      val = parseFlowFrom(rest, lineNum, depth)
    } else if (rest[0] === '"' || rest[0] === "'") {
      consumeNode(budget, lineNum)
      val = parseQuotedBlock(rest, lineNum)
      rawForTag = val
    } else if (stripped.startsWith('*')) {
      const m = /^\*([^\s,[\]{}]+)$/.exec(stripped)
      if (!m) fail(lineNum, `invalid alias ${JSON.stringify(stripped)}`)
      if (!state.anchors.has(m[1])) fail(lineNum, `unknown alias *${m[1]}`)
      state.idx++
      val = deepClone(state.anchors.get(m[1]), budget, depth, lineNum)
    } else {
      consumeNode(budget, lineNum)
      // Plain scalar, possibly multiline if subsequent lines are indented deeper than parentIndent
      let parts = [stripped]
      state.idx++
      let blankRun = 0
      while (state.idx < state.lines.length) {
        const line = state.lines[state.idx]
        if (isDocEnd(line) || isDocStart(line)) break
        if (line.trim() === '') {
          blankRun++
          state.idx++
          continue
        }
        if (line.trimStart().startsWith('#')) {
          state.idx++
          continue
        }
        const ind = indentOf(line, state.idx)
        if (ind <= parentIndent) {
          // Rewind blank lines? They are ignorable anyway
          break
        }
        const cont = stripComment(line.slice(ind)).trim()
        if (blankRun > 0) {
          parts.push('\n'.repeat(blankRun) + cont)
          blankRun = 0
        } else {
          parts.push(' ' + cont)
        }
        state.idx++
      }
      rawForTag = parts.join('')
      val = parsePlainScalar(rawForTag)
    }

    val = applyTag(tag, val, rawForTag, lineNum)
    if (anchor) state.anchors.set(anchor, val)
    return val
  }

  function parseBlockSequence(seqIndent, depth = 0) {
    checkDepth(depth, budget, state.idx)
    consumeNode(budget, state.idx)
    const arr = []
    while (state.idx < state.lines.length) {
      skipIgnorable()
      if (state.idx >= state.lines.length) break
      const line = state.lines[state.idx]
      if (isDocEnd(line) || isDocStart(line)) break
      const ind = indentOf(line, state.idx)
      if (ind < seqIndent) break
      if (ind > seqIndent) fail(state.idx, `unexpected indentation in sequence`)
      const content = line.slice(ind)
      if (!isSeqEntry(content)) break

      const lineNum = state.idx
      const afterDash = content.slice(1)
      let pad = 0
      while (pad < afterDash.length && afterDash[pad] === ' ') pad++
      const itemText = afterDash.slice(pad)
      const itemCol = ind + 1 + pad

      if (stripComment(itemText).trim() === '') {
        state.idx++
        const next = peekNextContentLine()
        if (next && next.indent > seqIndent) {
          arr.push(parseBlock(next.indent, depth + 1))
        } else {
          checkDepth(depth + 1, budget, lineNum)
          consumeNode(budget, lineNum)
          arr.push(null)
        }
        continue
      }

      // Check for anchor/tag alone on the '- &anchor' line followed by indented block
      const props = parseNodeProps(itemText)
      if ((props.anchor || props.tag) && stripComment(props.rest).trim() === '') {
        state.idx++
        const next = peekNextContentLine()
        let v = null
        if (next && next.indent > seqIndent) {
          v = parseBlock(next.indent, depth + 1)
        } else {
          checkDepth(depth + 1, budget, lineNum)
          consumeNode(budget, lineNum)
        }
        v = applyTag(props.tag, v, undefined, lineNum)
        if (props.anchor) state.anchors.set(props.anchor, v)
        arr.push(v)
        continue
      }

      // Compact nested sequence: '- - a'
      if (isSeqEntry(itemText)) {
        // Synthesize virtual line starting at itemCol by temporarily slicing?
        // Easier: parse a compact sequence item directly
        arr.push(parseCompactSequence(itemText, itemCol, lineNum, depth + 1))
        continue
      }

      // Compact block mapping starting on the same line as '-': '- key: val'
      const colonIdx = findMappingColon(itemText, lineNum)
      if (colonIdx !== -1) {
        arr.push(parseBlockMapping(itemCol, { firstLineContent: itemText, firstLineNum: lineNum }, depth + 1))
        continue
      }

      arr.push(parseInlineValue(itemText, seqIndent, lineNum, { depth: depth + 1 }))
    }
    return arr
  }

  function parseCompactSequence(firstItemText, col, lineNum, depth) {
    // Replace the first line's prefix with spaces up to col, parse as a normal
    // block sequence at col, then restore.
    const saved = state.lines[lineNum]
    state.lines[lineNum] = ' '.repeat(col) + firstItemText
    try {
      return parseBlockSequence(col, depth)
    } finally {
      state.lines[lineNum] = saved
    }
  }

  function parseBlockMapping(mapIndent, firstOverride = null, depth = 0) {
    const startLine = firstOverride ? firstOverride.firstLineNum : state.idx
    checkDepth(depth, budget, startLine)
    consumeNode(budget, startLine)
    const obj = Object.create(null)
    const explicitKeys = new Set()
    let pendingFirst = firstOverride

    while (state.idx < state.lines.length) {
      let lineNum
      let content
      if (pendingFirst) {
        lineNum = pendingFirst.firstLineNum
        content = pendingFirst.firstLineContent
        pendingFirst = null
      } else {
        skipIgnorable()
        if (state.idx >= state.lines.length) break
        const line = state.lines[state.idx]
        if (isDocEnd(line) || isDocStart(line)) break
        const ind = indentOf(line, state.idx)
        if (ind < mapIndent) break
        if (ind > mapIndent) fail(state.idx, `unexpected indentation in mapping`)
        content = line.slice(ind)
        if (isSeqEntry(content)) break
        lineNum = state.idx
      }

      const colonIdx = findMappingColon(content, lineNum)
      if (colonIdx === -1) fail(lineNum, `expected mapping key: value`)
      const { key, quoted } = parseKey(content.slice(0, colonIdx), lineNum)
      if ((quoted || key !== '<<') && explicitKeys.has(key)) {
        fail(lineNum, `duplicate key ${JSON.stringify(key)}`)
      }
      const valText = content.slice(colonIdx + 1)
      const val = parseInlineValue(valText, mapIndent, lineNum, { allowSameIndentSeq: true, depth: depth + 1 })
      if (!quoted && key === '<<') {
        applyMerge(obj, explicitKeys, val, budget, depth, lineNum)
      } else {
        setOwn(obj, key, val)
        explicitKeys.add(key)
      }
    }
    return obj
  }

  function parseBlock(minIndent, depth = 0) {
    skipIgnorable()
    if (state.idx >= state.lines.length) return null
    const line = state.lines[state.idx]
    if (isDocEnd(line) || isDocStart(line)) return null
    const ind = indentOf(line, state.idx)
    if (ind < minIndent) return null
    checkDepth(depth, budget, state.idx)
    const content = line.slice(ind)
    if (isSeqEntry(content)) return parseBlockSequence(ind, depth)
    if (findMappingColon(content, state.idx) !== -1) return parseBlockMapping(ind, null, depth)
    return parseInlineValue(content, ind, state.idx, { depth })
  }

  skipIgnorable()
  if (state.idx < state.lines.length && isDocStart(state.lines[state.idx])) {
    state.idx++
    skipIgnorable()
  }
  if (state.idx >= state.lines.length || isDocEnd(state.lines[state.idx])) {
    return null
  }

  const root = parseBlock(0, 0)
  skipIgnorable()
  if (state.idx < state.lines.length && isDocEnd(state.lines[state.idx])) {
    state.idx++
    skipIgnorable()
  }
  if (state.idx < state.lines.length) {
    fail(state.idx, `unexpected content: ${JSON.stringify(state.lines[state.idx].trim())}`)
  }
  return root
}
