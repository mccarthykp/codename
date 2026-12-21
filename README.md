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

The public site (`index.html`, `src/site/`), workspace (`dashboard.html`, `src/main.tsx`) and demo authorization tab (`authorize.html`, `src/authorize.tsx`) have separate entry points in the same Vite build. They share the font and design tokens in `src/shell/theme.css`. The workspace runs directly at `./dashboard.html`, and existing links such as `./#orders` redirect to the corresponding workspace route.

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

Open the repository root (the folder containing `package.json`) in VS Code and install **Live Server** by Ritwick Dey. The workspace serves `/dist/` relative to that folder on macOS, Windows and Linux. A fresh clone includes the directory, so **Go Live** works immediately. It shows a directory listing until you build the app.

Run `npm ci` once, then `npm run build` to compile the React and TypeScript entry points and copy the assets. Click **Go Live** or refresh the preview if it is already open. After source edits, rebuild or use `npm run dev` for automatic updates.

## Five-minute customer walkthrough

1. **Choose the stock.** Open `./dashboard.html` in a fresh tab as Alex Morgan in Operations, or switch to Alex under **Preferences → Account → Switch user**. In **Material sourcing**, select **Compare quotes** on the **Aluminum plate** card. For 1,000 lb, the sample Alro offer costs $2,980 and takes five days. The sample NOX offer costs $3,120 and takes two days. Sort by lead time, filter to three days, or use the star to change a preferred supplier. The quantity control updates totals and checks each supplier’s minimum.
2. **Ask finance.** Choose **Request purchase** for NOX Metals, add a short production note, and submit. Open the new request from **Purchase orders**. The seeded workspace starts with three records, so the first new request is REQ-1044.
3. **Approve in a second tab.** Open the same demo URL in a second tab in the same browser profile. Select the account icon at the bottom of the sidebar, then choose **Preferences → Account → Switch user → Kyle McCarthy**. On mobile, open navigation first and tap **Settings** to go back from General to the settings list. Select the notification bell and open the request card to go to **Finance → Purchase approvals**. Review the quantity, total and terms, then approve. Declining requires a reason that operations can read. A requester needs another reviewer for their own request.
4. **Issue and receive.** Back in Alex’s tab, the open request updates automatically. Open the decision card in **Notifications** to return to the order. The desktop bell opens a separate panel beside the current view. Press Escape or click the bell again to close it. On mobile, the bell opens the full inbox. Use the inbox icons to show unread items, sort by date, or filter by notification type. **Mark all as read** applies to all operational notifications, including hidden items. Opening a notification marks it read. For temporary banners, only **View** opens the linked record. Closing a banner leaves it unread. Issue the PO, simulate dispatch, and confirm receipt. The order retains its quoted terms, PO number, simulated tracking ID, and dated activity history.
5. **Show the finance view.** As Kyle, open **Finance → Overview**. Inspect working capital, six closed months of revenue, open customer invoices, debt and repayment terms by lender. In the **Financing requests** panel, select **Request financing** to record an internal request. Pending requests reserve some of the facility’s available capacity. Debt and cash balances change only in a future funded-transaction implementation.
6. **Demonstrate access controls.** Switch to **Kevin McCarthy**, select the account icon and open **Workspace settings → Users**, select the permissions icon for Alex, turn off **Request materials**, and save. Alex can still read purchase details. Submitting new requests and changing supplier preferences become unavailable, including in his open tab. Restore the grant for the next demonstration.

**Dashboard shortcuts start unassigned for every profile.** On desktop or mobile, open **Preferences → Key bindings** with a keyboard connected. Choose an action, then press your combination. You can replace it at any time, press Escape to cancel recording or choose the X to clear it. Notifications and Agent open panes on desktop and full views on mobile. **Open messages** goes to Relay and **Open preferences** opens Settings.

Command on macOS and Ctrl on Windows or Linux represent the same modifier. A combination saved as `Mod+K` appears as **⌘ K** or **Ctrl+K**. These shortcuts use one ordinary key and fire on keydown. You can also record a single key or hold several keys together, such as **G + N**, and release to save. For these bindings, **Press** waits for release only when the same key starts a longer shortcut. **Release** runs on the first key release. **Hold** runs once after 400 ms and cancels if you release early.

Only the focused dashboard handles global shortcuts. Editing text, composing characters, using a select, or opening a menu or dialog suspends them. A view action needs a visible, enabled control. The editor checks for duplicates and common reserved combinations. Some combinations, including Command + N and Command + M, can be intercepted before the page receives them. Choose a different combination if recording or triggering fails.

