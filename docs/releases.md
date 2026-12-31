# Releases

Pushing a version tag (`v26.12.1`) on `main` starts two workflows. Both add their files to the release of that tag:

- [android.yml](../.github/workflows/android.yml) adds the signed APK.
- [release.yml](../.github/workflows/release.yml) runs `make verify`, builds the server package, starts it once to check
  that it answers, signs it, and then marks the release as the latest one.

## The server package

`smarternews-server.tar.gz` holds one directory, `smarternews/`, with the server, the built web app and the production
dependencies. It needs Node.js 24 or later, and no package manager and no build:

```sh
tar -xzf smarternews-server.tar.gz
cd smarternews
node apps/server/src/main.ts serve
```

`/api/v1/health` answers with the version of the tag, without its `v`.

To make a package by hand:

```sh
pnpm install && pnpm build
scripts/package-server.sh 26.12.1 smarternews-server.tar.gz
scripts/smoke-server-package.sh smarternews-server.tar.gz 26.12.1
```

## Updating a server from the releases

A host can follow the releases without giving GitHub a way in. It reads `VERSION` from
`releases/latest/download/VERSION` on a timer and installs the package when the serial number has grown.

| Asset | Content |
|---|---|
| `VERSION` | one line, `<serial> <commit> <tag>`; the serial only grows |
| `smarternews-server.tar.gz` | the package |
| `SHA256SUMS` | the checksums of the two files above |
| `SHA256SUMS.sig` | the signature of `SHA256SUMS`, made with `ssh-keygen -Y sign -n pull-deploy` |

Check the signature against the public key you trust before unpacking anything:

```sh
ssh-keygen -Y verify -f allowed_signers -I smarternews-release -n pull-deploy -s SHA256SUMS.sig < SHA256SUMS
```

A release never leads back to an older commit: the workflow refuses a tag whose commit does not contain the latest
release. To undo a change, revert it on `main` and tag that.

The server updates its database when it starts, and an older version may not run on a newer database. Stop the server and
copy the database before an update, and put the copy back when you go back to the older version.

## The signing key

A fork needs its own key. Keep the private key only in the environment `release` of the repository, and let only tags
that match `v*` use that environment:

```sh
ssh-keygen -t ed25519 -N '' -C smarternews-release -f smarternews-release
gh secret set DEPLOY_SIGNING_KEY --env release < smarternews-release
```

The workflow checks that a tag is on `main`, but the workflow file comes from the tagged commit. So whoever may push a
`v*` tag can get code signed that nobody merged. Limit who may create those tags with a tag ruleset, or require a
reviewer on the environment, when others can write to the repository.
