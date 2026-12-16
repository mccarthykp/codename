# codename

A standalone manufacturing purchasing and finance demo for the fictional Lakefront Manufacturing workspace. Operations compares material quotes and tracks purchase orders. Finance reviews commitments and can inspect the company’s financial position. An administrator controls each demo user’s permissions.

## Run the demo

From the repository root (the directory containing `package.json`), use Node.js 22 and npm. If you use nvm, run `nvm use` to select the version in `.nvmrc`.

```sh
npm ci
npm run dev
```

Open the local URL Vite prints to see the pre-alpha site. Choose **Sign in** and then **Log in** to open the demo dashboard as Kevin McCarthy. The demo sets the profile in session storage without asking for credentials. Use localhost or HTTPS in a current browser with local storage and Web Locks enabled so changes can be saved.

### Public site and workspace

The public entry point (`index.html`, `src/site/`) and workspace (`dashboard.html`, `src/main.tsx`) build separately in the same Vite build. They share the font and design tokens in `src/shell/theme.css`. The workspace runs directly at `./dashboard.html`, and existing links such as `./#orders` redirect to the corresponding workspace route.

The sign-in screen is a demo shortcut in `src/demoSession.ts`. For customer deployments, serve the workspace at each customer's own URL, authenticate there and remove the demo entry from the public site. The profile switch gives no security or tenant isolation.

### Product updates and contact forms

Each form runs in demo mode until its endpoint is configured. Demo submissions validate locally, show a confirmation and send or store nothing. Set either variable in `.env.local` or the build environment, then restart Vite or rebuild.

- **Get updates** uses `VITE_UPDATES_ENDPOINT` and sends `{"email":"visitor@example.com"}`.
- **Talk to us** uses `VITE_CONTACT_ENDPOINT` and sends `{"name":"Sam Lee","email":"sam@example.com","companySize":"11–50","jobTitle":"Plant manager"}`.

Only use a public endpoint URL here. Never put secrets in Vite client variables.

`src/site/useSubmission.ts` posts JSON without credentials. Accept requests from the public site origin, validate all fields, and return a 2xx response on success. A failed request keeps the form available for retry. Configure consent, retention, deduplication and rate limits before collecting real submissions.

### Build and preview

To test and preview the production build:

```sh
npm test
npm run build
npm run preview
```

The build writes a self-contained site to `dist/` with relative asset URLs, hash navigation, locally served fonts and six material images. Opening the HTML directly from the file system bypasses the HTTP environment required by the app.

### Preview in VS Code with Live Server

Open the folder containing `package.json` in VS Code. With the **Live Server** extension by Ritwick Dey installed, run `npm ci` on a fresh checkout, then `npm run build`. Click **Go Live** in the status bar. If Live Server was already running, click its port number to stop it and click **Go Live** again. The workspace setting serves `dist/` at the root of the preview URL.

Live Server displays the most recent build. After source edits, run `npm run build` again, or use `npm run dev` for automatic updates while editing.

## Five-minute customer walkthrough

