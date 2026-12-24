# codename design system

Version 1.0.0 · module schema 1

Use [the component catalog](http://127.0.0.1:4194/design-system/) to review the controls, supplier dashboard and purchase detail without connecting a workspace. Run `npm run design:preview` first. Choose **Component library** in the Example picker. The examples share the product components and local fonts. Changing a form or editing JSON in the catalog affects only that page.

## How the system fits together

| Change | Source of truth |
| --- | --- |
| Type, spacing, dimensions, radius, input mode and density | [Foundation tokens](foundations.tokens.json) |
| Paired foreground and background roles | [Palette](palette.tokens.json) |
| Derived colors, nested geometry, motion, shadows, safe areas | [Theme](../src/shell/theme.css) |
| Tailwind v4 semantic utilities | [CSS entry](../src/design/utilities.css) |
| React API and formatters | [Shared exports](../src/design/index.ts) |
| Interaction and product conventions | [Product guide](../../../README.md#design-system) |
| Agent templates, components, grants and fields | [Registry](workspace-ui-composer/references/registry.json) |

The foundation files follow the [Design Tokens format](https://www.designtokens.org/tr/2025.10/format/) for typed values and aliases. Groups specify raw values, semantic names and component dimensions. Density and device groups override those roles. CSS handles computed relationships such as subtracting a card's border from its inner radius. The palette has matching keys for both themes.

After a token or registry change, run `npm run design:tokens`. Review the generated [CSS](../src/design/tokens.css) and [JSON Schema](workspace-ui-composer/references/module.schema.json) diff. The build rejects stale output, invalid aliases, basic CSS drift and insufficient contrast in the checked role pairs. Dynamic branding has separate rendered checks. Include new text/surface combinations in [the contrast matrix](../../../scripts/design-check.mjs).

## Choose hierarchy before layout

Start with one page title, one short description when useful, and the primary action. Give decisions and exceptions higher contrast than supporting metadata. Keep units, time ranges, negative signs and status words visible. Separate groups through spacing before adding frames. The hierarchy follows the emphasis on unobtrusive navigation in [Linear's redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) and the role-based [typography](https://primer.style/product/getting-started/foundations/typography/) and [sizing](https://primer.style/product/primitives/size/) of GitHub Primer.

| Content | Standard at 16px root | Usage |
| --- | --- | --- |
| Page / section | 24/32 and 20/28 | Narrow screens use 20/28 and 18/26 |
| Reading / task | 16/24 and 14/20 | Reading copy, then navigation, form labels and table cells |
| Identifier / caption | 13 and 12/16 | Geist Mono for codes, Geist for supporting text |
| KPI | 32/40 | Scale with pane width and align siblings at the value |
| Controls | 36px standard, 44px touch | Inputs use 16px type on narrow or coarse-pointer screens |

Use 4px between a label and its detail, 8px between an icon and text or related actions, 16px within and between peer cards, 24px between larger groups and 32px for a section break. Those are Standard desktop values. Use the semantic names so each relationship can adapt independently. A 2px micro step handles badges and small optical insets. Keep the outer radius minus border and inset for nested edges. Preserve visible keyboard focus.

| Desktop defaults | Control minimum | Table row | Card inset | Page inset | Body |
| --- | ---: | ---: | ---: | ---: | ---: |
| Compact | 32 | 32 | 12 | 16 | 14 |
| Standard | 36 | 40 | 16 | 24 | 14 |

On desktop, choose **Settings → Preferences → Appearance → Display density**. Mobile uses Compact without changing the saved desktop choice. Selection follows the current demo workspace and user across tabs and reloads. The host will supply a verified scope for remote preference storage. The narrow layout applies at 760px and below. Touch changes apply independently on coarse pointers, including tablets and hybrids. Keep standard targets at least 44px on touch in both densities. Retired or unrecognized preferences fall back to Standard before layout. The visible glyph may be smaller than its label or button. Let rows grow for large text, longer names or translated words.

## Settings and workspace navigation

The workspace and Settings sidebars share one layout in Compact and Standard. Compare [workspace navigation](../src/shell/NavigationGroup.tsx) with [Settings](../src/shell/SettingsDialog.tsx).

- Place each group of `.nav-link` controls in `.nav-section-links`. The grid owns the 4px `--nav-row-gap`. The section owns the larger `--nav-group-gap`. Empty search groups disappear with their spacing.
- Use [the shared reorder controls](../src/shell/useNavigationReorder.tsx) for module headings and their tabs. Keep the same order on the desktop rail and in the mobile drawer. Preserve hidden positions during access changes. A swipe scrolls until a hold starts a drag. Support Alt + ↑ or ↓ and announce the new position.
- Keep `--sidebar-inset` on the outer list. Let `nav-spacing` and `--icon-size` determine the row padding, label gap, target height and glyph size. Keep selected and focused rows the same size as their neighbors. Let Settings labels wrap.
- Use `--page-padding-x` and `--page-padding-y` around the primary panel. The shell accounts for the scrollbar and safe area. Align headings, descriptions and legends with the first column in the card using `--text-inset`. It includes the frame.
- Open Settings at **Preferences → General** on desktop and at the unselected section list on mobile. Hide Key bindings and Display density on mobile, including in search. In a Settings toolbar show only the Back destination and the current page, such as **Skills › Add skill**. Keep the arrow, previous label and caret muted. Emphasize the current page and return one level at a time.
- On mobile, let the Settings dialog grow with its section list or detail page. Keep its toolbar sticky, account for its measured height on focus and restore the original page position on close. Only a drawer, picker or nested dialog should lock the page while it is in use.
- Use `SettingsGroup` for lists or `.ui-settings-group` for sections with their own content, such as a table. The title sits one `--card-gap` above the panel. Separate groups by `--section-gap` and fields by `--form-gap`.
- Use the shared Settings list or switch rows. Their minimum fits a control, two vertical insets and the frame. Mobile keeps 8px above and below the control. Give longer labels and descriptions room to wrap. Let table cells follow the table height and padding roles.

Run the [layout comparisons](../../../tests/design.spec.ts) when changing either sidebar. They compare the rendered rows, panel insets and text alignment at each density. Include the last tab when checking keyboard access in a scrolling sidebar.

Use an independent disclosure button and switch for workspace providers. Give each switch an accessible name that includes the provider. Put the status outside the button and associate it with the disclosure as a description. Keep a visible label for the masked key field. Use the shared dialog and action row for allowance changes and key removal. On narrow screens keep the user and spend columns first. Give overflowing usage tables a named, keyboard-scrollable region without adding an extra tab stop when they fit.

## Start a feature

Import from `src/design`. Keep authorization, business decisions, data loading, error recovery and writes with the owning feature. Preserve stable keys, keyboard focus, scroll positions and drafts when only part of a view changes.

| Intent | Shared pieces | Example |
| --- | --- | --- |
| Dashboard | `PageHeader`, `MetricGrid`, `MetricCard`, `Card`, `DataTable` | [Finance](../src/modules/finance/Finance.tsx) |
| Find and compare | `ViewTabs`, `FilterBar`, `SelectControl`, `SearchField`, `Tag`, `CountBadge` | [Sourcing](../src/modules/procurement/Catalog.tsx) |
| Review | `BackButton`, `ApprovalPanel`, `RecordDetail`, `StatusBadge`, `ActivityFeed` | [Approvals](../src/modules/finance/Approvals.tsx) and [orders](../src/modules/procurement/Orders.tsx) |
| Edit or confirm | `Form`, `Input`, `TextArea`, `Button`, `IconButton`, `ActionsMenu`, `Dialog` | [Component examples](Library.tsx) |
| Configure | `SettingsGroup`, `AddRow`, settings rows and a named switch | [Settings](../src/shell/SettingsDialog.tsx) |

- Use a real link for navigation. Buttons default to `type="button"`. Set submit explicitly. Give every icon button a spoken label. Keep status words in addition to color.
- Use [`pill`](../src/design/utilities.css) for all text and count pills, including generated controls. Each side has twice the top or bottom padding (2:1). Adjust only `--pill-padding-y` and let the utility derive both sides. Use `<Button pill>` for actions, `ViewTabs` for view filters and `CountBadge` for numeric pills. Keep icons, text and counts vertically centered in every wrapped row. Put the leading inset on the wrapping container so each row starts at the same text edge. Verify compact, standard and touch layouts.
- Use `SearchField` for standard search inputs. Leave the full field available for typing without an inline clear icon, including the browser’s native one. Keep filter removal and closing the search panel separate from clearing the query. Paint matching ranges with the CSS Custom Highlight API so searching preserves character spacing, line breaks and row height.
- Use the shared blue `--focus-ring` for keyboard focus in both themes. Keep `--focus` independent of preset and custom workspace accents. Use system colors in forced-colors mode. Give clipped fields one visible ring on their enclosing control and maintain a contrasting edge on selected surfaces. In Agent and Relay, use the caret for the message body and the focus ring for each toolbar control. Keep the composer container out of the Tab order and leave its frame unchanged. Keep hidden drawers, collapsed panels and inactive views out of the Tab order with `inert` or `hidden`. Use native controls in reading order and check Tab and Shift+Tab.
- For text-only highlights on neutral surfaces, keep the fill and border stable. Use `--muted` at rest and `--emphasis` on hover, focus and press, giving black text in light mode and white in dark mode. On colored or inverted backgrounds use the foreground paired with that surface.
- Desktop controls align labels to the leading edge and center icons and counts vertically. Full-width mobile actions center the label. Provide touch and keyboard alternatives to hover.
- Tab moves between controls unless a suggestion consumes it. Keep the insertion caret visible without outlining the surrounding desktop form or composer. Preserve keyboard indicators on actions, choices and in forced colors.
- Use [MessageStack](../src/shell/MessageStack.tsx) for Agent and Relay histories. Keep chronological DOM order, bottom-align short conversations above the mobile composer and preserve scrollback. Release the text cursor only after a successful send.
- Only parent messages in Relay can be selected for a reply. Render threaded replies as readable text with reactions and the author’s message actions. Keep these controls visible on touchscreens. Opening a link to a reply should reveal it while keeping the parent as the reply target.
- On top-level Relay messages, reveal the date beside the time only while the message is selected. Keep the time visible during the transition. Hover and focus alone leave it unchanged. Replies and reply summaries always include the date. Respect reduced motion.
- Center group events in Relay using muted caption text without an avatar. Show skill events in the regular message layout with the Codename logo, name and timestamp. Omit presence dots and reply controls for both. Reuse the Agent skill icon, label and description preview. Lead both the pill and its preview heading with the box icon. Resolve each preview and Settings link to the same skill for the current viewer. Keep both names on a renamed promotion. Both people see the same promotion message, and both pills open the published skill or its read-only history if removed. A submitter’s original request and decline point to their personal skill. An admin’s request follows the review copy into Workspace or History. Highlight the skill pill on hover, focus or press. Keep unavailable labels legible and disable their buttons.
- The shell sets the viewport. Let grids respond to their available container as side panels change width. Define readable compact labels for tables, right-align numeric cells and keep the currency unit with its value. Restrict unavoidable scrolling to the data region.
- Use shared formatters for USD cents, quantities, percentage ratios, calendar reporting days and local event times. Tag debt explicitly even when its stored principal is positive.
- Preserve separate loading, empty, filtered-empty, failure and permission-denied states. Keep existing content through unrelated updates. Support reduced motion and interrupted transitions.

## Floating controls

Use the [overlay stylesheet](../src/design/overlays.css), [menu utilities](../src/design/utilities.css) and foundation tokens for all product menus, rich previews, tooltips and confirmation dialogs. Add roles at the shared source when a new use case needs one. Keep the generated CSS in sync.

| Role | Standard | Compact | Narrow screens and touch |
| --- | ---: | ---: | --- |
| Menu option minimum height | 36px | 32px | At least 44px |
| Menu option padding, vertical / horizontal | 4px / 12px | 4px / 8px | 4px / 12px |
| Label tooltip minimum height | 32px | 28px | No hover-only help on phones |
| Dialog heading | 24px | 24px | 20px on phones |
| Dialog inset | 24px | 16px | 16px on phones |
| Dialog group gap | 16px | 12px | 16px on phones |

- Use `SelectControl` with an icon and accessible label for single-choice toolbar filters and sorting, including Notifications. Put counts in option text. Set `data-active` when the value differs from its default. The shared picker follows the user’s density, including the 44px touch minimum. Preserve native keyboard and touch selection.
- Use the paired dropdown colors in the [palette](palette.tokens.json) for triggers, popup frames and highlighted options. Check the active text and its muted details against the highlighted surface with `npm run design:check`.
- Use `menu-panel` for a plain list, `menu-action` for a full option and `menu-row` for split controls or native options. Use one 4px panel inset. Derive the row radius from the popup radius, frame and inset. For search, use `search-menu` and put the inset on groups so separators span the panel. Keep 14px interface text, caption details, vertically aligned icons and stable hit areas for selected and disabled options.
- Anchor custom popups with [the viewport helpers](../src/shell/popupAnchor.ts). Keep a 4px anchor gap and 8px of clearance inside the safe area. Flip, clamp and scroll inside the popup when space is limited. Reposition when a keyboard or resize changes the visible viewport. For native selectors, use `SelectControl` and keep the OS picker in browsers without customizable selects and in forced colors.
- Place the account menu on `--layer-menu` above navigation labels and drawer fades. Open the Switch user list beside the parent menu when it fits and above it on narrow screens. Show the role below the name in the same option. Escape dismisses one level and restores focus to the trigger.
- Reuse `WorkspaceTooltip` for desktop labels and shortcuts. Reserve one keycap row, keep plain and annotated labels centered and allow longer hints to wrap. Keep a separate accessible name for every icon. Skill descriptions use the same elevated surface and caption details, with explicit tap access on mobile.
- Use `data-tooltip="below-start"` for Relay reaction names on hover, keyboard focus and touch hold. Align the left edges of the label and reaction. Place the label below the reaction with the shared tooltip gap and flip it above when needed. Wrap longer lists and keep the label inside the visible safe area.
- In Relay group headers, always show three circular avatars followed by a circular +. Match the message avatar size, overlap adjacent circles by 10px and center initials or photos within each full circle. Each circle covers the edge of the previous one, including its contents. Leave the outer avatar button transparent with square corners. Show Add user and every current member in an anchored, scrollable list. With at least four members, show a removal button beside each other member. Hover previews leave focus in place. Click, tap, Enter or Arrow Down opens the list for interaction. Escape returns keyboard focus to the avatar button.
- Use [Dialog and DialogActions](../src/design/Dialog.tsx) for confirmations. Supply a title, accessible description and distinct cancellation and confirmation actions. Keep actions grouped and right-aligned on desktop and stack full-width controls on phones. Let the body scroll at large text sizes. Keep keyboard focus inside a modal and restore it on close.
- Opening a dialog should announce its heading without activating the close button. Give the heading `tabIndex={-1}`. The shared [focus helper](../src/design/focus.ts) selects that heading before opening the modal. Use `data-initial-focus` on the editor only when editing is the user's immediate task. Keep passive headings, containers and empty menus free of focus outlines. A keyboard user must be able to Tab to Close, see focus on each control, and return to the trigger on dismissal.
- Reuse the [focus rules](../src/design/focus.css) in the dashboard and public site. A pointer or touch should never leave a keyboard ring on an automatically focused or restored control. Keep the shared blue ring for deliberate keyboard navigation, including arrow-key movement to menu items with `tabIndex={-1}` and keyboard-accessible scroll regions. Preserve a visible caret in Agent and Relay composers.
- Verify [geometry and interactions](../../../tests/overlays.spec.ts) in both densities. Check long names, disabled controls, live selection, keyboard navigation, dismissal, focus return, touch and screen edges. Preserve the model picker checkmark, multi-select checkboxes and each component’s keyboard semantics.

## Agent contract

The [Agent contract](../../../docs/agent-architecture.md) separates model access, module drafting and the business permissions for each source. A private supplier report is defined in tests only. The [authoring instructions](workspace-ui-composer/SKILL.md) are for the future in-product Agent. The preview currently accepts hand-authored or generated documents. It uses fictitious records, with no model invocation, tenant writes or publish endpoint.

1. Select authorized sources from the versioned registry. A document names registered data and fields. The host supplies the viewer, scope, adapters and grants.
2. Choose `dashboard`, `list` or `detail` and describe the sections. Compare [supplier performance](workspace-ui-composer/references/supplier-performance.json) and [purchase summary](workspace-ui-composer/references/purchase-summary.json). Forms, account settings, permission changes and transactions remain code-owned.
3. Check the structure and meaning using the [preview validator](../src/design/composition/contract.ts). The v1 limits are 16 KiB, four distinct sections, four metrics, six columns and 100 rows per collection. Only named fields with matching formats are allowed. Components receive the theme and density through the usual CSS cascade.
4. For the future service, package the matching registry and schema with [the Go guard](../../../apps/api/internal/composition/guard.go). Check membership and each derived permission before reading. Restrict each adapter at the tenant, record and field levels. Return only the validated [projection](../../../apps/api/internal/composition/preview.go). Recheck on each view. Browser validation is a convenience for authors.
5. Preview and review the result. Before enabling publication, require explicit author and reviewer rights, canonical server validation, immutable versions, an audit trail and rollback. Store the approved specification separately from any data snapshot. Keep publishing disabled until the host implements those guarantees.

To add a source, register a stable identifier, compatible kind, exact permissions and allowed field formats. Add a scoped adapter, fixture and tests. To add a component, implement the typed React pattern and states first. Extend the registry, schema generator, TypeScript validator, renderer and Go checks together. Reject unsupported combinations. Version incompatible changes and preserve a tested migration for existing documents.

## Release checks

Run `npm run verify` for the local release checks, or `npm run test:design` for the isolated catalog and module tests. The [verification guide](../../../README.md#verification) lists prerequisites and individual commands.

Check 320, 390, 768, 1024, 1440 and 1920px, expanded and compact navigation, side panes, both color schemes, custom accents and all densities. Inspect 200% text, long labels, large amounts, disabled forms, modal focus restoration, reduced motion and real device keyboards. Aim for [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Browser automation and contrast checks cover only part of that review.
