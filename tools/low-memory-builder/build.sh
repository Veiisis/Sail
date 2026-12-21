#!/bin/bash
set -euo pipefail
base=$(cd "$(dirname "$0")" && pwd)
patch=${SAIL_PATCH:-"$base/skin.patch"}
cd "$1"
rev=$2
number=$3
stamp=$4
git init -q
git fetch --depth 1 --no-tags https://github.com/Silo-Server/silo-server.git "$rev"
git checkout -q --detach FETCH_HEAD
[[ $(git rev-parse HEAD) == "$rev" ]]
git apply --check "$patch"
git apply "$patch"
grep -q 'data-theme="midnight-cinema"' web/index.html
grep -q 'themeKeys.branding()' web/src/hooks/queries/admin/settings.ts
grep -q 'className="sidebar-nav' web/src/components/AppSidebar.tsx
grep -q 'className="section-row media-carousel' web/src/components/MediaCarousel.tsx
node_image=$(awk '$1=="FROM" && $4=="frontend" {print $2}' Dockerfile)
go_image=$(awk '$1=="FROM" && $4=="build" {print $2}' Dockerfile)
[[ $node_image =~ ^node:[0-9]+-slim$ && $go_image =~ ^golang:1\.[0-9]+$ ]]
for image in "$node_image" "$go_image"; do docker pull "$image"; done
limits=(--rm --init --cpus=1 --pids-limit=256 --ulimit core=0 --security-opt no-new-privileges)
check_memory() {
  awk '/MemAvailable/ {if($2>=3400*1024) exit 0; print "Retry when more RAM is available"; exit 1}' /proc/meminfo
}
check_memory
docker run "${limits[@]}" --memory=2250m --memory-swap=2250m \
 -v "$PWD:/src" -v "$base/web-build.mjs:/build.mjs:ro" -w /src/web "$node_image" \
 sh -ec 'corepack enable; pnpm install --frozen-lockfile --child-concurrency=1; node /build.mjs'
grep -ql 'branding.media_bar' web/dist/assets/AppearanceSettings-*.js
grep -ql 'ui.web_skin' web/dist/assets/index-*.js
grep -ql 'sinclair' web/dist/assets/index-*.css
grep -ql 'branding.web_skin' web/dist/assets/AppearanceSettings-*.js
grep -ql 'data-abyss-home' web/dist/assets/index-*.css
grep -ql 'abyss-links' web/dist/assets/index-*.js
check_memory
docker run "${limits[@]}" --memory=2304m --memory-swap=2304m \
 -e GOMAXPROCS=1 -e GOMEMLIMIT=1500MiB -e GOFLAGS=-p=1 -e CGO_ENABLED=1 \
 -v "$PWD:/src" -w /src "$go_image" bash -ec '
set -o pipefail
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -qy --no-install-recommends libvips-dev
go mod download
go mod verify
go test -vet=off -count=1 -v -run "^TestWebSkinRoundtrip(MediaBar)?$" ./internal/branding | tee /tmp/skin-test
grep -q "PASS: TestWebSkinRoundtrip" /tmp/skin-test
go test -vet=off -count=1 -v -run "^(TestSkinPickerSettingsSave(MediaBar)?|TestAccountAppearance|TestBatchAdminAccountSettingsIsAllOrNothing)$" ./internal/api/handlers | tee /tmp/save-test
grep -q "PASS: TestSkinPickerSettingsSave" /tmp/save-test
mod=github.com/Silo-Server/silo-server/internal/buildinfo
go build -gcflags="github.com/Silo-Server/silo-server/internal/apiv2=-N -l -dwarf=false -c=1" \
 -ldflags "-s -w -X $mod.revisionOverride=$1 -X $mod.dirtyOverride=true -X $mod.buildNumberOverride=$2 -X $mod.builtAtOverride=$3" \
 -o /src/silo-new ./cmd/silo/
go version -m /src/silo-new > /tmp/skin-info
grep -q "/cmd/silo" /tmp/skin-info
' build "$rev" "$number" "$stamp"
test -f silo-new && test ! -L silo-new
chmod 755 silo-new
