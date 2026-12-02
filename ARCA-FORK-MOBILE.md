# Arca mobile (fork of the T3 Code mobile app)

Arca mobile is **an unofficial fork based on the T3 Code source code. Not affiliated with T3 Tools, Inc.**
The source is MIT-licensed (`LICENSE`, copyright T3 Tools Inc.). That license covers code only; T3 Tools' names, marks, icons and domains are not ours to use ([TRADEMARK.md](TRADEMARK.md)). The desktop side of the fork is documented in `ARCA-FORK.md` on `arca/main`.

- Branch: `arca/mobile` on `minsungp/t3code`, PRs into `arca/main`. Forked from upstream `687e359e36` (2026-11-30).
- iOS app: home-screen name `Arca`, App Store Connect record `Arca AGI`, bundle id `com.thezone.arca.t` (extensions `.widgets`, `.sharing`; app group `group.com.thezone.arca.t`), URL scheme `arcat://`, team `Q85V836Q45`.
- Internal TestFlight only. No App Store or external beta review.

## How it connects to Arca desktop

The phone talks to the desktop's own server directly. Nothing goes through T3's infrastructure.

1. On the Mac: Arca desktop → Settings → Connections → turn on **Network access**, then create a pairing link / QR.
   The QR holds `http://<mac-lan-or-tailscale-ip>:<port>/pair#token=<one-time code>`.
2. On the phone: Arca → Connections → **Add** → scan the QR, or type the host and code.
   `resolveRemotePairingTarget` (`packages/shared/src/remote.ts`) turns that into HTTP + WebSocket URLs on the Mac and trades the code for a session.
3. Over Tailscale it works from anywhere; on the same Wi-Fi it works over the LAN. Plain HTTP, so only use trusted networks or the tailnet.