The static demo keeps assignments per browser profile and demo user. Connected builds save them to the [workspace service](server/README.md#dashboard-shortcuts) for the signed-in member. Existing compatible assignments carry over in the static demo. Reassign older combinations that used both Control and Command or several ordinary keys with a primary modifier.

In **Workspace settings → Roles**, choose **Add role** and name it. Select the permissions that admins can enable for individual users with that role. Review and financing requests require finance dashboard access. Workspace admins can also delegate this work temporarily.

**Agent → Skills** is available with either model permission. **Personal** contains the current profile’s saved instructions. Choose **Add skill**, enter a unique name and instructions, then select **Create**. Open a saved personal skill to edit it. Hover or focus the row to reveal its three-dot menu. On touchscreens the menu button stays visible. **Delete** requires confirmation. **Copy to team** is unavailable in this demo. Use sample instructions only.

**Promote to workspace** keeps the original personal skill. A member chooses **Send for review** to send an independent copy to permanent workspace admins. An admin promoting their own skill confirms publication directly, without creating a request or sending a notification. An admin can also use **Add skill** under **Workspace** to create a shared skill from scratch.

Permanent admins receive a message for each submission. **Promotion candidates** appears below **Workspace** for these admins. A candidate starts disabled. An admin can edit it and save with **Enable for me** to try the copy in their own chats. Confirm **Promote to workspace** to publish the reviewed copy or **Decline** to remove the request. Either decision sends a message to the submitter. A declined skill can be submitted again immediately with the same name and instructions. Each resubmission creates a fresh review copy.

**Relay** is available to every profile. Choose **Filter conversations** to switch between **All**, **Chat** and **Email**. Each option shows the unread count across available conversations. Chat rows show people or groups. Email rows show the subject, with one row per provider thread. Selecting **Email** from a direct chat filters the list to that person and opens their newest available thread or a draft addressed to them. Remove the person from search to see all available email. Choose **Chat** in the thread header to return to the conversation. When there is no email history, only the composer appears below the header. Desktop opens with a full-width list, then moves it beside the conversation when you select someone. Opening a conversation keeps Notifications open. The list hides while a conversation and either side pane are open. It returns when both panes close or you go back to the list. The Relay heading stays in the top bar. Search, **Filter conversations**, **Mark all as read** and **New** sit above the conversation list. Marking all as read includes loaded conversations hidden by filters and leaves operational notifications alone. Relay uses the connected provider’s unread status and remembers email read actions for the current browser tab. These actions leave the mailbox unchanged. Each row previews the latest message or saved draft. The timestamp shows the time today, a short weekday within this local Sunday–Saturday week, or M/D/YY for other dates. On mobile, the list and conversation take turns filling the view. Use the back arrow to return to the list with no conversation selected. Opening a conversation, including through **View** on a banner, marks the whole thread read. Closing a banner leaves it unread. Enter sends a chat message and Shift+Enter adds a line. After a successful send, the cursor leaves the composer and the mobile keyboard can close. Existing `#messages` bookmarks and home preferences still open Relay.

Hover over a conversation and choose the caret, press and hold on touch, or press Shift+F10 with the conversation focused. **Mark as unread** adds a personal reminder until you reopen the chat or mark it read. **Pin** places the conversation above unpinned rows. **Mute** silences Relay banners while keeping the unread count visible. **Delete** asks before clearing your Relay view through the latest message and removing the saved chat draft on this device. Other participants keep their history. No email is deleted from a mailbox. New arrivals bring the conversation back. A workspace chat’s underlying history still exists, including for future members added to the chat.

Connected workspace conversations sync these choices across your signed-in sessions. Demo choices are local to your profile in this browser. As with saved reading positions, external email addresses and their conversation preferences stay in the current tab’s session.

**Search thread** finds each occurrence in the conversation, including collapsed replies and available email subjects and bodies. It starts at the newest match and switches between Chat and Email as you step through results. Use the up and down buttons, arrow keys, Shift+Enter or Enter to cycle through matches. Moving focus outside the search controls, pressing Escape or choosing Close search hides the field without moving your reading position. Reopen search to resume the query and match for that conversation. Queries stay in memory while Relay is open.

In **Chat**, use **+** to add a workspace member by name. Choosing someone immediately shares the conversation’s chat history, replies and attachments with them. The shared chat appears under the other participants’ names. Mailbox messages, skill updates and unsent drafts remain private. Choose the original person separately to start a new direct chat. If someone leaves the workspace, remaining participants can read the shared chat but cannot post to it.

The static demo stores chat in this browser profile. To exchange messages between sessions, follow the [local Relay service guide](server/README.md#relay-chat). The connected client uses the server for chat, attachments, edits, deletions, read receipts and reactions. A connection failure keeps the unsent draft in place.

In chat, choose **Attach files** (the paperclip), paste an image or drop files into a desktop conversation. Open a thumbnail to preview an image. Remove files with × before sending. The demo accepts up to eight files totaling 20 MiB per chat message. The static demo keeps attachments in this browser profile’s IndexedDB. The optional Relay server stores them with the conversation and checks membership and participation before each download. Use sample data only.

The main Relay chat composer restores unsent text and attachments when you switch conversations or refresh. In the conversation list, a red **Draft** label and a single line of unsent text replace the last message until you send or clear the draft. File-only drafts show an attachment count. Thread replies and email do not replace this preview. Drafts are local to this browser and separate for each workspace, user and contact. Sending successfully or clearing the composer removes its saved draft. Reply drafts stay in memory while Relay is open, and email drafts are separate. Use sample data on shared devices because anyone with access to the browser profile can inspect its storage.

Select a chat message to reply from the bottom of the conversation. The reply bar shows the selected author’s name next to the reply icon. Both draft fields show **Message...** while empty. Replies to a child stay in the parent thread. After sending, the selected message stays highlighted. Select the composer to write another reply. Select the same message again to return focus to the conversation draft. The reply summary counts every reply and shows the time of the latest one. The caret turns down when the replies are open. Select the count to expand replies on desktop or open the thread on mobile. Cancel the reply or use the mobile back arrow to return to the original draft, including any attachments.

On phones, short Agent conversations, Relay messages, replies and email history sit just above the composer. New messages move the history up when you’re at the bottom. Scrolling back lets you keep reading older messages. Desktop retains its top-aligned conversation layout.

Relay restores each user’s expanded reply thread and reading position when they switch contacts or reload the page. The browser saves those positions separately by workspace, account and conversation. Chat and Email have separate reading positions. Email positions use the current tab’s session storage. Search results and notification links take you straight to the matching message. When new messages arrive below the visible conversation, use **Jump to latest message** to catch up. The button stays hidden whenever any new message is even partially visible.

A centered date stays pinned at the top while you scroll through messages from the same local day. It reads **Today**, **Yesterday**, the month and day, or the month, day and year for previous years. The labels update at local midnight. Chat messages and replies from today show only the local time. For older messages, hover over the message, focus the time with the keyboard or tap it to reveal **Yesterday**, the weekday for the rest of this week, or M/D/YY for older dates. The date fades in to the right of the time alongside the message actions. Conversation rows reveal date details on hover or keyboard focus when space allows. Emails and skill updates keep their existing date and time labels. Display labels leave the stored times unchanged.

Hover over a message, focus its controls with the keyboard or press and hold on a touchscreen to reveal **Add reaction** and **Reply** at the right edge of the timestamp row. Your own chat messages and replies have a three-dot **Message actions** menu after **Reply**. Choose **Edit message** to change the text or **Delete message** to confirm removal. Deleted messages with replies or reactions remain visible as **Message deleted**. You can see who reacted, and the existing reactions are read-only.

On an active message with reactions, a second emoji button stays at the end of the row. Counts appear on the message. The picker highlights your selections. Pick several emoji without closing the picker. New reactions appear on the right. Higher counts move to the left, with ties in the order the emoji were first added. Hover over a reaction or press and hold it to see who reacted without changing the count. Select your reaction again in the picker or below the message to remove it. Reactions leave unread counts and conversation ordering unchanged.

Chat and email support the emoji picker and colon suggestions. In a draft, choosing an emoji inserts it at the cursor and closes the picker. Your chosen skin tone is saved per profile on this browser. Use the arrow keys and Tab to insert a suggestion. Try `:wave::skin-tone-3:`. Turn off **Automatically convert emoji names** in **Preferences → General** to leave completed names as text while keeping manual selection. The picker uses the [iamcal catalog](https://github.com/iamcal/emoji-data). Glyphs use Apple Color Emoji where available and locally hosted [Noto Color Emoji](https://github.com/googlefonts/noto-emoji) elsewhere.

Type `@` in the search bar to find a workspace member or an address from available mail history. Use the arrow keys and Tab or Enter, or select a suggestion. Repeat to include multiple people. Use the × on a selection or Backspace from the empty field to remove it. Selecting everyone clears the filter. Plain text ranks people, addresses, chat text, email subjects and plain-text bodies by relevance. Recent activity breaks ties. When the connected provider supports it, a search of 3 to 160 characters also looks beyond the recent mailbox. The browser keeps mail content in memory for the current view. Relay lists the most recent conversation first and marks it read when you open it. Operational notifications remain separate.

**Demo presence** respects the user’s clock state even with no open tabs. Set `clockedIn: true` in a user fixture to show a green indicator everywhere. Set `clockedIn: false` for red on that user’s own account and gray for everyone else. With this field omitted, open dashboard sessions in the same browser profile provide a temporary fallback. Presence has no effect on permissions or working hours.

**Workspace email** uses a member’s own connected work account. Choose **New** beside Relay search to start an email or switch to **Chat** and pick a workspace member. From a conversation, choose **Email** to prefill its recipient. After connection, the composer shows the verified From address and hides the provider name and connection controls. Workspace email changes require the trusted host. Every connected member can send to one or more valid addresses. In **To**, type a name or address and use the arrow keys and Enter to pick a suggestion. Press Enter or comma to add a typed address. Paste a list to add several at once. Workspace addresses appear as names. Hover over a recipient or focus its × button to reveal it. On touchscreens the × stays visible. Use × to remove only that recipient. Selecting the name keeps it in the draft. Suggestions include workspace members and addresses visible in your available mailbox history. The default demo has no mailbox. The optional Go service supports native OAuth consent, sending, reading and searching. With push configured, Google Pub/Sub and Microsoft Graph notify the service and a private WebSocket tells the active view when to refresh. See [workspace email setup](server/README.md#workspace-email) for the optional Google Workspace and Microsoft 365 handlers. Use sample data only.

Use the paperclip beside the emoji button to attach up to five files totaling 2 MiB per email. Remove a file with ×. Draft files stay in memory when you switch to Chat and back within the same conversation. Leaving the conversation or reloading discards the email draft.

By default, Enter adds a line to an email. Use **Send email** to send. Under **Preferences → Key bindings → Relay email**, you can enable Enter or the platform shortcut (⌘ Enter on macOS, Ctrl+Enter on Windows and Linux). This only applies in the email body. Shift + Enter always adds a line. Choose **Button only** to restore the default.

**Workspace** appears below **Personal**. Everyone with Agent access can open a workspace skill to read its description. The built-in **Feedback** skill is always available and cannot be edited or removed, even by admins. Its description is “Share feedback with the codename team.” Selecting it inserts a skill into the draft. No feedback leaves the browser.

Type `/` at the start of a message or after a space in the Agent view or desktop pane. The menu shows personal and workspace skills with a combined count. Search by name or initials and use ↑ or ↓ to move between matches. Exact names and prefixes rank first. Search also accepts skipped letters and common typos. On desktop, the menu previews the highlighted skill. Tab, a click or a tap inserts it at the slash and adds a space. Backspace immediately after that space removes both the skill and the space in one step. Undo restores both. Escape closes the menu and keeps a matching search. Hover over an inserted skill on desktop or tap it on mobile to see its details. Tap outside to dismiss them. When visible, **Go to skills** follows the last result in the arrow-key sequence. Tab or Enter on that row opens Settings. The row disappears when the first two letters match the start of a result. With no matches, Tab, Escape and **Dismiss** remove only the slash and search text. The demo does not execute instructions.

**Agent → Workspace model** is available only to permanent workspace admins. The workspace uses one provider at a time. Choose at least one option in each of **Available models** and **Available effort levels**. Click or tap anywhere on an option to toggle it. Both lists stay open for multiple selections. Their rows stay neutral and only the checkbox highlights on hover. The same effort levels apply to every enabled workspace model. Low, Medium and High are demo options, all enabled by default.

- For **API key** setup or a local server, use **Select provider**. Only the sample value `demo-key` works. Never enter a real key. The field clears when submitted or when starting sign-in.
- For **Provider sign-in**, select **Continue with ChatGPT** or **Continue with Claude** directly below the dropdown. No dropdown selection is needed. By default, choose **Authorize** or **Cancel** in a separate demo tab. This simulation never contacts either provider. The [optional Go handler](server/README.md) supports identity verification for a future authenticated deployment.
- For a local server, enter its URL and choose **No authentication** or **API key**.

Choose **Save configuration** to share the provider and enabled list with permitted profiles in this browser. A previously saved model ID stays available under its original provider. Removing a provider leaves permissions unchanged.

The pill beside Send shows the current Agent model and, for workspace models, its effort level. Open the pill to see the models available to that user. A checkmark identifies the current model. Use the Reasoning effort slider to choose from the levels enabled by the workspace admin. A single enabled level stays fixed. The default is Medium when enabled, otherwise the first enabled level. The Agent page and desktop pane share the same saved model and effort choices per profile. If the selected model is unavailable, the picker defaults to codename when permitted or to the first available workspace model. With no available model, the input and picker are disabled. The demo never saves provider credentials.

Drafts stay in memory for the current view and are separate for each chat and the desktop pane. Switching models preserves the draft, inline skills and local attachments. The editor derives its empty state from the live draft, including when Settings or a preview closes and when an edit is undone. Select **Attach files** (the paperclip) to choose files or paste files and screenshots directly into the chat input. On desktop, you can also drop files into the Agent page or side pane. Select an image thumbnail to open its preview. Close the preview with Escape, the close button or the backdrop. Use the × at the top right of an attachment to remove it. Files the browser cannot display keep their filenames. Files stay on the device. On desktop, Tab inserts the selected skill and keeps the caret in the draft. Subsequent presses move to Attach files, the model selector and, when enabled, Send. Send stays unavailable until Agent inference is connected. **Preferences → Key bindings → Agent chat** lists the fixed chat shortcuts. Shift + Enter adds a line.

Open the caret on the active chat to return to saved conversations. Search titles and messages using the same fuzzy matching as Skills. Today and Previous show the time since the last message. Skills show time since creation. Both use minutes through 59, hours until one week, weeks until the first calendar month, then whole months and years. Older entries without dates show that the time is unavailable. Choose **+ New chat** to return to the blank draft while keeping the other tabs open. The draft tab only appears while selected. Hover an inactive chat to reveal its close button. On touchscreens the close button stays visible on inactive chats. Closing a tab keeps the conversation in history. The browser stores the text, tag names and attached filenames without copying the skill instructions or file contents. No provider is called, and usage stays at zero. Use sample data only.

**Agent → Usage** appears only for permanent workspace admins after saving a connected provider. The page shows plan totals and requests and tokens for each current workspace member. All counts remain at zero until a usage service is connected. Drafting, signing in and selecting a model do not count as usage.

- **Model access → codename model** lets a person use the model provided by codename. The demo profiles retain this access.
- **Model access → Workspace model** lets a person choose models enabled by their workspace. This starts off for non-admins.
- **Agent capabilities → Draft modules** reserves permission to design read-only module previews with an allowed model. Permanent admins have this permission by default. Grant it explicitly to others in Users or Delegate. A role defines eligibility.

Either model permission makes the Agent available. Drafting alone does not. A model grants no business access, provider administration or publishing rights. The demo keeps saved chats scoped to the profile and model permission. Older chats use the codename permission. The [server contracts and tests](docs/agent-architecture.md) cover future previews. The demo makes no inference requests.

In **Account → Delegate**, select one non-admin user, set a duration in minutes, hours or days, and choose temporary permissions under **Read access** and **Write access**. Saved access is checked and locked. Additional permissions start off and can extend beyond the assigned role. Review and financing requests require saved or temporary finance dashboard access. Review the list and confirm to start immediately. One delegation can be active per workspace.

For example, enable **View finance dashboard** alone to let Alex read financial data without approving purchases or managing users. Switch to Alex and open **Account → Profile** to see the temporary permissions, granting admin and local expiration time. **Manage user access** grants access to Workspace settings. Delegates cannot delegate, manage administrators, or change their own account or role definition.

The **Delegated access** reminder appears on **Profile** and only in views where temporary permissions add access. **Request materials** covers Material sourcing and Supplier directory, **Manage fulfillment** covers Purchase orders, and **Review purchases** covers Purchase approvals. **Finance → Overview** reflects finance dashboard and financing request access. **Manage user access** covers Users and Roles, including their detail views. General, Appearance and Switch user remain unchanged.

Select **Edit delegation** to change an active grant in place. The recipient stays fixed. Duration is measured from the original start, so a permission-only change preserves the deadline. Check the proposed end time and permissions, select **Save changes**, then confirm. The recipient gets a notification and open tabs update automatically. Cancel discards the draft. If another admin updates the delegation, reopen the editor to work from the latest version.

A Workspace admin can select **End delegation** to revoke access early. Expiration and revocation leave the user's saved role and grants intact. Changes they made to other users or roles persist. The demo checks the browser clock at each protected command and refreshes open views at the deadline. Local storage, the device clock and the demo profile switcher are under user control. Production enforcement requires authenticated server-side checks and a trusted clock.

Use the permissions icon next to Operations, Finance or any custom role to rename it or change its available permissions. Saving revokes any grants the role no longer allows. Newly available permissions start off for existing users. Select the user count beneath a role to see its current members. Choose **Back to Roles** to return to the role list. The trash icon opens a confirmation for Operations, Finance and custom roles. Workspace admin is the only role you cannot edit or remove. If the role has members, choose **View users** in the confirmation to open its member list. Reassign each person through their permissions, then choose **Back to Roles**. Once the count reaches zero, you can confirm removal. If Operations has been removed, select a role explicitly when adding a user.

In **Workspace settings → Users**, choose **Add user** and enter a sample full name and email address. New Operations and Finance users start with the permissions their roles allow, with Workspace model and Draft modules turned off. Custom roles start with all switches off for new users. To change the role of an existing non-admin, open their permissions, choose a role, review the switches and select **Save permissions**. Changing roles keeps only existing grants the new role allows. Workspace admins have fixed full access. Choose **Back to Users** to discard the form or **Add user** to save. The profile appears under **Account → Switch user**. No invitation is sent. Use synthetic names and addresses only because local demo storage retains the profile for past activity even after removal.

You can remove a user from the workspace only in **Workspace settings → Users**. Select the red trash icon to open the confirmation. Removing a demo user revokes access across tabs on this browser origin and preserves their activity history. Admins cannot remove their own accounts. Resetting the demo data as described below restores the original users as well as the original orders.

Under **Account → Profile**, choose a sample photo (JPG, PNG or WebP up to 5 MB) and optionally enter a sample phone number. Select **Save changes** to store the number and a cropped thumbnail locally in this browser. Anyone using the demo can switch profiles and see these values. **Security & access** shows fictional sessions and a passkey preview. Its controls are disabled.

New demos start with empty chat history and notifications. The first time the updated dashboard opens a version 1 workspace, it removes saved chats and notifications for every profile in that browser and saves the workspace as version 2. Orders, skills, preferences and permissions carry over. New conversations and notifications persist across reloads.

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
| `src/core/agent.ts` | Defines the demo catalog and validates enabled models, connection methods, providers and local server addresses. |
| `src/management/modelConnection.ts`, `src/authorize.tsx` | Open the demo tab by default or use the configured provider's identity flow. Browser messages only update the UI. |
| `src/core/messages.ts`, `src/shell/Messenger.tsx` | Group received events and sent chat by member. Keep contact filters separate from full conversation history. |
| `server/workmail/`, `src/shell/EmailComposer.tsx` | Use a verified sender and resolve workspace recipients and external grants on the server. |
| `server/agentauth/` | Optional Go handler for server-side ChatGPT and Claude sign-in. See [configuration and tests](server/README.md). |
| `src/core/repository.ts` | Replaceable persistence port. A browser Web Lock serializes the complete read–validate–write transaction, including conflicting decisions from different tabs. Storage events deliver committed changes to other tabs. |
| `src/buying/` | Material search, quotes, purchase requests, order details, tracking and history. |
| `src/management/` | Financial reporting, approval queue, financing form and admin controls. |
| `src/shell/` | Navigation, demo user selection, supplier directory, user-scoped inbox, and walkthrough. `modules.ts` defines each navigation entry and required permission. |
| `src/design/`, `design-system/` | Shared accessible React UI, tokens, developer preview and the read-only Agent module contract. |
| `server/workspace/`, `server/agent/` | Shared identity and [Agent contracts](docs/agent-architecture.md) with isolated test fixtures. No hosted service or inference endpoint is enabled. |
| `server/composition/` | Go policy and projection checks for proposed modules. The host must supply authentication, live permission checks and scoped data adapters. |
| `tests/` | Domain and repository tests plus browser scenarios for the compiled site. |

Order states follow `pending → approved → issued → shipped → received`, with `pending → declined` as the alternate terminal path. The app records the quote terms on submission. The PO number appears after issuance. Workflow changes and notifications persist in the same write.

**Extension point for HR.** Add a feature directory such as `src/people/`, define the department’s records and permissions, add domain commands and tests, then register its entry in `shell/modules.ts` and its view in `shell/App.tsx`. Keep training and review information out of procurement records and notifications. The demo includes no employee performance data.

**Backend path.** The [MVP readiness review](docs/implementation-readiness.md) describes what works locally, the production blockers and the next integration milestones. The [server guide](server/README.md) covers the existing Go services. The [Agent architecture](docs/agent-architecture.md) describes the shared model gateway, workspace checks and offline supplier tests.

## Design system

The public pages, authorization screen and dashboard share [foundations](design-system/foundations.tokens.json), a [paired palette](design-system/palette.tokens.json) and [theme rules](src/shell/theme.css). The [design system guide](design-system/README.md) maps the token sources, shared components, workflow patterns and Agent contract. Use the public exports in [src/design](src/design/index.ts) for a new module.

Run `npm run design:preview` to open the local catalog and read-only module examples at [the component preview](http://127.0.0.1:4194/design-system/). Select **Component library** for live controls. Change the theme, density or pane width to review a design. The demo site build excludes this editor.

After changing the token files or registry, run `npm run design:tokens`. Check in the source and generated files together. `npm run build` verifies generated output, contrast and CSS usage before compiling. Preserve the role names when adjusting type or spacing across the product.

Vite compiles Tailwind CSS v4 at build time through `@tailwindcss/vite`. The entry point is `src/styles.css`. It imports the domain component layers and maps CSS variables from `src/shell/theme.css` into semantic utilities. For example, `bg-surface text-ink p-panel-inset` uses the active theme and responsive spacing. Use utilities directly for simple layouts and `@apply` for shared component styles. The existing base styles handle native controls and typography. [Tailwind theme variables](https://tailwindcss.com/docs/theme)

### Viewport and safe areas

All three entry pages use `viewport-fit=cover`. Use `--viewport-height` for full-screen surfaces. It follows the visible browser height and falls back to the available height in older WebKit. Extend backgrounds to the edges and apply the shared `--safe-top`, `--safe-right`, `--safe-bottom` and `--safe-left` insets once at the content boundary. Fixed controls and dialogs need their own insets. On phones, Agent and Relay size their panes to the visual viewport. Keep the page fixed and scroll messages inside the pane. Apply Safari’s vertical pan separately from its height and add only the part of the home indicator inset still visible above the keyboard. The composer keeps its usual `--page-padding-y` gap throughout.

### Color and appearance

The light theme uses paper whites and ink text. The dark theme separates near-black navigation, graphite panels and lighter menus. Neutral is the default accent. Selected tabs use white labels on charcoal in both themes. The Agent tab uses a neutral dot matrix on a transparent background with black lettering in light mode and white in dark mode. In dark mode the sidebar is the deepest black, followed by the primary pane, cards and floating menus. Keep hover fills neutral. Feedback colors have independent roles so changing the workspace accent preserves the meaning of success, warning, information and error messages.

Both entry points follow the device color scheme until the user chooses a theme in **Preferences → Appearance**. They apply the saved `codename.theme` before first paint and follow changes in other tabs. Keep matching light and dark roles together in the palette. The generated CSS uses `light-dark()`.

| Role | Tokens and use |
| --- | --- |
| Depth | `--rail-surface` for navigation, `--bg` for the canvas, `--surface` for cards, `--subtle` for nested areas and `--raised` for menus |
| Text | `--ink` for primary copy, `--muted` for supporting copy, `--nav-ink` for inactive navigation and module headings, `--emphasis` for high-contrast text and icons |
| Boundaries | `--pane-line` for the pane perimeter and header divider, `--line` for card borders and internal separators, `--control-line` for control edges, `--field-line` for editable fields and the shared blue `--focus` for keyboard focus. Use `--focus-ring` for Tab navigation, including text fields and visible editor frames. In Agent and Relay, show the draft body’s caret and highlight individual toolbar controls. Keep the composer container outside the Tab order and leave its frame unchanged. Keep hidden regions inert. |
| Text highlights | On neutral surfaces, move from gray (`--muted`) to black in light mode or white in dark mode (`--emphasis`) on hover, keyboard focus and press. Keep the background and border unchanged. For Compare quotes, the entire material card triggers the label and arrow. Use [`useTouchPress`](src/design/useTouchPress.ts) for immediate touch feedback that clears on release or cancellation. Use the paired foreground on filled or inverted surfaces. |
| Interaction | Use `bg-surface-hover` for actions that highlight a whole card or row. For Add rows, start with a muted plus and label. Use white `--add-row-hover-ink` on `--add-row-hover-bg` for hover, keyboard focus and press. The background uses `--inverse-hover` in light mode and `--control-hover-bg` in dark mode. In settings lists, hide the inset dividers immediately above and below a highlighted row, including while its menu is open. Keep full-width borders and row dimensions stable. Use the navigation and dropdown hover roles on their respective surfaces. Give touch users pressed and selected feedback independent of hover. |
| Accent | Pair `--accent` with `--accent-area`, `--nav-selected-ink` with `--nav-selected`, and `--on-action` with `--accent-fill` and `--accent-fill-hover` for branded controls. Keep primary buttons and composer Send controls neutral across workspace accents. Pair `--on-action` with `--action`, `--action-hover` and `--action-pressed` for solid primary buttons. Keep search icons and avatar initials neutral in both themes. Use `--emphasis` for text insertion carets and for the magnifier while focus is anywhere in a search form. |
| Agent conversation | On desktop, move the full-page composer to the bottom on first send. Keep the desktop pane and mobile composer anchored at the bottom. Allow one `--card-padding` below the desktop pane composer, including the scrollbar inset. On mobile, leave page padding plus the safe inset above the visual viewport edge, grow the draft upward and align slash results with the caret through wrapping and keyboard changes. Fade out the watermark on first send. Use the Agent spread timing for the conversation. Crossfade a gray-to-workspace-accent gradient of dots into the muted “Thinking...” label over `--agent-thinking-ms`, then sweep from muted to emphasis and back across the text from left to right every `--agent-shimmer-ms` until the reply arrives. With reduced motion, show static text immediately. |
| Agent composer | Use “Ask anything. / skills” for new chats and “Reply…” for existing conversations. Place the circular file button at the start and the model pill immediately before the circular Send button. Use the `pill` utility for the model control, with the same height as `--icon-button-size`. Derive the vertical inset from the button height and one line of text so the visible horizontal inset stays twice as large at every density and pane width. Align the single dropdown’s right edge to the pill and leave a `--menu-padding` gap. Limit `--agent-picker-width` to the visible viewport. Use the same caption size for the pill, model list and effort controls. Show the model in the theme’s emphasis color and the effort level in muted text. Keep the model list visible while the menu is open, with a checkmark for the current model and a background highlight only on hover. Show the slider only for workspace models. |
| Agent chat history | Size the title with `pill` and the current sidebar row height. Use its horizontal inset for the caret gap. Use `--pill-radius` for all chat tabs. Keep the New chat pill highlighted on hover and while its history menu is open. Active saved chats keep their fill on hover and brighten only the history caret. The caret shares a fixed slot with the close button on inactive tabs. Use the disclosure timing for its entrance. Align the history panel to the left edge of the selected tab and reserve `--chat-history-min-width` when space permits. Show only “No chat history” until the first saved chat. Align the search field and section labels with the menu inset. Keep titles on one line and align activity times at the right edge. Show Current for the selected conversation and Toolbar for other open chats. Group by the local day of the last message and put undated conversations under Previous. |
| Agent skills | Position the actions menu below the three-dot button with their left edges aligned. Reserve `--menu-edge-space` at the viewport edges and open above the trigger when space below is limited. Use the same leading plus icon, row spacing and alignment for Add skill and Add role. Keep the Settings back and close controls centered on the same toolbar row. Use a 16px `ArrowLeft` and `text-interface` labels. Use the menu surface, selected row and text tokens for slash results and the instruction preview. Show the dropdown preview only on desktop. Inline skill tags use the Skills box icon, subtle surface, divider, tag radius and shared tag padding (4px vertically and 8px horizontally). Center the icon and name vertically, including when the name wraps. Backspace deletes the automatic space first, then the whole tag on the next press. Show the icon in search previews and omit it from the inserted tag’s description. Reserve the same line height for text and tags so inserting a tag never increases the line height. Align the description above the start of the tag on hover or tap, adjusting for the visible viewport and phone keyboard. Right-align the total in the static Skills header. Use the caption size for the header, Go to skills and Dismiss. Highlight the full empty row and place Dismiss directly beside the larger no-results message. The composer starts at two body lines and uses the disclosure timing to grow or shrink before scrolling internally. |
| Provider sign-in | Keep the approved artwork and colors in `ProviderButton` independent of workspace branding. Use its local `--provider-fill`, `--provider-ink`, `--provider-border` and `--provider-hover` values and the provider's logo proportions in both themes. |
| Currency | Render amounts with `money()` from `src/shell/money.tsx`. Use `formatMoney()` for plain text such as accessible names. Use emerald `--money` for prices, assets, receivables and available credit. Negative amounts use ruby `--money-loss` automatically. Pass `'debt'` as the third argument for positive liability and debt balances. Keep the original value and sign. Use the corresponding `--money-on-chart` or `--money-loss-on-chart` when a label sits on a chart bar. |
| Purchase review | Use `--review-surface`, `--review-edge` and `--review-muted` to distinguish the review banner from the adjacent cards. |
| Relay emoji | Put category icons above **Search all emoji**. Keep the category background transparent. Use a white icon and a workspace accent underline on hover and selection. Space square cells by `--detail-gap`. Use `--item-gap` padding on every side of the centered `--size-16` glyph in both draft and reaction pickers. Keep reaction totals on message chips. Use `--emphasis` on `--reaction-selected` for the user's reactions in the picker and the message. Keep other reactions neutral with `--ink` on `--surface-hover`. Use a `--frame-width` inset highlight on hover, long press and keyboard focus. Leave the border clear at rest. |
| Finance | Use neutral ink on a subtle background for lender icons on Overview and Lenders. Keep the purchase review icon neutral and use the muted-to-emphasis text treatment for request IDs in both approval queues. |
| Relay | Show a muted `[n]` beside the name on the timestamp line for unread conversations. Reserve a full preview line even when empty. Fade and slide the desktop conversation caret beside the timestamp. Below a list width of 18rem, replace the time instantly. Keep the trigger and row active while the actions menu is open. Use “New email” and “New chat” for the corresponding composer headings. Keep Chat left of Email in both the New and conversation headers. Start with a full list. On desktop, separate independently scrolling contacts and conversation columns with `--border-divider`. Reuse the Agent composer frame and file previews. Place the paperclip, divider and emoji picker before the account status. On desktop, use `WorkspaceTooltip` to show “Add member” and “Search thread” to the left of their buttons and “Attach files” above the paperclip. Align the circular “Send email” `IconButton` at the right edge. Keep the conversation flush at both ends and apply `--item-gap` inside each message. Align the avatar with the top of the sender’s name. Use `--text-secondary` with a `--size-13` minimum for message text. Keep the default cursor over messages and icon buttons. Extend square conversation rows and messages to their respective column edges with `--nav-hover` on hover and `--notification-hover` on selection. Pin centered day headings with `--card-padding` above and below. Reserve the trailing end of the timestamp line for message actions. Animate the reaction row only when it appears or disappears. Keep the extra picker button beside the chips and use tabular counts. Place the `--accent-fill` jump button just before the channel controls. Use `--brand-blue` for reply counts and muted text for the latest reply time. Put the rotating caret, count and timestamp on their own transparent row below reactions. Separate attachment and emoji tools with a `--space-4` vertical `--border-divider`. Keep one bottom composer with separate drafts for the conversation and each thread. Animate the reply preview above the composer on `--rail-surface` with `--card-padding` side insets, equal vertical padding and reduced motion support. Compact the contact list to avatars when pane width is limited. Right-align the unread count in the expanded sidebar. In the compact desktop rail, use white `--on-relay-unread` text on a red `--relay-unread` badge beside the icon. Use the same icon-only `SelectControl` as Notifications for the conversation filter, with unread counts in its options. Place the Relay read-all action immediately before New. Keep unread filtering and sort controls in operational notifications. Use `--emphasis` for selected channel icons. Pair `--accent` with `--on-action` for text selections and search matches. Use only the background highlight for each match. Use **Recipients** for an empty, unfocused recipient field and **To:** when focused or populated. Keep **Subject** as a placeholder until the user types. Keep the recipient divider and search border steady on focus. Let the recipient name fade beneath its separate × button on hover. Keep the sidebar timestamp right-aligned at rest. Fade the date in to the right of the time in sync with the caret or message actions. Use the contact search field for @ suggestions. Pair `--nav-selected` with `--nav-selected-ink` on selected names. On mobile show the list and thread separately, with the composer above the keyboard and safe area. Keep both types of alert above open dialogs and popovers. On desktop, center Relay alerts above the bottom edge with `--dialog-padding` clearance. Reuse the notification card and two-card stack with a short fade, the newest card in front and the previous card peeking out below. On mobile, inset both message and operational banners from the top and sides using the page padding and device safe areas. |
| Role prerequisites | Show unmet prerequisites beside the permission name using `--accent-amber`, the paired Amber text color, independent of workspace branding. Reserve their space when hidden and remove satisfied requirements from the switch description. |
| Account status | Use a lower-right `--presence-size` dot. Use `--session-dot` for clocked in, `--notification-dot` for the viewer’s own clocked-out state and `--indicator` for other unavailable users. Keep these colors independent of branding. On desktop hover open the menu without a tooltip. Swap the dot for the complete `--ring-width` ring immediately on hover, press or menu open. Restore the dot immediately when those states end. Keep the resize handle hidden while the menu is open. Respect reduced motion. |
| Notifications | Use `--notification-hover` for hover and press. Keep read and unread cards at full opacity. The unread dot uses `--notification-dot`. |
| Feedback | Pair each status with its `-area` fill. Use success for approved or received, info for open or in progress, warning for past due or pending and danger for declined. Always include the status text. Use the same green `--session-dot` for the current session label and dot. Align both with the location. |
| Switches | Use `--brand-blue` from Branding’s Blue swatch for every switch in the on state, independent of the chosen workspace accent. Off tracks use `--indicator`. |

Check normal text at 4.5:1 or higher and essential visual indicators at 3:1 or higher against the actual adjacent surface. Update the shared palette checks in `tests/dashboard.spec.ts` and the public theme checks in `tests/site.spec.ts` when adding or changing roles.

The public wordmark, dashboard and browser icon share [mark.svg](public/mark.svg). Keep its square view box tightly fitted to the mark. Use the 8px item gap between the public logo and wordmark at every width. Use `--emphasis` for the logo mask so it stays black on light surfaces and white on dark surfaces. The browser tab uses the same transparent mark, black in light mode and white in dark mode. The tab follows the system even when the page has a saved theme. The SVG remains the fallback while the browser loads the PNG icon. Use neutral ink and muted text for the Demo guide, including its icon and numbered markers. Workspace branding leaves these elements, financial colors and statuses unchanged.

### Workspace accent

A permanent Workspace admin can open **Workspace settings → Branding** and choose a preset to apply it immediately. To use a custom color, enter three or six hex digits with or without a leading `#` and select **Apply**. The swatch shows the entered color. Invalid input leaves the saved accent unchanged.

The accent applies to every workspace member, including newly added users. Delegated administrators cannot see Branding or change the color. New workspaces and snapshots without a recognized color use Neutral. Saved choices are preserved.

The demo stores this choice in the workspace snapshot and updates other tabs on the same origin in the same browser profile. A shared backend will be needed for cross-device sync. The public site keeps its default palette. Changing the accent leaves the browser's theme preference alone.

The workspace stores a custom color as an opaque `#RRGGBB` value. `src/shell/accentPalette.ts` derives the light and dark shades for each role by mixing the input toward white or black until it reaches the target relative luminance. Keep these roles in sync with the preset tokens. Verify contrast with near-black, white, gray and saturated colors when changing the target values.

To add a preset, extend `workspaceAccents` in `src/core/types.ts` and add its `data-workspace-accent` palette in `src/shell/theme.css`. Provide light and dark values for text, tint, selected navigation and accent fills at rest and on hover. Leave the shared blue focus ring and neutral action colors unchanged. The contrast test exercises every registered palette.

### Borders, shadows and elevation

Use the shared styles in [theme.css](src/shell/theme.css) to express depth. Keep the page frame flat. A card can sit above the frame, while content inside the card uses an inset surface or a divider. Avoid stacking shadows on nested panels.

| Surface | Border | Elevation |
| --- | --- | --- |
| Workspace panes | `--border-pane` | Flat |
| Content cards | `--border-card` | `--elevation-card` |
| Nested rows and sections | `--border-divider` | `--elevation-flat` |
| Controls and fields | `--border-control`, `--border-field` | Flat or `--elevation-control` for selectors |
| Tooltips, menus and floating tabs | `--border-popup` where applicable | `--elevation-popup` |
| Notifications and navigation drawers | Control edge or no frame | `--elevation-toast`, `--elevation-drawer` |
| Dialogs | `--border-dialog` | `--elevation-dialog` with `--scrim`. Full-screen mobile settings stay flat. |

Use `--frame-width` for frames and geometry that depends on them. Use `--divider-width` for separators and `--border-reserved` to reserve space for interaction states. Focus indicators use their own ring and offset. Change shadow strength in the paired `--shadow-*` colors and geometry in the `--elevation-*` roles. Use `--layer-*` for stacking order within the same context. Native dialogs and pickers retain their browser-managed top layer.

### Spacing

Use the 4px scale and select a role by relationship. The parent owns gaps between children. Each surface owns its own inset. A 2px micro step is reserved for small adjustments such as badge padding. Use the frame width for border geometry.

| Relationship | Standard desktop | Role |
| --- | ---: | --- |
| Label and value, title and short description | 4px | `--detail-gap` |
| Icon and label, related actions, nested group | 8px | `--icon-gap`, `--item-gap`, `--nested-padding` |
| Peer cards, card interior, form fields | 16px | `--card-gap`, `--card-padding`, `--form-gap` |
| Separate groups and page edges | 24px | `--section-gap`, `--page-padding-x`, `--page-padding-y` |
| Distinct sections | 32px | `--section-break` |

Choose **Preferences → Appearance → Display density**. Standard balances reading and scanning. Compact fits more rows on desktop. Unrecognized preferences use Standard. The choice is saved per workspace and profile in this browser and updates other open tabs. It is independent of theme and workspace accent.

### Typography

Use the self-hosted variable Geist family for the interface and Geist Mono for codes and technical identifiers. Use `rem` sizes and unitless leading. These are the nominal sizes and approximate line boxes with a 16px browser default.

| Role | Token | Standard desktop | Standard phone |
| --- | --- | --- | --- |
| Page and dialog heading | `--text-title`, `--text-dialog` | 24/32 | 20/28 |
| Section | `--text-section` | 20/28 | 18/26 |
| Reading and explanatory text | `--text-prose` | 16/24 | 16/24 |
| Body, controls, navigation and table data | `--text-body`, `--text-control`, `--text-nav`, `--text-data` | 14/20 | 14/20 |
| Editable fields | `--text-field` | 14/20 | 16/24 |
| Captions, metadata and badges | `--text-secondary`, `--text-badge` | 12/16 | 12/16 |
| Metric | `--text-metric` | 32/40 | 28/36, scaled to the pane |

Use `text-heading`, `text-panel-title`, `text-interface`, `text-input` and `text-caption` for type and line height together. Use 400 for ordinary text, 500 for labels, 600 for headings and clear emphasis, and 700 sparingly. Preserve width on selection. Keep numbers tabular and reserve the fluid display styles for public pages.

**Agent identity.** Use `AgentIcon` and `AgentLabel` for the sidebar and desktop Agent button. On desktop and mobile, the looping Agent icon uses an SVG gradient from `--agent-dot-start` through the workspace `--accent` to `--agent-dot-end`. The end colors follow the accent hue, with a cool tint for neutral grays. The icon always shows a spinning orb of dots, including when the control is idle. Its rounded surface swells and recedes as it turns, with larger dots at the front. Visible icons share one animation clock and pause when hidden. Release drawing contexts when controls unmount. After a graphics interruption, restore only the latest size and frame. Agent controls have no solid hover fill. Keep the dot background active on the selected Agent tab, including when the mobile drawer reopens. The desktop Agent button keeps the same background independently while its pane is open. Hover starts with a small burst at the pointer, then fills the control. Nearby dots clear space around the pointer. Only a moving pointer can push them beyond the rounded edges. Hovered and active backgrounds share the icon’s animation loop for gentle drift along independent, randomized paths. On mobile, use the card border on the outer drawer edge. Prepare the selected tab’s dots before opening the drawer and retain the last frame while closed. Keep the Send button above the phone keyboard. Use `--agent-spread-ms` for the initial spread and `--agent-trail-ms` for the desktop dots settling behind the pointer. Reduced motion keeps both the icon and field still. The five-row dot-matrix lettering always uses `--emphasis` for pure black or white. Size the lettering at `1cap` to match the surrounding capitals. The compact rail shows just the icon. Keep “Agent” as the accessible name.

### Component settings

Control height follows the selected density. On phones and coarse pointers, the target for standard controls is at least 44px, including Compact. In Settings, mobile rows allow one control, 8px above and below, and the frame. Text can wrap and increase the height. The 36px mobile avatar is distinct from its account button's larger hit area. The mobile drawer uses 16px side insets.

| Component group | CSS variables |
| --- | --- |
| Workspace frame and page | `--workspace-padding`, `--page-padding-x` and `--page-padding-y` (page insets adapt to density and screen width) |
| Cards and content | `--card-padding`, `--card-gap`, `--section-gap`, `--tag-padding` |
| Switches | `--switch-track-width`, `--switch-dot-size`, `--switch-inset`, `--switch-hover-growth` |
| Navigation and pills | `--sidebar-inset`, `--nav-row-gap`, `--nav-group-gap`, `--nav-padding-x`, `--nav-padding-y` (both sidebars), `--topbar-tab-padding` (pane headers), `--button-padding`, `--button-large-padding`, `--nav-control-gap` (rail tabs, guide and account, horizontal pill spacing), `--pill-row-gap`, `--pill-bar-padding-y`, `--pill-padding-x`, `--pill-padding-y` |
| Buttons and inputs | `--button-padding-x`, `--button-padding-y`, `--icon-button-size`, `--field-padding-x`, `--field-padding-y` |
| Dialogs and settings | `--dialog-padding`, `--text-inset`, `--settings-row-padding-x`, `--settings-row-padding-y`, `--settings-row-min-height` |
| Dropdowns | `--menu-padding`, `--menu-row-padding-x`, `--menu-row-padding-y`, `--menu-row-height`, `--menu-min-width`, `--menu-edge-space` |

Use `--card-gap` between primary-view panels, `--card-padding` inside cards and `--page-padding-x` and `--page-padding-y` for the page. The sticky pill bar owns its vertical inset so following content can begin without a second top inset.

Keep button text, tab labels, menu options and metric values left-aligned. Center adjacent icons, labels and counts vertically. Center icon-only buttons on both axes. Use `CountBadge` for numbers, `IconButton` with a spoken label and Lucide icons, and `Button` for text actions. Apply `full-width-action` to mobile actions spanning a row. Center the full-width sign-in and contact form buttons on both platforms. Keep rounded text buttons on the shared 2:1 horizontal-to-vertical padding scale.

Use [`@apply pill`](src/styles.css) for every pill on the public site, in the dashboard and in generated views. Each side gets twice the top or bottom padding. Keep icons, counts and text vertically centered on every line. Apply the starting inset to the wrapping container so the first label of every row lines up with the heading. The utility sets the radius and derives `--pill-padding-x` from `--pill-padding-y` and `--button-padding-ratio`. Override only the vertical inset, including for count badges. The default is 4px vertically and 8px horizontally. Use `<Button pill>` for actions and `ViewTabs` for view filters such as Overview, Purchase approvals and Material sourcing. Their vertical inset accounts for line height, both borders and the minimum chip height at each density. Circular icon buttons and switch tracks have separate geometry.

Use `control-alignment` for rows with a separate trailing control, such as a settings switch.

Settings follows the [same navigation and content rules](design-system/README.md#settings-and-workspace-navigation) as the workspace. Keep each set of sidebar tabs in `.nav-section-links` so the list supplies the gap even after filtering. Use `SettingsGroup` for lists and the shared page, section, card and form spacing for their content.

Use `button-spacing`, `nav-spacing`, `field-spacing` and `menu-row` for shared controls. Follow the [floating control rules](design-system/README.md#floating-controls) for menus, tooltips and confirmations. The shared `SelectControl` uses native select semantics. Browsers with customizable selects and anchor positioning place the checked row over the trigger. The Agent composer uses a separate dialog for model and effort. Other browsers and forced-colors mode retain their native picker behavior.

### Corner radii

Both themes and both layouts use the same `--corner-*` scale in [the foundations](design-system/foundations.tokens.json). Choose the component role first. A scale change affects all roles that reference that step.

| Component | Role | Default |
| --- | --- | --- |
| Illustration details | `--corner-detail` | 2px |
| Keycaps, checkboxes and chart tops | `--keycap-radius`, `--checkbox-radius`, `--chart-radius` | 4px |
| Tags | `--tag-radius` | 4px |
| Fields, text actions, navigation and tooltips | `--control-radius` | 6px |
| Content cards | `--card-radius` | 8px |
| Panes, menus and dashboard dialogs | `--pane-radius`, `--menu-radius` | 12px |
| Contact dialog and desktop notification | `--contact-radius`, `--toast-radius` | 16px and 20px |
| Avatars, dots and icon buttons | `--circle-radius` | 50% |
| Pills and switch tracks | `--pill-radius` | Fully rounded |

- Where two edges follow each other, subtract the frame width and padding from the outer radius. Clamp at zero. A menu with a 12px radius, 1px border and 4px padding has 7px rows. The contact picker uses the field radius and the same inset calculation. The shared `menu-row` utility calculates this locally.
- Flush fills such as table bottoms use `--card-inner-radius`. Separate inset panels use `--nested-card-radius`, capped by the card interior. Leave viewport edges square.
- When the inner control sets the size, add its inset and frame to the outer curve. The signup field uses `--signup-radius` so the button and its container stay concentric.
- Use `rounded-pane`, `rounded-card`, `rounded-control`, `rounded-tag`, `rounded-circle` and `rounded-pill` for shared shapes. Reserve the radius-only utility for shapes without text, such as tracks. Switch thumbs derive their end radius from their height so they stay rounded as they widen.

### Motion

Tune motion in `src/shell/theme.css` using milliseconds. Navigation and paired pane movements share `--nav-duration-ms`. Disclosures, reorders, switches, view changes, overlays and native pickers each have separate timings. Use the shortest duration that makes the change easy to follow.

In Material sourcing, place filtered cards directly in the final grid. When a pane is resizing, reveal the filtered cards once the layout settles, including after a reversal.

The mobile navigation button uses a four-block SVG and retains the same hit area when it switches to the close icon. In Security & access, center session separators in the section gap, using the card gap on screens up to 340px wide. Hide the separator if the metadata wraps to a new line.

Workspace navigation uses the same direct selection state as Settings on desktop and mobile. When leaving Agent on desktop, transfer each dot from its live position to the corresponding cell on the new tab. Fill expanded rows from left to right and collapsed icons from bottom to top. As each dot lands, it disperses into fine grains and begins filling its cell while later dots are still traveling. Keep the hover surface off. Layer the moving particles and all fills behind the original label and icon. Keep both white in dark mode. On light surfaces, switch each to white as the fill reaches it. Use the rail color behind dark glyph edges and the selected fill behind white ones to keep contrast while the particle front crosses a glyph. Use `--agent-stream-ms` for the full sequence. The mobile drawer and the separate Agent pane button keep their own interactions.

The helpers in `src/shell/motion.ts` use the browser’s Web Animations API to interpolate between CSS states. Measure only the affected groups, read all endpoints before starting playback and group compatible properties that share an element and timing. Keep opacity and transforms separate from visibility and layout so the browser can composite moving layers without repainting them. Release temporary measurements when the effect finishes or is cancelled. Keep shared content mounted when controls change. Animate only the affected elements using `MotionList` for keyed rows, `Disclosure` for inline editors and `OverlayPresence` with `useOverlayFade` for dialogs and menus. Interactive movement should reverse from the current frame. Reduced motion and unsupported APIs leave the final layout usable immediately.

## Verification

After installing the browsers and Go (see [server tooling](server/README.md#local-tests)), use `npm run verify` for the complete local suite. It runs the core tests, production build, Go checks, browser matrix, design catalog, simulated mail and Relay scenarios and performance budgets. Run with the default demo environment and no production provider settings. Race detection and network-based dependency audits are separate release checks in [the validation report](docs/validation.md).

`npm test` compiles the domain separately and runs the Node test suite. It covers quote integrity, allowed and rejected transitions, self-approval, user grants, notification scope, financing limits, persistence failures and competing decisions.

The browser suite covers Chrome for Testing, Firefox and WebKit. Windows also runs the installed Microsoft Edge. Install the browser binaries once after installing dependencies, then rebuild before testing changes.

```sh
npx playwright install chromium firefox webkit
npm run build
npm run test:browser
```

Run one project with `npm run test:browser -- --project=firefox`, substituting `chrome`, `webkit` or `edge` as needed. `DEMO_BROWSER_CHANNEL` overrides the matrix for a managed Chromium installation. Leave it unset for the full suite.

Run `npm run test:design` to exercise the component library, sample modules, denied access and rejection of invalid proposals. Run `npm run perf` after the regular build for local production-asset measurements and size budgets. For server verification use `go -C server test ./...`, `go -C server vet ./...` and `go -C server test -race ./...` on a supported host with a C compiler.

The shared desktop and touch checks exercise each profile in both themes with expanded, compact and mobile navigation. Native Chrome input simulation and additional Chromium layout checks are tagged `@cdp` and `@chromium-layout`. WebKit exercises the Safari engine. Check physical devices and native keyboards separately before release.

Run `npm run test:browser -- --config playwright.relay.config.ts` with Go installed to exercise the connected chat service on port 4299. The test builds a separate client and exchanges messages and files between isolated desktop and mobile sessions using a temporary local database.

To exercise the optional mailbox client, run `npm run test:browser -- --config playwright.mail.config.ts`. This starts a separate loopback server on port 4298 with email enabled for the test process only. It intercepts mail and socket requests using simulated responses. No credentials or live accounts are needed.

The standard suite starts its own server on port 4296, visits the site under `/codename/`, and uses isolated browser profiles. It exercises a two-tab request-to-receipt flow, live grant revocation, financing, supplier preferences, mobile navigation, Relay conversations, multi-person search, cross-tab presence and deep-link reloads. Screenshots are written to the ignored `test-results/` directory.

## Deploy to GitHub Pages

Select **GitHub Actions** once under **Settings → Pages → Build and deployment** in the repository.

- **Automatic deployment.** Every push to `main`, including a merged pull request, starts the Pages workflow.
- **Manual deployment.** Open **Actions → Publish demo to GitHub Pages → Run workflow**, select `main`, and click **Run workflow** to redeploy without a new commit.

Both triggers install locked dependencies, run the domain tests, and build the app. After those steps pass, the workflow deploys `dist/`. Open the site URL from the **deploy** job. Paths such as `/your-repo/#catalog/al-plate` work without server rewrites. See [GitHub’s custom Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

## Security and transaction boundaries

Frontend RBAC demonstrates the intended interface. Anyone with browser access can switch profiles, inspect the bundle and saved records, or edit local data. All shipped finance fixtures are readable from the downloaded files. A production app requires authenticated sessions and server-enforced authorization on every read and write.

The static demo has no payment, lender, ERP, carrier or supplier connection. Requests never place real orders, transfer funds, send email or apply for credit. Tracking advances only through the explicit demo controls. Cross-tab updates work within one browser profile and origin. Separate devices, browsers, and site origins each have their own data. Use synthetic data throughout.

Bundled font and library notices are in `public/THIRD-PARTY-NOTICES.txt` and in the static release.
