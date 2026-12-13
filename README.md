# Bi-Weekly Budget

Offline-first Bi-Weekly Budget Android application built with React, Vite, Tailwind CSS, and Capacitor.

## Automated APK Build
Every push to `main` triggers `.github/workflows/android-apk.yml`, which builds the web bundle, syncs Capacitor Android, runs Gradle `assembleDebug`, and uploads the APK artifact under the **Actions** tab.
