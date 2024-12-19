// The schema of an install record: what a catalog of installers knows about
// one installer. The action's own directory in a catalog, catalog/<name>/,
// holds index.json, the record, install.sh, the installer, and, from schema
// 2, icon.svg when the record names it. A publication writes them, and
// deletes anything else there, in one commit.
//
//   cue vet -c -d '#Record' schema/core.cue schema/install.cue index.json
//
// Two forms are read. schema: 1, #RecordV1, is the record of v0.1.0 to
// v0.3.0, released and never changed: a catalog keeps reading it. schema: 2,
// #RecordV2, is the common core of core.cue, narrowed to the profile
// published, with the fields of the channel. publish writes schema 2 only.
//
// install-action writes records and checks every record it writes against
// #Record before the commit. A catalog checks its records with a pinned copy
// of this file, the npm package octomation/install-action at its release
// tag, and with the command the package ships, install-action check: the
// action owns the contract, the catalog follows it.
//
// Every field is required (name!): a key the schema could derive, such as
// script or links.release, must still be in the file.
//
// What CUE cannot see, install-action check sees across the files: the
// directory is the record's name (name in schema 1, project.name in schema
// 2); it holds index.json, install.sh, icon.svg when the record names it,
// and nothing else; since is no later than tag; project.url parses as a URL
// with a host; install.sh agrees with its record; a record published by the
// action is admitted by the catalog's PUB_INSTALL, the organization
// variable that maps a name to a repository id. In schema 2 the installer
// downloads from OWNER/REPO, compared with the record's repository: a name
// that differs is a warning only when GitHub confirms the old name is the
// repository of repository_id (a rename), else a refusal.
package install

import (
	"list"
	"strings"
	"time"
)

#Record: #RecordV1 | #RecordV2

// The record of v0.1.0 to v0.3.0.
#RecordV1: {
	schema!: 1
	// The name in the catalog: the directory catalog/<name>/.
	name!: #Name
	// The card of the project, from the description and the homepage of its
	// repository at the time of the record, as repository is named then; a
	// publication of schema 2 replaces the record.
	project!: #ProjectV1
	// The repository the installer installs from, as it was named then.
	repository!: =~"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$" & !~"/\\.\\.?$"
	// Its GitHub id, which survives a transfer or a rename.
	repository_id!: int & >0
	// The release the installer was generated from: its latest by default.
	tag!: #Tag
	// The oldest release the installer is said to install, never later than
	// tag. From since to tag the project keeps one layout; the action saw
	// the releases it published, the rest is the project's word. The
	// installer answers an older tag with where the older releases are.
	since!: #Tag
	// The commit of the release.
	sha!: =~"^[0-9a-f]{40}$"
	// When the release was published, in UTC to the second.
	published_at!: time.Format(time.RFC3339) & =~"^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$"
	// The platforms the release has an archive for, os/arch, sorted.
	platforms!: [...#Platform] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The commands the installer puts into the installation directory, sorted.
	binaries!: [...#Binary] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The algorithm the installer verifies every download with.
	checksum!: "sha256" | "sha512"
	// The layout of the release: the sha256 of its installation model with
	// the version taken out, in canonical JSON. Two releases of one layout
	// are installed by one installer.
	layout!: =~"^[0-9a-f]{64}$"
	// The installer, next to the record: catalog/<name>/install.sh. The
	// catalog decides where it serves it.
	script!: "install.sh"
	links!: {
		// The GitHub release.
		release!: "https://github.com/\(repository)/releases/tag/\(tag)"
	}
	// Who wrote the record: "octomation/install-action@v0.3.0", or "manual"
	// for a record written by hand.
	publisher!: "manual" | =~"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+@v\\d+\\.\\d+\\.\\d+$"
}

#ProjectV1: {
	// The name of the project for people, when it differs from the catalog
	// name ("Tact Reminders" for reminders); null: the name is the title.
	// The action writes null today.
	title!: #Title | null
	// One emoji, the start of the description of the repository.
	emoji!: (string & strings.MinRunes(1) & strings.MaxRunes(8) & !~"[\\x00-\\x7f\\p{L}\\p{N}\\p{Z}\\p{Cc}]") | null
	// What the project is: the rest of the description.
	about!: #LineV1 | null
	// The homepage of the repository, when it has an https one.
	url!: #URLV1 | null
}

