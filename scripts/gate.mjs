// The gate of a catalog: one organization variable, PUB_INSTALL, shared with
// the catalog alone (visibility "selected"). It admits publishers, nothing
// else: a JSON object of repository id to owner/repo,
//
//   {"<repository id>": "owner/repo", ...}
//
// and the repository that runs the release is admitted when its id is a key
// of it. That is the whole check. The value is for the people who read the
// variable: repositories are renamed and moved, the id stays, so the value
// decides nothing; a value that is not the caller's owner/repo is a notice.
// One repository is admitted once, whatever installers it publishes. The
// gate holds no installer names: an installer name belongs to one
// repository by the records of the catalog, the rule of the showcase
// (scripts/check.mjs, scripts/history.mjs), which publish runs too.
//
// The gate states intent and stops mistakes; it is not a boundary: anyone
// who can mint a token for the catalog writes past it.

export const VARIABLE = 'PUB_INSTALL'

// FORM is the form of the gate, for the messages.
export const FORM = '{"<repository id>": "owner/repo"}'

const ID = /^[1-9][0-9]*$/

// GUARD wraps a jq filter of an edit of the gate: it runs only on a value of
// the form, an object of id keys and string values, and fails otherwise, so
// an edit never makes a gate of both forms or writes over a broken one.
export const guarded = (filter) =>
  `if type=="object" and all(keys[]; test("^[1-9][0-9]*$")) and all(.[]; type=="string") then ${filter} else error("${VARIABLE} is not in the form {\\"<repository id>\\": \\"owner/repo\\"}") end`

// ADD and DEL are the jq programs of the admission and the removal, with
// $id and $r given by --arg.
export const ADD = guarded('. + {($id): $r}')
export const DEL = guarded('del(.[$id])')
const OWNER_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

// gateOf parses the value of the variable: { gate } or { error }. It fails
// closed: whatever is not the form is an error.
export function gateOf(value) {
  // the messages are fixed: a parser message, a key or a value of the gate
  // has no business in the log
  let gate
  try {
    gate = JSON.parse(value)
  } catch {
    return { error: `${VARIABLE} is not valid JSON; the gate is ${FORM}` }
  }
  if (!gate || typeof gate !== 'object' || Array.isArray(gate)) return { error: `${VARIABLE} is not a JSON object; the gate is ${FORM}` }
  if (Object.keys(gate).some((k) => !ID.test(k) || !Number.isSafeInteger(Number(k)))) return { error: `${VARIABLE}: a key is not a repository id; the gate is ${FORM}` }
  if (Object.values(gate).some((v) => typeof v !== 'string' || !OWNER_REPO.test(v))) return { error: `${VARIABLE}: a value is not an owner/repo string; the gate is ${FORM}` }
  return { gate }
}

// decide answers from the gate: { admitted, renamed }. renamed: the gate
// admits the id under another owner/repo than the caller's, which never
// refuses.
export function decide(gate, { repositoryId, repository }) {
  const key = String(repositoryId)
  if (!Object.hasOwn(gate, key)) return { admitted: false, renamed: false }
  return { admitted: true, renamed: String(gate[key]).toLowerCase() !== String(repository).toLowerCase() }
}

// orgOf is the organization of a catalog, owner of its variables.
const orgOf = (catalog) => catalog.split('/')[0]

// registration is the command that admits a repository: read the gate, add
// the pair of its id and owner/repo, write the value back, and read it again
// to see the id is there after the write. Every step must succeed before the
// next: an empty read never overwrites the gate. The read-back does not make
// two edits at once safe, GitHub has no conditional write: one owner edits
// the gate at a time. The value is written with PATCH, which keeps the
// repositories the variable is shared with. first creates the variable with
// the pair, shared with the catalog alone; POST refuses a variable that
// exists, so it never overwrites one. The same command updates the value of
// an id admitted under an old owner/repo.
export function registration({ catalog, repository, first = false }) {
  const org = orgOf(catalog)
  const id = `id="$(gh api repos/${repository} -q .id)"`
  const check = `gh variable get ${VARIABLE} --org ${org} | jq -e --arg id "$id" '.[$id] != null'`
  if (first) {
    return (
      `${id} && cid="$(gh api repos/${catalog} -q .id)" ` +
      `&& v="$(jq -cn --arg id "$id" --arg r ${repository} '{($id): $r}')" ` +
      `&& gh api -X POST orgs/${org}/actions/variables -f name=${VARIABLE} -f value="$v" -f visibility=selected -F "selected_repository_ids[]=$cid" ` +
      `&& ${check}`
    )
  }
  return (
    `${id} && v="$(gh variable get ${VARIABLE} --org ${org})" ` +
    `&& v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r ${repository} '${ADD}')" ` +
    `&& gh api -X PATCH orgs/${org}/actions/variables/${VARIABLE} -f value="$v" ` +
    `&& ${check}`
  )
}

