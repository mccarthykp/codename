# Dashboard UI changes

For every design, styling, or UI request, first check whether the user specified desktop, mobile, or both. If the platform is unspecified or unclear, ask "Should this apply to desktop, mobile, or both?" and wait for the user's answer before starting any work, including investigation or planning.

- **Desktop only** — change desktop and preserve the mobile UI.
- **Mobile only** — change mobile and preserve the desktop UI.
- **Both** — apply the change to both platforms.

Within the requested scope, cover every applicable demo profile and affected surface, including role-specific views, in both light and dark mode unless the user specifies otherwise. Check the expanded and compact sidebars on desktop and the collapsible navigation on mobile. For single-platform changes, verify that the other platform remains unchanged. Keep controls usable with keyboard, mouse, and touch.

For each changed component, exercise the states it supports, including selected, disabled, empty, validation, dialog, and permission-restricted states. Check text, icons, focus indicators, contrast, and alignment in the rendered UI. Tables may scroll inside their container on narrow screens.

Run `npm run build` and `npm run test:browser`. Keep the dashboard coverage in `tests/dashboard.spec.ts` current as profiles, routes, and UI states change. Report which combinations were verified and any gaps.

## Design system

Follow the [shared design system](README.md#design-system) for the public site and dashboard. Use the 4px spacing scale, role-based typography, corner radii, borders, elevation and paired light and dark color tokens in `apps/web/src/shell/theme.css`. Derive nested corners from the parent radius, frame and inset when edges follow one another. Keep nested panels flat and use shared layer roles for floating surfaces. Check contrast against the actual surface in each interaction state for the neutral default, preset accents and custom hex colors. Keep text buttons, pills and summary metrics left-aligned inside their padding. Vertically center adjacent text, icons and numbers with one another. Center icon-only buttons on both axes. Keep the logo black in light mode and white in dark mode. Keep the Demo guide neutral. Use emerald for ordinary amounts, ruby for debt, liabilities and losses, and green for the current session dot. Keep these colors and status tags independent of the workspace accent. Keep gaps between related items tighter than gaps between groups. Check nested padding, text wrapping, control heights and icon alignment at both narrow and wide pane widths. Document new shared roles in the design system.

Use the shared `pill` utility for every text or count pill, including generated UI. Each horizontal inset is twice each vertical inset (2:1). Set only `--pill-padding-y` when the size changes. Use `<Button pill>` for actions, `CountBadge` for counts and `ViewTabs` for view filters. Keep icons, text and counts centered vertically in every wrapped row. Align each row’s first label with the same text edge. Check selected and unselected pills with and without counts at both densities and touch sizes.

For text-only highlights on neutral backgrounds, use `--muted` gray at rest and `--emphasis` on hover, keyboard focus and press. The highlight is black in light mode and white in dark mode. Keep the surface and border unchanged. Use the matching foreground token on colored or inverted surfaces.

### Settings and navigation

Follow the [shared Settings and navigation rules](apps/web/design-system/README.md#settings-and-workspace-navigation) for new and existing views. Reuse `.nav-section-links` with `.nav-link` for both sidebars. Let the list own the gaps and the shared button styles own the target and icon sizes. Use the page insets, `--text-inset`, `SettingsGroup` and density-aware row minimums in Settings. Check the rendered spacing against the workspace sidebar in Compact and Standard, including touch and enlarged text. Keep these comparisons in `tests/design.spec.ts`.

### Floating controls

Use the [shared overlay rules](apps/web/design-system/README.md#floating-controls) for menus, tooltips and confirmations. Reuse the menu utilities, popup placement helpers, `WorkspaceTooltip`, `Dialog` and `DialogActions`. Keep the same layout in Standard and Compact, using the shared touch and text-size overrides. Test narrow screens, the onscreen keyboard, enlarged text, focus return and long or disabled options. Extend `tests/overlays.spec.ts` alongside feature-specific checks. Generated views inherit these rules and may only request registered components.

## Server boundaries

Follow the [Agent contract](docs/agent-architecture.md) for model, skill or data work. Keep the verified workspace and actor together. Check model use, capability and source grants separately. Never take them from a browser or model response. Keep live providers, customer data and publication off until the documented checks pass.

## Animation guidelines

For desktop and mobile, keep motion quick and purposeful. Use the shared motion helpers and timing variables in `apps/web/src/shell/theme.css`. Keep related containers, text and icons synchronized. Prefer opacity and transforms, preserve text proportions, and animate layout dimensions only where surrounding content must move. Batch layout reads before writes. Support interruption from the current frame, rapid reversals, reduced motion and browsers without animation support. Verify the intermediate frames and final state, including resizing and keyboard and touch input.
