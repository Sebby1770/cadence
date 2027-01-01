# Changelog

All notable changes to **Cadence** are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Cadence also keeps a live, in-app **Activity log** (per workspace) at `/activity`
that records every schedule change, swap, leave decision, and workspace event.

## Unreleased

- Added [Week builder](README.md#build-a-weekly-roster) with reusable patterns, imports from Schedule, daily staffing targets and a labour budget preview.
- Added assignment suggestions with skill checks, unfilled shift explanations and manual review. The new Supabase migration saves all drafts and one activity entry in a single transaction.
- Renamed the drag-and-drop mode in Schedule to **Move shifts**.

- Rebuilt Locations with a city map, daily playback, an hourly staffing grid and links to the selected timeline and schedule.
- Separated scheduled headcount from clock records and corrected overnight coverage. Removed simulated busy periods and inferred manager presence.
- Added staffing previews with labour estimates and transactional draft creation. Connected demos need the [location capacity migration](README.md#connected-demo-with-supabase).

- Rebuilt Shift swaps with mutual matching, direct and team cover, personal inboxes, withdrawals, and a side-by-side comparison of hours and estimated pay.
- Added a Supabase transaction for both sides of a trade. It rechecks availability, leave, shift versions and weekly limits before moving assignments and closing competing offers.
- Added sample lead shifts and a demo participant picker for trying both sides of an exchange. See the [connected demo upgrade notes](README.md#connected-demo-with-supabase).

- Added a seven-day staffing outlook with a switch to preview the impact of pending time off.
- Rebuilt time off with an interactive calendar, shift previews, withdrawals, and manager review with editable cover suggestions.
- Added a Supabase transaction for leave and roster changes, and blocked pickups during approved leave. See the [upgrade notes](README.md#connected-demo-with-supabase).
- Corrected weekly analytics to use the selected dates and count approved leave days within the week.

- Added a weekly coverage planner with editable suggestions, two ranking options, cost estimates, and manager review.
- Added a transactional Supabase function that rechecks the selected shifts and staff before publishing the full plan.
- Rebuilt Who’s working with an interactive daily timeline, live attendance filters and dashboard links.
- Updated sample skills and availability, and patched the semver development dependency.

- Replaced sample time history with saved shifts, individual breaks, a weekly comparison against scheduled hours and filtered CSV downloads.
- Added a running clock across pages, a dashboard list of clocked-in staff, and a clock filter in Activity. Removed simulated GPS, photo and QR verification controls.
- Added a Supabase migration for server-timed clock events, version checks and activity records. See the [connected demo upgrade notes](README.md#connected-demo-with-supabase).

- Added the manager dashboard with weekly coverage by location, labour estimates, shift details, and a request queue.
- Added shift creation, editing, removal, assignment suggestions, and a full-week publication review. PostgreSQL rejects conflicting bookings and stale draft updates and records roster changes in the activity log.
- Excluded unpublished drafts and pending pickups from employee schedules, coverage, and assigned hours.

- Introduced a higher-contrast workspace, a collapsible sidebar, and a persistent text-size control. The dashboard now shows shift times over a custom illustration and compares scheduled hours with the weekly goal.
- Added roster search, mobile day agendas, and a day picker for moving shifts without dragging. Overnight staffing now carries through midnight and excludes unapproved requests.
- Added an unread conversation filter and separate drafts for each conversation. Improved the marketplace filters and request review layout on phones.
- Connected the availability editor to demo storage and Supabase. Added PostgreSQL checks for weekly limits, time windows, exceptions, and preferred locations.
- Connected weekly roster copying and publishing to real schedule changes in both demo and database-backed workspaces.
- Rebuilt the dashboard and marketplace around upcoming shifts, weekly pay estimates, schedule fit, and manager review.
- Made pickup requests, decisions, and workspace creation transactional in PostgreSQL. Added CI checks for database behavior alongside the frontend build.
- Preserved demo rosters and clocks across workspace switches and reloads. Connected workspaces now page through large rosters and recover from interrupted connections.
- Added a mobile workspace menu, keyboard-accessible search and dialogs, and locally served fonts and dashboard imagery.

## [1.2.0] — 2026-08-18

### Added — Staffing insights, real ICS, tests
- **Staffing engine** (`src/lib/staffing.ts`): pure helpers for double-books,
  weekly overtime vs `availability.max`, coverage gaps vs `headcountTarget`,
  hours fairness (mean / stdev), and a real `VCALENDAR` builder.
- **Analytics** (manager/admin) shows double-book count, overtime count,
  coverage-gap locations, hours stdev, and short “worst 5” tables — existing
  charts stay put.
- **Dashboard** surfaces a calm warning chip when *you* are double-booked or
  over your weekly max this week.
- **Profile → Export .ics** now downloads a real `.ics` of upcoming
  published/confirmed shifts (Google / Apple / Outlook connect remains a demo
  toast).
- **Vitest** (`npm test`) covers overlap, adjacent non-overlap, overtime,
  coverage gaps, and ICS output.
- **CI** (`.github/workflows/ci.yml`): Node 20, `npm ci`, `npm test`,
  `npx tsc -b --noEmit`.

### Removed
- Unused stub pages (`src/pages/* 2.tsx`) that only rendered “Loading…” and
  were never routed from `App.tsx`.

## [1.1.0] — 2026-07-11

### Changed — Visual clean pass ✨
- **Avatars** are now deterministic gradient-initials (Linear/Notion style)
  instead of random stock photos: no more name/photo mismatches, no broken
  tiny avatars, and ~100 fewer network requests on the Schedule view. The same
  person always gets the same gradient everywhere in the app.
- **Page titles** use a solid foreground weight; the two-tone gradient is
  reserved for the dashboard greeting so it stays special.
- **Calendar chips** show time + name only — the schedule grid reads much
  cleaner at a glance.
- **Backdrop restraint**: the aurora/grain ambience is dialled down for a
  calmer, more premium surface.
- **Snappier navigation**: page/header entrances shortened (~0.35s → ~0.2s).
- **Ratings** always render with one decimal (5 → 5.0).

### Performance
- Vendor code (React, Framer Motion, Supabase) is split into separate
  long-cacheable chunks, shrinking the main app bundle substantially.

## [1.0.0] — 2026-07-07

### Added — Multi-tenant workspaces 🏢
- **Any company can plug in.** New `companies` table with per-company data
  isolation: `company_id` added to every tenant table (departments, positions,
  locations, employees, badges, shifts, swaps, leave, notifications, chat,
  recognition), all backfilled to the demo company.
- **Company switcher** in the sidebar — switch between workspaces, create a new
  one, or join an existing one with an invite code.
- **First-run onboarding** offering three ways in: explore the demo, create your
  company, or join with a code.
- **Create-a-company** flow bootstraps a ready-to-use org (departments,
  positions, a location, a sample team, and a few days of shifts) and makes you
  the owner, with a shareable invite code.
- **Join-a-company** by invite code (try `DEMO24` for the demo workspace).
- **Change log / audit trail**: new `audit_log` table + `/activity` page recording
  shift moves, assignments, pick-ups, releases, publishes, swaps, and leave
  decisions — scoped per company and updated in realtime.
- Reference data (employees, locations, positions, departments) is now swapped
  per active company via a runtime registry; pages remount cleanly on switch.

### Changed
- Realtime subscriptions are now filtered by `company_id`, so you only receive
  live updates for your own workspace.
- Store hydrates the active company's reference + operational data on load and
  persists the last-used workspace.

### Fixed
- Eliminated a pathological TypeScript type-instantiation in the realtime
  subscription builder that ballooned `tsc` from ~2s to 5min+ (now ~1.8s).

## [0.4.0] — 2026-07-07

### Added — Real Supabase backend
- Provisioned Supabase Postgres with schema, row-level security, and realtime
  (`supabase/migrations/`), seeded from the mock dataset.
- Env-gated Supabase client + typed data layer (`src/data/remote.ts`): the app
  hydrates from Postgres, writes every action back through the API, and
  subscribes to realtime changes. Falls back to in-memory demo data when no
  credentials are present. A **Live/Demo** pill in the topbar shows which.

## [0.3.0] — 2026-07-07

### Added
- **Drag-and-drop Schedule builder** (manager "Builder" mode, `@dnd-kit`) — drag
  shifts between days to reschedule.
- React-Bits-style visual layer (`src/components/fx/`): animated Aurora backdrop,
  gradient text, CountUp stats, spotlight cards, 3D tilt, and magnetic buttons.

## [0.2.0] — 2026-07-06

### Changed
- Made the scheduling dataset realistic: no double-booking, weekly shift caps,
  per-location department profiles, recalibrated coverage targets. Coverage,
  overtime, and labour figures are now believable across every view.

## [0.1.0] — 2026-07-06

### Added
- Initial Cadence: a premium scheduling & shift-marketplace SPA — 16 routes,
  design-token system with light/dark themes, command palette, role switcher,
  mobile bottom-nav, and a rich deterministic demo dataset.

[1.2.0]: https://github.com/Sebby1770/cadence/releases/tag/v1.2.0
[1.1.0]: https://github.com/Sebby1770/cadence/releases/tag/v1.1.0
[1.0.0]: https://github.com/Sebby1770/cadence/releases/tag/v1.0.0
[0.4.0]: https://github.com/Sebby1770/cadence/releases/tag/v0.4.0
[0.3.0]: https://github.com/Sebby1770/cadence/releases/tag/v0.3.0
[0.2.0]: https://github.com/Sebby1770/cadence/releases/tag/v0.2.0
[0.1.0]: https://github.com/Sebby1770/cadence/releases/tag/v0.1.0
