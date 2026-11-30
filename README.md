# Sakshya

Sakshya is a voice-first clinical documentation prototype for a single hospital in India. A medical officer can describe an encounter in English or Hinglish, review the fields captured by **Antara**, and prepare a medico-legal report. Accredited Social Health Activists (ASHA workers) use the same application to document antenatal visits and follow-ups.

The core workflow starts with a spoken account and ends with a record the practitioner has reviewed. The practitioner directs navigation and saving. Antara enters dictated values into the open form, where the case-specific rules check them. For example, if an officer dictates a burn estimate of 20% and later enters 40% for the same visit, the form asks which reading belongs to that assessment.

## Quick start

With Docker and Docker Compose installed, run the following from the repository root. **No API key, Google login, or `.env` file is required to start the application.**

```sh
docker compose up
```

Open **[Sakshya at localhost:3000](http://localhost:3000)**. On first startup, Compose creates the PostgreSQL database and loads ten fictional patients, example cases and visits, and five staff profiles. The profile menu lets you switch between two medical officers, two ASHA workers, and one administrator.

**To explore without credentials**, open **Cases**, select an existing record, and inspect its visits. Then open **Reports**, choose a finalised record, and select **Print / Save PDF**. Patient registration, case forms, and the report preview work locally. Starting an Antara call or sending Antara a typed message requires the optional Google Cloud configuration below.

To stop the app, run `docker compose down`. The named database volume retains your records for the next startup.

## Try a voice-first case

Use a fictional patient and a medical officer profile for this walkthrough.

1. Open **Cases → New case**, select the patient, and choose **Burns**. Case registration includes the first visit.
2. Open **Ask Antara**, click the blob and allow microphone access. Say *“Go to Case information.”* Dictate the details for that page. Antara enters the matching values and stays there.
3. Say *“Open Visits,”* then *“Open Observations.”* With the burn estimate field visible, say *“My initial burn estimate is twenty percent.”* Inspect the captured value and its supporting words.
4. To try conflict review, change the captured 20% estimate to 40% for the same assessment. Resolve the discrepancy before advancing. If 40% came from a later assessment, record its time so both readings retain their meaning.
5. Review and save the case. Reopen the patient’s case and first visit to inspect the saved information. Finalised reports are available from **Reports** for printing or PDF export.

Medical officer workflows cover assault, road traffic injury, poisoning, burns, and sexual violence. Switch to an **ASHA worker** profile to explore the separate antenatal workflow, including observations, doses, referrals, and follow-up plans.

## Enable Antara

Antara connects to Gemini Live on Google Cloud Vertex AI through the Sakshya backend. Use a Google Cloud project with access to the configured Live model in the selected region. Audio from a live call is sent to Google Cloud for processing. Spoken replies and captions follow the practitioner’s language. Names, addresses, place names and identifiers use the practitioner’s wording. Directory searches also use that wording directly. For dictated clinical prose, Sakshya sends the field label, proposed English value and source quotation to a separate, short-lived session with the configured Gemini Live model. That session can only return a translation check. It closes after each field and uses the same project and region as the voice call. If the check is unavailable, the entry stays unchanged. These checks also consume Live model usage. Use fictional information when demonstrating the prototype.

For **Docker Compose**, copy [.env.example](.env.example) to a local file named `.env`. Set the following values on the machine running Docker.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLOUD_PROJECT` | Project ID authorised to use Vertex AI. |
| `GOOGLE_CLOUD_ACCESS_TOKEN` | A valid, short-lived access token for that project. Keep this value private. |
| `VERTEX_LIVE_LOCATION` | Region for the Live endpoint. Override the supplied default if your project uses another supported location. |
| `VERTEX_LIVE_MODEL` | Live model available to your project in that region. |

Apply configuration changes with `docker compose up -d`. Refresh an expired token before a demo and run the same command again. When running the Node backend directly, you can use Google Application Default Credentials instead. Google credentials belong on the server. Staff use the in-app profile switcher.

## How the application fits together

A **patient** can have several **cases**, and each case can have several **visits**. Patient identity and background carry across cases. Case information describes the episode, while visit records capture what was observed or done at a particular encounter. This lets a practitioner review how findings changed over time.

| Component | Responsibility |
| --- | --- |
| React, TypeScript, and Vite | Patient and staff workspaces, case and visit forms, Antara’s interface, and printable reports. [Frontend](app/src/) |
| Node.js and Hono | Record APIs, profile sessions, and the WebSocket connection between the browser and Gemini Live. [Server](server/) |
| Clinical rules and voice tools | Case-specific questions, field definitions, completeness checks, and actions available to Antara. [Clinical rules](rules/) · [Antenatal rules](server/records/antenatal.rules.json) · [Record tools](server/tools/records.ts) |
| PostgreSQL 17 | Patient, staff, case, visit, audit, and report-version data. [Database schema](migrations/0001_single_organization.up.sql) |

Compose runs two long-lived services, `demo` and `database`. A third service, `seed`, loads the fictional dataset on an empty database and then exits. Seeing `seed` exit with code 0 is expected. [Compose configuration](docker-compose.yml)

## Local development

For hot reload, use Node.js 24 and Docker for the local PostgreSQL instance. From the repository root, run the following commands.

```sh
npm ci
npm run db:local
```

On a newly created, empty development database, run `npm run data:load` once. Then run `npm start` in one terminal and `npm run dev` in another. Open the local URL printed by Vite. This development setup uses a separate database from the Compose quick start.

| Command | Purpose |
| --- | --- |
| `npm run verify` | Run rule and wording checks, TypeScript checking, and the frontend build. |
| `npm run data:check` | Check the seeded reference data in the native development database. |
| `npm run build` | Build the frontend assets served by the backend. |

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Port 3000 is already in use | Set `MLC_PORT=3001` in the local `.env`, run `docker compose up -d`, and open `http://localhost:3001`. |
| The page opens, but Antara shows a credentials message | With a keyless startup this is expected. Configure the project and token above to enable spoken and typed conversations. |
| The browser denies microphone access | Open the app on localhost, allow microphone access for that site, and start the call again. |
| The record service is unavailable | Run `docker compose ps -a`, then inspect `docker compose logs database seed demo`. The database must become healthy and the seed must finish before the app starts. |

## Prototype scope

The profile switcher is designed for local evaluation with fictional records. Clinical rules and citations are drafts pending professional review. Completeness checks flag missing fields and conflicting entries. The examining practitioner is responsible for confirming the findings and reviewing the report before signature.

## License

Sakshya is distributed under the [MIT License](LICENSE).