#Tag: =~"^v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"

// kebab-case; which names a catalog can serve is the catalog's rule
#Name: =~"^[a-z0-9]+(-[a-z0-9]+)*$" & strings.MaxRunes(64)

#Platform: =~"^[a-z0-9]+/[a-z0-9]+$"

#Binary: =~"^[A-Za-z0-9._+-]+$" & !="." & !=".."

// an https URL: a host of plain labels and an optional port, then a path,
// a query or a fragment with no quotes, angle brackets, backslashes, spaces
// or controls; it may hold & ; $ ( ): escape it in HTML, and never put it
// unquoted on a shell line
#URLV1: =~"^https://[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*(:[0-9]{1,5})?([/?#][A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?$"

#Title: #LineV1 & strings.MaxRunes(64)

// One line of text, trimmed, with single spaces.
#LineV1: string & =~"^\\S" & =~"\\S$" & !~"[\\p{Cc}\\x{2028}\\x{2029}]" & !~"\\s{2}"

// The record of schema 2: the core of core.cue, published, with the fields
// of the channel. Every field is the record's own; the catalog derives none.
#RecordV2: {
	// #Core... embeds the core open to the fields below (cue v0.18:
	// an embedded definition stays closed without the ellipsis); the
	// record is closed all the same.
	#Core...
	schema!:  2
	profile!: "published"
	tag!:     #Tag
	// The installer downloads assets of the GitHub release: a record
	// without one is not written.
	published_at!: #Time
	links!: release!: #URL
	project!: name!:  #Name
	// The icon of the project, docs/public/icon.svg at the tag, copied next
	// to the record when it passes; null when there is none or it fails.
	// install carries no thumb.
	icon!: "icon.svg" | null
	// The oldest release the installer is said to install, never later than
	// tag: the input since, or the record's own while the layout holds.
	since!: #Tag
	// The platforms the release has an archive for, os/arch, sorted.
	platforms!: [...#Platform] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The commands the installer puts into the installation directory, sorted.
	binaries!: [...#Binary] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The algorithm the installer verifies every download with.
	checksum!: "sha256" | "sha512"
	// The layout of the release: the sha256 of its installation model with
	// the version taken out, in canonical JSON.
	layout!: =~"^[0-9a-f]{64}$"
	// The installer, next to the record.
	script!: "install.sh"
	// The command that prints the installed version, the input
	// version-command: one of binaries, then plain arguments. publish runs
	// it on the release archive for the runner's platform; null: the
	// catalog shows command -v <first binary>.
	version_command!: (=~"^[A-Za-z0-9._+-]+( [A-Za-z0-9._+=:/@-]+)*$" & strings.MaxRunes(128)) | null
	if version_command != null {
		// the command is one of binaries
		_command: list.Contains(binaries, strings.Split(version_command, " ")[0]) & true
	}

	// One line the catalog shows by the command, the input notice.
	notice!: #Line & strings.MaxRunes(200) | null

	// What the publisher passed about the project in the neighbouring hubs
	// at the time of the publication, the input links cut down to the
	// neighbours and fields this catalog declares. Absent when there is
	// nothing: no neighbour is not an error.
	neighbors?: #Neighbors
}

// The neighbours a catalog of installers shows, and the fields it takes
// from each. A link is thin: an https url, the commands, a few facts;
// publish drops an unknown field and a command of an unknown id silently,
// a bad command or a bad fact alone and a link without a good url whole,
// with a warning.
#Neighbors: {
	// The Homebrew tap: the card, the command brew, the name of the
	// package, whether it is a service.
	brew?: {
		url!:     #URL
		install?: #Commands
		name?:    #Line & strings.MaxRunes(128)
		service?: bool
	}
	// The hub of agent skills: the card.
	skills?: {
		url!: #URL
	}
	// The Go modules: the card and the commands go install or go get.
	vanity?: {
		url!:     #URL
		install?: #Commands
	}
	// The changelog: the note of this release and its slogan.
	changelog?: {
		url!:    #URL
		slogan?: #Slogan
	}
}

