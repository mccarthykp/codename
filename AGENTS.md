# Dashboard UI changes

For every design, styling, or UI request, first check whether the user specified desktop, mobile, or both. If the platform is unspecified or unclear, ask "Should this apply to desktop, mobile, or both?" and wait for the user's answer before starting any work, including investigation or planning.

- **Desktop only** — change desktop and preserve the mobile UI.
- **Mobile only** — change mobile and preserve the desktop UI.
- **Both** — apply the change to both platforms.

Within the requested scope, cover every applicable demo profile and affected surface, including role-specific views, in both light and dark mode unless the user specifies otherwise. Check the expanded and compact sidebars on desktop and the collapsible navigation on mobile. For single-platform changes, verify that the other platform remains unchanged. Keep controls usable with keyboard, mouse, and touch.

For each changed component, exercise the states it supports, including selected, disabled, empty, validation, dialog, and permission-restricted states. Check text, icons, focus indicators, contrast, and alignment in the rendered UI. Tables may scroll inside their container on narrow screens.

Run `npm run build` and `npm run test:browser`. Keep the dashboard coverage in `tests/dashboard.spec.ts` current as profiles, routes, and UI states change. Report which combinations were verified and any gaps.

## Design system

Follow the [shared design system](README.md#design-system) for the public site and dashboard. Use the 4px spacing scale and role-based typography in `src/shell/theme.css`. Keep gaps between related items tighter than gaps between groups. Check nested padding, text wrapping, control heights and icon alignment at both narrow and wide pane widths. Document new shared roles in the design system.

## Animation guidelines

For desktop and mobile, keep motion quick and purposeful. Use the shared motion helpers and timing variables in `src/shell/theme.css`. Keep related containers, text and icons synchronized. Prefer opacity and transforms, preserve text proportions, and animate layout dimensions only where surrounding content must move. Batch layout reads before writes. Support interruption from the current frame, rapid reversals, reduced motion and browsers without animation support. Verify the intermediate frames and final state, including resizing and keyboard and touch input.
