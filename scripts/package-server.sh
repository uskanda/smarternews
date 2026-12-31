#!/usr/bin/env bash
# Packs the server into one tarball that runs without a build or a package manager: the server and core sources,
# the built web app, and the production dependencies, all under smarternews/. Only Node.js is needed to run it:
#   node smarternews/apps/server/src/main.ts serve
#
#   scripts/package-server.sh <version> <output.tar.gz>
#
# Packs the committed HEAD, not the working tree, except for apps/web/dist: run `pnpm build` first.
# <version> replaces the version in package.json, so /api/v1/health tells which release is running.
set -euo pipefail

[ $# -eq 2 ] || { echo "usage: scripts/package-server.sh <version> <output.tar.gz>" >&2; exit 64; }
version=$1
[[ "$version" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "package-server: bad version: $version" >&2; exit 64; }
case "$2" in /*) output=$2 ;; *) output=$PWD/$2 ;; esac

cd "$(dirname "$0")/.."
[ -f apps/web/dist/index.html ] || { echo "package-server: apps/web/dist is missing; run pnpm build" >&2; exit 1; }

work=$(mktemp -d "${TMPDIR:-/tmp}/smarternews-package.XXXXXX")
trap 'rm -rf "$work"' EXIT

# A clean copy, so that the install does not touch this checkout. With the flat layout of pnpm-workspace.yaml, an install
# brings the dependencies of every workspace the lockfile names, whatever --filter says. So the copy holds the server and
# core only, and its lockfile forgets the others. The versions stay the locked ones.
mkdir "$work/source"
git archive --format=tar HEAD LICENSE package.json pnpm-lock.yaml pnpm-workspace.yaml apps/server packages/core |
  tar -xf - -C "$work/source"
# shellcheck disable=SC2016 # the template string is JavaScript's
node --input-type=module -e '
  import { readFileSync, writeFileSync } from "node:fs";
  import { parseAllDocuments, stringify } from "yaml";
  const file = process.argv[1];
  const kept = ["apps/server", "packages/core"];
  // pnpm keeps what it needs to install itself in a document of its own, before the one of the workspaces.
  const documents = parseAllDocuments(readFileSync(file, "utf8")).map((document) => document.toJS());
  const lock = documents.at(-1);
  // The root workspace has only development tools, which are not packed.
  lock.importers = { ".": {}, ...Object.fromEntries(kept.map((name) => [name, lock.importers[name]])) };
  writeFileSync(file, documents.map((document) => `---\n${stringify(document)}`).join(""));
' "$work/source/pnpm-lock.yaml"
node -e '
  const { readFileSync, writeFileSync } = require("node:fs");
  const file = process.argv[1];
  const { devDependencies, ...manifest } = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
' "$work/source/package.json"
(
  cd "$work/source"
  # Nothing the server needs has an install script, so none may run.
  CI=true pnpm install --prod --frozen-lockfile --ignore-scripts
)

root="$work/stage/smarternews"
mkdir -p "$root/apps/web" "$root/packages"
cp "$work/source/LICENSE" "$root/"
cp -R "$work/source/apps/server" "$root/apps/server"
cp -R "$work/source/packages/core" "$root/packages/core"
cp -R apps/web/dist "$root/apps/web/dist"
cp -R "$work/source/node_modules" "$root/node_modules"
find "$root/apps/server" "$root/packages/core" -name '*.test.ts' -delete

# The workspace links and the package manager's own files. Core stays a link: Node.js strips types only from files
# outside node_modules, and it goes by the real path.
# A dependency under apps/server/node_modules or packages/core/node_modules stays: pnpm puts it there when its version
# differs from the one at the top.
rm -rf "$root/node_modules/@smarternews" "$root"/*/*/node_modules/@smarternews
find "$root" -name .bin -prune -exec rm -rf {} +
find "$root/node_modules" -maxdepth 1 -name '.*' -exec rm -rf {} +
mkdir "$root/node_modules/@smarternews"
ln -s ../../packages/core "$root/node_modules/@smarternews/core"

node -e '
  const { readFileSync, writeFileSync } = require("node:fs");
  const [from, to, version] = process.argv.slice(1);
  writeFileSync(to, JSON.stringify({ ...JSON.parse(readFileSync(from, "utf8")), version }, null, 2) + "\n");
' "$work/source/package.json" "$root/package.json" "$version"

# The package is built on one system and runs on another, and a host may refuse links that leave the package.
if [ -n "$(find "$root" -name '*.node' -print -quit)" ]; then
  echo "package-server: a dependency has a native module, so the package would run on one platform only:" >&2
  find "$root" -name '*.node' >&2
  exit 1
fi
links=$(cd "$work/stage" && find smarternews -type l)
if [ "$links" != "smarternews/node_modules/@smarternews/core" ]; then
  printf 'package-server: unexpected symbolic links:\n%s\n' "$links" >&2
  exit 1
fi

COPYFILE_DISABLE=1 tar -czf "$output" -C "$work/stage" smarternews
echo "package-server: $output ($(find "$root" -type f | wc -l | tr -d ' ') files)"
