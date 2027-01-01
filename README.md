# Cadence

Cadence is an employee scheduling and shift marketplace demo. Employees can see their week, find extra hours, and request shifts. Managers can review pickups, track staffing gaps, and see who is working across locations.

![Cadence team dashboard with weekly staffing, labour estimates and requests](docs/dashboard.webp)

## Run locally

Use Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

Open the address Vite prints, usually http://localhost:5173. Without Supabase credentials, Cadence opens the fictional Cadence Coffee Co. roster. The workspace picker lets you create another sample company. Each company's roster, requests, and running clock are kept separately. Demo edits survive a reload in the same browser tab.

## Build a weekly roster

![Week builder with a role grid, day-by-day headcounts and estimated labour cost](docs/week-builder.webp)

1. Open **Week builder** as a manager or admin. Starting from **Schedule** keeps the selected week and location. Starting from the sidebar looks for an empty week in the next six weeks.
2. Set a headcount for each day. Select a role to edit times, breaks and required skills. For overnight work, choose an end time earlier than the start. **Save pattern** keeps the grid in this browser for this workspace.
3. To start from a real roster, choose **From schedule** and pick a location and week. The preview includes drafts. It combines all skill requirements for the same role and hours into one editable list. If breaks differ for the same role and hours, enter the pattern manually. Names and notes stay on the original roster.
4. Check the estimated hours and cost of the new drafts. Estimates use role base rates and subtract unpaid breaks, including for unassigned shifts. An optional budget warns when you go over. It does not block saving.
5. Select **Review assignments**. Suggestions start with shifts that have the fewest eligible staff. They check roles, skills, working hours, pending and approved time off, overlaps and weekly limits across locations. Choose **Best fit** or **Fewest hours** before reviewing. Change a suggestion or leave the draft unassigned.
6. **Save drafts** opens a confirmation. After saving, review the drafts in Schedule. Publishing is a separate action that confirms assigned drafts and makes unassigned drafts available in the marketplace.

The builder accepts up to 20 rows, 12 staff per cell and 140 new drafts per save. It skips past starts and counts existing shifts with the same date, location, role and times toward the target regardless of assignment, break or status. Lowering a target never removes an existing shift. In Schedule, **Move shifts** enables drag and drop and **Copy last week** fills missing slots directly.

## Explore the city and plan staffing

![Cadence city view with an illustrated map, a selected store and the hourly roster](docs/city-view.webp)

Choose **City view** on the team dashboard or open **Locations**. Select a pin and drag the time slider, or play through the day in half-hour steps. **Now** returns to the live clock. The map is an illustration of a fictional city. Its pins show scheduled headcount, and amber marks a site with unfilled shifts at the selected time. The table samples the start of each hour. Use the arrow keys to move between cells and Enter to select one.

The side panel separates scheduled staff from recorded attendance. Managers can see breaks and clock-ins up to the current time. Overnight shifts appear on both days they touch. Daily labour estimates count paid shifts on their start date. **Timeline** opens the selected location and time in Who’s working.

### Plan staffing at a site

1. Choose **Plan staffing** as a manager. Set a future window of 30 minutes to 12 hours within one day and a minimum of 1–12 people. This target applies to this preview only.
2. Choose the role for the new drafts. The chart counts scheduled people of any role, then reserves places for open shifts, pending pickups and existing drafts. The planner checks precise start and end times across the whole window. It reports gaps under 30 minutes separately.
3. Review the proposed shifts and estimated cost at the selected role’s base rate. **Save drafts** opens the filtered daily schedule. Edit breaks, roles and assignments there before publishing. The new drafts are unassigned and initially have no unpaid breaks.

![Preview of staffing needs and estimated labour costs](docs/capacity.webp)

## Trade a shift or ask for cover

![Swap finder comparing paid hours and estimated pay across locations](docs/shift-exchange.webp)

1. Open **Shift swaps** or select your own shift in **Schedule** and choose **Offer / Swap**. Choose a future booking. **Swap shifts** ranks mutually eligible trades by the smallest difference in paid hours. Search by teammate, day or location, or filter to equal hours.
2. **Find cover** offers one shift to a named teammate or to the first eligible person on the team. The sender keeps the booking until someone accepts. Use **Sent** to withdraw a pending offer.
3. Review the paid time and estimated pay change before sending. The estimate uses the position rate and deducts unpaid breaks. The confirmation shows scheduled hours for each affected week. Matching also reserves draft and pending pickup hours and checks skills, availability, leave and overlapping shifts at every location.
4. Use **Demo participant** to try the recipient's inbox. This simulated identity applies only on the swaps page. Accepting updates the shared demo roster immediately and closes competing offers. Neither party needs an extra manager approval. Check **History** to see the outcome.

The participant picker works with fictional data in both demo modes. It does not authenticate users. The dashboard counts direct requests, and the inbox also includes eligible team offers.

## See the staffing impact of time off

