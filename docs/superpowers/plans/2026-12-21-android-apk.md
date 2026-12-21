# Boilpaint Android APK Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Boilpaint as a standalone Android APK for Jed's Galaxy Tab (S Pen). It keeps drawings in its own app storage, backs them up automatically to a folder Jed picks, and updates itself the way Jed's Pawse app does.

**Why:** As a website (johnnyhjhj.github.io, now boilpaint.github.io), Jed's drawings kept disappearing. Chrome's site storage can be wiped by clearing site data, uninstalling a WebAPK, a cleaner app, or eviction. An APK's storage is only erased on uninstall or "Clear data", and the folder backups cover even that.

**Architecture:** A small Kotlin app shows Boilpaint's existing web build in a WebView. The web build is bundled inside the APK, at the fixed origin `https://appassets.androidplatform.net/assets/web/`, using `WebViewAssetLoader`. This is the same pattern as Pawse (`C:\Users\User\Claude Code\focus\android`): read its `MainActivity.kt`, `Bridge.kt` and `Updater.kt` before starting, and copy from them freely. The web code finds the app through `window.BoilpaintAndroid` and uses it for things a WebView can't do: saving files, the backup folder and updates. Native code answers by firing the window event `boilpaint-native`. Updates come from GitHub Releases on `boilpaint/boilpaint.github.io`.

