# Arca fork of T3 Code

Arca AGI (Arca desktop) is **an unofficial fork based on the T3 Code source code. Not affiliated with, endorsed by, or maintained by T3 Tools, Inc.**
The source is MIT-licensed (`LICENSE`, copyright T3 Tools Inc.). That license covers code only; T3 Tools' names, marks, icons and domains are not ours to use ([TRADEMARK.md](TRADEMARK.md)).

- Long-lived branch: `arca/main` on `minsungp/t3code`. Upstream: `pingdotgg/t3code` `main`.
- Forked from upstream `1ebd217d0d8b3048dee61f122f14819385b84100` (2026-11-30).
- App: **Arca AGI.app** (shown as **Arca** inside the UI), bundle id `com.thezone.arca.t.desktop`, userData `~/Library/Application Support/Arca AGI`, URL scheme `arcat://`, macOS arm64 DMG, Developer ID signed and notarized.
- **The product identity lives in one constant: `ARCA_PRODUCT` in `scripts/lib/arca-brand.ts`.** It has two names: `productName` (`Arca AGI`: .app, DMG, dock, userData; never `Arca`, which is the Swift app in /Applications) and `displayName` (`Arca`: wordmark, window title, About heading). Change them there and rebuild. The bundle rewrite, the packager (app name, DMG, Info.plist strings, URL scheme) and the web UI (through upstream's `APP_BASE_NAME`) all read it.

## How the rebrand works

Most of the rebrand happens at **build time**, not in upstream source. `scripts/lib/arca-brand.ts` is a Vite/Rolldown plugin on the web, server and desktop bundles. It:

1. Rewrites user-visible names in built code: `T3 Code` and bare prose `T3` become `ARCA_PRODUCT.displayName`, and `T3 Connect` becomes `Relay`. `T3 Chat` and `T3 Tools` stay, since they name T3's separate product and company. Code identifiers such as `T3.workflow` are left alone.
2. Re-keys the GT translation catalogs. Keys are hashes of the English source, so every renamed English string gets its new hash and its translations are renamed too (Korean, Japanese and the rest keep working).
3. Swaps the isolation constants (table below).
4. **Fails the desktop or server build** when a rule marked `required` no longer matches upstream source. A silent upstream rename can't quietly undo the isolation.

The plugin runs only in builds (`apply: "build"`). Dev servers and upstream tests see upstream text, so upstream tests merge without edits.

### Isolation from an installed T3 Code

| What | Upstream | Arca AGI | Rule |
| --- | --- | --- | --- |
| Data home (server DB, settings, logs) | `~/.t3` | `~/.arca-t` | `DesktopStatePaths.ts` |
| Electron userData | `…/Application Support/t3code-v2` | `…/Application Support/Arca AGI` | `DesktopUserData.ts` |
| Legacy profile import | `T3 Code (Alpha)`, `t3code` | none | `DesktopLegacyLocalStorage.ts` |
| App URL scheme | `t3code://`, `t3code-dev://` | `arcat://`, `arcat-dev://` (`arca://` belongs to the native Arca app) | `ElectronProtocol.ts`, `httpCors.ts`, `remote.ts`, `promptLinks.ts`, `codexAuthHandoff.ts`, `providerAuthReturnUrl.ts` |
| App id / user model id | `com.t3tools.t3code` | `com.thezone.arca.t.desktop` | `DesktopEnvironment.ts`, packager |
| Window title, About heading, keychain Safe Storage name | `T3 Code (Beta)` | `Arca` (the .app, dock and DMG are `Arca AGI`) | `DesktopEnvironment.ts`, `DesktopAppIdentity.ts` |
| macOS About panel | version only | adds the unofficial-fork + MIT notice (`credits`) | `DesktopAppIdentity.ts` |
| First backend port tried | 3773 | 3873 (both scan upward) | `DesktopApp.ts` |
| `t3` CLI shim on first launch | installed into `~/.local/bin` | never (would shadow T3 Code's `t3`) | `DesktopCliCommand.ts` |
| Product analytics to `ingest.t3.codes` | on by default | off unless `T3CODE_TELEMETRY_ENABLED=1` | `AnalyticsService.ts` |
| Auto-update feed | GitHub releases of pingdotgg/t3code | none (`app-update.yml` is not generated) | see below |

Update feed: `scripts/build-desktop-artifact.ts` adds a GitHub feed only when `T3CODE_DESKTOP_UPDATE_REPOSITORY` or `GITHUB_REPOSITORY` is set. Arca builds run locally on the Mac Studio with both unset, so the packaged app has no `app-update.yml` and the updater reports "no update feed is configured". Never set those variables until Arca has its own feed.

## Upstream files touched, and why

Keep this list exact. Each upstream sync PR should still show every change below.

| File | Change |
| --- | --- |
| `apps/desktop/vite.config.ts` | Wraps `pack` entries in `withArcaBrand(...)`. |
| `apps/server/vite.config.ts` | Adds `arcaBrandPlugin("server")`. |
| `apps/web/vite.config.ts` | Adds `arcaBrandPlugin()`. |
| `apps/web/tsconfig.json` | Includes `scripts/lib/arca-brand.ts` so typecheck covers it. |
| `apps/web/src/components/T3Wordmark.tsx` | T3 mark replaced by the product name (`APP_BASE_NAME`) in the system font, medium weight. Name kept so upstream call sites merge cleanly. |
| `apps/web/src/components/sidebar/SidebarChrome.tsx` | Sidebar brand is the plain product name (`APP_BASE_NAME`) instead of the T3 mark plus "Code". |
| `apps/web/src/components/ui/standalone-page.tsx` | Same for standalone pages (sign-in, pairing). |
| `apps/web/src/components/T3AppIcon.tsx` | Points at the Arca icon. |
| `apps/web/src/components/settings/SettingsPanels.tsx` | About → Legal: unofficial-fork statement, MIT notice, link to `LICENSE`. |
| `apps/web/src/index.css` | One block at the end: accent `#e8572a` in light and dark. Fonts unchanged (system / SF Pro, Inter Variable fallback, SF Mono). |
| `scripts/lib/brand-assets.ts` | Production icon paths point at `assets/arca/`. |
| `scripts/build-desktop-artifact.ts` | Ships `LICENSE` in `Arca AGI.app/Contents/Resources/LICENSE`; signs the DMG itself (`dmg.sign`). Reads `ARCA_PRODUCT` for app id, product name, artifact name, macOS protocol and Info.plist usage strings, package description/homepage/author; rewrites the staged DMG background (T3 mark becomes the product name); passkey signing only runs when `T3CODE_MACOS_PROVISIONING_PROFILE` is set. Linux settings stay upstream (Mac only for now). |
| `scripts/build-desktop-artifact.test.ts` | Two expectations read `ARCA_PRODUCT.appId`. |

Arca-only files (no upstream counterpart): `ARCA-FORK.md`, `scripts/lib/arca-brand.ts`, `assets/arca/*` (the Arca character, `CORE/assets/arca-character-canonical-v4-ivory-ceramic.png`, cropped and scaled into the macOS rounded-square tile; never redrawn. Used for the app/DMG icon, favicons, the boot splash and the in-app app icon), `apps/desktop/resources/entitlements.mac.plist` (electron-builder picks it up by default; same runtime entitlements as upstream's passkey template), `.github/workflows/arca-upstream-sync.yml`.

## Intentionally left as upstream

- Code identifiers, package names (`@t3tools/*`, `t3`), env var names (`T3CODE_*`), localStorage keys, `t3.json` project files. None of these are shown to users.
- `T3 Chat` and `T3 Tools` text (factual references to T3's product and company), and the attribution line in About.
- Dev mode text (the plugin runs on builds only).
- Hosted features that use T3's cloud (T3 Connect relay, Clerk sign-in, `app.t3.codes` links). Arca builds ship without those keys, so the features stay off. Replacing them is later work.
- Linux and Windows packaging names.
- The `assets/prod`, `assets/dev`, `assets/nightly` T3 icons stay in the tree so upstream merges don't conflict. Release builds don't use them.

## GitHub Actions on the fork

Every upstream workflow is **disabled through the GitHub API** (state `disabled_manually`) rather than edited, so their files still merge cleanly. The sync workflow re-disables any non-`arca-*` workflow after each run, which covers workflows upstream adds later. That includes publish/deploy jobs (`release*`, `desktop-macos-preview-publish`, `deploy-relay`, `mobile-*`, `publish-aur`, relay/web previews) and PR bots (`pr-limits`, `pr-vouch`, `stale-*`) that would otherwise label or close Arca PRs.

## Upstream sync

`.github/workflows/arca-upstream-sync.yml` runs daily at 04:17 KST and on demand:

1. Fetches `pingdotgg/t3code` `main`. If `arca/main` already contains it, the run stops.
2. Merges it into `sync/upstream-YYYYMMDD`, branched from `arca/main`.
3. On a clean merge it runs typecheck, `build:desktop` (which also checks the brand rules), and the scripts, desktop, shared and web unit tests, then opens a PR with a results table. Failures add the `checks-failed` label.
4. On conflict it commits the conflict markers, opens the PR anyway with the `conflict` label and the list of conflicted files, and skips checks.
5. Nothing merges automatically.

Pushing upstream's workflow-file changes needs a token with the `workflow` scope, stored as the `ARCA_SYNC_TOKEN` repo secret.

## Building the DMG (Mac Studio)

```sh
# on the Studio, after `vp i`; Developer ID p12 in a temp dir, deleted afterwards
CSC_LINK=<p12> CSC_KEY_PASSWORD=<pw> CSC_NAME="Minsung Park (Q85V836Q45)" \
APPLE_API_KEY=~/.appstoreconnect/private_keys/AuthKey_D3CFFDDQFB.p8 \
APPLE_API_KEY_ID=D3CFFDDQFB APPLE_API_ISSUER=14e5aa60-5bc9-474f-8217-077735364dbe \
node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64 --signed
# then notarize and staple the DMG itself (electron-builder only notarizes the .app)
xcrun notarytool submit release/*.dmg --key ... --key-id ... --issuer ... --wait && xcrun stapler staple release/*.dmg
```

Leave `T3CODE_DESKTOP_UPDATE_REPOSITORY` and `GITHUB_REPOSITORY` unset (no update feed).

## Known pre-existing test failures (upstream, not Arca)

On the Mac Studio these upstream tests fail with or without Arca's changes. The files involved are byte-identical to upstream:
`apps/desktop/src/app/DesktopLinuxUrlHandler.test.ts` (2, expects a case-sensitive filesystem), `packages/shared/src/Net.test.ts` (2, wildcard-host port probes) and `packages/shared/src/shell.test.ts` (1, login-shell DEBUG trap).
