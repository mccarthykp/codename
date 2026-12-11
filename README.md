# codename

A standalone manufacturing purchasing and finance demo for the fictional Lakefront Manufacturing workspace. Operations compares material quotes and tracks purchase orders. Finance reviews commitments and can inspect the company’s financial position. An administrator controls each demo user’s permissions.

## Run the demo

From the repository root (the directory containing `package.json`), use Node.js 22 and npm. If you use nvm, run `nvm use` to select the version in `.nvmrc`.

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. Use localhost or HTTPS in a current browser with local storage and Web Locks enabled so changes can be saved.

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

1. **Choose the stock.** Start as Alex Morgan, operations manager. In **Material sourcing**, select **Compare quotes** on the **Aluminum plate** card. For 1,000 lb, the sample Alro offer costs $2,980 and takes five days. The sample NOX offer costs $3,120 and takes two days. Sort by lead time, filter to three days, or use the star to change a preferred supplier. The quantity control updates totals and checks each supplier’s minimum.
2. **Ask finance.** Choose **Request purchase** for NOX Metals, add a short production note, and submit. Open the new request from **Purchase orders**. The seeded workspace starts with three records, so the first new request is REQ-1044.
3. **Approve in a second tab.** Open the same demo URL in a second tab in the same browser profile. Select the current user at the bottom of the sidebar, then choose **Kyle McCarthy**. On mobile, open the navigation menu first. In **Purchase approvals**, review the quantity, total and terms, then approve. Declining requires a reason that operations can read. A requester needs another reviewer for their own request.
4. **Issue and receive.** Back in Alex’s tab, the open request updates automatically. The decision also appears in **Notifications**. Issue the PO, simulate dispatch, and confirm receipt. The order retains its quoted terms, PO number, simulated tracking ID, and dated activity history.
5. **Show the finance view.** As Kyle, open **Financial overview**. Inspect working capital, six closed months of revenue, open customer invoices, debt and repayment terms by lender. Select **Request financing** to record an internal request. Pending requests reserve some of the facility’s available capacity. Debt and cash balances change only in a future funded-transaction implementation.
6. **Demonstrate access controls.** Switch to **Kevin McCarthy → User permissions**, choose Alex, turn off **Request materials**, and save. Alex can still read purchase details. Submitting new requests and changing supplier preferences become unavailable, including in his open tab. Restore the grant for the next demonstration.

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

## Styling and motion

Vite compiles Tailwind CSS v4 at build time through `@tailwindcss/vite`. The entry point is `src/styles.css`. It imports the domain component layers and maps CSS variables from `src/shell/theme.css` into semantic utilities. For example, `bg-surface text-ink p-panel-inset` uses the active theme and responsive spacing. Use utilities directly for simple layouts and `@apply` for shared component styles. The existing base styles handle native controls and typography. [Tailwind theme variables](https://tailwindcss.com/docs/theme)

Navigation uses the `motion/mini` entry point. Resting states live in the stylesheets. The helpers in `src/shell/motion.ts` measure changed properties at a toggle, then let the browser animate between them. Sidebar and disclosure timing is controlled by `--nav-duration-ms`. Dragging uses transforms, with a 160 ms ease-out for displaced rows and landings. Reduced-motion preferences or missing Web Animations support apply the resting state immediately. [Motion animate](https://motion.dev/docs/animate)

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
