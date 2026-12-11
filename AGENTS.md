# Dashboard UI changes

Apply shared UI changes to every demo profile and every affected surface, including role-specific views. Check both light and dark mode, desktop and compact sidebars, and mobile navigation. Keep the same controls usable with keyboard, mouse, and touch.

For each changed component, exercise the states it supports, including selected, disabled, empty, validation, dialog, and permission-restricted states. Check text, icons, focus indicators, contrast, and alignment in the rendered UI. Tables may scroll inside their container on narrow screens.

Run `npm run build` and `npm run test:browser`. Keep the dashboard coverage in `tests/dashboard.spec.ts` current as profiles, routes, and UI states change. Report which combinations were verified and any gaps.
