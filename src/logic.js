/* SkillSwap — business logic. No DOM here: every rule lives in this file so the
   wallet, ledger, marketplace and mentor desk can never disagree. */
var SS = (function () {
  'use strict';

  var START_CREDITS = 10;
  var MAX_ACTIVE = 3;
  var FULL_REFUND_HOURS = 2;
  var DURATIONS = [30, 60];
  var LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
  var CATEGORIES = ['Programming', 'Mathematics', 'Languages', 'Design', 'Music', 'Career', 'Exam Prep', 'Sports'];
  var STORAGE_KEY = 'skillswap.data.v1';
  var SCHEMA = 2;   /* bump: forces a re-seed when the saved data is from an older build */

  function nowISO() { return new Date().toISOString(); }

  function fail(error, code) { return { ok: false, error: error, code: code || 'invalid' }; }

  function rid(prefix, len) {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < (len || 6); i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return (prefix || '') + s;
  }

  function memberById(state, id) {
    for (var i = 0; i < state.members.length; i++) if (state.members[i].id === id) return state.members[i];
    return null;
  }
  function offerById(state, id) {
    for (var i = 0; i < state.offers.length; i++) if (state.offers[i].id === id) return state.offers[i];
    return null;
  }
  function bookingById(state, id) {
    for (var i = 0; i < state.bookings.length; i++) if (state.bookings[i].id === id) return state.bookings[i];
    return null;
  }
  function memberName(state, id) {
    var m = memberById(state, id);
    return m ? m.name : 'Unknown member';
  }

  /* ---------- wallet ---------- */

  function balanceOf(state, memberId) {
    var sum = 0;
    for (var i = 0; i < state.ledger.length; i++) {
      if (state.ledger[i].memberId === memberId) sum += state.ledger[i].amount;
    }
    return START_CREDITS + sum;
  }

  function ledgerFor(state, memberId) {
    return state.ledger
      .filter(function (e) { return e.memberId === memberId; })
      .sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
  }

  function addLedger(state, memberId, amount, type, note, bookingId, at) {
    var entry = {
      id: rid('TX-'),
      memberId: memberId,
      amount: amount,
      type: type,
      note: note,
      bookingId: bookingId || null,
      at: at || nowISO()
    };
    state.ledger.push(entry);
    entry.balanceAfter = balanceOf(state, memberId);
    return entry;
  }

  function walletSummary(state, memberId) {
    var entries = ledgerFor(state, memberId);
    var earned = 0, spent = 0, refunded = 0, bonus = 0;
    entries.forEach(function (e) {
      if (e.type === 'earning') earned += e.amount;
      else if (e.type === 'booking') spent += -e.amount;
      else if (e.type === 'refund') refunded += e.amount;
      else if (e.type === 'bonus') bonus += e.amount;
    });
    return {
      balance: balanceOf(state, memberId),
      starting: START_CREDITS,
      net: entries.reduce(function (a, e) { return a + e.amount; }, 0),
      earned: earned,
      spent: spent,
      refunded: refunded,
      bonus: bonus,
      entries: entries
    };
  }

  /* ---------- offers ---------- */

  function slotsOf(offer, now) {
    now = now || new Date();
    return offer.slots.map(function (s) {
      var start = new Date(s.startISO);
      return {
        id: s.id,
        startISO: s.startISO,
        start: start,
        past: start.getTime() <= now.getTime(),
        taken: !!s.bookedBy,
        bookedBy: s.bookedBy || null,
        bookingId: s.bookingId || null,
        available: !s.bookedBy && start.getTime() > now.getTime()
      };
    }).sort(function (a, b) { return a.start - b.start; });
  }

  function openSlotCount(offer, now) {
    return slotsOf(offer, now).filter(function (s) { return s.available; }).length;
  }

  function avgRating(offer) {
    var r = offer.ratings || [];
    if (!r.length) return null;
    return r.reduce(function (a, b) { return a + b.stars; }, 0) / r.length;
  }

  function offerView(state, offer, memberId, now) {
    var open = openSlotCount(offer, now);
    return {
      id: offer.id,
      title: offer.title,
      category: offer.category,
      level: offer.level,
      durationMins: offer.durationMins,
      cost: offer.cost,
      description: offer.description || '',
      mentorId: offer.mentorId,
      mentorName: memberName(state, offer.mentorId),
      openSlots: open,
      totalSlots: offer.slots.length,
      fullyBooked: open === 0,
      avgRating: avgRating(offer),
      ratingCount: (offer.ratings || []).length,
      isMine: offer.mentorId === memberId
    };
  }

  function searchOffers(state, memberId, opts, now) {
    opts = opts || {};
    now = now || new Date();
    var q = (opts.q || '').trim().toLowerCase();
    var cat = opts.category || 'All';
    var level = opts.level || 'All';
    var sort = opts.sort || 'rating-desc';

    var list = state.offers.map(function (o) { return offerView(state, o, memberId, now); });

    if (q) {
      list = list.filter(function (o) {
        return o.title.toLowerCase().indexOf(q) !== -1 || o.mentorName.toLowerCase().indexOf(q) !== -1;
      });
    }
    if (cat !== 'All') list = list.filter(function (o) { return o.category === cat; });
    if (level !== 'All') list = list.filter(function (o) { return o.level === level; });

    var rate = function (o) { return o.avgRating === null ? -1 : o.avgRating; };
    if (sort === 'cost-asc') list.sort(function (a, b) { return a.cost - b.cost || rate(b) - rate(a); });
    else if (sort === 'cost-desc') list.sort(function (a, b) { return b.cost - a.cost || rate(b) - rate(a); });
    else if (sort === 'rating-asc') list.sort(function (a, b) { return rate(a) - rate(b) || a.cost - b.cost; });
    else list.sort(function (a, b) { return rate(b) - rate(a) || a.cost - b.cost; });

    return list;
  }

  function myOffers(state, memberId, now) {
    return state.offers
      .filter(function (o) { return o.mentorId === memberId; })
      .map(function (o) { return offerView(state, o, memberId, now); });
  }

  function recommendations(state, memberId, now) {
    var cats = {};
    state.bookings.forEach(function (b) {
      if (b.learnerId === memberId && b.status !== 'Cancelled') cats[b.category] = (cats[b.category] || 0) + 1;
    });
    var ranked = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; });
    if (!ranked.length) return [];
    var list = searchOffers(state, memberId, { sort: 'rating-desc' }, now)
      .filter(function (o) { return ranked.indexOf(o.category) !== -1 && !o.isMine && !o.fullyBooked; });
    return list.slice(0, 3);
  }

  /* ---------- bookings ---------- */

  function activeBookings(state, memberId) {
    return state.bookings.filter(function (b) { return b.learnerId === memberId && b.status === 'Booked'; });
  }

  function bookingsForLearner(state, memberId) {
    return state.bookings
      .filter(function (b) { return b.learnerId === memberId; })
      .sort(function (a, b) { return new Date(b.startISO) - new Date(a.startISO); });
  }

  function bookingsForMentor(state, memberId) {
    return state.bookings
      .filter(function (b) { return b.mentorId === memberId; })
      .sort(function (a, b) { return new Date(a.startISO) - new Date(b.startISO); });
  }

  function overlaps(aStart, aMins, bStart, bMins) {
    var aS = aStart.getTime(), aE = aS + aMins * 60000;
    var bS = bStart.getTime(), bE = bS + bMins * 60000;
    return aS < bE && bS < aE;
  }

  /* Every booking block lives here, in one order. */
  function validateBooking(state, memberId, offerId, slotId, now) {
    now = now || new Date();
    if (!memberById(state, memberId)) return fail('Pick a demo member first.', 'member');
    var offer = offerById(state, offerId);
    if (!offer) return fail('That offer no longer exists.', 'offer');
    if (offer.mentorId === memberId) return fail("You can't book your own offer. Switch member to book it.", 'self');
    var slot = null;
    for (var i = 0; i < offer.slots.length; i++) if (offer.slots[i].id === slotId) slot = offer.slots[i];
    if (!slot) return fail('Choose a time slot to book.', 'slot');
    var start = new Date(slot.startISO);
    if (start.getTime() <= now.getTime()) return fail('That slot is in the past. Pick an upcoming slot.', 'past');
    if (slot.bookedBy) return fail('That slot is already taken. Pick another slot.', 'taken');
    var active = activeBookings(state, memberId);
    if (active.length >= MAX_ACTIVE) {
      return fail('Booking limit reached: you already have 3 active bookings. Cancel one first.', 'limit');
    }
    var clash = active.some(function (b) { return overlaps(start, offer.durationMins, new Date(b.startISO), b.durationMins); });
    if (clash) return fail('You already have a session that overlaps this time.', 'overlap');
    var bal = balanceOf(state, memberId);
    if (bal < offer.cost) {
      return fail('Not enough credits: this session costs ' + offer.cost + ' and your balance is ' + bal + '.', 'credits');
    }
    return { ok: true, offer: offer, slot: slot, start: start, cost: offer.cost };
  }

  function bookSlot(state, memberId, offerId, slotId, now) {
    now = now || new Date();
    var check = validateBooking(state, memberId, offerId, slotId, now);
    if (!check.ok) return check;
    var offer = check.offer, slot = check.slot;

    var id = rid('BK-');
    while (bookingById(state, id)) id = rid('BK-');

    var booking = {
      id: id,
      offerId: offer.id,
      slotId: slot.id,
      learnerId: memberId,
      mentorId: offer.mentorId,
      title: offer.title,
      category: offer.category,
      startISO: slot.startISO,
      durationMins: offer.durationMins,
      cost: offer.cost,
      status: 'Booked',
      createdAt: nowISO(),
      refund: 0,
      rating: null
    };
    state.bookings.push(booking);
    slot.bookedBy = memberId;
    slot.bookingId = id;
    addLedger(state, memberId, -offer.cost, 'booking',
      'Booked "' + offer.title + '" with ' + memberName(state, offer.mentorId), id);
    return { ok: true, booking: booking, balance: balanceOf(state, memberId) };
  }

  function refundQuote(booking, now) {
    now = now || new Date();
    var hours = (new Date(booking.startISO) - now) / 3600000;
    var pct = hours >= FULL_REFUND_HOURS ? 100 : 50;
    var refund = pct === 100 ? booking.cost : Math.floor(booking.cost / 2);
    return { pct: pct, refund: refund, hours: hours, full: pct === 100 };
  }

  function cancelBooking(state, memberId, bookingId, now) {
    now = now || new Date();
    var b = bookingById(state, bookingId);
    if (!b) return fail('Booking not found.', 'notfound');
    if (b.learnerId !== memberId) return fail('This booking belongs to another member.', 'owner');
    if (b.status !== 'Booked') return fail('Only a Booked session can be cancelled — this one is ' + b.status + '.', 'status');
    var q = refundQuote(b, now);
    b.status = 'Cancelled';
    b.cancelledAt = nowISO();
    b.refund = q.refund;
    b.refundPct = q.pct;

    var offer = offerById(state, b.offerId);
    if (offer) {
      offer.slots.forEach(function (s) {
        if (s.bookingId === b.id) { s.bookedBy = null; s.bookingId = null; }
      });
    }
    addLedger(state, memberId, q.refund, 'refund',
      q.pct + '% refund for ' + b.id + ' (' + b.title + ')', b.id);
    return { ok: true, booking: b, refund: q.refund, pct: q.pct };
  }

  function completeBooking(state, memberId, bookingId, now) {
    now = now || new Date();
    var b = bookingById(state, bookingId);
    if (!b) return fail('Booking not found.', 'notfound');
    if (b.mentorId !== memberId) return fail('Only the mentor of this session can mark it completed.', 'owner');
    if (b.status === 'Cancelled') return fail("A cancelled session can't be marked completed.", 'cancelled');
    if (b.status !== 'Booked') return fail('This session is already ' + b.status + '.', 'status');
    if (new Date(b.startISO).getTime() > now.getTime()) {
      return fail('You can mark this session completed only after its start time.', 'early');
    }
    b.status = 'Completed';
    b.completedAt = nowISO();
    addLedger(state, memberId, b.cost, 'earning',
      'Taught "' + b.title + '" to ' + memberName(state, b.learnerId) + ' (' + b.id + ')', b.id);
    return { ok: true, booking: b, balance: balanceOf(state, memberId) };
  }

  function rateBooking(state, memberId, bookingId, stars, now) {
    now = now || new Date();
    var b = bookingById(state, bookingId);
    if (!b) return fail('Booking not found.', 'notfound');
    if (b.learnerId !== memberId) return fail('You can only rate your own sessions.', 'owner');
    if (b.status !== 'Completed') return fail('You can rate a session only after it is completed.', 'status');
    if (b.rating) return fail('You have already rated this session.', 'rated');
    var n = Number(stars);
    if (!(n >= 1 && n <= 5) || Math.floor(n) !== n) return fail('Choose a rating from 1 to 5 stars.', 'stars');
    b.rating = { stars: n, at: nowISO() };
    var offer = offerById(state, b.offerId);
    if (offer) {
      offer.ratings = offer.ratings || [];
      offer.ratings.push({ memberId: memberId, stars: n, bookingId: b.id, at: nowISO() });
    }
    return { ok: true, booking: b, avgRating: offer ? avgRating(offer) : null };
  }

  /* ---------- mentor desk ---------- */

  function createOffer(state, memberId, input, now) {
    now = now || new Date();
    if (!memberById(state, memberId)) return fail('Pick a demo member first.', 'member');
    var title = (input.title || '').trim();
    if (title.length < 3) return fail('Enter a skill title of at least 3 characters.', 'title');
    if (title.length > 60) return fail('Keep the title under 60 characters.', 'title');
    if (CATEGORIES.indexOf(input.category) === -1) return fail('Choose a category.', 'category');
    if (LEVELS.indexOf(input.level) === -1) return fail('Choose a level (Beginner, Intermediate or Advanced).', 'level');
    var dur = Number(input.durationMins);
    if (DURATIONS.indexOf(dur) === -1) return fail('Duration must be 30 or 60 minutes.', 'duration');
    var cost = Number(input.cost);
    if (!(cost >= 1 && cost <= 5) || Math.floor(cost) !== cost) {
      return fail('Credit cost must be a whole number from 1 to 5.', 'cost');
    }
    var slots = (input.slots || []).filter(function (s) { return !!s; });
    if (!slots.length) return fail('Add at least one time slot for this offer.', 'slots');
    var seen = {};
    var made = [];
    for (var i = 0; i < slots.length; i++) {
      var d = new Date(slots[i]);
      if (isNaN(d.getTime())) return fail('One of the time slots is not a valid date.', 'slots');
      if (d.getTime() <= now.getTime()) return fail('Every slot must be in the future.', 'slots');
      if (seen[d.toISOString()]) return fail('You added the same slot twice.', 'slots');
      seen[d.toISOString()] = true;
      made.push({ id: rid('SL-'), startISO: d.toISOString(), bookedBy: null, bookingId: null });
    }
    var offer = {
      id: rid('OF-'),
      mentorId: memberId,
      title: title,
      category: input.category,
      level: input.level,
      durationMins: dur,
      cost: cost,
      description: (input.description || '').trim().slice(0, 200),
      slots: made,
      ratings: [],
      createdAt: nowISO()
    };
    state.offers.push(offer);
    return { ok: true, offer: offer };
  }

  /* ---------- persistence ---------- */

  function serialize(state) { return JSON.stringify(state); }

  function deserialize(str) {
    try {
      var s = JSON.parse(str);
      if (!s || s.schema !== SCHEMA || !Array.isArray(s.members)) return null;
      return s;
    } catch (e) { return null; }
  }

  function save(state) {
    try { localStorage.setItem(STORAGE_KEY, serialize(state)); return true; }
    catch (e) { return false; }
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? deserialize(raw) : null;
    } catch (e) { return null; }
  }

  function clearSaved() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  }

  /* ---------- seed data ---------- */

  function atLocal(now, dayOffset, hour, minute) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour, minute || 0, 0, 0);
  }

  var MEMBER_SEED = [
        { id: 'm7', name: 'Tanvi Deshmukh', program: 'First year · new member', initials: 'TD', hue: 92 },
        { id: 'm1', name: 'Aravind Krishnan', program: 'CSE, 3rd year', initials: 'AK', hue: 246 },
        { id: 'm2', name: 'Farhan Qureshi', program: 'Design, 2nd year', initials: 'FQ', hue: 330 },
        { id: 'm3', name: 'Gurkirat Singh', program: 'Maths, 3rd year', initials: 'GS', hue: 160 },
        { id: 'm4', name: 'Merin Chacko', program: 'Economics, 1st year', initials: 'MC', hue: 28 },
        { id: 'm5', name: 'Zubeen Bora', program: 'Music, 4th year', initials: 'ZB', hue: 200 },
        { id: 'm6', name: 'Ritwik Sen', program: 'CSE, 4th year', initials: 'RS', hue: 12 }
      ];

  var OFFER_SEED = [
      ['m1', 'Python Basics: Variables to Loops', 'Programming', 'Beginner', 60, 3, 'Write and run your first Python scripts, with loops that actually make sense.', [[1, 10, 0], [2, 15, 0], [4, 18, 0], [6, 11, 0]]],
      ['m1', 'Git & GitHub Without Fear', 'Programming', 'Beginner', 30, 2, 'Branches, commits and your first pull request in half an hour.', [[1, 10, 0], [3, 17, 0], [5, 10, 0]]],
      ['m2', 'Spanish Conversation Practice', 'Languages', 'Beginner', 60, 3, 'Order food, ask directions and survive week one in Madrid.', [[1, 10, 0], [2, 12, 0], [5, 16, 0]]],
      ['m2', 'Figma Prototyping Essentials', 'Design', 'Intermediate', 60, 4, 'Build a clickable three-screen prototype from a wireframe.', [[2, 17, 0], [3, 11, 0], [6, 15, 0]]],
      ['m3', 'Calculus: Limits & Derivatives', 'Mathematics', 'Intermediate', 60, 4, 'The intuition behind the derivative, then twenty practice problems.', [[1, 18, 0], [3, 9, 0], [4, 20, 0]]],
      ['m3', 'Chess Opening Traps', 'Sports', 'Beginner', 30, 2, 'Four openings and the traps that punish people who memorise them.', [[2, 20, 0], [5, 19, 0]]],
      ['m4', 'Public Speaking Drills', 'Career', 'Beginner', 60, 3, 'Two-minute speeches, recorded and reviewed on the spot.', [[-1, 10, 0], [2, 10, 0], [4, 14, 0]]],
      ['m4', 'Excel Formulas for Internships', 'Career', 'Intermediate', 60, 3, 'VLOOKUP, pivot tables and the ten formulas every internship asks for.', [[3, 11, 0], [5, 12, 0], [6, 18, 0]]],
      ['m5', 'Guitar Chords in 30 Minutes', 'Music', 'Beginner', 30, 2, 'Four chords, one song. Bring a guitar or borrow mine.', [[2, 18, 0], [4, 17, 0], [6, 12, 0]]],
      ['m5', 'Music Theory Essentials', 'Music', 'Intermediate', 60, 4, 'Scales, intervals and why some chords sound sad.', [[3, 19, 0], [5, 17, 0]]],
      ['m6', 'Data Structures: Trees & Graphs', 'Programming', 'Advanced', 60, 5, 'Traversals, complexity and interview patterns for tree and graph questions.', [[2, 9, 0], [4, 21, 0], [6, 9, 0]]],
      ['m6', 'Physics Numericals: Mechanics', 'Exam Prep', 'Intermediate', 60, 4, 'Pulleys, inclines and the numericals that keep showing up in exams.', [[3, 10, 0], [5, 14, 0]]],
      ['m2', 'French for Travel', 'Languages', 'Beginner', 30, 2, 'Greetings, directions and menus for a first trip to France.', [[2, 11, 0], [4, 16, 0]]],
      ['m6', 'Resume & LinkedIn Review', 'Career', 'Beginner', 30, 1, 'Line-by-line review of your resume with a placement-ready rewrite.', [[3, 16, 0], [6, 16, 0]]],
      ['m5', 'Watercolour Basics', 'Design', 'Beginner', 60, 3, 'Washes, layering and one finished postcard to take home.', [[5, 11, 0], [6, 14, 0]]],
      ['m1', 'Recursion, Step by Step', 'Programming', 'Intermediate', 60, 3, 'Trace the call stack until recursion stops being magic.', [[4, 10, 0], [6, 17, 0]]]
    ];

  function cloneMembers() {
    return MEMBER_SEED.map(function (m) {
      return { id: m.id, name: m.name, program: m.program, initials: m.initials, hue: m.hue };
    });
  }

  function buildOffers(now) {
    return OFFER_SEED.map(function (row) {
      return {
        id: rid('OF-'),
        mentorId: row[0],
        title: row[1],
        category: row[2],
        level: row[3],
        durationMins: row[4],
        cost: row[5],
        description: row[6],
        slots: row[7].map(function (sl) {
          return { id: rid('SL-'), startISO: atLocal(now, sl[0], sl[1], sl[2]).toISOString(), bookedBy: null, bookingId: null };
        }),
        ratings: [],
        createdAt: nowISO()
      };
    });
  }

  /* A blank slate: the same six members and sixteen offers, every wallet at exactly 10
     credits with an empty ledger, no bookings and no ratings. */
  function freshData(now) {
    now = now || new Date();
    return {
      schema: SCHEMA,
      createdAt: nowISO(),
      mode: 'fresh',
      members: cloneMembers(),
      offers: buildOffers(now),
      bookings: [],
      ledger: []
    };
  }

  function seedData(now) {
    now = now || new Date();
    var state = {
      schema: SCHEMA,
      createdAt: nowISO(),
      mode: 'demo',
      members: cloneMembers(),
      offers: buildOffers(now),
      bookings: [],
      ledger: []
    };

    /* past sessions: they give the demo wallets a history and the offers a rating */
    var past = [
      ['m2', 0, -6, 10, 5],
      ['m3', 0, -5, 10, 4],
      ['m1', 2, -5, 12, 5],
      ['m4', 1, -4, 17, 4],
      ['m5', 4, -4, 18, 5],
      ['m6', 3, -4, 17, 4],
      ['m3', 9, -3, 19, 3],
      ['m2', 7, -3, 15, 4],
      ['m1', 10, -3, 19, 4],
      ['m4', 11, -3, 9, 5],
      ['m3', 13, -2, 16, 3],
      ['m5', 12, -2, 16, 5],
      ['m6', 8, -2, 18, 4],
      ['m2', 14, -2, 14, 4],
      ['m4', 15, -2, 10, 5],
      ['m1', 5, -2, 20, 4],
      ['m5', 6, -2, 10, 3],
      ['m1', 14, -1, 15, 4],
      ['m2', 6, -1, 12, 3],
      ['m5', 5, -1, 19, 4],
      ['m5', 15, -1, 11, 4],
      ['m1', 13, -1, 16, 0]
    ].sort(function (a, b) { return a[2] - b[2]; });

    past.forEach(function (row) {
      var learnerId = row[0], offer = state.offers[row[1]], stars = row[4];
      var when = atLocal(now, row[2], row[3], 0);
      var id = rid('BK-');
      var slot = { id: rid('SL-'), startISO: when.toISOString(), bookedBy: null, bookingId: null };
      offer.slots.push(slot);
      var booking = {
        id: id,
        offerId: offer.id,
        slotId: slot.id,
        learnerId: learnerId,
        mentorId: offer.mentorId,
        title: offer.title,
        category: offer.category,
        startISO: when.toISOString(),
        durationMins: offer.durationMins,
        cost: offer.cost,
        status: 'Completed',
        createdAt: new Date(when.getTime() - 86400000).toISOString(),
        completedAt: new Date(when.getTime() + offer.durationMins * 60000).toISOString(),
        refund: 0,
        rating: stars > 0 ? { stars: stars, at: new Date(when.getTime() + 3600000).toISOString() } : null
      };
      state.bookings.push(booking);
      if (booking.rating) {
        offer.ratings.push({ memberId: learnerId, stars: stars, bookingId: id, at: booking.rating.at });
      }
      addLedger(state, learnerId, -offer.cost, 'booking',
        'Booked "' + offer.title + '" with ' + memberName(state, offer.mentorId), id, booking.createdAt);
      addLedger(state, offer.mentorId, offer.cost, 'earning',
        'Taught "' + offer.title + '" to ' + memberName(state, learnerId) + ' (' + id + ')', id, booking.completedAt);
    });

    /* live bookings held by other members: some slots are taken, one offer is fully booked */
    var live = [
      ['m4', 0, 0],
      ['m3', 11, 0],
      ['m6', 11, 1]
    ];
    live.forEach(function (row) {
      var learnerId = row[0], offer = state.offers[row[1]], slot = offer.slots[row[2]];
      if (slot.bookedBy) return;
      var id = rid('BK-');
      slot.bookedBy = learnerId;
      slot.bookingId = id;
      state.bookings.push({
        id: id,
        offerId: offer.id,
        slotId: slot.id,
        learnerId: learnerId,
        mentorId: offer.mentorId,
        title: offer.title,
        category: offer.category,
        startISO: slot.startISO,
        durationMins: offer.durationMins,
        cost: offer.cost,
        status: 'Booked',
        createdAt: new Date(now.getTime() - 3600000).toISOString(),
        refund: 0,
        rating: null
      });
      addLedger(state, learnerId, -offer.cost, 'booking',
        'Booked "' + offer.title + '" with ' + memberName(state, offer.mentorId), id,
        new Date(now.getTime() - 3600000).toISOString());
    });

    /* sessions that started an hour and a half ago and are still awaiting the mentor's
       completion — so the "mark completed" path can be demonstrated immediately */
    var recent = [
      ['m2', 13],
      ['m1', 6]
    ];
    recent.forEach(function (row) {
      var learnerId = row[0], offer = state.offers[row[1]];
      var when = new Date(now.getTime() - 90 * 60000);
      var id = rid('BK-');
      var slot = { id: rid('SL-'), startISO: when.toISOString(), bookedBy: learnerId, bookingId: id };
      offer.slots.push(slot);
      state.bookings.push({
        id: id,
        offerId: offer.id,
        slotId: slot.id,
        learnerId: learnerId,
        mentorId: offer.mentorId,
        title: offer.title,
        category: offer.category,
        startISO: when.toISOString(),
        durationMins: offer.durationMins,
        cost: offer.cost,
        status: 'Booked',
        createdAt: new Date(now.getTime() - 26 * 3600000).toISOString(),
        refund: 0,
        rating: null
      });
      addLedger(state, learnerId, -offer.cost, 'booking',
        'Booked "' + offer.title + '" with ' + memberName(state, offer.mentorId), id,
        new Date(now.getTime() - 26 * 3600000).toISOString());
    });

    return state;
  }

  function stats(state) {
    var completed = state.bookings.filter(function (b) { return b.status === 'Completed'; }).length;
    var openSlots = state.offers.reduce(function (a, o) { return a + openSlotCount(o); }, 0);
    return {
      offers: state.offers.length,
      members: state.members.length,
      completed: completed,
      openSlots: openSlots,
      bookings: state.bookings.length
    };
  }

  function leaderboard(state) {
    return state.members.map(function (m) {
      var done = state.bookings.filter(function (b) { return b.mentorId === m.id && b.status === 'Completed'; }).length;
      var earned = state.ledger.filter(function (e) { return e.memberId === m.id && e.type === 'earning'; })
        .reduce(function (a, e) { return a + e.amount; }, 0);
      return { id: m.id, name: m.name, completed: done, earned: earned };
    }).sort(function (a, b) { return b.completed - a.completed || b.earned - a.earned; });
  }

  return {
    START_CREDITS: START_CREDITS,
    MAX_ACTIVE: MAX_ACTIVE,
    FULL_REFUND_HOURS: FULL_REFUND_HOURS,
    DURATIONS: DURATIONS,
    LEVELS: LEVELS,
    CATEGORIES: CATEGORIES,
    SCHEMA: SCHEMA,
    memberById: memberById,
    offerById: offerById,
    bookingById: bookingById,
    memberName: memberName,
    balanceOf: balanceOf,
    ledgerFor: ledgerFor,
    addLedger: addLedger,
    walletSummary: walletSummary,
    slotsOf: slotsOf,
    openSlotCount: openSlotCount,
    avgRating: avgRating,
    offerView: offerView,
    searchOffers: searchOffers,
    myOffers: myOffers,
    recommendations: recommendations,
    activeBookings: activeBookings,
    bookingsForLearner: bookingsForLearner,
    bookingsForMentor: bookingsForMentor,
    validateBooking: validateBooking,
    bookSlot: bookSlot,
    refundQuote: refundQuote,
    cancelBooking: cancelBooking,
    completeBooking: completeBooking,
    rateBooking: rateBooking,
    createOffer: createOffer,
    serialize: serialize,
    deserialize: deserialize,
    save: save,
    load: load,
    clearSaved: clearSaved,
    seedData: seedData,
    freshData: freshData,
    stats: stats,
    leaderboard: leaderboard,
    STORAGE_KEY: STORAGE_KEY
  };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = SS; }
