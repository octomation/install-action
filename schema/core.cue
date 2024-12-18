// The common core of a record, version 1: the fields every channel of the
// hub writes with the same names, types and meaning, so that the records
// of one project in four catalogs agree. Written from the common
// specification of the OctoLab hubs, not imported: each action defines the
// core in a file of its own and no channel includes another's. install narrows it in #RecordV2 of
// install.cue: one profile, published, and icon as its only picture.
//
//   cue vet -c -d '#Core' schema/core.cue core-only.json
//
// #Core is closed: it checks a record without the fields of a channel. A
// record of install is checked with #RecordV2 or #Record of install.cue.
//
// Every key is required (name!): a value the action could not read is
// null, never missing. What the action derives, and from where, is in
// docs/content/hubs.md (https://install-action.octolab.org/hubs/); CUE
// checks the shape and the rules between fields that one record shows.
package install

import (
	"encoding/hex"
	"strings"
	"time"
)

#Core: {
	// The number of the channel's record schema.
	schema!: int & >0
	// published: written by publish in the publisher's workflow;
	// derived: written by describe in the hub for an entity without a
	// record of the new contract.
	profile!: "published" | "derived"
	// The GitHub id of the repository: who the record is about, through
	// renames and transfers.
	repository_id!: int & >0
	// The current name of the repository.
	repository!: #Repository
	// The tag of the release, as git has it; its form is the channel's.
	tag!: =~"^[^\\s]+$" | null
	// The commit the tag points to, after an annotated tag is dereferenced.
	sha!: =~"^[0-9a-f]{40}$" | null
	// published_at of the GitHub release of the tag, in UTC to the second.
	published_at!: #Time | null
	// The slogan of the release: its name "<tag> — <Slogan>." less the tag
	// and the final period; at most 48 characters.
	slogan!: #Line & strings.MaxRunes(48) & !~"(^|[^.])\\.$" | null
	links!: {
		// https://github.com/<repository>/releases/tag/<tag>
		release!: #URL | null
	}
	// The action and its version that wrote the record.
	publisher!: =~"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+@v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"
	project!:   #Project

	// The tag goes into the URL percent-encoded: every byte of its UTF-8
	// but A-Z a-z 0-9 . _ ~ - / is %XX, upper case.
	if tag != null && links.release != null {
		links: release!: "https://github.com/\(repository)/releases/tag/\((#Escape & {in: tag}).out)"
	}

	// The states of the release fields: a tag with a GitHub release, a tag
	// without one (published_at, links.release and slogan null), no version
	// (all five null; derived only).
	if tag == null {
		sha!:          null
		published_at!: null
		slogan!:       null
		links: release!: null
	}
	if tag != null {
		sha!: string
	}
	if published_at == null {
		slogan!: null
		links: release!: null
	}
	if published_at != null {
		links: release!: string
	}
	if profile == "published" {
		tag!: string
	}
}

#Project: {
	// The name in the hub; its form is the channel's.
	name!: string & !=""
	// The heading of README.md, cleaned; null for a generic heading.
	title!: #Line | null
	// The description of the repository less its leading emoji.
	about!: #Line | null
	// The first paragraph of prose of README.md under its heading.
	description!: #Line & strings.MaxRunes(400) | null
	// The emoji the description of the repository starts with.
	emoji!: #Emoji | null
	// The homepage of the repository, when it is an https URL.
	url!: #URL | null
	// The axes, from the topics kind--*, theme--*, family--*, status--*:
	// null when the topics declare the axis with an error.
	kind!:   #Kind | null
	theme!:  #Theme | null
	family!: #Family | null
	status!: #Status | null
	// The flags of the repository.
	archived!: bool
	fork!:     bool
	// The repository a fork was made from.
	upstream!: #Repository | null
	// license.spdx_id, null for none and for NOASSERTION.
	license!: (#Line & !="NOASSERTION") | null

	if fork == false {
		upstream!: null
	}
}

// Axis values are open: any value of this form. The dictionaries of the
// values in use are information only (docs/content/hubs.md).
#AxisValue: =~"^[a-z0-9]+(-[a-z0-9]+)*$"
#Kind:      #AxisValue
#Theme:     #AxisValue
#Family:    #AxisValue
// An archived project is declared by the Archived flag, never by status.
#Status: #AxisValue & !="archived"

#Escape: {
	in: string
	out: strings.Join([for c in strings.Split(in, "") {
		if c =~ "^[A-Za-z0-9._~/-]$" {c}
		if c !~ "^[A-Za-z0-9._~/-]$" {
			strings.Join([for i, h in strings.Split(strings.ToUpper(hex.Encode(c)), "") {
				if mod(i, 2) == 0 {"%" + h}
				if mod(i, 2) == 1 {h}
			}], "")
		}
	}], "")
}

#Repository: =~"^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$"

#Time: time.Format(time.RFC3339) & =~"^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$"

// https, a host, an optional port, a path of plain characters: no quotes,
// angle brackets, backslashes, spaces or user data.
#URL: =~"^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]+)?([/?#][A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?$"

// A line: not empty, no white space at its edges, no two spaces in a row,
// no white space but U+0020 and no controls. White space is Unicode
// White_Space; Cc covers U+0009–U+000D and U+0085.
#Line: string & !="" & !~"^ " & !~" $" & !~"  " & !~"[\\p{Cc}\\x{00A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}]"

// One token of 1 to 8 code points, none ASCII, a letter, a number, a
// separator or a control.
#Emoji: string & strings.MinRunes(1) & strings.MaxRunes(8) & !~"[\\x00-\\x7f\\p{L}\\p{N}\\p{Z}\\p{Cc}]"