**Tech Stack:** TypeScript + Vite 8 + Vitest (web, existing); Kotlin + AndroidX WebKit + DocumentFile, Gradle (copy Pawse's wrapper and versions); `gh` CLI for releases.

**Spec:** None separate. Jed approved this design in chat on 2026-12-21: the APK reuses Pawse's update flow, saves and opens through Android's file screens, and does automatic folder backups.

## Global Constraints

- Repo: `C:\Users\User\Downloads\Boilpaint`. `origin` = `boilpaint/boilpaint.github.io`, so every push to `main` deploys https://boilpaint.github.io/. Never push to `old-home`.
- Jed pre-approved every step ("approve everything from now on"), so: one branch per task, merge `--no-ff` to main, push. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- The website build must keep working unchanged. `npm test`, `npm run build` and its offline/service worker behaviour must not change.
- Package id: `com.boilpaint.app`. Never change it.
- Page origin: `https://appassets.androidplatform.net/assets/web/index.html`. Never change it, because IndexedDB (all drawings) is tied to the origin.
- Android: minSdk 26, targetSdk 36, compileSdk 37 (the same as Pawse). JDK: `C:\Program Files\Android\openjdk\jdk-21.0.8`. SDK: `C:/Users/User/AppData/Local/Android` (`android/local.properties`, gitignored).
- Version: `android/version.properties`, starting at `versionCode=1`, `versionName=1.0.0`.
- **The repo is public.** Signing material lives only in `C:\Users\User\.boilpaint\`:
  - `boilpaint.jks`
  - `signing.properties`, with `storeFile`, `storePassword`, `keyAlias=boilpaint`, `keyPassword`.

  Never commit either. Gitignore `android/keystore/`, `*.jks`, `android/local.properties`, `android/**/build/`, `android/.gradle/` and `android/app/src/main/assets/web/`.
- Update base: `https://github.com/boilpaint/boilpaint.github.io/releases/latest/download/`. It serves `version.json`, `{versionCode, versionName, notes, apk, sha256}`, the same shape as Pawse's, plus `boilpaint-<versionName>.apk`.
- Wording follows Jed's style: short, plain and friendly; more show, less tell.

## Review Focus

1. **A very large save (a backup of several hundred MB) crossing to native.** It must stream in chunks to a cache file and never hold the whole thing as one string. Test: `nativeSave` sends a 1.5 MiB blob as 3 chunks (Task 1).
2. **Jed cancels the Save screen.** The save resolves `false`, the cache file is deleted, and no "saved" message shows. Test: `nativeSave` resolves false on `{type:'saved', ok:false}` (Task 1).
3. **The backup folder is deleted or its permission revoked.** Auto backup reports `'failed'`, leaves `lastAuto` unchanged, and the drawings screen asks Jed to choose a folder again, with no crash. Test: `runAutoBackup` with a failing save (Task 2).
4. **First launch with no internet.** The app opens fully, because everything is bundled, and the update check fails silently. Test: Kotlin `parseRelease` returns null on garbage or an HTML error page (Task 4).
5. **A damaged download, or an update signed with a different key.** Nothing installs, Jed is told, and the data is kept. Test: Kotlin `sha256Hex` matches a known vector, and the updater rejects a mismatch (Task 4).

---

### Task 1: Android build of the web app, and saving through the app

**Files:**
- Modify: `vite.config.ts` (use the `defineConfig(({ mode }) => …)` form). With `mode === 'android'`:
  - `plugins: []`, so no VitePWA and no service worker;
  - `build.outDir = 'android/app/src/main/assets/web'`, `emptyOutDir: true`;
  - only the `main` input.
- Modify: `package.json`. Add the script `"build:android": "tsc --noEmit && vite build --mode android"`.
- Create: `src/platform/native.ts`
- Modify: `src/ui/share.ts`. In `saveOrShare`, when `native` exists, return `nativeSave(blob, filename, 'pick')` before any share or download logic.
- Test: `tests/platform/native.test.ts`

**Interfaces (Produces):**
```ts
export type SaveTarget = 'pick' | 'folder';
export interface NativeBridge {            // window.BoilpaintAndroid, all strings across the bridge
  beginSave(name: string, mime: string, target: SaveTarget): string;  // returns a save id
  appendSave(id: string, base64: string): void;
  finishSave(id: string): void;            // answer: event {type:'saved', id, ok:boolean}
  cancelSave(id: string): void;
  chooseBackupFolder(): void;              // answer: event {type:'folder', name:string|null}
  backupFolderName(): string;              // '' when none chosen or permission lost
  listBackups(): string;                   // JSON string[] of file names in the folder
  deleteBackup(name: string): boolean;
  appVersion(): string;                    // e.g. "1.0.0"
  checkForUpdates(): void;                 // answer: event {type:'update', state:'none'|'ready'|'failed', version?:string}
  installUpdate(): void;
}
export type NativeEvent =
  | { type: 'saved'; id: string; ok: boolean }
  | { type: 'folder'; name: string | null }
  | { type: 'update'; state: 'none' | 'ready' | 'failed'; version?: string }
  | { type: 'opened'; url: string; name: string };
export const NATIVE_EVENT = 'boilpaint-native';
export const SAVE_CHUNK = 512 * 1024;      // raw bytes per appendSave
export const native: NativeBridge | null;  // (window as any).BoilpaintAndroid ?? null
export function onNative(fn: (e: NativeEvent) => void): () => void;   // returns unsubscribe
export function nativeSave(blob: Blob, name: string, target: SaveTarget, bridge?: NativeBridge | null): Promise<boolean>;
```
`nativeSave` reads `blob.slice()` pieces of `SAVE_CHUNK` bytes, base64s each piece and sends it with `appendSave`. It then calls `finishSave` and resolves on the matching `saved` event. If an error is thrown before `finishSave`, it calls `cancelSave`.

- [ ] **Step 1: Write the failing tests** in `tests/platform/native.test.ts`, using a fake bridge that records calls and dispatches `saved` events on `window`:
  - `nativeSave sends a 1.5 MiB blob as 3 chunks and resolves true`: expect `appendSave` called 3 times; joining the decoded chunks equals the original bytes; `finishSave` called once; result `true`.
  - `nativeSave resolves false when the save screen is cancelled`: the bridge answers `{type:'saved', id, ok:false}`, so the result is `false`.
  - `nativeSave ignores answers for other saves`: an answer with a different id doesn't resolve it.
  - `saveOrShare goes through the app when it is there`: with a fake `BoilpaintAndroid`, `navigator.share` is never called.
- [ ] **Step 2:** `npx vitest run tests/platform/native.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `src/platform/native.ts` and the `share.ts` change. Make the vite and package.json changes.
- [ ] **Step 4:** Run `npm test`, then `npm run build`, then `npm run build:android`. Expected:
  - all tests pass;
  - `dist/sw.js` still exists;
  - `android/app/src/main/assets/web/index.html` exists, and the folder has no `sw.js` or `registerSW.js`.
- [ ] **Step 5:** Commit: `feat(android): app build target and saving through the app`.

### Task 2: Automatic backups to a folder (web side)

**Files:**
- Create: `src/storage/autobackup.ts`
- Modify: `src/ui/projects.ts`
  - In `showSafety()`, when `native` exists, replace the not-persisted / due / move cards with the app cards below.
  - Subscribe with `onNative` for `opened`: `fetch(url)`, turn the result into a `File` named `name`, and pass it to the existing `importFile(f)`.
  - Run `maybeAutoBackup()` on `refresh()`, and on `visibilitychange` when it becomes hidden.
  - Add a footer line `Boilpaint <appVersion()> · Check for updates`, which calls `checkForUpdates()` and shows the `update` answer ("Up to date" / "<version> is ready, tap to install" → `installUpdate()` / "Couldn't check").
- Test: `tests/storage/autobackup.test.ts`

**Interfaces (Produces):**
```ts
export const AUTO_KEY = 'boilpaint.autobackup.v1';           // localStorage {lastAuto:number}
export const AUTO_EVERY_MS = 20 * 3_600_000;
export const AUTO_KEEP = 5;
export function autoBackupName(now: Date): string;           // 'boilpaint-auto-2026-12-21.zip' (local date)
export function autoBackupDue(s: { lastChange: number; lastAuto: number; now: number }): boolean; // lastChange > lastAuto && now - lastAuto >= AUTO_EVERY_MS
export function backupsToDelete(names: string[], keep?: number): string[]; // only /^boilpaint-auto-\d{4}-\d{2}-\d{2}\.zip$/, oldest beyond `keep`
export function runAutoBackup(deps: {
  bridge: NativeBridge; now: () => number; storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  backup: () => Promise<{ blob: Blob; count: number }>;       // backupAll from storage/backup.ts
}): Promise<'saved' | 'no-folder' | 'failed'>;
```
On `'saved'`, `runAutoBackup`:
- deletes `backupsToDelete(JSON.parse(listBackups()))`;
- writes `lastAuto`;
- calls `writeBackupLog` with `lastBackup: now`, so the 3-day reminder counts it.

A save to the same day's name overwrites that file, so Android needs to replace it there.

App cards in `showSafety()`, using the existing `card()` helper:
- No folder: **"Turn on automatic backups"**, "Pick a folder (Documents or Drive). Boilpaint saves a backup there each day you draw, and keeps the last 5." Button: **Choose a folder** (`chooseBackupFolder()`).
- The last run failed, or `lastAuto` is more than 3 days old while drawings changed: **"Backups paused"**, "Boilpaint couldn't save to <folder>. Choose the folder again." Button: **Choose a folder**.
- Otherwise: one quiet line, "Backed up to <folder> · <ago>". Use the existing `ago()` helper.

- [ ] **Step 1: Write the failing tests**:
  - `autoBackupName(new Date(2026, 11, 21, 23, 30))` returns `'boilpaint-auto-2026-12-21.zip'`.
  - `autoBackupDue`:
    - false when nothing changed (`lastChange: 5, lastAuto: 10`);
    - false at 19 h;
    - true at 20 h with a change.
  - `backupsToDelete(['boilpaint-auto-2026-12-0'+d+'.zip' for d 1..7, 'my-notes.zip'], 5)` returns the 12-01 and 12-02 names only, and never `my-notes.zip`.
  - `runAutoBackup`:
    - returns `'no-folder'` when `backupFolderName()` is `''`, without calling `backup`;
    - returns `'failed'` and leaves `lastAuto` unchanged when the bridge answers `ok:false` **(Review Focus 3)**;
    - returns `'saved'` and deletes the extras.
- [ ] **Step 2:** `npx vitest run tests/storage/autobackup.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `autobackup.ts` and the `projects.ts` wiring.
- [ ] **Step 4:** Run `npm test` (all pass), `npx tsc --noEmit` (clean) and `npm run build`. Open the website build with no `BoilpaintAndroid`: the drawings screen is unchanged, with the same cards as before.
- [ ] **Step 5:** Commit: `feat(android): automatic folder backups and app cards`.

### Task 3: The Android app

**Files (copy the structure from Pawse's `android/`, renaming to `com.boilpaint.app`; leave out widgets, blocker, buddy, reminders and anything else Pawse-only):**
- Create: `android/settings.gradle.kts`, `android/build.gradle.kts`, `android/gradle.properties`, `android/gradlew(.bat)`, `android/gradle/`, `android/version.properties`, and `android/app/build.gradle.kts`. It adds `androidx.webkit` and `androidx.documentfile`, and has `buildConfigField UPDATE_BASE` defaulting to the update base in Global Constraints. Release signing reads `C:\Users\User\.boilpaint\signing.properties` (`System.getProperty("user.home") + "/.boilpaint/signing.properties"`); without that file, debug signing.
- Create: `android/app/src/main/AndroidManifest.xml`
  - Permissions: INTERNET, POST_NOTIFICATIONS, REQUEST_INSTALL_PACKAGES, RECEIVE_BOOT_COMPLETED.
  - The activity has `configChanges` for orientation, screenSize, smallestScreenSize, screenLayout, keyboardHidden and density, so rotating doesn't reload the page.
  - Intent filters: VIEW for `application/zip`, `application/octet-stream` and `*/*` with path pattern `.*\\.boil`; SEND for `image/*` and `video/*`.
- Create: `android/app/src/main/java/com/boilpaint/app/MainActivity.kt`
  - WebView with `WebViewAssetLoader`, handling `/assets/` → AssetsPathHandler and `/opened/` → files in `cacheDir/opened/`.
  - Loads `https://appassets.androidplatform.net/assets/web/index.html`.
  - JS and DOM storage on; file access off.
  - `onShowFileChooser` through `params.createIntent()`, as in Pawse. This keeps every `<input type=file>` working without web changes.
  - Immersive full screen with transient bars.
  - Back: `web.canGoBack()` → `goBack()`, otherwise `moveTaskToBack(true)`. Never `finish()`, so an open drawing isn't torn down.
  - An opened or shared file is copied to `cacheDir/opened/<safeFileName>`, then fires `{type:'opened', url:'https://appassets.androidplatform.net/opened/<name>', name}`.
- Create: `android/app/src/main/java/com/boilpaint/app/Bridge.kt` (`@JavascriptInterface` for every `NativeBridge` method; registered as `BoilpaintAndroid`)
  - Each save streams decoded chunks into `cacheDir/save-<id>`.
  - `finishSave` with `pick` opens `ACTION_CREATE_DOCUMENT` with the name and mime, then copies the file there.
  - `finishSave` with `folder` uses `DocumentFile.fromTreeUri` on the persisted tree URI (in SharedPreferences `backup`, key `tree`): it replaces any same-name file, then copies.
  - The cache file is always deleted, and `{type:'saved', id, ok}` is fired.
  - `chooseBackupFolder` runs `ACTION_OPEN_DOCUMENT_TREE`, then `takePersistableUriPermission` (read and write).
  - `backupFolderName` returns `''` if the permission is no longer in `contentResolver.persistedUriPermissions`.
  - Events are sent with `web.evaluateJavascript("dispatchEvent(new CustomEvent('boilpaint-native',{detail:$json}))")` on the main thread.
- Create: `android/app/src/main/java/com/boilpaint/app/Files.kt`, with `fun safeFileName(name: String): String`. It keeps `[A-Za-z0-9._ -]`, replaces anything else with `_`, caps the length at 100, and returns `"file"` when the result is empty.
- Create: icons in `android/app/src/main/res/mipmap-*`, made from `public/icons/icon-512.png` and `icon-maskable-512.png`. App label: `Boilpaint`.
- Test: `android/app/src/test/java/com/boilpaint/app/FilesTest.kt`

- [ ] **Step 1: Write the failing Kotlin test** `FilesTest`:
  - `safeFileName("../../evil.boil") == ".._.._evil.boil"`;
  - `safeFileName("Café loop.boil") == "Caf_ loop.boil"`;
  - `safeFileName("") == "file"`;
  - a 300-char name gives a length of 100.
- [ ] **Step 2:** In `android/`, run `JAVA_HOME="C:/Program Files/Android/openjdk/jdk-21.0.8" ./gradlew testDebugUnitTest`. Expected: FAIL (unresolved `safeFileName`).
- [ ] **Step 3:** Implement the files above.
- [ ] **Step 4:** Run `npm run build:android`, then `./gradlew testDebugUnitTest assembleDebug`. Expected: BUILD SUCCESSFUL, and `android/app/build/outputs/apk/debug/app-debug.apk` exists. If `adb devices` lists a device, install it, open the app, and check that the drawings screen shows. Otherwise note that the device check waits for Task 5.
- [ ] **Step 5:** Commit: `feat(android): WebView app with file saving, opening and backup folder`.

### Task 4: Self-updates, signing and publishing

**Files:**
- Create: `android/app/src/main/java/com/boilpaint/app/Updater.kt`. Port Pawse's `Updater.kt`, with its `UpdateReceiver` and `InstallReceiver`:
  - notification channel `updates` "App updates", titled **"Boilpaint <version> is ready"**;
  - checks when the app opens (at most every 3 h) and twice a day;
  - SHA-256 check;
  - `PackageInstaller` session.

  Pull the pure parts out into `ReleaseInfo.kt`:
  ```kotlin
  data class Release(val code: Long, val name: String, val notes: String, val apk: String, val sha256: String)
  fun parseRelease(json: String): Release?     // null on bad JSON or missing versionCode/apk
  fun sha256Hex(bytes: ByteArray): String
  ```
  `HttpURLConnection` must follow the GitHub redirect (`instanceFollowRedirects = true`; github.com → *.githubusercontent.com, both https). Bridge `checkForUpdates`/`installUpdate` call it and fire `{type:'update', …}`. Ask for POST_NOTIFICATIONS on first launch (API 33+).
- Register the receivers in `AndroidManifest.xml`, as in Pawse.
- Create: `tools/publish-android.mjs`, the equivalent of Pawse's `tools/publish.py`:
  - `--notes "…"` (required), `--no-bump`, `--dry-run`.
  - It refuses to run if `~/.boilpaint/signing.properties` is missing.
  - It bumps `android/version.properties` (code +1, patch +1), runs `npm run build:android` and `gradlew assembleRelease` with JAVA_HOME, writes `dist-android/version.json` plus the APK, runs `gh release create v<name> <apk> dist-android/version.json --repo boilpaint/boilpaint.github.io --title "Boilpaint <name>" --notes <notes>`, then reads `…/releases/latest/download/version.json` back and checks that its `versionCode` and `sha256` match.
  - Gitignore `dist-android/`.
- Modify: `package.json`. Add the script `"publish:android": "node tools/publish-android.mjs"`.
- Test: `android/app/src/test/java/com/boilpaint/app/ReleaseInfoTest.kt`

- [ ] **Step 1: Write the failing tests**:
  - `parseRelease("""{"versionCode":2,"versionName":"1.0.1","notes":"x","apk":"boilpaint-1.0.1.apk","sha256":"ab"}""")` returns `Release(2,"1.0.1","x","boilpaint-1.0.1.apk","ab")`.
  - `parseRelease("<html>Not Found</html>") == null` and `parseRelease("""{"versionName":"1"}""") == null` **(Review Focus 4)**.
  - `sha256Hex("abc".toByteArray()) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"` **(Review Focus 5)**.
- [ ] **Step 2:** `./gradlew testDebugUnitTest`. Expected: FAIL.
- [ ] **Step 3:** Implement. Make the signing key **once**: `keytool -genkeypair -keystore C:\Users\User\.boilpaint\boilpaint.jks -alias boilpaint -keyalg RSA -keysize 4096 -validity 36500`, using a random password that you write into `signing.properties`. Don't print the password in chat.
- [ ] **Step 4:** Run `./gradlew testDebugUnitTest` (pass), then `npm run publish:android -- --dry-run --notes "test"`. Expected: a signed `dist-android/boilpaint-1.0.0.apk`, and a `version.json` with a 64-char sha256. `git status` must show no `.jks` or `signing.properties` file.
- [ ] **Step 5:** Commit: `feat(android): self-updates from GitHub Releases and a publish command`.

### Task 5: First release, handover and update check (needs Jed)

- [ ] **Step 1:** Add a **Boilpaint for Android** section to `README.md`:
  - installing;
  - "Allow from this source" for updates;
  - publishing with `npm run publish:android -- --notes "…"`;
  - **back up `C:\Users\User\.boilpaint\` to Drive**, because a lost key means uninstalling, which wipes the app's drawings.

  Commit, merge the branch to main, and push.
- [ ] **Step 2:** `npm run publish:android -- --no-bump --notes "First Android version"` publishes 1.0.0. Send Jed the APK with SendUserFile (`dist-android/boilpaint-1.0.0.apk`), along with these steps:
  1. Install it; allow your file manager to install apps.
  2. In the old browser Boilpaint, tap **Back up all**.
  3. In the app, tap **Open file** and choose that backup.
  4. Tap **Choose a folder** on the "Turn on automatic backups" card.
  5. Check S Pen pressure and palm rejection while drawing.
- [ ] **Step 3:** After Jed confirms the install worked, make a tiny visible change (the footer says "Boilpaint 1.0.1"), then run `npm run publish:android -- --notes "Checking updates work"`. Ask Jed to confirm three things:
  - the "Boilpaint 1.0.1 is ready" notification arrived;
  - tapping it updated the app;
  - the drawings are still there.
- [ ] **Step 4:** Update memory `boilpaint-app.md`. Record:
  - that the APK exists;
  - where the key lives;
  - the publish command;
  - that the update base is GitHub Releases.

## Things left to the builder
- Copy Pawse's Gradle plugin and library versions as they are; don't upgrade them.
- Icon densities and the notification's small icon: a simple white brush shape is fine.
- Whether WebView needs `setLayerType(HARDWARE)` for WebGL2 smoothness: check on the debug APK.
