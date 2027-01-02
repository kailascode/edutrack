# EduTrack phone notifications (FCM, staged)
This change is disabled by default. Nothing in this file creates a cloud key,
enables an API, deploys, sends a message, changes billing, or releases an APK.

## Existing free Firebase project
- Project: `edutrack-e72e5`; Spark ($0/mo).
- Android registration: `com.example.mobile_app` (EduTrack App).
- FCM HTTP v1 enabled; no legacy API, Analytics or Gemini integration.
- Appwrite Messaging is deliberately not used (Free plan 1,000 messages/month).
- The Firebase project and Android registration exist already. Do not recreate.

## Remaining secure setup, only after exact approval
1. In the Firebase project General settings, download the official Android
   `google-services.json` file into `mobile_app/android/app/`. Keep local build
   configuration out of Git; verify its package and project fields, do not paste
   any key data into chats. This is Android client config, **not** the private
   server credential. The cloud browser's download event timed out on both
   official download paths; obtain on the build laptop.
2. In the existing project's Google Cloud IAM Service Accounts, create a dedicated
   service account for EduTrack FCM sending, with **Firebase Cloud Messaging API
   Admin** (`roles/firebasecloudmessaging.admin`) only. Do not grant Firebase
   Admin, editor, owner, or billing roles. Google Cloud IAM returned HTTP 403
   in the cloud browser; use the verified account's normal laptop session when
   available. Verify the project stays Spark.
3. Generate its JSON key only when the secure transfer is ready. Set the entire
   JSON directly into the EduTrack Appwrite function's masked/secret environment
   variable `EDUTRACK_FCM_SERVICE_ACCOUNT_JSON`. Never use client config,
   Git, chat, Drive, or logs for that private credential. Set
   `EDUTRACK_FCM_PROJECT_ID=edutrack-e72e5`. Remove temporary credential files
   after safe transfer; do not enable any paid service.
4. Review/apply `database/PHONE_PUSH_SCHEMA_PLAN_20270102.json` as additive-only:
   two private tables (`phone_push_devices` and `phone_push_jobs`), table permissions empty, all rows server-only, exact columns and indexes,
   existing records and permissions unchanged. Verify schema and indexes.
5. Stage the reviewed FCM API event handler and existing private cleanup entrypoint. Configure only the exact row-create event `tablesdb.edutrack_db.tables.phone_push_jobs.rows.*.create` on the existing `edutrack-api` function. Do not add an event wildcard for updates or other tables. Verify in a separate synthetic test that Appwrite supplies the platform event/trigger metadata and exact row/database/table IDs; unauthorized SDK/HTTP execution, wrong table, duplicate events, changed/deleted source and stale job must fail closed. Leave sending disabled until that check is verified. Publication now enqueues with a 1.2-second best-effort budget and never waits for FCM.
6. Keep actual publication dispatch disabled. In an isolated synthetic test
   environment only, enable `EDUTRACK_PHONE_PUSH_REGISTRATION_ENABLED=true`,
   build app with `--dart-define=EDUTRACK_PHONE_PUSH=true`, sign in as a fake
   Student and enable Phone notifications in Settings. Grant Android permission.
   Verify token storage only in private table; no tokens in logs/client
   responses. Test sign-out and account switching, registration rotation, denied
   permission, duplicate delivery and wrong-recipient suppression.
7. Test direct FCM to the synthetic test device only with the expected generic
   data-only payload; check tray when backgrounded/closed, expiry and class
   filtering, with unrelated synthetic account/device receiving nothing.
   In-app inbox stays unchanged. Device force-stop, restricted background use
   or connectivity can prevent/delay delivery. No foreground service, exact
   alarm or battery-exemption request.
8. Only after isolated test passes and approved release, set
   `EDUTRACK_PHONE_PUSH_ENABLED=true` plus
   `EDUTRACK_PHONE_PUSH_SINCE=<actual ISO UTC release timestamp>`; older
   publications do not dispatch. Retain the registration flag. This feature
   sends direct FCM HTTP v1 from the existing Appwrite function. Appwrite's
   general function/database usage limits continue to apply. No billing changes.
9. Delete only synthetic test registrations/accounts. The existing hourly private cleanup now has bounded best-effort sweeps after complaint cleanup: expired device registrations (35-day validity; transaction checks latest owner/expiry; <=20 per run), and private job status rows after seven days (<=20 per run). Confirmed student/staff account removal also deletes verified owned device records, capped at 100 per account; anomaly blocks deletion for review. Missing optional tables are accepted before migration. Invalid FCM tokens are pruned after transaction recheck of owner and token hash.
   A token is refreshed on app resume; after OS token rotation while entirely
   closed, re-open the app to refresh its backend registration.

## Status and failure behavior
A publication returns a separate `phonePush` enqueue status, not a promise of delivery. The event worker reloads the private job and committed source, rechecks scope before each fanout group, and uses a durable single claim to prevent duplicates. FCM worker budget is 18 seconds (plus bounded 1.5-second result write). `accepted` counts only Firebase API acceptance, not phone receipt. `partial`, `timed-out`, `unavailable` or `enqueue-unconfirmed` can omit some notifications; no automatic resend after an ambiguous result. The authenticated in-app notification and successful notice/material publication are independent. Expired/outdated source and missing or disabled devices do not receive push. Review job rows privately; do not use old publications to generate retroactive push.
