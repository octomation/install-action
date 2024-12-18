// The icon of the core of a record:
// docs/public/icon.svg at the tag is fit or not. Fit only when all holds: at
// most 65 536 bytes; valid UTF-8 (a byte order mark allowed) and an XML
// declaration names no other encoding; well-formed XML 1.0 whose declaration,
// if any, names version 1.0 and whose every namespace prefix is declared
// (xml by definition); the local name of the root is svg; no document type
// declaration and no processing instruction but the XML declaration; no
// script or foreignObject element; no attribute named on...; href, xlink:href
// and src start with #; no attributeName of href or ...:href; in every
// attribute value and the text of style elements every url( goes on to #, no
// @import, no image-set(; no backslash in style text and in attributes
// without a prefix.
//
// The verdict comes from a parse, not a search: a minimal strict parser of
// XML 1.0 written for exactly this rule, no namespace processing (prefixes
// are checked on a stack of declarations). Anything it cannot parse is unfit.

const MAX_BYTES = 65536

const asciiLower = (text) => text.replace(/[A-Z]/g, (ch) => ch.toLowerCase())

// Name of XML 1.0, fifth edition.
const NAME_START = ':A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF' +
  '\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}'
const NAME_CHAR = `${NAME_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040`
const RE_NAME = new RegExp(`[${NAME_START}][${NAME_CHAR}]*`, 'uy')
// Char of XML 1.0: a document with anything else is not XML.
const RE_NOT_CHAR = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/u
const isChar = (n) => n === 0x9 || n === 0xa || n === 0xd || (n >= 0x20 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff)
// S after the end-of-line handling: \r is gone by then.
const RE_S = /[ \t\n]+/y
const SPACE = '[ \\t\\n]'
const quoted = (body) => `(?:"(${body})"|'(${body})')`
// XMLDecl ::= '<?xml' VersionInfo EncodingDecl? SDDecl? S? '?>'
const RE_DECL = new RegExp(
  `^<\\?xml${SPACE}+version${SPACE}*=${SPACE}*${quoted('[^"\'<>]*')}` +
  `(?:${SPACE}+encoding${SPACE}*=${SPACE}*${quoted('[A-Za-z][A-Za-z0-9._-]*')})?` +
  `(?:${SPACE}+standalone${SPACE}*=${SPACE}*${quoted('yes|no')})?${SPACE}*\\?>`,
)
const PREDEFINED = { lt: '<', gt: '>', amp: '&', apos: "'", quot: '"' }
const RE_REFERENCE = /&(?:#([0-9]+)|#x([0-9a-fA-F]+)|([^;&<\s]*));/y
const RE_CSS_URL = /url\((?! *["']? *#)/

class Unfit extends Error {
  constructor(code, detail) {
    super(detail === undefined ? code : `${code}: ${detail}`)
    this.code = code
    this.detail = detail
  }
}

// The reason a value of an attribute or the text of a style element is
// unfit, or null. backslash: `\` is unfit, in style text and in the values of
// attributes without a namespace prefix.
function cssProblem(text, backslash) {
  if (backslash && text.includes('\\')) return 'backslash'
  const low = asciiLower(text)
  if (low.includes('@import')) return 'css-import'
  if (low.includes('image-set(')) return 'image-set'
  if (RE_CSS_URL.test(low)) return 'external-reference'
  return null
}

const local = (name) => asciiLower(name.slice(name.lastIndexOf(':') + 1))

class Parser {
  constructor(text) {
    this.text = text
    this.pos = 0
    this.root = false
    this.prefixes = [new Set(['xml', 'xmlns'])]
    this.names = []
    this.style = 0
    this.styleText = ''
  }

  fail(why) {
    throw new Unfit('not-xml', why)
  }

  at(literal) {
    return this.text.startsWith(literal, this.pos)
  }

  sticky(re) {
    re.lastIndex = this.pos
    const match = re.exec(this.text)
    if (match) this.pos = re.lastIndex
    return match
  }

  space() {
    return this.sticky(RE_S) !== null
  }

  name() {
    const match = this.sticky(RE_NAME)
    if (!match) this.fail(`a name expected at ${this.pos}`)
    return match[0]
  }

  // A reference in content or in an attribute value, at `&`.
  reference() {
    const match = this.sticky(RE_REFERENCE)
    if (!match) this.fail(`a bad reference at ${this.pos}`)
    if (match[3] !== undefined) {
      if (Object.hasOwn(PREDEFINED, match[3])) return PREDEFINED[match[3]]
      this.fail(`an undefined entity ${match[3]}`)
    }
    const n = match[1] !== undefined ? Number(match[1]) : parseInt(match[2], 16)
    if (!isChar(n)) this.fail(`a reference to a character that is not a Char: ${match[0]}`)
    return String.fromCodePoint(n)
  }

  comment() {
    const end = this.text.indexOf('--', this.pos + 4)
    if (end < 0 || this.text[end + 2] !== '>') this.fail('a bad comment')
    this.pos = end + 3
  }

  // Misc*: comments and white space. A processing instruction or a document
  // type declaration is unfit by itself.
  misc() {
    for (;;) {
      if (this.space()) continue
      if (this.at('<!--')) this.comment()
      else if (this.at('<?')) throw new Unfit('processing-instruction')
      else if (this.at('<!DOCTYPE')) throw new Unfit('doctype')
      else return
    }
  }

  parse() {
    const decl = RE_DECL.exec(this.text)
    if (decl) {
      const version = decl[1] ?? decl[2]
      if (version !== '1.0') throw new Unfit('xml-version', version)
      const encoding = decl[3] ?? decl[4]
      if (encoding !== undefined && asciiLower(encoding) !== 'utf-8') throw new Unfit('not-utf-8', `encoding ${encoding}`)
      this.pos = decl[0].length
    } else if (/^<\?xml[ \t\n?]/.test(this.text)) {
      this.fail('a bad XML declaration')
    }
    this.misc()
    if (!this.at('<') || this.at('<!')) this.fail('no root element')
    this.element()
    this.misc()
    if (this.pos !== this.text.length) this.fail(`content after the root element at ${this.pos}`)
  }

  // The root element and everything in it, without recursion.
  element() {
    this.startTag()
    while (this.names.length) {
      if (this.pos >= this.text.length) this.fail('the document ends inside an element')
      if (this.at('</')) {
        this.pos += 2
        const name = this.name()
        this.space()
        if (!this.at('>')) this.fail('a bad end tag')
        this.pos++
        if (name !== this.names[this.names.length - 1]) this.fail(`the end tag ${name} does not match`)
        this.end()
      } else if (this.at('<!--')) {
        this.comment()
      } else if (this.at('<![CDATA[')) {
        const end = this.text.indexOf(']]>', this.pos + 9)
        if (end < 0) this.fail('an unclosed CDATA section')
        this.characters(this.text.slice(this.pos + 9, end))
        this.pos = end + 3
      } else if (this.at('<?')) {
        throw new Unfit('processing-instruction')
      } else if (this.at('<!')) {
        this.fail('a declaration inside an element')
      } else if (this.at('<')) {
        this.startTag()
      } else if (this.at('&')) {
        this.characters(this.reference())
      } else {
        let end = this.text.length
        for (const stop of ['<', '&']) {
          const i = this.text.indexOf(stop, this.pos)
          if (i >= 0 && i < end) end = i
        }
        const data = this.text.slice(this.pos, end)
        if (data.includes(']]>')) this.fail(']]> in character data')
        this.characters(data)
        this.pos = end
      }
    }
  }

  startTag() {
    this.pos++ // <
    const name = this.name()
    const attributes = new Map()
    for (;;) {
      const spaced = this.space()
      if (this.at('/>') || this.at('>')) break
      if (!spaced) this.fail(`white space expected before an attribute at ${this.pos}`)
      const attribute = this.name()
      this.space()
      if (!this.at('=')) this.fail('= expected')
      this.pos++
      this.space()
      if (attributes.has(attribute)) this.fail(`a duplicate attribute ${attribute}`)
      attributes.set(attribute, this.attributeValue())
    }
    const empty = this.at('/>')
    this.pos += empty ? 2 : 1
    this.start(name, attributes)
    if (empty) this.end()
  }

  // A quoted value, normalized as for CDATA attributes: each literal white
  // space character becomes a space; references are expanded.
  attributeValue() {
    const quote = this.text[this.pos]
    if (quote !== '"' && quote !== "'") this.fail('a quoted value expected')
    this.pos++
    let value = ''
    for (;;) {
      const ch = this.text[this.pos]
      if (ch === undefined) this.fail('an unclosed attribute value')
      if (ch === quote) {
        this.pos++
        return value
      }
      if (ch === '<') this.fail('< in an attribute value')
      if (ch === '&') {
        value += this.reference()
        continue
      }
      value += ch === '\t' || ch === '\n' ? ' ' : ch
      this.pos++
    }
  }

  start(name, attributes) {
    const declared = new Set(this.prefixes[this.prefixes.length - 1])
    for (const attribute of attributes.keys()) if (attribute.startsWith('xmlns:')) declared.add(attribute.slice(6))
    this.prefixes.push(declared)
    this.names.push(name)
    for (const qualified of [name, ...attributes.keys()]) {
      const colon = qualified.indexOf(':')
      if (colon >= 0 && !declared.has(qualified.slice(0, colon))) throw new Unfit('undeclared-prefix', qualified.slice(0, colon))
    }
    const element = local(name)
    if (!this.root) {
      this.root = true
      if (element !== 'svg') throw new Unfit('root-not-svg', element)
    }
    if (element === 'script' || element === 'foreignobject') throw new Unfit('forbidden-element', element)
    for (const [attribute, value] of attributes) {
      const attr = local(attribute)
      if (attr.startsWith('on')) throw new Unfit('event-attribute', attr)
      if ((attr === 'href' || attr === 'src') && !value.startsWith('#')) throw new Unfit('external-reference', attr)
      // The value of attributeName is compared as it is, case-sensitive.
      if (attr === 'attributename' && (value === 'href' || value.endsWith(':href'))) throw new Unfit('animated-href', value)
      // `\` is allowed in an attribute with a prefix (inkscape:export-filename).
      const problem = cssProblem(value, !attribute.includes(':'))
      if (problem !== null) throw new Unfit(problem, `attribute ${attr}`)
    }
    if (element === 'style') this.style++
  }

  end() {
    this.prefixes.pop()
    const name = this.names.pop()
    if (local(name) === 'style') {
      this.style--
      if (this.style === 0) {
        const problem = cssProblem(this.styleText, true)
        this.styleText = ''
        if (problem !== null) throw new Unfit(problem, 'style element')
      }
    }
  }

  characters(text) {
    if (this.style) this.styleText += text
  }
}

// { code, detail } of the first reason the bytes of icon.svg are unfit, or null.
export function iconProblem(data) {
  if (data.length > MAX_BYTES) return { code: 'too-large', detail: `${data.length} bytes` }
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data) // drops one byte order mark
  } catch {
    return { code: 'not-utf-8', detail: 'bytes' }
  }
  text = text.replace(/\r\n?/g, '\n')
  try {
    if (RE_NOT_CHAR.test(text)) throw new Unfit('not-xml', 'a character that is not a Char')
    new Parser(text).parse()
  } catch (error) {
    if (error instanceof Unfit) return { code: error.code, detail: error.detail }
    throw error
  }
  return null
}

// The bytes of docs/public/icon.svg or null → { icon, diagnostics }.
export function icon(data) {
  if (data === null || data === undefined) return { icon: null, diagnostics: [{ field: 'icon', class: 'warning', code: 'no-file' }] }
  const problem = iconProblem(data)
  if (problem === null) return { icon: 'icon.svg', diagnostics: [] }
  const item = { field: 'icon', class: 'form-error', code: problem.code }
  if (problem.detail !== undefined) item.detail = problem.detail
  return { icon: null, diagnostics: [item] }
}
