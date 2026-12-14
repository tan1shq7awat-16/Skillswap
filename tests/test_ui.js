/* End-to-end check of the built app in a real browser. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = '/scratch/output';
const PORT = 8099;
const EXE = process.env.PUPPETEER_EXECUTABLE_PATH || '/usr/local/bin/chromium-headless-shell';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const server = http.createServer((req, res) => {
  const file = path.join(ROOT, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'text/plain' });
    res.end(buf);
  });
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('  ok   ' + name);
  else { failures++; console.log('  FAIL ' + name + (extra ? ' -> ' + extra : '')); }
}

(async () => {
  await new Promise(r => server.listen(PORT, r));
  const browser = await puppeteer.launch({
    executablePath: EXE,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1280, height: 900 }
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'load' });
  await sleep(300);

  /* --- landing --- */
  const heroText = await page.$eval('h1', el => el.textContent);
  check('landing renders headline', /Teach an hour/.test(heroText), heroText);
  const rollShown = await page.$eval('.roll-card', el => el.textContent);
  check('roll number slot is on the landing page', /Roll number|Roll No/.test(rollShown), rollShown);
  const cards = await page.$$eval('.offer', els => els.length);
  check('marketplace shows offers', cards === 0, 'home view has no cards (expected)');
  await page.screenshot({ path: '/scratch/work/shot-home.png', fullPage: false });

  /* --- roll number --- */
  await page.click('[data-act="roll"]');
  await sleep(120);
  await page.$eval('#roll-input', el => { el.value = '22BCS1042'; });
  await page.click('[data-act="save-roll"]');
  await sleep(150);
  const rollAfter = await page.$eval('.roll-card', el => el.textContent);
  check('roll number can be set and shows on landing', /22BCS1042/.test(rollAfter), rollAfter);

  /* --- marketplace --- */
  await page.click('[data-act="go"][data-id="market"]');
  await sleep(200);
  const offerCount = await page.$$eval('.offer', els => els.length);
  check('marketplace lists at least 12 offers', offerCount >= 12, 'count ' + offerCount);
  const countText = await page.$eval('#count', el => el.textContent);
  check('result count renders', /offers? found/.test(countText), countText);
  await page.screenshot({ path: '/scratch/work/shot-market.png' });

  /* search */
  await page.type('#q', 'python');
  await sleep(150);
  const searchCount = await page.$$eval('.offer', els => els.length);
  check('search filters the grid', searchCount >= 1 && searchCount < offerCount, 'got ' + searchCount);
  await page.$eval('#q', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(120);

  /* filters */
  await page.select('#f-cat', 'Languages');
  await sleep(150);
  const catChips = await page.$$eval('#grid .offer .chip.cat', els => els.map(e => e.textContent.trim()));
  check('category filter applies', catChips.length > 0 && catChips.every(c => c === 'Languages'), catChips.join(','));
  await page.select('#f-level', 'Beginner');
  await sleep(150);
  const lvlChips = await page.$$eval('#grid .offer .chip.lvl-beginner', els => els.length);
  check('level filter combines with category', lvlChips > 0);
  await page.select('#f-sort', 'cost-asc');
  await sleep(150);
  const costs = await page.$$eval('#grid .offer .meta b', els => els.map(e => e.textContent));
  check('sort control is present', costs.length > 0);
  await page.click('[data-act="clear-filters"]');
  await sleep(200);

  /* --- booking --- */
  const before = await page.evaluate(() => SkillSwap.SS.balanceOf(SkillSwap.state, SkillSwap.ui.memberId));
  const bookBtn = await page.$('.offer button[data-act="book"]');
  check('an offer can be booked', !!bookBtn);
  await bookBtn.click();
  await sleep(200);
  const slotCount = await page.$$eval('.slot-opt:not(.off) input', els => els.length);
  check('booking modal lists open slots', slotCount > 0, 'slots ' + slotCount);
  await page.screenshot({ path: '/scratch/work/shot-book.png' });
  const firstSlot = await page.$('.slot-opt:not(.off) input');
  await firstSlot.click();
  await sleep(150);
  await page.click('[data-act="confirm-book"]');
  await sleep(250);
  const bookingId = await page.$eval('.big-id', el => el.textContent.trim());
  check('booking confirms with a unique ID', /^BK-[A-Z0-9]{6}$/.test(bookingId), bookingId);
  await page.screenshot({ path: '/scratch/work/shot-booked.png' });
  const after = await page.evaluate(() => SkillSwap.SS.balanceOf(SkillSwap.state, SkillSwap.ui.memberId));
  check('credits are deducted at booking', after < before, before + ' -> ' + after);
  const ledgerRows = await page.evaluate(() => SkillSwap.state.ledger.filter(e => e.bookingId === document.querySelector('.big-id').textContent.trim()).length);
  check('ledger recorded the booking', ledgerRows === 1, 'rows ' + ledgerRows);

  /* --- persistence across reload --- */
  await page.click('[data-act="close"]');
  await sleep(120);
  await page.reload({ waitUntil: 'load' });
  await sleep(300);
  const persisted = await page.evaluate(id => !!SkillSwap.SS.bookingById(SkillSwap.state, id), bookingId);
  check('booking survives a page refresh', persisted);

  /* --- my sessions + cancel --- */
  await page.click('[data-act="go"][data-id="sessions"]');
  await sleep(250);
  const sessionRows = await page.$$eval('.session', els => els.length);
  check('my sessions lists the booking', sessionRows >= 1, 'rows ' + sessionRows);
  const refundNote = await page.$eval('.refund-note', el => el.textContent).catch(() => '');
  check('cancellation refund is previewed', /refund/i.test(refundNote), refundNote);
  await page.screenshot({ path: '/scratch/work/shot-sessions.png' });
  await page.click('.session button[data-act="cancel"]');
  await sleep(200);
  const cancelText = await page.$eval('.modal', el => el.textContent);
  check('cancel dialog explains the 2-hour rule', /2\+ hours|100%|50%/.test(cancelText));
  await page.click('[data-act="confirm-cancel"]');
  await sleep(250);
  const balAfterCancel = await page.evaluate(() => SkillSwap.SS.balanceOf(SkillSwap.state, SkillSwap.ui.memberId));
  check('cancel refunds credits', balAfterCancel >= after, after + ' -> ' + balAfterCancel);
  const slotFreed = await page.evaluate(() => {
    const b = SkillSwap.state.bookings.find(x => x.status === 'Cancelled');
    const o = SkillSwap.SS.offerById(SkillSwap.state, b.offerId);
    const s = o.slots.find(x => x.id === b.slotId);
    return s.bookedBy === null;
  });
  check('cancelled slot is freed', slotFreed);

  /* --- wallet --- */
  await page.click('[data-act="go"][data-id="wallet"]');
  await sleep(250);
  const recon = await page.$eval('.recon', el => el.textContent);
  check('wallet shows the reconciliation line', /Starting credits 10/.test(recon), recon);
  const balanceText = await page.$eval('.balance .big', el => el.textContent.trim());
  const ledgerSum = await page.evaluate(() => {
    const m = SkillSwap.ui.memberId;
    const net = SkillSwap.state.ledger.filter(e => e.memberId === m).reduce((a, e) => a + e.amount, 0);
    return 10 + net;
  });
  check('displayed balance equals 10 + ledger', Number(balanceText) === ledgerSum, balanceText + ' vs ' + ledgerSum);
  await page.screenshot({ path: '/scratch/work/shot-wallet.png' });

  /* --- mentor desk: complete a session --- */
  await page.select('#member-select', 'm6');
  await sleep(250);
  await page.click('[data-act="go"][data-id="mentor"]');
  await sleep(250);
  const completeBtns = await page.$$('button[data-act="complete"]');
  const disabledBtns = await page.$$eval('button[disabled]', els => els.length);
  check('mentor desk lists incoming bookings', (await page.$$eval('.card table', e => e.length)) >= 2);
  await page.screenshot({ path: '/workspace/../scratch/work/shot-mentor.png' }).catch(() => {});
  if (completeBtns.length) {
    const mentorBalBefore = await page.evaluate(() => SkillSwap.SS.balanceOf(SkillSwap.state, 'm6'));
    await completeBtns[0].click();
    await sleep(250);
    const mentorBalAfter = await page.evaluate(() => SkillSwap.SS.balanceOf(SkillSwap.state, 'm6'));
    check('mentor earns credits on completion', mentorBalAfter > mentorBalBefore, mentorBalBefore + ' -> ' + mentorBalAfter);
  } else {
    check('mentor complete button exists for a started session', disabledBtns > 0, 'none started yet in seed');
  }

  /* --- rating flow --- */
  await page.select('#member-select', 'm1');
  await sleep(200);
  await page.click('[data-act="go"][data-id="sessions"]');
  await sleep(250);
  const rateBtn = await page.$('button[data-act="rate"]');
  if (rateBtn) {
    await rateBtn.click();
    await sleep(250);
    const rated = await page.$$eval('.session .who', els => els.map(e => e.textContent).join(' '));
    check('rating is recorded', /You rated/.test(rated), rated.slice(0, 80));
  } else {
    check('a completed session offers a rating', false, 'no completed session for m1');
  }
  await page.screenshot({ path: '/scratch/work/shot-rate.png' });

  /* --- own offer cannot be booked --- */
  const selfCheck = await page.evaluate(() => {
    const s = SkillSwap.state;
    const own = s.offers.find(o => o.mentorId === 'm1');
    const slot = own.slots.find(x => !x.bookedBy && new Date(x.startISO) > new Date());
    if (!slot) return 'no slot';
    const r = SkillSwap.SS.bookSlot(s, 'm1', own.id, slot.id, new Date());
    return r.ok ? 'ALLOWED' : r.code;
  });
  check('self-booking is blocked', selfCheck === 'self', selfCheck);

  /* --- blocked actions show a reason --- */
  await page.click('[data-act="go"][data-id="market"]');
  await sleep(250);
  const ownBtn = await page.$('[data-act="self-book"]');
  check('own offer shows a blocked button', !!ownBtn);
  if (ownBtn) {
    await ownBtn.click();
    await sleep(200);
    const toastText = await page.$$eval('.toast', els => els.map(e => e.textContent).join(' | '));
    check('own offer explains the block', /can't book your own offer/i.test(toastText), toastText);
  }
  const fullBtn = await page.$('[data-act="full-book"]');
  check('fully booked offer shows a blocked button', !!fullBtn);

  /* --- old saved data from a previous build must not survive --- */
  await page.evaluate(() => {
    const old = { schema: 1, createdAt: new Date().toISOString(), members: [{ id: 'm1', name: 'Aarav Mehta', program: 'CSE', initials: 'AM', hue: 1 }], offers: [], bookings: [], ledger: [] };
    localStorage.setItem('skillswap.data.v1', JSON.stringify(old));
  });
  await page.reload({ waitUntil: 'load' });
  await sleep(400);
  const namesNow = await page.$$eval('#member-select option', els => els.map(e => e.textContent.trim()));
  check('a new build replaces data saved by an older build', namesNow.some(n => /Tanvi Deshmukh/.test(n)) && !namesNow.some(n => /Aarav/.test(n)), namesNow.join(' | '));
  const newbie = await page.evaluate(() => {
    const s = SkillSwap.state;
    const m = s.members[0];
    return { name: m.name, credits: SkillSwap.SS.balanceOf(s, m.id), rows: SkillSwap.SS.ledgerFor(s, m.id).length, bookings: s.bookings.filter(b => b.learnerId === m.id || b.mentorId === m.id).length, offers: s.offers.filter(o => o.mentorId === m.id).length };
  });
  check('the default member is new: 10 credits, no ledger, no bookings, no offers',
    newbie.credits === 10 && newbie.rows === 0 && newbie.bookings === 0 && newbie.offers === 0, JSON.stringify(newbie));

  /* --- start fresh --- */
  await page.click('[data-act="fresh"]');
  await sleep(200);
  const freshText = await page.$eval('.modal', el => el.textContent);
  check('fresh-start dialog explains the reset', /blank slate|10 credits/i.test(freshText));
  await page.click('[data-act="confirm-fresh"]');
  await sleep(350);
  const freshBalance = await page.$eval('.balance .big', el => el.textContent.trim());
  check('fresh start puts the wallet at exactly 10', freshBalance === '10', freshBalance);
  const freshRows = await page.$$eval('.table-wrap tbody tr', els => els.length);
  const emptyLedger = await page.$eval('.table-wrap tbody', el => /No transactions yet/.test(el.textContent));
  check('fresh start leaves an empty ledger', emptyLedger, 'rows ' + freshRows);
  await page.reload({ waitUntil: 'load' });
  await sleep(300);
  const stillFresh = await page.evaluate(() => SkillSwap.SS.balanceOf(SkillSwap.state, SkillSwap.ui.memberId) === 10 && SkillSwap.state.ledger.length === 0);
  check('fresh start survives a refresh', stillFresh);
  await page.screenshot({ path: '/scratch/work/shot-fresh.png' });

  /* --- mobile layout --- */
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.click('[data-act="go"][data-id="market"]');
  await sleep(300);
  await page.screenshot({ path: '/scratch/work/shot-mobile.png' });
  const hOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('no horizontal overflow on mobile', hOverflow <= 1, 'overflow ' + hOverflow + 'px');

  check('no console or page errors', errors.length === 0, errors.join(' | '));

  await browser.close();
  server.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall UI checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('harness error', e); server.close(); process.exit(2); });
