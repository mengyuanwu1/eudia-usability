# Eudia web usability study

Standalone, mobile-style web study. GitHub Pages hosts the interface; a dedicated Firebase project stores responses and runs the server-side study and AI functions. Participants sign in with their Prolific ID alone; the five study admins and the synthetic `eudia-test` preview account use assigned usernames. No Google sign-in is used.

## Study path

1. **Participant details and onboarding:** Birth date, gender, country selection, and education, followed by Best Possible Self (typed or transcribed audio), Current Realistic Self, the ACT four-domain values bullseye and a calendar day selected by date. Both self reflections show a writeup screen followed by four editable area notes. The Current Realistic Self prompt invites concrete actions already underway; Eudia drafts its four area notes from the writeup, leaving unsupported areas blank. On the bullseye, Eudia estimates alignment from the current action trajectory. Participants can change the ratings and order the areas by importance. Each gap starts blank. Participants can write their own answer or select **Ask Eudia** to preview a suggestion for that area. Using a suggestion adds it to the editable answer. The values map leads directly to calendar setup. The Prolific ID is entered at sign-in and is not asked again in demographics.
2. **Eudaimonic Exercises 1–3:** Reflection, philosophical conversation, and five-minute challenge. Each version ends with its own exit survey. Participants move forward from each submitted activity to its survey and then to the next activity or final comparison. Reopening the study resumes the first unfinished step. Both versions of an exercise use the same questions. Both Reflection versions begin with an editable selection of at least three calendar events. The exercise types are randomly ordered once per participant, then saved with the run. Admin preview keeps Reflection → Philosophy → Challenge, with baseline before active in each pair.
3. **Comparative feedback:** Compare Eudaimonic Challenge, Affective Reflection and Philosophical Inquiry across five sections. The form shows how the three names correspond to the participant’s exercise numbers.

Participants choose a saved date and tap at least three event blocks directly on the day's timeline. Tapping a selected block deselects it. Wake up and Sleep are available too. Only the selected events appear in the reflection. V1 asks for a few words about each. V2 starts with the same events checked when available and lets participants change them. Participants rate how each event felt at the time, how much it supported their aspirations (Meaning, 1–5) and how it feels looking back. They can change the selection during the exercise. Answers stay in place for events that remain selected. V2 saves the selection and each confirmed stage. Older calendars with fewer than three events offer a way to add another day.

The V2 Meaning prompt now asks how much each event supported the participant’s aspirations. Earlier versions asked how meaningful the event was in general. Both use `meaningRating` on a 1–5 scale. The wording change leaves previously saved responses intact.

The chart and the first chat message use the same saved ratings. The day view compares two events, giving priority to contrasts involving shared ratings, similar activity titles or differences between enjoyment and meaning. The other view compares one event at the time and looking back. The participant can change the focus before chatting. Eudia asks what might account for the pattern and what else could explain it. Participants can edit, confirm or dismiss the takeaway. A difference in ratings does not establish a cause.

The philosophy baseline asks three fixed questions. V2 pairs an aspiration and lived experience from the same onboarding area, starting with the highest-priority area that has both. Participants can change areas, edit either reflection, or bring their own example. Long notes may start with an excerpt, with the original available for review. Only the chosen pair goes into matching. No E1 responses or V1 answers are required.

Eudia suggests four philosophers with different questions about the pair. The participant chooses a question, meets the philosopher, and sees why the perspective might fit. Over three replies, the AI portrayal explores expectation and experience, offers another interpretation, and asks what the participant would keep or reconsider. A participant can correct an interpretation, keep their view, or remain unsure. A guided conversation is available if generation fails. New responses store the confirmed pair in `experience` with `kind: "aspiration_experience"`, the selected `perspectiveQuestion`, the rationale, transcript and optional stance. Earlier four-field examples and conversations remain supported.