T3 Connect (T3's relay `relay.t3.codes` plus their Clerk instance `clerk.t3.codes`) is **disabled** in this build: we ship no `.env`, so `T3CODE_RELAY_URL` and the Clerk publishable key are unset and the app hides cloud sign-in. What we lose without our own relay: push notifications, reaching the Mac from outside the LAN/tailnet without Tailscale, and "link an account" sync. To get those back we would self-host `infra/relay` (Cloudflare Workers + Durable Objects) and our own Clerk app, then build with `T3CODE_RELAY_URL`/`T3CODE_CLERK_PUBLISHABLE_KEY` pointing at them. Not done; not needed for direct pairing.

## How the rebrand works

Like the desktop, most of the rebrand happens at **bundle time**, so upstream sources and tests stay unchanged.

- `apps/mobile/arca-brand.cjs` is a Babel plugin (registered in `babel.config.js`). It rewrites string literals, template text and JSX text in our own sources (not `node_modules`, not identifiers or object keys): `T3 Code` → `Arca`, `T3 Connect` → `Relay`, `T3 account` → `Arca account`, bare `T3` → `Arca`. `T3 Chat` and `T3 Tools` stay. The fork notice is left as written. Deep links `t3code://…` → `arcat://…`; the QR app-link scheme check accepts `arcat:` and `arca-desktop:`.
- GT translation catalogs are keyed by a hash of the English source, so `metro.config.js` calls `generateCatalogs()` to write re-keyed, rebranded copies to `.generated/arca-translations/`, and the plugin points `I18nProvider`'s `require`s there. Korean, Japanese and the rest keep working.
- Self-check: `node apps/mobile/arca-brand.cjs` (asserts the rules, regenerates the catalogs).

Isolation from an installed T3 Code: different bundle id, app group, keychain group and URL scheme, so both apps can live on one phone. No associated domains (T3's `app.t3.codes`/`clerk.t3.codes` are not ours), no Sign in with Apple entitlement, no EAS project, no OTA updates, no Expo owner.

## Upstream files touched, and why

| File                                                                                                             | Change                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/mobile/app.config.ts`                                                                                      | Names, bundle ids, schemes, team id, Arca icon for every variant, no associated domains / Android app-link filter, OTA updates off, T3's EAS project id and owner removed, Apple sign-in off, permission strings. |
| `apps/mobile/babel.config.js`                                                                                    | Registers `arca-brand.cjs`.                                                                                                                                                                                       |
| `apps/mobile/metro.config.js`                                                                                    | Generates the re-keyed translation catalogs before bundling.                                                                                                                                                      |
| `apps/mobile/src/components/brandAssets.ts`                                                                      | Brand mark is the Arca icon.                                                                                                                                                                                      |
| `apps/mobile/src/lib/mobileTheme.ts`                                                                             | Default theme accent `#e8572a` (T3's neutrals and system fonts unchanged).                                                                                                                                        |
| `apps/mobile/generated-uniwind-themes.css`, `generated-uniwind-default-theme-variables.json`, `clerk-theme.json` | Regenerated from the theme (`node scripts/generate-uniwind-themes.mts`).                                                                                                                                          |
| `apps/mobile/src/features/settings/SettingsAboutRouteScreen.tsx`                                                 | Settings → About footer: the unofficial-fork statement.                                                                                                                                                           |
| `apps/mobile/src/features/settings/lib/legal-document-url.ts`                                                    | Legal opens our `LICENSE`, not T3's legal pages.                                                                                                                                                                  |
| `apps/mobile/assets/widget/T3Mark.svg`                                                                           | Widget mark replaced with the Arca face silhouette (file name kept so widget code merges cleanly).                                                                                                                |
| `apps/mobile/modules/t3-native-controls/ios/T3NativeImageViewer.swift`, `T3NativeControlsModule.swift`           | Native "Allow … to add photos" message.                                                                                                                                                                           |

Arca-only files: `ARCA-FORK-MOBILE.md`, `apps/mobile/arca-brand.cjs`, `apps/mobile/assets/arca/arca-character-1024.png` (the Arca character, `CORE/assets/arca-character-orange-1024.png` scaled to 88% and centred on the same pure black for padding, no redraw), `apps/mobile/ExportOptions-arca.plist`.

Android is out of scope for now; its native strings (`T3NativeControlsModule.kt`, `T3ComposerEditorModule.kt`) still say T3 Code.

## Building and shipping (Mac Studio, no EAS)

```sh
cd apps/mobile
APP_VARIANT=production EXPO_NO_GIT_STATUS=1 CI=1 node node_modules/expo/bin/cli prebuild --clean --platform ios --no-install </dev/null
(cd ios && pod install </dev/null)
security unlock-keychain -p "$(cat ~/.arca/secrets/arca-ci-keychain-pass)" ~/Library/Keychains/arca-ci.keychain-db
xcodebuild -workspace ios/ArcaT.xcworkspace -scheme ArcaT -configuration Release \
  -destination generic/platform=iOS -archivePath /tmp/ArcaT.xcarchive archive \
  -allowProvisioningUpdates -authenticationKeyPath ~/.appstoreconnect/private_keys/AuthKey_D3CFFDDQFB.p8 \
  -authenticationKeyID D3CFFDDQFB -authenticationKeyIssuerID 14e5aa60-5bc9-474f-8217-077735364dbe \
  OTHER_CODE_SIGN_FLAGS=--keychain=$HOME/Library/Keychains/arca-ci.keychain-db
xcodebuild -exportArchive -archivePath /tmp/ArcaT.xcarchive -exportOptionsPlist ExportOptions-arca.plist \
  -exportPath /tmp/ArcaT-export -allowProvisioningUpdates (same -authentication* flags)
```

Close stdin (`</dev/null`) when running over SSH: Expo's package-manager probe (`yarn global dir`) and CocoaPods otherwise wait on it forever. The export uploads to App Store Connect and numbers the build itself (`manageAppVersionAndBuildNumber`).

## Today and item links (feat/agi-today-and-links)

Ported from Arca Companion (Swift, heyarca/arca-app PR 218 Today, PR 247 item links) as new React Native code; no Swift was copied.

**Today** (`src/features/today/`): Home header → sun button, or `arcat://today`. One card at a time, built only from the paired desktops' real thread shells (`steadyNavigationThreadShellsAtom`):
approval > question > guest message > plan to review > failed run > usage limit > finished-but-unread, then the longest wait first. Archived, deleted and snoozed threads are skipped (a pending approval or question still wakes a snoozed one). The big button only opens the thread; approving or answering happens there, through the existing cards, on an explicit tap. "Later" sets a card aside for this visit. A card counts as handled only when it leaves the queue while its desktop is connected; with the desktop offline, Today keeps the last card with an offline note and never shows an empty day. There is no sample data in the shipped code.

**Item links** (`src/lib/itemLinks.ts`):

- `https://link.heyarca.app/t/thread/<environmentId>/<threadId>`
- `arcat://t/thread/<environmentId>/<threadId>` (also `arcat-preview`, `arcat-dev`)

A thread belongs to one environment (one paired desktop), so the link carries both ids and nothing else (no title, no text). Arca Companion owns `arca://t/<kind>/<id>` with one id; the different scheme and extra segment mean neither app opens the other's links. Ids must match `[A-Za-z0-9][A-Za-z0-9._:-]{0,127}` with no `..`. Anything else (other host, port, user info, query, fragment, `%`, `\`, whitespace, non-ASCII, wrong segment count) is refused and goes to the existing NotFound route. Pairing links (`arcat://pair…`), `arcat://threads/…` and settings links are untouched. A valid link opens the existing Thread route, marked `via=link`: a missing thread shows "Thread unavailable" instead of turning into a new draft. Thread row menu → **Copy link** copies the https form.

`app.config.ts` adds `applinks:link.heyarca.app` to the **production** variant only (App ID `com.thezone.arca.t`; ASSOCIATED_DOMAINS is enabled there). The `link.heyarca.app` AASA must list `Q85V836Q45.com.thezone.arca.t` with path `/t/thread/*` before https links open this app. Until then, iOS opens the https link in Safari on the fallback page.
