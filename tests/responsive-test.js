const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const viewports = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'laptop', width: 1024, height: 768 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'mobile', width: 390, height: 844 },
    { name: 'small-mobile', width: 320, height: 568 }
  ];

  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport });
    await page.goto('http://127.0.0.1:8765/', { waitUntil: 'domcontentloaded' });
    const report = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      bodyWidth: document.body.getBoundingClientRect().width,
      projectButtons: [...document.querySelectorAll('.project-button')].map(el => ({
        width: Math.round(el.getBoundingClientRect().width),
        height: Math.round(el.getBoundingClientRect().height)
      })),
      dossierWidth: Math.round(document.querySelector('.dossier').getBoundingClientRect().width),
      clippedText: [...document.querySelectorAll('h1,h2,.project-button,.description')].filter(el =>
        el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2
      ).map(el => el.className || el.tagName)
    }));
    console.log(viewport.name, JSON.stringify(report));
    await page.close();
  }
  await browser.close();
})();
