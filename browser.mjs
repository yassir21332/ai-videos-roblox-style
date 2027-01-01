import puppeteer from 'puppeteer';
import { readFile } from 'node:fs/promises';

export async function openStage(style) {
  const c = style.caption;
  const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;width:720px;height:1280px;overflow:hidden}canvas{display:block}
body::after{content:"";position:fixed;inset:0;box-shadow:inset 0 0 220px rgba(0,0,0,.55)}
#cap{z-index:1;position:absolute;left:40px;right:40px;top:${c.y_percent}%;text-align:center;
font:900 ${c.size_px}px '${c.font}',sans-serif;color:${c.color};-webkit-text-stroke:8px ${c.stroke};paint-order:stroke fill}
</style><div id="cap"></div>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<script type="module" src="/runtime.js"></script>`;
  const browser = await puppeteer.launch({ args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 720, height: 1280 });
  await page.setRequestInterception(true);
  page.on('request', async req => {
    const url = new URL(req.url());
    // only local files: generated code gets no internet
    if (url.host !== 'stage.local') return req.abort();
    if (url.pathname === '/') return req.respond({ contentType: 'text/html', body: html });
    try {
      req.respond({ contentType: 'text/javascript', body: await readFile('.' + url.pathname) });
    } catch { req.respond({ status: 404 }); }
  });
  await page.goto('http://stage.local/');
  await page.waitForFunction('window.ready', { timeout: 60000 });
  return { browser, page };
}
