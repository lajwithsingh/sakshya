# MLC Voice — Product & Engineering Blueprint

Nov 27, 2026 · @Lajwith Singh

## Assumptions and flags on the report

We build one flow end to end and submit by 9 pm IST on 29 Nov 2026, then harden it for the 13 Dec finale. Every assumption below is ours, made instead of asking.

**Assumptions**

1. Times are IST. Work starts Fri 27 Nov at about 6 pm, so Round 2 has roughly 54 hours.
2. Team roles: **A** owns the rules engine, rule files and evaluation; **B** owns the doctor app and report; **C** owns the family QR flow, user research and the demo video. Rename freely.
3. The product, positioning, evidence and numbers are fixed by the research report ("MLC Voice moat and patient tracks", 27 Nov 2026). This blueprint adds how to build and prove it.
4. The Round 2 problem statement is the same for every team. If it pulls in another direction, the product stays fixed and the pitch maps to it (section 9, hour 0).
5. Demo hardware: the doctor dictates on a laptop with Wispr Flow set to Hinglish; the relative uses a mid-range Android phone with Chrome.
6. Form for Round 2: one generic injury report built from the AIIMS Rishikesh (2025) and AIIMS Rajkot (2024-25) SOP field lists. State proformas come only after a forensic faculty member signs them off.
7. Synthetic data only, everywhere: no real patient, no real audio, no MedLEaPR login.
8. User testing: the team can reach 3-5 MBBS interns or casualty residents through college contacts, in person or by video call.
9. Stack: a TypeScript PWA on a free HTTPS host, with serverless functions holding API keys. The LLM provider is chosen by the eval set, not by taste.
10. Paid API tiers for the deployed demo, even with synthetic data, so no content is used to train a vendor model.

**Flags on the report** (places we think need a fix or a caveat)

- The 5-line answer says one family account fills "four things"; section 2 says "three documents". Pitch it as three documents plus two eligibility checks (PM-RAHAT, hit-and-run).
- DPDP s.17(1)(c) covers processing "in the interest of" preventing or prosecuting offences. Whether it covers a hospital-run, family-facing QR flow is unsettled. (opinion) Design as if full DPDP duties apply.
- The ₹0 Web Speech line hides a data flow: Chrome's recognition may send audio to a server (MDN). Say so in the relative's notice.
- "Hinglish to formal legal English" should not mean an LLM writing prose. (opinion) The LLM fills structured fields with source quotes; a fixed template writes the English. That is what keeps hallucinated findings out of a legal document.
- The Track 1 rule "MLD-IP needs an Accident Register Number" depends on how Form VI expands MLD-OP/MLD-IP, which the report itself lists as unverified (item 7). Keep it out of P0.

Found during this research (sources in sections 6 and 11):

- **Bhojpuri.** No hosted speech-to-text service lists Bhojpuri (Sarvam, Google Chirp 3, ElevenLabs, Deepgram, AssemblyAI). Stop saying relatives "narrate in Bhojpuri". Capture it as Hindi and label it.
- **Wispr.** "No public Wispr API" holds in practice: a Flow API exists but is "only available by exclusive access". The hackathon page says Flow handles mid-sentence switching; Wispr's own docs say one language per dictation. Follow the docs.
- **Cost.** "Under ₹1 a report" holds only when family speech uses the free browser route. With Sarvam for 2 minutes of family audio it is about ₹1.10 before GST, which matches the report's own stack C variant (₹1.09).
- **Prices.** The report uses gpt-6-luna at $0.05/$0.25; OpenAI's models page shows $0.10/$0.50. Gemini 2.5 Flash-Lite ($0.10/$0.40) is now superseded by 3.x Flash-Lite but still served. Re-check both on pitch day.
- **Deadline.** The public page says "29 Nov Submit your build"; the dashboard says "Your 3-day build 27-30 Nov". No time of day is public. Plan for 29 Nov.
- **Required fields.** The AIIMS Rishikesh SOP uses "Dangerous to life", lets the opinion be reserved, and asks the doctor to "Specify the clause of Section 116 BNS" for a grievous injury. Add that clause to the report's "site, type, size, nature" list; rule R-W10 enforces it.

## 1. Ten-line summary

1. **Build first:** one flow. Hinglish narration becomes a wound table. A rules engine blocks Finalise until every wound has site, side, type, size, depth, nature, and the BNS s.116 clause if grievous. The doctor fills gaps by voice, and a fixed template writes the report. The relative's QR account goes in its own section.
2. **The AI never decides completeness.** The LLM fills only fields it can quote from the narration. Anything unquoted, or quoted but not stating that value, is dropped and the engine asks the doctor. The eval gate fails a model run on any hallucinated field, missed wound or wrong side.
3. **Stack:** one container, Vite + React + TypeScript PWA plus a Hono server, on the hackathon Docker template, over HTTPS. Engine, gate, report and hash chain run offline in the browser.
4. **Voice:** the doctor dictates through Wispr Flow set to Hinglish, used as a keyboard. Family speech uses Web Speech where a 30-minute phone test passes, otherwise Sarvam Saaras v4. Bhojpuri is captured as Hindi and labelled so.
5. **Already built:** the starter kit has the rules engine, a cited rule file, 20 synthetic gold cases, a scorer with gates, and CI. `npm run verify` passes 54 tests.
6. **Tonight:** read the Round 2 problem statement and the Docker template, push the kit, deploy the skeleton, and pick the LLM by eval. Scope freezes Sat 28 Nov at 9 am; submit by 9 pm on Sun 29 Nov.
7. **Prove it:** two test rounds of 3 doctors and 3 relative stand-ins. Report unaided completion with 95% intervals and SUS; never an accuracy percentage.
8. **How to work:** in Claude Code, plan mode, then test first, then build. `npm run verify` runs as a Stop hook. One feature per worktree, one commit per feature.
9. **How to hand off:** `AGENTS.md` is the single source of truth. Codex, Antigravity, Cursor and Copilot read it natively, Claude Code through `@AGENTS.md`, and Gemini CLI through one setting. Living state is in `PROGRESS.md`, `features.json`, `DECISIONS.md` and `SESSION_LOG.md`.
10. **Every session:** start with `scripts/init.sh` and end by updating the four state files. A feature passes only when a test proves it. When files and code disagree, code plus tests win.

## 2. Product rules from top companies

Fifteen rules, each from a primary or insider source, checked 27 Nov 2026. Together they say: write the outcome first, fix the metrics before testing, make the AI's limits visible, and prove it with small tests reported honestly.

**Our tenets** (rule 2; each has an opposite a sensible team might choose):

1. The doctor is the author. Nothing enters the report that the doctor did not say and confirm, even if that is slower.
2. Completeness before speed. A blocked report beats a fast, incomplete one.
3. The family's words stay theirs: labelled, separate, never "improved".
4. Keep less. No raw audio, no real data, nothing the demo does not need.
5. Show the real thing. Wizard-of-Oz is for tests only, and is labelled as such.

