# DECISIONS: MLC Voice architecture decision records

Short ADRs. **Append a new ADR to change a decision; never rewrite an old decision.** Mark the old one `Superseded by ADR-0xx`.
Each ADR: context → decision → alternatives → consequences → sources (checked 27 Nov 2026). The full rationale is in `docs/BLUEPRINT.md` section 6.

| ADR | Decision | Status |
| --- | --- | --- |
| 001 | One-container PWA: Vite + React + TS client, Hono-on-Node server, on the hackathon Docker template | Accepted |
| 002 | Wispr Flow enters as OS dictation into a focused textarea; no Wispr API | Superseded by ADR-012 |
| 003 | Family speech routed per language: Web Speech where the device test passes, else Sarvam Saaras v4 | Superseded by ADR-012 |
| 004 | Structuring = LLM structured outputs on a portable schema + local normaliser; model chosen by the eval gate | Accepted |
| 005 | Rule files = own JSON envelope with JSONLogic conditions and citations; JSON Schema only for shape | Accepted |
| 006 | Report = deterministic template → HTML print view → browser print-to-PDF | Accepted |
| 007 | Per-case SHA-256 hash chain over RFC 8785 canonical JSON | Accepted |
| 008 | "MedLEaPR-ready" = copy blocks + JSON; no login, no autofill | Accepted |
| 009 | Offline: shell, engine, report and drafts work offline; speech and LLM degrade to typing | Accepted |
| 010 | Data handling: synthetic only, redaction before LLM, no audio, design to full DPDP duties | Accepted |
| 011 | Gap answers for numbers and side parsed deterministically first, LLM second | Accepted |
| 012 | Native MediaRecorder audio → server → Google Cloud Speech-to-Text; language changes rotate segments | Accepted |
| 013 | Default structuring provider = Vertex AI Gemini through Google Cloud ADC and project billing | Accepted |
| 014 | Gemini Live is the doctor voice interface; native STT remains for gap/family paths | Accepted |
| 015 | Current Vertex structuring model uses the global endpoint | Accepted |
| 016 | Cloud SQL PostgreSQL is the durable record store; Gemini uses server-owned tools only | Accepted |
| 017 | One-call orchestration uses confirmed case/report tools and a browser-only report payload | Accepted |
| 026 | Voice and manual forms share a record, its conditional fields and its reviewed report | Accepted |
| 027 | Clinical forms use one section selection across desktop navigation, mobile navigation and voice | Accepted |
| 028 | A long call or quiet pause keeps the live relay open | Accepted |
| 029 | Stage the opening brief and save supported facts after one readback | Accepted |
| 030 | Keep one Live voice while the officer changes languages | Accepted |
| 031 | Show the newest three caption lines on the call stage and retain complete turns in Chats | Accepted |
| 032 | Archive synthetic conversations by officer and use a separate interim transcription stream for the call display | Accepted |
| 037 | Share the hospital workspace and switch named prototype accounts from the profile menu | Accepted |
| 038 | Present the signed-in practitioner’s caseload in a searchable patient table | Accepted |

## ADR-001: One-container PWA on the hackathon Docker template
**Status:** Accepted · 2026-11-27
- **Context:** Judges open a live link, and the link must keep working until 2 Dec. The dashboard asks for the codebase "On the Docker template". Microphone access needs HTTPS. The team has 2 days.
- **Decision:** One repo and one container.
  - `app/` is a Vite + React + TypeScript PWA (vite-plugin-pwa 2.0.0).
  - `server/` is a small Hono-on-Node server. It serves the built app and `/api/*`, which covers structuring, family speech-to-text and QR tokens.
  - API keys exist only in server environment variables.
  - The engine (`src/engine`) is shared by the browser and Node.
- **Alternatives:**
  - Native Android: no time, and judges need a link.
  - Next.js: SSR isn't needed, and its PWA support is awkward.
  - Separate serverless host: it may not match the Docker template.
- **Consequences:** We must read the Docker template (PROGRESS Q2) before F16. Deploy to any HTTPS Docker host the template allows.

