// Disabled routes are never mounted. Keep the import contract without linking
// their implementation, even when a saved home page points at a missing view.
function DisabledView() { return null }
export { DisabledView as default, DisabledView as Buying, DisabledView as Directory,
  DisabledView as Finance, DisabledView as Approvals, DisabledView as People }
