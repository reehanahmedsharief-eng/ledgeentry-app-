# LedgeEntry

**LedgeEntry** is a privacy-first personal accounting and ledger app for Android, built with **React + TypeScript + Capacitor + SQLite**. All data stays on the device in a local SQLite database — no account, no server, no cloud.

> BCA 5th Semester Project — Android app (v2.77, versionCode 87, `com.ledgeentry.ledgeentry`)

---

## Features

- **Onboarding & App Lock** — account setup, 4-digit PIN, pattern lock and fingerprint unlock
- **Home Dashboard** — live **Net Worth = Assets + Owed to you − You owe**, quick access tiles and a floating **Sam** guide
- **Income & Expense** — categories, recurring entries, received/pending status, notes
- **Network (Udhaar / Len-Den)** — people with "You gave" / "You got" transactions and per-person balance
- **Assets** — gold, silver and other assets with photo attachment; gold/silver are valued using live metal rates (22K/24K purity aware)
- **Statements** — monthly summary and PDF statement export / share
- **Documents** — store and open important document photos/PDFs
- **Reminders** — local notifications (native `ReminderReceiver` / `ReminderNotifier`)
- **Payments** — UPI payment-app shortcuts (PhonePe, GPay, Paytm, etc. via native `PayOpen` bridge)
- **Books** — daily ledger entries (typed or voice via native `AudioRecorder`)
- **Built-in calculators** — List, Split and Net-worth calculators (see `src/App.tsx`)
- **AI Assistant tab** — money insights and Q&A (optional Gemini API key; falls back to on-device logic)
- **20+ languages**, dark/light theme, app-size and currency settings
- **Local SQLite storage** via `@capacitor-community/sqlite` (`src/db.ts`)

## Tech Stack

| Layer | Technology |
|---|---|
| UI | React 19, TypeScript, CSS (`src/style.css`), `lucide-react` icons |
| Build | Vite 8, `tsc` |
| Mobile shell | Capacitor 8 (Android) |
| Database | SQLite (`@capacitor-community/sqlite`, SQLite WASM in browser, native SQLite on Android) |
| Native Android | Java 21 — `MainActivity`, `AudioRecorder`, `Comms`, `GuideReceiver`, `PayOpen`, `ReminderNotifier`, `ReminderReceiver`, `SharePdf` |
| Android SDK | minSdk 24, target/compile SDK 36, Gradle (Kotlin DSL helpers) |

## Project Structure

```
ledgeentry/
├── src/
│   ├── App.tsx            # Main app: all screens, lock, calculators, navigation
│   ├── db.ts              # SQLite schema + persistence layer
│   ├── GuideAvatar.tsx    # "Sam" guide avatar
│   ├── GuidePanel.tsx     # Guide/sam panel
│   ├── guideContent.ts    # Guide tips and content
│   ├── LeLogo.tsx         # App logo component
│   ├── main.tsx           # React entry point
│   └── style.css          # App styling (light/dark themes)
├── public/                # Static assets (icons, sql-wasm.wasm)
├── android/               # Android Studio / Gradle project (open this folder in Android Studio)
│   ├── app/src/main/java/com/ledgeentry/ledgeentry/   # Native Java bridges
│   ├── app/src/main/res/  # Android resources, icons, splash
│   └── app/build.gradle   # App module config (v2.77 / 87)
├── capacitor.config.ts    # Capacitor config (appId, appName, webDir)
├── index.html
├── package.json
└── tsconfig.json
```

## Getting Started

### Prerequisites
- Node.js 20+ and npm
- Android Studio (with Android SDK 36) and JDK 21 for the Android build

### Web / development
```bash
npm install
npm run dev        # start Vite dev server (browser preview)
npm run build      # type-check + production build into dist/
```

### Android
```bash
npm run build
npx cap sync android
```
Then open the `android` folder in **Android Studio**, let Gradle sync, pick an emulator/device and press **Run**.

Or from the command line (Windows):
```bash
cd android
gradlew.bat assembleDebug
```
The debug APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`.

> `android/local.properties` (your SDK path) is machine-specific and is **not** committed — Android Studio creates it automatically.

## Notes
- Gold/silver valuation fetches live spot prices from `https://xaus.com/api/v1/spot?currency=INR&unit=gram&compact=1` when online; otherwise a local estimate is used.
- Live AI answers need a Gemini API key configured in Settings; without a key the AI tab falls back to local rule-based insights.
- All user data (profile, PIN, ledgers, assets) is stored locally in the SQLite database `ledgeentry_db` on the device.
