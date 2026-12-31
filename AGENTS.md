# Agent Instructions

## Branching and `main` hygiene

- Work directly on `main` (synced with `origin/main`) unless the user explicitly asks for a
  feature branch or pull request.
- If a temporary branch or worktree is created, verify non-breaking behavior, merge it into
  `main` promptly, remove the worktree, and delete the branch once merged so stale branches
  do not accumulate.
- Never leave uncommitted changes or unpushed commits stranded on an old release or feature
  branch.

## Releases and GitHub tags

- Never create or push a git tag, or create a GitHub Release, unless the user has explicitly
  authorized that exact release beforehand.
- Any future client release (`linux`, `android`, or `webplayer`) must also update `muify.ir`
  (`muify/webpage`: download links, version badges in both Persian and English,
  `deploy/mirror/install.sh`, mirrored assets in `/srv/muify-site/downloads/`, and redeploy to
  `muify.ir`) as well as `muify/muify.github.io` (`website`) download links.