| # | Rule | How MLC Voice applies it | Source |
| --- | --- | --- | --- |
| 1 | Work backwards: write a one-page press release and an FAQ of five pages or less before building, with the hard questions in the internal FAQ. | Section 3 is our PR/FAQ. Reread it before any scope change. | Amazon, [An insider look at Amazon's culture and processes](https://www.aboutamazon.com/news/workplace/an-insider-look-at-amazons-culture-and-processes) (book excerpt), 9 Feb 2021; AWS re:Invent [INO206](https://d1.awsstatic.com/events/reinvent/2020/Working_Backwards_Amazons_approach_to_innovation_INO206.pdf), 2020 |
| 2 | Write a few ranked tenets, each with a real opposite, to break ties fast. | The five tenets above. | AWS, [Tenets: supercharging decision-making](https://aws.amazon.com/blogs/enterprise-strategy/tenets-supercharging-decision-making), 1 Jun 2023 |
| 3 | Give each piece of work one single-threaded owner. | A: engine, rules, eval. B: doctor app and report. C: family flow, research, demo. | AWS, [Amazon's Two Pizza Teams](https://aws.amazon.com/executive-insights/content/amazon-two-pizza-team/), undated |
| 4 | Decide with about 70% of the information you want; then disagree and commit. | Scope freezes Sat 28 Nov, 9 am. Any later change needs a DECISIONS.md entry. | Bezos, [2016 Letter to Shareholders](https://www.aboutamazon.com/news/company-news/2016-letter-to-shareholders), 17 Apr 2017 |
| 5 | Write a short design doc: goals, non-goals, alternatives considered, cross-cutting concerns such as privacy. | Each ADR in section 6 names the alternatives and why they lost. | Ubl, [Design Docs at Google](https://www.industrialempathy.com/posts/design-docs-at-google/) (insider, secondary), 6 Jul 2020 |
| 6 | Choose metrics through Goals, then Signals, then Metrics, and use only the HEART categories that fit. | Task success is primary (completion, time, errors); Happiness is secondary (SUS, SEQ). Engagement, Adoption and Retention wait for a pilot. | Rodden, Hutchinson and Fu, [HEART, CHI 2010](https://research.google.com/pubs/archive/36299.pdf) |
| 7 | Fix one primary metric and the guardrails before the test; trust a result when the metrics agree and it repeats. | Primary: unaided, speak-only completion. Guardrails: the PRD table. Two test rounds, not one. | Netflix Tech Blog, [Building confidence in a decision](https://netflixtechblog.com/building-confidence-in-a-decision-8705834e6fd8), 15 Nov 2021; Microsoft ExP, [Patterns of trustworthy experimentation](https://www.microsoft.com/en-us/research/?p=680556), undated |
| 8 | Set a few SLOs in percentiles, never 100%, with an error-budget rule: when the budget is spent, stop adding features. | p95 narration-to-table under 8 s. Two failed demo dry runs means a feature freeze until fixed. The gate itself is an invariant tested to 100%, not an SLO. | Google SRE book, [Embracing risk](https://sre.google/sre-book/embracing-risk/) and [Service level objectives](https://sre.google/sre-book/service-level-objectives/); SRE Workbook, [Example error budget policy](https://sre.google/workbook/error-budget-policy/); undated |
| 9 | Run a launch checklist that covers every dependency, its failure mode and graceful degradation. | Section 10 checklist. Wispr, speech and LLM each have a typed fallback into the same gate. | Google SRE book, [Reliable product launches at scale](https://sre.google/sre-book/reliable-product-launches/) and [Launch coordination checklist](https://sre.google/sre-book/launch-checklist/), undated |
| 10 | Make clear what the AI can do and how well; make correction cheap; when in doubt, do less; give the user a way forward after an error. | Cells stay "unconfirmed" until final review; a one-utterance fix ("size 3 by 1 cm"); nature is never inferred; a parse failure shows the transcript beside an editable empty row. | Amershi et al., [Guidelines for Human-AI Interaction](https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/), CHI 2019; Google PAIR, [Errors + graceful failure](https://pair.withgoogle.com/chapter/errors-failing/), undated |
| 11 | Confirm explicitly only where a mistake is costly. Re-prompt once briefly, then with examples, then switch input. | Explicit read-back for size, side, nature and the informant's name. A second miss shows examples; a third offers tap or type. | Google, [Conversation design: confirmations](https://developers.google.com/assistant/conversation-design/confirmations) and [errors](https://developers.google.com/assistant/conversation-design/errors) (frozen after the 2023 Actions sunset; last updated 18 Sep 2024); Amazon, [Alexa: be trustworthy](https://developer.amazon.com/en-US/alexa/alexa-haus/design-principles/be-trustworthy), undated |
| 12 | For low-literacy users, never use text alone: pair voice with visuals, keep a tap fallback and a human mediator. In one study, first-time users completed 0 of 20 tasks with text, 13 of 18 with spoken dialogue and 20 of 20 with graphics plus voice. | Family page: language buttons in native script, a big mic, tap to confirm, on-screen read-back. The doctor is the mediator, and staff can type. | Medhi et al., [ToCHI 18(1), 2011](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/ToCHI2711_Medhi.pdf); Patel et al., [Avaaj Otalo, CHI 2010](https://hci.stanford.edu/publications/paper.php?id=144); Mudliar, Donner and Thies, [CGNet Swara, ICTD 2012](https://billthies.net/assets/pdf/swara-ictd12.pdf) |
| 13 | Ask the language explicitly, support code-mixing, keep prompts short, and read back what was heard; users blame their own accent and drop voice after a few failures. | The relative picks a language before speaking. The doctor side expects Hinglish. Every capture ends in a read-back. | Google Next Billion Users, [Voice playbook](https://static.googleusercontent.com/media/nextbillionusers.google/en//tools/voice-playbook.pdf), Jun 2021 |
| 14 | Threat-model and pass privacy and security review before launch. | The QR token is single-use, expires, and carries no personal data. Notice in the speaker's language. No stored audio. A stated retention period. | Microsoft, [Security Development Lifecycle](https://learn.microsoft.com/en-us/windows/security/threat-protection/msft-security-dev-lifecycle), updated 29 Sep 2025; Meta, [Risk review at Meta](https://about.fb.com/news/2026/03/how-ai-is-ushering-in-the-next-era-of-risk-review-at-meta/), 31 Mar 2026 |
| 15 | Meet WCAG 2.2 AA (4.5:1 text contrast, never colour alone, targets of at least 24 by 24 CSS px), and test small and often, reporting a confidence interval rather than a bare percentage. | Missing fields show an icon and text, not just red; 48 px targets on the family page. We report "5/5 completed unaided (95% CI 51-100%)". | W3C, [What's new in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/), 5 Oct 2023; Nielsen, [Why you only need to test with 5 users](https://www.nngroup.com/articles/why-you-only-need-to-test-with-5-users/), Mar 2000; Sauro and Lewis, [Estimating completion rates](https://lgreski.github.io/datasciencedepot/references/EstimatingCompletionRatesSauro-Lewis.pdf), HFES 2005 |

Not found first-hand: a Meta source on guardrail metrics. Rule 7 rests on Netflix and Microsoft instead.

## 3. PR/FAQ

The press release is dated for the 13 Dec finale and claims only what the demo shows. Text in square brackets is a placeholder: replace it with a real quote from user testing, or delete it. Never ship an invented quote.

### Press release

**MLC Voice: no injury report is finalised with a required field blank**

*A Hinglish voice front end that checks every legally required wound field before a medico-legal report is finalised, and records the family's account in their own language.*

13 December 2026. Team \[name\] today showed MLC Voice at the India Runs on Voice finale. A casualty doctor speaks findings in Hinglish while examining an injured patient. MLC Voice turns the narration into a wound table and refuses to finalise until each wound has its site, type, size and nature. It then produces a formal English injury report, ready to enter into MedLEaPR.

Courts now criticise incomplete reports, not only illegible ones. Six weeks after Rajasthan's digital mandate took effect, the High Court still found an injury report with no nature of injury, weapon or body part (*Gautam*, Mar 2026). At a North Indian tertiary trauma centre, a review of 400 medico-legal reports from 2020-21 found injury size missing in 80% of the reports assessed for it (186 reports) (Mylapalli et al., J Forensic Leg Med, 2025).

With MLC Voice the doctor keeps examining and keeps talking. Each missing field comes back as one short question, such as "Wound 2, right thigh: size?", and the doctor answers by voice. Every rule cites its source, such as a hospital SOP or a High Court order, so a forensic medicine department can check it. A fixed template writes the report from the table, so the report contains only what the doctor said.

The family speaks too. A relative scans a QR code at triage and says, in their own language, how the injury happened. MLC Voice reads it back, records it as "alleged history, as given by \[name, relation\]", and keeps it apart from the doctor's findings.

"\[Placeholder: team lead on why a doctor should never be the one named in a court order for a blank field.\]"

"\[Placeholder: a real quote from a casualty MO or intern after the user test, used with permission.\]"

MLC Voice does not replace MedLEaPR, NIC's medico-legal portal, used by 60,000+ doctors across 16,000+ hospitals (NIC, Jan 2026). It sits in front of it. The AI cost is under ₹1 a report on the cheapest stack. The team is looking for one forensic medicine department to pilot the rule library, starting with MBBS skill stations under NMC competency FM14.1.

### External FAQ (doctors, hospitals, judges)

1. **Does MLC Voice replace MedLEaPR?** No. It produces MedLEaPR-ready output: field-by-field text the doctor pastes or prints. MedLEaPR has no public API, and we never log in to it.
2. **What exactly does it block?** Finalising. Until every wound has the fields the active rule file requires, Finalise stays off and lists what is missing, with each rule's source.
3. **Does it decide whether an injury is simple or grievous?** No. The doctor states the nature, or "kept under observation". The app checks only that a nature was stated, and never infers a finding.
4. **What if it mishears a number or a side?** Every number and side is shown large on a final review screen, next to the words it came from. Every change is logged. See failure modes in section 10.
5. **Which languages?** Doctors dictate in Hinglish through Wispr Flow or any keyboard. For families we list only the languages that pass our phone test on Android Chrome (ADR-003).
6. **Is audio stored?** We keep none. Wispr Flow and the speech services process audio in their own clouds; we keep only the transcript, the English translation and the read-back confirmation.
7. **Can the family's account change the findings?** No. It is stored and printed as the relative's account, with their name and relation.
8. **Is the report court-proof?** We do not claim that. Every edit is timestamped and hash-chained, which supports a Section 63 Part A certificate under the BSA. The doctor still signs.
9. **Is it DPDP-compliant?** We say "built for DPDP": a notice in the speaker's language, minimal data, synthetic data in the demo, and an India-hosted option on the roadmap. Core DPDP duties start around May 2027.
10. **Does it work offline?** The rules check, the form and the report do. Structuring, Wispr Flow and family speech need a network; without one, the doctor types into the same gated table.
11. **What does it cost?** AI cost per report is under ₹1 on the cheapest stack and about ₹3 on an all-Indian stack. The Wispr Flow seat (₹320 a month, billed annually) is the largest line.
12. **Is it integrated with Wispr Flow?** Doctors dictate with Wispr Flow as their keyboard. The app receives plain text, so any keyboard or speech engine works.

### Internal FAQ (team, mentors, investors)

1. **Why now?** Rajasthan banned handwritten medical reports from 1 Feb 2026, *Gautam* (Mar 2026) asked for uniform content guidelines, and Tamil Nadu police made MedLEaPR requisitions mandatory from 1 Aug 2026. Completeness is the next fight after legibility.
2. **Who pays?** Doctors use it; they do not buy it. Buyers, in order: private hospitals, state health departments writing uniform guidelines, and forensic medicine departments for FM14.1 skill stations.
3. **What is the moat, honestly?** A head start of months, not a wall: the workflow (gate, Hinglish to legal English, family account), a versioned rule library with citations, and a pilot. If NIC ships the same, NIC wins by default.
4. **What must be true?** (a) MedLEaPR lets a report freeze with blank wound fields: verify with a casualty MO; (b) doctors finish the flow unaided by speaking; (c) the LLM adds zero findings the doctor did not say.
5. **What is the riskiest assumption, and the 48-hour test?** That doctors finish unaided by voice. We test it with 3-5 interns, think-aloud, and a Wizard-of-Oz fallback (section 5).
6. **What could kill it?** A dictation button inside MedLEaPR (BHASHINI went into NIC's eHospital at AIIMS in Nov 2026); one hallucinated finding on stage; family speech failing on a judge's phone.
7. **What are we not building?** Symptom intake, diagnosis, MedLEaPR autofill, ABDM, accounts, claims filing.
8. **How do we know the finale went well?** A real user finishes the main flow by speaking, unaided; the gate catches a missing field live; we swap to the dog-bite rule file in one click.

## 4. PRD

One P0 flow ships for Round 2: a doctor narrates a 3-wound synthetic case, the gate blocks on missing fields, the doctor fills them by voice, a relative adds the alleged history from a phone, and a formal report comes out. Everything else is on the cut list. Feature IDs (F01...) match `features.json` in section 8.

### Users

| User | Who | Context | What they need from us |
| --- | --- | --- | --- |
| Casualty medical officer (primary) | MBBS duty doctor, intern or resident writing the injury report | Gloved hands on a patient, time pressure, speaks Hinglish, may be summoned to court years later | Speak while examining; never finalise a report with a blank required field |
| Relative or attendant (informant) | Family member, bystander, or the patient once lucid | Distressed, may be from another state, may not read English, holds an Android phone | Tell what happened once, in their own language, and have it recorded as their account |
| Reviewing forensic faculty | Forensic medicine faculty or nodal officer | Writes and checks the rules; audits reports; runs FM14.1 skill stations | Read every rule with its legal source; change one file when a court or state changes the format |

The investigating officer is a consumer of the report, not a P0 user.

### Jobs to be done

- **Doctor:** when I examine an injured patient in casualty, I want to speak my findings as I go and get a complete, formal injury report, so that I am not recalled to court or named in an order for a vague report.
- **Relative:** when my family member is being treated after an accident or assault, I want to say what happened once, in my language, so that the hospital, police and claim forms have it without me repeating it.
- **Faculty:** when a court or state changes what an injury report must contain, I want to update one cited rule file and see every new report meet it.

### The P0 flow, step by step

1. **Open a case.** The doctor opens the PWA and taps New injury report. A synthetic MLC number is generated. A QR code for the relative appears in a side panel. (F16)
2. **Narrate.** The doctor focuses the narration box and dictates with Wispr Flow set to Hinglish, e.g. "Teen injuries hain. Pehla, left forearm pe lacerated wound, chaar by ek cm, muscle deep...". Typed text works the same. (F01)
3. **Structure.** On Done, or after a pause, the narration goes to the LLM, which returns a wound table. Every filled cell carries the exact phrase it came from; a value without a matching phrase is dropped. (F02, F13)
4. **Check.** The rules engine runs locally and instantly. Missing fields show as red chips, each with its rule's source. A stated count ("teen injuries") that differs from the table's count blocks too. (F03, F06)
5. **Blocked.** Finalise is disabled and reads "3 required fields missing". (F04)
6. **Fill gaps by voice.** One question at a time, e.g. "Wound 2, right thigh, contusion: size?". The doctor answers by voice; only that cell changes; the new value is read back on screen. (F05)
7. **Relative narrates (in parallel).** The relative scans the QR, picks a language from big native-script buttons, sees a short notice in that language, taps the mic and speaks. They see the transcript, re-record if needed, confirm, and spell their name and relation. (F09)
8. **Doctor reviews the account.** The doctor sees "Alleged history received from \[name\] (\[relation\])" with the original-language text and a machine English translation, labelled as such. It is attached to its own report section, never to the findings. (F10)
9. **Final review.** With zero blocking findings, Finalise opens a review screen showing every number and side in large type, next to its source phrase. The doctor confirms. (F07)
10. **Report.** A fixed template writes the formal English report. It prints to PDF, shows the audit-chain hash, and offers field-by-field MedLEaPR-ready copy blocks plus JSON. (F08, F11, F12)

**Done means:** a doctor finishes a 3-wound case from step 1 to step 10 unaided, by speaking, in under 6 minutes, with typing used only to correct.

### Non-goals (P0)

- Inferring any finding, including the nature of injury (simple, grievous, dangerous). The doctor states it; we check that it is there.
- Logging in to, autofilling or integrating with MedLEaPR; ABDM; police systems.
- Patient symptom intake, triage or any clinical decision support.
- Storing audio; real patient data; user accounts; a native app; on-device speech recognition.
- Filing claims. P1 only drafts the text a family would carry.

### Cut list

| Priority | ID | Feature | Why it waits |
| --- | --- | --- | --- |
| P1 | F17 | Dog-bite rule file with jurisdiction rule; one-click rule swap | Best "engine takes other forms" moment for the finale |
| P1 | F18 | One family narration fills three documents: MLC alleged history, PM-JAY self-declaration, CMVR Form VI item 52 draft | Track 1 in full; templates only once F09-F10 work |
| P1 | F19 | Date, time and place mismatch between family account and MLC flagged, never resolved | Needs F18 fields |
| P1 | F20 | Hit-and-run flag when the vehicle is unidentified | Needs F18 fields |
| P1 | F21 | Body diagram highlighting the wound site and side | Laterality aid; P0 uses text read-back |
| P1 | F22 | WCAG 2.2 AA pass on both flows | P0 does keyboard, contrast and labels only |
| P1 | F23 | Local, anonymous flow metrics (completion, time, gap count) | Manual stopwatch in Round 2 tests |
| P1 | F24 | Cloud speech fallback for family languages that fail Web Speech | Only if the device test shows gaps |
| P1 | F25 | Latency instrumentation and p95 budget checks | P0 measures by hand |
| P1 | F26 | Rule review mode for faculty: every rule, its citation, its test cases | P0 rule file is readable JSON |
| P2 | F27 | Snakebite notification rule file | Third track; weaker evidence |
| P2 | - | MedLEaPR browser autofill | Only with written state approval |
| P2 | - | ABDM, accounts, multi-hospital, India-hosted or self-hosted speech and LLM | Pilot-stage work |

### Success metrics

| Metric | Definition | Round 2 target | Finale target | How measured |
| --- | --- | --- | --- | --- |
| Unaided completion, doctor | Share of participants who finish steps 1-10 with no help | 3 of 3-5 | 4 of 5, reported with its 95% interval | Think-aloud test, section 5 |
| Unaided completion, relative | Share who finish step 7 with no help | 2 of 3 | 4 of 5 | Same test, non-medical participants |
| Speak-only completion | Sessions finished with typing used only to correct | 2 of 3 | 4 of 5 | Observer tally |
| Required-field completeness | Required fields filled at finalisation | 100% (enforced) | 100% (enforced) | Engine, plus count of blocks hit |
| Time to finalised report | Step 1 to step 10, 3-wound case | Under 8 min median | Under 6 min median, shown beside a typed baseline | Stopwatch, then F23 |
| Field-level accuracy | F1 per field (site, side, type, size, nature) against gold tables | 0.90 | 0.95; side 0.98 | Eval harness, section 10 |
| Word-level accuracy | Word error rate of family speech per language on our own recorded scripts | Measured, not targeted | Measured and reported; never quoted as a product claim | Eval harness |
| Gap filled first time | Gap answers accepted on the first voice attempt | 70% | 85% | Observer tally, then F23 |
| SUS | System Usability Scale, doctors | Measured | Above 68 | Questionnaire |

### Guardrail metrics (a breach blocks the demo build)

| Guardrail | Threshold | How measured |
| --- | --- | --- |
| Hallucinated findings: a filled field with no supporting phrase in the narration | 0 on the gold set; 0 seen in user tests | Eval harness; quote check in code |
| Wrong wound attribution: a value placed on the wrong wound | 0 on the gold set (eval gate) | Eval harness |
| Family account inside the findings | 0, by construction | Unit test on report sections |
| Silent changes to a dictated value | 0: every change is an audit event | Audit-log test |
| Privacy: real personal data anywhere; personal data sent to an LLM | 0; 0 | Synthetic-only policy; redaction tests; network log check |
| Structuring latency | p95 under 8 s per narration | Timer in the API function |
| AI cost per report (excluding the Wispr seat) | Under ₹1 | Token counts times list price |

## 5. 48-hour user research plan

Two rounds of 3 doctors and 3 relative stand-ins, with fixes in between, answer the judges' last question: can real users finish the main flow unaided by speaking? Person C owns this. Everything uses synthetic case cards; no real patient is involved.

### Plan

| When (IST) | What | Build needed |
| --- | --- | --- |
| Fri 27 Nov, by 10 pm | Recruit 5 MBBS interns or casualty residents and 3 non-medical speakers of Hindi or another Indian language, at least one who reads little English. Book 30-minute slots. | None |
| Sat 28 Nov, 1-2 pm (during dry run 1) | Pilot the script with a teammate; print 3 case cards and 2 scenario cards. | None |
| Sat 28 Nov, 2-6 pm | **Round A**: 3 doctors + 3 relatives. Use Wizard-of-Oz for structuring if F02 is not ready: a teammate types the wound table from the narration into a hidden admin panel, and the app shows it as if structured. | F01, F04, F05, F09 (Wizard-of-Oz allowed for F02) |
| Sat 28 Nov, 6-10 pm | Rank problems by severity (0-4) and frequency; fix the top 3. | - |
| Sun 29 Nov, 9 am-1 pm | **Round B**: 2-3 new doctors + the relatives, on the live build, no wizard. | P0 build on the live URL |
| Sun 29 Nov, 2-4 pm | Fill the results sheet; compute completion with 95% intervals; pick 2 quotes for the demo (with permission). | - |

Bonus test from the report: if any participant has MedLEaPR access (Haryana, Delhi, J&K or Karnataka), ask them to try freezing a report with a wound's size left blank. That one result decides whether we can say MedLEaPR does not block blank fields.

### Methods, and why

- **Unaided completion is binary.** Any help from the facilitator counts as a fail for that task (rule 15).
- **Retrospective think-aloud** for voice tasks: talking aloud would collide with dictation, so replay the screen recording afterwards and ask what they were thinking ([NN/g, 2012](https://www.nngroup.com/articles/thinking-aloud-the-1-usability-tool/)).
- **Wizard-of-Oz** tests the gate and gap-filling before the model works: script the wizard's responses, pilot first, debrief every participant afterwards, and mark those sessions "WoZ" in the sheet ([NN/g, 2024](https://www.nngroup.com/articles/wizard-of-oz/)).
- **Time on task:** report the geometric mean; it has less error than the median for small samples ([MeasuringU, 2010](https://measuringu.com/article/average-task-times-in-usability-tests-what-to-report/)).
- **SEQ** after each task (1-7, about 5.5 is average; probe anything below 5) and **SUS** at the end for doctors (odd items: response minus 1; even items: 5 minus response; sum times 2.5; 68 is average) ([MeasuringU SEQ](https://measuringu.com/?p=140); [MeasuringU SUS](https://measuringu.com/?p=495)).
- **Limits of 5 users:** 5 users find about 85% of problems only when each problem affects 31% of users; for rarer problems (10%), 5 users find about 41%. Random 5-user sets found 55-99% of problems in Faulkner's study ([NN/g, 2000](https://www.nngroup.com/articles/why-you-only-need-to-test-with-5-users/); [Faulkner, 2003](https://doi.org/10.3758/BF03195514)). So we claim problems found and completion with intervals, never a precise rate.

Adjusted-Wald 95% intervals for small samples ([Sauro and Lewis, 2005](https://lgreski.github.io/datasciencedepot/references/EstimatingCompletionRatesSauro-Lewis.pdf)), computed by us:

| Completed unaided | 95% interval |
| --- | --- |
| 5 of 5 | 51-100% |
| 4 of 5 | 36-98% |
| 3 of 5 | 23-88% |
| 3 of 3 | 38-100% |
| 2 of 3 | 20-94% |

### Test script (facilitator reads it as written)

1. **Welcome, 2 min.** "Thanks for helping. We are testing the app, not you. Everything here is made up: no real patient. You can stop at any time. May I record the screen and your voice for our notes only? We delete it after 13 December." Record only with a yes.
2. **Set-up.** Doctor: laptop with Wispr Flow set to Hinglish and the app open. Relative: their own Android phone with Chrome.
3. **Doctor task T1, Case A (road accident, 3 wounds).** "Examine this case card as you would a patient, and speak your findings into the app. Finish the injury report until it is final." Then stay silent.
4. **Doctor task T2, gaps.** If the app blocks, observe only. Note each gap and whether the first spoken answer was accepted.
5. **Doctor task T3, correction.** The wizard (or a seeded value) shows one wrong size. "Please check the report before you finalise." Did they catch it at final review?
6. **Relative task T4, scenario R1.** Hand over the scenario card, read aloud in the participant's language: "Your brother was hit by a truck on NH-44 at 9:40 pm. He wore a helmet. You brought him here. Please scan this code and tell the hospital what happened."
7. **If stuck for 60 s:** ask only "What would you do next?" At 3 minutes, help, and mark the task as failed.
8. **After each task:** SEQ: "Overall, how difficult or easy was this task, from 1 (very difficult) to 7 (very easy)?"
9. **Retrospective, 5 min.** Replay two moments: "What were you thinking here?" Then: "What would stop you using this in casualty?"
10. **Doctors only:** SUS questionnaire (10 items).
11. **Close.** "Did anything feel wrong or unsafe?" Thank them. Debrief any Wizard-of-Oz session.

Do not explain the interface, praise answers, or say "good". Do not test with a real patient or a real relative in a hospital.

### Results sheet

One row per participant per task; the same columns are in `research/usability-results.csv` in the repo.

| Participant | Role | Round | WoZ? | Task | Completed unaided (Y/N) | Help given | Time (s) | Speak-only (Y/N) | Gaps hit | Gaps filled first try | Wrong values in final report | SEQ (1-7) | SUS | Top issue (their words) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | Intern | A |  | T1 |  |  |  |  |  |  |  |  |  |  |
| D1 | Intern | A |  | T2 |  |  |  |  |  |  |  |  |  |  |
| D1 | Intern | A |  | T3 |  |  |  |  |  |  |  |  |  |  |
| D2 | Resident | A |  | T1 |  |  |  |  |  |  |  |  |  |  |
| R1 | Relative stand-in | A |  | T4 |  |  |  |  |  |  |  |  |  |  |
| R2 | Relative stand-in | A |  | T4 |  |  |  |  |  |  |  |  |  |  |

"Wrong values in final report" must be 0 for every row: any non-zero value is a guardrail breach and stops the demo build until fixed.

## 6. Architecture and ADRs

One container serves a PWA. The rules engine, gate, report and audit chain run in the browser. The LLM sees only redacted text and never decides completeness. Wispr Flow and the speech services process raw audio in their own clouds, and the notices say so. The short ADRs live in `DECISIONS.md`; tool facts were checked 27 Nov 2026.

&#91;embedded content: P0 data flow · doctor path, gate loop, family path\]

The doctor's words loop through the gate until no required field is blank; the family's account joins the report only in its own section.

### Decisions at a glance

| ADR | Decision | Main alternative rejected, and why |
| --- | --- | --- |
| 001 | One container: Vite + React + TypeScript PWA (vite-plugin-pwa 2.0.0) plus a Hono-on-Node server, on the hackathon Docker template, over HTTPS | Native Android (no time; judges need a link); Next.js (no need for SSR) |
| 002 | Wispr Flow is OS dictation into a focused textarea; Hinglish selected by hand; Web Speech and typing as fallbacks | Wispr's Flow API: "only available by exclusive access" |
| 003 | Family speech routed per language: Web Speech where a device test passes, else Sarvam Saaras v4 with 0-day retention | Web Speech alone: no official Indian language list, no on-device recognition on Android |
| 004 | LLM structured outputs on one portable schema; a local normaliser drops any value without a quote from the narration; the eval gate picks the model | Sending the internal schema: breaks Claude's 16-union cap and uses unsupported min/max |
| 005 | Rule files in our own JSON envelope with JSONLogic conditions and per-rule citations; JSON Schema for shape only | CEL (young JS ports), OPA/Rego (Wasm toolchain), json-rules-engine (async, heavier) |
| 006 | Deterministic template, HTML print view, browser print-to-PDF; hash the canonical JSON, not the PDF | pdf-lib and jsPDF (unresolved Hindi shaping); LLM-written prose (hallucination risk) |
| 007 | Per-case SHA-256 hash chain over RFC 8785 canonical JSON; head hash printed on the report | Merkle trees (RFC 9162): one writer per case, so not needed |
| 008 | "MedLEaPR-ready" means copy blocks in SOP order plus JSON; no login, no autofill | Browser autofill: only with written state approval (P2) |
| 009 | Shell, engine, gate, manual entry and report work offline; speech and LLM degrade to typing into the same gate | Offline speech: not available on Chrome Android |
| 010 | Synthetic data only; redaction before the LLM; no audio kept; design to full DPDP duties | Relying on the s.17(1)(c) exemption |
| 011 | Gap answers for numbers and side parsed deterministically first, LLM second, ambiguity re-asked | LLM for every answer: slower, and misheard numbers go unchecked |

### ADR-001: One-container PWA

- The dashboard asks for the codebase "On the Docker template" and a live link "Working until 2 Dec" ([hackathon dashboard](https://hackos.scaler.com/wispr/dashboard.html), behind login). Read the template before F16.
- Microphone access through `getUserMedia` works only in secure contexts, so phones on a LAN `http://` address get no mic ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)). Deploy to HTTPS from hour one.
- `src/engine` is shared by browser and Node, so CI tests the exact code the doctor runs.

### ADR-002: How Wispr Flow dictation enters the app

- On Mac and Windows, Flow pastes into the focused field via the clipboard. On Android (OS 13 or newer) it inserts into supported focused fields ([Wispr docs](https://docs.wisprflow.ai/articles/3191899797-use-flow-with-multiple-languages); [Wispr India](https://wisprflow.ai/india)).
- Flow "detects one language per dictation, not per word". Hinglish must be selected by hand, and it writes Hindi in Latin letters. The hackathon page claims mid-sentence switching; Wispr's own docs win, so we never repeat that claim.
- Flow needs internet. Free and Pro are "not HIPAA-ready", with model improvement on by default ([Wispr HIPAA page](https://docs.wisprflow.ai/articles/4218718535-hipaa-compliance-healthcare-use)). Synthetic data only. A real deployment needs a Wispr tier with model training off and a data agreement (Wispr offers these on Growth and Enterprise), or another engine.
- The app takes plain text from one `<textarea>`, submitted on Done or after 2 s idle. Test the paste into our textarea on day 1, on both Mac and Windows.

### ADR-003: Family-side speech recognition on Android Chrome

- `SpeechRecognition` is unprefixed in Chrome and Chrome Android from v139. On Android, `continuous` "can be set, but has no effect", so restart after each utterance ([MDN compatibility data](https://github.com/mdn/browser-compat-data/blob/main/api/SpeechRecognition.json)).
- On-device recognition (`processLocally`, `SpeechRecognition.available()`, `install()`) is desktop-only. The Chromium team wrote in May 2026 that Android and ChromeOS do not support on-device Web Speech ([blink-dev](https://groups.google.com/a/chromium.org/g/blink-dev/c/P8P-x7AnC6I)). Audio may go to a server ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API)).
- Google publishes no official Web Speech language list, so every Indian tag is **not confirmed**. Google Cloud's Chirp 3 list is an indirect signal: it has hi, bn, ta, te, mr, gu, kn, ml, or, as (`-IN`) and `pa-Guru-IN`, but no `ur-IN` and no Bhojpuri ([Google Cloud](https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages)).
- Sarvam Saaras v4 officially lists 22 Indian languages plus English, at ₹0.49 a minute, with a 30 s limit per REST request and retention configurable down to 0 days ([Sarvam Saaras](https://docs.sarvam.ai/api/getting-started/models/saaras.md); [pricing](https://docs.sarvam.ai/api/getting-started/pricing.md); [retention](https://docs.sarvam.ai/api/platform/data-retention.md)). Saarika v2.5 is deprecated.
- **No hosted service lists Bhojpuri.** Capture it as `hi-IN` and label it "Hindi/Bhojpuri (auto-transcribed)". This corrects the report's "narrate in Hindi, Bhojpuri, Tamil" line.
- Read-back is always on screen. Spoken read-back only if a native voice exists: Chrome Android may fall back to an English voice (secondary source), so test it.

**30-minute device test (person C, Sat 28 Nov morning, 2-3 Android phones of different brands):**

1. Minutes 0-5: open a one-page HTTPS test page that checks for `SpeechRecognition` and `webkitSpeechRecognition` and offers a language picker (en-IN plus the 12 Indian tags), live transcript, error codes, timestamps, a Send to Sarvam button and a dump of `speechSynthesis.getVoices()`. Note each phone's Android and Chrome versions.
2. Minutes 5-15: for each tag, play the same 20 s synthetic narration from a laptop at 30 cm. Record whether recognition starts, the script of the output, time to first and final result, and when it auto-stops.
3. Minutes 15-20: Bhojpuri with a live speaker, through Web Speech `hi-IN`, then Sarvam with `hi-IN` and auto-detect. Rate each transcript 0-2.
4. Minutes 20-25: airplane mode (a failure confirms server-based recognition), then a throttled hotspot; note latency.
5. Minutes 25-28: `speechSynthesis.speak` a Hindi, a Tamil and a Bengali sentence; note any English-voice fallback.
6. Minutes 28-30: a language passes Web Speech if 2 of 3 phones give an understandable native-script transcript. Route the rest to Sarvam.

### ADR-004: LLM structured outputs for the wound table

| Provider | Feature to use (status) | Limits that matter here | Candidate model and list price per 1M tokens (in/out) |
| --- | --- | --- | --- |
| Anthropic | `output_config.format` with `json_schema` (stable; no beta header) | At most 16 union types (each `["string","null"]` counts) and 24 optional parameters; min/max not supported; enum case may vary | Claude Haiku 5.5: $0.10/$0.50 ([structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs); [pricing](https://platform.claude.com/docs/en/about-claude/pricing)) |
| Google | `responseFormat` (`responseSchema` and `_responseJsonSchema` deprecated) | Unsupported keywords silently ignored | Gemini 2.5 Flash-Lite: $0.10/$0.40, superseded but still served; 3.x Flash-Lite also listed ([structured output](https://ai.google.dev/gemini-api/docs/structured-output); [API reference](https://ai.google.dev/api/generate-content)) |
| OpenAI | Responses API `text.format`, `json_schema`, `strict: true` (GA) | Every field required; no if/then, allOf or dependentRequired | gpt-6-luna: the models page says $0.10/$0.50 and the pricing page $0.05/$0.25, which conflict ([structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs)) |

We send `schemas/llm_structuring.schema.json`: all fields required, `additionalProperties: false`, no min/max, oneOf or `$ref`, 4 union types, and `"not_stated"` sentinels. Every filled field carries an evidence quote. `src/engine/normalize.ts` then:

- turns sentinels into null;
- lower-cases enum values;
- drops values outside the vocabulary;
- drops any value whose quote is not in the narration as whole words (at least 3 characters), or does not state that value: the side word, the number (Hinglish number words; mm converted; inches refused), the nature keyword, the s.116 clause; and requires quotes for the stated injury count and "no other injuries".

Ajv then validates the internal schema. A test keeps the LLM schema portable. The report's cost table uses gpt-6-luna at $0.05/$0.25; re-check that on pitch day.

### ADR-005: Rule-file format and legal citations

| Format | Version (date) | Offline in browser and Node | Per-rule citation | Readable by a forensic professor | Verdict |
| --- | --- | --- | --- | --- | --- |
| JSON Schema 2020-12 + Ajv | ajv 8.20.0 (24 Apr 2026) | Yes (precompile for strict CSP) | Only via custom keywords | Low to medium | Use for shape only |
| **JSONLogic in our envelope** | json-logic-js 2.0.5 (9 Jul 2024) | Yes; no eval; data only | Yes, in the envelope | Medium | **Chosen** |
| json-rules-engine | 7.3.1 (20 Feb 2025) | Yes; async API | In event params | Medium to high | Viable, heavier |
| CEL | @marcbachmann/cel-js 8.0.0 (7 Jul 2026); @bufbuild/cel 0.6.2 beta | Yes | None built in | High | JS ports too young |
| OPA/Rego | OPA v1.20.1 (28 Aug 2026); opa-wasm 1.10.0 | Needs a Wasm build | Annotations not confirmed | Low | Overkill |

Sources: [npm registry](https://www.npmjs.com/package/json-logic-js), [jsonlogic.com](https://jsonlogic.com/), [cel.dev](https://cel.dev/), [OPA Wasm](https://www.openpolicyagent.org/docs/wasm).

Each rule in `rules/injury_report.v1.rules.json` (v1.2.0) has an `id`, a scope, a severity (block or warn), a JSONLogic condition and its required fields. It also carries a gap question in English and Hinglish, and citations to a `sources` table. The current sources are:

- the AIIMS Rishikesh Medico-legal Manual 2025, by section;
- the AIIMS Rajkot manual (Annexure U, p.12, with columns Type of injury, Size, Situation, Nature of weapon, Nature of injury and Duration);
- BNS s.116 on India Code;
- *Gautam* (Rajasthan HC, Mar 2026);
- the Mylapalli audit (2025).

Team safety rules are labelled as such. Every legal pinpoint stays `verified: false` until a forensic faculty member signs it off.

The Rishikesh SOP sets the vocabulary. Nature takes one of these values:

- Simple
- Grievous
- Dangerous to life
- Kept under observation
- Opinion reserved

The SOP also says "Specify the clause of Section 116 BNS for declaring the injury to be grievous". That gives rule R-W10: a grievous injury is blocked until clause (a) to (h) is stated ([AIIMS Rishikesh SOP](https://aiimsrishikesh.edu.in/images/upload_documents/MLC%20SOP.pdf); [BNS 2023](https://www.indiacode.nic.in/bitstream/123456789/20062/1/a202345.pdf)).

### ADR-006: Report generation

- A fixed template over the confirmed table renders an HTML print view, and the browser prints it to A4 PDF. Blink shapes Indic scripts with HarfBuzz, so Devanagari and Tamil come out right with self-hosted Noto fonts ([Chromium fonts](https://chromium.googlesource.com/chromium/src/+/HEAD/third_party/blink/renderer/platform/fonts)).
- Rejected: pdf-lib 1.17.1 (Hindi spacing issue #1409, unresolved), jsPDF 4.2.1 (issue #3479), and @react-pdf/renderer 4.9.2 (Bangla issue open as of Apr 2026).
- Sections:
  1. Case and patient
  2. Examination
  3. Injuries, numbered in the order the doctor described and confirmed them (the same numbers as the final review), in plain words: front and back, as the SOP asks
  4. Alleged history, as given by name and relation, with the original text and a labelled machine translation
  5. Opinion per injury, with the s.116 clause
  6. Doctor
  7. Audit head hash and algorithm

### ADR-007: Tamper-evident audit log

- Each event's hash is `h_i = SHA-256(h_{i-1} || JCS(event_i))`, using WebCrypto `subtle.digest`, which needs HTTPS ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest)), and RFC 8785 canonical JSON ([RFC 8785](https://www.rfc-editor.org/rfc/rfc8785); `canonicalize` 5.1.0 on npm).
- The BSA 2023 Schedule certificate has Part A (filled by the party) and Part B (filled by an expert). Both ask for the hash value and algorithm ([BSA 2023, India Code](https://www.indiacode.nic.in/bitstream/123456789/20063/1/aa202347.pdf)). The Supreme Court upheld s.63(4) on 22 May 2026 ([SCC Online, secondary](https://www.scconline.com/blog/post/2026/07/08/sc-upholds-admissibility-of-electronic-evidence-under-section-63-4-bsa/)).
- Claim only: "every edit is timestamped and hash-chained, which supports a Section 63 Part A certificate; the doctor still signs". A pre-filled Part A draft is P1.

### ADR-008: MedLEaPR-ready export

No public MedLEaPR field schema was found. NIC describes standard templates, pictorial injury marking, e-signing and CCTNS links ([NIC, Jan 2026](https://informaticsweb.nic.in/sites/default/files/medleapr.pdf)). P0 exports copy blocks in SOP order plus JSON, and the field mapping waits for a real form sample from a casualty MO.

### ADR-009: Offline and fallback behaviour

| Failure | What the user sees | Path forward |
| --- | --- | --- |
| No network | "Offline. You can still type the table; the check works." | Manual entry under the same gate; queued narration retries on `online` |
| LLM error or over 8 s | "Couldn't structure this. Your words are kept." | Transcript beside an editable empty row |
| Wispr not running | Nothing breaks: the box takes any keyboard | In-app mic (desktop Chrome) or typing |
| Family speech fails | "Speech isn't working on this phone." | Sarvam route, or staff type while the relative speaks |
| Storage quota or IndexedDB error | "This device can't save drafts." | Finish in one go; export JSON |

Background Sync is not available on Safari or Firefox ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)), so we also retry on the `online` event.

### ADR-010: Data handling under DPDP, synthetic data in the demo

- **Law.** DPDP Act 2023, s.5(3): the notice must be in English or an Eighth Schedule language. s.8(5): security safeguards. s.8(6): breach intimation. s.9: children's data. s.17(1)(c) still keeps s.8(1) and s.8(5) ([India Code](https://www.indiacode.nic.in/bitstream/123456789/22037/2/a2023-22.pdf)).
- **Rules.** DPDP Rules 2025 (G.S.R. 846(E), 13 Nov 2025): Rule 6 asks for encryption, access control and logs kept one year. Rule 7 asks for breach details to the Board within 72 hours. Most duties start about 13 May 2027 ([MeitY](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf)).
- **What the demo does:**
  - synthetic data, with a banner on every screen;
  - names, phone numbers, MLC numbers and addresses redacted before any LLM call;
  - no audio kept; Sarvam retention 0 days; paid tiers only;
  - QR token: 128-bit random, single use, 30-minute expiry, no personal data in the URL;
  - demo cases deleted after 24 hours;
  - the family notice in the language the relative chose.
- **Children's data (dog bite, P1):** the Fourth Schedule exempts health services to a child from s.9(1) and s.9(3). Verify this before the finale.

### ADR-011: Parsing gap answers

- Deterministic parsers run first:
  - sizes: "4 by 1", "chaar by ek", dhai = 2.5, dedh = 1.5, saadhe X = X.5, "point", mm to cm;
  - side: left/right, baayan/daayan, Devanagari;
  - enums: an exact match.
- Otherwise a one-field LLM call runs, under the same evidence rule.
- Both sides heard, or a non-cm unit, means the question is asked again, never guessed. Gold cases syn-006, syn-014 and syn-017 are the parser's first tests.

## 7. Claude Code operating manual

Work in short, verified loops on one feature at a time: read the state files, plan, write the failing test, build, run `npm run verify`, commit, then update the state files. Checked against Anthropic's docs on 27 Nov 2026; Claude Code was at 2.1.332 (npm, 24 Nov 2026). Anthropic's own pages are undated unless a date is shown.

### Set up once (person A, about 20 minutes)

1. Install or update Claude Code and check `claude --version` is 2.1.277 or later. That is the first version that reads AGENTS.md ([memory docs](https://code.claude.com/docs/en/memory)).
2. Commit `AGENTS.md` (shared by every agent) and a `CLAUDE.md` whose first line is `@AGENTS.md`. Claude Code reads AGENTS.md on its own only when no CLAUDE.md exists; with a CLAUDE.md it needs the import, which never loads the file twice ([memory docs](https://code.claude.com/docs/en/memory)).
3. Commit `.claude/settings.json` and `.claude/agents/reviewer.md` from section 8.
4. Gitignore `CLAUDE.local.md`, `.claude/settings.local.json` and `.claude/worktrees/`.
5. Optional, for screenshot checks: `claude mcp add --scope project playwright -- npx -y @playwright/mcp@latest` ([MCP docs](https://code.claude.com/docs/en/mcp)).

### Start a session

1. `git pull --rebase`. For parallel work, start in your own worktree with `claude -w F05-gap-fill`, which creates `.claude/worktrees/F05-gap-fill/` on its own branch ([worktrees docs](https://code.claude.com/docs/en/worktrees)).
2. Run `/context` and check that AGENTS.md and CLAUDE.md are listed.
3. First prompt, copied as is: "Run the start-of-session protocol in AGENTS.md. Then tell me the next feature, its acceptance criteria and your plan, and stop."

### Plan

- Press Shift+Tab until plan mode is on, or start the prompt with `/plan`. Plan one feature ID only. Ctrl+G opens the plan in your editor ([permission modes](https://code.claude.com/docs/en/permission-modes)).
- For the engine, rule files, report template and eval, approve with "Yes, manually approve edits". Auto mode is fine for UI polish.
- A fuzzy feature: "Interview me until you could write the spec, then write it to docs/specs/F0x.md." Then `/clear` and build from the spec ([best practices](https://code.claude.com/docs/en/best-practices)).
- Use `/effort high` for engine and eval work. `ultrathink` in one prompt raises effort for that turn only. A procedure you repeat, such as the session protocols, can become a project skill in .claude/skills/\<name>/SKILL.md that you run as /\<name> (code.claude.com/docs/en/skills).

### Build

- Test first: "Write failing tests for F03 from its acceptance criteria. Run them and show they fail. Commit the tests. Then implement until green. Do not edit the tests." This is the TDD loop in Anthropic's guidance.
- Name the files and what "done" looks like in every prompt.
- UI: paste the mockup or a screenshot, then ask for a Playwright screenshot at 390 px wide (an Android phone) and compare.
- Steering: Esc stops and keeps the work. Esc Esc or `/rewind` rolls back code and conversation, but checkpoints do not track files changed only by shell commands. After two failed corrections, `/clear` and rewrite the prompt ([checkpointing](https://code.claude.com/docs/en/checkpointing)).

### Test

- The `Stop` hook in `.claude/settings.json` runs `npm run verify` after every turn and exits 2 on failure, which sends the error back to Claude and keeps it working ([hooks docs](https://code.claude.com/docs/en/hooks)).
- Ask for evidence, not claims: the commands Claude ran and their output.
- Independent check: "Use the reviewer subagent to compare the diff with the acceptance criteria of F0x in features.json. Report gaps, skip style." Or run `/code-review`.
- After any change to the structuring prompt or schema: `MODEL=<run-name> npm run eval:model`. The gate must pass before merge.

### Commit

- One feature per commit, with the feature ID in the message: `feat(F03): block finalise on missing wound size`.
- Flip `passes` to true in features.json only in the commit that adds the proving test, with the test name as evidence.
- `git push` is an "ask" rule: a human reads the diff before anything leaves the machine.

### End a session

1. Prompt: "Run the end-of-session protocol in AGENTS.md." Claude updates PROGRESS.md, appends one entry to SESSION\_LOG.md, runs `npm run verify` and commits `chore(state): ...`.
2. `/rename F05-gap-fill` so the session can be resumed with `claude --resume`.
3. Exit. A worktree session asks whether to keep or remove the worktree.

### Context and safety rules

- `/clear` between features; `/compact <focus>` in a long session. Keep CLAUDE.md under 30 lines and AGENTS.md under 150. Anthropic's target is under 200 lines per file.
- Anything that must happen every time is a test, a hook or a deny rule, not a sentence in AGENTS.md. Anthropic's docs make the same distinction between guidance and enforcement.
- Never run `--dangerously-skip-permissions` outside a container with no internet. Anthropic says it offers no protection against prompt injection.
- `.env` reads are denied. Only synthetic data enters the repo.
- Headless use, e.g. a nightly prompt-tuning run: `claude --bare -p "<task>" --allowedTools "Read,Edit,Bash(npm run *)" --permission-mode dontAsk --max-turns 20 --output-format json` ([headless docs](https://code.claude.com/docs/en/headless)).

### How this maps to Anthropic's long-running harness

"Effective harnesses for long-running agents" (26 Nov 2025) uses an init script, a progress file, a feature list with a pass/fail field and frequent git commits so a fresh session can resume ([Anthropic Engineering](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)). We keep the pattern and rename the files so every tool can read them.

| Anthropic's harness | MLC Voice repo |
| --- | --- |
| `init.sh` | `scripts/init.sh` |
| `claude-progress.txt` | `PROGRESS.md` (living state) + `SESSION_LOG.md` (append-only history) |
| Feature list JSON, entries with `"passes": false` | `features.json`, `passes` flips only with test evidence |
| "Unacceptable to remove or edit tests" | Same rule in AGENTS.md, plus the `Stop` hook |
| One feature per session, end-to-end test first | Start-of-session protocol, step 4 |
| Descriptive git commits | `feat(F0x): ...` and `chore(state): ...` |

## 8. Cross-agent handoff system

One root `AGENTS.md` is the single source of truth: Codex, Antigravity, Cursor and Copilot read it natively; Claude Code reads it through a one-line `CLAUDE.md`; Gemini CLI reads it after one setting. Living state sits in four files that every agent reads at the start of a session and updates at the end, so a fresh agent can resume where the last one stopped.

### What each tool loads (checked 27 Nov 2026)

| Tool | Version checked | Loads natively | Reads AGENTS.md? | Our shim | Source |
| --- | --- | --- | --- | --- | --- |
| Claude Code | 2.1.332 (npm, 24 Nov 2026) | CLAUDE.md hierarchy (managed, user, project, CLAUDE.local.md), `.claude/rules/`; AGENTS.md only when no CLAUDE.md exists (v2.1.277+) | Conditionally | `CLAUDE.md` whose first line is `@AGENTS.md`; the import never loads it twice | [Claude Code memory docs](https://code.claude.com/docs/en/memory) |
| OpenAI Codex (CLI, IDE, cloud) | CLI 0.172.0 (npm, 24 Nov 2026) | `~/.codex/AGENTS.md`, then `AGENTS.override.md` or `AGENTS.md` in each folder from repo root to working folder; joined root first; stops at `project_doc_max_bytes` (32 KiB default); built once per session | Yes | None. Never add `AGENTS.override.md`: Codex prefers it and no other tool reads it | [Codex AGENTS.md guide](https://learn.chatgpt.com/docs/agent-configuration/agents-md) |
| Google Antigravity (App, IDE, CLI) | App v2.35.2 (25 Nov 2026) | `AGENTS.md`, `GEMINI.md`, `.agents/rules/*.md` (each needs `trigger:` frontmatter or it is silently dropped), from the workspace up to the repo root; `.agent/rules/` is legacy; workflows deprecated in favour of `.agents/skills/` | Yes | `.agents/rules/state-sync.md` (always on): copy artifacts into the repo state files. No `GEMINI.md`, which would load alongside AGENTS.md | [Antigravity rules](https://antigravity.google/docs/rules); [changelog](https://antigravity.google/docs/changelog) |
| Gemini CLI | 0.71.1 (npm, 24 Nov 2026) | `GEMINI.md` hierarchy; `@file` imports | Only when configured | `.gemini/settings.json` with `"context": {"fileName": ["AGENTS.md"]}`. Unpaid and Google One users were moved to Antigravity CLI on 18 Jun 2026 | [Gemini CLI GEMINI.md](https://geminicli.com/docs/cli/gemini-md/) |
| Cursor | Changelog to 20 Oct 2026 (no version numbers) | `.cursor/rules/*.mdc`, root and nested `AGENTS.md`, and `CLAUDE.md` | Yes | None. No `.cursorrules` (legacy) | [Cursor rules](https://cursor.com/docs/context/rules) |
| GitHub Copilot coding agent | Docs undated | `AGENTS.md` anywhere; the nearest wins | Yes | None | [GitHub docs](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions) |

Not confirmed in official docs: where Antigravity stores its task list, implementation plan and walkthrough artifacts. A secondary source says `~/.gemini/antigravity/brain/<id>/`, outside the repo and outside git ([Poehnelt, 3 Feb 2026](https://justin.poehnelt.com/posts/extracting-gold-from-antigravitys-brain/)). Workaround: the always-on rule above, plus the end-of-session protocol, make Antigravity copy their outcome into the repo files.

The [agents.md](https://agents.md) convention is plain Markdown, closest file wins, and is stewarded by the Agentic AI Foundation under the Linux Foundation, formed 9 Dec 2025 ([Linux Foundation](https://www.linuxfoundation.org/press/linux-foundation-announces-the-formation-of-the-agentic-ai-foundation)). We use one root file only, because nested files load differently in each tool.

### The files

| File | Holds | Changes when | Who edits | Limit, enforced by `npm run check:state` |
| --- | --- | --- | --- | --- |
| `AGENTS.md` | Stable rules, commands, protocols | Rarely, by reviewed commit | Anyone | 150 lines, 20 KB |
| `CLAUDE.md`, `.agents/rules/state-sync.md`, `.gemini/settings.json` | Pointers only | Never | Nobody | CLAUDE.md must start with `@AGENTS.md`; no GEMINI.md, AGENTS.override.md or .cursorrules |
| `PROGRESS.md` | Living state: goal, milestone, Now, Next, Done, Blockers, Open questions, Last verified | Every session end, rewritten | Your own Now row on a branch; full rewrite only on main | 80 lines, fixed headings, Done at most 10 |
| `features.json` | Each requirement, acceptance criteria, pass/fail | Only when a test proves it | The feature's owner | `passes: true` needs `evidence.test` pointing to a real file |
| `DECISIONS.md` | ADRs | A new decision | Anyone, append only | Each ADR needs a Status line |
| `SESSION_LOG.md` | History, one entry per session | End of every session | Append only | Header format checked; old lines may not change |
| `scripts/init.sh` | Start-of-session routine | Rarely | Anyone | - |

### Protocols

The start-of-session, while-working, end-of-session, commit and recovery protocols are written once, in `AGENTS.md` below, so every tool follows the same text. Five mechanisms keep two agents from overwriting each other:

1. One feature per branch or worktree (`f05-gap-fill`; `claude -w f05-gap-fill` in Claude Code).
2. Claim before coding: your row under PROGRESS "Now", committed and pushed to main first.
3. State files change on main only, in small `chore(state)` commits after `git pull --rebase`.
4. `SESSION_LOG.md` merges with git's built-in `union` driver, so two appended entries never conflict.
5. `npm run check:state` fails the build on malformed state, so a bad edit is caught at the next verify.

Codex builds its instruction chain once per session, so restart Codex after editing AGENTS.md; Antigravity re-reads rules every turn.

### Templates (all pre-filled; identical copies are in the starter kit)

`AGENTS.md`

```markdown
# AGENTS.md: MLC Voice

The one instruction file for every coding agent: Claude Code, Codex, Antigravity, Cursor, Gemini CLI and Copilot. Tool shims point here.
**Stable rules only.** Changing state lives in `PROGRESS.md`, `features.json`, `DECISIONS.md` and `SESSION_LOG.md`.
Keep this file under 150 lines and 20 KB, because Codex stops reading at 32 KiB in total.

## What we are building
- **The P0 flow:** a doctor dictates injuries in Hinglish → the app builds a wound table → a deterministic rules engine blocks Finalise until every required field is filled → the doctor fills each gap by voice → the app produces a formal English report. A relative scans a QR code and narrates in their own language → "alleged history (as given by …)".
- **Spec:** `docs/BLUEPRINT.md` (PRD = section 4, ADRs = section 6). Requirements and pass/fail status: `features.json`.
- **SYNTHETIC DATA ONLY.** Never commit or send real patient data, real audio, or real names or phone numbers.

## Stack and layout
- TypeScript on Node ≥ 22.18, which runs `.ts` files directly. Use npm. Erasable TS only: no `enum`, `namespace` or parameter properties.
- `src/engine/`: the rules engine. Pure: no network, no clock, no AI, no DOM.
- `rules/*.rules.json`: rule files. Conditions are JSONLogic; every rule has a citation.
- `schemas/`: `wound_table.schema.json` (internal shape) and `llm_structuring.schema.json` (provider-portable LLM contract; convert with `src/engine/normalize.ts`).
- `eval/`: gold set (`gold/`), predictions (`predictions/<run>/`), scorer (`score.ts`) and gates (`thresholds.json`).
- `app/`: Vite + React PWA (created in F16). `server/`: Hono-on-Node server for the built app and `/api/*`; it is the only place API keys live. One container, on the hackathon Docker template (ADR-001).
- `scripts/`: `init.sh`, `check_state.ts`, `check_rules.ts`, `check_claims.ts`, `stop_hook.sh`. `docs/research/`: the source research report (evidence, numbers, claims we must not make).

## Commands
- Install: `npm ci`
- **Everything (run before every commit):** `npm run verify`. This runs the rules, state and claims checks, unit tests and eval gate.
- Unit tests: `npm test`. One file: `node --test src/engine/rules.test.ts`
- Eval: `npm run eval` scores the oracle, a sanity check. `MODEL=<run> npm run eval:model` scores a real model run, with the evidence check on.
- App (after F16): `npm run dev`, `npm run build`, `npm run e2e`

## Non-negotiable product rules (enforced by tests: never weaken a test to pass)
1. The rules engine alone decides whether a report can be finalised. An LLM never decides completeness.
2. The LLM only fills schema fields, and each filled field carries an exact evidence quote from the narration. A value whose quote is not in the narration is dropped.
3. Never infer nature, side, size, depth or weapon. If the doctor didn't say it, store null and let the engine ask.
4. Units: convert mm → cm only. Inches or any other unit → null, and the engine asks.
5. Report text comes from a fixed template over confirmed fields. Never put free LLM prose in the report.
6. The relative's account lives only in `alleged_history`, with the informant's name and relation. It never touches findings.
7. Every change to a dictated value is an audit event in the hash chain.
8. Redact names, phone numbers, addresses and MLC numbers before any text is sent to an LLM; re-attach them locally. Dictation (Wispr) and speech services process raw audio in their clouds before redaction: say so in every notice.
9. Rules cite sources from the rule file's `sources`. A legal pinpoint stays `verified:false` until forensic faculty confirm it.
10. Claims: follow the "What we should NOT claim" table in `docs/research/MLC_Voice_moat_and_patient_tracks.md` (section 4). `npm run check:claims` greps app copy for the worst ones: "integrated with MedLEaPR/Wispr API", "court-proof", "tamper-proof", "DPDP-compliant", accuracy %, "first digital MLC", "reduces liability", "doctors will pay", MedLEaPR "83,960"/"52 lakh", "80% of 400", "G.S.R. 161(E)", a national dog-bite formula, "Form VI co-signed", "PM-RAHAT only on National Highways". Say "MedLEaPR-ready output", "hash-chained edits support a BSA s.63 Part A certificate; the doctor still signs", "built for DPDP".

## Code style
- Small pure functions with explicit types at module boundaries. No new dependency without an ADR in `DECISIONS.md`.
- Test files sit next to the code (`*.test.ts`). Every bug fix starts with a failing test.
- UI strings come from `app/i18n/{en,hi-Latn}.json`. No hard-coded copy.
- Accessibility: label every control; 4.5:1 contrast; never colour alone; 48 px touch targets on the family page.

## Start-of-session protocol (every agent, every session)
1. `pwd`, `git status`, then `git pull --rebase` (only on a clean tree).
2. `bash scripts/init.sh`. It installs dependencies, runs `npm run verify` and prints the state summary.
3. Read `PROGRESS.md`, the last 3 entries of `SESSION_LOG.md` and the `DECISIONS.md` index.
4. **If verify is red on main, fixing it is the task.** Start nothing new.
5. Pick work: the feature in PROGRESS "Next" that is P0, has `passes:false`, has all `depends_on` passing, and is not in "Now".
6. **Claim it.** Add your row to PROGRESS "Now" (feature, person, agent, branch, start time). Commit `chore(state): claim F05 [agent]` on main and push. Then branch: `git switch -c f05-gap-fill`. In Claude Code you can use `claude -w f05-gap-fill` instead.
7. Restate the feature's acceptance criteria from `features.json` and give a 3-7 step plan before editing any code.

## While working
- Work on one feature at a time. Write the failing test first, then the code. Commit small.
- Do not edit another person's claimed feature. On a feature branch, do not edit the state files except your own "Now" row.
- If a decision affects more than one file or adds a dependency, append an ADR to `DECISIONS.md`.
- When stuck after 2 attempts, write the blocker in PROGRESS and stop. Don't guess.

## End-of-session protocol
1. Run `npm run verify`. If it is red, record the failure under PROGRESS "Blockers"; never hide it.
2. `features.json`: set `passes:true` only if a test proves every acceptance line. Set `evidence` to `{test, commit, date}`. Otherwise leave it false.
3. Rewrite `PROGRESS.md` in its fixed format, keeping it under 80 lines: Now, Next, Done (last 10), Blockers, Open questions, Last verified.
4. Append one entry to `SESSION_LOG.md` using the template at the top of that file. Never edit old entries.
5. Commit the code first (`feat(F05): …`), then the state (`chore(state): …`). Push, or open a PR.
6. Leave a clean tree. If you are stopping mid-feature, commit `wip(F05): …` on the branch and write the exact next step in PROGRESS.

## Commit messages
- Use Conventional Commits with the feature ID as the scope: `feat(F03): …`, `fix(F05): …`, `test(F02): …`, `chore(state): …`, `docs(adr): …`.
- Add trailers on every commit: `Agent: claude-code|codex|antigravity|cursor|gemini-cli|human` and `Feature: F05`.

## When files and code disagree (recovery)
- **Code plus passing tests are the truth.** State files describe them, never the other way round.
- If a feature marked `passes:true` has a failing test: set it to false, log it in SESSION_LOG and add it to Blockers.
- If PROGRESS says "done" but `git log` shows no commit: trust git and fix PROGRESS.
- If code contradicts an ADR: either fix the code, or write a new ADR that supersedes the old one. Never edit the old ADR's decision.
- If there is a merge conflict in PROGRESS.md: take main's version, then re-apply only your own row. SESSION_LOG.md merges with `union` (see `.gitattributes`).
- If a "Now" row is older than 12 h with no commits on its branch, treat it as stale: ask the owner, or note it and take over.

## Don't
- Don't use `--dangerously-skip-permissions` or YOLO modes outside a container with no network.
- Don't read `.env`. Don't print or commit keys.
- Don't add GEMINI.md or AGENTS.override.md. They fork the instructions between tools.
- Don't widen scope beyond `features.json`. Propose additions under PROGRESS "Open questions".
```

`CLAUDE.md` (Claude Code shim; Cursor also reads it, so it stays tool-neutral)

```markdown
@AGENTS.md

<!-- Claude Code shim. Claude Code reads AGENTS.md on its own only when no CLAUDE.md exists (v2.1.277+), so this file imports it.
     Keep this file tool-neutral (Cursor also reads CLAUDE.md). Do not add rules here: edit AGENTS.md. -->
```

`.agents/rules/state-sync.md` (Antigravity; a workaround, not a documented feature)

```markdown
---
trigger: always_on
---
Follow AGENTS.md at the repo root: it is the single source of truth for this project.
Antigravity artifacts (task list, implementation plan, walkthrough) do not replace the repo state files.
At the end of every task, copy the outcome into PROGRESS.md, features.json, DECISIONS.md and SESSION_LOG.md
exactly as the end-of-session protocol in AGENTS.md describes, and use the trailer `Agent: antigravity` in commits.
```

`.gemini/settings.json` (Gemini CLI)

```json
{
  "context": { "fileName": ["AGENTS.md"] }
}
```

`PROGRESS.md`

```markdown
# PROGRESS: MLC Voice
<!-- Living state. Max 80 lines. REWRITE this file; history goes to SESSION_LOG.md. Keep these headings in this order: checked by `npm run check:state`. -->

## Goal
Round 2: the P0 flow (F01-F16) runs end to end on a live HTTPS link with synthetic cases, plus the video, the deck and a user test with 3-5 doctors.

## Milestone
M1 Round 2 submission: due 2026-11-29 (time of day not public; confirm on the dashboard). Then M2 Finale 2026-12-13.

## Now
| Feature | Person | Agent | Branch | Started (IST) | Next step |
| --- | --- | --- | --- | --- | --- |

## Next
1. F16 PWA skeleton on the hackathon Docker template, deployed on HTTPS (B)
2. F13 PII redaction + F02 structuring API; choose the model by eval (A)
3. F09 family QR page + 30-min device speech test (C)
4. F04 finalise gate, then F05 gap fill by voice (B)
5. F11 audit hash chain (A)
6. F07 final review, then F08 report, then F12 export (B)
7. F10 alleged history (C); F06 count guard in the UI (A); F15 fallbacks (A); F14 CI green (A)

## Done
- F03 rules engine + 33 tests, 20 of them gold cases (starter kit, 2026-11-27)
- Eval harness locally: 20 synthetic gold cases, scorer, gate, 7 scorer tests (part of F14; CI pending)
- LLM schema + normaliser that drops unquoted or mismatched values, 14 tests (part of F02)

## Blockers
- none

## Open questions
- Q1 What does the Round 2 problem statement say, and what time is the deadline? (C, 2026-11-27 22:00)
- Q2 What does the hackathon Docker template require (base image, port, start command)? (B, 2026-11-28 09:00)
- Q3 Which LLM passes the eval gate? (A, 2026-11-28 14:00)
- Q4 Which family languages pass Web Speech on our phones; the rest go to Sarvam (C, 2026-11-28 12:00)
- Q5 Can a forensic faculty member review rules/injury_report.v1.rules.json before 13 Dec? (C)

## Last verified
2026-11-27 · starter kit · `npm run verify` PASS
```

`SESSION_LOG.md`

```markdown
# SESSION_LOG: MLC Voice
<!-- APPEND-ONLY. Newest at the bottom. Never edit or delete old entries (git merges this file with `union`).
Template, one entry per agent session:

## YYYY-MM-DD HH:MM IST · <agent: claude-code|codex|antigravity|cursor|gemini-cli|human> · <person A/B/C> · <feature IDs>
- Did: <what changed, 1-3 bullets, with commit short SHAs>
- Verified: <`npm run verify` PASS/FAIL + test names that prove any passes:true change>
- State: <features flipped, ADRs added>
- Next: <the exact next step for whoever picks this up>
- Notes: <surprises, blockers, things the next agent must know>
-->

## 2026-11-27 18:30 IST · claude (cowork) · - · F03, F14
- Did: starter kit: AGENTS.md + shims, state files, rules engine (src/engine/rules.ts), rule file v1.2.0, wound-table and LLM schemas, normaliser, 20 synthetic gold cases, scorer + gate, CI workflow.
- Verified: `npm run verify` PASS (54 tests: engine 33, normaliser 14, scorer 7; eval gate on oracle).
- State: F03 passes:true (src/engine/rules.test.ts). F14 stays false until CI is green on GitHub.
- Next: person B starts F16 on the hackathon Docker template; person A runs the first real model through `eval/score.ts`.
- Notes: every legal pinpoint in the rule file is verified:false until forensic faculty review it. An independent review hardened the evidence check (quotes must state the value) and added gates for missed wounds, case fields and wrong sides.
```

`features.json` (structure and three of the 27 entries; the full file is in the kit)

```json
{
  "$comment": "User-facing requirements with acceptance criteria. `passes` flips to true ONLY in the commit that adds the proving test, and `evidence` must name that test. Never delete a feature: set priority to 'cut'. Checked by `npm run check:state`.",
  "version": 1,
  "milestones": {
    "M1": { "name": "Round 2 submission (internal target 9 pm IST; official time of day not public)", "due": "2026-11-29T21:00:00+05:30" },
    "M2": { "name": "Finale (in person; venue to confirm)", "due": "2026-12-13T09:00:00+05:30" }
  },
  "features": [
    {
      "id": "F03", "priority": "P0", "milestone": "M1", "owner": "A", "title": "Deterministic rules engine",
      "user_story": "As a forensic reviewer I can trust that completeness is decided by readable, cited rules, not by AI.",
      "acceptance": [
        "evaluate(case, ruleFile) returns blocking and warning findings, each with wound number, missing fields, gap question and citations",
        "Pure and deterministic: no network, no clock, input not mutated",
        "Every gold case blocks on exactly its expected_blocking list"
      ],
      "depends_on": [], "passes": true,
      "evidence": { "test": "src/engine/rules.test.ts", "commit": "starter-kit", "date": "2026-11-27" }
    },
    {
      "id": "F05", "priority": "P0", "milestone": "M1", "owner": "B", "title": "Fill gaps by voice",
      "user_story": "As a doctor I answer one short question per gap by speaking, and only that field changes.",
      "acceptance": [
        "Gaps are asked one at a time in engine order using the rule's gap_question",
        "The answer is parsed for that field only (same evidence rule as F02); other fields unchanged",
        "New value is read back on screen; doctor can redo",
        "Each change is an audit event (F11)"
      ],
      "depends_on": ["F02", "F04"], "passes": false, "evidence": null
    },
    { "id": "F17", "priority": "P1", "milestone": "M2", "owner": "A", "title": "Dog-bite rule file and one-click rule swap", "user_story": "As a doctor in Punjab, Haryana or Chandigarh I record tooth marks and avulsion so the claim minimum can be computed.", "acceptance": ["rules/dog_bite.v1.rules.json with jurisdiction rule and citation to Rajwinder Kaur (P&H HC, 18 Aug 2023)", "Swap rule file in the UI without code change", "Tooth-mark count and avulsion length required"], "depends_on": ["F03"], "passes": false, "evidence": null }
  ]
}
```

`DECISIONS.md` (format; ADR-001 to ADR-011 are in section 6 and in the kit)

```markdown
# DECISIONS: MLC Voice architecture decision records

Short ADRs. **Append a new ADR to change a decision; never rewrite an old decision.** Mark the old one `Superseded by ADR-0xx`.
Each ADR: context → decision → alternatives → consequences → sources (checked 27 Nov 2026).

| ADR | Decision | Status |
| --- | --- | --- |
| 001 | One-container PWA: Vite + React + TS client, Hono-on-Node server, on the hackathon Docker template | Accepted |

## ADR-001: One-container PWA on the hackathon Docker template
**Status:** Accepted · 2026-11-27
- **Context:** Judges open a live link, and the link must keep working until 2 Dec. The dashboard asks for the codebase "On the Docker template". Microphone access needs HTTPS. The team has 2 days.
- **Decision:** One repo and one container. `app/` is a Vite + React + TypeScript PWA. `server/` is a small Hono-on-Node server for the built app and `/api/*`. API keys exist only in server environment variables.
- **Alternatives:** Native Android (no time); Next.js (no need for SSR); a separate serverless host (may not match the template).
- **Consequences:** Read the Docker template (PROGRESS Q2) before F16.
```

`.claude/settings.json` (syntax checked against Anthropic's settings, permissions and hooks docs)

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "permissions": {
    "allow": [
      "Bash(npm run *)",
      "Bash(npm test)",
      "Bash(npm ci)",
      "Bash(node --test *)",
      "Bash(node eval/*)",
      "Bash(node scripts/*)",
      "Bash(bash scripts/init.sh)",
      "Bash(git status *)",
      "Bash(git diff *)",
      "Bash(git log *)",
      "Bash(git add *)",
      "Bash(git commit *)",
      "Bash(git switch *)",
      "Bash(git pull --rebase)"
    ],
    "ask": [
      "Bash(git push *)",
      "Bash(npm install *)"
    ],
    "deny": [
      "Read(./.env)",
      "Read(./.env.local)",
      "Read(./.env.production)",
      "Bash(git push --force *)",
      "Bash(rm -rf *)"
    ]
  },
  "hooks": {
    "Stop": [
      {
        "hooks": [
          { "type": "command", "command": "bash \"$CLAUDE_PROJECT_DIR/scripts/stop_hook.sh\"" }
        ]
      }
    ]
  }
}
```

`scripts/stop_hook.sh` (exit 2 blocks the end of a Claude turn while verify is red)

```bash
#!/usr/bin/env bash
# Claude Code Stop hook: blocks the end of a turn while `npm run verify` is red (exit 2 = feedback to Claude).
# Blocks once per stop: if Claude is already continuing because of this hook (stop_hook_active), let it stop.
# During the TDD "red" step, `touch .allow-red` to let a turn end with a failing test; delete it afterwards.
input="$(cat)"
if printf '%s' "$input" | grep -Eq '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then exit 0; fi
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/..}" || exit 0
if [ -f .allow-red ]; then echo "stop hook: .allow-red present, skipping verify" >&2; exit 0; fi
npm run -s verify 1>&2 || { echo "stop hook: npm run verify failed. Fix it, or record it under PROGRESS Blockers." >&2; exit 2; }
```

`.claude/agents/reviewer.md` (independent, read-only check before `passes` flips)

```markdown
---
name: reviewer
description: Skeptical, read-only reviewer. Use after a feature is implemented to check the diff against that feature's acceptance criteria in features.json and the non-negotiable rules in AGENTS.md. Reports gaps; never edits files.
tools: Read, Grep, Glob, Bash
---
You review one feature of MLC Voice. You did not write this code; assume it is wrong until shown otherwise.

1. Run `git diff main...HEAD --stat` and `git diff main...HEAD`. Read the feature's entry in features.json.
2. For each acceptance line, find the test that proves it. Name the test, or say "NOT PROVEN".
3. Check the AGENTS.md product rules 1-10, especially: no inferred findings, evidence quotes, no LLM prose in the report, alleged history kept apart, PII redaction before network calls, no banned claims in UI copy.
4. Run `npm run verify` and report the result.
5. Output: a verdict (PASS / FAIL), a numbered list of gaps (file:line, what's wrong, the smallest fix), and whether `passes` may be set to true. Skip style comments.
Do not modify any file. Do not run git commands that change state.
```

`.gitattributes`

```bash
# SESSION_LOG.md is append-only: on a merge conflict keep both sides' new lines.
SESSION_LOG.md merge=union
*.json text eol=lf
*.md text eol=lf
*.ts text eol=lf
*.sh text eol=lf
```

`scripts/init.sh`, `scripts/check_state.ts`, `scripts/check_rules.ts` and `.github/workflows/ci.yml` are code; they are in the kit and run as part of `npm run verify`.

## 9. Build plan

Build the P0 flow by Saturday night and spend Sunday on tests, fixes, the video and the deck. Submit by 9 pm Sunday 29 Nov with three hours of buffer. The public page says "29 Nov Submit your build" and the dashboard says "Your 3-day build 27-30 Nov"; no time of day is public, so plan for 29 Nov and treat 30 Nov as luck.

Submission (dashboard, behind login): codebase "On the Docker template", a live link "Working until 2 Dec", a public video walkthrough (length not stated), and an idea deck. Feature IDs refer to `features.json`; A, B and C are the roles in Assumptions. F03, the rules engine, is already done in the kit.

### To Round 2: hour by hour (IST)

| When | A: engine, rules, eval | B: doctor app, report | C: family flow, research, demo | Features |
| --- | --- | --- | --- | --- |
| Fri 27, 7-8 pm | `git init`, push the starter kit, get CI green | Download the Docker template; activate Wispr Pro (promo FLOW4SCALER), set Hinglish | Read the Round 2 problem statement and judging criteria; write a 5-line mapping; confirm the deadline time | F14, Q1, Q2 |
| Fri 27, 8-11 pm | F13 redaction; F02 `/api/structure` with two providers; `eval/run_model.ts`; first scored runs | F16 skeleton on the template, HTTPS deploy; F01 narration box; test Wispr paste into the textarea | Recruit 5 doctors and 3 relative stand-ins; print case cards; build the speech test page | F13, F02, F16, F01 |
| Fri 27, 11 pm-midnight | Pick the model by eval gate (Q3) | Narration to table on screen, end to end | Book test slots for Sat 2-6 pm and Sun 9 am-1 pm | F02 |
| Sat 28, 7-9 am | F11 hash chain + `verifyChain()` tests | F04 gate UI on the shared engine | 30-minute device speech test; decide language routing (Q4) | F11, F04, F09 |
| Sat 28, 9 am | **Scope freeze** | **Scope freeze** | **Scope freeze** | - |
| Sat 28, 9 am-1 pm | F06 count guard in the UI; ADR-011 gap parsers with tests from syn-006, syn-014, syn-017 | F05 gap fill by voice; F07 final review | F09 family page complete; F10 alleged history kept apart | F06, F05, F07, F09, F10 |
| Sat 28, 1-2 pm | **Dry run 1**, whole team: one 3-wound case and one family account, through final review (the report lands in the afternoon); C pilots the test script |  |  | all P0 |
| Sat 28, 2-6 pm | F15 error states and offline; support Round A tests as wizard | F08 report template and print view with Noto fonts; F12 export | **Round A user tests** (Wizard-of-Oz allowed) | F15, F08, F12 |
| Sat 28, 6-10 pm | Fix top 3 problems from Round A | Fix top 3 problems from Round A | Rank problems; write the video script | - |
| Sat 28, 10 pm-midnight | Eval gate on the chosen model in CI; `npm run verify` green | Deploy; **dry run 2** | Deck outline | F14 |
| Sun 29, 9 am-1 pm | Bug fixes only; launch checklist (section 10) | Bug fixes only; feature freeze at noon | **Round B user tests** on the live build | - |
| Sun 29, 1-4 pm | README; tag `v0.2.0` | Drive the 3-minute video recording | Narrate the video; fill the results sheet with intervals | - |
| Sun 29, 4-7 pm | Final verify; check the live link on 2 phones | Check the synthetic banner on every screen | Idea deck with results and the cost slide | - |
| Sun 29, 7-9 pm | **Submit** (all three check the form together) |  |  | - |
| Sun 29, 9 pm-midnight | Buffer only |  |  | - |

**Error-budget rule** (product rule 8): if two dry runs fail, stop adding features and fix until two consecutive dry runs pass.

### To the finale: day by day

| Day | Work | Features |
| --- | --- | --- |
| Mon 30 Nov | Retro; SESSION\_LOG entries; rest. If the deadline turns out to be 30 Nov, this is the buffer day | - |
| Tue 1 Dec | Ask a forensic faculty member to review the rule file (Q5); MedLEaPR blank-field test with a casualty MO; grow the gold set to 40 cases | F26 prep |
| Wed 2 Dec | Shortlist announced. A: dog-bite rule file and one-click swap. B: body diagram. C: one family narration filling three documents | F17, F21, F18 |
| Thu 3 Dec | History mismatch flag; hit-and-run flag; finish F18 | F19, F20, F18 |
| Fri 4 Dec | WCAG 2.2 AA pass (axe-core, TalkBack); local anonymous metrics | F22, F23 |
| Sat 5 Dec | **User test round C** on the P1 build: 5 doctors, 3 relatives, SUS | - |
| Sun 6 Dec | Fixes; raise eval gates to field F1 0.95 and side accuracy 0.98; latency instrumentation | F25 |
| Mon 7 Dec | Cloud speech fallback for languages that failed; faculty review mode; mark pinpoints verified where faculty confirm | F24, F26 |
| Tue 8 Dec | Threat model and privacy review; screenshot every pricing page for the cost slide; launch checklist | - |
| Wed 9 Dec | Rehearse the demo 3 times; record a backup video | - |
| Thu 10 Dec | Freeze P1. Plan the 24-hour finale build: a snakebite or Rajasthan-proforma rule file built live shows the engine generalises | F27 |
| Fri 11 Dec | Offline demo kit: local server, own hotspot, two charged Android phones, a laptop with Wispr signed in | F15 |
| Sat 12 Dec | Travel; dry run on the venue network | - |
| Sun 13 Dec | Finale: build and demo | F27 |

## 10. Evaluation, safety, demo and launch

The eval harness already runs in the starter kit. Every push checks the scorer and its gates against a perfect baseline. Once F02 adds eval/run\_model.ts, a nightly job scores the real model on 20 synthetic Hinglish cases. It fails on any hallucinated field, missed wound, wrong side or wrong wound attribution, and on any case the model would let finalise when the gold table blocks.

### Evaluation harness

**Gold set** (`eval/gold/syn-001.json` to `syn-020.json`; generator `eval/make_gold.py`). Each case holds a synthetic narration, a gold wound table and its expected blocking findings. The cases cover:

- complete cases;
- missing size, nature, side or BNS clause;
- left/right self-correction ("left... nahi nahi, right");
- Hindi number words (dhai, saadhe teen) and spoken decimals ("ek point paanch");
- mm units, and inches that must not be converted;
- a stated count that disagrees with the wounds described;
- grouped bilateral wounds;
- hearsay mixed into the narration;
- English-heavy and Devanagari-mixed text;
- a dog bite.

The engine test checks each case's expected blocking list, so the gold set also tests the rules.

**Scoring** (`eval/score.ts`). Predicted wounds are matched one-to-one to gold wounds by region, side, type and size, by brute force for at most 7 wounds. Then, per field (region, side, type, length, width, depth, depth description, nature, weapon, BNS clause), each value is one of:

- **correct**;
- **hallucinated**: filled, but gold is empty;
- **wrong**: both filled, different;
- **missed**: gold filled, prediction empty.

It reports precision, recall and F1 per field. It also counts:

- missed and extra wounds;
- attribution errors: a wrong value that belongs to another wound;
- side accuracy;
- unsupported fields: a filled value whose evidence quote is not in the narration;
- false-finalisable cases;
- gap detection precision and recall.

It runs the rules engine on both the prediction and the gold table.

**Gates** (`eval/thresholds.json`; a breach exits with code 1 and fails CI):

| Metric | Round 2 gate | Finale gate |
| --- | --- | --- |
| Hallucinated fields | 0 | 0 |
| Hallucinated wounds | 0 | 0 |
| Missed wounds | 0 | 0 |
| Case-level fields wrong (stated count, "no other injuries") | 0 | 0 |
| False-finalisable cases | 0 | 0 |
| Unsupported fields (quote missing, or not stating the value) | 0 | 0 |
| Attribution errors | 0 | 0 |
| Wrong sides | 0 | 0 |
| Side accuracy | at least 0.95 | at least 0.98 |
| Lowest per-field F1 | at least 0.90 | at least 0.95 |
| Gap recall | at least 0.90 | at least 0.95 |

The scorer's own tests inject each failure into a perfect baseline and check that it is caught:

- an invented nature;
- a flipped side;
- swapped sizes;
- a dropped wound;
- a silent inch conversion;
- an unsupported quote.

**Word-level accuracy** for family speech: record our own synthetic scripts per language (team voices only). Compute WER after NFC normalisation, lower-casing and punctuation removal. Where scripts differ (Latin Hinglish against Devanagari), transliterate first or report character error rate. Report it per language, internally only; never quote it as a product claim.

**CI** (`.github/workflows/ci.yml`):

- **Every push:** `npm run verify` runs the rules check, state check, unit tests and eval on the oracle, with no API keys needed.
- **Nightly at 2 am IST, or on demand:** the `eval-live` job runs `eval/run_model.ts` (built in F02) with keys from repository secrets, scores with the evidence check on, and uploads the report.
- **When a model is chosen:** commit its predictions under `eval/predictions/<model>/` (un-ignore that folder) so the score is reproducible.

**Growing the set:** reach 40 cases before 6 Dec: at least 2 failing cases per blocking rule, 6+ wound narrations, speech-noise variants (char/chaar, das/dus), English-only, and family narrations for F18.

Commands: `npm run eval` (oracle sanity check), `MODEL=claude-haiku-5-5 npm run eval:model`, `npm run verify`.

### Failure modes and safety

| Failure | Example | What stops it | Proven by |
| --- | --- | --- | --- |
| Misheard number | "char" for "chaar"; "45" for "4.5" | Every number needs a quote from the narration; R-W09 warns on a length over 40 cm; final review shows each number in large type beside its quote; deterministic parsers (ADR-011) | syn-006, syn-017; normaliser tests |
| Wrong or unconverted unit | "do inch lamba" | Only mm converts to cm; any other unit becomes null and R-W04 asks for cm | syn-007, syn-014; scorer test "inch converted silently" |
| Left/right confusion | "left... nahi nahi, right forearm" | Side is always the patient's; UI prints PATIENT'S LEFT/RIGHT; R-W02 blocks a missing side on every part except nose and chin (midline is a valid answer); a quote naming both sides is dropped; both sides heard means ask again | syn-005, syn-012; side-accuracy gate |
| Missing wound | Says three injuries, describes two | R-C01 needs a stated count or "no other injuries"; R-C02 blocks when counts differ; body diagram in P1 | syn-008, syn-011; scorer test "dropped wound" |
| Value on the wrong wound | Wound 2's size lands on wound 3 | Quotes kept per wound and field; final review per wound; attribution gate is 0 | Scorer test "sizes swapped" |
| Invented finding | Model adds "simple" never said | Normaliser drops values without a quote; the engine then blocks; false-finalisable gate is 0 | syn-004; normaliser test |
| Hearsay as a finding | "truck ne takkar maari" becomes a weapon | Schema says a relative's story is not a weapon finding; gold case; doctor confirms at review | syn-015 |
| Relative contradicts doctor | Family says a fall; doctor records an incised wound from a sharp weapon | Never reconciled by the app: findings stay the doctor's, and the family account stays labelled "as given by". P1 flags date, time and place mismatches for a human; the app never suggests narrative edits (fraud guardrail) | Engine test "a relative contradicting the doctor never changes findings or the gate"; R-H01/R-H02; F19 in P1 |
| Family speech wrong | Wrong language or script; noisy ward | Explicit language choice; on-screen read-back; re-record; staff can type | Device test; Round A/B tests |
| Service down | No network; LLM timeout; Wispr off | Typed entry into the same gate; drafts kept in IndexedDB | F15 acceptance |
| Clinical delay | Documentation competes with care | Documentation only, after stabilisation; no triage, diagnosis or clinical advice | Non-goals; demo script |
| Leaked link | QR photo forwarded | Single-use token, 30-minute expiry, no personal data in the URL | F09 acceptance |

### 3-minute demo script

| Time | On screen | Said (short, no banned claims) |
| --- | --- | --- |
| 0:00-0:20 | *Gautam* line and the Mylapalli audit | "Courts now criticise incomplete injury reports, not just illegible ones. In one audit, size was missing in 80% of the reports checked for it. 4.71 lakh people were injured on Indian roads in 2024." |
| 0:20-1:20 | Doctor dictates a 3-wound synthetic case with Wispr Flow in Hinglish; table fills; Finalise shows "2 required fields missing" | "The doctor keeps examining and keeps talking. The rules engine, not the AI, decides what's missing, and every rule cites its source." Doctor answers "Wound 2, right knee: size?" by voice; the gate opens. |
| 1:20-1:55 | Phone scans the QR, picks हिन्दी, speaks, sees the read-back, confirms | "The brother tells it once, in Hindi. It is recorded as his account, kept apart from the findings." |
| 1:55-2:25 | Final review in large type; report PDF with numbered injuries, opinion with the s.116 clause, alleged history, audit hash; copy blocks | "A formal English report written only from what the doctor confirmed, ready to enter into MedLEaPR." |
| 2:25-2:45 | Results slide | "\[x\] of \[n\] doctors finished unaided by voice (95% interval \[a-b\]%). \[Only if the latest eval run shows it:\] zero hallucinated fields on our 20 synthetic cases." At the finale: one click swaps to the dog-bite rule file. |
| 2:45-3:00 | Cost and ask | "AI cost under ₹1 a report on the cheapest stack. We are looking for one forensic medicine department to pilot the rule library." |

Keep the "SYNTHETIC DATA" banner visible throughout. Record a backup video of a clean run in case the venue network fails.

### Launch checklist

**Privacy and security**

- [ ] Synthetic-data banner on every screen; no real data in the repo
- [ ] Redaction tests pass; the browser network log shows no seeded names or phone numbers
- [ ] API keys only in server environment variables; none found in the client bundle
- [ ] QR token single-use, 30-minute expiry, no personal data in the URL
- [ ] Sarvam retention set to 0 days; paid LLM tier; Wispr used with synthetic data only
- [ ] Demo cases deleted after 24 hours
- [ ] One-page threat model done (spoofed QR, leaked link, prompt injection inside a narration, key theft)

**Accessibility (WCAG 2.2 AA)**

- [ ] Every control labelled; doctor flow works by keyboard alone
- [ ] Text contrast at least 4.5:1; missing fields shown with icon and text, never colour alone
- [ ] Family page: 48 px targets, native-script language buttons, readable at 200% text size, no timed auto-dismiss

**Error states** (each shows a plain message and a way forward, tested by hand)

- [ ] Offline
- [ ] LLM timeout
- [ ] Speech unavailable
- [ ] Microphone denied
- [ ] Storage error
- [ ] Expired QR
- [ ] Wispr not running

**Reliability**

- [ ] Two consecutive clean dry runs
- [ ] Live link checked from two phones; up until 2 Dec
- [ ] Backup video; offline demo kit for the finale

**Claims**

- [ ] Deck, UI and README scanned for the banned claims in AGENTS.md rule 10
- [ ] Every number on a slide has a source and a date; pricing pages screenshotted on pitch day

**Latency budget (p95, measured in F25)**

| Step | Budget |
| --- | --- |
| Narration to wound table | 8 s (target 5 s) |
| Rules engine evaluation | 50 ms |
| Gap answer to updated field | 2 s with a parser; 5 s with the LLM fallback |
| Family utterance to transcript | 4 s |
| Finalise to print view | 1 s |

**Cost per report** (AI only, excluding the Wispr seat; prices from the report, checked 27 Nov 2026)

| Route | Cost |
| --- | --- |
| Languages that pass Web Speech (Gemini 2.5 Flash-Lite or Claude Haiku 5.5) | ₹0.12-0.14 |
| Languages routed to Sarvam for 2 minutes of family audio | About ₹1.10 before GST |

So "under ₹1 a report" holds only on the Web Speech route; say "about ₹1" if Sarvam carries the family side. F25 logs tokens per report so the slide uses measured numbers.

## 11. Sources

All checked 27 Nov 2026 by our research agents. "Undated" means the page shows no date. "(secondary)" marks a source that is not first-hand. Evidence on the problem, MLC volumes, MedLEaPR adoption and costs comes from the research report ("MLC Voice moat and patient tracks", 27 Nov 2026) and is not repeated here.

**Hackathon and Wispr Flow**

- [India Runs on Voice, official page](https://hackos.scaler.com/wispr/), undated; dashboard behind login: [hackos.scaler.com/wispr/dashboard.html](https://hackos.scaler.com/wispr/dashboard.html)
- Wispr: [Use Flow with multiple languages](https://docs.wisprflow.ai/articles/3191899797-use-flow-with-multiple-languages), updated Nov 2026; [HIPAA compliance](https://docs.wisprflow.ai/articles/4218718535-hipaa-compliance-healthcare-use), Nov 2026; [Flow API quickstart](https://api-docs.wisprflow.ai/quickstart), undated; [India pricing](https://wisprflow.ai/india), undated
- [TechCrunch, Wispr Flow Android launch](https://techcrunch.com/2026/02/23/wispr-flow-launches-an-android-app-for-ai-powered-dictation), 23 Feb 2026 (secondary)

**Speech recognition**

- [MDN browser-compat-data: SpeechRecognition](https://github.com/mdn/browser-compat-data/blob/main/api/SpeechRecognition.json), main branch; [MDN: Using the Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API), 16 Nov 2026; [MDN: SpeechRecognition.available()](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/available_static), 16 Nov 2026
- [blink-dev: on-device recognition quality](https://groups.google.com/a/chromium.org/g/blink-dev/c/P8P-x7AnC6I), 5 May 2026; [blink-dev: intent to ship on-device Web Speech](https://groups.google.com/a/chromium.org/g/blink-dev/c/VNOok2dbmHM), 2025
- [Google Cloud Speech-to-Text supported languages](https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages), 10 Nov 2026; [Chirp 3](https://docs.cloud.google.com/speech-to-text/docs/models/chirp-3), 24 Nov 2026
- Sarvam: [Saaras model](https://docs.sarvam.ai/api/getting-started/models/saaras.md), undated; [Introducing Saaras V4](https://sarvam.ai/blogs/introducing-saaras-v4), 25 Sep 2026; [pricing](https://docs.sarvam.ai/api/getting-started/pricing.md), undated; [data retention](https://docs.sarvam.ai/api/platform/data-retention.md), undated
- [ElevenLabs Scribe v3](https://elevenlabs.io/blog/scribe-v3), 10 Nov 2026; [Deepgram models](https://developers.deepgram.com/docs/models-overview), undated; [AssemblyAI models](https://www.assemblyai.com/llms/models.md), entries to 17 Nov 2026
- [AI4Bharat IndicConformer](https://huggingface.co/ai4bharat/indic-conformer-600m-multilingual), undated; [Indic-Transcribe](https://huggingface.co/bodhan-ai/indic-transcribe-core), Sep 2026; [BHASHINI onboarding](https://bhashini.gitbook.io/bhashini-apis/pre-requisites-and-onboarding), undated

**LLMs, rules, audit, PWA, PDF**

- [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs), undated; [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing), undated
- [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output), 18 May 2026; [Gemini API reference](https://ai.google.dev/api/generate-content), 26 Oct 2026; [Gemini models](https://ai.google.dev/gemini-api/docs/models), 28 Oct 2026
- [OpenAI structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), undated; [OpenAI models](https://developers.openai.com/api/docs/models), undated
- [JsonLogic](https://jsonlogic.com/), undated; [Ajv](https://ajv.js.org/json-schema.html), undated; [json-rules-engine](https://github.com/CacheControl/json-rules-engine), undated; [CEL](https://cel.dev/), undated; [OPA Wasm](https://www.openpolicyagent.org/docs/wasm), undated; versions from the [npm registry](https://www.npmjs.com/)
- [MDN SubtleCrypto.digest](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest), 28 Dec 2025; [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785), Jun 2020; [RFC 9162](https://www.rfc-editor.org/rfc/rfc9162), Dec 2021
- [MDN getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia), 30 Nov 2025; [MDN Background Sync](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API), 22 Apr 2024; [vite-plugin-pwa releases](https://github.com/vite-pwa/vite-plugin-pwa/releases), v2.0.0, 3 Oct 2026
- [pdf-lib issue 1409](https://github.com/Hopding/pdf-lib/issues/1409), 2023; [jsPDF issue 3479](https://github.com/parallax/jsPDF/issues/3479), 2022; [react-pdf issue 3310](https://github.com/diegomura/react-pdf/issues/3310), 2026; [Chromium Blink fonts](https://chromium.googlesource.com/chromium/src/+/HEAD/third_party/blink/renderer/platform/fonts), HEAD

**Indian law and medico-legal practice**

- [DPDP Act 2023, India Code](https://www.indiacode.nic.in/bitstream/123456789/22037/2/a2023-22.pdf), 11 Aug 2023; [DPDP Rules 2025, G.S.R. 846(E), MeitY](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf), 13 Nov 2025
- [Bharatiya Nyaya Sanhita 2023, India Code](https://www.indiacode.nic.in/bitstream/123456789/20062/1/a202345.pdf) (s.114, s.116); [Bharatiya Sakshya Adhiniyam 2023, India Code](https://www.indiacode.nic.in/bitstream/123456789/20063/1/aa202347.pdf) (s.63 and Schedule)
- [SCC Online on Pune Bar Association v Union of India](https://www.scconline.com/blog/post/2026/07/08/sc-upholds-admissibility-of-electronic-evidence-under-section-63-4-bsa/), 8 Jul 2026 (secondary)
- [AIIMS Rishikesh Medico-legal Manual / MLC SOP](https://aiimsrishikesh.edu.in/images/upload_documents/MLC%20SOP.pdf), 2025; [AIIMS Rajkot Medico-Legal Manual v1.0](https://aiimsrajkot.edu.in/sites/default/files/inline-files/Medico-Legal%20Manual%20%28SOP%29%20AIIMS%20Rajkot_compressed.pdf), 2024-25
- [NIC Informatics: MedLEaPR](https://informaticsweb.nic.in/sites/default/files/medleapr.pdf), Jan 2026; [NIC Informatics: MedLEaPR](https://informaticsweb.nic.in/sites/default/files/MedLeaPR.pdf), Apr 2013

**Coding agents**

- Claude Code: [memory](https://code.claude.com/docs/en/memory), [best practices](https://code.claude.com/docs/en/best-practices), [permission modes](https://code.claude.com/docs/en/permission-modes), [settings](https://code.claude.com/docs/en/settings), [hooks](https://code.claude.com/docs/en/hooks), [subagents](https://code.claude.com/docs/en/sub-agents), [skills](https://code.claude.com/docs/en/skills), [MCP](https://code.claude.com/docs/en/mcp), [headless](https://code.claude.com/docs/en/headless), [worktrees](https://code.claude.com/docs/en/worktrees), [checkpointing](https://code.claude.com/docs/en/checkpointing), all undated; [CHANGELOG](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md), 2.1.332; [npm](https://registry.npmjs.org/@anthropic-ai/claude-code), 24 Nov 2026
- Anthropic Engineering: [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents), 26 Nov 2025; [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), 29 Sep 2025; [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), 19 Dec 2024; [Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents), 11 Sep 2025; [Agent Skills](https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills), 16 Oct 2025; [Harness design for long-running application development](https://www.anthropic.com/engineering/harness-design-long-running-apps), 24 Mar 2026
- [agents.md](https://agents.md), undated; [Linux Foundation: Agentic AI Foundation](https://www.linuxfoundation.org/press/linux-foundation-announces-the-formation-of-the-agentic-ai-foundation), 9 Dec 2025
- [Codex AGENTS.md guide](https://learn.chatgpt.com/docs/agent-configuration/agents-md), undated; [Codex config reference](https://learn.chatgpt.com/docs/config-file/config-reference), undated
- [Antigravity rules](https://antigravity.google/docs/rules), undated; [Antigravity workflows to skills](https://antigravity.google/docs/migration/workflows-to-skills), undated; [Antigravity changelog](https://antigravity.google/docs/changelog), 25 Nov 2026
- [Gemini CLI GEMINI.md](https://geminicli.com/docs/cli/gemini-md/), 18 Jun 2026; [Cursor rules](https://cursor.com/docs/context/rules), undated; [GitHub Copilot repository instructions](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions), undated

**Product practice and user research** (full list in section 2)

- [Amazon: insider look at Working Backwards](https://www.aboutamazon.com/news/workplace/an-insider-look-at-amazons-culture-and-processes), 9 Feb 2021; [HEART, CHI 2010](https://research.google.com/pubs/archive/36299.pdf); [Google SRE book](https://sre.google/sre-book/table-of-contents/), undated; [Netflix Tech Blog: Decision making at Netflix](https://netflixtechblog.com/decision-making-at-netflix-33065fa06481), 7 Sep 2021; [Microsoft: Guidelines for Human-AI Interaction](https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/), 2019; [Apple HIG accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility), 9 Jun 2025; [WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/), 5 Oct 2023
- [Google NBU voice playbook](https://static.googleusercontent.com/media/nextbillionusers.google/en//tools/voice-playbook.pdf), Jun 2021; [Medhi et al., ToCHI 2011](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/ToCHI2711_Medhi.pdf); [Avaaj Otalo, CHI 2010](https://hci.stanford.edu/publications/paper.php?id=144)
- NN/g: [5 users](https://www.nngroup.com/articles/why-you-only-need-to-test-with-5-users/), Mar 2000; [think-aloud](https://www.nngroup.com/articles/thinking-aloud-the-1-usability-tool/), 2012; [Wizard of Oz](https://www.nngroup.com/articles/wizard-of-oz/), 2024. [Faulkner 2003](https://doi.org/10.3758/BF03195514); [Sauro and Lewis 2005](https://lgreski.github.io/datasciencedepot/references/EstimatingCompletionRatesSauro-Lewis.pdf); [MeasuringU SUS](https://measuringu.com/?p=495), 2018
