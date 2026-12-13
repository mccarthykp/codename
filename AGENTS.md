# Dashboard UI changes

For every design, styling, or UI request, first check whether the user specified desktop, mobile, or both. If the platform is unspecified or unclear, ask "Should this apply to desktop, mobile, or both?" and wait for the user's answer before starting any work, including investigation or planning.

- **Desktop only** — change desktop and preserve the mobile UI.
- **Mobile only** — change mobile and preserve the desktop UI.
- **Both** — apply the change to both platforms.

Within the requested scope, cover every applicable demo profile and affected surface, including role-specific views, in both light and dark mode unless the user specifies otherwise. Check the expanded and compact sidebars on desktop and the collapsible navigation on mobile. For single-platform changes, verify that the other platform remains unchanged. Keep controls usable with keyboard, mouse, and touch.

For each changed component, exercise the states it supports, including selected, disabled, empty, validation, dialog, and permission-restricted states. Check text, icons, focus indicators, contrast, and alignment in the rendered UI. Tables may scroll inside their container on narrow screens.

Run `npm run build` and `npm run test:browser`. Keep the dashboard coverage in `tests/dashboard.spec.ts` current as profiles, routes, and UI states change. Report which combinations were verified and any gaps.
