(function () {
  'use strict';

  var BUILD = document.documentElement.getAttribute('data-build') || '';
  var DEFAULT_ROLL = '2601040010'; /* roll number shown on the landing page and in the header */

  var data = SS.load();
  if (!data) { data = SS.seedData(); SS.save(data); }

  var ui = {
    view: 'home',
    memberId: data.members[0].id,
    q: '', category: 'All', level: 'All', sort: 'rating-desc',
    tab: 'All',
    modal: null,
    offerId: null,
    slotId: null,
    success: null,
    modalError: '',
    draftSlots: [],
    pendingCancel: null
  };

  var roll = (localStorage.getItem('skillswap.roll') || DEFAULT_ROLL || '').trim();
  var theme = localStorage.getItem('skillswap.theme') || 'dark';

  /* ---------------- helpers ---------------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel) { return document.querySelector(sel); }
  function member() { return SS.memberById(data, ui.memberId); }
  function balance() { return SS.balanceOf(data, ui.memberId); }
  function persist() { SS.save(data); }

  function fmtWhen(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' }) + ' · ' +
      d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  }
  function fmtDate(iso) {
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
  }
  function fmtTime(iso) {
    return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  }
  function dayLabel(iso) {
    var d = new Date(iso);
    var today = new Date();
    var t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    var d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var diff = Math.round((d0 - t0) / 86400000);
    var base = d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
    if (diff === 0) return 'Today · ' + base;
    if (diff === 1) return 'Tomorrow · ' + base;
    return base;
  }
  function credits(n) { return n === 1 ? '1 credit' : n + ' credits'; }
  function initials(name) {
    return name.split(/\s+/).map(function (p) { return p.charAt(0); }).slice(0, 2).join('').toUpperCase();
  }
  function starsHtml(avg, count) {
    if (avg === null) return '<span class="stars"><span class="none">No ratings yet</span></span>';
    return '<span class="stars">&#9733; ' + avg.toFixed(1) + '</span> <span class="who">(' + count + ')</span>';
  }

  function toast(message, type) {
    var host = document.getElementById('toasts');
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = message;
    host.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .25s ease';
      el.style.opacity = '0';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 3600);
  }

  /* ---------------- shell ---------------- */

  function header() {
    var options = data.members.map(function (m) {
      return '<option value="' + m.id + '"' + (m.id === ui.memberId ? ' selected' : '') + '>' +
        esc(m.name) + ' · ' + SS.balanceOf(data, m.id) + ' cr</option>';
    }).join('');
    return '' +
      '<header class="topbar"><div class="wrap topbar-in">' +
        '<button class="brand" data-act="home">' +
          '<span class="logo">SS</span>' +
          '<span><strong>SkillSwap</strong><small>Teach an hour · learn an hour</small></span>' +
        '</button>' +
        '<div class="top-actions">' +
          '<button class="roll-badge ' + (roll ? '' : 'unset') + '" data-act="roll" title="Set your roll number">' +
            '<span class="lbl">Roll No</span>' +
            (roll ? '<b>' + esc(roll) + '</b>'
                  : '<b class="wide">set yours</b><b class="narrow">Add roll no</b>') + '</button>' +
          '<label class="member-pick"><span>Acting as</span>' +
            '<select id="member-select" aria-label="Switch demo member">' + options + '</select></label>' +
          '<button class="icon-btn" data-act="theme" title="Switch theme" aria-label="Switch theme">' +
            (theme === 'dark' ? '&#9788;' : '&#9789;') + '</button>' +
        '</div>' +
      '</div></header>' +
      '<nav class="tabs wrap" aria-label="Sections">' + navItems() + '</nav>';
  }

  function navItems() {
    var items = [
      { id: 'market', label: 'Marketplace' },
      { id: 'wallet', label: 'Wallet' },
      { id: 'sessions', label: 'My Sessions' },
      { id: 'mentor', label: 'Mentor Desk' }
    ];
    return items.map(function (i) {
      return '<button class="tab' + (ui.view === i.id ? ' on' : '') + '" data-act="go" data-id="' + i.id + '">' + i.label + '</button>';
    }).join('');
  }

  function footer() {
    var mode = data.mode === 'fresh' ? 'fresh start · every wallet at 10 credits' : 'demo history loaded';
    return '<div class="foot"><span>SkillSwap · build ' + esc(BUILD) + ' · ' + mode + ' · data saved in this browser</span>' +
      '<span class="foot-links">' +
        '<button data-act="fresh">Start fresh (all at 10)</button>' +
        '<button data-act="reset">Reload demo data</button>' +
      '</span></div>';
  }

  /* ---------------- views ---------------- */

  function viewHome() {
    var st = SS.stats(data);
    var me = member();
    var next = SS.bookingsForLearner(data, ui.memberId)
      .filter(function (b) { return b.status === 'Booked' && new Date(b.startISO) > new Date(); })
      .sort(function (a, b) { return new Date(a.startISO) - new Date(b.startISO); })[0];

    return '' +
      '<section class="hero">' +
        '<div class="hero-grid">' +
          '<div>' +
            '<span class="eyebrow">Peer skill exchange · time credits</span>' +
            '<h1>Teach an hour.<br>Learn an hour.<br><em>Keep every credit honest.</em></h1>' +
            '<p class="lede">SkillSwap is a campus barter network. Students list what they can teach, ' +
              'book sessions with each other, and pay in time credits instead of money — every credit tracked in a ledger.</p>' +
            '<div class="roll-card">' + (roll
              ? 'Roll No <b>' + esc(roll) + '</b> <button data-act="roll">change</button>'
              : 'Roll number <b>not set</b> <button data-act="roll">Add roll number</button>') +
            '</div>' +
            '<div class="hero-row">' +
              '<button class="btn primary" data-act="go" data-id="market">Browse the marketplace</button>' +
              '<button class="btn" data-act="go" data-id="wallet">Open my wallet</button>' +
            '</div>' +
          '</div>' +
          '<aside class="hero-side">' +
            '<div style="font-size:11px;text-transform:uppercase;letter-spacing:.09em;color:var(--muted);font-weight:700">Acting as</div>' +
            '<div style="display:flex;align-items:center;gap:10px;margin:8px 0 12px">' +
              '<span class="avatar">' + esc(initials(me.name)) + '</span>' +
              '<div><b>' + esc(me.name) + '</b><div style="font-size:12.5px;color:var(--muted)">' + esc(me.program || '') + '</div></div>' +
            '</div>' +
            '<div class="line"><span>Credits</span><b>' + balance() + '</b></div>' +
            '<div class="line"><span>Active bookings</span><b>' + SS.activeBookings(data, ui.memberId).length + ' of 3</b></div>' +
            '<div class="line"><span>Next session</span><b>' + (next ? esc(next.title) + '<br>' + fmtWhen(next.startISO) : 'none booked') + '</b></div>' +
            '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">' +
              '<button class="btn small primary" data-act="go" data-id="market">Find a session</button>' +
              '<button class="btn small" data-act="go" data-id="mentor">Teach instead</button>' +
            '</div>' +
          '</aside>' +
        '</div>' +
        '<div class="stat-row">' +
          '<div class="stat"><b>' + st.offers + '</b><span>skill offers live</span></div>' +
          '<div class="stat"><b>' + st.members + '</b><span>demo members</span></div>' +
          '<div class="stat"><b>' + st.openSlots + '</b><span>open slots in 7 days</span></div>' +
          '<div class="stat"><b>' + st.completed + '</b><span>sessions completed</span></div>' +
        '</div>' +
      '</section>' +

      '<section class="section"><div class="section-head"><h2>How a credit travels</h2>' +
        '<p>Every balance equals 10 starting credits plus its ledger.</p></div>' +
        '<div class="grid-3">' +
          '<div class="card step"><div class="num">1</div><h3>Book with credits</h3>' +
            '<p>Pick an offer and a slot. The credits leave your wallet immediately and the ledger records it.</p></div>' +
          '<div class="card step"><div class="num">2</div><h3>Teach and complete</h3>' +
            '<p>The mentor marks the session completed after it starts — only then do the credits reach the mentor.</p></div>' +
          '<div class="card step"><div class="num">3</div><h3>Rate and repeat</h3>' +
            '<p>The learner rates the session once. Ratings roll into the offer average other students see.</p></div>' +
        '</div>' +
      '</section>' +

      '<section class="section"><div class="section-head"><h2>House rules</h2>' +
        '<p>These are enforced in code, not just written here.</p></div>' +
        '<div class="grid-3">' +
          '<div class="card step"><h3>10 credits to start</h3><p>Every member begins at 10 credits. Cost per session is 1–5 credits.</p></div>' +
          '<div class="card step"><h3>3 active bookings</h3><p>A fourth booking is blocked until you finish or cancel one.</p></div>' +
          '<div class="card step"><h3>2-hour cancellation</h3><p>Cancel 2+ hours before the start for a full refund. Inside 2 hours you get 50%, rounded down.</p></div>' +
        '</div>' +
      '</section>' +

      '<section class="section"><div class="card panel"><div class="panel-head">' +
        '<div><h2>Top mentors</h2><p>By completed sessions in this demo.</p></div></div>' +
        leaderboardHtml() + '</div></section>';
  }

  function leaderboardHtml() {
    var rows = SS.leaderboard(data).slice(0, 5).map(function (r, i) {
      return '<tr><td class="num">' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b></td>' +
        '<td class="num">' + r.completed + '</td><td class="num">' + r.earned + ' credits</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Member</th>' +
      '<th class="num">Sessions taught</th><th class="num">Credits earned</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function marketGrid() {
    var list = SS.searchOffers(data, ui.memberId, { q: ui.q, category: ui.category, level: ui.level, sort: ui.sort }, new Date());
    if (!list.length) {
      return '<div class="card empty"><b>No offers match those filters</b>' +
        'Try a different keyword, category or level — or clear the filters.</div>';
    }
    return '<div class="offers">' + list.map(offerCard).join('') + '</div>';
  }

  function offerCard(o) {
    var levelClass = 'lvl-' + o.level.toLowerCase();
    var action;
    if (o.isMine) {
      action = '<button class="btn small ghost" data-act="self-book">Your offer</button>';
    } else if (o.fullyBooked) {
      action = '<button class="btn small ghost" data-act="full-book">Fully booked</button>';
    } else {
      action = '<button class="btn primary small" data-act="book" data-id="' + o.id + '">Book a slot</button>';
    }
    return '' +
      '<article class="card offer">' +
        '<div class="offer-top">' +
          '<span class="chip cat">' + esc(o.category) + '</span>' +
          '<span class="chip ' + levelClass + '">' + esc(o.level) + '</span>' +
          (o.fullyBooked ? '<span class="chip full">Fully Booked</span>' : '') +
          (o.isMine ? '<span class="chip mine">Your offer</span>' : '') +
        '</div>' +
        '<h3>' + esc(o.title) + '</h3>' +
        '<p class="who">with <b>' + esc(o.mentorName) + '</b></p>' +
        '<div class="meta">' +
          '<span><b>' + o.durationMins + ' min</b></span>' +
          '<span><b>' + credits(o.cost) + '</b></span>' +
          '<span>' + starsHtml(o.avgRating, o.ratingCount) + '</span>' +
          '<span>' + (o.openSlots ? '<b>' + o.openSlots + '</b> open slot' + (o.openSlots === 1 ? '' : 's') : 'no open slots') + '</span>' +
        '</div>' +
        '<p class="desc">' + esc(o.description) + '</p>' +
        '<footer>' + action + '</footer>' +
      '</article>';
  }

  function viewMarket() {
    var cats = ['All'].concat(SS.CATEGORIES).map(function (c) {
      return '<option value="' + c + '"' + (ui.category === c ? ' selected' : '') + '>' + (c === 'All' ? 'All categories' : c) + '</option>';
    }).join('');
    var levels = ['All'].concat(SS.LEVELS).map(function (l) {
      return '<option value="' + l + '"' + (ui.level === l ? ' selected' : '') + '>' + (l === 'All' ? 'All levels' : l) + '</option>';
    }).join('');
    var sorts = [
      ['rating-desc', 'Rating: high to low'],
      ['rating-asc', 'Rating: low to high'],
      ['cost-asc', 'Credits: low to high'],
      ['cost-desc', 'Credits: high to low']
    ].map(function (s) {
      return '<option value="' + s[0] + '"' + (ui.sort === s[0] ? ' selected' : '') + '>' + s[1] + '</option>';
    }).join('');
    var filtered = !!(ui.q || ui.category !== 'All' || ui.level !== 'All');
    var recs = filtered ? [] : SS.recommendations(data, ui.memberId, new Date());

    return '' +
      '<div class="section-head" style="margin-top:14px"><h2>Skill marketplace</h2>' +
        '<p>' + esc(member().name) + ' has <b>' + balance() + ' credits</b> to spend.</p></div>' +
      '<div class="card toolbar">' +
        '<div class="field"><label for="q">Search</label>' +
          '<input id="q" type="search" placeholder="Skill or mentor name" value="' + esc(ui.q) + '" autocomplete="off"></div>' +
        '<div class="field"><label for="f-cat">Category</label><select id="f-cat">' + cats + '</select></div>' +
        '<div class="field"><label for="f-level">Level</label><select id="f-level">' + levels + '</select></div>' +
        '<div class="field"><label for="f-sort">Sort by</label><select id="f-sort">' + sorts + '</select></div>' +
      '</div>' +
      (recs.length ? '<div class="section" style="margin-top:18px"><div class="section-head"><h2 style="font-size:16px">Picked for you</h2>' +
        '<p>Based on categories you have booked before.</p></div><div class="offers">' + recs.map(offerCard).join('') + '</div></div>' : '') +
      '<div class="result-line"><span id="count">' + countLine() + '</span>' +
        '<button class="btn small ghost" data-act="clear-filters">Clear filters</button></div>' +
      '<div id="grid">' + marketGrid() + '</div>';
  }

  function countLine() {
    var n = SS.searchOffers(data, ui.memberId, { q: ui.q, category: ui.category, level: ui.level, sort: ui.sort }, new Date()).length;
    return n + (n === 1 ? ' offer' : ' offers') + ' found';
  }

  function viewWallet() {
    var w = SS.walletSummary(data, ui.memberId);
    var rows = w.entries.length ? w.entries.map(function (e) {
      return '<tr>' +
        '<td class="num" style="white-space:nowrap">' + fmtDate(e.at) + '<br><small style="color:var(--muted)">' + fmtTime(e.at) + '</small></td>' +
        '<td><span class="badge ' + e.type + '">' + e.type + '</span></td>' +
        '<td>' + esc(e.note) + '</td>' +
        '<td class="mono">' + (e.bookingId ? esc(e.bookingId) : '—') + '</td>' +
        '<td class="num" style="color:' + (e.amount < 0 ? 'var(--danger)' : 'var(--ok)') + ';font-weight:700">' +
          (e.amount > 0 ? '+' : '') + e.amount + '</td>' +
        '<td class="num">' + e.balanceAfter + '</td>' +
      '</tr>';
    }).join('') : '<tr><td colspan="6" class="empty">No transactions yet. Book a session and it will show up here.</td></tr>';

    return '' +
      '<div class="section-head" style="margin-top:14px"><h2>Credit wallet</h2><p>' + esc(member().name) + ' · ' + esc(member().program || '') + '</p></div>' +
      '<div class="wallet-top">' +
        '<div class="card balance">' +
          '<span class="eyebrow">Available balance</span>' +
          '<div class="big">' + w.balance + '</div>' +
          '<span class="unit">time credits</span>' +
          '<div class="recon">Starting credits <b>' + w.starting + '</b> + ledger net <b>' + (w.net > 0 ? '+' : '') + w.net +
            '</b> = <b>' + w.balance + '</b> credits · reconciled</div>' +
        '</div>' +
        '<div class="mini-stats">' +
          '<div class="card mini"><span>Earned teaching</span><b style="color:var(--ok)">' + (w.earned ? '+' + w.earned : '0') + '</b></div>' +
          '<div class="card mini"><span>Spent on bookings</span><b style="color:var(--danger)">' + (w.spent ? '-' + w.spent : '0') + '</b></div>' +
          '<div class="card mini"><span>Refunded</span><b style="color:var(--warn)">' + (w.refunded ? '+' + w.refunded : '0') + '</b></div>' +
          (w.bonus ? '<div class="card mini"><span>Welcome bonus</span><b style="color:var(--brand)">+' + w.bonus + '</b></div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="card panel" style="margin-top:16px">' +
        '<div class="panel-head"><div><h2>Transaction history</h2><p>' + w.entries.length + ' entries · newest first</p></div>' +
          '<button class="btn small" data-act="csv">Export CSV</button></div>' +
        '<div class="table-wrap"><table><thead><tr><th class="num">Date</th><th>Type</th><th>Details</th>' +
          '<th>Session</th><th class="num">Credits</th><th class="num">Balance</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '</div>';
  }

  function viewSessions() {
    var all = SS.bookingsForLearner(data, ui.memberId);
    var tabs = ['All', 'Booked', 'Completed', 'Cancelled'];
    var counts = { All: all.length };
    tabs.slice(1).forEach(function (t) { counts[t] = all.filter(function (b) { return b.status === t; }).length; });
    var list = ui.tab === 'All' ? all : all.filter(function (b) { return b.status === ui.tab; });

    var body = list.length ? '<div class="session-list">' + list.map(sessionRow).join('') + '</div>'
      : '<div class="card empty"><b>No sessions here yet</b>' +
        (ui.tab === 'All' ? 'Book a slot from the marketplace and it will appear in this list.' : 'Nothing with status ' + ui.tab + '.') + '</div>';

    return '' +
      '<div class="section-head" style="margin-top:14px"><h2>My sessions</h2>' +
        '<p>' + SS.activeBookings(data, ui.memberId).length + ' of 3 active bookings used.</p></div>' +
      '<div class="pill-tabs">' + tabs.map(function (t) {
        return '<button class="pill' + (ui.tab === t ? ' on' : '') + '" data-act="tab" data-id="' + t + '">' +
          t + ' <span style="opacity:.7">' + counts[t] + '</span></button>';
      }).join('') + '</div>' + body;
  }

  function sessionRow(b) {
    var actions = '';
    if (b.status === 'Booked') {
      var q = SS.refundQuote(b, new Date());
      actions = '<span class="refund-note">Cancel now: ' + q.pct + '% refund = ' + credits(q.refund) + '</span>' +
        '<button class="btn small danger" data-act="cancel" data-id="' + b.id + '">Cancel</button>';
    } else if (b.status === 'Completed') {
      if (b.rating) {
        actions = '<span class="who">You rated ' + b.rating.stars + '&#9733;</span>';
      } else {
        actions = '<span class="who">Rate it:</span><span class="rate">' +
          [1, 2, 3, 4, 5].map(function (n) {
            return '<button data-act="rate" data-id="' + b.id + '" data-stars="' + n + '" aria-label="Rate ' + n + ' of 5">&#9733;</button>';
          }).join('') + '</span>';
      }
    } else {
      actions = '<span class="who">Refunded ' + credits(b.refund || 0) + '</span>';
    }
    return '<div class="card session">' +
      '<div><div class="title">' + esc(b.title) +
        ' <span class="badge ' + b.status.toLowerCase() + '">' + b.status + '</span></div>' +
        '<div class="sub"><span class="mono">' + esc(b.id) + '</span>' +
          '<span>Mentor <b>' + esc(SS.memberName(data, b.mentorId)) + '</b></span>' +
          '<span>' + fmtWhen(b.startISO) + ' · ' + b.durationMins + ' min</span>' +
          '<span><b>' + credits(b.cost) + '</b></span></div></div>' +
      '<div class="actions">' + actions + '</div></div>';
  }

  function viewMentor() {
    var mine = SS.myOffers(data, ui.memberId, new Date());
    var incoming = SS.bookingsForMentor(data, ui.memberId);
    var earned = data.ledger.filter(function (e) { return e.memberId === ui.memberId && e.type === 'earning'; })
      .reduce(function (a, e) { return a + e.amount; }, 0);

    var offerRows = mine.length ? mine.map(function (o) {
      return '<tr><td><b>' + esc(o.title) + '</b><br><small style="color:var(--muted)">' + esc(o.category) + ' · ' + esc(o.level) + '</small></td>' +
        '<td class="num">' + o.durationMins + ' min</td><td class="num">' + o.cost + '</td>' +
        '<td class="num">' + o.openSlots + ' / ' + o.totalSlots + '</td>' +
        '<td>' + starsHtml(o.avgRating, o.ratingCount) + '</td>' +
        '<td>' + (o.fullyBooked ? '<span class="chip full">Fully booked</span>' : '<span class="chip">Open</span>') + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="empty">You have not created an offer yet.</td></tr>';

    var bookingRows = incoming.length ? incoming.map(function (b) {
      var started = new Date(b.startISO).getTime() <= Date.now();
      var action;
      if (b.status === 'Booked') {
        action = started
          ? '<button class="btn small primary" data-act="complete" data-id="' + b.id + '">Mark completed</button>'
          : '<button class="btn small" disabled title="Only after the start time">After ' + fmtTime(b.startISO) + '</button>';
      } else {
        action = '<span class="who">' + (b.status === 'Cancelled' ? '—' : 'Credits received') + '</span>';
      }
      return '<tr><td class="mono">' + esc(b.id) + '</td>' +
        '<td><b>' + esc(b.title) + '</b><br><small style="color:var(--muted)">learner: ' + esc(SS.memberName(data, b.learnerId)) + '</small></td>' +
        '<td>' + fmtWhen(b.startISO) + '</td>' +
        '<td class="num">' + b.cost + '</td>' +
        '<td><span class="badge ' + b.status.toLowerCase() + '">' + b.status + '</span></td>' +
        '<td style="text-align:right">' + action + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="empty">No bookings on your offers yet. Share a slot and someone will pick it up.</td></tr>';

    var slotChips = ui.draftSlots.length ? ui.draftSlots.map(function (s, i) {
      return '<span class="slot-chip">' + fmtWhen(s) + '<button data-act="rm-slot" data-idx="' + i + '" aria-label="Remove slot">&times;</button></span>';
    }).join('') : '<span class="hint" style="color:var(--muted);font-size:12.5px">No slots added yet — an offer needs at least one.</span>';

    var catOpts = SS.CATEGORIES.map(function (c) { return '<option value="' + c + '">' + c + '</option>'; }).join('');
    var lvlOpts = SS.LEVELS.map(function (l) { return '<option value="' + l + '">' + l + '</option>'; }).join('');
    var costOpts = [1, 2, 3, 4, 5].map(function (c) { return '<option value="' + c + '"' + (c === 2 ? ' selected' : '') + '>' + c + ' credit' + (c === 1 ? '' : 's') + '</option>'; }).join('');

    return '' +
      '<div class="section-head" style="margin-top:14px"><h2>Mentor desk</h2>' +
        '<p>' + esc(member().name) + ' · ' + earned + ' credits earned teaching</p></div>' +
      '<div class="card panel">' +
        '<div class="panel-head"><div><h2>Create an offer</h2><p>At least one future slot. Cost is 1–5 credits, duration 30 or 60 minutes.</p></div></div>' +
        '<form id="offer-form" novalidate>' +
          '<div class="form-grid">' +
            '<div class="field full"><label for="o-title">Skill title</label>' +
              '<input id="o-title" name="title" maxlength="60" placeholder="e.g. Python Basics: Variables to Loops" required></div>' +
            '<div class="field"><label for="o-cat">Category</label><select id="o-cat" name="category">' + catOpts + '</select></div>' +
            '<div class="field"><label for="o-level">Level</label><select id="o-level" name="level">' + lvlOpts + '</select></div>' +
            '<div class="field"><label for="o-dur">Duration</label><select id="o-dur" name="durationMins">' +
              '<option value="30">30 minutes</option><option value="60" selected>60 minutes</option></select></div>' +
            '<div class="field"><label for="o-cost">Credit cost</label><select id="o-cost" name="cost">' + costOpts + '</select></div>' +
            '<div class="field full"><label for="o-desc">Short description (optional)</label>' +
              '<textarea id="o-desc" name="description" maxlength="200" placeholder="What will the learner walk away with?"></textarea></div>' +
            '<div class="field full"><label>Time slots (next 7 days)</label>' +
              '<div class="slot-add">' +
                '<div class="field"><label for="slot-date">Date</label><input id="slot-date" type="date" min="' + new Date().toISOString().slice(0, 10) + '"></div>' +
                '<div class="field"><label for="slot-time">Start time</label><input id="slot-time" type="time" step="900"></div>' +
                '<button type="button" class="btn" data-act="add-slot">Add slot</button>' +
              '</div>' +
              '<div class="slots" id="draft-slots">' + slotChips + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="msg error" id="form-error"></div>' +
          '<div class="msg ok" id="form-ok"></div>' +
          '<div style="margin-top:14px"><button class="btn primary" type="submit">Publish offer</button></div>' +
        '</form>' +
      '</div>' +
      '<div class="card panel" style="margin-top:16px">' +
        '<div class="panel-head"><div><h2>Bookings on your offers</h2><p>Sorted by start time · credits arrive only after you mark a session completed.</p></div></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Booking</th><th>Skill</th><th>When</th><th class="num">Credits</th>' +
          '<th>Status</th><th style="text-align:right">Action</th></tr></thead><tbody>' + bookingRows + '</tbody></table></div>' +
      '</div>' +
      '<div class="card panel" style="margin-top:16px">' +
        '<div class="panel-head"><div><h2>My offers</h2><p>' + mine.length + ' listed</p></div></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Offer</th><th class="num">Duration</th><th class="num">Credits</th>' +
          '<th class="num">Open slots</th><th>Rating</th><th>Status</th></tr></thead><tbody>' + offerRows + '</tbody></table></div>' +
      '</div>';
  }

  function viewHtml() {
    if (ui.view === 'market') return viewMarket();
    if (ui.view === 'wallet') return viewWallet();
    if (ui.view === 'sessions') return viewSessions();
    if (ui.view === 'mentor') return viewMentor();
    return viewHome();
  }

  /* ---------------- modal ---------------- */

  function renderModal() {
    var root = document.getElementById('modal-root');
    if (!root) return;
    if (!ui.modal) { root.className = 'modal-root'; root.innerHTML = ''; return; }
    root.className = 'modal-root open';
    var inner = '';
    if (ui.modal === 'book') inner = bookingModal();
    else if (ui.modal === 'booked') inner = successModal();
    else if (ui.modal === 'cancel') inner = cancelModal();
    else if (ui.modal === 'roll') inner = rollModal();
    else if (ui.modal === 'reset') inner = resetModal();
    else if (ui.modal === 'fresh') inner = freshModal();
    root.innerHTML = '<div class="modal-backdrop" data-act="close"></div><div class="modal" role="dialog" aria-modal="true">' + inner + '</div>';
  }

  function bookingModal() {
    var offer = SS.offerById(data, ui.offerId);
    if (!offer) return '<div class="modal-body"><p>That offer is gone.</p></div>';
    var slots = SS.slotsOf(offer, new Date());
    var grouped = {};
    slots.forEach(function (s) {
      var k = dayLabel(s.startISO);
      (grouped[k] = grouped[k] || []).push(s);
    });
    var groups = Object.keys(grouped).map(function (k) {
      return '<div style="margin-bottom:14px"><div class="who" style="font-size:11px;letter-spacing:.12em;margin-bottom:8px">' +
        esc(k) + '</div><div class="slot-grid">' + grouped[k].map(function (s) {
          var state = s.available ? '' : (s.taken ? 'Taken' : 'Past');
          return '<label class="slot-opt' + (ui.slotId === s.id ? ' on' : '') + (s.available ? '' : ' off') + '">' +
            '<input type="radio" name="slot" value="' + s.id + '"' + (ui.slotId === s.id ? ' checked' : '') +
              (s.available ? '' : ' disabled') + ' data-act="pick-slot">' +
            '<span>' + fmtTime(s.startISO) + '</span>' +
            (state ? '<em>' + state + '</em>' : '') + '</label>';
        }).join('') + '</div></div>';
    }).join('');

    return '<div class="modal-head"><div><h3>' + esc(offer.title) + '</h3>' +
        '<p>with ' + esc(SS.memberName(data, offer.mentorId)) + ' · ' + offer.durationMins + ' min · ' + credits(offer.cost) + '</p></div>' +
        '<button class="close" data-act="close" aria-label="Close">&times;</button></div>' +
      '<div class="modal-body">' +
        (slots.length ? groups : '<div class="msg error">This offer has no time slots.</div>') +
        '<p class="who" style="font-size:11px;letter-spacing:.1em">Greyed slots are already taken or in the past.</p>' +
        '<div class="summary" style="margin-top:14px">' +
          '<div class="row"><span>Session cost</span><b>' + credits(offer.cost) + '</b></div>' +
          '<div class="row"><span>Your balance now</span><b>' + credits(balance()) + '</b></div>' +
          '<div class="row"><span>Balance after booking</span><b>' + credits(balance() - offer.cost) + '</b></div>' +
        '</div>' +
        '<div class="msg error" id="modal-error">' + esc(ui.modalError) + '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn" data-act="close">Keep browsing</button>' +
        '<button class="btn primary" data-act="confirm-book"' + (ui.slotId ? '' : ' disabled') + '>Confirm booking</button>' +
      '</div>';
  }

  function successModal() {
    var b = ui.success;
    if (!b) return '';
    return '<div class="modal-body success">' +
        '<div class="tick">&#10003;</div>' +
        '<h3>Slot booked</h3>' +
        '<p class="who" style="margin-top:6px">' + esc(b.title) + ' with ' + esc(SS.memberName(data, b.mentorId)) + '</p>' +
        '<div class="big-id">' + esc(b.id) + '</div>' +
        '<p class="who">' + fmtWhen(b.startISO) + ' · ' + b.durationMins + ' min · ' + credits(b.cost) + ' deducted</p>' +
        '<div class="summary" style="margin-top:16px;text-align:left">' +
          '<div class="row"><span>New balance</span><b>' + credits(balance()) + '</b></div>' +
          '<div class="row"><span>Active bookings</span><b>' + SS.activeBookings(data, ui.memberId).length + ' of 3</b></div>' +
          '<div class="row"><span>Ledger</span><b>1 booking entry recorded</b></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button class="btn" data-act="close">Keep browsing</button>' +
        '<button class="btn primary" data-act="go-sessions">Go to My Sessions</button>' +
      '</div>';
  }

  function cancelModal() {
    var b = SS.bookingById(data, ui.pendingCancel);
    if (!b) return '<div class="modal-body"><p>Booking not found.</p></div>';
    var q = SS.refundQuote(b, new Date());
    return '<div class="modal-head"><div><h3>Cancel ' + esc(b.id) + '?</h3>' +
        '<p>' + esc(b.title) + ' · ' + fmtWhen(b.startISO) + '</p></div>' +
        '<button class="close" data-act="close" aria-label="Close">&times;</button></div>' +
      '<div class="modal-body"><div class="summary">' +
        '<div class="row"><span>You paid</span><b>' + credits(b.cost) + '</b></div>' +
        '<div class="row"><span>Time to start</span><b>' + (q.hours >= 0 ? q.hours.toFixed(1) + ' hours' : 'already started') + '</b></div>' +
        '<div class="row"><span>Refund rule</span><b>' + (q.full ? '2+ hours before start: 100%' : 'inside 2 hours: 50%, rounded down') + '</b></div>' +
        '<div class="row"><span>Refund now</span><b>' + credits(q.refund) + '</b></div>' +
      '</div><p class="who">The slot goes back to the marketplace for other learners.</p></div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">Keep the session</button>' +
        '<button class="btn danger" data-act="confirm-cancel">Cancel and refund ' + credits(q.refund) + '</button></div>';
  }

  function rollModal() {
    return '<div class="modal-head"><div><h3>Your roll number</h3>' +
        '<p>Shown on the landing page and in the header.</p></div>' +
        '<button class="close" data-act="close" aria-label="Close">&times;</button></div>' +
      '<div class="modal-body"><div class="field"><label for="roll-input">Roll number</label>' +
        '<input id="roll-input" value="' + esc(roll) + '" placeholder="e.g. 22BCS1042" maxlength="24"></div>' +
        '<p class="who" style="margin-top:8px;font-size:12.5px">Saved in this browser. You can also hardcode it in the file.</p></div>' +
      '<div class="modal-foot"><button class="btn" data-act="close">Cancel</button>' +
        '<button class="btn primary" data-act="save-roll">Save</button></div>';
  }

  function freshModal() {
    return '<div class="modal-head"><div><h3>Start from a blank slate?</h3>' +
        '<p>All six members go back to exactly 10 credits with an empty ledger. Bookings, ratings and ' +
        'the seeded history are cleared. The 16 offers and their upcoming slots stay.</p></div>' +
        '<button class="close" data-act="close" aria-label="Close">&times;</button></div>' +
      '<div class="modal-foot" style="padding-top:16px"><button class="btn" data-act="close">Cancel</button>' +
        '<button class="btn primary" data-act="confirm-fresh">Start fresh</button></div>';
  }

  function resetModal() {
    return '<div class="modal-head"><div><h3>Reset the demo?</h3>' +
        '<p>All bookings, ratings and offers go back to the starting seed data. This cannot be undone.</p></div>' +
        '<button class="close" data-act="close" aria-label="Close">&times;</button></div>' +
      '<div class="modal-foot" style="padding-top:16px"><button class="btn" data-act="close">Keep my data</button>' +
        '<button class="btn danger" data-act="confirm-reset">Reset demo data</button></div>';
  }

  /* ---------------- actions ---------------- */

  function openBooking(offerId) {
    ui.offerId = offerId;
    ui.slotId = null;
    ui.modalError = '';
    ui.modal = 'book';
    renderModal();
  }

  function refreshGrid() {
    var grid = document.getElementById('grid');
    if (grid) grid.innerHTML = marketGrid();
    var count = document.getElementById('count');
    if (count) count.textContent = countLine();
  }

  function refreshDraft() {
    var host = document.getElementById('draft-slots');
    if (!host) return;
    host.innerHTML = ui.draftSlots.length ? ui.draftSlots.map(function (s, i) {
      return '<span class="slot-chip">' + fmtWhen(s) + '<button data-act="rm-slot" data-idx="' + i + '" aria-label="Remove slot">&times;</button></span>';
    }).join('') : '<span style="color:var(--muted);font-size:12.5px">No slots added yet — an offer needs at least one.</span>';
  }

  function showFormMsg(kind, text) {
    var err = document.getElementById('form-error');
    var ok = document.getElementById('form-ok');
    if (err) err.textContent = kind === 'error' ? text : '';
    if (ok) ok.textContent = kind === 'ok' ? text : '';
  }

  function exportCsv() {
    var w = SS.walletSummary(data, ui.memberId);
    var rows = [['Date', 'Type', 'Details', 'Session', 'Credits', 'Balance after']];
    w.entries.slice().reverse().forEach(function (e) {
      rows.push([new Date(e.at).toISOString(), e.type, e.note, e.bookingId || '', e.amount, e.balanceAfter]);
    });
    var csv = rows.map(function (r) {
      return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'skillswap-ledger-' + member().name.toLowerCase().replace(/\s+/g, '-') + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast('Ledger exported as CSV', 'ok');
  }

  function freshStart() {
    SS.clearSaved();
    data = SS.freshData();
    SS.save(data);
    ui.memberId = data.members[0].id;
    ui.modal = null;
    ui.draftSlots = [];
    ui.tab = 'All';
    ui.view = 'wallet';
    render();
    toast('Fresh start · every member has 10 credits and an empty ledger', 'ok');
  }

  function resetDemo() {
    SS.clearSaved();
    data = SS.seedData();
    SS.save(data);
    ui.memberId = data.members[0].id;
    ui.modal = null;
    ui.draftSlots = [];
    ui.tab = 'All';
    ui.view = 'home';
    render();
    toast('Demo data restored', 'ok');
  }

  function onAction(act, el) {
    var id = el.getAttribute('data-id');
    if (act === 'home') { ui.view = 'home'; render(); window.scrollTo(0, 0); return; }
    if (act === 'go') { ui.view = id; render(); window.scrollTo(0, 0); return; }
    if (act === 'go-sessions') { ui.modal = null; ui.view = 'sessions'; render(); window.scrollTo(0, 0); return; }
    if (act === 'theme') {
      theme = theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem('skillswap.theme', theme);
      document.documentElement.setAttribute('data-theme', theme);
      render();
      return;
    }
    if (act === 'roll') { ui.modal = 'roll'; renderModal(); return; }
    if (act === 'save-roll') {
      var input = document.getElementById('roll-input');
      roll = (input ? input.value : '').trim().slice(0, 24);
      localStorage.setItem('skillswap.roll', roll);
      ui.modal = null;
      render();
      toast(roll ? 'Roll number saved: ' + roll : 'Roll number cleared', 'ok');
      return;
    }
    if (act === 'reset') { ui.modal = 'reset'; renderModal(); return; }
    if (act === 'fresh') { ui.modal = 'fresh'; renderModal(); return; }
    if (act === 'confirm-fresh') { freshStart(); return; }
    if (act === 'confirm-reset') { resetDemo(); return; }
    if (act === 'close') { ui.modal = null; ui.modalError = ''; ui.pendingCancel = null; renderModal(); return; }
    if (act === 'book') { openBooking(id); return; }
    if (act === 'self-book') {
      toast("You can't book your own offer. Switch member to book it.", 'error');
      return;
    }
    if (act === 'full-book') {
      toast('Every slot on this offer is taken. Pick another offer.', 'error');
      return;
    }
    if (act === 'pick-slot') {
      ui.slotId = el.value;
      ui.modalError = '';
      renderModal();
      return;
    }
    if (act === 'confirm-book') {
      var r = SS.bookSlot(data, ui.memberId, ui.offerId, ui.slotId, new Date());
      if (!r.ok) { ui.modalError = r.error; renderModal(); return; }
      persist();
      ui.success = r.booking;
      ui.modal = 'booked';
      renderModal();
      render();           /* keep the page behind the modal in sync */
      toast('Booked ' + r.booking.id + ' · ' + credits(r.booking.cost) + ' deducted', 'ok');
      return;
    }
    if (act === 'cancel') { ui.pendingCancel = id; ui.modal = 'cancel'; renderModal(); return; }
    if (act === 'confirm-cancel') {
      var c = SS.cancelBooking(data, ui.memberId, ui.pendingCancel, new Date());
      ui.modal = null;
      ui.pendingCancel = null;
      if (!c.ok) { toast(c.error, 'error'); render(); return; }
      persist();
      render();
      toast('Cancelled · ' + credits(c.refund) + ' refunded (' + c.pct + '%)', 'ok');
      return;
    }
    if (act === 'rate') {
      var stars = Number(el.getAttribute('data-stars'));
      var rr = SS.rateBooking(data, ui.memberId, id, stars, new Date());
      if (!rr.ok) { toast(rr.error, 'error'); return; }
      persist();
      render();
      toast('Rated ' + stars + ' star' + (stars === 1 ? '' : 's') + ' · offer average is now ' + (rr.avgRating !== null ? rr.avgRating.toFixed(1) : '—'), 'ok');
      return;
    }
    if (act === 'complete') {
      var done = SS.completeBooking(data, ui.memberId, id, new Date());
      if (!done.ok) { toast(done.error, 'error'); return; }
      persist();
      render();
      toast('Session completed · ' + credits(done.booking.cost) + ' added to your wallet', 'ok');
      return;
    }
    if (act === 'clear-filters') {
      ui.q = ''; ui.category = 'All'; ui.level = 'All'; ui.sort = 'rating-desc';
      render();
      return;
    }
    if (act === 'csv') { exportCsv(); return; }
    if (act === 'tab') { ui.tab = id; render(); return; }
    if (act === 'add-slot') { addDraftSlot(); return; }
    if (act === 'rm-slot') {
      var idx = Number(el.getAttribute('data-idx'));
      ui.draftSlots.splice(idx, 1);
      refreshDraft();
      return;
    }
  }

  function addDraftSlot() {
    var dateEl = document.getElementById('slot-date');
    var timeEl = document.getElementById('slot-time');
    if (!dateEl || !timeEl) return;
    var dv = dateEl.value, tv = timeEl.value;
    if (!dv || !tv) { showFormMsg('error', 'Pick both a date and a start time for the slot.'); return; }
    var parts = dv.split('-').map(Number);
    var tp = tv.split(':').map(Number);
    var d = new Date(parts[0], parts[1] - 1, parts[2], tp[0], tp[1], 0, 0);
    if (isNaN(d.getTime())) { showFormMsg('error', 'That date and time is not valid.'); return; }
    if (d.getTime() <= Date.now()) { showFormMsg('error', 'That slot is in the past. Pick a future date and time.'); return; }
    var iso = d.toISOString();
    if (ui.draftSlots.indexOf(iso) !== -1) { showFormMsg('error', 'You already added that slot.'); return; }
    ui.draftSlots.push(iso);
    ui.draftSlots.sort();
    showFormMsg('ok', 'Slot added: ' + fmtWhen(iso));
    dateEl.value = '';
    timeEl.value = '';
    refreshDraft();
  }

  function submitOffer(e) {
    e.preventDefault();
    var form = e.target;
    var input = {
      title: form.querySelector('#o-title').value,
      category: form.querySelector('#o-cat').value,
      level: form.querySelector('#o-level').value,
      durationMins: Number(form.querySelector('#o-dur').value),
      cost: Number(form.querySelector('#o-cost').value),
      description: form.querySelector('#o-desc').value,
      slots: ui.draftSlots.slice()
    };
    var r = SS.createOffer(data, ui.memberId, input, new Date());
    if (!r.ok) { showFormMsg('error', r.error); return; }
    persist();
    ui.draftSlots = [];
    render();
    toast('Offer published: ' + r.offer.title, 'ok');
    window.scrollTo(0, 0);
  }

  /* ---------------- wiring ---------------- */

  function bind() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { ui.q = q.value; refreshGrid(); });
    var cat = document.getElementById('f-cat');
    if (cat) cat.addEventListener('change', function () { ui.category = cat.value; refreshGrid(); });
    var lvl = document.getElementById('f-level');
    if (lvl) lvl.addEventListener('change', function () { ui.level = lvl.value; refreshGrid(); });
    var srt = document.getElementById('f-sort');
    if (srt) srt.addEventListener('change', function () { ui.sort = srt.value; refreshGrid(); });
    var sel = document.getElementById('member-select');
    if (sel) sel.addEventListener('change', function () {
      ui.memberId = sel.value;
      ui.tab = 'All';
      render();
      toast('Acting as ' + member().name, 'ok');
    });
    var form = document.getElementById('offer-form');
    if (form) form.addEventListener('submit', submitOffer);
  }

  function render() {
    document.documentElement.setAttribute('data-theme', theme);
    var app = document.getElementById('app');
    app.innerHTML = header() + '<main class="wrap">' + viewHtml() + footer() + '</main>';
    renderModal();
    bind();
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'pick-slot') return;    /* handled by the change listener */
    e.preventDefault();
    onAction(act, el);
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el && el.getAttribute && el.getAttribute('data-act') === 'pick-slot') {
      ui.slotId = el.value;
      ui.modalError = '';
      renderModal();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && ui.modal) { ui.modal = null; ui.modalError = ''; renderModal(); }
  });

  window.addEventListener('storage', function (e) {
    if (e.key !== SS.STORAGE_KEY) return;
    var next = SS.load();
    if (next) { data = next; render(); }
  });

  /* first paint */
  render();
  window.SkillSwap = { get state() { return data; }, SS: SS, ui: ui, render: render };
})();
