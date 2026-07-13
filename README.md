# Screendrop — Record your screen straight to your own Google Drive

**Screendrop is a free, open-source, privacy-first screen recorder that runs in your browser and saves clean MP4 recordings directly to your own Google Drive.** No desktop install, no account on our servers, no copy of your data kept anywhere. You own 100% of your recordings.

> Record a meeting, lecture, demo, or interview → it auto-saves as an MP4 into *your* Google Drive. That's it.

---

## Why Screendrop?

Most screen recorders either upload your videos to *their* cloud, lock features behind a paywall, or hand you a broken WebM file that won't seek. Screendrop is different:

- 🎥 **Records native MP4** — clean, seekable files with correct duration. No "this video needs repair," no transcoding step.
- ☁️ **Saves to *your* Google Drive** — files go straight to your Drive via the Google API. We never see them.
- 🔒 **Privacy by design** — uses the Google `drive.file` scope, which means the app can only ever touch files it created. It cannot read the rest of your Drive.
- ⏱️ **Records past 1 hour** — the Google session token renews silently in the background, so long lectures and meetings don't get cut off.
- 🧩 **Bring your own Google Cloud (optional)** — paste your own OAuth Client ID and run it 100% on your own infrastructure, your own quota.
- 🌐 **Runs in Chrome** — pure web app, nothing to install.
- 🆓 **Open source** — MIT licensed.

## How do I record my screen to Google Drive?

1. **Sign in with Google** (one click).
2. **Pick a screen, window, or tab** and hit record — system audio is captured too.
3. **Stop** — the recording **auto-saves as an MP4** into a dated folder in your Google Drive.

## Is my data private and safe?

Yes. Screendrop is built so that **your recordings never touch our servers**:

- Recordings upload **directly** from your browser to **your** Google Drive.
- We store **nothing** — no accounts, no database, no copies.
- The app requests only the **`drive.file`** OAuth scope, so it can access **only the files it creates**, never your other Drive files, photos, or documents.
- You can revoke access anytime at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## Features

| Feature | Details |
|---|---|
| Screen + system audio capture | `getDisplayMedia` — tab, window, or full screen |
| Native MP4 recording | H.264/AAC when supported, WebM fallback |
| Direct-to-Drive upload | Resumable uploads to your own Drive |
| Silent session renewal | Records well past the 1-hour token limit |
| Auto-save + crash-safety chunks | Hourly rolling upload during long captures |
| Local retry queue | Failed uploads retry automatically (IndexedDB) |
| Bring-your-own OAuth | Optional: use your own Google Cloud Client ID |

## Getting started (self-host / run locally)

```bash
git clone https://github.com/notsointresting/screendrop.git
cd screendrop
npm install
cp .env.example .env      # then add your Google OAuth Client ID
npm run dev               # open the printed localhost URL in Chrome
```

### Google Cloud setup (one time)

1. Go to the [Google Cloud Console](https://console.cloud.google.com) → create/select a project.
2. **APIs & Services → Library → enable "Google Drive API".**
3. **APIs & Services → Credentials → create an OAuth 2.0 Client ID** (Web application). Add your dev/prod URLs to *Authorized JavaScript origins*.
4. **OAuth consent screen** → add the scope `.../auth/drive.file`.
5. Put the Client ID in `.env` as `VITE_GOOGLE_CLIENT_ID`, **or** paste it into the app's *Advanced → use your own Google Cloud* panel at runtime.

> Because Screendrop uses the non-sensitive `drive.file` scope, publishing your own instance does **not** require the expensive Google CASA security assessment that full-Drive-scope apps need.

## Build & deploy

```bash
npm run build     # outputs static files to dist/
```

Deploy the `dist/` folder to any static host (Vercel, Netlify, GitHub Pages, Cloudflare Pages). It's a fully client-side app — no backend required.

## Tech stack

React 19 · TypeScript · Vite · Google Drive API · MediaRecorder / WebCodecs · IndexedDB. No backend.

## FAQ

**Does Screendrop upload my videos to a third-party server?**
No. Recordings go directly from your browser to your own Google Drive. Screendrop has no server that stores your data.

**What video format does it produce?**
Native MP4 (H.264/AAC) on browsers that support it (e.g. Chrome on Windows), with a WebM fallback otherwise.

**Can it record longer than one hour?**
Yes. The Google access token is renewed silently in the background before it expires, so recordings continue uninterrupted.

**Do I need to install anything?**
No. It runs entirely in Chrome as a web app.

**Can I use my own Google Cloud project?**
Yes. Paste your own OAuth Client ID in the app's Advanced panel to run entirely on your own credentials and quota.

**Is it really free and open source?**
Yes — MIT licensed.

## Keywords

Screen recorder · record screen to Google Drive · browser screen recorder · online screen recorder · MP4 screen recorder · free open source screen recorder · privacy screen recorder · no watermark · record meetings lectures interviews · save recording to Drive · self-hosted screen recorder.

## License

[MIT](LICENSE) — do whatever you want, no warranty.