## ADR-002: Wispr Flow as the doctor's dictation layer
**Status:** Accepted · 2026-11-27
- **Context:** Wispr's Flow API is "only available by exclusive access" ([api-docs.wisprflow.ai](https://api-docs.wisprflow.ai/quickstart)).
  - On Mac and Windows, Flow pastes into the focused field through the clipboard. On Android (OS 13+) it inserts into focused fields.
  - It "detects one language per dictation, not per word", and Hinglish must be selected by hand; it writes Hindi in Latin letters ([docs](https://docs.wisprflow.ai/articles/3191899797-use-flow-with-multiple-languages)).
  - It needs internet.
  - Free and Pro are "not HIPAA-ready", with model improvement on by default ([docs](https://docs.wisprflow.ai/articles/4218718535-hipaa-compliance-healthcare-use)).
- **Decision:**
  - The app receives plain text in one focused `<textarea>` and submits it on Done or after 2 s idle. Nothing depends on Wispr.
  - Doctors set Flow's language to Hinglish.
  - Fallback 1 is in-app Web Speech (hi-IN / en-IN) on desktop Chrome. Fallback 2 is typing.
- **Consequences:** Test Flow's paste into our textarea on day 1, on Mac and Windows.
  - Demo data stays synthetic.
  - A real deployment needs a Wispr tier with model training off and a data agreement (Growth or Enterprise), or another engine.
  - Never say "integrated with Wispr's API".

## ADR-003: Family-side speech recognition, routed per language
**Status:** Accepted · 2026-11-27
- **Context:**
  - Chrome Android supports `SpeechRecognition` (unprefixed from v139).
  - It has **no on-device recognition** on Android, and `continuous` "has no effect" there.
  - Google publishes no official list of Web Speech languages, so Indian language tags are NOT CONFIRMED.
  - Sarvam Saaras v4 officially lists 22 Indian languages plus English (`-IN` codes). It costs ₹0.49/min, has a REST limit of 30 s per request, and retention is configurable from 0 days.
  - No hosted speech-to-text service lists **Bhojpuri**.
- **Decision:**
  - Run the 30-minute device test (blueprint section 6) on 2-3 Android phones.
  - Languages that pass on at least 2 of 3 phones use Web Speech (₹0), restarted after each utterance.
  - All other languages record with MediaRecorder and go through our server to Sarvam (`saaras:v4`, transcribe mode, workspace retention 0 days).
  - Bhojpuri is captured as `hi-IN` and labelled "Hindi/Bhojpuri (auto-transcribed)". Never claim Bhojpuri support.
  - Read-back always appears on screen. Spoken read-back only if a native voice exists, never an English voice reading Hindi.
- **Alternatives:**
  - Web Speech only: language support unverified, and audio may go to Google's servers.
  - Google Chirp 3 ($0.016/min; us/eu regions).
  - ElevenLabs Scribe v3: zero retention only on Enterprise.
  - Self-hosted Indic-Transcribe: needs a GPU.
- **Consequences:** Check that Sarvam accepts MediaRecorder's webm/opus output. If not, encode WAV in the browser. The relative's notice names where the audio goes.

## ADR-004: Structuring with portable structured outputs + local normaliser
**Status:** Accepted · 2026-11-27
- **Context:** All three providers constrain JSON to a schema, but they differ:
  - Claude: `output_config.format` json_schema is stable, max 16 union types, no min/max.
  - Gemini: use `responseFormat`; `responseSchema` is deprecated, and unsupported keywords are silently ignored.
  - OpenAI: `text.format` strict; every field required.
  - None of them enforce business rules.
- **Decision:**
  - One provider-portable schema, `schemas/llm_structuring.schema.json`: every field required, `additionalProperties:false`, no min/max/oneOf/$ref, 4 unions, `"not_stated"` sentinels.
  - Every filled field needs an evidence quote.
  - `src/engine/normalize.ts` turns sentinels into null, normalises enum case, and **drops any value whose quote is not in the narration** (whole words, at least 3 characters) **or does not state that value**: the side word, the number (Hinglish number words, mm converted, inches refused), the nature keyword, the s.116 clause. The stated injury count and "no other injuries" need quotes too. Ajv then validates against `schemas/wound_table.schema.json`.
  - Temperature 0, one call per narration.
  - The model is chosen by the eval gate (`eval/thresholds.json`). Candidates are Claude Haiku 5.5, Gemini 2.5 Flash-Lite or 3.x Flash-Lite, and gpt-6-luna. Hallucinated fields must be 0.
- **Alternatives:**
  - Free-text extraction plus regex: brittle with Hinglish.
  - The internal schema sent to the LLM as is: breaks Claude's union cap, and min/max aren't supported.
- **Consequences:** `test('LLM schema stays provider-portable')` guards the schema. A provider switch is a config change plus an eval run.

## ADR-005: Rule-file format
**Status:** Accepted · 2026-11-27
- **Decision:**
  - `rules/<form>.v<semver>.rules.json` uses our own envelope: `id, scope (case|wound|history), severity (block|warn), when / require / require_any / assert, message, gap_question, citations[{source, pinpoint, verified}]`.
  - It has a `sources` table and a `changelog`.
  - Conditions are **JSONLogic** (json-logic-js 2.0.5): no `eval`, data only, runs in the browser and Node, with Python ports.
  - JSON Schema 2020-12 (Ajv 8.20.0) checks shape only.
  - `npm run check:rules` validates every file.
- **Alternatives:**
  - JSON Schema alone: per-rule citations and gap questions are awkward.
  - json-rules-engine 7.3.1: async and heavier.
  - CEL: most readable, but the JS implementations are young (cel-js 8.0.0; @bufbuild/cel 0.6.2 beta).
  - OPA/Rego v1.20.1: needs a Wasm toolchain; overkill.
- **Consequences:**
  - Legal pinpoints stay `verified:false` until a forensic faculty member signs off.
  - Swapping forms means a new file (dog bite = F17).
  - A faculty review view is generated from the file (F26).

## ADR-006: Report generation
**Status:** Accepted · 2026-11-27
- **Decision:**
  - A deterministic template over the confirmed table produces an HTML print view, and `window.print()` makes an A4 PDF. Blink shapes Indic text with HarfBuzz.
  - Self-host Noto Sans Devanagari and Tamil, cached by the service worker.
  - Plain anatomical words (front/back), injuries numbered head to toe, the opinion listing each injury's nature, and the BNS s.116 clause for grievous injuries (AIIMS Rishikesh SOP).
  - "Alleged history (as given by <name>, <relation>)" goes in its own section, with the original text and a labelled machine translation.
  - We hash the canonical JSON of the report, not the PDF bytes, because print PDFs aren't byte-reproducible.
- **Alternatives:** pdf-lib 1.17.1 and jsPDF 4.2.1 have unresolved Hindi shaping issues. @react-pdf/renderer 4.9.2 supports Indic text only partly. LLM-written prose would let hallucinated findings in.

## ADR-007: Tamper-evident audit log
**Status:** Accepted · 2026-11-27
- **Decision:**
  - Each case keeps an append-only event list. Each event's hash is `h_i = SHA-256(h_{i-1} ‖ JCS(event_i))`, using WebCrypto `subtle.digest` (HTTPS only) and RFC 8785 canonical JSON.
  - Events: `narration_received, structured, value_dropped, field_changed{old,new,source}, gap_answered, history_received, history_attached, finalised`.
  - `verifyChain()` checks the chain, and the report prints the head hash and the algorithm.
- **Why not Merkle (RFC 9162):** one case, one writer. A chain is enough.
- **Claims:** "Every edit is timestamped and hash-chained, which supports a BSA s.63(4) certificate (Part A asks for the hash value and algorithm). The doctor still signs." Never say tamper-proof or court-proof. A pre-filled Part A draft is P1.

## ADR-008: MedLEaPR-ready export
**Status:** Accepted · 2026-11-27
- **Context:** MedLEaPR has no public API and no public field schema.
- **Decision:**
  - One copy button per report section, in SOP order, plus a JSON export.
  - Map to MedLEaPR's real form only after seeing a sample (ask a casualty MO).
  - No automated login. Browser autofill only with written state approval (P2).

## ADR-009: Offline and fallback behaviour
**Status:** Accepted · 2026-11-27
- **Decision:**
  - A service worker (Workbox via vite-plugin-pwa) caches the shell, rule files and fonts.
  - Cases and the audit chain live in IndexedDB (`idb`).
  - The engine, gate, manual table entry and report all work offline.
  - The LLM and family speech need a network; queued work retries on the `online` event, because Background Sync isn't on Safari or Firefox.
  - Each failure shows a plain message and the typed path into the **same** gate.

## ADR-010: Data handling (DPDP) and the demo
**Status:** Accepted · 2026-11-27
- **Decision:**
  - Synthetic data only, with a visible banner.
  - Redact names, phone numbers, MLC numbers and addresses before any LLM call.
  - No audio kept. Sarvam retention set to 0 days. Paid API tiers only.
  - QR token: random 128-bit, single use, expires in 30 min, no personal data in the URL.
  - Demo cases auto-delete after 24 h.
  - The family notice is shown in the speaker's language (Act s.5(3): English or an Eighth Schedule language).
- **Basis:**
  - DPDP Rules 2025 (G.S.R. 846(E), 13 Nov 2025): most duties start about 13 May 2027.
  - Rule 6: encryption, access control, logs kept 1 year.
  - Rule 7: breach details to the Board within 72 h.
  - The s.17(1)(c) exemption still keeps s.8(1) and s.8(5), so we design to the full duties.
- **Claims:** "Built for DPDP", never "DPDP-compliant".

## ADR-011: Parsing gap answers
**Status:** Accepted · 2026-11-27
- **Decision:**
  - Deterministic parsers run first:
    - Sizes: "4 by 1", "chaar by ek", dhai = 2.5, dedh = 1.5, saadhe X = X.5, "point", mm → cm.
    - Side: left/right/baayan/daayan, Devanagari.
    - Enums: a direct match.
  - If no parser matches, call the LLM with a one-field schema, under the same evidence rule.
  - Ambiguity, such as both sides heard or a non-cm unit, is re-asked; never guessed.
- **Consequences:** These parsers get their own unit tests, built from the gold set's misheard-number cases.

## ADR-012: Native microphone capture with Google Cloud Speech-to-Text
**Status:** Accepted · 2026-11-28 · Supersedes ADR-002 and ADR-003
- **Context:** The product must work without Wispr Flow or browser-specific Web Speech support. The team already uses Google Cloud credits, and Google officially supports synchronous recognition, WebM/Opus input, `hi-IN`, `en-IN`, and the family-language tags in the product.
- **Decision:**
  - Capture audio with the browser's native `getUserMedia` and `MediaRecorder` APIs using WebM/Opus.
  - Send each completed segment to `/api/stt`; only the Node server calls Google Cloud Speech-to-Text.
  - Authenticate with the Google Cloud service account attached to the deployed container. For local testing only, accept a short-lived `GOOGLE_CLOUD_ACCESS_TOKEN` environment variable. Never expose credentials to browser code.
  - A language change finalises and transcribes the current segment, preserves its transcript, then immediately starts a new segment on the same microphone stream with the new BCP-47 language tag.
  - Do not retain audio. Typing remains the fallback.
- **Alternatives:** Web Speech is inconsistent across browsers; Wispr requires another installed product; a second speech vendor fragments billing and data handling.
- **Consequences:** Cloud Speech-to-Text must be enabled for the Google Cloud project, and the runtime service account needs permission to consume the API. Raw audio reaches Google Cloud before text redaction, so every notice must say so.
- **Sources:** [Google synchronous recognize REST](https://cloud.google.com/speech-to-text/docs/reference/rest/v1/speech/recognize), [WebM/Opus encoding support](https://cloud.google.com/speech-to-text/docs/encoding), [supported languages](https://cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages), [ADC authentication](https://cloud.google.com/speech-to-text/docs/v1/authentication).

## ADR-013: Vertex AI Gemini for automatic structuring
**Status:** Accepted · 2026-11-28
- **Context:** Speech and application hosting use Google Cloud credits and ADC. Requiring a separate Gemini Developer API key duplicates credentials and bypasses the chosen Google Cloud project billing path.
- **Decision:** Default automatic structuring to Vertex AI Gemini `generateContent` in `us-central1`, authenticated with the same server-side Google ADC token and project as Speech-to-Text. Keep the portable JSON response schema, exact-quote normaliser and deterministic completeness engine unchanged. Retain the Gemini Developer API adapter only as an explicit `gemini-api` fallback.
- **Consequences:** Enable the Vertex AI API and grant the runtime identity the least-privilege Vertex AI User role. The browser never receives tokens. Local development starts the server with a short-lived ADC access token; deployed Google Cloud runtimes use their attached service account.
- **Sources:** [Vertex AI structured output](https://cloud.google.com/vertex-ai/generative-ai/docs/multimodal/control-generated-output), [Vertex AI authentication](https://cloud.google.com/vertex-ai/docs/authentication).

## ADR-014: Gemini Live as the doctor voice interface
**Status:** Accepted · 2026-11-28 · Supersedes ADR-012 for doctor narration only
- **Context:** The primary doctor experience must be a low-latency voice conversation with natural Hinglish/English code-switching, not a language-select-and-upload transcription form. Google lists `gemini-3.8-live` as the current generally available recommended Live model. Live API authentication is server-to-server only.
- **Decision:**
  - Stream raw 16-bit mono PCM at 16 kHz from the browser to `/api/live`, then relay it over an authenticated Vertex AI WebSocket to `gemini-3.8-live` in `us-central1`.
  - Keep ADC and bearer tokens on the Node server. Require a same-origin browser WebSocket, validate bounded base64 audio chunks, and cap sessions below Google's 10-minute default.
  - Enable verbatim input transcription with `hi-IN` and `en-IN` hints, native audio acknowledgement, server voice-activity detection and interruption. Do not expose a manual language switch.
  - Live only captures and acknowledges. The existing structured-output adapter, exact-evidence normaliser and deterministic rules engine still structure, validate and gate the report.
  - Keep the segmented Google Cloud Speech-to-Text path for gap answers and the family flow until those features receive their own Live migration and device evidence.
- **Dependency:** Add `ws` for the Node WebSocket client/server bridge because Hono's Node adapter requires it; no browser credential or new cloud vendor is introduced.
- **Consequences:** Raw audio reaches Google Cloud before text redaction, so the synthetic-only cloud notice remains mandatory. Typing remains a fallback. The relay must run behind HTTPS/WSS in deployment.
- **Sources:** [Live API overview](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api), [WebSocket tutorial](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api/get-started-websocket), [Gemini 3.8 Live guide](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/guides/gemini-3-8-live).

## ADR-015: Current Vertex structuring model on the global endpoint
**Status:** Accepted · 2026-11-28 · Supersedes the model and location in ADR-013
- **Context:** `gemini-2.5-flash-lite` retired on 20 October 2026 and returns 404. A live request against this project's Vertex AI credentials confirmed the current structured-output model.
- **Decision:** Default automatic structuring to `gemini-3.5-flash-lite` at `locations/global` through `aiplatform.googleapis.com`. Keep the same response schema, exact-evidence normaliser and deterministic completeness rules.
- **Consequences:** Deployments can override the model/location through existing server-only environment variables. The default no longer points at a retired model. On the current Google Cloud free-trial billing account, both 3.5 and 3.1 inference return HTTP 403 requiring an eligible paid billing account; do not silently fall back to a retired model.
- **Sources:** [Vertex AI structured output](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/control-generated-output), [Vertex AI locations](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations).

## ADR-016: PostgreSQL longitudinal records with server-owned voice tools
**Status:** Accepted · 2026-11-28
- **Context:** Browser IndexedDB drafts and in-memory QR tokens cannot provide authorized cross-device patient history, case search, evidence custody or durable audit activity. Gemini must help the doctor review and update records without receiving database credentials or unrestricted query access.
- **Decision:**
  - Cloud SQL for PostgreSQL is the production database. The Node server uses the `pg` driver with parameterized SQL; schema changes are immutable numbered migrations.
  - Every clinical row carries `hospital_id`. The server resolves an authenticated hospital role before querying, and PostgreSQL row-level security supplies a second tenant boundary.
  - Production uses private networking, IAM database authentication, bounded connection pooling, regional high availability, automated backups and point-in-time recovery. Secrets never enter the browser.
  - Local development and automated unit tests may use an in-memory repository containing synthetic records only. Production fails closed when PostgreSQL or verified identity is unavailable.
  - Gemini Live receives allowlisted function declarations. The server executes bounded search/summary/gap tools; confirmed writes are blocking, idempotent, authorized, validated and appended to the audit chain in the same transaction.
  - The case UI becomes one continuous voice workspace after the browser-required Start action. Transcript, context and final review remain visible for safety and accessibility, but the doctor does not navigate forms or pages during capture.
- **Alternatives:** Direct Gemini-to-SQL access is unbounded and unauditable. Firestore makes relational case/evidence constraints and tenant reporting harder. Browser-only storage cannot support shared records. A screen-first CRUD application contradicts the voice-first workflow.
- **Consequences:** Add `pg`; run PostgreSQL migration integration tests in Docker/CI; retain typed/manual fallback when Live is unavailable. Real hospital onboarding, live EHR/ABDM/CCTNS/MedLEaPR integration and real patient data remain out of scope until governance and contracts exist.
- **Sources:** [Cloud SQL production setup](https://docs.cloud.google.com/solutions/setting-up-cloud-sql-for-postgresql-for-production), [Cloud SQL connection options](https://docs.cloud.google.com/sql/docs/postgres/connection-options), [Gemini Live function calling](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api/configure-gemini-capabilities).

## ADR-017: Confirmed one-call orchestration and browser-only fixed report
**Status:** Accepted · 2026-11-28
- **Context:** The voice workspace must create a case and generate its fixed report without page navigation, while keeping identifiers and the rendered record out of Gemini tool responses.
- **Decision:** Add bounded `create_case` and `generate_fixed_report` tools to the existing server-owned gateway. Both require explicit confirmation with an exact quote from the current call. Case creation uses an opaque patient reference and an idempotency key. Report generation runs only after the deterministic rules engine reports zero blockers.
- **Boundary:** The relay sends Gemini only `{report_ready:true}`. The same-origin browser receives the escaped deterministic report HTML for passive review; it is never echoed upstream. Failed, ambiguous, incomplete or unconfirmed calls do not change the workspace state and are re-asked aloud.
- **Alternatives:** Client-generated reports would require sending full case data to the browser. Returning report HTML to Gemini would disclose unnecessary record content. Allowing the model to decide completeness would violate the deterministic gate.
- **Consequences:** Local synthetic sessions use the in-memory authorized gateway. Production Live record tools remain fail-closed until the WebSocket session is bound to a verified hospital identity. The doctor still reviews and signs the generated record.

## ADR-018: Keep the voice workspace mounted across dashboard views

**Status:** Accepted

Dashboard destinations use URL fragments, including the read-only rule library. The assistant retains its session and transcript across directory navigation and browser history. The standalone rule-review route remains available to existing callers.

## ADR-019: Use server-side Google Application Default Credentials for Gemini Live

**Status:** Accepted

The server uses google-auth-library to obtain and refresh tokens for each new Live connection. Local development can use the configured ADC quota project. An explicit project or a supplied short-lived token retains precedence. Credential lookup is lazy so the dashboard starts without cloud access. Audio and record tools continue to use the existing same-origin relay.

## ADR-020: Generate both read-only libraries from the bundled rule files

**Status:** Accepted

The dashboard and standalone review route share one rule-file catalogue discovered at build time. Search and severity filters run locally over the rule text and its cited sources. The rules engine continues to evaluate the original files independently of any library selection or filter.

## ADR-021: Confirm the opening brief and register new synthetic patients at case creation

**Status:** Accepted

The voice relay supplies India-local time context and asks for a free opening brief. Case creation records the patient identifier and confirmed arrival in the checklist in the same operation. A new synthetic identity and its case are written together. A retry reuses the result. Local time input uses Asia/Kolkata. Absence of speech never authorises a write.

## ADR-022: Antara is the default conversation workspace

**Status:** Accepted

Antara opens on the existing root route. The session stays mounted when the officer opens records or rules through the compact view switcher or the allowlisted navigation tool. Spoken and typed turns share one transcript. Typing can start a call with the microphone off. Synthetic workspace identification remains in the header.

## ADR-023: Keep one contextual Antara call across the clinician workspace

**Status:** Accepted

Antara is the first sidebar destination. The call stage displays the current exchange and Chats stores speaker-labelled synthetic transcripts per conversation in the browser. Page context travels separately from clinical evidence. The relay exposes only bounded view state, redacted synthetic directory summaries and bundled rule metadata. Navigation completes after the browser reports the requested destination and optional filter. The family narration route remains separate from the clinician workspace.

## ADR-024: Save confirmed workflow reports with the patient and case

**Status:** Accepted

Final confirmation renders the fixed workflow template from the server's case record. A single transaction saves the report, appends its audit event and marks the case finalised. Opening the report reads the saved snapshot. Both the report index and patient profile use the same hospital-scoped record service. The official record still requires the medical officer's signature.

The local synthetic demo can use a dedicated loopback PostgreSQL container and named volume. Its credentials stay outside the repository. An unconfigured workstation can start with in-memory synthetic records. Production retains its separate Google identity and database configuration.

## ADR-025: Keep spoken evidence and live case notes in sync

**Status:** Accepted

The voice gateway resolves a confirmed India-local timestamp against the officer's original date and clock expressions. A separate date quote can support a clock from another turn. The audit keeps the original spans. Unresolved or conflicting times require clarification. The browser displays provisional excerpts as speech arrives and receives a separate snapshot of confirmed workflow fields after a record tool succeeds. Only missing requirements and tool acknowledgements are returned to the model by those writes.

## ADR-026: Share clinical records across form entry and Antara

**Status:** Accepted

Form controls use the same case fields, conditional rules, hospital scope and fixed report templates as the voice gateway. Each manual save records its source and checks the previously observed field value. Finalisation checks the reviewed audit head. A voice session can bind the open record to a scoped case reference. Switching input methods preserves the record and its edit history.

An antenatal encounter has its own documentation rules and visit report. A subsequent visit can reuse the patient and pregnancy reference. Observations, doses and referrals belong to the visit where they were reported. Programme guidance informs the synthetic fields, and review with frontline workers remains necessary before clinic use.

## ADR-027: Present the same form sections on desktop and phone

**Status:** Accepted

The register groups each patient's name and reference, with separate record type and status columns. The editor places the patient, status and encounter reference above the section being edited. Desktop section buttons and the phone section picker both update the selection shared with Antara. Saved counts use persisted fields, and the review screen uses the same section order as entry. This keeps context stable when moving between voice, touch and keyboard.

## ADR-028: Keep calls open during documentation pauses

**Status:** Accepted · Supersedes the local session cap in ADR-014.

The relay keeps each working connection open until the officer ends the call or the browser or upstream connection closes. After a quiet interval Antara checks in once and waits for fresh officer input. Elapsed time and silence do not end a call or confirm a clinical write.

## ADR-029: Confirm the clinical brief once per reviewed version

**Status:** Accepted

The gateway stages fields from the officer's narration and returns the field paths it could support. A scoped review reference identifies the proposal. Approval must follow staging; mixed replies with corrections return to review. A save reuses per-field evidence, optimistic checks and audit events. A replay returns the previous receipt. Existing values stay available, and the rules engine supplies the remaining requirements. Report generation requires a subsequent confirmation. Date references such as “the same day” can use an unambiguous original date from the adjacent sentence in the same officer turn.

## ADR-030: Follow the speaker’s language within a single Live call

**Status:** Accepted

Use Kore for the session and leave the output locale and input language hints unset. Vertex detects the spoken language and returns verbatim transcription. Antara follows language changes, uses feminine self-reference where appropriate and keeps quoted words attributed to their original speaker. Tool messages may be in English or Roman Hindi; Antara voices questions in the conversation language. Approval of a staged brief still requires an explicit whole reply recognized by the server. Regional-language phrasing and accent quality need listening checks with local speakers.

[Vertex language and voice configuration](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api/configure-language-voice) · [Vertex Live transcription reference](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/models/live-api)

## ADR-031: Separate the live caption from the conversation archive

**Status:** Accepted

Antara’s home offers voice and chat history. During a call it offers hangup and microphone mute. The caption shows the tail of the current speaker’s turn at the actual display width, including incoming partial speech. Chats keeps the complete final turns. Medical record pages retain their typed fallback and the forms page can show live case notes.

The microphone waveform measures the PCM blocks used by the existing audio capture. The decorative 3D surface uses WebGL with a CSS fallback. Reduced motion keeps a still sculpture and a simple input indicator. Neither rendering path stores microphone audio.

## ADR-032: Save the conversation and diagnose unanswered turns

**Status:** Accepted

PostgreSQL archives finalized synthetic chats, turn timestamps, tool result codes, errors and connection close events under the authenticated hospital and officer. A local copy survives disconnection. Existing browser-only chats are imported in the single-officer synthetic demo. Older snapshots cannot replace longer saved transcripts. Historical chats have only the timing and diagnostic information originally captured.

The conversation model can hold its first transcription until the end of a long phrase. A second, separately billable Vertex Gemini 3.5 Transcribe Live stream produces interim display text from the same microphone. Clinical tools continue to use the conversation model’s original evidence. The officer’s signal appears around the 3D sculpture. A quiet interval after unanswered speech asks the assistant to respond, while a denied write returns a clarification immediately.

## ADR-033: Carry patient registration across visits and snapshot the clinical encounter
**Status:** Accepted
Use one national documentation baseline across the six supported workflows. Each visit stores its own observations, account and consent. Confirmed reusable identity fields also update patient_identity in the same transaction. The next visit takes a snapshot. Hospital-specific registration fields are offered when applicable, with additional deterministic report checks for a selected BNSS section 184 examination. The Patients and Case history views now read the hospital register. The local teaching database can replace case records transactionally on explicit request while retaining voice chats. The programme and legal source map lives in docs/research/indian-hospital-record-fields.md.

## ADR-034: Let a deterministic ledger control questions and draft completion
**Status:** Accepted · 2026-11-29 · Supersedes ADR-029's whole-brief approval loop

Antara may place exact-evidence-backed values into an auditable draft without asking the officer to confirm each field or repeat the brief. A server-owned ledger records every required field as proposed, filled, missing, conflicting or inapplicable and records the evidence revision at which a question was asked. Gemini may phrase only the single field selected by that ledger. It cannot repeat an unchanged question, skip to another field while an answer is pending or unlock a failed write without relevant new officer input.

When all deterministic blockers are resolved, the draft enters review and Antara stops asking questions. The medical officer may correct the visible form, then gives one explicit submit/finalise instruction. That instruction rechecks the rules and reviewed audit head, creates the fixed report snapshot and locks the record. Exact evidence, idempotency, role authorization and the hash-linked audit remain mandatory for every voice or manual draft change.

## ADR-035: Link clinical navigation to the saved patient and responsible officer
**Status:** Accepted · 2026-11-29

Use the patient ID, case ID and existing responsible doctor foreign key for hospital workspace navigation. A signed report reopens by case ID. The responsible account and the clinician recorded in the examination are distinct facts. Administrative assignment and display changes cannot rewrite the clinician attribution or contents of an archived report. Older reports can render a print layout derived from their archived text.

## ADR-036: Bind the register and Antara to the active practitioner

**Status:** Accepted · 2026-11-29

The admin workspace manages the hospital’s medical officers and ASHA workers. Practitioner access follows patient registration or a previously assigned encounter within that hospital. Each practitioner may read and edit only records in their own workflow and caseload. Direct links, collection endpoints, manual edits and Antara use the same repository boundary. The existing internal database role `doctor` is labelled Medical officer in the application. The `asha` role owns antenatal visits.

The local prototype exchanges a role selection for an opaque server-side session associated with one synthetic account. Changing role revokes that session and disconnects its live voice call. Production derives roles from verified staff identities. The ASHA register is based on the NHM village register and follow-up diary. [NHM Handbook for ASHA Facilitators](https://nhm.gov.in/images/pdf/communitisation/asha/Handbook_for_ASHA_Facilitators.pdf)

## ADR-037: Use one hospital shell with named staff profiles

**Status:** Accepted · 2026-11-29

All three roles share navigation, account controls and an Assistant entry. The local prototype offers active named accounts from the profile menu. Selection binds Antara, the register and drafts to the selected staff identity. The admin Assistant supports staff commands and has no clinical or conversation access. Production continues to derive identity from verified sign-in.

Administrators can deactivate, reactivate or remove staff. Removal retires the directory entry and revokes account access while preserving the user and every attributed encounter. Staff portraits and demonstration names are fictional.

## ADR-038: Present practitioner caseloads as a patient table

**Status:** Accepted · 2026-11-29

The patient panel uses the signed-in practitioner's caseload and existing encounter register. Its name search, record filter, sort order and patient count cover the full personal list before display pagination. Clinical record status describes documentation progress. A separate Add patient dialog uses the existing duplicate lookup and registration flow. The directory endpoint returns the identity and demographics required by the panel and is restricted to active medical officers and ASHA workers.

## ADR-039: Medical officers manage staff; new records open in a right-side drawer

**Status:** Accepted · 2026-11-29 · Supersedes the staff-management part of ADR-036 and ADR-037

Only an active medical officer (database role `doctor`) can add, edit, deactivate or remove medical officers, admins and ASHA workers. The route checks, both officer directories and the `medical_officers` row-level policies (migration 0010, `app_can_manage_staff`) enforce the same rule. Admins keep read-only staff lists and hospital-profile edits; ASHA workers cannot reach the staff lists. Admin profiles are a third staff list (`staff_kind = 'admin'`), so a medical officer can add an admin. No one can deactivate or remove their own profile.

New case, new patient and new staff forms open in a non-modal right-side drawer whose state is held in the URL hash (`panel=…`). A new case first selects or saves the patient, then records the encounter, then opens the case form, so the patient is in the register before any case detail exists. When Antara opens or creates a case, the case form opens in the same drawer and a compact Antara strip keeps the call controls beside it. The workspace uses a white grouped sidebar, a light canvas and blue actions (`app/src/clinic.css`).

## ADR-040: Model records as Patient → Case → Visit with one staff table and a care team

**Status:** Accepted · 2026-11-29 · Supersedes the one-encounter-per-case storage of ADR-033 and the personal caseload scope of ADR-036

**Context.** Each new record created both an encounter and a case, so a second visit for the same incident became a second case with a new MLC number. All sections lived in one `mlc_cases.case_details` JSON object, so patient details were copied into every case and drifted. Staff were split across `role_assignments` and `medical_officers`. Patients were visible only to the person who registered them, so search-first registration missed patients registered by colleagues and created duplicates. Patient registration and edits had no audit trail because `audit_events.case_id` is required.

**Decision.**
- **Staff.** `staff` (user, hospital, role `medical_officer` | `admin` | `asha`, designation, active, removed) replaces both staff tables. `medical_officer_details` holds registration number, registering council and qualification. `asha_areas` holds the village or ward an ASHA worker serves. There is no separate doctor entity; external doctors are free text on visits and referrals. Only an active medical officer manages staff (`app_can_manage_staff`, ADR-039).
- **Patient register.** One register per hospital: `patients` and `patient_identity` (name, sex, date of birth or `age_years` + `age_recorded_on` + `age_is_estimate`, phone, address, identification marks, relatives, occupation, district, state), `patient_background` (past illness, medications, allergies) and `patient_audit_events` (hash chain). Name, sex and age-or-date-of-birth are mandatory at registration.
- **Access.** Every clinical staff member can search the whole register, but search returns only name, age, sex and hospital number. The clinical record opens only through `care_team` (patient, staff, reason `registered` | `assigned` | `referred`). A referral to a medical officer adds them to the care team. Admins see no clinical data.
- **Cases.** `cases` covers one incident (the five MLC types, with an MLC number) or one pregnancy (with an RCH/pregnancy reference), with a responsible staff member and status. Case-level tables: `case_incidents`, `police_intimations`, `injuries`, `consents` and `evidence_items` (each with `visit_id` and `staff_id`), `custody_transfers`, `report_versions` (`provisional` | `final` | `supplementary`, signed only by an active medical officer) and `case_audit_events`.
- **Visits.** `visits` (case, arrival, place, seen-by staff) with `visit_observations`, `injury_findings` (a case injury as seen at this visit, constrained to the same case), `visit_doses`, `visit_actions` and `referrals`.
- **Reset.** Migrations 0011–0014 drop `encounters`, `mlc_cases` and the unused section tables instead of converting them. This is acceptable only because every stored record is synthetic (AGENTS.md); a deployment holding real data would need a data migration. The local demo database is wiped, including staff, and no longer seeds training records; a bootstrap command creates the first synthetic medical officer.

**Consequences.** Rules, form fields, Antara tools and screens move from JSON paths to entity sections (plan Tasks 27–37). Signed reports keep a frozen copy of patient details, so later patient edits never change a signed report. `acceptance/data_model.test.ts` fixes the table names and relationships.