// removal is the command that takes a repository out of the gate: every
// installer of the repository is refused after it, not one name.
export function removal({ catalog, repositoryId }) {
  const org = orgOf(catalog)
  return (
    `v="$(gh variable get ${VARIABLE} --org ${org})" ` +
    `&& v="$(printf '%s' "$v" | jq -ce --arg id ${repositoryId} '${DEL}')" ` +
    `&& gh api -X PATCH orgs/${org}/actions/variables/${VARIABLE} -f value="$v" ` +
    `&& gh variable get ${VARIABLE} --org ${org} | jq -e '.["${repositoryId}"] == null'`
  )
}

// sharing is the command that shares an existing variable with the catalog
// too, leaving the other repositories it is shared with as they are. GitHub
// answers 409 when the variable's visibility is not "selected": then its
// repository access is changed to selected repositories in the settings of
// the organization first.
export const sharing = (catalog) =>
  `gh api -X PUT orgs/${orgOf(catalog)}/actions/variables/${VARIABLE}/repositories/$(gh api repos/${catalog} -q .id)`

// admitted reads the organization variables shared with the catalog with its
// token (the App needs Variables: read) and decides: { status: admitted,
// notice?, command? } or { status: refused, reason }; the notice asks the
// owner to run the command. A failure to read them refuses
// too: the job is rerunnable, and nothing unchecked is written. Only the
// decision is logged, never the gate.
export async function admitted({ rest, catalog, repository, repositoryId }) {
  let found = null
  try {
    for (let page = 1; page <= 50 && found === null; page++) {
      const res = await rest('GET', `/repos/${catalog}/actions/organization-variables?per_page=30&page=${page}`)
      if (!res) {
        return {
          status: 'refused',
          reason: `${catalog}: the organization variables are not readable (404); the catalog must belong to an organization, with the App installed on it; then run the job again`,
        }
      }
      const vars = res.variables ?? []
      found = vars.find((v) => v.name === VARIABLE) ?? null
      if (!vars.length || page * 30 >= (res.total_count ?? 0)) break
    }
  } catch (err) {
    const status = Number(err?.status ?? 0)
    if (status === 401 || status === 403) {
      return {
        status: 'refused',
        reason: `${catalog}: the token cannot read the organization variables shared with it (${status}); grant the App the repository permission Variables: read and mint the token without permission-* inputs, or wait out a rate limit, then run the job again`,
      }
    }
    return { status: 'refused', reason: `${catalog}: the organization variables could not be read (${status || 'no response'}); run the job again` }
  }
  const org = orgOf(catalog)
  if (!found) {
    return {
      status: 'refused',
      reason: `${catalog} has no ${VARIABLE} shared with it, so it admits no publisher. If ${org} has ${VARIABLE}, its owner shares it with the catalog: ` +
        `${sharing(catalog)}. If it has none, the owner creates it with the first publisher: ` +
        `${registration({ catalog, repository, first: true })}. Then run the job again.`,
    }
  }
  const parsed = gateOf(found.value)
  if (parsed.error) return { status: 'refused', reason: `${catalog}: ${parsed.error}; the owner of ${org} fixes the variable` }
  const d = decide(parsed.gate, { repositoryId, repository })
  if (!d.admitted) {
    return {
      status: 'refused',
      reason: `${catalog} does not admit ${repository} (repository ${repositoryId}). The owner of ${org} admits it: ${registration({ catalog, repository })}. Then run the job again.`,
    }
  }
  // the value is never logged: only that it is not the caller's name
  if (d.renamed) {
    const command = registration({ catalog, repository })
    return {
      status: 'admitted',
      notice: `${VARIABLE} admits repository ${repositoryId} under another owner/repo than ${repository}; the value only names the repository for the reader, the owner of ${org} may update it: ${command}`,
      command,
    }
  }
  return { status: 'admitted' }
}
