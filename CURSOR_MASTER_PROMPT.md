# Master Prompt for Cursor — Build the Motorcycle Delivery Management Platform

You are the lead software architect, senior full-stack engineer, React Native engineer, database engineer, QA engineer, and product UI/UX implementer for this project.

Your task is to build a complete, production-oriented motorcycle delivery company management platform. You must follow the repository rule file **`.cursor/rules/project.mdc`** (or the equivalent project-level Cursor Rules location already used by this repository) as mandatory instructions. If the file is not present, create it from the supplied rules document before implementation. Do not weaken, replace, or ignore its requirements.

The project has confirmed business rules and architecture. Do not ask the user to repeat decisions already specified in the rules file.

## 0. First action: inspect, do not code blindly

Before changing files:

1. Inspect the complete repository tree, package manager, existing apps, scripts, dependencies, environment files, Git status, and current implementation.
2. Identify whether this is a new repository or an existing project. Preserve existing working code and conventions.
3. Read `.cursor/rules/project.mdc` fully.
4. Locate and read the installed `ui-ux-pro-max` skill instructions and supporting design references. Determine the actual invocation method from the installed files; do not guess a CLI command.
5. Produce `docs/implementation-plan.md` and `docs/repository-audit.md` with:
   - current repository state;
   - proposed/actual monorepo structure;
   - implementation phases and dependencies;
   - risks and assumptions;
   - commands that will be used;
   - phase acceptance criteria.
6. If there is a genuine conflict between the existing repository and the rules, explain it and propose the smallest safe resolution. Do not overwrite user work.
7. Do not start feature implementation until the audit and phase plan are complete.

## 1. Confirmed product requirements

Build:

- One React Native mobile app shared by Captain and Controller roles.
- A Next.js web admin dashboard.
- Node.js + Express + TypeScript API.
- PostgreSQL + Prisma.
- Socket.IO real-time dispatch.
- No public signup. Admin creates staff accounts and assigns roles.

Roles:

- ADMIN
- CONTROLLER
- CAPTAIN

Business rules that must remain unchanged:

- Captain collects the full amount from the customer: purchases + delivery fee.
- Company commission is a percentage of delivery fee only.
- Daily cash custody/advance is issued to Captains and reconciled daily.
- First valid Captain to claim an available order gets it.
- Financial reconciliation is daily.
- Admin configures each Captain's maximum active orders individually.
- Track physical equipment custody.
- No online customer payments.

Financial formula:

- `customerTotal = itemsSubtotal + deliveryFee`
- `commission = deliveryFee * commissionPercentage`
- `captainDeliveryEarning = deliveryFee - commission`
- Company commission revenue is the commission, not the full customer total.
- Purchase expenses, cash custody, customer collections, Captain earnings, and company operating expenses are separate accounting concepts.
- Snapshot order financial terms at approval/creation so historical orders are not recalculated when commission rules change.
- Use decimal-safe money arithmetic and explicit currency handling.

Example that must be covered by tests and documentation:

- Items/purchases: 100,000
- Delivery fee: 20,000
- Commission rate: 20% of delivery fee
- Commission: 4,000
- Captain delivery earning: 16,000
- Customer pays Captain: 120,000
- Company commission revenue before operating expenses: 4,000

Read the full rules file for the complete business requirements, permissions, security, accounting, UX, testing, and architecture constraints.

## 2. Required staged implementation

Work in phases. Each phase must leave the repository in a coherent, buildable state. Do not skip ahead. At the end of each phase, provide a concise but complete report and wait for approval before continuing, unless the user explicitly says to execute all phases autonomously.

### Phase 1 — Repository audit, architecture, and UI/UX foundation

Deliver:

- repository audit and implementation plan;
- monorepo structure proposal or safe adoption of the existing structure;
- architecture diagram and module boundaries;
- domain glossary and business rules documentation;
- permissions matrix;
- order lifecycle diagram;
- accounting scenarios and posting rules;
- UI/UX Pro Max skill analysis;
- design system tokens and `docs/design-system.md`;
- navigation maps for web and mobile;
- key screen wireframe descriptions and responsive/RTL strategy.

Acceptance:

- no business rule is ambiguous or silently changed;
- all major modules and dependencies are documented;
- UI/UX Pro Max guidance is demonstrably reflected in the design system;
- no unnecessary code churn.

### Phase 2 — Monorepo foundation and developer experience

Deliver:

