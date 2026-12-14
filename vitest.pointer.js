// Playwright's mouse belongs to the page, and a Vitest worker runs many test files on one page, so the pointer
// one file leaves at rest is still there when the next file renders, and whatever is drawn under it matches
// :hover (FLAKE-C6A115). The tester frame fills the page, so the only point clear of every element is off it.
export function parkPointer({ page }) {
  return page.mouse.move(-1, -1);
}