The challenge baseline is a brief self-guided choice point inspired by [Amo and Lieder's InsightApp evaluation](https://mental.jmir.org/2025/1/e57201/). Participants name their current situation, what matters there and one five-minute step toward it. In V2, participants confirm a gap from their values map, edit it or choose another focus. They can describe what got in the way and how it felt. Both questions are optional. Eudia offers one editable five-minute experiment. After the timer, the conversation responds to whether they finished, did part of it or did not attempt or complete it. They can save an optional if–then plan.

Each exercise in the admin path has V1, V2 and Exit survey shortcuts. The survey screen lets admins switch versions and save answers separately, even before completing an activity. A survey alone never marks the activity complete. Admins can open saved answers from the path and edit their own preview runs, including participant details, onboarding, calendar dates, all six activities and their surveys, and comparative feedback. Calendar events already referenced by a saved reflection keep their IDs so edits do not disconnect those answers.

### Exit surveys

The exit surveys are defined in `functions/src/exitSurveys.json`. Both versions of each exercise share the same questions and keep separate answers under their session keys. Participants see plain-language headings. Admins also see subtitles identifying each section’s source or purpose.

Challenge has ten seven-point ratings, a frequency choice and an optional written suggestion. The first three agreement items adapt the momentary personal expressiveness measure from [Waxler (2026), Study 2](https://doi.org/10.1007/s10804-026-09579-5) to the chosen action. Four items cover the Aspiration–Action gap and three cover personal relevance, autonomy and pleasantness. Difficulty ranges from “Much too easy” to “Much too difficult” with “About right” at the midpoint. Pleasantness ranges from “Very unpleasant” to “Very pleasant”. The other ratings use agreement. The action completion check stays in the exercise.

Reflection and Philosophy each have eight questions. Reflection opens with the two-item [S-DERS clarity subscale](https://doi.org/10.1037/t60317-000). Philosophy opens with three items adapted from [SWIS](https://uwaterloo.ca/wisdom-and-culture-lab/measures) on change and possible outcomes. Emotion and perspective-taking ratings use five points. Written responses and the reflection item about seeing a new perspective are optional.

New Challenge responses use `exit-v2`. Reflection, Philosophy and earlier six-question Challenge responses use `exit-v1`. The original four-item check-ins retain their legacy labels. Older Challenge drafts keep their existing responses and start the six new ratings blank. The session export identifies the instrument and writes numeric ratings and frequency to exercise-specific columns. Missing answers remain blank. Only the restricted `--include-responses` export includes written answers.

### Comparative feedback

The final survey uses `comparative-v3`. Five matrices collect 21 required responses. The first two show exercises as columns in the participant’s assigned order. Participants choose the most helpful exercise for each gap, then select all exercises that helped with each of eight dimensions of eudaimonia (autonomy, competence, environmental mastery, personal growth, purpose, close relationships, self-acceptance and contribution). The third matrix shows one row per exercise in the same order, with six columns for how it should start, including an opt-out. The fourth matrix pairs three choices about helpfulness, overlap and unmet needs with optional explanations. The last matrix has four agreement ratings and asks for an optional example of when one exercise might lead to another. Each written response allows up to 2,000 characters.

A tie in the gap matrix must name at least two exercises. For dimensions and initiative, choosing “None” or declining an exercise clears the other selections for that item. The agreement scale runs from 1 (Strongly disagree) to 7 (Strongly agree). Participants can go back before submitting. A draft stays in the current browser until submission or a change of participant.

The comparative export separates v3 `dimension_*` responses from v2 `mechanism_*` responses, keeps earlier version preferences in their original columns and uses exercise identifiers independent of presentation order. Multiple selections use a pipe delimiter. An explicit `none` is distinct from a blank field. The three choices in section 4 appear in `follow_up_most_helpful`, `follow_up_overlap` and `follow_up_unmet_needs`. Written follow-ups are available only with `--include-responses`.

## Firebase project and data

Production config points to **`eudia-usability-study-2026`**, separate from the mobile app's Firebase project. Firestore is in `us-central1`. Browser access to Firestore is denied; authenticated Cloud Functions validate and save data through the Admin SDK.

- `users/{authUid}`: one study document with `schemaVersion: 5`, random `analysisRunId`, `startedAt`, `completedAt`, `protocol.exerciseOrder`, and `participant` metadata (source, Prolific PID, demographics). `protocol.exerciseOrder` is the only saved exercise-order array; each exercise's baseline and active session order is derived from it. `schemaVersion` identifies the stored document format, not the exercise order. For participants, `authUid` is derived from the normalized PID with a server-secret HMAC, so the same PID opens the same document from any browser and has one study run. Admin UIDs remain separate. Demographics include the exact birth date and an ISO 3166-1 alpha-2 country code. A PID is an identifier, not proof of eligibility or identity. Older schema 2–4 records remain readable and exportable.
- `users/{authUid}.onboarding`: `bestPossibleSelf: {writeup, domains}`, `currentSelf: {writeup, domains}`, `quadrantGap: {alignment, importanceOrder}`, and `calendarByDate[YYYY-MM-DD]: {events, wakeTime?, bedTime?, savedAt, editedAt?}`. Wake and bed times are local `HH:mm` values for that day; a bed time at or earlier than wake time means after midnight. The calendar seeds `Wake up` and `Sleep` events with stable `system-wake:` and `system-sleep:` IDs; other event IDs represent participant-added events. Editing a day preserves its original `savedAt` and records `editedAt`. After a per-event baseline reflection is saved, the calendar must keep the same event IDs; titles, times, and notes can still be corrected. IDs referenced by an older saved reflection or unfinished affect draft must remain. The active reflection's `eventTitle` is retained as a snapshot of the submitted response. Older saved days without these fields remain readable. For each of the four `alignment[domain]` sections, `gapRating: {userInput, modelPredict?}` stores the participant's final rating beside the original AI rating, and `gapExisting: {userInput, modelPredict?}` does the same for gap wording. The participant's four-area priority is `importanceOrder`. Earlier profiles may include `quadrantGap.actions`. Completed rankings and in-progress proposals from the earlier challenge remain readable. New writes omit the former `insights`, `editedGaps`, `suggestedAlignment`, and `largestGap` fields; older records are normalized on read. There is no onboarding goal field.
- `users/{authUid}.onboardingDraft`: each onboarding Continue saves the next screen and any writing or four-area notes entered so far. Submitting the values map saves the four ratings, gap descriptions and importance order, sets `onboardingSavedAt` and clears the draft. Older `quadrant_actions` checkpoints reopen at the values map.
- `users/{authUid}.challengeActiveDraft.discovery` saves the confirmed focus, source, optional area, barrier and feeling with the generated proposal. Before generation these answers stay in the browser draft. `sessions.challenge_active.data` keeps the discovery, proposed and attempted action, self-reported outcome, conversation and optional `ifThenPlan`. Older drafts and sessions may include a five-action ranking in `actions`.
- `users/{authUid}.calendarSetupDraft`: the date, wake time, and bedtime saved when the participant continues to the day calendar. It restores the calendar screen on another browser. Saving the finished calendar date or using admin skip removes the checkpoint.
- `users/{authUid}.sessions[sessionKey]`: six activity responses and completion times. Baseline reflection stores `{day, eventReflections}` with one `{eventId, skipped, reflection?}` entry for every calendar event. Only admins can revise completed activities in their preview runs. These edits preserve the original completion time and survey and record `editedAt`. Admins can reopen older `{day, reflection}` records on the same calendar and add event responses. The earlier whole-day note remains editable. If the selected day changes, `reflectionDay` preserves the original note’s date. Active reflection stores rated events, `chatStatus` (`completed` or `unavailable` after an AI error), and bounded `messages` with alternating Eudia and participant turns. The submitted V1 and V2 event responses identify the chosen events. In the current flow `skipped: true` in V1 and `skippedEventIds` in V2 identify events outside the selection. In the earlier flow these could indicate individual skips. Older whole-stage feeling skips remain readable as `affectSkipped: true`, with value alignment and optional meaning notes but no affect numbers. Active reflection can also store the comparison and a `takeaway` with `status` set to `confirmed` or `dismissed`. Only a confirmed takeaway stores text. Active philosophy saves the example with the expected and actual feelings, the four choices, the suggested and selected philosophers, the selected rationale, the conversation and an optional stance. New conversations have three participant replies. Older conversations with up to 12 replies remain readable. Each of the six activities has a check-in in `users/{authUid}.surveys.postIntervention[sessionKey]` as `{answers, submittedAt}`; `surveys.comparative` stores final comparative feedback in the same form. Participants whose baseline reflection was saved before this survey was restored resume at that survey. The analysis export marks `survey_expected` per activity, `surveys_expected` per run, `response_edited_at` per activity, and `reflection_affect_skipped` for older whole-stage skips. `reflection_event_count` counts events reflected on in either version. V2’s `reflection_same_events_as_baseline` compares the day and event IDs regardless of order. It stays blank when the comparison is unavailable. The older `reflection_event_skipped_count` column counts V2 events marked as skipped or left out of the selection.
- `users/{authUid}.reflectionActiveDraft`: the selected calendar date, chosen event IDs, current reflection phase, per-event ratings and exclusions saved after each confirmation in Version 2, a legacy optional `affectSkipped` flag, and its conversation transcript. It restores across browsers and is removed when the completed activity is saved. Eudia's reply is saved by the callable before it returns; the browser may append only a participant turn. Full-response exports can include it; the default quantitative export excludes unfinished rating and conversation text.
- `users/{authUid}/events/{eventId}`: timestamped, append-only behavior events. Events include screen/session/outcome/timing metadata, never essay, calendar title, chat text, or survey comment.
- `studyAiQuota`, `studyAiQuotaGlobal`, `studyEventQuota`, and `studyParticipantLoginLimits`: operational counters and rate limits, excluded from the analysis export. Existing `studyAdminLoginLimits` records belong to the retired single-admin login function and are no longer written.

The browser sends a Best Possible Self recording to a short-lived transcription call, inserts its transcript for review, and does not store raw audio. Writing, calendar titles, and conversation text remain in the response record, so access to Firebase and full-response exports should be restricted to the study team.

The values-gap callable uses `gpt-6.2-astra` with medium reasoning for the trajectory comparison and four short gap descriptions. The same model generates a single challenge from the confirmed focus, supports the reflection conversation and matches philosophical perspectives to the participant’s example. The calendar comes later in onboarding and is excluded from the values-gap estimates. Missing action evidence receives a neutral alignment suggestion.

Challenge V2 opens with “Let’s explore your barrier”. The opening request to `gpt-4o-mini` contains no participant data. It generates the focus invitation, the barrier question and a general question for people who skip the barrier. When a participant sends a barrier, the model uses their chosen focus and submitted reply to ask a follow-up. A failed request offers a retry or an explicit choice to use a general question. The local demo uses sample questions.

For existing schema 2/3 documents, preview the one-time schema 4 migration with `node scripts/migrate-onboarding-schema.mjs --project=eudia-usability-study-2026`. Add `--apply` to write the changes. The script reports counts only, keeps real answers, removes legacy `goal` and `adminSkipped` fields, and can be safely rerun.

## Local development

```bash
npm install
npm run dev
npm run build
npm --prefix functions install
npm --prefix functions run build
node --test functions/lib/*.test.js functions/test/*.test.cjs scripts/*.test.mjs
```

Local `vite` development uses browser-local demo storage and deterministic AI samples. It does not transcribe audio. The live GitHub Pages build uses `.env.production` and Firebase.

## Participant sign-in and admin preview

Participants enter only their 24-character Prolific PID. A server function normalizes the PID, derives a stable participant UID using the `STUDY_PID_HMAC_KEY` secret, and issues a Firebase custom sign-in token for that UID. The browser can resume the same `users/{authUid}` document from another browser by entering the same PID. The demographic form does not repeat the PID. Participant accounts have no username or password; Firebase Anonymous Auth is not used.

**Privacy limit:** PID-only sign-in makes the PID a bearer credential. Anyone who knows another participant's PID can open and change that participant's saved responses. The app should not expose PIDs in URLs, logs, or analytics beyond Prolific's initial launch redirect. A future Prolific submission check could validate launch identifiers, but it would not authenticate a later PID-only sign-in from another browser.

The five study admin usernames and the synthetic `eudia-test` username map to Firebase Auth records with UIDs under `study-admin-`. The server verifies each record and issues a custom token when its username is entered. Participant custom-token sessions cannot acquire the admin role through participant sign-in. Admin usernames are public and are the sole sign-in input, so anyone who enters one can access its preview run and skip controls. Admin preview data remains separate from participant study records.

The study admin usernames are `eudia-millie`, `eudia-ryan`, `eudia-orson`, `eudia-grace`, and `eudia-annie`; `eudia-test` is a synthetic preview account. They have fixed Firebase UIDs and a `studyAdmin: true` custom claim. The server checks the UID, username, claim, and an authentication time within eight hours. The top-right **Admin** button opens their login; after sign-in, **Skip this phase** records completion timestamps while leaving unanswered response fields empty. These accounts can use preview runs only. All study admins can open exercises and exit surveys out of order and revise their own preview responses.

On each exercise and exit survey, admins can select **Reset Version 1** or **Reset Version 2** in the top right. Confirming restarts that version in the signed-in admin’s preview and clears its response, draft, exit survey and any final comparison. The other five versions, onboarding and calendar stay saved. Participants cannot reset exercises.

Email/Password and Anonymous are disabled in the dedicated project's Firebase Authentication settings. Both participant and admin sign-in use server-issued custom tokens. Firebase CLI deployment does not apply provider settings from `firebase.json`; configure them in Firebase Console or the Identity Toolkit project configuration API when recreating the project.

The five study admin Auth records were seeded before username-only sign-in. If recreating the project, run the read-only collision check before seeding them:

```bash
node scripts/seed-admin-accounts.mjs --project eudia-usability-study-2026 --preflight
```

The legacy seed script still requires a password to create those Auth records, but the study site no longer asks for or uses it. The seed script refuses unexpected existing aliases or roles. Set a strong, random `STUDY_PID_HMAC_KEY` in Firebase Secret Manager before deploying the participant sign-in function. Keep this value stable: changing it changes participant UIDs and would require a data migration to preserve access to existing runs.

```bash
chmod 600 .admin-credentials/admin-initial-password.txt
node scripts/seed-admin-accounts.mjs --project eudia-usability-study-2026 < .admin-credentials/admin-initial-password.txt
firebase functions:secrets:set STUDY_PID_HMAC_KEY --project eudia-usability-study-2026
firebase deploy --only firestore:rules,functions:study --project eudia-usability-study-2026
```

The `eudia-test` account is seeded separately with a random, unlogged Auth password; its custom-token login only asks for the username. Its Firestore record contains fictional Best Possible Self, Current Self, values gap, ranked actions, and a calendar day, matching the onboarding field structure of the study admin preview. Both seed commands create only missing records and leave existing responses untouched:

```bash
node scripts/seed-eudia-test-auth.mjs --project eudia-usability-study-2026 --preflight
node scripts/seed-eudia-test-auth.mjs --project eudia-usability-study-2026
node scripts/seed-eudia-test-firestore.mjs --project eudia-usability-study-2026 --preflight
node scripts/seed-eudia-test-firestore.mjs --project eudia-usability-study-2026
```

For an existing `eudio-test` preview record, the one-time migration copies its
synthetic onboarding data, behavior events, and UID-scoped quotas into
`eudia-test` without overwriting the corrected account. Run `--preflight`,
`--copy`, and `--verify` in order. After checking the corrected login on the
live site, run `--cleanup` and `--verify` to remove the obsolete account and data.
Use `node scripts/migrate-eudio-test-to-eudia-test.mjs --project eudia-usability-study-2026 <mode>` for each mode.

`OPENAI_KEY` is needed for live AI and transcription. Functions and Secret Manager require a Blaze billing plan. The retired `studyAdminLogin` callable was deleted during deployment. Its old `STUDY_ADMIN_PASSWORD_HASH` secret remains unused and can be retired separately.

## Analysis export

Run from a machine with Google application-default credentials authorized for this project:

```bash
node scripts/export-study-data.mjs --project eudia-usability-study-2026 --out ./private-export
```

The default export writes joinable CSV and JSONL files for runs, calendar days, sessions, behavior events, and comparative feedback. It includes assignment and order, study start/end times, dates and event counts per saved calendar day (total, participant-added, and automatic), local wake and bed times (plus whether bedtime follows midnight), each reflection session's selected day, the active reflection chat status and participant turn count, participant and model alignment scores, four importance ranks, four gap edit flags, legacy action ranks and edit flags, and demographic fields (`participant_age_years`, `participant_age_range`, `participant_gender`, `participant_country`, `participant_education`). Age is calculated at study start from the saved birth date; the exact birth date is omitted. The age range column is derived for schema 3–5 and preserves recorded ranges from older schema 2 records. Country is an ISO code for schema 3–5 and a checked text value for older records. The session export also includes the comparison view, event selection and takeaway status, the optional philosophy stance and guided conversation flag, and the Challenge focus source, barrier and feeling response flags, outcome and plan flag. These indicate what participants reported or chose. They do not establish that a gap closed. The export excludes preview/admin-skip runs, Prolific IDs, response text, event titles, and comments. The generated directory and files are private and should remain outside Git. Use `--include-preview` or `--include-admin-skips` for testing data. `--include-responses` writes reflective text and the reflection chat transcript, unfinished calendar setup checkpoints, the model's original gap and the participant's final gap separately, both action lists, and raw demographics, including exact birth date, to a separate JSONL file; `--include-prolific-links` writes a separate PID mapping from the restricted user document. Treat both optional outputs as sensitive.

Vertex AI can analyze a de-identified export or BigQuery table. Firestore remains the source of record; no Vertex logging is required for the study to capture behavior.

## Prolific and deployment

Use the [GitHub Pages site](https://mengyuanwu1.github.io/eudia-usability/) as an external study URL and select Prolific's URL parameters. The app reads `PROLIFIC_PID`, tolerates `STUDY_ID` and `SESSION_ID`, then removes them from the address bar. Participants can also enter their PID on the sign-in screen. A first sign-in is classified as a paid run only when the entered PID matches the original Prolific launch URL; manual PID entry creates a preview run. A PID that first created a preview run cannot later convert that same run to paid. This classification does not verify Prolific eligibility. Only the PID is saved to Firestore. Set `VITE_PROLIFIC_COMPLETION_URL` to the study-specific completion URL before recruiting; the return link appears only after comparative feedback is saved. Prolific's [integration guidance](https://researcher-help.prolific.com/en/articles/445178-what-survey-experimental-software-is-compatible-with-prolific) covers external study links and completion URLs.

Vite uses `/eudia-usability/` as its base path. `.github/workflows/pages.yml` builds and deploys on pushes to `main`. Finalize consent, survey items, research copy, completion URL, and compensation timing before participant recruitment.
