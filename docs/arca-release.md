# Releasing Arca AGI

One command on the Mac Studio cuts the next version:

```sh
# 1. bump scripts/arca/release.json ("version": "1.0.1"), commit, merge to arca/main
# 2. on the Studio, from an up-to-date arca/main checkout with `vp i` done:
CSC_LINK=~/.arca-sign/id.p12 CSC_KEY_PASSWORD="$(cat ~/.arca-sign/pw)" scripts/arca/release.sh
```

`release.sh` builds the DMG and zip, signs and notarizes them, staples the DMG, checks that `app-update.yml` points at `minsungp/t3code`, then publishes GitHub release `v<version>` with the DMG, the zip, their blockmaps and `latest-mac.yml`. Installed copies check that feed 15 seconds after launch and every 4 hours, download the update, and install it on restart.

- The Arca version line (1.0.0, 1.0.1, …) lives only in `scripts/arca/release.json`. Upstream's `0.1.x` manifests are never edited, so upstream syncs can't collide with it.
- `--no-publish` builds without publishing (for testing).
- Upstream's own release workflows stay disabled on the fork; only `Arca upstream sync` is active.
- The Developer ID p12 is exported from the MacBook's `arca-ci` keychain into a temporary `~/.arca-sign` on the Studio and deleted after the release.
