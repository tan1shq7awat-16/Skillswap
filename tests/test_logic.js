const SS = require('./logic.js');
const assert = require('assert');

const HOUR = 3600000;
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}

const NOW = new Date('2026-12-14T10:00:00+05:30');

function fresh() { return SS.seedData(NOW); }
function memberId(state, name) { return state.members.find(m => m.name.startsWith(name)).id; }
function offerByTitle(state, t) { return state.offers.find(o => o.title.indexOf(t) !== -1); }
function openSlots(state, offer) {
  return SS.slotsOf(offer, NOW).filter(s => s.available);
}
function plus(ms) { return new Date(NOW.getTime() + ms); }

/* ---------------- seed sanity ---------------- */
test('seed: at least 12 offers with all required fields', () => {
  const s = fresh();
  assert(s.offers.length >= 12, 'only ' + s.offers.length + ' offers');
  s.offers.forEach(o => {
    assert(o.title && o.mentorId && o.category && o.level, 'missing field on ' + o.title);
    assert([30, 60].includes(o.durationMins), 'bad duration ' + o.title);
    assert(o.cost >= 1 && o.cost <= 5, 'cost out of 1-5: ' + o.title);
    assert(o.slots.length >= 1, 'no slots ' + o.title);
  });
});

test('seed: every member balance is non-negative and reconciles', () => {
  const s = fresh();
  s.members.forEach(m => {
    const sum = s.ledger.filter(e => e.memberId === m.id).reduce((a, e) => a + e.amount, 0);
    const bal = SS.balanceOf(s, m.id);
    assert.strictEqual(bal, 10 + sum, m.name + ' does not reconcile');
    assert(bal >= 0, m.name + ' negative balance ' + bal);
  });
});

test('seed: one offer is fully booked and none of its slots are open', () => {
  const s = fresh();
  const full = s.offers.filter(o => SS.openSlotCount(o, NOW) === 0);
  assert(full.length >= 1, 'no fully booked offer in seed');
});

test('seed: nobody holds more than 3 active bookings', () => {
  const s = fresh();
  s.members.forEach(m => assert(SS.activeBookings(s, m.id).length <= 3, m.name + ' over the cap'));
});

test('seed: at least one slot is already in the past (for the past-block demo)', () => {
  const s = fresh();
  const past = s.offers.some(o => SS.slotsOf(o, NOW).some(x => x.past && !x.taken));
  assert(past, 'no past slot seeded');
});

/* ---------------- fresh start ---------------- */
test('fresh start: everyone is on exactly 10 credits with an empty ledger', () => {
  const s = SS.freshData(NOW);
  assert.strictEqual(s.members.length, 7);
  assert(s.offers.length >= 12, 'offers missing');
  assert.strictEqual(s.bookings.length, 0);
  assert.strictEqual(s.ledger.length, 0);
  s.members.forEach(m => {
    assert.strictEqual(SS.balanceOf(s, m.id), 10, m.name + ' not at 10');
    assert.strictEqual(SS.ledgerFor(s, m.id).length, 0);
  });
  s.offers.forEach(o => assert.strictEqual(o.ratings.length, 0, 'stray rating'));
  const open = s.offers.reduce((a, o) => a + SS.openSlotCount(o, NOW), 0);
  assert(open > 20, 'not enough open slots: ' + open);
});

test('fresh start: the first booking takes 3 credits to 7 and writes one row', () => {
  const s = SS.freshData(NOW);
  const offer = s.offers.find(o => o.cost === 3 && o.mentorId !== 'm1');
  const slot = SS.slotsOf(offer, NOW).find(x => x.available);
  const r = SS.bookSlot(s, 'm1', offer.id, slot.id, NOW);
  assert(r.ok, r.error);
  assert.strictEqual(SS.balanceOf(s, 'm1'), 7);
  assert.strictEqual(SS.ledgerFor(s, 'm1').length, 1);
  assert.strictEqual(SS.ledgerFor(s, offer.mentorId).length, 0, 'mentor paid too early');
});

