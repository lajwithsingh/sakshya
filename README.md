# Sakshya

Sakshya is a voice-first healthcare prototype for India. Its assistant, Antara, takes a medical officer’s spoken account, maps supported findings into a patient’s case and visit, and asks about missing information. The officer reviews the record before finalisation. ASHA workers can record antenatal follow-ups in their own workspace.

## Run the prototype

Install Docker with Compose, then run this command from the repository root.

```sh
docker compose up
```

Open [Sakshya on localhost](http://localhost:3000). The first startup builds the application, creates PostgreSQL tables and loads fictional records for five staff and ten patients. The profile switcher lets you try the different roles. The database volume keeps your edits on restart. Set `MLC_PORT` if port 3000 is occupied.

## Try a voice-first encounter

1. Use a medical officer profile, open **Cases**, start a burns case and select a fictional patient.
2. Open **Ask Antara**, click the blob, allow microphone access and dictate the encounter in your own words. Expand a captured field to inspect the supporting words when available.
3. Review the case and first visit. Change a dictated percentage by hand to see the discrepancy, then tell Antara which value belongs to this assessment. Review and save.

## Voice availability

The register, forms, example cases and reports start without a cloud account or a `.env` file. Live speech uses Google Cloud Vertex AI, with a project authorised for the configured model and region. Without credentials, the app explains the missing voice configuration when a call starts. Staff profiles are selected locally.

For a credentialed Compose demo, set `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_ACCESS_TOKEN` in your shell or local `.env`, then run `docker compose up -d`. Use a fresh short-lived Google Cloud access token with Vertex access. The host's Application Default Credentials are also supported when running the Node server directly. Keep tokens and credential files outside version control. See [.env.example](.env.example) for optional settings.

## Development

The frontend uses React, TypeScript and Vite. The Node/Hono backend serves the built frontend, the case API and the Gemini Live WebSocket connection. PostgreSQL stores patient, case, visit and audit data. The demo binds the web port to loopback and uses local demonstration database passwords.

For the native development setup, use Node 24, run `npm ci`, `npm run db:local`, and, for an empty database, `npm run data:load`. Start the backend with `npm start` and the hot-reloading frontend with `npm run dev` in another terminal. Run `npm run verify` for rule validation, the claims check, TypeScript and the frontend build.

Use fictional patient information for demonstrations. The clinical workflow includes draft rules and citations awaiting review.
