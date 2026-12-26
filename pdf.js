/* InvoiceKit - draws the invoice as a real (vector) PDF with jsPDF.
   window.InvoicePdf.build(invoice, totals) returns a jsPDF document; the caller saves it.
   jsPDF's built-in Helvetica covers Latin letters only, so text is cleaned with pdfText(). */
'use strict';

(function () {
  // Currency prefixes that the built-in PDF font can draw (the rupee sign is not in it).
  var PDF_SYMBOL = { INR: 'Rs. ', USD: '$', EUR: '\u20AC', GBP: '\u00A3', AUD: 'A$', CAD: 'C$', AED: 'AED ', SGD: 'S$' };
  var LOCALE = { INR: 'en-IN', USD: 'en-US', EUR: 'en-IE', GBP: 'en-GB', AUD: 'en-AU', CAD: 'en-CA', AED: 'en-AE', SGD: 'en-SG' };

  function pdfText(s) {
    return String(s == null ? '' : s)
      .replace(/\u20B9/g, 'Rs.')
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...')
      .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF\u20AC]/g, '?');
  }

  function money(n, cur) {
    var num = new Intl.NumberFormat(LOCALE[cur] || 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    return (PDF_SYMBOL[cur] || (cur + ' ')) + num;
  }

  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return [230, 57, 70];
    var v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }

  function niceDate(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function build(inv, totals) {
    var jsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDF) throw new Error('The PDF library did not load. Check your internet connection and reload the page.');
    var doc = new jsPDF({ unit: 'mm', format: 'a4' });
    var W = 210, M = 16, R = W - M;
    var brand = hexToRgb(inv.brandColor);
    var cur = inv.currency;
    var ink = [31, 35, 40], muted = [91, 99, 110], rule = [228, 230, 233];

    doc.setProperties({ title: pdfText('Invoice ' + inv.number), creator: 'InvoiceKit' });

    // accent bar
    doc.setFillColor(brand[0], brand[1], brand[2]);
    doc.rect(0, 0, W, 5, 'F');

    // ---- business block (left)
    var y = 18;
    if (inv.logo) {
      try {
        var p = doc.getImageProperties(inv.logo);
        var maxW = 45, maxH = 20, ratio = Math.min(maxW / p.width, maxH / p.height);
        var lw = p.width * ratio, lh = p.height * ratio;
        doc.addImage(inv.logo, p.fileType || 'PNG', M, y - 4, lw, lh);
        y += lh + 2;
      } catch (e) { /* a broken logo never blocks the PDF */ }
    }
    doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
    doc.text(pdfText(inv.business.name || ''), M, y + 2);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(muted[0], muted[1], muted[2]);
    var bizLines = [];
    [inv.business.address, inv.business.email, inv.business.phone].forEach(function (s) {
      if (s) bizLines = bizLines.concat(doc.splitTextToSize(pdfText(s), 95));
    });
    doc.text(bizLines, M, y + 7);
    var leftBottom = y + 7 + bizLines.length * 4;

    // ---- title block (right)
    doc.setTextColor(brand[0], brand[1], brand[2]);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(24);
    doc.text(pdfText(inv.title || 'INVOICE'), R, 22, { align: 'right' });
    doc.setFontSize(9);
    var meta = [['Invoice no.', inv.number], ['Issue date', niceDate(inv.issueDate)], ['Due date', niceDate(inv.dueDate)]];
    var my = 30;
    meta.forEach(function (row) {
      if (!row[1]) return;
      doc.setFont('helvetica', 'normal'); doc.setTextColor(muted[0], muted[1], muted[2]);
      doc.text(row[0], R - 34, my, { align: 'right' });
      doc.setFont('helvetica', 'bold'); doc.setTextColor(ink[0], ink[1], ink[2]);
      doc.text(pdfText(row[1]), R, my, { align: 'right' });
      my += 5;
    });

    // ---- bill to
    y = Math.max(leftBottom, my) + 8;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(brand[0], brand[1], brand[2]);
    doc.text('BILL TO', M, y);
    doc.setFontSize(11); doc.setTextColor(ink[0], ink[1], ink[2]);
    doc.text(pdfText(inv.client.name || ''), M, y + 5.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(muted[0], muted[1], muted[2]);
    var cliLines = [];
    [inv.client.address, inv.client.email].forEach(function (s) {
      if (s) cliLines = cliLines.concat(doc.splitTextToSize(pdfText(s), 110));
    });
    doc.text(cliLines, M, y + 10.5);
    y = y + 10.5 + cliLines.length * 4 + 6;

    // ---- items table
    var col = { n: M + 2, d: M + 10, q: 128, r: 158, a: R - 2 };
    function tableHeader() {
      doc.setFillColor(243, 244, 246);
      doc.rect(M, y, R - M, 8, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(muted[0], muted[1], muted[2]);
      doc.text('#', col.n, y + 5.3);
      doc.text('DESCRIPTION', col.d, y + 5.3);
      doc.text('QTY', col.q, y + 5.3, { align: 'right' });
      doc.text('RATE', col.r, y + 5.3, { align: 'right' });
      doc.text('AMOUNT', col.a, y + 5.3, { align: 'right' });
      y += 8;
    }
    tableHeader();
    doc.setFontSize(9.5);
    totals.lines.forEach(function (line, i) {
      var desc = doc.splitTextToSize(pdfText(line.description || '-'), col.q - col.d - 22);
      var h = Math.max(1, desc.length) * 4.4 + 3.6;
      if (y + h > 270) { doc.addPage(); y = 18; tableHeader(); doc.setFontSize(9.5); }
      doc.setFont('helvetica', 'normal'); doc.setTextColor(138, 144, 153);
      doc.text(String(i + 1), col.n, y + 5);
      doc.setTextColor(ink[0], ink[1], ink[2]);
      doc.text(desc, col.d, y + 5);
      doc.text(String(line.qty), col.q, y + 5, { align: 'right' });
      doc.text(money(line.rate, cur), col.r, y + 5, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(money(line.amount, cur), col.a, y + 5, { align: 'right' });
      y += h;
      doc.setDrawColor(rule[0], rule[1], rule[2]); doc.setLineWidth(0.2);
      doc.line(M, y, R, y);
    });

    // ---- totals
    var rows = [['Subtotal', totals.subtotal]];
    if (totals.discount > 0) rows.push(['Discount (' + inv.discountRate + '%)', -totals.discount]);
    if (totals.tax > 0) rows.push([pdfText((inv.taxLabel || 'Tax') + ' (' + inv.taxRate + '%)'), totals.tax]);
    if (y + rows.length * 6 + 16 > 280) { doc.addPage(); y = 18; }
    y += 7;
    var tx = 122;
    doc.setFontSize(9.5);
    rows.forEach(function (r) {
      doc.setFont('helvetica', 'normal'); doc.setTextColor(muted[0], muted[1], muted[2]);
      doc.text(r[0], tx, y);
      doc.setFont('helvetica', 'bold'); doc.setTextColor(ink[0], ink[1], ink[2]);
      doc.text((r[1] < 0 ? '- ' : '') + money(Math.abs(r[1]), cur), R - 2, y, { align: 'right' });
      y += 6;
    });
    doc.setFillColor(brand[0], brand[1], brand[2]);
    doc.roundedRect(tx - 3, y - 4, R - tx + 3, 10, 1.2, 1.2, 'F');
    doc.setTextColor(255, 255, 255); doc.setFontSize(11);
    doc.text('Total', tx, y + 2.6);
    doc.text(money(totals.total, cur), R - 2, y + 2.6, { align: 'right' });
    y += 16;

    // ---- notes
    if (inv.notes) {
      var notes = doc.splitTextToSize(pdfText(inv.notes), R - M);
      if (y + notes.length * 4.4 + 10 > 285) { doc.addPage(); y = 18; }
      doc.setDrawColor(rule[0], rule[1], rule[2]); doc.line(M, y, R, y);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(brand[0], brand[1], brand[2]);
      doc.text('NOTES AND PAYMENT DETAILS', M, y + 6);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(63, 70, 80);
      doc.text(notes, M, y + 11.5);
    }

    // ---- page numbers when the invoice runs over one page
    var pages = doc.getNumberOfPages();
    if (pages > 1) {
      for (var pg = 1; pg <= pages; pg++) {
        doc.setPage(pg);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(150, 150, 150);
        doc.text('Page ' + pg + ' of ' + pages, R, 290, { align: 'right' });
      }
    }
    return doc;
  }

  window.InvoicePdf = { build: build, money: money, pdfText: pdfText };
})();