test('fresh start still blocks a fully booked offer once its slots are gone', () => {
  const s = SS.freshData(NOW);
  const offer = s.offers.find(o => o.slots.length >= 2);
  const open = SS.slotsOf(offer, NOW).filter(x => x.available);
  open.forEach((sl, i) => {
    const learner = ['m2', 'm3', 'm4'][i % 3];
    if (learner === offer.mentorId) return;
    SS.bookSlot(s, learner, offer.id, sl.id, NOW);
  });
  const v = SS.offerView(s, offer, 'm5', NOW);
  assert.strictEqual(v.openSlots, 0);
  assert(v.fullyBooked);
});

/* ---------------- wallet ---------------- */
test('new member starts with exactly 10 credits and an empty ledger', () => {
  const s = fresh();
  s.members.push({ id: 'mx', name: 'Test Member', initials: 'TM' });
  assert.strictEqual(SS.balanceOf(s, 'mx'), 10);
  assert.strictEqual(SS.ledgerFor(s, 'mx').length, 0);
});

/* ---------------- booking ---------------- */
test('booking a 3-credit session from 10 leaves 7 and writes one ledger row', () => {
  const s = fresh();
  const m = memberId(s, 'Merin');
  const offer = offerByTitle(s, 'Python Basics');           // cost 3
  const slot = openSlots(s, offer)[0];
  const before = SS.balanceOf(s, m);
  const r = SS.bookSlot(s, m, offer.id, slot.id, NOW);
  assert(r.ok, r.error);
  assert.strictEqual(SS.balanceOf(s, m), before - 3);
  const rows = SS.ledgerFor(s, m).filter(e => e.bookingId === r.booking.id);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].amount, -3);
  assert.strictEqual(rows[0].type, 'booking');
  assert(/^BK-/.test(r.booking.id), 'booking id shape');
});

test('booking is blocked when credits are insufficient', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');                            // low balance
  const offer = offerByTitle(s, 'Data Structures');           // cost 5
  const slot = openSlots(s, offer)[0];
  // drain the wallet so the balance is below 5
  while (SS.balanceOf(s, m) >= 5) SS.addLedger(s, m, -1, 'booking', 'drain');
  const r = SS.bookSlot(s, m, offer.id, slot.id, NOW);
  assert(!r.ok);
  assert.strictEqual(r.code, 'credits');
});

test('booking your own offer is blocked', () => {
  const s = fresh();
  const m = memberId(s, 'Aravind');
  const offer = offerByTitle(s, 'Recursion');                 // Aravind teaches it
  const slot = openSlots(s, offer)[0];
  const r = SS.bookSlot(s, m, offer.id, slot.id, NOW);
  assert(!r.ok);
  assert.strictEqual(r.code, 'self');
});

test('booking a taken slot is blocked and the slot stays with its owner', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  const offer = offerByTitle(s, 'Python Basics');
  const taken = SS.slotsOf(offer, NOW).find(x => x.taken);
  const owner = taken.bookedBy;
  const r = SS.bookSlot(s, m, offer.id, taken.id, NOW);
  assert(!r.ok);
  assert.strictEqual(r.code, 'taken');
  assert.strictEqual(SS.slotsOf(offer, NOW).find(x => x.id === taken.id).bookedBy, owner);
});

test('a past slot cannot be booked', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  const offer = offerByTitle(s, 'Public Speaking');
  const past = SS.slotsOf(offer, NOW).find(x => x.past && !x.taken);
  assert(past, 'no past slot');
  const r = SS.bookSlot(s, m, offer.id, past.id, NOW);
  assert(!r.ok);
  assert.strictEqual(r.code, 'past');
});

