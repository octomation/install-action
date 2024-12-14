#!/usr/bin/env bash
# Proves the installer on a release that is already published, without
# touching the machine it runs on:
#
#   tests/proof.sh OWNER/REPO TAG [WORKDIR]
#
# 1. clones OWNER/REPO at TAG into WORKDIR (a new temporary directory by
#    default) and runs GoReleaser there, publishing nothing, with HOME, the
#    Go caches and TMPDIR inside WORKDIR and no GitHub token;
# 2. renders the installer from the run's config.yaml, checked against its
#    metadata.json and artifacts.json, and checks that every file it downloads is an asset of the release;
# 3. runs the installer against github.com with a scrubbed environment, into
#    WORKDIR/host/bin, and, with docker running, in throwaway containers
#    (PROOF_IMAGES, debian and alpine by default, PROOF_PLATFORMS);
# 4. compares each installed binary with the one in the official archive
#    of the release, byte for byte, and prints a report.
#
# Needs git, go, goreleaser, node, curl, tar; docker is optional.
set -euo pipefail

repo=${1:?usage: tests/proof.sh OWNER/REPO TAG [WORKDIR]}
tag=${2:?usage: tests/proof.sh OWNER/REPO TAG [WORKDIR]}
work=${3:-$(mktemp -d "${TMPDIR:-/tmp}/install-action-proof.XXXXXX")}
root=$(cd "$(dirname "$0")/.." && pwd)
name=${repo#*/}
images=${PROOF_IMAGES:-debian:stable-slim alpine:latest}
platforms=${PROOF_PLATFORMS:-linux/amd64 linux/arm64}

mkdir -p "$work"/{home,tmp,gocache,gomod}
work=$(cd "$work" && pwd)
report="$work/report.md"
say() { printf '%s\n' "$*" | tee -a "$report"; }
: >"$report"

# a scrubbed environment: nothing of the user's but PATH
iso=(env -i "PATH=$PATH" "HOME=$work/home" "TMPDIR=$work/tmp" "GOCACHE=$work/gocache" "GOMODCACHE=$work/gomod"
  GOFLAGS=-modcacherw GOTOOLCHAIN=local GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1)

say "# Proof: $repo $tag"
say ""
say "- workdir: \`$work\`"
say "- goreleaser: $(goreleaser --version 2>/dev/null | sed -n 's/^GitVersion: *//p')"
say "- go: $(go env GOVERSION)"
say ""

# 1. GoReleaser on the released commit
if [ ! -d "$work/src/.git" ]; then
  "${iso[@]}" git clone --quiet --depth 1 --branch "$tag" "https://github.com/$repo.git" "$work/src" 2>/dev/null
fi
(cd "$work/src" && "${iso[@]}" HOMEBREW_TAP_TOKEN=unused goreleaser release --clean --skip=publish,validate,sign,sbom,announce >"$work/goreleaser.log" 2>&1) || {
  tail -20 "$work/goreleaser.log" >&2
  exit 1
}
say "## GoReleaser"
say ""
say "\`goreleaser release --clean --skip=publish,validate,sign,sbom,announce\` at $(cd "$work/src" && git rev-parse HEAD):"
say ""
jq -r '.[] | select(.type == "Archive" or .type == "Checksum" or (.type == "Binary" and .extra.Format == "binary")) | "- \(.type) `\(.name)`"' "$work/src/dist/artifacts.json" | tee -a "$report"
say ""

# 2. the installer, and the release it points at
ids=${PROOF_IDS:+--ids "$PROOF_IDS"}
# shellcheck disable=SC2086
node "$root/bin/install-action.mjs" render --dist "$work/src/dist" --repository "$repo" --name "$name" $ids --output "$work/install.sh"
sh -n "$work/install.sh"
if command -v shellcheck >/dev/null; then shellcheck --shell=sh "$work/install.sh"; fi
assets=$(curl -fsSL "https://api.github.com/repos/$repo/releases/tags/$tag" | jq -r '.assets[].name')
say "## Installer"
say ""
say "\`install-action render\` → \`$work/install.sh\`, $(wc -l <"$work/install.sh" | tr -d ' ') lines, sh -n and shellcheck clean."
say ""
model=$(node --input-type=module -e "
import { assetsOf, readDist } from '$root/scripts/artifacts.mjs'
import { makeModel } from '$root/scripts/config.mjs'
import { ensureCue } from '$root/scripts/cue.mjs'
const ids = (process.env.PROOF_IDS || '').split(',').filter(Boolean)
console.log(assetsOf(await makeModel(readDist('$work/src/dist'), { ids, cue: () => ensureCue() })).join('\n'))")
missing=0
while read -r f; do
  if grep -qxF "$f" <<<"$assets"; then say "- asset \`$f\`: in the release"; else
    say "- asset \`$f\`: MISSING from the release"
    missing=1
  fi
done <<<"$model"
[ "$missing" = 0 ] || exit 1
say ""

# 4. the reference: the binary of the official archive for a platform
reference() { # platform → path of the official binary
  local dir="$work/ref/$1" file archive wrap bin
  file=$(node --input-type=module -e "
import { expand, readDist } from '$root/scripts/artifacts.mjs'
import { makeModel } from '$root/scripts/config.mjs'
import { ensureCue } from '$root/scripts/cue.mjs'
const ids = (process.env.PROOF_IDS || '').split(',').filter(Boolean)
const m = await makeModel(readDist('$work/src/dist'), { ids, cue: () => ensureCue() })
const p = m.platforms.find((x) => x.platform === '$1')
console.log([expand(p.file, m.tag, m.version), expand(p.wrap, m.tag, m.version), p.binaries[0]].join('|'))")
  IFS='|' read -r archive wrap bin <<<"$file"
  mkdir -p "$dir"
  if [ ! -f "$dir/$archive" ]; then curl -fsSL -o "$dir/$archive" "https://github.com/$repo/releases/download/$tag/$archive"; fi
  (cd "$dir" && tar -xzf "$archive")
  echo "$dir/${wrap:+$wrap/}$bin"
}
sha() { shasum -a 256 "$1" | cut -d ' ' -f 1; }

# 3. the host, scrubbed
say "## Installs"
say ""
host_os=$(uname -s | tr '[:upper:]' '[:lower:]')
case $(uname -m) in x86_64) host_arch=amd64 ;; aarch64 | arm64) host_arch=arm64 ;; *) host_arch=$(uname -m) ;; esac
mkdir -p "$work/host"
(cd "$work/host" && env -i "PATH=/usr/bin:/bin:/usr/sbin:/sbin" "HOME=$work/home" "TMPDIR=$work/tmp" sh "$work/install.sh" -b "$work/host/bin" "$tag" 2>"$work/host/install.log")
got=$(sha "$work/host/bin/$name")
want=$(sha "$(reference "$host_os/$host_arch")")
[ "$got" = "$want" ] || { say "- host $host_os/$host_arch: sha256 $got differs from the release's $want"; exit 1; }
say "- host $host_os/$host_arch, \`env -i\` sh: installed \`$work/host/bin/$name\`, sha256 \`$got\` = the official archive's"
# the binary runs scrubbed too: it must not read the user's configuration
say "  - \`$name version\`: $(env -i "PATH=/usr/bin:/bin" "HOME=$work/home" "TMPDIR=$work/tmp" "$work/host/bin/$name" version 2>&1 | tr -s ' \n' ' ' | cut -c 1-120)"
say "  - log: $(tr '\n' ' ' <"$work/host/install.log" | sed "s|$work|WORKDIR|g")"
latest=$(cd "$work/host" && env -i "PATH=/usr/bin:/bin" "HOME=$work/home" "TMPDIR=$work/tmp" sh "$work/install.sh" -b "$work/host/latest" 2>&1 | sed -n 's/.*found \(v[^ ]*\) for.*/\1/p')
say "  - without a tag: installs the latest release, $latest"
leftovers=$(find "$work/tmp" -mindepth 1 | wc -l | tr -d ' ')
say "  - TMPDIR after both runs: $leftovers entries"