// The commands to install, the main one first. publish keeps the ids of the
// open list every hub shares (brew, curl, go-install, go-get, claude,
// codex, skills, binary) and skips another silently; a catalog skips an id
// it does not show.
#Commands: [...#Command] & list.MinItems(1)
#Command: {
	id!:      #AxisValue
	command!: #Line & strings.MaxRunes(512)
}

#Slogan: #Line & strings.MaxRunes(48) & !~"(^|[^.])\\.$"

// The link install-action link prints for the other hubs: the card of the
// installer in this catalog, its command, and the facts of the channel.
// No link is no output at all.
#Link: {
	#LinkCore...
	// Only the input since: the helper reads no hub.
	since?: #Tag
}

// What install-action link --hub prints: the links of every record of a
// hub, by repository_id, each with its repository and the since of its
// record.
#HubLinks: [=~"^[1-9][0-9]*$"]: {
	#LinkCore...
	repository!: #Repository
	since!:      #Tag
}

#LinkCore: {
	// The page of the project in the catalog, by the catalog's rule of
	// addresses: <catalog-url>/catalog/<name>/.
	url!: #URL
	// curl -sSf <catalog-url>/<name> | sh -s -- -b ~/.local/bin
	install!: [{id!: "curl", command!: #Line}]
	// The platforms of the release, os/arch, sorted.
	platforms!: [...#Platform] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
}

// The file of one version in the history of the hub,
// history/<name>/<tag>.json: which release of the installer the hub had,
// on which platforms, and which installer installs it.
//
//   cue vet -c -d '#Version' schema/core.cue schema/install.cue history/*/*.json
//
// What CUE cannot see, install-action check sees across the files: the
// directory is the name of a record, the file is the tag, repository_id is
// the record's, the file of the tag of the record agrees with the record,
// and the installer exists, has the layout and installs the tag.
#Version: {
	// The number of the schema of the file.
	schema!: 1
	// Whose release; the record's.
	repository_id!: int & >0
	tag!:           #Tag
	// The commit of the tag; another sha for the same tag is a refusal.
	sha!: =~"^[0-9a-f]{40}$"
	// The installer downloads assets of the GitHub release: a version
	// without one is not written.
	published_at!: #Time
	// When the version came into this hub; absent when nobody knows.
	listed_at?: #Time
	slogan!:    #Slogan | null
	links!: {
		release!: #URL
	}
	// The note of the changelog the publication passed, when it did.
	notes?: {
		url!:    #URL
		slogan?: #Slogan
	}
	// published: written by publish of this tag; derived: written by the
	// initial filling of the history after a check of the installer.
	profile!: "published" | "derived"
	// The action and its version that wrote the file.
	publisher!: =~"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+@v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"
	// The platforms of the version, os/arch, sorted.
	platforms!: [...#Platform] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The layout of the version, as in the record.
	layout!: =~"^[0-9a-f]{64}$"
	// The installer of the layout, from the root of the hub: the current
	// one, catalog/<name>/install.sh, or the saved installer of an earlier
	// layout, history/<name>/install.<layout>.sh.
	installer!: =~"^catalog/[a-z0-9]+(-[a-z0-9]+)*/install\\.sh$" | =~"^history/[a-z0-9]+(-[a-z0-9]+)*/install\\.[0-9a-f]{64}\\.sh$"
}