test('a fourth active booking is blocked, and cancelling one frees the cap', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  // top up so credits are never the reason
  SS.addLedger(s, m, 40, 'earning', 'top up');
  const candidates = [];
  s.offers.forEach(o => {
    if (o.mentorId === m) return;
    SS.slotsOf(o, NOW).filter(x => x.available).forEach(sl => candidates.push([o, sl]));
  });
  const made = [];
  for (const [o, sl] of candidates) {
    if (made.length === 3) break;
    // skip overlapping picks
    const clash = made.some(b => {
      const aS = new Date(sl.startISO).getTime(), aE = aS + o.durationMins * 60000;
      const bS = new Date(b.startISO).getTime(), bE = bS + b.durationMins * 60000;
      return aS < bE && bS < aE;
    });
    if (clash) continue;
    const r = SS.bookSlot(s, m, o.id, sl.id, NOW);
    if (r.ok) made.push(r.booking);
  }
  assert.strictEqual(made.length, 3, 'could not make 3 bookings');
  const extra = candidates.find(([o, sl]) => SS.slotsOf(o, NOW).find(x => x.id === sl.id).available);
  const r4 = SS.bookSlot(s, m, extra[0].id, extra[1].id, NOW);
  assert(!r4.ok);
  assert.strictEqual(r4.code, 'limit');
  assert.strictEqual(SS.activeBookings(s, m).length, 3);

  SS.cancelBooking(s, m, made[0].id, NOW);
  assert.strictEqual(SS.activeBookings(s, m).length, 2);
  const r5 = SS.bookSlot(s, m, extra[0].id, extra[1].id, NOW);
  assert(r5.ok, 'booking after cancelling should work: ' + r5.error);
});

test('two sessions at overlapping times are blocked', () => {
  const s = fresh();
  const m = memberId(s, 'Gurkirat');
  SS.addLedger(s, m, 20, 'earning', 'top up');
  // find two different offers that share a start time
  const byStart = {};
  s.offers.forEach(o => {
    if (o.mentorId === m) return;
    SS.slotsOf(o, NOW).filter(x => x.available).forEach(sl => {
      (byStart[sl.startISO] = byStart[sl.startISO] || []).push([o, sl]);
    });
  });
  const pair = Object.values(byStart).find(list => list.length >= 2);
  assert(pair, 'seed has no overlapping slots to test with');
  const first = SS.bookSlot(s, m, pair[0][0].id, pair[0][1].id, NOW);
  assert(first.ok, first.error);
  const second = SS.bookSlot(s, m, pair[1][0].id, pair[1][1].id, NOW);
  assert(!second.ok);
  assert.strictEqual(second.code, 'overlap');
});

test('credits reach the mentor only on completion, never on booking', () => {
  const s = fresh();
  const learner = memberId(s, 'Zubeen');
  const mentor = memberId(s, 'Ritwik');
  SS.addLedger(s, learner, 20, 'earning', 'top up');
  const offer = offerByTitle(s, 'Resume');
  const slot = openSlots(s, offer)[0];
  const mentorBefore = SS.balanceOf(s, mentor);
  const r = SS.bookSlot(s, learner, offer.id, slot.id, NOW);
  assert(r.ok, r.error);
  assert.strictEqual(SS.balanceOf(s, mentor), mentorBefore, 'mentor credited too early');

  const early = SS.completeBooking(s, mentor, r.booking.id, NOW);
  assert(!early.ok, 'completing before the start time must fail');
  assert.strictEqual(early.code, 'early');

  const later = new Date(new Date(slot.startISO).getTime() + 60000);
  const done = SS.completeBooking(s, mentor, r.booking.id, later);
  assert(done.ok, done.error);
  assert.strictEqual(SS.balanceOf(s, mentor), mentorBefore + offer.cost);
  const row = SS.ledgerFor(s, mentor).find(e => e.bookingId === r.booking.id);
  assert(row && row.type === 'earning' && row.amount === offer.cost);
});

test('only the mentor can complete a session', () => {
  const s = fresh();
  const learner = memberId(s, 'Zubeen');
  const mentor = memberId(s, 'Ritwik');
  const offer = offerByTitle(s, 'Resume');
  const slot = openSlots(s, offer)[0];
  const r = SS.bookSlot(s, learner, offer.id, slot.id, NOW);
  assert(r.ok, r.error);
  const later = new Date(new Date(slot.startISO).getTime() + 60000);
  const wrong = SS.completeBooking(s, learner, r.booking.id, later);
  assert(!wrong.ok);
  assert.strictEqual(wrong.code, 'owner');
});

