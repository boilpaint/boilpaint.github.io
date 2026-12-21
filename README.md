# Boilpaint

Draw boiling, wobbly animations. Runs in the browser at https://boilpaint.github.io/ and as an Android app.

```
npm install
npm run dev        # http://localhost:5173
npm test
npm run build      # the website, in dist/ (every push to main deploys it)
```

## Boilpaint for Android

The app is the same Boilpaint, bundled into an APK (`android/`). Its drawings live in the app's own storage, so
clearing Chrome can't touch them, and it saves a backup to a folder you pick each day you draw.

### Installing

1. Open the newest `boilpaint-x.y.z.apk` from [Releases](https://github.com/boilpaint/boilpaint.github.io/releases/latest) on the tablet.
2. Let your browser or file manager install apps when Android asks.
3. In Boilpaint, tap **Choose a folder** on the "Turn on automatic backups" card.
4. When the first update arrives, tap the notification and allow **Allow from this source** for Boilpaint.
   After that, updates are one tap: "Boilpaint x.y.z is ready" → tap → Update.

### Publishing an update

```
npm run publish:android -- --notes "What changed"
```

This bumps `android/version.properties`, builds the web app and a signed APK, and makes a GitHub Release.
The app checks `releases/latest/download/version.json` when it opens and twice a day. Commit the bumped
`version.properties` afterwards. `--dry-run` builds into `dist-android/` without releasing; `--no-bump` keeps
the version number.

### The signing key: back it up

Releases are signed with the key in `C:\Users\User\.boilpaint\` (`boilpaint.jks` and `signing.properties`).
It is never in this repo. **Copy that folder to Google Drive.** Android only installs an update signed with the
same key; with a lost key the only way to a new version is uninstalling, and uninstalling erases the app's drawings.
Without the key, release builds stop on purpose.

Android build needs JDK 21 (`C:\Program Files\Android\openjdk\jdk-21.0.8`) and the Android SDK
(`android/local.properties`, not committed). Debug build: `npm run build:android`, then
`cd android && ./gradlew assembleDebug`.
