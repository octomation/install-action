// The schema of an install record: what a catalog of installers knows about
// one installer, written as catalog/<name>/index.json next to the installer
// itself, dist/<name>. A publication rewrites both in one commit.
//
//   cue vet -c -d '#Record' schema/install.cue index.json
//
// install-action writes records and checks every record it writes against
// #Record before the commit. A catalog checks its records with a pinned copy
// of this file, the npm package octomation/install-action at its release
// tag: the action owns the contract, the catalog follows it.
//
// Every field is required (name!): a key the schema could derive, such as
// script or links.release, must still be in the file.
//
// What CUE cannot see, a catalog checks across its records and files: the
// directory is the record's name; the installer dist/<name> exists; one
// repository_id holds a name; a record published by the action is admitted
// by the catalog's PUB_INSTALL, the organization variable that maps a name
// to a repository id.
package install

import (
	"list"
	"strings"
	"time"
)

#Record: {
	schema!: 1
	// The name in the catalog: the installer is dist/<name>, the record
	// catalog/<name>/index.json.
	name!: #Name
	// The card of the project, from the description and the homepage of its
	// repository at the time of the record.
	project!: #Project
	// The repository the installer installs from, as it was named then.
	repository!: =~"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$" & !~"/\\.\\.?$"
	// Its GitHub id, which survives a transfer or a rename.
	repository_id!: int & >0
	// The release the installer was generated from: its latest by default.
	// The installer takes any other release tag of the repository whose
	// archives have the same names.
	tag!: #Tag
	// The commit of the release.
	sha!: =~"^[0-9a-f]{40}$"
	// When the release was published, in UTC to the second.
	published_at!: time.Format(time.RFC3339) & =~"^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$"
	// The platforms the release has an archive for, os/arch, sorted.
	platforms!: [...#Platform] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The commands the installer puts into the installation directory, sorted.
	binaries!: [...#Binary] & list.MinItems(1) & list.UniqueItems() & list.IsSorted(list.Ascending)
	// The installer, relative to the root of the catalog.
	script!: "dist/\(name)"
	links!: {
		// The GitHub release.
		release!: "https://github.com/\(repository)/releases/tag/\(tag)"
	}
	// Who wrote the record: "octomation/install-action@v0.3.0", or "manual"
	// for a record written by hand.
	publisher!: "manual" | =~"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+@v\\d+\\.\\d+\\.\\d+$"
}

#Project: {
	// One emoji, the start of the description of the repository.
	emoji!: (string & strings.MinRunes(1) & strings.MaxRunes(8) & !~"[\\x00-\\x7f\\p{L}\\p{N}\\p{Z}\\p{Cc}]") | null
	// What the project is: the rest of the description.
	about!: #Line | null
	// The homepage of the repository, when it has an https one.
	url!: #URL | null
}

#Tag: =~"^v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"

// kebab-case, and none of the paths a catalog keeps for itself
#Name: =~"^[a-z0-9]+(-[a-z0-9]+)*$" & strings.MaxRunes(64) & !="index" & !="vendor" & !="lookup" & !="404" & !="icons"

#Platform: =~"^[a-z0-9]+/[a-z0-9]+$"

#Binary: =~"^[A-Za-z0-9._+-]+$" & !="." & !=".."

// an https URL with no quotes, angle brackets, backslashes, spaces or
// controls; it may hold & ; $ ( ): escape it in HTML, and never put it
// unquoted on a shell line
#URL: =~"^https://[A-Za-z0-9._~:/?#@!$&()*+,;=%-]+$"

// One line of text, trimmed, with single spaces.
#Line: string & =~"^\\S" & =~"\\S$" & !~"[\\p{Cc}\\x{2028}\\x{2029}]" & !~"\\s{2}"