/* ---------------- cancellation ---------------- */
test('cancel 5 hours before start refunds 100% and frees the slot', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  const offer = offerByTitle(s, 'Python Basics');
  const slot = openSlots(s, offer)[0];
  const before = SS.balanceOf(s, m);
  const b = SS.bookSlot(s, m, offer.id, slot.id, NOW);
  assert(b.ok, b.error);
  const start = new Date(slot.startISO);
  const at = new Date(start.getTime() - 5 * HOUR);
  const r = SS.cancelBooking(s, m, b.booking.id, at);
  assert(r.ok, r.error);
  assert.strictEqual(r.pct, 100);
  assert.strictEqual(r.refund, 3);
  assert.strictEqual(SS.balanceOf(s, m), before, 'balance not restored');
  const reopened = SS.slotsOf(offer, at).find(x => x.id === slot.id);
  assert(reopened.available, 'slot was not freed');
  assert(SS.ledgerFor(s, m).some(e => e.type === 'refund' && e.bookingId === b.booking.id));
});

test('cancel 1 hour before start refunds 50% rounded down (3 credits -> 1)', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  const offer = offerByTitle(s, 'Python Basics');
  const slot = openSlots(s, offer)[0];
  const before = SS.balanceOf(s, m);
  const b = SS.bookSlot(s, m, offer.id, slot.id, NOW);
  assert(b.ok, b.error);
  const at = new Date(new Date(slot.startISO).getTime() - 1 * HOUR);
  const r = SS.cancelBooking(s, m, b.booking.id, at);
  assert(r.ok, r.error);
  assert.strictEqual(r.pct, 50);
  assert.strictEqual(r.refund, 1);
  assert.strictEqual(SS.balanceOf(s, m), before - 3 + 1);
});

test('exactly 2 hours before start counts as full refund', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  const offer = offerByTitle(s, 'Python Basics');
  const slot = openSlots(s, offer)[0];
  const b = SS.bookSlot(s, m, offer.id, slot.id, NOW);
  const at = new Date(new Date(slot.startISO).getTime() - 2 * HOUR);
  const r = SS.cancelBooking(s, m, b.booking.id, at);
  assert.strictEqual(r.pct, 100);
});

test('rounding is always down: 5 credits -> 2, 1 credit -> 0', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  SS.addLedger(s, m, 30, 'earning', 'top up');
  const a = offerByTitle(s, 'Data Structures');       // cost 5
  const sa = openSlots(s, a)[0];
  const b1 = SS.bookSlot(s, m, a.id, sa.id, NOW);
  assert(b1.ok, b1.error);
  const r1 = SS.cancelBooking(s, m, b1.booking.id, new Date(new Date(sa.startISO).getTime() - HOUR));
  assert.strictEqual(r1.refund, 2);

  const b2 = offerByTitle(s, 'Resume');               // cost 1
  const sb = openSlots(s, b2)[0];
  const bk = SS.bookSlot(s, m, b2.id, sb.id, NOW);
  assert(bk.ok, bk.error);
  const r2 = SS.cancelBooking(s, m, bk.booking.id, new Date(new Date(sb.startISO).getTime() - HOUR));
  assert.strictEqual(r2.refund, 0);
});

test('a cancelled session cannot be cancelled again or completed', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  const mentor = memberId(s, 'Ritwik');
  const offer = offerByTitle(s, 'Resume');
  const slot = openSlots(s, offer)[0];
  const b = SS.bookSlot(s, m, offer.id, slot.id, NOW);
  SS.cancelBooking(s, m, b.booking.id, NOW);
  const again = SS.cancelBooking(s, m, b.booking.id, NOW);
  assert(!again.ok);
  assert.strictEqual(again.code, 'status');
  const done = SS.completeBooking(s, mentor, b.booking.id, new Date(new Date(slot.startISO).getTime() + HOUR));
  assert(!done.ok);
  assert.strictEqual(done.code, 'cancelled');
  assert.strictEqual(SS.ledgerFor(s, mentor).filter(e => e.bookingId === b.booking.id && e.type === 'earning').length, 0);
});

test('a completed session cannot be cancelled', () => {
  const s = fresh();
  const learner = memberId(s, 'Zubeen');
  const mentor = memberId(s, 'Ritwik');
  const offer = offerByTitle(s, 'Resume');
  const slot = openSlots(s, offer)[0];
  const b = SS.bookSlot(s, learner, offer.id, slot.id, NOW);
  SS.completeBooking(s, mentor, b.booking.id, new Date(new Date(slot.startISO).getTime() + 60000));
  const r = SS.cancelBooking(s, learner, b.booking.id, new Date(new Date(slot.startISO).getTime() + 2 * HOUR));
  assert(!r.ok);
});

