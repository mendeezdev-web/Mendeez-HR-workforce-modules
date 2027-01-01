# Mendeez for Android

The Android app is the dashboard itself, opened full screen by Chrome (a Trusted Web Activity). It has no screens of
its own apart from one: the screen that turns on shift location with the app closed.

| | |
|---|---|
| Package | `com.mendeez.dashboard` |
| Opens | `https://dash.mendeez.com/` (set once, in `app/build.gradle`, `site.host`) |
| Works on | Android 6 and later, with Chrome or another browser that supports Trusted Web Activities |

## What the app adds to the website

- Its own icon, and no browser bar once the website serves `public/.well-known/assetlinks.json` (see below).
- The website's alerts arrive as the app's notifications.
- The website's location requests use the app's location permission.
- Shift location with the app closed. A person turns it on for their own phone on My workspace. The app then asks the
  server every 15 minutes whether that person's shift is running, and reads the location only when the answer is yes
  (`ShiftLocationWorker`, and `app/api/workforce/ping` on the website).

## Build

Needs JDK 17 and the Android SDK (platform 36, build-tools 36). On the laptop this was first built on they are in
`E:\android-tools`, with nothing installed system-wide:

```bash
. /e/android-tools/env.sh
cd android
./gradlew --no-daemon assembleRelease
# the app: app/build/outputs/apk/release/app-release.apk
```

`local.properties` (not committed) says where the SDK is: `sdk.dir=E\:/android-tools/sdk`.

## The signing key

Every version of the app must be signed with the same key, or phones refuse the update. The key is **not** in this
repository. `keystore.properties` (not committed) says where it is:

```
storeFile=E:/android-keys/mendeez-release.jks
storePassword=...
keyAlias=mendeez
keyPassword=...
```

Keep a copy of the key file and its password somewhere safe. If they are lost, the app can never be updated: a new app
with a new package name would have to be installed on every phone.

## The website's half

`public/.well-known/assetlinks.json` names this package and the SHA-256 of the signing key. Until the website that the
app opens serves that file, the app still works but shows Chrome's address bar at the top. If the app is ever published
through Google Play with Play App Signing, add Google's signing fingerprint (Play Console > App integrity) to that file.

## A new version

Raise `versionCode` (a whole number) and `versionName` in `app/build.gradle`, build, and install the new APK over the
old one.
