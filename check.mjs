// Crash check: builds one scene, plays 5 moments of it, returns the error text or null.
export async function checkScene(page, code, style) {
  const errors = [];
  const onError = m => m.type() === 'error' && errors.push(m.text());
  page.on('console', onError);
  let timer;
  try {
    const banned = code.match(/\b(import|require|fetch|document|window|eval|XMLHttpRequest)\b|Math\.random|while\s*\(\s*true/);
    if (banned) return 'Forbidden: ' + banned[0];
    const run = page.evaluate((code, style) => {
      window.loadScene(code, style);
      for (const p of [0, .25, .5, .75, 1]) window.frame(p * 6, p, 'test');
    }, code, style);
    await Promise.race([run, new Promise((_, no) => { timer = setTimeout(() => no(new Error('TIMEOUT: scene too heavy or infinite loop')), 60000); })]);
    return errors[0] || null;
  } catch (e) {
    return e.message;
  } finally {
    clearTimeout(timer);
    page.off('console', onError);
  }
}