test('someone else cannot cancel your booking', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  const other = memberId(s, 'Aravind');
  const offer = offerByTitle(s, 'Resume');
  const slot = openSlots(s, offer)[0];
  const b = SS.bookSlot(s, m, offer.id, slot.id, NOW);
  const r = SS.cancelBooking(s, other, b.booking.id, NOW);
  assert(!r.ok);
  assert.strictEqual(r.code, 'owner');
});

/* ---------------- ratings ---------------- */
test('rating works once and updates the offer average', () => {
  const s = fresh();
  const learner = memberId(s, 'Zubeen');
  const mentor = memberId(s, 'Ritwik');
  const offer = offerByTitle(s, 'Resume');
  const slot = openSlots(s, offer)[0];
  const b = SS.bookSlot(s, learner, offer.id, slot.id, NOW);
  const early = SS.rateBooking(s, learner, b.booking.id, 5, NOW);
  assert(!early.ok, 'rating before completion must fail');
  SS.completeBooking(s, mentor, b.booking.id, new Date(new Date(slot.startISO).getTime() + 60000));
  const before = SS.avgRating(offer);
  const r = SS.rateBooking(s, learner, b.booking.id, 1, NOW);
  assert(r.ok, r.error);
  assert.notStrictEqual(SS.avgRating(offer), before);
  const twice = SS.rateBooking(s, learner, b.booking.id, 4, NOW);
  assert(!twice.ok);
  assert.strictEqual(twice.code, 'rated');
  assert.strictEqual(offer.ratings.length, (offer.ratings.length));
  const invalid = SS.rateBooking(s, learner, b.booking.id, 7, NOW);
  assert(!invalid.ok);
});

/* ---------------- marketplace ---------------- */
test('search matches title and mentor, filters combine, sorting works', () => {
  const s = fresh();
  const m = memberId(s, 'Zubeen');
  const byTitle = SS.searchOffers(s, m, { q: 'python' }, NOW);
  assert(byTitle.length >= 1 && byTitle.every(o => /python/i.test(o.title)));
  const byMentor = SS.searchOffers(s, m, { q: 'farhan' }, NOW);
  assert(byMentor.length >= 2 && byMentor.every(o => /farhan/i.test(o.mentorName)));
  const combo = SS.searchOffers(s, m, { q: '', category: 'Languages', level: 'Beginner', sort: 'cost-asc' }, NOW);
  assert(combo.every(o => o.category === 'Languages' && o.level === 'Beginner'));
  for (let i = 1; i < combo.length; i++) assert(combo[i].cost >= combo[i - 1].cost);
  const rated = SS.searchOffers(s, m, { sort: 'rating-desc' }, NOW);
  for (let i = 1; i < rated.length; i++) {
    const a = rated[i - 1].avgRating === null ? -1 : rated[i - 1].avgRating;
    const b = rated[i].avgRating === null ? -1 : rated[i].avgRating;
    assert(a >= b, 'rating sort broken');
  }
});

/* ---------------- mentor desk ---------------- */
test('offer creation rejects empty and invalid input', () => {
  const s = fresh();
  const m = memberId(s, 'Aravind');
  const future = new Date(NOW.getTime() + 48 * HOUR).toISOString();
  const base = { title: 'Typing Speed Drills', category: 'Career', level: 'Beginner', durationMins: 30, cost: 2, slots: [future] };
  assert(SS.createOffer(s, m, base, NOW).ok, 'valid offer rejected');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { title: '' }), NOW).code, 'title');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { category: 'Nope' }), NOW).code, 'category');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { level: 'Expert' }), NOW).code, 'level');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { durationMins: 45 }), NOW).code, 'duration');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { cost: 0 }), NOW).code, 'cost');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { cost: 6 }), NOW).code, 'cost');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { cost: 2.5 }), NOW).code, 'cost');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { slots: [] }), NOW).code, 'slots');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { slots: [new Date(NOW.getTime() - HOUR).toISOString()] }), NOW).code, 'slots');
  assert.strictEqual(SS.createOffer(s, m, Object.assign({}, base, { slots: [future, future] }), NOW).code, 'slots');
});

