# codename

A standalone manufacturing purchasing and finance demo. Operations compares material quotes and tracks purchase orders. Finance reviews commitments and can inspect the company’s financial position. An administrator controls each demo user’s permissions.

[Run the demo](#run-the-demo) · [Release profiles and tenancy](docs/architecture.md) · [Agent architecture](#agent-architecture) · [Record IDs](#record-ids) · [Verification](#verification)

## Run the demo

Run commands at the repository root. Use the Node.js LTS version in [`.nvmrc`](.nvmrc) with npm. With nvm, run `nvm install` and `nvm use` here. For Go work, install the toolchain in [go.mod](apps/api/go.mod). Run `npm run setup` in place of `npm ci` to download and verify Go dependencies too. The static demo needs no database, provider keys, Docker or AWS account.

```sh
npm ci
npm run dev
```

Open the local URL Vite prints to see the pre-alpha site. Choose **Sign in** and then **Log in** to open the demo dashboard as Kevin McCarthy. The demo sets the profile in session storage without asking for credentials. Use localhost or HTTPS in a current browser with local storage and Web Locks enabled so changes can be saved.

### Public site and workspace

The public site (`apps/web/index.html`, `apps/web/src/site/`) and workspace (`apps/web/dashboard.html`, `apps/web/src/main.tsx`) have separate entry points in the same Vite build. They share the font and design tokens in `apps/web/src/shell/theme.css`. The workspace runs directly at `./dashboard.html`, and existing links such as `./#orders` redirect to the corresponding workspace route.

The sign-in screen is a demo shortcut in `apps/web/src/demoSession.ts`. For customer deployments, serve the workspace at each customer's own URL, authenticate there and remove the demo entry from the public site. The profile switch gives no security or tenant isolation.

### Product updates and contact forms

Each form runs in demo mode until its endpoint is configured. Demo submissions validate locally, show a confirmation and send or store nothing. Set either variable in `.env.local` or the build environment, then restart Vite or rebuild.

- **Get updates** uses `VITE_UPDATES_ENDPOINT` and sends `{"email":"visitor@example.com"}`.
- **Talk to us** uses `VITE_CONTACT_ENDPOINT` and sends `{"name":"Sam Lee","email":"sam@example.com","companySize":"11–50","jobTitle":"Plant manager"}`.

Only use a public endpoint URL here. Never put secrets in Vite client variables.

`apps/web/src/site/useSubmission.ts` posts JSON without credentials. Accept requests from the public site origin, validate all fields, and return a 2xx response on success. A failed request keeps the form available for retry. Configure consent, retention, deduplication and rate limits before collecting real submissions.

### Build and preview

To test and preview the production build:

```sh
npm test
npm run build
npm run preview
```

Use `npm run check` to lint the app, tests and build tools with the [recommended TypeScript ESLint rules](https://typescript-eslint.io/getting-started/) and [React Hooks checks](https://react.dev/reference/eslint-plugin-react-hooks). It also verifies the design system and runs the TypeScript compiler. Both production and design builds run these checks before bundling. The core test compiler inherits the same strict TypeScript options.

The build writes a self-contained site to `dist/` with relative asset URLs, hash navigation, locally served fonts and six material images. Opening the HTML directly from the file system bypasses the HTTP environment required by the app.

### Preview in VS Code with Live Server

Install the recommended [Tailwind CSS IntelliSense extension](https://tailwindcss.com/docs/editor-setup). VS Code uses its Tailwind CSS language mode for stylesheets under `apps/web/src/`.

Open the repository root (the folder containing `package.json`) in VS Code and install **Live Server** by Ritwick Dey. The workspace serves `/dist/` relative to that folder on macOS, Windows and Linux. A fresh clone includes the directory, so **Go Live** works immediately. It shows a directory listing until you build the app.

Run `npm ci` once, then `npm run build` to compile the React and TypeScript entry points and copy the assets. Click **Go Live** or refresh the preview if it is already open. After source edits, rebuild or use `npm run dev` for automatic updates.

## Five-minute customer walkthrough

1. **Choose the stock.** Open `./dashboard.html` in a fresh tab as Alex Morgan in Operations, or choose **Switch user → Alex Morgan** from the account menu. In **Material sourcing**, select **Compare quotes** on the **Aluminum plate** card. For 1,000 lb, the sample Alro offer costs $2,980 and takes five days. The sample NOX offer costs $3,120 and takes two days. Sort by lead time, filter to three days, or use the star to change a preferred supplier. The quantity control updates totals and checks each supplier’s minimum.
2. **Ask finance.** Choose **Request purchase** for NOX Metals, add a short production note, and submit. Open the new request from **Purchase orders**. **Purchase details** lists its ID followed by the current status. Once issued, the PO number comes first and the request ID remains below the status. The seeded workspace starts with three records, so the first new request is REQ-1044.
3. **Approve in a second tab.** Open the same demo URL in a second tab in the same browser profile. Select the account icon at the bottom of the sidebar, then choose **Switch user → Kyle McCarthy**. On mobile, open navigation first. Select the notification bell and open the request card to go to **Finance → Purchase approvals**. Review the quantity, total and terms, then approve. Declining requires a reason that operations can read. A requester needs another reviewer for their own request.
4. **Issue and receive.** Back in Alex’s tab, the open request updates automatically. Open the decision card in **Notifications** to return to the order. The desktop bell opens a separate panel beside the current view. Press Escape or click the bell again to close it. On mobile, the bell opens the full inbox. Use the inbox icons to show unread items, sort by date, or filter by notification type. **Mark all as read** applies to all operational notifications, including hidden items. Opening a notification marks it read. For temporary banners, only **View** opens the linked record. Closing a banner leaves it unread. Issue the PO, simulate dispatch, and confirm receipt. The order retains its quoted terms, PO number, simulated tracking ID, and dated activity history.
5. **Show the finance view.** As Kyle, open **Finance → Overview**. Inspect working capital, six closed months of revenue, open customer invoices, debt and repayment terms by lender. In the **Financing requests** panel, select **Request financing** to record an internal request. Pending requests reserve some of the facility’s available capacity. Debt and cash balances change only in a future funded-transaction implementation.
6. **Demonstrate access controls.** Switch to **Kevin McCarthy**, select the account icon and open **Settings → Workspace settings → Users**, select the permissions icon for Alex, turn off **Request materials**, and save. Alex can still read purchase details. Submitting new requests and changing supplier preferences become unavailable, including in his open tab. Restore the grant for the next demonstration.

## Dashboard guide

### Settings and shortcuts

The account menu opens **Settings** for every profile. Desktop starts on **Preferences → General**. Mobile starts with the list of settings. Use the back arrow to return one level or the close button to leave Settings. To change profiles, hover over or tap **Switch user** in the account menu. With a keyboard, use the right arrow to enter the user list and the left arrow to return.

**Dashboard shortcuts start unassigned for every profile.** On desktop, open **Settings → Preferences → Key bindings**. Choose an action, then press your combination. You can replace it at any time, press Escape to cancel recording or choose the X to clear it. Notifications and Agent open panes on desktop and full views on mobile. **Open messages** goes to Relay and **Open settings** opens the same view as the account menu.

Command on macOS and Ctrl on Windows or Linux represent the same modifier. A combination saved as `Mod+K` appears as **⌘ K** or **Ctrl+K**. These shortcuts use one ordinary key and fire on keydown. You can also record a single key or hold several keys together, such as **G + N**, and release to save. For these bindings, **Press** waits for release only when the same key starts a longer shortcut. **Release** runs on the first key release. **Hold** runs once after 400 ms and cancels if you release early.

Only the focused dashboard handles global shortcuts. Editing text, composing characters, using a select, or opening a menu or dialog suspends them. A view action needs a visible, enabled control. The editor checks for duplicates and common reserved combinations. Some combinations, including Command + N and Command + M, can be intercepted before the page receives them. Choose a different combination if recording or triggering fails.

The static demo keeps assignments per browser profile and demo user. Connected builds save them to the [workspace service](apps/api/README.md#dashboard-shortcuts) for the signed-in member. Existing compatible assignments carry over in the static demo. Reassign older combinations that used both Control and Command or several ordinary keys with a primary modifier.

In **Settings → Workspace settings → Roles**, choose **Add role** and name it. Select the permissions that admins can enable for individual users with that role. Review and financing requests require finance dashboard access. Workspace admins can also delegate this work temporarily.

### Managing skills

**Settings → Agent → Skills** requires AI features to be on. Permanent admins get access automatically. Other members need an explicit or delegated model permission. **Personal** contains the current profile’s saved instructions. Choose **Add skill**, enter a unique name and instructions, then select **Create**. Open a saved personal skill to edit it. Hover or focus the row to reveal its three-dot menu. On touchscreens the menu button stays visible. **Delete** requires confirmation. **Copy to team** is unavailable in this demo. Use sample instructions only.

Each profile has its own set of personal skill names. Two people can each have a personal skill named **Inventory**. The workspace can also publish one **Inventory** for everyone with Agent access. Names in each set must be unique after Unicode normalization, case conversion and collapsing whitespace. The workspace reserves **Feedback** for the built-in skill.

**Promote to workspace** keeps the original personal skill. A member chooses **Send for review** to send an independent copy to permanent workspace admins. An admin promoting their own skill confirms publication directly, without creating a request or sending a notification. An admin can also use **Add skill** under **Workspace** to create a shared skill from scratch.

Permanent admins receive each request in Relay and see it under **Promotion candidates**. A candidate starts disabled. An admin can edit it and save with **Enable for me** to try the copy in their own chats. Choose **Promote to workspace** and confirm with **Publish** to share the reviewed copy. Choose **Decline** to close the request without publishing. Both decisions are final. A personal skill can be submitted only once, even if its owner later edits or renames it.

**History** shows completed reviews, newest first. Permanent admins see all decisions and who submitted each skill. Other members see only their own submissions. Each row shows **Promoted** or **Declined** and how long ago the decision was made. **Active** means the promoted copy is still in **Workspace**. Declined skills and deleted promotions are **Inactive**. Open a row to read the saved review, including any changes the reviewer made. The history also includes an admin’s direct promotions of personal skills. Skills created from scratch under **Workspace** have no submission.

Open a promoted skill under **Workspace** to read the current instructions. Permanent admins can **Edit** or **Delete** the published copy from its three-dot menu. Deletion requires confirmation. Neither action changes the personal skill or the decision saved in history. If another admin changes the copy, reopen it from **Skills** before editing. These actions only affect the demo in this browser.

### Relay

**Relay** is available to every profile. In the top bar beside **Relay**, choose **New** and find workspace members by name or email. Use the arrow keys and Enter or tap a suggestion to select someone. Remove a person with the × on their name or press Backspace in the empty field to remove the last person selected. With one recipient, choose **Open chat** to open your direct conversation. With two or more recipients, choose **Create group** to start a separate conversation. Pressing Enter in the empty field also confirms your selection. **Mark all as read** clears unread conversations and personal reminders in Relay. Operational notifications stay separate.

Desktop opens with a full-width list, then moves it beside the conversation when you select someone. Opening a conversation keeps Notifications open. The list hides while a conversation and either side pane are open. It returns when both panes close or you go back to the list. Pinned conversations come first, followed by recent activity. Each row previews the latest message or saved draft. The timestamp shows the time today, a short weekday within this local Sunday–Saturday week, or M/D/YY for other dates. On mobile, the list and conversation take turns filling the view. Use the back arrow to return to the list with no conversation selected. Opening a conversation, including through **View** on a banner, marks the whole thread read. Closing a banner leaves it unread. Enter sends a chat message and Shift+Enter adds a line. After a successful send, the cursor leaves the composer and the mobile keyboard can close. Existing `#messages` bookmarks and home preferences still open Relay.

Hover over a conversation and choose the caret, press and hold on touch, or press Shift+F10 with the conversation focused. **Mark as unread** adds a personal reminder until you reopen the chat or mark it read. **Pin** places the conversation above unpinned rows. **Mute** silences Relay banners while keeping the unread count visible. **Delete** asks before clearing your Relay view through the latest message and removing the saved chat draft on this device. Other participants keep their history. New arrivals bring the conversation back. A workspace chat’s underlying history still exists, including for future members added to the chat.

Connected workspace conversations sync these choices across your signed-in sessions. Demo choices are local to your profile in this browser.

**Search thread** finds each occurrence in the conversation, including collapsed replies. It starts at the newest match. Use the up and down buttons, arrow keys, Shift+Enter or Enter to cycle through matches. Moving focus outside the search controls, pressing Escape or choosing Close search hides the field without moving your reading position. Reopen search to resume the query and match for that conversation. Queries stay in memory while Relay is open.

Direct messages always stay between two people. A new group starts with its own history and never includes earlier direct messages or files. Every group header shows three overlapping avatars followed by a **+**. Hover, tap or use the keyboard to open the full member list. Choose **Add user** to share the group history, replies and attachments with another workspace member. Use **Conversation options** beside search to **Edit name** for everyone.

Groups always have at least three members. With four or more, you can choose **Leave group** from the conversation list or **Leave conversation** under **Conversation options** in the header. Any member can also choose **Remove** beside another person in the member list. After leaving or being removed, you can still read and search earlier messages and download the files available when you left. You stop receiving updates and notifications. Only a current member can add you back. Rejoining restores the group’s current history.

The static demo stores chat in this browser profile. To exchange messages between sessions, follow the [local Relay service guide](apps/api/README.md#relay-chat). The connected client uses the server for chat, attachments, edits, deletions, read receipts and reactions. A connection failure keeps the unsent draft in place.

In chat, choose **Attach files** (the paperclip), paste an image or drop files into a desktop conversation. Open a thumbnail to preview an image. Remove files with × before sending. The demo accepts up to eight files totaling 20 MiB per chat message. The static demo keeps attachments in this browser profile’s IndexedDB. The optional Relay server stores them with the conversation and checks membership and participation before each download. Use sample data only.

The main Relay chat composer restores unsent text and attachments when you switch conversations or refresh. In the conversation list, a red **Draft** label and a single line of unsent text replace the last message until you send or clear the draft. File-only drafts show an attachment count. Thread replies do not replace this preview. Drafts are local to this browser and separate for each workspace, user and contact. Sending successfully or clearing the composer removes its saved draft. Leaving a reply or selecting another message discards its unsent text and attachments. Use sample data on shared devices because anyone with access to the browser profile can inspect its storage.

Group creation and member additions appear as centered gray notices without avatars, presence dots or message actions. When someone joins, leaves or is removed from an existing group, nobody receives an alert or an extra unread count.

Skill events appear as messages from **Codename**. The submitter and reviewer see the request and any promotion in their direct conversation. Only the recipient of each message gets an unread alert. A decline goes to the submitter. Hover over a skill, focus it with the keyboard or press and hold on touch to preview its instructions.

For the submitter, the request and decline links open their personal skill. For the reviewer, the request opens the candidate, the published skill or the saved decision. Both people can open the published skill from either name in a promotion message. If the workspace copy is later deleted, those links open the read-only history. Links to deleted personal skills or skills the viewer can no longer access stay readable but disabled.

A **conversation** contains all the threads in a direct message or group chat. Each standalone post is a **parent message**. The parent and its **threaded replies** form one **thread**. Only the parent accepts replies. Everyone who responds joins that same thread.

Select a parent message to reply from the bottom of the conversation. The reply bar shows the parent author’s name. After sending, the parent stays selected so you can add another reply. Select the parent again or choose **Cancel reply** to restore the conversation draft and its attachments. On mobile this dismisses the keyboard. On desktop the draft regains focus. The reply summary counts every reply and shows the time of the latest one. The caret turns down when the replies are open. Select the count to expand replies on desktop or open the thread on mobile. The mobile back arrow also returns to the original draft.

On phones, short Agent conversations, Relay messages and replies sit just above the composer. New messages move the history up when you’re at the bottom. Scrolling back lets you keep reading older messages. Desktop retains its top-aligned conversation layout.

Relay restores each user’s expanded reply thread and reading position when they switch contacts or reload the page. The browser saves those positions separately by workspace, account and conversation. Thread search and notification links take you straight to the matching message. When new messages arrive below the visible conversation, use **Jump to latest message** to catch up. The button stays hidden whenever any new message is even partially visible.

Each day starts with a centered gray date. When the date pins to the top of the conversation, a translucent pill fades in behind it and the text changes to black in light mode or white in dark mode. The entire label fades out at the last message of the day. Scrolling back to its starting position leaves the gray text visible. Messages remain visible and selectable around the dates. Each label reads **Today**, **Yesterday**, the month and day, or the month, day and year for previous years. Labels update at local midnight. Top-level messages show the local time. Select a message to reveal the date before its time. Deselect it to hide the date. Selected messages and replies always show **Today at 2:40 PM**, **Yesterday at 2:40 PM** or **12/03/25, 2:40 PM**, even when the day is pinned. Replies have no separate centered date. Collapsed summaries show **Last reply** before that date and time. In the conversation list, hover or focus a row, or open its actions on mobile, to see only the time for today, **Yesterday** for the previous day or **MM/DD/YY** for older messages.

Hover over a parent message, focus its controls with the keyboard or press and hold on a touchscreen to reveal **Add reaction** and **Reply**. Threaded replies also support reactions. On touchscreens their controls are always visible. Your own parent messages and replies have a three-dot **Message actions** menu. Choose **Edit message** to change the text or **Delete message** to confirm removal. Deleted messages with replies or reactions remain visible as **Message deleted**. You can see who reacted, and the existing reactions are read-only.

On an active message with reactions, a second emoji button stays at the end of the row. Counts appear on the message. The picker highlights your selections. Pick several emoji without closing the picker. New reactions appear on the right. Higher counts move to the left, with ties in the order the emoji were first added. Hover over a reaction or press and hold it to see who reacted without changing the count. Select your reaction again in the picker or below the message to remove it. Reactions leave unread counts and conversation ordering unchanged.

Chat supports the emoji picker and colon suggestions. In a draft, choosing an emoji inserts it at the cursor and closes the picker. Your chosen skin tone is saved per profile on this browser. Use the arrow keys and Tab to insert a suggestion. Try `:wave::skin-tone-3:`. Turn off **Automatically convert emoji names** in **Settings → Preferences → General** to leave completed names as text while keeping manual selection. The picker uses the [iamcal catalog](https://github.com/iamcal/emoji-data). Glyphs use Apple Color Emoji where available and locally hosted [Noto Color Emoji](https://github.com/googlefonts/noto-emoji) elsewhere.

**Demo presence** respects the user’s clock state even with no open tabs. Set `clockedIn: true` in a user fixture to show a green indicator everywhere. Set `clockedIn: false` for red on that user’s own account and gray for everyone else. With this field omitted, open dashboard sessions in the same browser profile provide a temporary fallback. Presence has no effect on permissions or working hours.

### Agent composer and model settings

To enable Agent and try a skill, follow the [demo walkthrough](#try-agent-in-the-demo). In **Settings → Agent → Skills**, **Workspace** appears below **Personal**. Everyone with Agent access can open a workspace skill to read its description. The built-in **Feedback** skill is always available and cannot be edited or removed, even by admins. Its description is “Share feedback with the codename team.” Selecting it inserts a skill into the draft. No feedback leaves the browser.

Type `/` at the start of a message or after a space in the Agent view or desktop pane. The menu shows personal and workspace skills with a combined count. Search by name or initials and use ↑ or ↓ to move between matches. Exact names and prefixes rank first. Search also accepts skipped letters and common typos. On desktop, the menu previews the highlighted skill. Tab, a click or a tap inserts it at the slash and adds a space. Backspace immediately after that space removes both the skill and the space in one step. Undo restores both. The editor keeps up to 50 undo steps in memory for the open draft. Typing groups into runs, and each skill edit or text paste is a separate step. Switching chats, changing the available skills or disabling the editor clears this history. Escape closes the menu and keeps a matching search. Hover over an inserted skill on desktop or tap it on mobile to see its details. Tap outside to dismiss them. When visible, **Go to skills** follows the last result in the arrow-key sequence. Tab or Enter on that row opens Settings. The row disappears when the first two letters match the start of a result. With no matches, Tab, Escape and **Dismiss** remove only the slash and search text. The demo does not execute instructions.

**Settings → Agent → Workspace model** is available to permanent workspace admins. The static demo accepts only `demo-key`. Never enter real credentials into the demo. It uses sample data, stores only the configuration and never calls a provider. See [server setup](apps/api/README.md#workspace-models) for the authenticated PostgreSQL version.

1. In **Configuration**, turn on **AI features**. Expand OpenAI or Anthropic, enter the sample key and select **Save**. Configure either provider or both. Choose models in each card. Pause a provider with its switch or remove its key with confirmation. Turning AI features off keeps the saved configuration.
2. In **Allowances**, set a monthly workspace cap and a default per user. Both providers share the same limits. The starting values are $0 for the workspace and $15 per user. Spending stays blocked until a positive workspace cap is saved. Each new member inherits the current default. An override replaces it. A top-up only applies this UTC month. **Reset** clears that person's override and top-up while preserving recorded usage and their pause setting.
3. In **Access**, restrict individual models to roles and choose the available reasoning effort levels. Workspace model permission and role restrictions both apply. The [server checks](#authentication-and-permissions) for capabilities and business data are separate.

The pill beside Send shows the current Agent model and, for workspace models, its effort level. Open the pill to see the models available to that user. A checkmark identifies the current model. Use the Reasoning effort slider to choose from the levels enabled by the workspace admin. A single enabled level stays fixed. The default is Medium when enabled, otherwise the first enabled level. In the static demo, the Agent page and desktop pane share model and effort preferences saved per profile. With hosted model settings, each composer keeps its current selection in memory. If the selected model is unavailable, the picker defaults to codename when permitted or to the first available workspace model. With no available model, the input and picker are disabled. The demo never saves provider credentials.

Drafts stay in memory for the current view and are separate for each chat and the desktop pane. Switching models preserves the draft, inline skills and local attachments. The editor derives its empty state from the live draft, including when Settings or a preview closes and when an edit is undone. Select **Attach files** (the paperclip) to choose files or paste files and screenshots directly into the chat input. On desktop, you can also drop files into the Agent page or side pane. Select an image thumbnail to open its preview. Close the preview with Escape, the close button or the backdrop. Use the × at the top right of an attachment to remove it. Files the browser cannot display keep their filenames. Files stay on the device. On desktop, Tab inserts the selected skill and keeps the caret in the draft. Subsequent presses move to Attach files, the model selector and, when enabled, Send. Send stays unavailable until Agent inference is connected. On desktop, **Settings → Preferences → Key bindings → Agent chat** lists the fixed chat shortcuts. Shift + Enter adds a line.

Open the caret on the active chat to return to saved conversations. Search titles and messages using the same fuzzy matching as Skills. Today and Previous show the time since the last message in minutes, then hours up to one week. Skills show the time since creation or a review decision. They switch from hours to whole days at 24 hours. Both switch to weeks at seven days, then count completed calendar months and years. Older entries without dates show that the time is unavailable. Choose **+ New chat** to return to the blank draft while keeping the other tabs open. The draft tab only appears while selected. Hover an inactive chat to reveal its close button. On touchscreens the close button stays visible on inactive chats. Closing a tab keeps the conversation in history. The browser stores the text, tag names and attached filenames without copying the skill instructions or file contents. No provider is called, and usage stays at zero. Use sample data only.

**Settings → Agent → Usage** appears for permanent admins with usage access once there is a configured provider or recorded usage. It shows the current UTC month’s spend, reservations, requests and tokens by user and by model. The hosted view reads the ledger when opened, on refresh and every 15 seconds while visible. Removing a key or deactivating a member preserves that month's charges. Demo totals remain zero.

- **Model access → codename model** makes the built-in option available in Agent. Assign it explicitly to employees who need it. Private Codename inference is [planned](#codename-and-provider-models).
- **Model access → Workspace model** lets a person choose models enabled by their workspace. The original non-admin demo profiles start with this off. Adding a provider leaves existing grants unchanged.
- **Agent capabilities → Draft modules** reserves permission to design read-only module previews with an allowed model. Permanent admins have this permission by default. Grant it explicitly to others in Users or Delegate. A role defines eligibility.

The **AI features** switch starts off for everyone. When a permanent admin turns it on, admins can open Agent immediately. Employees need a saved or temporary model permission. Turning it off suspends Agent and keeps explicit assignments for the next time it is enabled. Older demo profiles with automatically selected models need fresh grants where the previous defaults cannot be distinguished from manual choices. Drafting alone does not provide access. A model grants no business access, provider administration or publishing rights. The demo keeps saved chats scoped to the profile and model permission. Older chats use the codename permission. The [server contracts and tests](docs/agent-architecture.md) cover future previews. The demo makes no inference requests.

### Delegation and workspace members

In **Settings → Account → Delegate**, select one non-admin user, set a duration in minutes, hours or days, and choose temporary permissions under **Read access** and **Write access**. Saved access is checked and locked. Additional permissions start off and can extend beyond the assigned role. Review and financing requests require saved or temporary finance dashboard access. Review the list and confirm to start immediately. One delegation can be active per workspace.

For example, enable **View finance dashboard** alone to let Alex read financial data without approving purchases or managing users. Switch to Alex and open **Settings → Account → Profile** to see the temporary permissions, granting admin and local expiration time. **Manage user access** grants access to Workspace settings. Delegates cannot delegate, manage administrators, or change their own account or role definition.

The **Delegated access** reminder appears on **Profile** and only in views where temporary permissions add access. **Request materials** covers Material sourcing and Supplier directory, **Manage fulfillment** covers Purchase orders, and **Review purchases** covers Purchase approvals. **Finance → Overview** reflects finance dashboard and financing request access. **Manage user access** covers Users and Roles, including their detail views. General and Appearance remain unchanged.

Select **Edit delegation** to change an active grant in place. The recipient stays fixed. Duration is measured from the original start, so a permission-only change preserves the deadline. Check the proposed end time and permissions, select **Save changes**, then confirm. The recipient gets a notification and open tabs update automatically. Cancel discards the draft. If another admin updates the delegation, reopen the editor to work from the latest version.

A Workspace admin can select **End delegation** to revoke access early. Expiration and revocation leave the user's saved role and grants intact. Changes they made to other users or roles persist. The demo checks the browser clock at each protected command and refreshes open views at the deadline. Local storage, the device clock and the demo profile switcher are under user control. Production enforcement requires authenticated server-side checks and a trusted clock.

Use the permissions icon next to Operations, Finance or any custom role to rename it or change its available permissions. Saving revokes any grants the role no longer allows. Newly available permissions start off for existing users. Select the user count beneath a role to see its current members. Choose **Back to Roles** to return to the role list. The trash icon opens a confirmation for Operations, Finance and custom roles. Workspace admin is the only role you cannot edit or remove. If the role has members, choose **View users** in the confirmation to open its member list. Reassign each person through their permissions, then choose **Back to Roles**. Once the count reaches zero, you can confirm removal. If Operations has been removed, select a role explicitly when adding a user.

In **Settings → Workspace settings → Users**, choose **Add user** and enter a sample full name and email address. New Operations and Finance users start with eligible business permissions. Model access and Draft modules start off for employees, even with providers configured. Custom roles start with switches off. To change the role of an existing non-admin, open their permissions, choose a role, review the switches and select **Save permissions**. Changing roles keeps only existing grants the new role allows. Workspace admins have fixed full access. Choose **Back to Users** to discard the form or **Add user** to save. The profile appears under **Switch user** in the account menu. No invitation is sent. Use synthetic names and addresses only because local demo storage retains the profile for past activity even after removal.

You can remove a user from the workspace only in **Settings → Workspace settings → Users**. Select the red trash icon to open the confirmation. Removing a demo user revokes access across tabs on this browser origin and preserves their activity history. Admins cannot remove their own accounts. Resetting the demo data as described below restores the original users as well as the original orders.

Open **Settings → Profile** and select the upload icon on your avatar to choose a JPG, PNG or WebP up to 5 MB. Hover or focus the photo to show the icon on desktop. Enter a ten-digit U.S. phone number or leave the field empty. The form groups the digits as you type and checks the area code and exchange. Select **Save changes** to store the number and a cropped thumbnail locally in this browser. Anyone using the demo can switch profiles and see these values. **Security & access** shows fictional sessions and a passkey preview. Its controls are disabled.

### Demo storage

New demos start with empty chat history and notifications. Browsers upgrade saved demos to version 5 automatically. The upgrade keeps prior declines from version 3 onward and reconstructs promotions from published copies and saved Relay decisions. Older demos may only have the most recent workspace instructions. If a promotion survives only as a message, its history shows the decision with instructions marked unavailable. Personal edits never fill gaps in history.

Earlier upgrades clear version 1 chat history and notifications and remove discarded version 2 reviews and their notices. If two saved names conflict in one set, the later entry gains a numeric suffix such as **(2)**. Both records keep their instructions. Old links with only a label are bound once when a submission can be identified unambiguously.

To rearrange the workspace sidebar, hold and drag a module heading or a tab within its module. You can also focus a heading or tab and press Alt + ↑ or Alt + ↓. Press any key during a drag to cancel. The compact sidebar follows the same order. Each profile keeps its own order, including the positions of modules hidden by a temporary change in access.

Each tab keeps its selected user in session storage. Orders, permissions and preferences use local storage for the browser origin. For a fresh demonstration, open a private browsing session. To reset saved records, close other demo tabs, remove the local-storage entry identified by [`STORAGE_KEY`](apps/web/src/core/repository.ts), and reload. Removing the session-storage entry identified by [`userKey`](apps/web/src/shell/App.tsx) restores Alex Morgan as the default profile.

## Data and assumptions

- The demo covers one fictional U.S. company, three fixed user profiles, six materials, four real supplier names and fifteen synthetic offers. Supplier offices and company names provide regional context. Official sources are [NOX Metals in Ferndale](https://noxmetals.com/about), [Alro Steel in Jackson](https://www.alro.com/locations/location.aspx?loc=KI), [Ryerson in Chicago](https://www.ryerson.com/locations/united-states/illinois/chicago-ryerson-global-headquarters), and [O’Neal Steel near Pittsburgh](https://www.onealsteel.com/locations/pittsburgh-pa/).
- All material offers, supplier preferences, minimums, lead times, payment terms and inventory associations are sample data. They imply no supplier endorsement or live availability. The catalog images are generated illustrations of stock forms.
- All purchases use whole pounds and USD. Unit prices and balances use integer cents. A quote’s unit price is flat above its stated minimum. The displayed material total excludes freight and tax. One request creates one PO for one supplier and one material.
- Operations sees supplier prices and purchase totals for sourcing. Company revenue, liquidity, lender information and customer receivables belong to the finance view. Decision notes and order activity are shared with operations.
- The balance sheet is a fixed illustrative snapshot dated December 9, 2026. Working capital is $638,500 in current assets less $371,000 in current liabilities, or $267,500. Reported revenue covers June through November 2026. Outstanding receivables total $85,000 and lender balances total $271,000. Purchasing decisions do not post accounting entries. New order activity uses the browser clock.

## Architecture

Codename uses one repository, a React web app and one Go module. The Go host composes features in process. GitHub Pages still serves the static demo. Only the local Relay harness currently starts an API listener. The [architecture and onboarding guide](docs/architecture.md) describes tenant isolation, SpiceDB, AWS cost controls and the production work that remains.

| From the repository root | Result |
| --- | --- |
| `npm run build` | Full web demo in `dist/`, including both entry points |
| `npm run build:mvp` | Check the Go package set and build the web demo without Agent |
| `npm run build:profile -- --omit relay,orgChart` | Exclude chat and the chart while retaining the other People tabs |
| `npm run test:profile -- --profile mvp` | Run Go tests with that selection |
| `npm run test:profiles` | Verify module boundaries, grants, stored history and compiled routes |

Change [the release profiles](config/profiles.ts) to make a selection repeatable. The full build restores all modules. Every web build replaces the previous `dist/` output. Install Chromium once with `npx playwright install chromium` before running the profile checks.

| Area | Responsibility |
| --- | --- |
| `apps/web/src/core/types.ts` | Typed order, quote, permission, notification and financing records. Defines the command union and repository interface. |
| `apps/web/src/core/catalog.ts`, `seed.ts`, `finance.ts` | Material and supplier fixtures, initial order history, and permission-checked financial reporting. |
| `apps/web/src/core/access.ts`, `workflow.ts` | Per-user grants bounded by role, allowed state transitions, validation, notifications and financing limits. The pure command handler produces a new snapshot. |
| `apps/web/src/core/skills.ts`, `skillStorage.ts` | Resolve access to skills by ID and store identical instruction text once per saved snapshot. |
| `apps/web/src/core/agent.ts` | Validates catalog choices, model access rules and monthly allowances for the demo. |
| `apps/web/src/modules/agent/modelAdmin.ts`, `apps/web/src/modules/agent/modelMenu.ts` | Keep admin settings separate from the current member’s list of available models. |
| `apps/web/src/core/messages.ts`, `apps/web/src/modules/relay/Messenger.tsx` | Group received events and sent chat by conversation. Search messages and replies within the open conversation. |
| `apps/api/internal/models/` | [API-key configuration, encrypted storage, usage ledger and provider adapters](apps/api/README.md#workspace-models) for an authenticated Go host. |
| `apps/web/src/core/repository.ts` | Replaceable persistence port. A browser Web Lock serializes the complete read–validate–write transaction, including conflicting decisions from different tabs. Storage events deliver committed changes to other tabs. |
| `apps/web/src/modules/procurement/` | Material search, quotes, purchase requests, order details, tracking and history. |
| `apps/web/src/management/` | Workspace administration, roles, permissions and delegations. |
| `apps/web/src/modules/` | Agent, Finance, People, Procurement and Relay views and their feature entry points. |
| `apps/web/src/shell/` | Navigation, demo user selection, user-scoped inbox, and walkthrough. `modules.ts` defines each navigation entry and required permission. |
| `apps/web/src/design/`, `apps/web/design-system/` | Shared accessible React UI, tokens, developer preview and the read-only Agent module contract. |
| `apps/api/internal/workspace/`, `apps/api/internal/agent/` | Shared identity and [Agent contracts](docs/agent-architecture.md) with isolated test fixtures. No hosted service or inference endpoint is enabled. |
| `apps/api/internal/composition/` | Go policy and projection checks for proposed modules. The host must supply authentication, live permission checks and scoped data adapters. |
| `tests/` | Domain and repository tests plus browser scenarios for the compiled site. |

Order states follow `pending → approved → issued → shipped → received`, with `pending → declined` as the alternate terminal path. The app records the quote terms on submission. The PO number appears after issuance. Workflow changes and notifications persist in the same write.

**People.** Workspace admins start with all five view permissions and can edit the org chart. In **Roles**, enable each available view under **People**, then grant it to individual members in **Users** or temporarily through **Delegate**. **Employees** searches their names, roles and available email addresses. **Time tracking** shows explicit clock status only. Opening a dashboard session never creates a time record. **Onboarding** and **Hiring** have no records in the demo.

**Org chart.** New charts start empty. Under **People**, grant **View org chart** before **Edit org chart**. On desktop, search by name or role and press Tab or Enter to queue the highlighted person. Drag a pill onto the grid or activate it to place it automatically. Select two people to connect them. The higher person becomes the manager regardless of selection order. Select the pair again to disconnect them. Moving someone preserves their existing reporting lines. Arrow keys move a focused pill. Backspace removes the selected person from the chart without changing workspace membership.

Drag the canvas to pan. On desktop, scroll over the chart to zoom around the pointer or use the plus and minus keys. Zoom ranges from 25% to 250%, with a lower minimum for large charts. Mobile is read-only and supports pinch zoom. Viewers can use **Find on chart** to center a placed person. The chart opens at **Fit to screen**, framing everyone placed and excluding queued people. The demo saves member IDs, positions and manager IDs in the shared local workspace. Queued people, pan and zoom stay local to the open view.

The [demo reader](apps/web/src/core/people.ts) and [Go host contract](apps/api/internal/people/read.go) use one grant per view, named `people.<path>.read` for `org-chart`, `onboarding`, `hiring`, `time-tracking` and `employees`. The host supplies current grants for every viewer, including admins, and scopes directory reads to the verified workspace, viewer and requested fields. The server checks access again before returning directory results. The static demo checks `people.org-chart.edit` on every chart change. It uses local sample profiles and mounts no People endpoint.

**Backend path.** The [MVP readiness review](docs/implementation-readiness.md) describes what works locally, the production blockers and the next integration milestones. The [server guide](apps/api/README.md) covers the existing Go services. The [Agent implementation guide](docs/agent-architecture.md) describes the shared model gateway, workspace checks and offline supplier tests.

## Agent architecture

Codename has **one Agent with a choice of models**. In the hosted design, the model generates text or proposes a layout. Codename checks permissions, reads authorized records, calculates totals and validates what the dashboard can display. Selecting another model leaves those permissions unchanged.

**Today the dashboard is a drafting environment.** The [Agent composer](apps/web/src/modules/agent/AgentComposer.tsx) supports model selection, inline skills, local attachments and saved conversation history. **Send is disabled**, including when the dashboard uses the optional model service.

### Try Agent in the demo

1. As Kevin McCarthy, open **Settings → Agent → Workspace model → Configuration** and turn on **AI features**. Open Agent, type `/Feedback` and select the skill. Hover over the tag or tap it to inspect its instructions. This works without a provider key.
2. To try a provider, save `demo-key` under OpenAI or Anthropic and enable a model. In **Access**, keep **All eligible roles** selected or include **Operations**. In **Settings → Workspace settings → Users**, grant Alex Morgan **Workspace model**.
3. Switch to Alex and open the model picker in Agent. Create a personal skill under **Settings → Agent → Skills** and choose **Promote to workspace → Send for review**. Switch back to Kevin to review the submission in Relay. **Send for review** works locally even while Agent message sending is disabled.

See [managing skills](#managing-skills) and [the composer and model settings](#agent-composer-and-model-settings) for the detailed controls. Use only sample data and `demo-key` in the static demo.

### Dashboard skills and server capabilities

A **dashboard skill** is a named set of instructions. A personal skill belongs to its creator. [Submitting it](apps/web/src/core/agentCommands.ts) gives permanent admins an independent snapshot. An admin can try that candidate in their own drafts, publish it to everyone with Agent access or decline it into a read-only archive. [Skill lookup](apps/web/src/core/skills.ts) checks the viewer and the [stored IDs](#skill-identity) when opening a Relay link.

A **server skill** is a versioned operation registered in [Go policy](apps/api/internal/agent/policy.go). The two operations below are reserved for the server. The dashboard’s slash menu only inserts saved instructions. Creating a dashboard skill with the same name cannot register a tool, grant data access or invoke either operation.

| Operation | What it can return | Implementation status |
| --- | --- | --- |
| `/codename-docs` | A plain-text answer to a question such as “How do I submit a purchase request?” using only help articles the member can read. | The optional [model service](apps/api/internal/models/http.go) implements `POST /api/agent/models/explain`. It requires an authenticated host, policy, registry, documentation source and provider transport. |
| `/codename` | A temporary supplier report with spend, lead time, on-time delivery and a performance table. | The [preview contract](apps/api/internal/agent/contracts.go) is [tested with fixtures](apps/api/internal/agent/report_test.go). The dashboard has no live report endpoint. |

### Codename and provider models

| Question | Codename model | Workspace provider models |
| --- | --- | --- |
| Where would a request go? | Codename plans to run private inference on AWS. The dashboard currently offers the model choice only. | The [Go adapters](apps/api/internal/models/provider.go) support metered text help through OpenAI and Anthropic. Each workspace can supply one OpenAI project key and one Anthropic workspace key. |
| Who controls access? | The workspace grants `models.codename.use`. | The workspace grants `models.workspace.use` and restricts enabled models by role. Both providers share the workspace budget and per-member allowances. |
| What is planned? | Product help and validated read-only module previews. | The same operations where the approved model supports them and the workspace permits sharing the prompt with that provider. |

The **skill** selects the operation. The **model alias** selects an approved provider and model revision. If a call fails, the service returns an error without switching providers. Neither route can publish a generated module, run a workflow or approve an order.

### Authentication and permissions

The [demo sign-in](apps/web/src/demoSession.ts) selects a profile in session storage. All profiles share the browser’s local data. Anyone with access to that browser can switch profiles. Use the demo to exercise visibility and permissions with fictional data.

The [host](docs/implementation-readiness.md) must authenticate the member, validate the session cookie and protect changes against cross-site requests. [`workspace.Resolve`](apps/api/internal/workspace/access.go) checks that the registered HTTPS origin, unexpired login and active membership agree on the workspace and user. The host supplies the member’s identity. An API key authenticates Codename to a provider. Provision employees in the workspace and assign their grants there. They need no provider account or invitation.

Each request needs the selected model grant and the permissions for that operation. For example, a member with **Workspace model** and **Draft modules** still needs access to the underlying supplier data. Administration is a separate permission.

| Decision | Required checks |
| --- | --- |
| Open Agent and Skills | **AI features** must be on. Permanent admins can open Agent immediately. Other demo profiles need a saved or temporarily delegated model grant. [Role eligibility and grants](apps/web/src/core/access.ts) determine saved access. |
| Use a model | Check the workspace entitlement, selected model grant, enabled route, prompt-sharing policy and limits in [Agent policy](apps/api/internal/agent/policy.go). Opening Agent alone does not authorize a call. |
| Answer a help question | Require `agent.docs` and retrieve only permitted articles. |
| Draft the supplier report | Require `agent.modules.draft`, `agent.data.read`, `suppliers.read` and `procurement.analytics.read`. Enforce row and field access before calculating totals. |
| Change provider settings or view spend | Require permanent admin status plus `models.manage` for configuration or `models.usage.read` for usage. |

### How a hosted request works

1. **Authorize.** The [request parser](apps/api/internal/agent/request.go) accepts only `requestId`, `skill`, `model` and `prompt`. The server resolves the member, grants, model destination and credentials. For product help, it retrieves only articles the member may read.
2. **Reserve.** The [PostgreSQL ledger](apps/api/internal/models/ledger.go) reserves the maximum cost against both monthly caps in one transaction. Insufficient allowance returns HTTP 429 before any provider call.
3. **Call the provider.** The help adapter sends the current prompt, server instructions and permitted articles. It excludes prior chats, attachments and business records.
4. **Settle and recheck.** The service charges actual token usage and releases unused funds. Uncertain charges stay reserved for reconciliation. The service rechecks the session and permissions before returning the answer.

For a future supplier report, the model would receive approved source definitions. Codename would [validate the proposed layout](apps/api/internal/composition/guard.go) before reading authorized records and computing values on the server. The model would never receive the underlying rows.

The default build mounts no model service. To connect [settings and model availability](apps/web/src/modules/agent/modelClient.ts), [bind the Go service to an authenticated host](apps/api/README.md#install-and-bind-the-service) and build with `VITE_WORKSPACE_MODELS=server`. The [server store](apps/api/internal/models/store.go) encrypts each API key for its workspace and provider. The dashboard never receives stored keys. Keep secrets out of Vite variables. Follow the [Agent release checks](docs/agent-architecture.md#acceptance-checks-and-next-steps) before enabling live inference or using customer data.

## Record IDs

**Use UUIDv7 for new resource IDs.** The [browser generator](apps/web/src/core/ids.ts) and [Go generator](apps/api/internal/resourceid/id.go) use the same standard. Existing records and external provider identifiers retain their original values. Across the project, treat an ID as an opaque string wherever possible. That means preserving the entire value and comparing it for equality, even if it contains only digits.

In TypeScript, use `id` for the record’s own key and give references specific names such as `userId`, `sourceId` and `replyTo`. The Go code uses `UserID` and PostgreSQL uses `user_id`. Keep links independent of editable names and email addresses.

### Which IDs the project uses

| Record | Current implementation |
| --- | --- |
| Users and roles | [New demo users and delegations](apps/web/src/core/workflow.ts) receive UUIDv7 IDs. [Seed users](apps/web/src/core/access.ts) have fixed IDs `ops`, `finance` and `admin`. Alex keeps `ops` if his role changes. Built-in roles have fixed keys. Custom roles use `custom-<uuid>`. |
| Hosted members and model requests | [PostgreSQL](apps/api/internal/models/schema.sql) identifies a member by `(workspace_id, user_id)`. The same user ID may occur in two workspaces. The ledger adds `request_id` to that pair. Reusing the same request ID for that member prevents a second dispatch. |
| Skills | New personal skills, submissions and directly created workspace skills receive UUIDv7 IDs. Built-in Feedback has the fixed ID `workspace:feedback`. |
| Relay and notifications | New local notices and chat messages use `notice-<uuid>`. Local groups use `group:<uuid>`. [Connected Relay](apps/api/internal/relay/store.go) wraps new UUIDv7 IDs in the existing shard routing format and accepts legacy links. Only the routing code needs to interpret that format. |
| Materials, suppliers and quotes | [Catalog fixtures](apps/web/src/core/catalog.ts) use fixed keys such as `al-plate` and `nox`. A quote combines them as `al-plate-nox` and carries both references explicitly. |
| Purchase and financing records | [Procurement](apps/web/src/core/procurementCommands.ts) and [Finance](apps/web/src/core/financeCommands.ts) assign UUIDv7 IDs. Lists, search and notifications display a separate request number such as `REQ-1044` or `FIN-201`. Issuing an order adds `PO-1044`. Links use the original ID. Older demo records keep their existing identifiers. |

For provider attribution, the [Go adapters](apps/api/internal/models/provider.go) hash the workspace ID and user ID together. They send the same opaque value in OpenAI’s `safety_identifier` or Anthropic’s `metadata.user_id`. Neither field contains the member’s raw name or email address.

### Skill identity

Alex submits a personal skill named **Inventory**. Kevin can promote it as **Stock check** or decline it. **A** and **B** represent different UUIDs.

| Record or link | ID used |
| --- | --- |
| Alex’s personal skill and the links in his suggestion and decline notice | **A**, the personal skill ID |
| Kevin’s review candidate | **B**, a fresh submission ID with `sourceId` set to **A** |
| Kevin’s original Relay link after a decision | **B** in Workspace while published, otherwise in history |
| Both name pills in Alex’s and Kevin’s promotion message | **B** in Workspace while published, otherwise in history |
| Read-only decision in Skills → History | **B** with the outcome and instructions saved at review time |

Settings, Relay and the composer [look up the ID](apps/web/src/core/skills.ts) among skills available to the viewer. Reusing a name never redirects an existing link. The submission’s `sourceId` prevents a second submission of the same personal skill after a decision. [Snapshot storage](apps/web/src/core/skillStorage.ts) saves identical instructions once. Its `textIndex` is a position inside one saved document. Never use it for links. Editing or deleting the original leaves the submitted instructions intact.

### Why use opaque IDs instead of ordered integers?

- **Independent creation.** [UUIDv7 identifiers](https://www.rfc-editor.org/rfc/rfc9562.html#section-5.7) let different clients create records without allocating the next value from a shared counter. Their time prefix can improve database index locality and can reveal the approximate creation time. Never use them as secrets or read a timestamp from an ID in application logic. [Authorization still applies to every object](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html).
- **Safe exchange.** Preserve IDs as strings in JSON and URLs. Converting a large numeric ID to a JavaScript `Number` can lose precision above [`Number.MAX_SAFE_INTEGER`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/MAX_SAFE_INTEGER).
- **Explicit ordering.** Following [Shopify’s ID guidance](https://shopify.dev/changelog/posts/shopify-ids-are-opaque-strings-and-will-no-longer-imply-order), never infer recency from the highest ID. [Relay](apps/web/src/core/messages.ts) sorts messages by `createdAt` and uses `sequence` to break ties. Use a revision to reject stale edits and a cursor to resume synchronization.

Ordered integers remain useful for internal counters, revisions and sequences where compact keys matter. A PostgreSQL [`bigint`](https://www.postgresql.org/docs/current/datatype-numeric.html) takes 8 bytes and a native [UUID](https://www.postgresql.org/docs/current/datatype-uuid.html) takes 16. Choose the key for its purpose and keep the public reference stable.

## Design system

The public pages and dashboard share [foundations](apps/web/design-system/foundations.tokens.json), a [paired palette](apps/web/design-system/palette.tokens.json) and [theme rules](apps/web/src/shell/theme.css). The [design system guide](apps/web/design-system/README.md) maps the token sources, shared components, workflow patterns and Agent contract. Use the public exports in [apps/web/src/design](apps/web/src/design/index.ts) for a new module.

Run `npm run design:preview` to open the local catalog and read-only module examples at [the component preview](http://127.0.0.1:4194/design-system/). Select **Component library** for live controls. Change the theme, density or pane width to review a design. The demo site build excludes this editor.

After changing the token files or registry, run `npm run design:tokens`. Check in the source and generated files together. `npm run build` verifies generated output, contrast and CSS usage before compiling. Preserve the role names when adjusting type or spacing across the product.

Vite compiles Tailwind CSS v4 at build time through `@tailwindcss/vite`. The entry point is `apps/web/src/styles.css`. It imports the domain component layers. [Shared utilities](apps/web/src/design/utilities.css) map CSS variables from `apps/web/src/shell/theme.css` into semantic utilities. For example, `bg-surface text-ink p-panel-inset` uses the active theme and responsive spacing. Use utilities directly for simple layouts and `@apply` for shared component styles. Standalone stylesheets use [`@reference`](https://tailwindcss.com/docs/functions-and-directives#reference-directive) to access the shared utility definitions without importing any dashboard components. The dashboard scans `apps/web/src/**/*.tsx` for complete utility names. Keep class names static so Tailwind can find them. The existing base styles handle native controls and typography. [Tailwind theme variables](https://tailwindcss.com/docs/theme)

### Viewport and safe areas

All three entry pages use `viewport-fit=cover`. Use `--viewport-height` for full-screen surfaces. It follows the visible browser height and falls back to the available height in older WebKit. Extend backgrounds to the edges and apply the shared `--safe-top`, `--safe-right`, `--safe-bottom` and `--safe-left` insets once at the content boundary. Fixed controls and dialogs need their own insets. Mobile workspace pages, Settings, Notifications, the Demo guide, the Relay list and the profile picker scroll with the document. Let content extend behind Safari’s floating toolbar and leave enough bottom padding to reveal the last row. Size the notification host to its banners and release the fixed chat frame when returning to a scrolling page. Keep page controls sticky and reserve their height for keyboard focus. Desktop panes scroll independently. On phones, size Agent and open Relay conversations to the visual viewport while editing. Restore the native viewport height on blur, even if Safari still reports the keyboard’s height or pan. Keep these composers anchored and scroll messages inside the pane. Apply Safari’s vertical pan separately from its height and add only the part of the home indicator inset still visible above the keyboard. The composer keeps its usual `--page-padding-y` gap throughout.

### Color and appearance

The light theme uses paper whites and ink text. The dark theme separates near-black navigation, graphite panels and lighter menus. Neutral is the default accent. Selected tabs use white labels on charcoal in both themes. The Agent tab uses a neutral dot matrix on a transparent background with black lettering in light mode and white in dark mode. In dark mode the sidebar is the deepest black, followed by the primary pane, cards and floating menus. Keep hover fills neutral. Feedback colors have independent roles so changing the workspace accent preserves the meaning of success, warning, information and error messages.

Both entry points follow the device color scheme until the user chooses a theme in **Settings → Preferences → Appearance**. They apply the saved `codename.theme` before first paint and follow changes in other tabs. Keep matching light and dark roles together in the palette. The generated CSS uses `light-dark()`.

| Role | Tokens and use |
| --- | --- |
| Depth | `--rail-surface` for navigation, `--bg` for the canvas, `--surface` for cards, `--subtle` for nested areas and `--raised` for menus |
| Text | `--ink` for primary copy, `--muted` for supporting copy, `--nav-ink` for inactive navigation and module headings, `--emphasis` for high-contrast text and icons |
| Boundaries | `--pane-line` for the pane perimeter and header divider, `--line` for card borders and internal separators, `--control-line` for control edges, `--field-line` for editable fields and the shared blue `--focus` for keyboard focus. Use `--focus-ring` for Tab navigation, including text fields and visible editor frames. In Agent and Relay, show the draft body’s caret and highlight individual toolbar controls. Keep the composer container outside the Tab order and leave its frame unchanged. Keep hidden regions inert. |
| Text highlights | On neutral surfaces, move from gray (`--muted`) to black in light mode or white in dark mode (`--emphasis`) on hover, keyboard focus and press. Keep the background and border unchanged. For Compare quotes, the entire material card triggers the label and arrow. Use [`useTouchPress`](apps/web/src/design/useTouchPress.ts) for immediate touch feedback that clears on release or cancellation. Use the paired foreground on filled or inverted surfaces. |
| Interaction | Use `bg-surface-hover` for actions that highlight a whole card or row. For Add rows, start with a muted plus and label. Use white `--add-row-hover-ink` on `--add-row-hover-bg` for hover, keyboard focus and press. The background uses `--inverse-hover` in light mode and `--control-hover-bg` in dark mode. In settings lists, hide the inset dividers immediately above and below a highlighted row, including while its menu is open. Keep full-width borders and row dimensions stable. Use the navigation and dropdown hover roles on their respective surfaces. Give touch users pressed and selected feedback independent of hover. |
| Accent | Pair `--accent` with `--accent-area`, `--nav-selected-ink` with `--nav-selected`, and `--on-action` with `--accent-fill` and `--accent-fill-hover` for branded controls. Keep primary buttons and composer Send controls neutral across workspace accents. Pair `--on-action` with `--action`, `--action-hover` and `--action-pressed` for solid primary buttons. Keep search icons and avatar initials neutral in both themes. Use `--emphasis` for text insertion carets and for the magnifier while focus is anywhere in a search form. |
| Agent conversation | On desktop, move the full-page composer to the bottom on first send. Keep the desktop pane and mobile composer anchored at the bottom. Allow one `--card-padding` below the desktop pane composer, including the scrollbar inset. On mobile, leave page padding plus the safe inset above the visual viewport edge, grow the draft upward and align slash results with the caret through wrapping and keyboard changes. Fade out the watermark on first send. Use the Agent spread timing for the conversation. Crossfade a gray-to-workspace-accent gradient of dots into the muted “Thinking...” label over `--agent-thinking-ms`, then sweep from muted to emphasis and back across the text from left to right every `--agent-shimmer-ms` until the reply arrives. With reduced motion, show static text immediately. |
| Agent composer | Use “Ask anything. / skills” for new chats and “Reply…” for existing conversations. Place the circular file button at the start and the model pill immediately before the circular Send button. Use the `pill` utility for the model control, with the same height as `--icon-button-size`. Derive the vertical inset from the button height and one line of text so the visible horizontal inset stays twice as large at every density and pane width. Align the single dropdown’s right edge to the pill and leave a `--menu-padding` gap. Limit `--agent-picker-width` to the visible viewport. Use the same caption size for the pill, model list and effort controls. Show the model in the theme’s emphasis color and the effort level in muted text. Keep the model list visible while the menu is open, with a checkmark for the current model and a background highlight only on hover. Show the slider only for workspace models. |
| Agent chat history | Size the title with `pill` and the current sidebar row height. Use its horizontal inset for the caret gap. Use `--pill-radius` for all chat tabs. Keep the New chat pill highlighted on hover and while its history menu is open. Active saved chats keep their fill on hover and brighten only the history caret. The caret shares a fixed slot with the close button on inactive tabs. Use the disclosure timing for its entrance. Align the history panel to the left edge of the selected tab and reserve `--chat-history-min-width` when space permits. Show only “No chat history” until the first saved chat. Align the search field and section labels with the menu inset. Keep titles on one line and align activity times at the right edge. Show Current for the selected conversation and Toolbar for other open chats. Group by the local day of the last message and put undated conversations under Previous. |
| Agent skills | Position the actions menu below the three-dot button with their left edges aligned. Reserve `--menu-edge-space` at the viewport edges and open above the trigger when space below is limited. Use the same leading plus icon, row spacing and alignment for Add skill and Add role. Keep the Settings back and close controls centered on the same toolbar row. Use a 16px `ArrowLeft` and `text-interface` labels. Use the menu surface, selected row and text tokens for slash results and the instruction preview. Show the dropdown preview only on desktop. Inline skill tags use the Skills box icon, subtle surface, divider, tag radius and shared tag padding (4px vertically and 8px horizontally). Center the icon and name vertically, including when the name wraps. Backspace immediately after an inserted tag removes it and its automatic space in one undoable edit. Show the icon in search previews and omit it from the inserted tag’s description. Reserve the same line height for text and tags so inserting a tag never increases the line height. Align the description above the start of the tag on hover or tap, adjusting for the visible viewport and phone keyboard. Right-align the total in the static Skills header. Use the caption size for the header, Go to skills and Dismiss. Highlight the full empty row and place Dismiss directly beside the larger no-results message. The composer starts at two body lines and uses the disclosure timing to grow or shrink before scrolling internally. |
| Workspace providers | Use neutral marks and status text in a shared Settings card. Keep the disclosure button and provider switch independent. Label the masked key field and provide a show or hide control for the unsaved value only. |
| Currency | Render amounts with `money()` from `apps/web/src/shell/money.tsx`. Use `formatMoney()` for plain text such as accessible names. Use emerald `--money` for prices, assets, receivables and available credit. Negative amounts use ruby `--money-loss` automatically. Pass `'debt'` as the third argument for positive liability and debt balances. Keep the original value and sign. Use the corresponding `--money-on-chart` or `--money-loss-on-chart` when a label sits on a chart bar. |
| Purchase review | Use `--review-surface`, `--review-edge` and `--review-muted` to distinguish the review banner from the adjacent cards. |
| Relay emoji | Put category icons above **Search all emoji**. Keep the category background transparent. Use a white icon and a workspace accent underline on hover and selection. Space square cells by `--detail-gap`. Use `--item-gap` padding on every side of the centered `--size-16` glyph in both draft and reaction pickers. Separate each reaction glyph from its count by `--item-gap` on message chips. Round message reactions to 14px (`--corner-xl` plus `--corner-detail`) on desktop and mobile. On phones, use a 14px glyph, an 11px count and an 18px adjacent picker icon at the default text size. Keep the visible controls 36px tall with at least 44px of touch space. Use `--emphasis` on `--reaction-selected` for the user’s reactions and `--ink` on `--surface-hover` for others. Use the shared surface, navigation and dropdown hover colors to keep reactions distinct from highlighted messages. In reaction tooltips and accessible descriptions, call the viewer **You** and show the other participants’ names. Give the current user’s reactions a `--frame-width` inset border in `--indicator` on both messages and replies. Use `--emphasis` for a white border in dark mode and a black border in light mode on the hovered or pressed reaction. Keep the keyboard focus ring blue. Hovering or selecting the message leaves these borders unchanged. |
| Finance | Use neutral ink on a subtle background for lender icons on Overview and Lenders. Keep the purchase review icon neutral and use the muted-to-emphasis text treatment for request IDs in both approval queues. |
| Relay | Show a muted `[n]` beside the name on the timestamp line for unread conversations. Reserve a full preview line even when empty. Fade and slide the desktop conversation caret beside the timestamp. Below a list width of 18rem, replace the time instantly. Keep the trigger and row active while the actions menu is open. Use “New chat” for the workspace member picker. Use a circular avatar frame for group conversations. Place the overlapping avatars on a transparent, unrounded trigger immediately before Search thread, with Conversation options after search. Keep Add user inside the member list. Start with a full list. On desktop, separate independently scrolling contacts and conversation columns with `--border-divider`. Reuse the Agent composer frame and file previews. Place the paperclip, divider and emoji picker together on the left. On desktop, use `WorkspaceTooltip` to show “Conversation options” and “Search thread” to the left of their buttons and “Attach files” above the paperclip. Align the circular “Send message” `IconButton` at the right edge. Match the sidebar’s `--card-padding` above and below each message. Center the avatar against the name and first line of text. Start the name, message and reaction chips `--item-gap` after the avatar, including in replies. Use `--text-secondary` with a `--size-13` minimum for message text. Keep the default cursor over messages and icon buttons. Extend square conversation rows and messages to their respective column edges with `--nav-hover` on hover and `--notification-hover` on selection. Center each day on a transparent sticky row with `--item-gap` above and below. Use `--muted` at rest. While the date is pinned, fade in the translucent `--raised` pill, border and shadow together and change the text to `--emphasis`. Keep the row height fixed and message actions reachable through it. Fade the entire label at the last message, including the text. At its original position, keep the gray text visible. Hide the pinned date over expanded replies. Reserve the trailing end of the timestamp line for message actions. Animate the reaction row only when it appears or disappears. Keep the extra picker button beside the chips and use tabular counts. Place the `--accent-fill` jump button just before the conversation tools. Use `--brand-blue` for reply counts and muted text for the latest reply time. Put the rotating caret, count and timestamp on their own transparent row below reactions. Separate attachment and emoji tools with a `--space-4` vertical `--border-divider`. Keep one bottom composer. Save the conversation draft and limit unsent replies to the selected parent message. Animate the reply preview above the composer on `--rail-surface` with `--card-radius` top corners, square bottom corners, `--card-padding` side insets, equal vertical padding and reduced motion support. Compact the contact list to avatars when pane width is limited. Right-align the unread count in the expanded sidebar. In the compact desktop rail, use white `--on-relay-unread` text on a red `--relay-unread` badge beside the icon. Place Mark all as read immediately before New on the same top bar row as Relay. Keep unread filtering and sort controls in operational notifications. Pair `--accent` with `--on-action` for text selections and search matches. Paint search matches on the original text so character spacing and line breaks stay fixed. Keep the search border steady on focus. Keep the sidebar timestamp right-aligned at rest. Fade the time, **Yesterday** or **MM/DD/YY** into the sidebar in sync with the caret. Preserve the full date and time in the accessible description. On top-level messages, slide and fade the date in before the time only on selection. Keep it visible for the duration of the selection, even with a pinned day. Always show the date before the time on replies and reply summaries. After the count, fade “Last reply” and its timestamp out as replies open and back in as they close. Keep the caret and count visible. On mobile show the list and thread separately, with the composer above the keyboard and safe area. Keep both types of alert above open dialogs and popovers. On desktop, center Relay alerts at the bottom. Fade the first card in as it rises `--space-4` from the safe edge. Fade each new arrival in at the resting position as the previous card moves down by `--workspace-padding` and scales to 95%. Keep only the front card interactive. On mobile, inset both message and operational banners from the top and sides using the page padding and device safe areas. |
| Role prerequisites | Show unmet prerequisites beside the permission name using `--accent-amber`, the paired Amber text color, independent of workspace branding. Reserve their space when hidden and remove satisfied requirements from the switch description. |
| Account status | Use a lower-right `--presence-size` dot. Use `--session-dot` for clocked in, `--notification-dot` for the viewer’s own clocked-out state and `--indicator` for other unavailable users. Keep these colors independent of branding. On desktop hover open the menu without a tooltip. Swap the dot for the complete `--ring-width` ring immediately on hover, press or menu open. Restore the dot immediately when those states end. Keep the resize handle hidden while the menu is open. Respect reduced motion. |
| Notifications | Use `--notification-hover` for hover and press. Keep read and unread cards at full opacity. The unread dot uses `--notification-dot`. |
| Feedback | Pair each status with its `-area` fill. Use success for approved or received, info for open or in progress, warning for past due or pending and danger for declined. Always include the status text. Use the same green `--session-dot` for the current session label and dot. Align both with the location. |
| Switches | Use `--brand-blue` from Branding’s Blue swatch for every switch in the on state, independent of the chosen workspace accent. Off tracks use `--indicator`. |

Check normal text at 4.5:1 or higher and essential visual indicators at 3:1 or higher against the actual adjacent surface. Update the shared palette checks in `tests/dashboard.spec.ts` and the public theme checks in `tests/site.spec.ts` when adding or changing roles.

The public wordmark, dashboard and browser icon share [mark.svg](apps/web/public/mark.svg). Keep its square view box tightly fitted to the mark. Use the 8px item gap between the public logo and wordmark at every width. Use `--emphasis` for the logo mask so it stays black on light surfaces and white on dark surfaces. The browser tab uses the same transparent mark, black in light mode and white in dark mode. The tab follows the system even when the page has a saved theme. The SVG remains the fallback while the browser loads the PNG icon. Use neutral ink and muted text for the Demo guide, including its icon and numbered markers. Workspace branding leaves these elements, financial colors and statuses unchanged.

### Workspace accent

A permanent Workspace admin can open **Settings → Workspace settings → Branding** and choose a preset to apply it immediately. To use a custom color, enter three or six hex digits with or without a leading `#` and select **Apply**. The swatch shows the entered color. Invalid input leaves the saved accent unchanged.

The accent applies to every workspace member, including newly added users. Delegated administrators cannot see Branding or change the color. New workspaces and snapshots without a recognized color use Neutral. Saved choices are preserved.

The demo stores this choice in the workspace snapshot and updates other tabs on the same origin in the same browser profile. A shared backend will be needed for cross-device sync. The public site keeps its default palette. Changing the accent leaves the browser's theme preference alone.

The workspace stores a custom color as an opaque `#RRGGBB` value. `apps/web/src/shell/accentPalette.ts` derives the light and dark shades for each role by mixing the input toward white or black until it reaches the target relative luminance. Keep these roles in sync with the preset tokens. Verify contrast with near-black, white, gray and saturated colors when changing the target values.

To add a preset, extend `workspaceAccents` in `apps/web/src/core/types.ts` and add its `data-workspace-accent` palette in `apps/web/src/shell/theme.css`. Provide light and dark values for text, tint, selected navigation and accent fills at rest and on hover. Leave the shared blue focus ring and neutral action colors unchanged. The contrast test exercises every registered palette.

### Borders, shadows and elevation

Use the shared styles in [theme.css](apps/web/src/shell/theme.css) to express depth. Keep the page frame flat. A card can sit above the frame, while content inside the card uses an inset surface or a divider. Avoid stacking shadows on nested panels.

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

On desktop, choose **Settings → Preferences → Appearance → Display density**. Standard balances reading and scanning. Compact fits more rows. Mobile always uses Compact and preserves the desktop choice. Unrecognized preferences use Standard. The choice is saved per workspace and profile in this browser and updates other open tabs. It is independent of theme and workspace accent.

### Typography

Use the self-hosted variable Geist family for the interface and Geist Mono for codes and technical identifiers. Use `rem` sizes and unitless leading. These are the nominal sizes and approximate line boxes with a 16px browser default.

| Role | Token | Standard desktop | Mobile |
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

Use [`@apply pill`](apps/web/src/design/utilities.css) for every pill on the public site, in the dashboard and in generated views. Each side gets twice the top or bottom padding. Keep icons, counts and text vertically centered on every line. Apply the starting inset to the wrapping container so the first label of every row lines up with the heading. The utility sets the radius and derives `--pill-padding-x` from `--pill-padding-y` and `--button-padding-ratio`. Override only the vertical inset, including for count badges. The default is 4px vertically and 8px horizontally. Use `<Button pill>` for actions and `ViewTabs` for view filters such as Overview, Purchase approvals and Material sourcing. Their vertical inset accounts for line height, both borders and the minimum chip height at each density. Circular icon buttons and switch tracks have separate geometry.

Use `control-alignment` for rows with a separate trailing control, such as a settings switch.

Settings follows the [same navigation and content rules](apps/web/design-system/README.md#settings-and-workspace-navigation) as the workspace. Keep each set of sidebar tabs in `.nav-section-links` so the list supplies the gap even after filtering. Use `SettingsGroup` for lists and the shared page, section, card and form spacing for their content.

Use `button-spacing`, `nav-spacing`, `field-spacing` and `menu-row` for shared controls. Follow the [floating control rules](apps/web/design-system/README.md#floating-controls) for menus, tooltips and confirmations. The shared `SelectControl` uses native select semantics. Browsers with customizable selects and anchor positioning place the checked row over the trigger. The Agent composer uses a separate dialog for model and effort. Other browsers and forced-colors mode retain their native picker behavior.

### Corner radii

Both themes and both layouts use the same `--corner-*` scale in [the foundations](apps/web/design-system/foundations.tokens.json). Choose the component role first. A scale change affects all roles that reference that step.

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

Tune motion in `apps/web/src/shell/theme.css` using milliseconds. Navigation and paired pane movements share `--nav-duration-ms`. Disclosures, reorders, switches, view changes, overlays and native pickers each have separate timings. Use the shortest duration that makes the change easy to follow.

In Material sourcing, place filtered cards directly in the final grid. When a pane is resizing, reveal the filtered cards once the layout settles, including after a reversal.

Keep the four-block mobile navigation button stationary behind the drawer. Slide the logo and close button with the drawer contents. Keep the mobile top bar and pills in one sticky container and reveal page controls alongside the content when switching to or from Notifications. In Security & access, center session separators in the section gap, using the card gap on screens up to 340px wide. Hide the separator if the metadata wraps to a new line.

Workspace navigation uses the same direct selection state as Settings on desktop and mobile. When leaving Agent on desktop, transfer each dot from its live position to the corresponding cell on the new tab. Fill expanded rows from left to right and collapsed icons from bottom to top. As each dot lands, it disperses into fine grains and begins filling its cell while later dots are still traveling. Keep the hover surface off. Layer the moving particles and all fills behind the original label and icon. Keep both white in dark mode. On light surfaces, switch each to white as the fill reaches it. Use the rail color behind dark glyph edges and the selected fill behind white ones to keep contrast while the particle front crosses a glyph. Use `--agent-stream-ms` for the full sequence. The mobile drawer and the separate Agent pane button keep their own interactions.

The helpers in `apps/web/src/shell/motion.ts` use the browser’s Web Animations API to interpolate between CSS states. Measure only the affected groups, read all endpoints before starting playback and group compatible properties that share an element and timing. Keep opacity and transforms separate from visibility and layout so the browser can composite moving layers without repainting them. Release temporary measurements when the effect finishes or is cancelled. Keep shared content mounted when controls change. Animate only the affected elements using `MotionList` for keyed rows, `Disclosure` for inline editors and `OverlayPresence` with `useOverlayFade` for dialogs and menus. Interactive movement should reverse from the current frame. Reduced motion and unsupported APIs leave the final layout usable immediately.

## Verification

Use `npm run test:fast` for local feedback, `npm run test:full` (also `npm run verify`) for the complete pre-merge suite, and `npm run test:extended` for repetition, fuzzing and stress. Both fast and full include race detection, the real PostgreSQL and SpiceDB checks and release profiles. Full also runs the browser matrix and performance budgets.

See the [testing guide](docs/testing.md) for prerequisites, service isolation, debugging and CI. Install the pinned Node and Go versions, a C compiler, PostgreSQL server tools and the Playwright browsers. Keep provider settings and customer data out of test runs. The [validation report](docs/validation.md) records an earlier release check.

`npm test` compiles the domain separately and runs the Node test suite. It covers quote integrity, allowed and rejected transitions, self-approval, user grants, notification scope, financing limits, persistence failures and competing decisions.

The browser suite covers Chrome for Testing, Firefox and WebKit. Windows also runs the installed Microsoft Edge. Install the browser binaries once after installing dependencies, then rebuild before testing changes.

```sh
npx playwright install chromium firefox webkit
npm run build
npm run test:browser
```

Run one project with `npm run test:browser -- --project=firefox`, substituting `chrome`, `webkit` or `edge` as needed. `DEMO_BROWSER_CHANNEL` overrides the matrix for a managed Chromium installation. Leave it unset for the full suite.

Run `npm run test:react` for React form and permission behavior with synthetic HTTP responses. Use `npm run test:design` for the component library, sample modules, denied access and rejection of invalid proposals. Run `npm run perf` after the regular build for production-asset measurements and size budgets.

For Go checks without test services, use `npm run test:server`. For real database, authorization and HTTP tests, run `npm run test:integration`. The runner creates and removes a private PostgreSQL cluster and an in-memory SpiceDB process. It validates the checked-in policy with Zed. See [server tooling](apps/api/README.md#local-tests).

The shared desktop and touch checks exercise each profile in both themes with expanded, compact and mobile navigation. Native Chrome input simulation and additional Chromium layout checks are tagged `@cdp` and `@chromium-layout`. WebKit exercises the Safari engine. Check physical devices and native keyboards separately before release.

Run `npm run test:models` to check the hosted model settings client on desktop and mobile. These tests use synthetic API responses and block external requests.

Run `npm run test:integrations` for connected Relay scenarios. The suite compiles the Go host and client once, then gives each case a temporary database and a loopback port. Desktop and mobile sessions exchange messages and files through the real host.

The standard suite starts its own server on port 4296, visits the site under `/codename/`, and uses isolated browser profiles. It exercises a two-tab request-to-receipt flow, live grant revocation, financing, supplier preferences, mobile navigation, Relay conversations, recipient selection, thread search, cross-tab presence and deep-link reloads. Screenshots are written to the ignored `test-results/` directory.

## Deploy to GitHub Pages

Select **GitHub Actions** once under **Settings → Pages → Build and deployment** in the repository.

- **Automatic deployment.** Every push to `main`, including a merged pull request, starts the Pages workflow.
- **Manual deployment.** Open **Actions → Publish demo to GitHub Pages → Run workflow**, select `main`, and click **Run workflow** to redeploy without a new commit.

Both triggers install locked dependencies, run the domain tests, and build the app. After those steps pass, the workflow deploys `dist/`. Open the site URL from the **deploy** job. Paths such as `/your-repo/#catalog/al-plate` work without server rewrites. See [GitHub’s custom Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

## Security and transaction boundaries

Frontend RBAC demonstrates the intended interface. Anyone with browser access can switch profiles, inspect the bundle and saved records, or edit local data. All shipped finance fixtures are readable from the downloaded files. A production app requires authenticated sessions and server-enforced authorization on every read and write.

The static demo has no payment, lender, ERP, carrier or supplier connection. Requests never place real orders, transfer funds or apply for credit. Tracking advances only through the explicit demo controls. Cross-tab updates work within one browser profile and origin. Separate devices, browsers, and site origins each have their own data. Use synthetic data throughout.

Bundled font and library notices are in `apps/web/public/THIRD-PARTY-NOTICES.txt` and in the static release.