**Staffing outlook** on the team dashboard looks seven days ahead from today. Turn on **Include pending time off** to see which scheduled shifts could lose cover alongside existing openings and pending pickups. Select a day to inspect the shifts and jump to the relevant request or planner. The preview leaves the roster untouched. An overnight shift counts once, on its starting day.

![Team time off calendar with a review queue and upcoming absences](docs/time-off.webp)

- In **Time off**, pick a date to see who has applied or been approved. **My leave** shows your own requests. You can preview affected shifts before requesting time off and withdraw a pending request. Dates are inclusive. Cadence does not track accrued leave balances.
- In **Team**, open another employee's pending request. **Suggest cover** checks availability, skills, weekly hours, clashes across locations, and pending and approved leave. Review each suggestion, choose another eligible person, or reopen the shift for pickup. A manager cannot approve their own request.
- Confirming approval changes only shifts that have yet to start. An overlapping overnight shift is handled in full. Drafts stay unpublished and lose their assignment. Pending pickups reopen, and pending swaps for the affected shifts close. Declining or withdrawing leaves bookings alone.

## Plan a week

Managers land on **Team overview**. Pick a location, week and day to explore staffing. The chart legend filters the chart and day list. Unfilled shifts include pending pickup requests. Paid hours and estimated labour include assigned shifts and deduct unpaid breaks. **My week** opens the personal dashboard.

1. Choose **New shift** from the dashboard or schedule. Set the date, role, location, hours and break. An earlier end time means the next day.
2. Leave the shift unassigned for marketplace pickup, or choose someone from the team. The editor checks for overlapping bookings and approved leave. Availability and weekly limits are advisory.
3. Save the draft. Use **Drafts** on the schedule to edit or remove it. On phones, open **Filters** to find this option.
4. Choose **Publish week** to review all drafts, including those hidden by filters. Confirm the count to publish. A connected workspace checks the reviewed versions again before committing the week.

## Fill open shifts

Choose **Plan coverage** on the team dashboard or **Fill openings** in the weekly schedule. Select a week and location, then choose whether to prioritise role and location fit or people with fewer booked hours. The preview shows how the selected changes affect weekly coverage, paid hours and estimated labour at the listed position rates.

![Coverage planner with weekly openings, suggested assignments and estimated cost](docs/planner.webp)

1. Select a day, **Proposed** or **Open** to inspect the list. The bars show future openings. The coverage percentage counts all published assignments and unfilled shifts for the week, including pending requests and openings that already started.
2. Choose a different eligible person or **Leave open**. **Match details** explains each suggestion. **Why no match?** shows common reasons a shift has no eligible staff.
3. Choose **Review plan** to see every assignment, including those hidden by the list filters. Confirm to publish them together. The shifts leave the marketplace and the workspace receives a roster notification and activity record.

The planner considers the most constrained openings first. It allows same-department cover when the employee has the required skills. It checks approved leave, availability, overnight conflicts and weekly maximums across locations. Drafts and pending pickups reserve hours. Hours count towards the week in which each shift starts. The matching heuristic does not guarantee maximum coverage. Changing the week, location or priority rebuilds the preview. Manual edits last until you leave or rebuild the plan.

## Compare attendance with the roster

Open **Who’s working** from the dashboard. Drag the marker or use the arrow keys to inspect scheduled shifts at a particular minute. The chart samples scheduled staffing every 15 minutes. Filter the list by name, team, location or shift start.

![Daily staffing graph with live attendance totals and shift timelines](docs/attendance.webp)

Live counts use active clocks at the selected location. **No active clock** means a current scheduled shift has no matching open clock at that site. An employee can be clocked in without a scheduled shift. The live counts show the current time even when inspecting a different time on today's chart.

## Find your next shift

Select **View schedule** on the dashboard to jump to your next shift. On a phone, pick a day from the week strip to see the shifts in time order. On a larger screen, use the sidebar button to give the calendar more space. The **Aa** button enlarges text and remembers your choice on this device. Press **⌘K** or **Ctrl+K** to search pages, teammates, and locations.

Choose **Edit goal** in the weekly summary to change your preferred hours. In **Availability**, set working windows, days off, and preferred locations. Select **Save changes** to update the current workspace. In demo mode the changes last for the browser tab. Connected workspaces store them on the employee record. The weekly ring compares scheduled paid hours with your preferred hours.

## Track a shift

Open **Time clock**, choose your location and clock in. The timer counts working time and pauses during breaks. You can start or end a break from any workspace page. Choose **Clock out** to review the totals and confirm. An open break will end with the shift.

![Cadence time clock with recorded work, breaks and scheduled hours](docs/time-clock.webp)

- **My week** compares recorded work with scheduled paid hours. The manager dashboard separates people who clocked in from those scheduled to work.
- Expand a timesheet row to see the full shift and each break. Weekly totals split overnight work at local Monday midnight. The live total includes the current shift.
- **Export CSV** includes completed entries in the selected week and filter. The file uses local timestamps with UTC offsets and durations in seconds. Managers can select **Team** and filter by employee.

Local demos keep time entries in the current browser tab. Connected demos use database timestamps and reject outdated actions from another tab. Each successful action updates the time entry and the activity log together. A chosen location is self-reported.