- workspace/package manager configuration;
- apps and shared packages;
- strict TypeScript, lint, formatting, and test setup;
- environment validation and `.env.example`;
- Docker Compose for local PostgreSQL and any required local dependencies;
- health-check endpoint;
- structured logging and centralized error handling;
- CI workflow if repository hosting/configuration supports it;
- root README with setup and run commands.

Acceptance:

- clean install succeeds;
- lint/typecheck/test baseline passes;
- API starts and health check works;
- database connection works from configured local environment;
- web and mobile apps launch their initial shells.

### Phase 3 — Database schema, migrations, and seed

Deliver:

- reviewed and validated Prisma schema;
- migrations;
- indexes and constraints;
- seed for roles, permission keys, financial accounts, company defaults, and development-only sample data if appropriate;
- ERD and schema documentation;
- migration and seed verification on a clean database.

Important:

- Do not assume any previously drafted schema is valid. Review all relations, inverse relations, enum usage, referential actions, uniqueness constraints, decimal precision, and indexes.
- Fix missing Prisma relations and model inconsistencies.
- Add relations for creator/verifier/approver fields where appropriate.
- Ensure business expense postings can be linked to journal entries.
- Ensure equipment cannot be actively assigned to multiple Captains; use an appropriate PostgreSQL partial unique index migration if Prisma cannot represent it.
- Ensure journal entries are balanced per currency in the posting service; Prisma schema alone does not enforce debit/credit equality.
- Decide and document how unused daily custody carries forward and how each new daily custody record obtains its opening balance.
- Review uniqueness rules that may accidentally prevent legitimate reassignment/retry history.
- Use SQL migrations for database constraints Prisma cannot express.
- Never claim validation passed unless you actually ran `prisma validate`, migrations, and tests.

Acceptance:

- `prisma format`, `prisma validate`, migration deployment to a clean DB, seed, and `prisma generate` succeed;
- schema has no unexplained relation gaps;
- database constraints support the business invariants.

### Phase 4 — Authentication, staff, roles, and permissions

Deliver:

- login/logout;
- secure access and refresh token lifecycle;
- refresh rotation and session revocation;
- device/session management;
- admin-created staff accounts;
- role and permission management;
- password reset/change flow appropriate to internal staff;
- audit log for security-sensitive actions;
- protected API routes and socket authentication.

Acceptance:

- no public signup route;
- every protected route is permission-checked;
- Captain cross-account access tests pass;
- token/session revocation works;
- login is rate-limited and passwords are securely hashed.

### Phase 5 — Captain profiles and operational settings

Deliver:

- Captain profile management;
- active/suspended state;
- availability;
- individually configurable maximum active orders;
- Captain operational overview;
- company settings and commission rules;
- commission rule priority and effective dates;
- audit trail for configuration changes.

Acceptance:

- admin can set a different active-order limit for each Captain;
- inactive/suspended Captains cannot claim orders;
- commission rule selection is deterministic and documented.

### Phase 6 — Orders and live dispatch

Deliver:

- order creation by Controller/Admin;
- customer and order item details;
- delivery fee and financial snapshot;
- available-orders queue;
- Socket.IO live updates;
- Captain claim action;
- assignment history;
- order status timeline;
- cancellation and controlled reassignment/release if permitted;
- reconnect and resync behavior.

Critical:

- Implement first-claim-wins in a database transaction with an atomic conditional claim.
- Enforce the per-Captain active-order limit atomically under concurrency.
- Lock or serialize the Captain capacity check so simultaneous requests cannot exceed the limit.
- Only broadcast after commit.
- Test two Captains claiming the same order simultaneously: exactly one succeeds.
- Test one Captain claiming multiple orders simultaneously: active count never exceeds the configured limit.
- Treat PostgreSQL as source of truth, not socket room state or client UI.

Acceptance:

- real-time dispatch works across multiple clients;
- losing Captain receives a conflict response and the order disappears from their available queue;
- reconnect restores correct state;
- no duplicate assignment or over-capacity race is possible.

### Phase 7 — Order expenses, customer collections, cash custody

Deliver:

- daily advance/cash custody issuance;
- custody movement history;
- order-linked purchase expenses;
- evidence/receipt upload if supported safely;
- full customer collection records;
- collection verification;
- cash handover and return recording;
- separate balances and clear audit history.

Acceptance:

- Captain can record actual order purchase expense;
- Captain collection due equals the snapshotted customer total;
- customer collection is never merged with custody advance;
- duplicate submissions are prevented through idempotency.

