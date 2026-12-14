// Playwright's mouse belongs to the page, and a Vitest worker runs many test files on one page, so the pointer
// one file leaves at rest is still there when the next file renders, and whatever is drawn under it matches
// :hover (FLAKE-C6A115). Off the viewport, the pointer is over no element.
export function parkPointer({ page }) {
  return page.mouse.move(-1, -1);
}
