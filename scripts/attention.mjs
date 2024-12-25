// The notes of a run for its owner. A note that asks the owner or a
// maintainer to do something is a warning: a ::warning title=<topic>::
// annotation on the run page, and a bullet of the block "Needs attention"
// at the top of the job summary. A note that only informs is a ::notice::
// annotation and stays out of the block.

// TITLE is the topic of a warning that names none: the action's short name.
// A warning of the gate names its variable.
export const TITLE = 'install-action'

// escapeData keeps a message on one workflow command line.
export const escapeData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

// escapeProperty escapes a property of a workflow command, such as title=:
// a colon ends the properties and a comma separates them.
export const escapeProperty = (s) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C')

// annotation is the workflow command of a note: annotation('warning', m,
// 'PUB_X') is ::warning title=PUB_X::m, annotation('notice', m) ::notice::m.
export const annotation = (kind, message, title) => `::${kind}${title ? ` title=${escapeProperty(title)}` : ''}::${escapeData(message)}`

// text is a message as Markdown text on one line.
const text = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/[\\`*[\]<>]/g, '\\$&')

// codeSpan is a command as a code span that no backtick of it closes.
const codeSpan = (s) => {
  const line = String(s).replace(/[\r\n]+/g, ' ')
  const fence = '`'.repeat(Math.max(0, ...(line.match(/`+/g) || []).map((r) => r.length)) + 1)
  const pad = line.startsWith('`') || line.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${line}${pad}${fence}`
}

// bullet is one warning of the block: its topic, the message, and the
// command it asks for as a code span.
const bullet = ({ title, message, command }) => {
  const at = command ? message.indexOf(command) : -1
  const body = !command ? text(message) : at < 0 ? `${text(message)} ${codeSpan(command)}` : `${text(message.slice(0, at))}${codeSpan(command)}${text(message.slice(at + command.length))}`
  return `- **${text(title)}**: ${body}`
}

// attentionBlock is the block "Needs attention" of the job summary, one
// bullet per warning; empty without warnings.
export const attentionBlock = (warnings) => (warnings.length ? `### Needs attention\n\n${warnings.map(bullet).join('\n')}\n\n` : '')

// collector keeps the warnings of a run. warn(message, { title, command })
// logs one as an annotation, under the title of the action when it names no
// topic, or hands it to the warn of the caller; take() returns the block of
// the warnings not taken yet, so that each is written once.
export function collector({ title, log = console.log, warn } = {}) {
  const warnings = []
  return {
    warn(message, o = {}) {
      const w = { title: o.title || title, message: String(message), ...(o.command ? { command: o.command } : {}) }
      warnings.push(w)
      if (warn) warn(message, o)
      else log(annotation('warning', w.message, w.title))
    },
    take: () => attentionBlock(warnings.splice(0)),
  }
}
