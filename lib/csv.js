'use strict';

// Parser CSV/TSV minimalista (comillas, saltos de línea dentro de celdas, BOM).
// Detecta el separador (tab, coma o punto y coma) con la primera línea.
function parseCsv(text) {
  text = String(text || '').replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => first.split(ch).length - 1;
  const cands = [['\t', count('\t')], [',', count(',')], [';', count(';')]];
  cands.sort((a, b) => b[1] - a[1]);
  const sep = cands[0][1] > 0 ? cands[0][0] : ',';

  const rows = [];
  let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false;
      } else cell += c;
    } else if (c === '"' && cell === '') {
      inQ = true;
    } else if (c === sep) {
      row.push(cell); cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function toCsv(rows) {
  const q = (v) => {
    v = v == null ? '' : String(v);
    return /[",\n\r;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  return '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}

module.exports = { parseCsv, toCsv };
