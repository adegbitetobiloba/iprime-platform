# iPrime Mobile / Expo Go

This is the first native mobile foundation for iPrime / Prime Excelerate. It is designed for Android-first testing in Expo Go and keeps the same visual direction as the browser prototype.

## Start on a phone

From this folder, install the project dependencies and start Expo:

```bash
npx expo install
npx expo start
```

Scan the QR code with Expo Go. The phone and computer should be on the same Wi-Fi network. If LAN discovery fails, use Expo's tunnel option from the terminal.

## Current mobile screens

- Home dashboard
- UTME subject cards that open subject paths
- Learning library and lesson screens
- Practice centre and working question flow
- Results and progress/mastery view
- Whiteboard screen
- Premium iPrime design tokens and mobile navigation

This phase uses local demo state while the native shell is being tested. The next implementation phase moves the demo content into the local database and connects the explicit account, activation, and content-pack actions to the staging API.

## Offline-first direction

The mobile app stores authentication tokens and the product-license record in Expo SecureStore. Downloaded questions, notes, bookmarks, attempts, answers, and result history live in a local SQLite database and remain usable with no connection. The app never silently syncs merely because the device reconnects: a learner must explicitly choose `Download updates`, `Activate product key`, or `Upload result`.

Offline CBT practice is fully local: question selection, timer, answers, scoring, corrections, and history work on the device. A separate online-authorized mock mode can be added later for exams whose integrity rules require server-issued attempts; it will be clearly labeled and will not replace offline practice.

The intended release targets are Android APK/AAB through EAS and an iOS build through EAS once the Apple Developer account and signing credentials are available.