1. **Choose the stock.** Open `./dashboard.html` in a fresh tab as Alex Morgan in Operations, or switch to Alex under **Preferences → Account → Switch user**. In **Material sourcing**, select **Compare quotes** on the **Aluminum plate** card. For 1,000 lb, the sample Alro offer costs $2,980 and takes five days. The sample NOX offer costs $3,120 and takes two days. Sort by lead time, filter to three days, or use the star to change a preferred supplier. The quantity control updates totals and checks each supplier’s minimum.
2. **Ask finance.** Choose **Request purchase** for NOX Metals, add a short production note, and submit. Open the new request from **Purchase orders**. The seeded workspace starts with three records, so the first new request is REQ-1044.
3. **Approve in a second tab.** Open the same demo URL in a second tab in the same browser profile. Select the account icon at the bottom of the sidebar, then choose **Preferences → Account → Switch user → Kyle McCarthy**. On mobile, open navigation first and tap **Settings** to go back from General to the settings list. Select the notification bell and open the request card to go to **Finance → Purchase approvals**. Review the quantity, total and terms, then approve. Declining requires a reason that operations can read. A requester needs another reviewer for their own request.
4. **Issue and receive.** Back in Alex’s tab, the open request updates automatically. Open the decision card in **Notifications** to return to the order. The desktop bell opens a separate panel beside the current view. Press Escape or click the bell again to close it. On mobile, the bell opens the full inbox. Use the inbox icons to show unread items, sort by date, or filter by notification type. **Mark all as read** applies to the full inbox, including hidden items. Opening an inbox card marks it read and dims it. For temporary banners, only **View** opens the linked record. Closing a banner leaves it unread. Issue the PO, simulate dispatch, and confirm receipt. The order retains its quoted terms, PO number, simulated tracking ID, and dated activity history.
5. **Show the finance view.** As Kyle, open **Finance → Overview**. Inspect working capital, six closed months of revenue, open customer invoices, debt and repayment terms by lender. In the **Financing requests** panel, select **Request financing** to record an internal request. Pending requests reserve some of the facility’s available capacity. Debt and cash balances change only in a future funded-transaction implementation.
6. **Demonstrate access controls.** Switch to **Kevin McCarthy**, select the account icon and open **Workspace settings → Users**, select the permissions icon for Alex, turn off **Request materials**, and save. Alex can still read purchase details. Submitting new requests and changing supplier preferences become unavailable, including in his open tab. Restore the grant for the next demonstration.

On desktop, open **Preferences → Key bindings** to set or change a dashboard shortcut or a view action. Press a single key or hold several together, such as **G + N**, and release to save. Ctrl, Alt/Option, Shift and Command are optional. Each assigned shortcut has a trigger. **Press** runs on keydown by default. When a key also starts a longer shortcut, Press waits for release to avoid running both. **Release** runs when the first key in the shortcut is released. **Hold** runs once after 400 ms. Releasing early cancels it. Press Escape to cancel recording or choose the X to clear a saved shortcut. Kevin McCarthy starts with **Alt + N** for notifications. Shortcuts are stored per profile in this browser and sync across open tabs. Desktop tooltips show the trigger inside the first keycap of each assigned shortcut.

Only the focused desktop dashboard handles shortcuts. Menus, dialogs and text entry suspend them. A view action requires its control to be present. The editor rejects duplicate assignments and known browser or system conflicts. Tab, Escape and AltGraph retain their native roles. Operating systems, custom shortcuts or extensions can intercept a key before the page receives it.

In **Workspace settings → Roles**, choose **Add role** and name it. Select the permissions that admins can enable for individual users with that role. Review and financing requests require finance dashboard access. Workspace admins can also delegate this work temporarily.

In **Account → Delegate**, select one non-admin user, set a duration in minutes, hours or days, and choose temporary permissions under **Read access** and **Write access**. Saved access is checked and locked. Additional permissions start off and can extend beyond the assigned role. Review and financing requests require saved or temporary finance dashboard access. Review the list and confirm to start immediately. One delegation can be active per workspace.

For example, enable **View finance dashboard** alone to let Alex read financial data without approving purchases or managing users. Switch to Alex and open **Account → Profile** to see the temporary permissions, granting admin and local expiration time. **Manage user access** grants access to Workspace settings. Delegates cannot delegate, manage administrators, or change their own account or role definition.

The **Delegated access** reminder appears on **Profile** and only in views where temporary permissions add access. **Request materials** covers Material sourcing and Supplier directory, **Manage fulfillment** covers Purchase orders, and **Review purchases** covers Purchase approvals. **Finance → Overview** reflects finance dashboard and financing request access. **Manage user access** covers Users and Roles, including their detail views. General, Appearance and Switch user remain unchanged.

Select **Edit delegation** to change an active grant in place. The recipient stays fixed. Duration is measured from the original start, so a permission-only change preserves the deadline. Check the proposed end time and permissions, select **Save changes**, then confirm. The recipient gets a notification and open tabs update automatically. Cancel discards the draft. If another admin updates the delegation, reopen the editor to work from the latest version.

