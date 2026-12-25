# Support Desk

An IT help desk. Staff raise tickets when something isn't working; IT agents pick them up, work them
through a set of rules, and resolve them, with a due time for every ticket based on its priority.

**Stack:** Node.js 24, TypeScript, Express 5, PostgreSQL, React 19, React Router, Vite, Docker,
Vitest, React Testing Library, Supertest, Playwright, ESLint, GitHub Actions.

## What it does

- **Two roles.** Staff see and reply to only their own tickets. Agents see the whole queue, assign tickets,
  change status and priority, and add internal notes that staff never see.
- **Status rules.** A ticket moves Open → In progress → Waiting / Escalated → Resolved → Closed, and the
  server refuses moves that skip a step. Escalating or resolving needs a reason: an escalation reason is an
  internal note, and a resolution is shown to the requester.
- **Due times by priority:** urgent 4 h, high 8 h, normal 24 h, low 72 h. Overdue tickets are flagged, and the
  queue lists unfinished tickets first, soonest due first.
- **Queue summary for agents:** open, overdue, unassigned and escalated counts, with filters by status,
  priority, overdue and text search. Filters live in the address bar, so a view can be bookmarked.
- **Full history.** Every change and reply is recorded against the ticket.

## Security

- Passwords are hashed with scrypt. Sign-in failures take the same time and give the same message whether
  the email exists or not.
- Sessions are random tokens in httpOnly, SameSite=Strict cookies, and only a hash of each token is stored.
- Sign-in is rate limited. Requests are validated with Zod, and SQL uses parameters only.
- Staff get 404, not 403, for someone else's ticket, so they can't discover which ticket numbers exist.
- Two agents changing the same ticket at once are handled one after the other (a row lock), so both can't
  make the same move.

## Run it

Needs Docker.

```bash
docker compose up -d --build
```

Open http://localhost:3100 and use a demo account: the sign-in page has buttons that fill them in.

| Account | Email | Password |
|---|---|---|
| IT agent | agent@demo.test | demo-agent |
| Staff member | staff@demo.test | demo-staff |

These are public sample accounts holding only made-up data. The local Docker copy runs over plain http, so it
sets `INSECURE_COOKIES=true`; never set that on a real deployment.

For development, with live reload on http://localhost:5181:

```bash
npm ci
npm run db          # PostgreSQL in Docker on 127.0.0.1:5436
npm run seed        # demo accounts and tickets
npm run dev:api     # API on http://localhost:3000, in one terminal
npm run dev:web     # web app, in another
```

## Test it

```bash
npm run lint
npm run typecheck
npm test            # rules, API and component tests (needs npm run db)
npm run e2e         # Playwright, desktop and mobile sizes
```

- **Rules tests** cover due times, allowed status moves, and formatting.
- **API tests** run against a real PostgreSQL test database (`desk_test`, created automatically): sign-in,
  sessions and rate limiting, who can see what, internal notes, the full ticket workflow, refused moves,
  two agents acting at once, filters, and bad input.
- **Component tests** check the sign-in page and the status and due-time badges.
- **The end-to-end test** has a staff member raise a ticket, an agent find it, take it, add an internal note
  and resolve it, and the staff member then see the resolution but not the note. It runs at desktop and phone
  sizes.

GitHub Actions runs all of these and a Docker build on every push.

## How it's built

| Path | Job |
|---|---|
| `src/shared/tickets.ts` | Statuses, priorities, due times and status rules, shared by the API and the web app |
| `src/server/tickets.ts` | All ticket SQL and the rules the server enforces |
| `src/server/auth.ts` | Password hashing, sessions and the sign-in check |
| `src/server/app.ts` | Routes and input validation |
| `src/server/migrations/` | Database schema, applied once at startup |
| `src/web/` | The React app |

One container serves both the API and the built web app.

## What I'd add next

- Email notifications when a ticket is updated
- File attachments, such as screenshots of an error
- Reports on response times against the due-time targets