if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
  for platform in $platforms; do
    want=$(sha "$(reference "$platform")")
    for image in $images; do
      docker pull -q --platform "$platform" "$image" >/dev/null
      # wget and sha256sum of busybox on alpine, curl added on debian
      case "$image" in
      alpine*) prep='true' ;;
      *) prep='export DEBIAN_FRONTEND=noninteractive; apt-get update -qq >/dev/null 2>&1 && apt-get install -qq -y --no-install-recommends curl ca-certificates >/dev/null 2>&1' ;;
      esac
      out=$(docker run --rm --platform "$platform" -v "$work/install.sh:/install.sh:ro" "$image" sh -c "
        set -e; $prep
        cd /tmp && sh /install.sh -b /tmp/bin $tag 2>/tmp/log
        sha256sum /tmp/bin/$name | cut -d ' ' -f 1
        /tmp/bin/$name version 2>&1 | tr -s ' \n' ' ' | cut -c 1-80" 2>"$work/docker.err") || { say "- $image $platform: FAILED: $out $(cat "$work/docker.err")"; exit 1; }
      got=$(sed -n 1p <<<"$out")
      [ "$got" = "$want" ] || { say "- $image $platform: sha256 $got differs from the release's $want"; exit 1; }
      say "- docker \`$image\` $platform: sha256 \`$got\` = the official archive's; \`$name version\`: $(sed -n 2p <<<"$out")"
    done
  done
else
  say "- docker: not running, containers skipped"
fi
say ""
say "Proved: the installer made from GoReleaser's configuration installs $repo $tag."