A Workspace admin can select **End delegation** to revoke access early. Expiration and revocation leave the user's saved role and grants intact. Changes they made to other users or roles persist. The demo checks the browser clock at each protected command and refreshes open views at the deadline. Local storage, the device clock and the demo profile switcher are under user control. Production enforcement requires authenticated server-side checks and a trusted clock.

Use the permissions icon next to Operations, Finance or any custom role to rename it or change its available permissions. Saving revokes any grants the role no longer allows. Newly available permissions start off for existing users. Select the user count beneath a role to see its current members. Choose **Back to Roles** to return to the role list. The trash icon opens a confirmation for Operations, Finance and custom roles. Workspace admin is the only role you cannot edit or remove. If the role has members, choose **View users** in the confirmation to open its member list. Reassign each person through their permissions, then choose **Back to Roles**. Once the count reaches zero, you can confirm removal. If Operations has been removed, select a role explicitly when adding a user.

In **Workspace settings → Users**, choose **Add user** and enter a sample full name and email address. Operations and Finance start with their available permissions enabled. Custom roles start with all switches off for new users. To change the role of an existing non-admin, open their permissions, choose a role, review the switches and select **Save permissions**. Changing roles keeps only existing grants the new role allows. Workspace admins have fixed full access. Choose **Back to Users** to discard the form or **Add user** to save. The profile appears under **Account → Switch user**. No invitation is sent. Use synthetic names and addresses only because local demo storage retains the profile for past activity even after removal.

You can remove a user from the workspace only in **Workspace settings → Users**. Select the red trash icon to open the confirmation. Removing a demo user revokes access across tabs on this browser origin and preserves their activity history. Admins cannot remove their own accounts. Resetting the demo data as described below restores the original users as well as the original orders.

Under **Account → Profile**, choose a sample photo (JPG, PNG or WebP up to 5 MB) and optionally enter a sample phone number. Select **Save changes** to store the number and a cropped thumbnail locally in this browser. Anyone using the demo can switch profiles and see these values. **Security & access** shows fictional sessions and a passkey preview. Its controls are disabled.

Each tab keeps its selected user in session storage. Orders, permissions and preferences use local storage for the browser origin. For a fresh demonstration, open a private browsing session. To reset saved records, close other demo tabs, remove the local-storage entry identified by [`STORAGE_KEY`](src/core/repository.ts), and reload. Removing the session-storage entry identified by [`userKey`](src/shell/App.tsx) restores Alex Morgan as the default profile.

## Data and assumptions

