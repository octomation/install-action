// The gate of a catalog: one organization variable, PUB_INSTALL, a JSON
// object of installer name to repository id, shared with the catalog alone
// (visibility "selected"). A name is admitted when it maps to the id of the
// repository that runs the release. A moved or renamed repository keeps its
// id and stays admitted. The form follows octomation/changelog-action and
// its PUB_CHANGELOG.
//
// The gate states intent and stops mistakes; it is not a boundary: anyone
// who can mint a token for the catalog writes past it.

export const VARIABLE = 'PUB_INSTALL'

// registryOf parses the value of the variable: { registry } or { error }.
export function registryOf(value) {
  // the messages are fixed: a parser message or a name from the registry
  // has no business in the log
  let registry
  try {
    registry = JSON.parse(value)
  } catch {
    return { error: `${VARIABLE} is not valid JSON` }
  }
  if (!registry || typeof registry !== 'object' || Array.isArray(registry)) return { error: `${VARIABLE} is not a JSON object of installer name to repository id` }
  if (Object.values(registry).some((id) => !Number.isSafeInteger(id) || id <= 0)) return { error: `${VARIABLE} holds a value that is not a repository id` }
  return { registry }
}

// decide answers from the registry: admitted, or refused with the reason.
export function decide(registry, { name, repositoryId }) {
  if (!Object.hasOwn(registry, name)) return { admitted: false, why: 'unknown' }
  if (registry[name] !== repositoryId) return { admitted: false, why: 'taken' }
  return { admitted: true }
}

// registration is the command that admits a name: read the registry, add
// the pair, write the value back, and read it again to see the pair is there
// after the write. Every step must succeed before the next: an empty read
// never overwrites the registry. The read-back does not make two edits at
// once safe, GitHub has no conditional write: one owner edits the registry
// at a time. The value is written with PATCH, which keeps
// the repositories the variable is shared with. first creates the variable
// with the pair, shared with the catalog alone; POST refuses a variable that
// exists, so it never overwrites one.
export function registration({ catalog, name, repository, first = false }) {
  const org = orgOf(catalog)
  const id = `id="$(gh api repos/${repository} -q .id)"`
  const check = `gh variable get ${VARIABLE} --org ${org} | jq -e --arg p ${name} --argjson id "$id" '.[$p] == $id'`
  if (first) {
    return (
      `${id} && cid="$(gh api repos/${catalog} -q .id)" ` +
      `&& v="$(jq -cn --arg p ${name} --argjson id "$id" '{($p): $id}')" ` +
      `&& gh api -X POST orgs/${org}/actions/variables -f name=${VARIABLE} -f value="$v" -f visibility=selected -F "selected_repository_ids[]=$cid" ` +
      `&& ${check}`
    )
  }
  return (
    `${id} && v="$(gh variable get ${VARIABLE} --org ${org})" ` +
    `&& v="$(printf '%s' "$v" | jq -ce --arg p ${name} --argjson id "$id" '. + {($p): $id}')" ` +
    `&& gh api -X PATCH orgs/${org}/actions/variables/${VARIABLE} -f value="$v" ` +
    `&& ${check}`
  )
}

// orgOf is the organization of a catalog, owner of its variables.
const orgOf = (catalog) => catalog.split('/')[0]

// sharing is the command that shares an existing variable with the catalog
// too, leaving the other repositories it is shared with as they are. GitHub
// answers 409 when the variable's visibility is not "selected": then its
// repository access is changed to selected repositories in the settings of
// the organization first.
export const sharing = (catalog) =>
  `gh api -X PUT orgs/${orgOf(catalog)}/actions/variables/${VARIABLE}/repositories/$(gh api repos/${catalog} -q .id)`

// admitted reads the organization variables shared with the catalog with its
// token (the App needs Variables: read) and decides: admitted or refused. A
// failure to read them refuses too: the job is rerunnable, and nothing
// unchecked is written. Only the decision is logged, never the registry.
export async function admitted({ rest, catalog, name, repository, repositoryId }) {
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
      reason: `${catalog} has no ${VARIABLE} shared with it, so it admits no installer. If ${org} has ${VARIABLE}, its owner shares it with the catalog: ` +
        `${sharing(catalog)}. If it has none, the owner creates it with the first installer: ` +
        `${registration({ catalog, name, repository, first: true })}. Then run the job again.`,
    }
  }
  const parsed = registryOf(found.value)
  if (parsed.error) return { status: 'refused', reason: `${catalog}: ${parsed.error}; the owner of ${org} fixes the variable` }
  const d = decide(parsed.registry, { name, repositoryId })
  // the registry goes to the check of the directory after the commit, never
  // to the log
  if (d.admitted) return { status: 'admitted', registry: parsed.registry }
  if (d.why === 'taken') {
    return { status: 'refused', reason: `${catalog} admits ${name} for another repository, not ${repository}; set the name input to another name, or the owner of ${org} moves the name` }
  }
  return {
    status: 'refused',
    reason: `${catalog} does not admit ${name} from ${repository}. The owner of ${org} admits it: ${registration({ catalog, name, repository })}. Then run the job again.`,
  }
}