## Try a shift pickup

1. Open **Marketplace** and filter by location, team, or schedule fit. Select a shift to see its times, unpaid break, required skills, and estimated pay.
2. Request the shift. It appears under **My requests** while it awaits review.
3. Choose the **Manager** view and open **Team requests**. Approving confirms the assignment. Declining returns the shift to the marketplace if it is still in the future.
4. Open the schedule or the activity log to see the result.

Cadence checks assignment conflicts across midnight. Shifts that touch at their endpoints can both be worked. Roster dates and minutes represent local wall time. Connected pickup requests use the browser's IANA time zone to compare the scheduled start with the database clock.

## Connected demo with Supabase

Use a dedicated Supabase demo project with fictional data. The included database policies grant anonymous clients shared read and write access. The workspace picker, invite codes, and role switcher simulate membership and roles. A deployment for real employees needs authenticated users and membership-based database policies.

Create `.env` from `.env.example` and set the project's URL and its publishable or legacy anonymous key. Restart Vite after changing these values.

```ini
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-key
```

To provision a new demo project, run these commands from the repository root. The seed command upserts fictional records for the current scheduling period. Run it against a fresh demo dataset to avoid overwriting sample shifts you have edited.

```sh
supabase link --project-ref YOUR-PROJECT
supabase db push
npm run seed:apply
```

These commands assume the Data API exposes the public schema and the demo roles have table privileges. Projects configured with explicit API grants need those grants on the demo tables before seeding.

For an existing connected demo, apply pending migrations with `supabase db push`. The [weekly builder migration](supabase/migrations/20270101015404_weekly_builder.sql) enables saving weekly batches. It checks the latest staffing counts, rates and assignments before committing the drafts and activity entry together. No reseed is needed.

The [location capacity migration](supabase/migrations/20261225234016_location_capacity.sql) enables saving staffing plans. It recalculates the gaps and verifies the role rate before creating the reviewed batch in one transaction. Existing workspaces do not need reseeding.

The [shift exchange migration](supabase/migrations/20261222105641_shift_exchange.sql) is required to send and respond to offers. Previously addressed one-shift proposals become cover requests. Older direct offers with missing recipients close to avoid broadcasting private notes. Existing bookings and historical decisions stay in place.

Apply the [leave management migration](supabase/migrations/20261220000100_leave_management.sql) before using the updated time off screen. Existing demos do not need reseeding. The database checks the roster again and saves the decision, reassignments, notifications and activity together. If a shift has changed, reopen the request and review it again.

The [coverage plan migration](supabase/migrations/20261217000100_coverage_plan.sql) enables publishing a reviewed plan as a single transaction. If any selected shift changed or a person is no longer eligible, the transaction rolls back. Refresh the workspace before building a new plan. The [time entries migration](supabase/migrations/20261214000100_time_entries.sql) enables the shared clock. Finish any old browser-only timers before upgrading a connected demo. They are not imported into the database. Scheduling remains available while the clock migration is pending.

The roster migration adds transactional draft editing, removal and reviewed publishing. Each successful change creates an activity entry. The availability trigger checks working hours, date and location lists, and workspace membership of locations on new writes. Existing rows are left in place. The editor uses your local date to reject new days off in the past. The database also rejects newly added dates that have already passed in every time zone.

PostgreSQL commits each pickup decision with its notification and audit entry. It also creates a workspace and its starter roster in a single transaction. Workspace reads follow Data API pagination. The app waits for the requested roster to load and offers a retry if the connection fails. Realtime change events refresh operational data for the active company. If the channel disconnects, a visible tab checks for changes every 30 seconds. Returning to the tab also refreshes the roster.

For local Supabase development, `npm run seed:generate` regenerates `supabase/seed.sql` from the current demo roster before initializing a local database.

## More of the workspace

- **Dashboard and schedule** show the next shift, weekly scheduled hours and estimated pay, daily staffing, and day, week, and month calendars.
- **Team and locations** include a searchable staff directory, availability, location coverage, and messaging.
- **Employee tools** include shift swaps, leave requests, a time clock, notifications, and an iCalendar download for upcoming published or confirmed shifts.
- **Management** includes activity history and staffing analytics for overlapping shifts, overtime, coverage gaps, and hours distribution.

## Development and verification

```sh
npm test         # Staffing, swaps, leave, pickup decisions, time tracking, workspace lifecycle
npm run lint     # TypeScript checks
npm run build    # Type-check and build the production client
npm run preview  # Serve the production build
```

The React and TypeScript client uses Vite, Tailwind, Zustand, and date-fns. Dashboard photography and fonts are served with the app. GitHub Actions runs the client tests and production build alongside checks of the migrations and transaction behavior on PostgreSQL 17.

Application routes live in `src/pages`, shared components in `src/components`, workspace state in `src/store`, and the Supabase data API in `src/data/remote.ts`. The SQL migrations and database regression checks are in [supabase/migrations](supabase/migrations) and [scripts/tests](scripts/tests).
