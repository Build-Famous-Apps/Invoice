/* InvoiceKit (core) - one invoice at a time, saved in this browser, downloaded as a PDF. */
'use strict';

(function () {
  var KEY = 'invoicekit:draft';
  var LOCALE = { INR: 'en-IN', USD: 'en-US', EUR: 'en-IE', GBP: 'en-GB', AUD: 'en-AU', CAD: 'en-CA', AED: 'en-AE', SGD: 'en-SG' };
  var $ = function (id) { return document.getElementById(id); };

  // ------------------------------------------------------------ helpers
  function today(offsetDays) {
    var d = new Date();
    d.setDate(d.getDate() + (offsetDays || 0));
    var m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function num(v, fallback) {
    var n = parseFloat(v);
    return isFinite(n) ? n : (fallback || 0);
  }
  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function uid() { return Math.random().toString(36).slice(2, 10); }
  function fmt(n, cur) {
    try { return new Intl.NumberFormat(LOCALE[cur] || 'en-US', { style: 'currency', currency: cur }).format(n); }
    catch (e) { return cur + ' ' + n.toFixed(2); }
  }
  function niceDate(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T00:00:00');
    return isNaN(d) ? iso : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  // ------------------------------------------------------------ the invoice
  function blankItem() { return { id: uid(), description: '', qty: 1, rate: 0 }; }

  function newInvoice(prev) {
    var biz = prev ? prev.business : { name: '', address: '', email: '', phone: '' };
    return {
      business: { name: biz.name, address: biz.address, email: biz.email, phone: biz.phone },
      logo: prev ? prev.logo : '',
      brandColor: prev ? prev.brandColor : '#e63946',
      client: { name: '', address: '', email: '' },
      number: prev ? nextNumber(prev.number) : 'INV-0001',
      issueDate: today(0),
      dueDate: today(15),
      currency: prev ? prev.currency : 'INR',
      items: [blankItem()],
      discountRate: 0,
      taxRate: prev ? prev.taxRate : 0,
      taxLabel: prev ? prev.taxLabel : 'Tax',
      notes: prev ? prev.notes : '',
    };
  }

  // "INV-0007" -> "INV-0008", "2026/15" -> "2026/16", keeps the zero padding
  function nextNumber(n) {
    var m = /^(.*?)(\d+)(\D*)$/.exec(n || '');
    if (!m) return (n || 'INV') + '-2';
    var next = String(parseInt(m[2], 10) + 1).padStart(m[2].length, '0');
    return m[1] + next + m[3];
  }

  function calc(inv) {
    var lines = inv.items.map(function (it) {
      var qty = Math.max(0, num(it.qty)), rate = Math.max(0, num(it.rate));
      return { description: it.description, qty: qty, rate: rate, amount: round2(qty * rate) };
    });
    var subtotal = round2(lines.reduce(function (s, l) { return s + l.amount; }, 0));
    var discount = round2(subtotal * Math.min(100, Math.max(0, num(inv.discountRate))) / 100);
    var taxable = round2(subtotal - discount);
    var tax = round2(taxable * Math.max(0, num(inv.taxRate)) / 100);
    return { lines: lines, subtotal: subtotal, discount: discount, taxable: taxable, tax: tax, total: round2(taxable + tax) };
  }

  function load() {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && saved.business && Array.isArray(saved.items)) {
        var base = newInvoice();
        saved = Object.assign(base, saved);
        if (!saved.items.length) saved.items = [blankItem()];
        saved.items.forEach(function (it) { if (!it.id) it.id = uid(); });
        return saved;
      }
    } catch (e) { /* damaged data: start fresh */ }
    return newInvoice();
  }

  var inv = load();
  var saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(KEY, JSON.stringify(inv)); }
      catch (e) { showBanner('Your browser storage is full, so this invoice could not be saved. Try a smaller logo.'); }
    }, 300);
  }

  // ------------------------------------------------------------ messages and dialog
  function showBanner(text, ok) {
    var b = $('banner');
    b.textContent = text;
    b.className = 'banner' + (ok ? ' ok' : '');
    b.hidden = false;
    clearTimeout(showBanner.t);
    showBanner.t = setTimeout(function () { b.hidden = true; }, ok ? 3000 : 7000);
  }

  function confirmDialog(title, text, okLabel, onOk) {
    $('dialogTitle').textContent = title;
    $('dialogText').textContent = text;
    var actions = $('dialogActions');
    actions.textContent = '';
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'btn btn-ghost'; cancel.textContent = 'Cancel';
    var ok = document.createElement('button');
    ok.type = 'button'; ok.className = 'btn btn-primary'; ok.textContent = okLabel;
    actions.appendChild(cancel); actions.appendChild(ok);
    var close = function () { $('dialog').hidden = true; document.removeEventListener('keydown', onKey); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    cancel.onclick = close;
    ok.onclick = function () { close(); onOk(); };
    $('dialog').hidden = false;
    document.addEventListener('keydown', onKey);
    ok.focus();
  }

  // ------------------------------------------------------------ form <-> state
  var simple = {
    bizName: ['business', 'name'], bizAddress: ['business', 'address'], bizEmail: ['business', 'email'], bizPhone: ['business', 'phone'],
    cliName: ['client', 'name'], cliAddress: ['client', 'address'], cliEmail: ['client', 'email'],
    invNumber: [null, 'number'], issueDate: [null, 'issueDate'], dueDate: [null, 'dueDate'], currency: [null, 'currency'],
    discount: [null, 'discountRate'], taxRate: [null, 'taxRate'], taxLabel: [null, 'taxLabel'], notes: [null, 'notes'],
    brandColor: [null, 'brandColor'],
  };

  function fillForm() {
    Object.keys(simple).forEach(function (id) {
      var path = simple[id];
      var v = path[0] ? inv[path[0]][path[1]] : inv[path[1]];
      $(id).value = v == null ? '' : v;
    });
    $('brandHex').textContent = String(inv.brandColor).toUpperCase();
    renderLogo();
    renderItems();
  }

  Object.keys(simple).forEach(function (id) {
    $(id).addEventListener('input', function (e) {
      var path = simple[id];
      var v = e.target.value;
      if (path[0]) inv[path[0]][path[1]] = v; else inv[path[1]] = v;
      if (id === 'brandColor') $('brandHex').textContent = v.toUpperCase();
      if (id === 'currency') renderItems();
      e.target.classList.remove('invalid');
      render();
      save();
    });
  });

  // ------------------------------------------------------------ items editor
  function renderItems() {
    var box = $('items');
    box.textContent = '';
    inv.items.forEach(function (it) {
      var row = document.createElement('div');
      row.className = 'item';
      row.dataset.id = it.id;

      var desc = document.createElement('input');
      desc.placeholder = 'Item or service'; desc.maxLength = 200; desc.value = it.description;
      desc.setAttribute('aria-label', 'Description');
      var qty = document.createElement('input');
      qty.type = 'number'; qty.min = '0'; qty.step = 'any'; qty.inputMode = 'decimal'; qty.value = it.qty;
      qty.setAttribute('aria-label', 'Quantity');
      var rate = document.createElement('input');
      rate.type = 'number'; rate.min = '0'; rate.step = 'any'; rate.inputMode = 'decimal'; rate.value = it.rate || '';
      rate.placeholder = '0.00'; rate.setAttribute('aria-label', 'Rate');
      var amount = document.createElement('div');
      amount.className = 'amount';
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'btn-icon'; del.textContent = '\u00D7'; del.setAttribute('aria-label', 'Remove item');

      function update() {
        it.description = desc.value; it.qty = qty.value; it.rate = rate.value;
        amount.textContent = fmt(round2(Math.max(0, num(qty.value)) * Math.max(0, num(rate.value))), inv.currency);
        desc.classList.remove('invalid');
        render(); save();
      }
      [desc, qty, rate].forEach(function (el) { el.addEventListener('input', update); });
      desc.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); addItem(); }
      });
      del.addEventListener('click', function () {
        if (inv.items.length === 1) { inv.items = [blankItem()]; }
        else inv.items = inv.items.filter(function (x) { return x.id !== it.id; });
        renderItems(); render(); save();
      });
      amount.textContent = fmt(round2(Math.max(0, num(it.qty)) * Math.max(0, num(it.rate))), inv.currency);
      row.appendChild(cell(desc, '', 'desc')); row.appendChild(cell(qty, 'Qty', 'qty')); row.appendChild(cell(rate, 'Rate', 'rate'));
      row.appendChild(amount); row.appendChild(del);
      box.appendChild(row);
    });
  }

  // each field sits in a label with a small caption that only shows on phones
  function cell(inputEl, caption, cls) {
    var l = document.createElement('label');
    l.className = 'cell ' + cls;
    if (caption) { var c = document.createElement('span'); c.className = 'cap'; c.textContent = caption; l.appendChild(c); }
    l.appendChild(inputEl);
    return l;
  }

  function addItem() {
    if (inv.items.length >= 100) { showBanner('An invoice can have up to 100 items.'); return; }
    var it = blankItem();
    inv.items.push(it);
    renderItems(); render(); save();
    var last = $('items').lastElementChild;
    if (last) last.querySelector('.desc input').focus();
  }
  $('addItem').addEventListener('click', addItem);

  // ------------------------------------------------------------ logo
  function renderLogo() {
    var has = !!inv.logo;
    $('logoImg').hidden = !has;
    $('logoEmpty').hidden = has;
    $('logoRemove').hidden = !has;
    if (has) $('logoImg').src = inv.logo;
  }

  $('logoInput').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { showBanner('Please choose a PNG, JPG or WebP image.'); return; }
    if (file.size > 2 * 1024 * 1024) { showBanner('That image is over 2 MB. Please choose a smaller one.'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        // shrink to at most 600px wide so it saves quickly and keeps the PDF small
        var scale = Math.min(1, 600 / img.width, 300 / img.height);
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        inv.logo = c.toDataURL('image/png');
        renderLogo(); render(); save();
      };
      img.onerror = function () { showBanner('That image could not be opened. Try a different file.'); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
  $('logoRemove').addEventListener('click', function () { inv.logo = ''; renderLogo(); render(); save(); });

  // ------------------------------------------------------------ live preview
  function render() {
    var t = calc(inv);
    var cur = inv.currency;
    var paper = $('paper');
    paper.style.setProperty('--brand', inv.brandColor || '#e63946');

    $('pLogo').hidden = !inv.logo;
    if (inv.logo) $('pLogo').src = inv.logo;
    setText('pBizName', inv.business.name, 'Your business name');
    $('pBizDetails').textContent = [inv.business.address, inv.business.email, inv.business.phone].filter(Boolean).join('\n');

    var meta = $('pMeta');
    meta.textContent = '';
    [['Invoice no.', inv.number], ['Issue date', niceDate(inv.issueDate)], ['Due date', niceDate(inv.dueDate)]].forEach(function (r) {
      if (!r[1]) return;
      var a = document.createElement('span'); a.textContent = r[0];
      var b = document.createElement('span'); b.textContent = r[1];
      meta.appendChild(a); meta.appendChild(b);
    });

    setText('pCliName', inv.client.name, 'Client name');
    $('pCliDetails').textContent = [inv.client.address, inv.client.email].filter(Boolean).join('\n');

    var body = $('pItems');
    body.textContent = '';
    t.lines.forEach(function (l, i) {
      var tr = document.createElement('tr');
      [String(i + 1), l.description || '\u2014', String(l.qty), fmt(l.rate, cur), fmt(l.amount, cur)].forEach(function (v, k) {
        var td = document.createElement('td');
        td.textContent = v;
        if (k >= 2) td.className = 'num';
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });

    var tot = $('pTotals');
    tot.textContent = '';
    var rows = [['Subtotal', fmt(t.subtotal, cur)]];
    if (t.discount > 0) rows.push(['Discount (' + num(inv.discountRate) + '%)', '- ' + fmt(t.discount, cur)]);
    if (t.tax > 0) rows.push([(inv.taxLabel || 'Tax') + ' (' + num(inv.taxRate) + '%)', fmt(t.tax, cur)]);
    rows.forEach(function (r) {
      var a = document.createElement('span'); a.textContent = r[0];
      var b = document.createElement('span'); b.textContent = r[1];
      tot.appendChild(a); tot.appendChild(b);
    });
    var grand = document.createElement('div'); grand.className = 'grand';
    var g1 = document.createElement('span'); g1.textContent = 'Total';
    var g2 = document.createElement('span'); g2.textContent = fmt(t.total, cur);
    grand.appendChild(g1); grand.appendChild(g2);
    tot.appendChild(grand);

    $('pNotes').textContent = inv.notes || '';
    $('pNotes').hidden = !inv.notes;
  }

  function setText(id, value, placeholder) {
    var el = $(id);
    el.textContent = value || placeholder;
    el.classList.toggle('p-empty', !value);
  }

  // ------------------------------------------------------------ download
  function check() {
    var problems = [];
    if (!String(inv.business.name).trim()) { problems.push('your business name'); $('bizName').classList.add('invalid'); }
    if (!String(inv.client.name).trim()) { problems.push('the client name'); $('cliName').classList.add('invalid'); }
    if (!String(inv.number).trim()) { problems.push('an invoice number'); $('invNumber').classList.add('invalid'); }
    var filled = inv.items.filter(function (it) { return String(it.description).trim() && num(it.rate) > 0; });
    if (!filled.length) {
      problems.push('at least one item with a description and a rate');
      var first = document.querySelector('#items .desc input');
      if (first) first.classList.add('invalid');
    }
    if (inv.dueDate && inv.issueDate && inv.dueDate < inv.issueDate) problems.push('a due date on or after the issue date');
    return problems;
  }

  $('pdfBtn').addEventListener('click', function () {
    var problems = check();
    if (problems.length) { showBanner('Before downloading, add ' + problems.join(', ') + '.'); return; }
    try {
      // leave out empty rows so the PDF only shows real items
      var copy = Object.assign({}, inv, { items: inv.items.filter(function (it) { return String(it.description).trim() || num(it.rate) > 0; }) });
      var doc = window.InvoicePdf.build(copy, calc(copy));
      var name = String(inv.number).replace(/[^\w.-]+/g, '-') || 'invoice';
      doc.save(name + '.pdf');
      showBanner('Downloaded ' + name + '.pdf', true);
    } catch (e) {
      showBanner(e.message || 'The PDF could not be created.');
    }
  });

  $('newBtn').addEventListener('click', function () {
    confirmDialog('Start a new invoice?', 'Your business details, logo and notes are kept. The client and items are cleared, and the number goes up by one.', 'Start new', function () {
      inv = newInvoice(inv);
      fillForm(); render(); save();
      showBanner('New invoice ' + inv.number + ' started.', true);
    });
  });

  document.getElementById('editor').addEventListener('submit', function (e) { e.preventDefault(); });

  fillForm();
  render();
})();
