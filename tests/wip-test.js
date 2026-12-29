const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:8765/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Recruiter WIP' }).click();
  const wipNames = await page.locator('.project-button').allTextContents();
  await page.getByRole('button', { name: /Role fit & availability/ }).click();
  const dossierText = await page.locator('.dossier').innerText();
  console.log(JSON.stringify({
    errors,
    wipCount: wipNames.length,
    hasGoal: dossierText.includes('GOAL'),
    hasProgress: dossierText.includes('CURRENT PROGRESS'),
    hasEvidence: dossierText.includes('EVIDENCE'),
    horizontalOverflow: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  }));
  await browser.close();
})();
