// The schema of an install record, the card of an installer: what a
// catalog of installers knows about one installer. The action's own
// directory in a catalog, catalog/<name>/, holds index.json, the card,
// install.sh, the installer, and icon.svg when the card names it. A
// publication writes them, and deletes anything else there, in one commit.
//
//   cue vet -c -d '#Record' schema/core.cue schema/install.cue index.json
//
// One form: schema 1, the number of the card of every hub, the common core
// of core.cue narrowed to the profile published, with the fields of the
// channel and the card's own link. The shape grows within schema 1 by
// fields a reader of schema 1 may ignore; a number above 1 is a change of
// the shape every hub makes together. install-action v0.3.1 to v0.3.2
// wrote the same card as schema 2, which check refuses with the fix.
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
// directory is the record's project.name; it holds index.json, install.sh,
// icon.svg when the record names it, and nothing else; since is no later
// than tag; link is the one the rule of addresses gives for the name at
// the site of its own url, the same site for every card of the catalog;
// install.sh agrees with its record; a record published by the action is
// admitted by the catalog's PUB_INSTALL, the organization variable that
// maps a name to a repository id. The installer downloads from OWNER/REPO,
// compared with the record's repository: a name that differs is a warning
// only when GitHub confirms the old name is the repository of
// repository_id (a rename), else a refusal.
package install

import (
	"list"
	"strings"
)

#Tag: =~"^v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"

// kebab-case; which names a catalog can serve is the catalog's rule
#Name: =~"^[a-z0-9]+(-[a-z0-9]+)*$" & strings.MaxRunes(64)

#Platform: =~"^[a-z0-9]+/[a-z0-9]+$"

#Binary: =~"^[A-Za-z0-9._+-]+$" & !="." & !=".."

// The card of schema 1: the core of core.cue, published, with the fields
// of the channel and its link. Every field is the record's own; the
// catalog derives none.
#Record: {
	// #Core... embeds the core open to the fields below (cue v0.18:
	// an embedded definition stays closed without the ellipsis); the
	// record is closed all the same.
	#Core...
	schema!:  1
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

	// The card's own link, by the catalog's rule of addresses: what link
	// prints for the neighbours, the same url and commands.
	link!: #CardLink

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
// open list every hub shares (brew, curl, wget, go-install, go-get, claude,
// codex, skills, binary) and skips another silently; a catalog skips an id
// it does not show.
#Commands: [...#Command] & list.MinItems(1)
#Command: {
	id!:      #AxisValue
	command!: #Line & strings.MaxRunes(512)
}

#Slogan: #Line & strings.MaxRunes(48) & !~"(^|[^.])\\.$"

// The link of a card, the shape every hub shares: url, the page of the
// project in the catalog, and install, the ways to install the current
// version, each a whole command line. For this channel: the two ways of
// the installer, curl and wget, in this order; no life (an installer has no
// command to upgrade, remove, start or stop).
//
//   url      <catalog-url>/catalog/<name>/
//   install  curl -sSf <catalog-url>/<name> | sh -s -- -b ~/.local/bin
//            wget -qO- <catalog-url>/<name> | sh -s -- -b ~/.local/bin
#CardLink: {
	url!:     #URL
	install!: #CardWays
}

// The two ways of the installer, curl and wget: each one line that pipes
// the installer at its https address to sh, into ~/.local/bin, and nothing
// else, so that a reader of the schema alone may show it as it is. The card
// runs the current installer, <site>/<name>, for the latest release; the file
// of a version runs the installer of its layout, <site>/<name> or
// <site>/history/<name>/install.<layout>.sh, with its tag.
#WayOf: #Line & strings.MaxRunes(512) & =~"^(curl -sSf|wget -qO-) \(_site)/(\(_name)|history/\(_name)/install\\.[0-9a-f]{64}\\.sh) \\| sh -s -- -b ~/\\.local/bin( v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*))?$"
// the card's own: the current installer, no tag
#CardWays: [{id!: "curl", command!: #CardWay & =~"^curl -sSf "}, {id!: "wget", command!: #CardWay & =~"^wget -qO- "}]
#CardWay: #Line & strings.MaxRunes(512) & =~"^(curl -sSf|wget -qO-) \(_site)/\(_name) \\| sh -s -- -b ~/\\.local/bin$"
// a version's: with its tag
#VersionWays: [{id!: "curl", command!: #WayOf & =~"^curl -sSf .* v[0-9]+\\.[0-9]+\\.[0-9]+$"}, {id!: "wget", command!: #WayOf & =~"^wget -qO- .* v[0-9]+\\.[0-9]+\\.[0-9]+$"}]
_site: "https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?"
_name: "[a-z0-9]+(-[a-z0-9]+)*"


// The link install-action link prints for the other hubs: the card of the
// installer in this catalog, its commands, and the facts of the channel.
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
	// The page of the project in the catalog and the commands, the link of
	// the card (#CardLink).
	#CardLink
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
// the installer exists, has the layout and installs the tag, and install
// runs that installer at its address by the rule of addresses, at the
// site of the record's link.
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
	// The commands that install exactly this version: the installer of
	// its layout at its address, with the tag, in the ways of the card.
	//
	//   curl -sSf <catalog-url>/<name> | sh -s -- -b ~/.local/bin <tag>
	//   wget -qO- <catalog-url>/history/<name>/install.<layout>.sh | sh -s -- -b ~/.local/bin <tag>
	install!: #VersionWays
}
