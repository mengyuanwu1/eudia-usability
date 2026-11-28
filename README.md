# Eudia web usability study

Standalone, mobile-style web study. GitHub Pages hosts the interface; a dedicated Firebase project stores responses and runs the server-side study and AI functions. Participants use anonymous Firebase sessions, with no Google sign-in.

## Study path

1. **Onboarding:** Best Possible Self (typed or transcribed audio), Current Realistic Self, ACT four-domain values bullseye, then yesterday's calendar.
2. **Eudaimonic Exercises 1–3:** Reflection, philosophical conversation, and five-minute challenge. Each has a baseline followed by an active version; a four-item synthetic survey follows each of the six activities. The exercise types are randomly ordered once per participant, then saved with the run. Admin preview keeps Reflection → Philosophy → Challenge.
3. **Comparative feedback:** Choose the more helpful condition for each exercise and the exercise you would repeat.

Reflection uses yesterday's saved calendar in both conditions. The philosophy baseline asks three fixed questions; the active condition recommends a philosopher, presents a short educational card, and starts a personalized conversation. The challenge baseline is a brief self-guided values choice point inspired by the exercise described in [Amo and Lieder's InsightApp evaluation](https://mental.jmir.org/2025/1/e57201/); the active condition suggests a personalized five-minute action from the participant's goal and situation.

## Firebase project and data

Production config points to **`eudia-usability-study-2026`**, separate from the mobile app's Firebase project. Firestore is in `us-central1`. Browser access to Firestore is denied; authenticated Cloud Functions validate and save data through the Admin SDK.

- `users/{anonymousUid}/studyRuns/web-pilot-v1`: protocol assignment, onboarding, calendar, session responses, six surveys, comparative feedback, and text-free analysis summaries.
- `users/{anonymousUid}/studyRuns/web-pilot-v1/events/{eventId}`: timestamped, append-only behavior events. Events include screen/session/outcome/timing metadata, never essay, calendar title, chat text, or survey comment.
- `studyParticipantLinks/{analysisRunId}`: separate Prolific IDs and their pseudonymous run ID. URL IDs are unverified launch parameters, not eligibility proof.
- `studyEventQuota` and `studyAdminLoginLimits`: operational rate limits.

The browser sends a Best Possible Self recording to a short-lived transcription call, inserts its transcript for review, and does not store raw audio. Writing, calendar titles, and conversation text remain in the response record, so access to Firebase and full-response exports should be restricted to the study team.

## Local development

```bash
npm install
npm run dev
npm run build
npm --prefix functions install
npm --prefix functions run build
node --test scripts/export-study-data.test.mjs
```

Local `vite` development uses browser-local demo storage and deterministic AI samples. It does not transcribe audio. The live GitHub Pages build uses `.env.production` and Firebase.

## Admin preview

The top-right **Admin** button opens username/password sign-in on preview runs. Username: `eudia-admin`. The password is generated locally in ignored, owner-only `.admin-credentials/study-admin-credentials.txt`; its scrypt hash is in `.admin-credentials/STUDY_ADMIN_PASSWORD_HASH.txt`. Neither belongs in Git. After sign-in, **Skip this phase** inserts marked synthetic data. Paid runs cannot use the admin account or admin skip. Admin sessions expire after eight hours server-side.

Set the hash secret and deploy the function on the dedicated project:

```bash
firebase functions:secrets:set STUDY_ADMIN_PASSWORD_HASH --data-file .admin-credentials/STUDY_ADMIN_PASSWORD_HASH.txt --project eudia-usability-study-2026
firebase functions:secrets:set OPENAI_KEY --project eudia-usability-study-2026
firebase deploy --only firestore:rules,functions:study --project eudia-usability-study-2026
```

`OPENAI_KEY` is needed for live AI and transcription. Functions and Secret Manager require a Blaze billing plan. To rotate the admin password, run `node scripts/setup-admin-password.mjs --rotate`, set the new hash secret, and redeploy `studyAdminLogin`.

## Analysis export

Run from a machine with Google application-default credentials authorized for this project:

```bash
node scripts/export-study-data.mjs --project eudia-usability-study-2026 --out ./private-export
```

The default export writes joinable CSV and JSONL files for runs, sessions, behavior events, and comparative feedback. It includes assignment and order, timestamps, ratings, and four alignment scores; it excludes preview/admin-skip runs, Prolific IDs, response text, and comments. The generated directory and files are private and should remain outside Git. Use `--include-preview` or `--include-admin-skips` for testing data. `--include-responses` writes reflective text to a separate JSONL file; `--include-prolific-links` writes the separate participant mapping. Treat both optional outputs as sensitive.

Vertex AI can analyze a de-identified export or BigQuery table. Firestore remains the source of record; no Vertex logging is required for the study to capture behavior.

## Prolific and deployment

Use the [GitHub Pages site](https://mengyuanwu1.github.io/eudia-usability/) as an external study URL and select Prolific's URL parameters. The app captures `PROLIFIC_PID`, `STUDY_ID`, and `SESSION_ID`, then removes them from the address bar. Set `VITE_PROLIFIC_COMPLETION_URL` to the study-specific completion URL before recruiting; the return link appears only after comparative feedback is saved. Prolific's [integration guidance](https://researcher-help.prolific.com/en/articles/445178-what-survey-experimental-software-is-compatible-with-prolific) covers anonymous access and completion URLs.

Vite uses `/eudia-usability/` as its base path. `.github/workflows/pages.yml` builds and deploys on pushes to `main`. Finalize consent, survey items, research copy, completion URL, and compensation timing before participant recruitment.