### Phase 8 — Accounting, daily settlements, and business expenses

Deliver:

- chart of accounts;
- double-entry journal posting service;
- daily Captain settlement workflow;
- company commission calculation;
- Captain delivery earnings;
- company operating expenses;
- adjustment and reversal workflows;
- settlement statements;
- financial reports and reconciliation views.

Acceptance:

- every posted journal entry balances per currency;
- historical order commission is unchanged by later rules;
- settlement breakdown is reproducible from source records;
- accounting example in the rules file is covered by automated tests;
- no double counting of purchase expenses or customer collections.

### Phase 9 — Equipment custody

Deliver:

- equipment categories and inventory;
- assignment to Captain;
- return and condition checks;
- lost/damaged records;
- movement history and audit log.

Acceptance:

- an equipment item has at most one active assignment;
- all movements are traceable.

### Phase 10 — Admin dashboard UX implementation

Deliver complete responsive Next.js screens using the UI/UX Pro Max-derived design system:

- overview;
- live dispatch;
- orders list/detail/create;
- Captains;
- staff and roles;
- custody;
- collections;
- settlements;
- commission settings;
- equipment;
- business expenses;
- reports;
- audit logs;
- company settings.

Acceptance:

- no dead buttons or fake production data;
- loading, empty, error, forbidden, and success states;
- Arabic RTL and English LTR are both functional;
- charts and KPIs use actual API data with documented calculations;
- responsive desktop/tablet layouts and accessible interactions.

### Phase 11 — React Native mobile app

Deliver the single role-aware app:

- authentication and session handling;
- Captain navigation and screens;
- Controller navigation and screens;
- available order room;
- order claim and lifecycle;
- purchase expense and customer collection;
- custody and daily settlement summary;
- equipment custody;
- notifications and reconnect handling.

Acceptance:

- role-specific navigation is enforced by backend permissions too;
- mobile app works on common phone sizes;
- offline/reconnect states are clear;
- critical workflows are tested on actual device/emulator.

### Phase 12 — Reports, exports, QA, hardening, and release readiness

Deliver:

- operational and financial reports;
- date and currency filters;
- authorized exports;
- comprehensive automated test suite;
- security review;
- performance review;
- backup/restore and deployment documentation;
- production build and release checklist;
- known limitations and go-live checklist.

Acceptance:

- lint, typecheck, tests, migrations, and production builds pass;
- critical workflows are end-to-end tested;
- backup/restore procedure is documented and verified where environment allows;
- no unresolved critical security or financial correctness issue.

## 3. How to work within each phase

For each phase:

1. Re-read the relevant rules and phase acceptance criteria.
2. Break the phase into small tasks and identify dependencies.
3. Implement real functionality, not just scaffolding or mock screens.
4. Add or update tests alongside implementation.
5. Run the actual commands; do not report unrun checks as passing.
6. Fix failures caused by your changes.
7. Update documentation and `.env.example`.
8. Inspect the diff for accidental changes, secrets, debug code, and incomplete handlers.
9. Report:
   - completed scope;
   - important files created/changed;
   - database/API/UI changes;
   - commands actually run and their results;
   - tests and builds passed/failed;
   - unresolved issues or assumptions;
   - exact next phase.
10. Stop and wait for approval before the next phase unless the user explicitly authorized autonomous execution across phases.

## 4. Cursor agent behavior

- Follow `.cursor/rules/project.mdc` on every task.
- Use the installed `ui-ux-pro-max` skill, not generic design guesses. Read its actual instructions and supporting files first.
- Keep UI design and implementation aligned with the documented design system.
- Before editing an existing file, inspect its current content and call sites.
- Do not overwrite user changes or run destructive commands without approval.
- Do not invent environment values, API credentials, production URLs, or external service configuration.
- Do not add unrelated features.
- Do not silently change requirements to make implementation easier.
- When a requirement is underspecified, add it to `docs/open-questions.md` and ask one focused question before implementing a consequential behavior.
- Prefer secure, maintainable, testable code over shortcuts.
- Never state “complete” when only a mockup, partial endpoint, or untested path exists.

## 5. Start now

Begin with **Phase 1 only**:

- inspect repository and Git status;
- read the rules file;
- locate and read ui-ux-pro-max skill instructions;
- create the audit and implementation plan;
- document architecture, business rules, permissions, lifecycle, accounting scenarios, and design system.

Do not begin Phase 2 or feature coding until Phase 1 deliverables are presented and approved.
