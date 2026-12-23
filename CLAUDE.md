# TeamKompass

Angular app for managing youth football teams (squad, events with player
ratings, player profiles, opponent analysis, lineup, planning, roles and
access), backed by Firebase (Auth + Firestore) and hosted on Firebase Hosting.
One code base in `angular/`, one build configuration and one hosting target
per team.

## Repo layout — read this before editing

- `angular/`: **the app** (Jira epic SCRUM-40). Own `package.json`; from the
  repo root `npm run verify` runs the root tests and lints, builds (default
  build + every team build) and tests it. It is deployed on every merge to
  `main`, five times — same code, different build configuration:
  - default build → hosting target `u14` → https://teamkompass-u14.web.app/
    (test team `teamId: U14`, data copied from `mein-team` — never write to
    `mein-team` from there; `FIREBASE_SETUP.md` §8);
  - `ng build -c production,mein-team` (`teamId: mein-team`) → target `main`
    → https://teamkompass-b8aac.web.app/, the **live main team with real
    data** (since SCRUM-208);
  - `ng build -c production,u17` (`teamId: U17`) → target `u17` →
    https://teamkompass-u17.web.app/, the **live U17 team with real data**
    (since SCRUM-169);
  - `ng build -c production,u15` (`teamId: U15`) → target `u15` →
    https://teamkompass-u15.web.app/, the **live U15 team with real data**
    (since SCRUM-210);
  - `ng build -c production,u19` (`teamId: U19`) → target `u19` →
    https://teamkompass-u19.web.app/, the **live U19 team with real data**
    (since SCRUM-503).

  So an Angular change is live for real U19, U17, U15 and main-team users right
  after merge — say so. Every PR gets a preview channel of the **default
  build (test team `U14`) on target `u14`** only — since SCRUM-206 a PR
  preview must never ship a live-team build (`U17`, `mein-team`, `U15`, `U19` =
  real data); `tests/preview-guard.test.mjs` enforces this for every deploy
  step in `firebase-hosting-pull-request.yml`, with no exceptions, and
  rejects any preview target that is not an Angular build. Targets `main`,
  `u15`, `u17` and `u19` therefore have **no** PR preview. A new preview (e.g.
  another team build) must likewise use the test team. Note U14 still lives
  in the production Firebase project with data copied from `mein-team`.
  Team builds only swap `src/environments/environment.<team>.ts` and
  `teams/<team>/manifest.webmanifest` (`angular/README.md`, "Builds je
  Team"). A new team with its own hosting target means a build
  configuration there, one more hosting target in `.firebaserc` +
  `firebase.json`, and one more artifact + deploy step in
  `.github/workflows/firebase-hosting-merge.yml` (`FIREBASE_SETUP.md` §6).
- `firestore.rules`: deployed to the real `teamkompass-b8aac` Firebase
  project on every push to `main` that touches this file (see
  `.github/workflows/firestore-rules-deploy.yml`). Trainer role gets
  full read/write; player role is restricted to their own profile/ratings.
  Already generic per `teamId`, so a new team never needs rule changes.
  Emulator tests in `tests/rules/` (`rules-tests.yml`).
- `tests/*.test.mjs` (root, `node --test`): repo-level checks — hosting
  config, workflows, preview guard, scripts, plus source checks on
  `angular/`. Unit tests of the app itself live next to the code in
  `angular/src/**/*.spec.ts`.
- `scripts/`: one-off admin scripts run by the PO (`copy-team`,
  `assign-clubs`, `create-club-invite`) and the preview guard
  (`preview-guard-lib.mjs`).
- `.github/workflows/`: `firebase-hosting-merge.yml` (verify + deploy all
  five targets on merge), `firebase-hosting-pull-request.yml` (verify + U14
  preview), `firebase-preview-cleanup.yml`, `firestore-rules-deploy.yml`,
  `rules-tests.yml`, `quality.yml`.
- **Archived old app.** The former framework-free app (`outputs/team-manager`,
  `outputs/u15`, `outputs/u17` and the simpler root copy `index.html` /
  `app.js` / `styles.css`) was removed from `main` in SCRUM-211. It only
  lives in git history (archive commit and rollback steps:
  `FIREBASE_SETUP.md` §11). Don't build features for it; comments in
  `angular/` that say "wie Alt-App app.js: …" refer to that archived code.

**One code base.** A feature request against "the app" means a change in
`angular/`; every team build picks it up automatically. Team-specific
behaviour belongs in the team's environment file, not in a copy of the code.
If a change only affects one team's build or one hosting target, say so
explicitly and why.

## PR / merge workflow

Once a PR opened here (by Claude) has green CI and no unresolved blocking
review comments, merge it without waiting for an explicit "please merge"
each time — the repo owner asked for this standing default. This still
means: keep driving CI failures to green and addressing review comments
first, and still ask before merging (or don't merge) if a change is
genuinely ambiguous, architecturally significant, or touches
`firestore.rules`/auth in a way whose real-world effect is uncertain.

Merging to `main` deploys straight to the live, real production app (every
Firebase Hosting target + Firestore rules) with no staging step — there
is no "merge but don't deploy". Treat that as the standing cost of this
default, not a reason to ask each time.

Exception: a PR that adds a *new* hosting target (new team build with a
new entry in `.firebaserc`/`firebase.json`/
`firebase-hosting-merge.yml`) needs the corresponding Firebase Hosting site
created first (`firebase hosting:sites:create <site-id>` or via Firebase
Console — not possible from here without Firebase credentials). Merging
before that site exists makes the new deploy step in the merge workflow
fail on every future merge to `main`, not just this one. Hold that PR and
say so explicitly instead of auto-merging; merge once the repo owner
confirms the site (and the team's first trainer account, per
`FIREBASE_SETUP.md` §6) exists.

## Scrum workflow (Jira)

Work is planned in Scrum. The repo owner is the **Product Owner**; Claude
acts as the **development team** (and facilitates: proposes sprint plans,
keeps the board current, reports at sprint end).

- Backlog/board: Jira project `SCRUM` ("Teamkompass") on
  `pascalrdcvh.atlassian.net`, board 1. Epics: SCRUM-5 Sicherheit &
  Datenschutz, SCRUM-6 Bugs, SCRUM-7 Neue Funktionen, SCRUM-8 Technik &
  Wartung. Bugs are `Task` + label `bug` (the project has no Bug type),
  features are `Story`.
- **Claude decides sprint scope and goal** (standing instruction from the PO,
  2026-10-01). The PO still owns the product direction and can change any
  sprint at any time; an explicit PO instruction always wins. Work only on
  tickets in the active sprint, plus critical findings (see below).
- **Critical findings are fixed promptly.** Anything affecting data
  protection, security, data loss or wrong core numbers (marks, workload,
  availability) gets priority `High`, goes into the active sprint
  immediately and is worked next — it does not wait for the next sprint.
  Everything else spotted while working becomes a backlog ticket under the
  matching epic — not silently fixed in an unrelated PR.
- Unclear or contradictory acceptance criteria → ask the PO before
  building, don't guess.
- Ticket flow: `Zu erledigen` → `In Bearbeitung` (when starting) →
  `In Überprüfung` (PR open) → `Genehmigt` (set by the PO only) → `Erledigt`
  (merged to `main`, i.e. live). Status `Frage` (column "Fragen an den PO"):
  Claude puts a ticket there with the question as a ticket comment; once the
  PO has answered, Claude moves it back to `In Bearbeitung`.
  Put the key in the PR title and commits (`SCRUM-15: …`) and comment the PR
  link plus a short "what changed / how to check" on the ticket.
- **Ticket comments are written for the PO, in plain German (standing
  instruction from the PO, 2026-10-06).** Not developer jargon (no
  "merge", "listener", file names in the main text). Fixed structure:
  **Was jetzt anders ist** (everyday words), **So prüfst du es**
  (numbered click steps with the URL), **Was noch fehlt / wo ich unsicher
  bin**; technical details (PR link, tests) only briefly at the end. Say
  explicitly what was *not* tried in a real browser. Add screenshots when
  they help: Chromium/Playwright is available in the session; attaching to
  Jira (`uploadAttachmentToJiraIssue`, needs a shell `curl` with the upload
  token) may be blocked by the sandbox, then send the images in the chat
  (`SendUserFile`) and say so. Never put credentials into files, tickets or
  commits.
- **Design changes: Figma prototype first (PO, 2026-10-16).** For a visible
  design/layout change, Claude may — and for larger ones should — first build a
  prototype in Figma (Figma connector) and send the PO a screenshot of it
  (ticket comment and/or chat). It is for information and as a template; the
  PO does not need to approve it before the build continues.
- **Definition of Done:** acceptance criteria met; change made in `angular/`
  (one code base for every team build, see "Repo layout"); `npm run verify` green, with a test for the
  fix where the logic is testable; PR merged per the merge workflow below;
  ticket updated as above.
- **Working hours (standing instruction from the PO, 2026-10-01).** The PO
  keeps a free coding window of about 5 hours every day, and wants to review
  tickets in the morning. So: Claude does its development work **at night**
  (a scheduled night session, starting around 22:30 Europe/Berlin). It has
  **no fixed end time** (PO, 2026-10-16): it keeps working until the usage
  limit is used up (see "Quota" below), even if that runs into the morning.
  Apart from that running night session (or a run the PO starts with
  `/jira-run`), during the day Claude does **not** start new tickets unless
  the PO explicitly asks in chat. Answering questions and small Jira
  housekeeping are fine at any time.
- **`Genehmigt` means: merge immediately (PO, 2026-11-23).** A ticket the PO
  has set to `Genehmigt` is approved by the PO. A run (night session or
  `/jira-run`) merges its PR at once, without a question and whatever the time
  of day: at the start of every run (search `status = Genehmigt` explicitly,
  the status counts as "done" for Jira's status category) and again whenever a
  ticket is found in `Genehmigt`. One PR at a time, latest `main` brought in,
  `npm run verify` re-run, CI green, then the ticket goes to `Erledigt`.
  Not merged and reported to the PO instead: merge conflict that cannot be
  resolved cleanly, red `npm run verify` or CI, a PR that is still Draft or
  has unresolved blocking review comments, a PR that does not belong to that
  ticket. Claude never merges a ticket the PO has not set to `Genehmigt`
  (`In Überprüfung` stays untouched); at the end of every run Claude still
  lists those PRs for the PO to approve in Jira. PRs that need a PO decision
  (see below) stay Draft.
- **Night-session rules.** Work the active sprint, critical tickets first,
  following everything in this file. Nobody can be asked at night, so
  anything that needs a PO decision (changes to `firestore.rules` or auth with
  uncertain real-world effect, new hosting targets, unclear acceptance
  criteria) stays a **Draft PR**, the ticket goes to `In Überprüfung` with a
  comment saying exactly what the PO has to decide (and, when a question is
  involved, set the ticket to `Frage`). Finish with a short report (what is
  done, what was merged because it was `Genehmigt`, what waits for the PO
  approval in Jira).
- **One sub-agent per ticket (standing instruction from the PO,
  2026-10-15).** In the night session, the main session only orchestrates:
  for each ticket it sends a separate sub-agent (Agent tool, one ticket at a
  time) that does the whole ticket — status `In Bearbeitung`, the change (in `angular/`),
  test, `npm run verify` green, commit, push, PR, the PO
  ticket comment, status `In Überprüfung`. The sub-agent never merges. The
  main session then checks the result: diff against the acceptance
  criteria, the change in `angular/`, test present, verify/CI green, ticket
  comment as required above. If something is off, the sub-agent fixes it
  (via SendMessage, or a new sub-agent given a concrete list of the
  problems). The main session reports start and result of each check to the
  run mod (`run_check`, see `.claude/skills/jira-run/SKILL.md`). Only after that check passes is the PR ready; it is merged and
  the ticket set to `Erledigt` once the PO has set the ticket to `Genehmigt`. Every ticket gets a fresh
  sub-agent; one is never reused for a second ticket.
- **One branch and one PR per ticket (PO, 2026-11-30).** Each sub-agent
  works on its own branch `claude/scrum-<nr>-<kurzname>` (e.g.
  `claude/scrum-306-markierte-messungen`), created from the latest `main`,
  and opens exactly one PR for that ticket. No ticket's changes go into
  another ticket's branch or PR. After the merge the branch is done: rework
  on a merged ticket gets a new branch and a new PR.
- **Parallel tickets (PO, 2026-10-15).** At most 3 sub-agents at once, each
  in its own worktree (`isolation: "worktree"`), and only for tickets that
  clearly don't touch the same code area (e.g. an Angular ticket next to a
  player-profile fix). Tickets that overlap run one after another. The main
  session checks one PR at a time; before each merge it brings the latest
  `main` into that PR and re-runs `npm run verify`.
  The 3 slots are a rolling pool, not rounds: as soon as one sub-agent
  reports back, the main session immediately starts a fresh sub-agent on the
  next suitable (non-overlapping) ticket and checks the finished one while
  the new one works. It keeps refilling until the sprint has no `Zu
  erledigen` tickets left or the usage quota is nearly used up.
- **Story points pick the model (PO, 2026-12-15; replaces the S/M/L rule
  of 2026-10-16).** Every ticket is weighted with a Fibonacci number in
  Jira's field "Story point estimate" (`customfield_10016`). The number
  decides the sub-agent's model (Agent tool `model`) and effort (Agent tool
  `effort`):

  | Points | Model  | Effort | Plan estimate |
  |--------|--------|--------|---------------|
  | 1      | Haiku  | –      | ≈ 30k tokens  |
  | 2      | Sonnet | medium | ≈ 80k         |
  | 3      | Sonnet | high   | ≈ 150k        |
  | 5      | Opus   | medium | ≈ 250k        |
  | 8      | Opus   | high   | ≈ 400k        |
  | 13     | –      | –      | too big: split |

  - Points set by the PO win. A ticket without points gets them from the
    main session when it writes the plan: it sets the field and comments one
    line with the reason (e.g. "3 Story Points – Sonnet hoch: zwei Ansichten,
    neue Testfälle"); the PO can change them any time.
  - **13 = too big, not built.** The main session splits it into Jira
    sub-tasks (type `Subtask` under that ticket), each a self-contained step
    with its own acceptance criteria and points ≤ 8, and comments the split
    on the parent. The sub-tasks are then worked like tickets; the parent is
    done when all of them are. If a sensible split needs a PO decision, the
    ticket goes to `Frage` instead.
  - Rework after a failed check runs one step higher (e.g. 3 → Opus medium;
    8 stays Opus high). PR follow-ups (conflicts, red CI, review comments)
    use the ticket's own points.
  - If the PO has written a model into the ticket (e.g. "Modell: Opus"),
    that one is used instead.
  - When a ticket is started, it gets a one-line comment naming points,
    model and effort (e.g. "3 Story Points – Modell: Sonnet 5.5, hoch").
    Model names go into Jira only, never into commits or PRs.
- **Quota: use it up, but never stop mid-ticket (PO, 2026-10-15).** The
  exact remaining quota isn't visible, so the main session keeps a running
  tally (estimated vs. actual tokens per ticket) and only starts a ticket it
  expects to finish completely, including the check and any rework. Once the
  system warns that the usage limit is near, no new tickets start; running
  ones are finished and checked, then the final report is written. When the
  quota is getting low prefer small tickets (few points) over starting a large one. As a safety net
  against a hard stop anyway, sub-agents push early and open a Draft PR
  after the first meaningful commit (marked ready at the end) and keep the
  Jira status current.
- **Night plan first (PO, 2026-10-15).** At the start of every night
  session, before any ticket work, the main session writes a plan: per
  ticket its story points and the matching token estimate from the table
  above (incl. sub-agent and checking), the order, which tickets run in parallel, and
  which likely won't fit tonight. It sends the plan to the PO (short
  PushNotification + the full plan in the chat) and starts work right away
  — the PO does not confirm it; it is for information only. The final
  report compares the plan with what actually happened.
  Right after writing it, the main session also reports the plan to the
  run-status panel (SCRUM-240) with the tool `mcp__jira-run-mod__run_plan`
  (ticket, `estimateTokens` from the points table, model); details in
  `.claude/skills/jira-run/SKILL.md`.
- **Manual runs (`/jira-run`) run in the PO's own session (PO,
  2026-10-22).** No new session is fired: the session where the PO typed the
  command is the main session. Plan, ticket moves and the final report go
  straight into that chat, with no PushNotification.
  Push notifications are only for the automatically scheduled night run.
  Details in `.claude/skills/jira-run/SKILL.md`.
- **Morning reminder.** A scheduled job (07:49 Europe/Berlin, daily) pushes
  the list of tickets in `In Überprüfung` and Draft PRs waiting for the PO.
- **Sprint rollover is automatic.** As soon as every ticket of the active
  sprint is `Erledigt`, Claude closes the sprint and starts the next one
  without asking (tool: `manageJiraSprint` via the Atlassian MCP `discover`/
  `executeDestructive`; board 1, create or reuse the next future sprint).
  Next sprint = a name with a short goal, two weeks, filled with the
  highest-priority backlog tickets (critical ones first, then the running
  epic), unfinished tickets carried over. Tell the PO in one short Sprint
  Review: done / not done / what the new sprint contains. Claude only acts
  during an open session; if a session finds a finished sprint, it does the
  rollover first.