test('a new offer appears in the marketplace and can be booked by others', () => {
  const s = fresh();
  const mentor = memberId(s, 'Aravind');
  const learner = memberId(s, 'Merin');
  const future = new Date(NOW.getTime() + 72 * HOUR).toISOString();
  const made = SS.createOffer(s, mentor, {
    title: 'Typing Speed Drills', category: 'Career', level: 'Beginner', durationMins: 30, cost: 2, slots: [future]
  }, NOW);
  assert(made.ok, made.error);
  const listed = SS.searchOffers(s, learner, { q: 'speed drills' }, NOW);
  assert.strictEqual(listed.length, 1);
  const r = SS.bookSlot(s, learner, made.offer.id, made.offer.slots[0].id, NOW);
  assert(r.ok, r.error);
  const mine = SS.myOffers(s, mentor, NOW).find(o => o.title === 'Typing Speed Drills');
  assert.strictEqual(mine.openSlots, 0);
  assert(mine.fullyBooked);
});

test('mentor sees bookings sorted by start time', () => {
  const s = fresh();
  const m = memberId(s, 'Ritwik');
  const list = SS.bookingsForMentor(s, m);
  for (let i = 1; i < list.length; i++) {
    assert(new Date(list[i - 1].startISO) <= new Date(list[i].startISO));
  }
});

/* ---------------- integrity + persistence ---------------- */
test('balance reconciles with the ledger after a full booking/cancel/complete cycle', () => {
  const s = fresh();
  const learner = memberId(s, 'Zubeen');
  const mentor = memberId(s, 'Ritwik');
  SS.addLedger(s, learner, 20, 'earning', 'top up');
  const offer = offerByTitle(s, 'Resume');
  const slots = openSlots(s, offer);
  const b1 = SS.bookSlot(s, learner, offer.id, slots[0].id, NOW);
  SS.cancelBooking(s, learner, b1.booking.id, new Date(new Date(slots[0].startISO).getTime() - 6 * HOUR));
  const b2 = SS.bookSlot(s, learner, offer.id, slots[1].id, NOW);
  SS.completeBooking(s, mentor, b2.booking.id, new Date(new Date(slots[1].startISO).getTime() + HOUR));
  [learner, mentor].forEach(id => {
    const sum = s.ledger.filter(e => e.memberId === id).reduce((a, e) => a + e.amount, 0);
    assert.strictEqual(SS.balanceOf(s, id), 10 + sum);
  });
});

test('state survives a serialize/deserialize round trip', () => {
  const s = fresh();
  const learner = memberId(s, 'Zubeen');
  const offer = offerByTitle(s, 'Resume');
  const slot = openSlots(s, offer)[0];
  const b = SS.bookSlot(s, learner, offer.id, slot.id, NOW);
  const copy = SS.deserialize(SS.serialize(s));
  assert(copy, 'deserialize returned null');
  assert.strictEqual(SS.balanceOf(copy, learner), SS.balanceOf(s, learner));
  assert.strictEqual(SS.bookingById(copy, b.booking.id).status, 'Booked');
  assert.strictEqual(SS.slotsOf(SS.offerById(copy, offer.id), NOW).find(x => x.id === slot.id).bookedBy, learner);
});

test('corrupt or wrong-schema storage is rejected instead of crashing', () => {
  assert.strictEqual(SS.deserialize('not json'), null);
  assert.strictEqual(SS.deserialize(JSON.stringify({ schema: 99, members: [] })), null);
});

test('data saved by an older build is rejected, so the new seed loads', () => {
  const old = JSON.stringify({ schema: SS.SCHEMA - 1, members: [{ id: 'm1', name: 'Aarav Mehta' }], offers: [], bookings: [], ledger: [] });
  assert.strictEqual(SS.deserialize(old), null, 'old build data must not load');
  const current = SS.deserialize(SS.serialize(SS.seedData(NOW)));
  assert(current, 'current schema must load');
  assert.strictEqual(current.members[0].name, 'Tanvi Deshmukh');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
