// The schema of an install record: what a catalog of installers knows about
// one installer. The action's own directory in a catalog, catalog/<name>/,
// holds exactly two files: index.json, the record, and install.sh, the
// installer. A publication writes both, and deletes anything else there, in
// one commit.
//
//   cue vet -c -d '#Record' schema/install.cue index.json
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
// directory is the record's name; it holds index.json and install.sh and
// nothing else; since is no later than tag; project.url parses as a URL
// with a host; install.sh agrees with its record; a record published by the
// action is admitted by the catalog's PUB_INSTALL, the organization
// variable that maps a name to a repository id.
package install

import (
	"list"
	"strings"
	"time"
)

#Record: {
	schema!: 1
	// The name in the catalog: the directory catalog/<name>/.
	name!: #Name
	// The card of the project, from the description and the homepage of its
	// repository at the time of the record.
	project!: #Project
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

#Project: {
	// The name of the project for people, when it differs from the catalog
	// name ("Tact Reminders" for reminders); null: the name is the title.
	// The action writes null today.
	title!: #Title | null
	// One emoji, the start of the description of the repository.
	emoji!: (string & strings.MinRunes(1) & strings.MaxRunes(8) & !~"[\\x00-\\x7f\\p{L}\\p{N}\\p{Z}\\p{Cc}]") | null
	// What the project is: the rest of the description.
	about!: #Line | null
	// The homepage of the repository, when it has an https one.
	url!: #URL | null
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
#URL: =~"^https://[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*(:[0-9]{1,5})?([/?#][A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?$"

#Title: #Line & strings.MaxRunes(64)

// One line of text, trimmed, with single spaces.
#Line: string & =~"^\\S" & =~"\\S$" & !~"[\\p{Cc}\\x{2028}\\x{2029}]" & !~"\\s{2}"
