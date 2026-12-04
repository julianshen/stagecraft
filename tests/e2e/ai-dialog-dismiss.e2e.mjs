// Real-click dismissal test for the AI deck dialog (UI-SHADCN PR-6c).
//
// A Playwright script against the running dev server, in the same shape as shots/shoot.mjs: the app is
// real, the network is stubbed at the browser boundary (`POST /api/llm`), so no provider key is needed
// and the outline is deterministic.
//
//   npm run dev                                  # in one terminal
//   npm run test:e2e  [-- http://127.0.0.1:5301] # in another
//
// Exit 0 = the contract holds. Exit 1 = a step failed; the failing step is printed.
import pw from 'playwright';

const BASE = process.argv[2] ?? process.env.E2E_BASE ?? 'http://127.0.0.1:5301';
const OUTLINE = {
  title: 'Q3 Review',
  slides: [
    { layout: 'cover', title: 'Q3 Review', brief: 'Opening' },
    { layout: 'kpi', title: 'Numbers', brief: 'KPIs' },
  ],
};

let failures = 0;
const ok = message => console.log('  ✓', message);
const fail = message => { failures += 1; console.error('  ✗', message); };

const browser = await pw.chromium.launch({ args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 1512, height: 945 } });
  await page.route('**/api/llm', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(OUTLINE) }] }),
  }));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const dialog = () => page.locator('[role="dialog"]');
  const openAi = async () => {
    // The card lives on the Files view; if the dialog closed onto another view, get back first.
    const filesTab = page.getByRole('button', { name: 'Files' });
    if (await page.getByText('Start with AI', { exact: false }).count() === 0) {
      await filesTab.click({ timeout: 10000 });
      await page.waitForTimeout(400);
    }
    await page.getByText('Start with AI', { exact: false }).first().click({ timeout: 10000 });
    await page.waitForTimeout(500);
  };
  // A point on the scrim, clear of the dialog: 40px in from the left, mid-height.
  const scrimClick = () => page.mouse.click(40, 470);

  // 1. Topic step: a real click on the scrim closes the dialog.
  await openAi();
  if (await dialog().count() !== 1) fail('the dialog did not open from the Start with AI card');
  else ok('dialog opened from the Start with AI card');
  await scrimClick();
  await page.waitForTimeout(400);
  if (await dialog().count() !== 0) fail('the topic step did not close on a real scrim click');
  else ok('a real scrim click closes the empty topic step');

  // 2. After drafting, the same click must leave the outline alone.
  await openAi();
  await page.getByLabel('Deck topic').fill('our Q3 results');
  await page.getByRole('button', { name: /Draft outline/ }).click();
  await page.getByText('Numbers', { exact: false }).first().waitFor({ timeout: 10000 });
  ok('outline drafted from the stubbed /api/llm');
  await scrimClick();
  await page.waitForTimeout(400);
  if (await dialog().count() !== 1) fail('a scrim click discarded the drafted outline');
  else ok('a real scrim click keeps the drafted outline');
  if (await page.getByText('Numbers', { exact: false }).count() === 0) fail('the outline content disappeared');
  else ok('the outline slides are still on screen');

  // 3. Escape is blocked once an outline exists — it would throw the draft away.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  if (await dialog().count() !== 1) fail('Escape closed the dialog and discarded the drafted outline');
  else ok('Escape does not dismiss a drafted outline');

  // 4. The close button is an explicit discard: it must close, unmount the scrim, and leave the editor
  //    clickable — a stray overlay over the editor is the bug this asserts away.
  const scrim = () => page.locator('.bg-scrim');
  const assertGone = async (when) => {
    await page.waitForTimeout(400);
    if (await dialog().count() !== 0) fail(`${when}: the dialog is still open`);
    else if (await scrim().count() !== 0) fail(`${when}: the scrim is still mounted`);
    else ok(`${when}: dialog and scrim are both gone`);
    // A click reaches the editor: the Files view answers it.
    await page.getByRole('button', { name: 'Files' }).click({ timeout: 5000 });
    if (await page.getByText('Start with AI', { exact: false }).count() === 0) fail(`${when}: a click no longer reaches the editor`);
    else ok(`${when}: a click reaches the editor`);
  };
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await assertGone('close button after drafting');

  // 5. Cancel closes the topic step, same contract.
  await openAi();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await assertGone('Cancel on the topic step');

  // 6. Escape closes an empty topic step, same contract.
  await openAi();
  await page.keyboard.press('Escape');
  await assertGone('Escape on the topic step');

} finally {
  await browser.close();
}
if (failures) {
  console.error(`\n${failures} step(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAI dialog dismissal contract holds.');
}