- The demo covers one fictional U.S. company, three fixed user profiles, six materials, four real supplier names and fifteen synthetic offers. Supplier offices and company names provide regional context. Official sources are [NOX Metals in Ferndale](https://noxmetals.com/about), [Alro Steel in Jackson](https://www.alro.com/locations/location.aspx?loc=KI), [Ryerson in Chicago](https://www.ryerson.com/locations/united-states/illinois/chicago-ryerson-global-headquarters), and [O’Neal Steel near Pittsburgh](https://www.onealsteel.com/locations/pittsburgh-pa/).
- All material offers, supplier preferences, minimums, lead times, payment terms and inventory associations are sample data. They imply no supplier endorsement or live availability. The catalog images are generated illustrations of stock forms.
- All purchases use whole pounds and USD. Unit prices and balances use integer cents. A quote’s unit price is flat above its stated minimum. The displayed material total excludes freight and tax. One request creates one PO for one supplier and one material.
- Operations sees supplier prices and purchase totals for sourcing. Company revenue, liquidity, lender information and customer receivables belong to the finance view. Decision notes and order activity are shared with operations.
- The balance sheet is a fixed illustrative snapshot dated December 9, 2026. Working capital is $638,500 in current assets less $371,000 in current liabilities, or $267,500. Reported revenue covers June through November 2026. Outstanding receivables total $85,000 and lender balances total $271,000. Purchasing decisions do not post accounting entries. New order activity uses the browser clock.

## Architecture

| Area | Responsibility |
| --- | --- |
| `src/core/types.ts` | Typed order, quote, permission, notification and financing records. Defines the command union and repository interface. |
| `src/core/catalog.ts`, `seed.ts`, `finance.ts` | Material and supplier fixtures, initial order history, and permission-checked financial reporting. |
| `src/core/access.ts`, `workflow.ts` | Per-user grants bounded by role, allowed state transitions, validation, notifications and financing limits. The pure command handler produces a new snapshot. |
| `src/core/repository.ts` | Replaceable persistence port. A browser Web Lock serializes the complete read–validate–write transaction, including conflicting decisions from different tabs. Storage events deliver committed changes to other tabs. |
| `src/buying/` | Material search, quotes, purchase requests, order details, tracking and history. |
| `src/management/` | Financial reporting, approval queue, financing form and admin controls. |
| `src/shell/` | Navigation, demo user selection, supplier directory, user-scoped inbox, and walkthrough. `modules.ts` defines each navigation entry and required permission. |
| `tests/` | Domain and repository tests plus browser scenarios for the compiled site. |

Order states follow `pending → approved → issued → shipped → received`, with `pending → declined` as the alternate terminal path. The app records the quote terms on submission. The PO number appears after issuance. Workflow changes and notifications persist in the same write.

**Extension point for HR.** Add a feature directory such as `src/people/`, define the department’s records and permissions, add domain commands and tests, then register its entry in `shell/modules.ts` and its view in `shell/App.tsx`. Keep training and review information out of procurement records and notifications. The demo includes no employee performance data.

**Backend path.** A small Go HTTP service with PostgreSQL could retain the command and result types while replacing browser storage with database transactions. Move authentication, tenant scoping, authorization, quote validation and audit history to that service. Serve role-scoped read models and emit notifications after a transaction commits. Procurement, finance and HR can then have separate read permissions without an ERP dependency.

## Design system

The public site, sign-in, contact form and dashboard load [the same theme](src/shell/theme.css). Use the role that describes the element. For a change across a whole category, adjust its token in the theme. For a change to one component, override the role locally. Keep theme choice independent of size, weight and spacing.

Vite compiles Tailwind CSS v4 at build time through `@tailwindcss/vite`. The entry point is `src/styles.css`. It imports the domain component layers and maps CSS variables from `src/shell/theme.css` into semantic utilities. For example, `bg-surface text-ink p-panel-inset` uses the active theme and responsive spacing. Use utilities directly for simple layouts and `@apply` for shared component styles. The existing base styles handle native controls and typography. [Tailwind theme variables](https://tailwindcss.com/docs/theme)

Use `bg-surface-hover` for hover highlights on cards, rows, and secondary actions that rest on `bg-surface`. Adjust both desktop theme colors in `--surface-hover` in `src/shell/theme.css`. Mobile retains its existing hover colors. Navigation, dropdowns, and pills have their own tokens.

### Spacing

The public site and dashboard share a 4px scale in `src/shell/theme.css`. Each `--space-N` is N × 4px. Choose a role by relationship so a change to one group applies in both themes.

| Relationship | Default | Role |
| --- | --- | --- |
| Icon and label, value and description | 4px | `--icon-gap`, `--detail-gap` |
| Related controls, inset of a nested group | 8px | `--item-gap`, `--nested-padding` |
| Peer cards, content inside a card | 12px | `--card-gap`, `--card-padding` |
| Separate fields or groups | 16px | `--form-gap`, `--section-gap` |
| Distinct sections | 24px | `--section-break` |

Let the parent set the gap between siblings and each surface set its own padding. For example, the purchase approval card uses 12px inside its edges, its detail panel uses 8px and a detail label sits 4px from its value. Avoid adding margins on both sides of a gap. Use scale steps for responsive overrides. Border compensation, safe areas, centered glyphs and switch geometry follow their own dimensions.

### Typography

DM Sans is the shared interface family. Use `--mono` for material codes and other technical identifiers. Sizes are in rem with fluid ranges for wider screens. The table gives nominal pixels at the default 16px browser setting. Line heights are unitless and scale with the font.

| Role | Size token | Desktop | Mobile | Weight | Line height |
| --- | --- | ---: | ---: | ---: | ---: |
| Page title | `--text-title` | 26–40 | 22 | 650 | 1.15 |
| Dialog title | `--text-dialog` | 24 | 22 | 650 | 1.25 |
| Section heading | `--text-section` | 20 | 16 | 650 | 1.25 |
| Card heading | `--text-card` | 18 | 16 | 650 | 1.25 |
| Nested heading | `--text-subheading` | 16 | 14 | 650 | 1.25 |
| Body | `--text-body` | 16 | 14 | 400 | 1.5 desktop, 1.4 mobile |
| Interface and controls | `--text-ui` | 14–16 | 14 | 400–600 | 1.35 |
| Supporting text | `--text-secondary` | 13–14 | 12 | 400 | 1.4 |
| Financial value | `--text-metric` | 20–32 | 18–22 | 650 | 1.05 |
| Tooltip | `--tooltip-font-size` | 12 | Hidden | 550 | 1.25 |

Use `text-heading` and `text-panel-title` for complete dashboard heading styles. Use `text-interface`, `text-input` and `text-caption` for paired sizes and line heights. Choose weight by emphasis with `--weight-regular` (400), `--weight-medium` (500), `--weight-label` (550), `--weight-semibold` (600), `--weight-heading` (650) and `--weight-bold` (700). Keep the same weight when a tab becomes active so the text stays in place.

Use `--leading-compact` (1.2) in two-line settings rows and let longer descriptions wrap. `--leading-row` (1.1) leaves room for an inline role-count button. Keep editable mobile text fields at least 16px. Use tabular figures for aligned numerical columns. Reserve `--text-display`, `--text-login` and `--text-lead` for the public site.

### Component settings

Adjust these independently in `src/shell/theme.css`. On mobile, `--mobile-control-height` in `src/shell/mobile.css` sets a shared 32px minimum for navigation rows, single-line inputs, search bars, filter controls, dropdowns, menu options, and text buttons. Settings content rows have a 50px minimum height with 8px above and below the content. The navigation tabs stay at 32px. Multiline fields retain their own spacing. Wrapped labels can expand. Circular icon buttons and user avatars use the same mobile value for both width and height. The sidebar uses `--mobile-drawer-inset` for its 16px side insets.

| Component group | CSS variables |
| --- | --- |
| Workspace frame and page | `--workspace-padding`, `--page-padding-x` and `--page-padding-y` (both inherit the 12px card padding) |
| Cards and content | `--card-padding`, `--card-gap`, `--section-gap`, `--tag-padding` |
| Switches | `--switch-track-width`, `--switch-dot-size`, `--switch-inset`, `--switch-hover-growth` |
| Navigation and pills | `--nav-padding-x`, `--nav-padding-y` (sidebar tabs), `--topbar-tab-padding` (pane headers), `--pill-padding-x`, `--pill-padding-y`, `--nav-control-gap` (rail tabs, guide and account, horizontal pill spacing), `--pill-row-gap`, `--pill-bar-padding-y` |
| Buttons and inputs | `--button-padding-x`, `--button-padding-y`, `--icon-button-size`, `--field-padding-x`, `--field-padding-y` |
| Dialogs and settings | `--dialog-padding`, `--settings-nav-padding`, `--settings-nav-top`, `--settings-panel-padding`, `--settings-heading-gap`, `--settings-row-padding-x`, `--settings-row-padding-y` |
| Dropdowns | `--menu-padding`, `--menu-row-padding-x`, `--menu-row-padding-y`, `--menu-row-height`, `--menu-min-width`, `--menu-edge-space` |

Use `--card-gap` for the spacing between primary-view panels, whether side by side or stacked. Use `--card-padding` for the shared inset of notification cards, primary views and internal panels. The sticky pill bar uses the same inset above and below its controls, so the following content does not add a second top inset.

Buttons use `control-content` by default. Apply it to other inline controls to keep labels left-aligned and vertically centered with icons. Wrap the text next to an icon in `<span className="icon-label">` for optical alignment. Use `control-alignment` for flex rows with a separate trailing control, such as a settings switch, to keep the label block and control on the same horizontal centerline.

Use `button-spacing`, `nav-spacing`, `field-spacing` and `menu-row` for shared controls. The shared `SelectControl` uses native select semantics. Browsers with customizable selects and anchor positioning place the checked row over the trigger. Other browsers and forced-colors mode retain their native picker behavior.

Both themes share the corner sizes in `src/shell/theme.css`. Use `rounded-pane` for dialogs and menus, `rounded-card` for panels, `rounded-control` (8px) for text actions, fields, dropdown triggers and navigation rows, and `rounded-tag` for small labels and statuses. Use `icon-frame` for circular icon-only buttons. Reserve `rounded-pill` for the view tabs. Where a child follows a parent corner, subtract the border and inset from the outer radius. Menu rows and table bottoms use `--menu-item-radius` and `--card-inner-radius` for this.

### Motion

Tune motion in `src/shell/theme.css` using milliseconds. Navigation and paired pane movements share `--nav-duration-ms`. Disclosures, reorders, switches, view changes, overlays and native pickers each have separate timings. Use the shortest duration that makes the change easy to follow.

The helpers in `src/shell/motion.ts` use [Motion](https://motion.dev/docs/animate) to interpolate between CSS states and release inline measurements afterward. Keep shared content mounted when controls change. Animate only the affected elements using `MotionList` for keyed rows, `Disclosure` for inline editors and `OverlayPresence` with `useOverlayFade` for dialogs and menus. Interactive movement should reverse from the current frame. Reduced motion and unsupported APIs leave the final layout usable immediately.

## Verification

`npm test` compiles the domain separately and runs the Node test suite. It covers quote integrity, allowed and rejected transitions, self-approval, user grants, notification scope, financing limits, persistence failures and competing decisions.

For the browser suite, build first, install Playwright’s Chromium once, then run:

```sh
npm run build
npx playwright install chromium
npm run test:browser
```

To use an existing Edge installation instead, set `DEMO_BROWSER_CHANNEL=msedge` in your shell. In PowerShell use `$env:DEMO_BROWSER_CHANNEL = 'msedge'`. The suite starts its own server on port 4296, visits the site under `/codename/`, and uses isolated browser profiles. It exercises a two-tab request-to-receipt flow, live grant revocation, financing, supplier preferences, mobile navigation, and deep-link reloads. Screenshots are written to the ignored `test-results/` directory.

## Deploy to GitHub Pages

Select **GitHub Actions** once under **Settings → Pages → Build and deployment** in the repository.

- **Automatic deployment.** Every push to `main`, including a merged pull request, starts the Pages workflow.
- **Manual deployment.** Open **Actions → Publish demo to GitHub Pages → Run workflow**, select `main`, and click **Run workflow** to redeploy without a new commit.

Both triggers install locked dependencies, run the domain tests, and build the app. After those steps pass, the workflow deploys `dist/`. Open the site URL from the **deploy** job. Paths such as `/your-repo/#catalog/al-plate` work without server rewrites. See [GitHub’s custom Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

## Security and transaction boundaries

Frontend RBAC demonstrates the intended interface. Anyone with browser access can switch profiles, inspect the bundle and saved records, or edit local data. All shipped finance fixtures are readable from the downloaded files. A production app requires authenticated sessions and server-enforced authorization on every read and write.

The app has no payment, lender, ERP, carrier or supplier connection. Requests never place real orders, transfer funds, send email or apply for credit. Tracking advances only through the explicit demo controls. Cross-tab updates work within one browser profile and origin. Separate devices, browsers, and site origins each have their own data. Use synthetic data throughout.

Bundled font and library notices are in `public/THIRD-PARTY-NOTICES.txt` and in the static release.
