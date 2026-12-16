'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const VIEWS = {
  recinto: { estado: 'en_recinto', titulo: 'Terminales en el recinto',
    desc: 'Terminales asignadas al recinto: deben estar físicamente aquí y funcionales.',
    cols: [['id', 'ID'], ['serial', 'Número de serie'], ['recinto', 'Recinto'], ['caja', 'Caja'], ['fecha_alta', 'Fecha de alta'], ['notas', 'Notas']] },
  enviadas: { estado: 'enviada', titulo: 'Terminales enviadas a otro lugar',
    desc: 'Terminales que salieron del recinto. Se muestra el último envío de cada una.',
    cols: [['id', 'ID'], ['serial', 'Número de serie'], ['fecha', 'Fecha de envío'], ['destino', 'Destino'], ['notas', 'Notas']] },
  danadas: { estado: 'danada', titulo: 'Terminales dañadas',
    desc: 'Terminales que ya no forman parte del inventario operativo.',
    cols: [['id', 'ID'], ['serial', 'Número de serie'], ['evento', 'Evento donde se dañó'], ['fecha_envio', 'Fecha de envío'], ['destino', 'Enviada a'], ['notas', 'Notas']] },
};

async function api(path, opts) {
  const r = await fetch(path, opts);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Error');
  return data;
}

async function refreshCounts() {
  const r = await api('/api/resumen');
  $('#n-recinto').textContent = r.en_recinto;
  $('#n-enviadas').textContent = r.enviada;
  $('#n-danadas').textContent = r.danada;
  return r;
}

/* ---------------------------- vistas de tabla ---------------------------- */
const ICON = {
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v12m0 0 5-5m-5 5-5-5M4 20h16"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};

async function renderTabla(key) {
  const v = VIEWS[key];
  const [rows, res] = await Promise.all([api('/api/terminales?estado=' + v.estado), refreshCounts()]);
  let sort = { k: null, dir: 1 }, campo = '*', filtro = '', page = 1;
  let size = 25;
  try { size = Number(localStorage.getItem('psize')) || 25; } catch (e) {}
  $('#main').innerHTML = `
    <div class="page-head">
      <h1>${v.titulo}</h1>
      <div class="actions">
        <button class="icon-btn" id="exp" title="Exportar a CSV" aria-label="Exportar a CSV">${ICON.download}</button>
        <a class="icon-btn" href="#cargar" title="Cargar datos" aria-label="Cargar datos">${ICON.upload}</a>
      </div>
    </div>
    <p class="muted" style="margin-bottom:0">${v.desc}</p>
    ${key === 'enviadas' && res.porDestino.length ? `<div class="chips">${res.porDestino.map((d) => `<span class="chip">${esc(d.destino)}: ${d.n}</span>`).join('')}</div>` : ''}
    <div class="filters">
      <select id="campo"><option value="*">Todos los campos</option>${v.cols.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
      <input type="search" id="q" placeholder="Escribe y presiona enter">
      <button class="icon-btn" id="go" aria-label="Buscar">${ICON.search}</button>
      <span class="spacer"></span>
      <button class="link" id="clear">${ICON.trash} Limpiar filtros</button>
    </div>
    <div class="table-card"><table><thead><tr>${v.cols.map(([k, l]) => `<th data-k="${k}">${l}</th>`).join('')}</tr></thead><tbody id="tb"></tbody></table></div>
    <div class="pager" id="pager"></div>`;

  const pintarPager = (total, pages, from, shown) => {
    const nums = [];
    [1, page - 2, page - 1, page, page + 1, page + 2, pages].forEach((n) => { if (n >= 1 && n <= pages && !nums.includes(n)) nums.push(n); });
    nums.sort((a, b) => a - b);
    let btns = '', prev = 0;
    for (const n of nums) {
      if (n - prev > 1) btns += '<span class="gap">…</span>';
      btns += `<button class="pg ${n === page ? 'cur' : ''}" data-p="${n}">${n}</button>`;
      prev = n;
    }
    $('#pager').innerHTML = `
      <div>${total ? `Mostrando ${from + 1}–${from + shown} de ${total} terminales${total !== rows.length ? ` (filtradas de ${rows.length})` : ''}` : 'Sin resultados'}</div>
      <div class="pnav">
        <label class="psize">Filas por página <select id="psize">${[10, 25, 50, 100].map((n) => `<option ${n === size ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <button class="pg" data-p="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Anterior">‹</button>${btns}<button class="pg" data-p="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="Siguiente">›</button>
      </div>`;
  };

  const DIM = ['Sin Nota', 'Sin Definir'];
  const draw = () => {
    let data = rows.filter((r) => {
      if (!filtro) return true;
      const vals = campo === '*' ? Object.values(r) : [r[campo]];
      return vals.some((x) => String(x ?? '').toLowerCase().includes(filtro));
    });
    if (sort.k) data = [...data].sort((a, b) => String(a[sort.k] ?? '').localeCompare(String(b[sort.k] ?? ''), 'es', { numeric: true }) * sort.dir);
    const total = data.length, pages = Math.max(1, Math.ceil(total / size));
    if (page > pages) page = pages;
    const from = total ? (page - 1) * size : 0;
    data = data.slice(from, from + size);
    pintarPager(total, pages, from, data.length);
    document.querySelectorAll('th[data-k]').forEach((th) => {
      th.classList.toggle('sorted', th.dataset.k === sort.k);
      th.classList.toggle('desc', th.dataset.k === sort.k && sort.dir < 0);
    });
    $('#tb').innerHTML = data.length ? data.map((r) => `<tr data-id="${esc(r.id)}">${v.cols.map(([k]) => {
      let val = k === 'notas' ? r[k] || 'Sin Nota' : r[k];
      if (val == null || val === '') val = '-';
      const cls = [k === 'id' ? 'mono' : '', ['notas', 'evento'].includes(k) ? 'wrap' : '', DIM.includes(val) || val === '-' ? 'dim' : ''].join(' ').trim();
      return `<td class="${cls}">${esc(val)}</td>`;
    }).join('')}</tr>`).join('')
      : `<tr><td colspan="${v.cols.length}" class="empty">No hay terminales que coincidan.</td></tr>`;
  };
  const aplicar = () => { page = 1; campo = $('#campo').value; filtro = $('#q').value.trim().toLowerCase(); draw(); };
  draw();
  $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') aplicar(); });
  $('#q').addEventListener('input', (e) => { if (!e.target.value) aplicar(); });
  $('#pager').onclick = (e) => {
    const b = e.target.closest('button[data-p]');
    if (!b || b.disabled) return;
    page = Number(b.dataset.p); draw();
    $('.table-card').scrollIntoView({ block: 'nearest' });
  };
  $('#pager').onchange = (e) => {
    if (e.target.id !== 'psize') return;
    size = Number(e.target.value); page = 1;
    try { localStorage.setItem('psize', String(size)); } catch (err) {}
    draw();
  };
  $('#go').onclick = aplicar;
  $('#campo').onchange = aplicar;
  $('#clear').onclick = () => { $('#q').value = ''; $('#campo').value = '*'; aplicar(); };
  document.querySelectorAll('th[data-k]').forEach((th) => th.onclick = () => {
    sort = { k: th.dataset.k, dir: sort.k === th.dataset.k ? -sort.dir : 1 }; page = 1; draw();
  });
  $('#tb').onclick = (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) abrirDetalle(tr.dataset.id); };
  $('#exp').onclick = () => {
    const q = (x) => '"' + String(x ?? '').replace(/"/g, '""') + '"';
    const csv = '\uFEFF' + [v.cols.map(([, l]) => q(l)).join(','), ...rows.map((r) => v.cols.map(([k]) => q(k === 'notas' ? r[k] || 'Sin Nota' : r[k])).join(','))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `terminales_${key}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };
}

async function abrirDetalle(id) {
  try {
    const d = await api('/api/terminales/' + encodeURIComponent(id));
    $('#m-title').textContent = d.terminal.id;
    $('#m-body').innerHTML = `<p><b>Serie:</b> <span class="mono">${esc(d.terminal.serial)}</span> · <b>Estado:</b> ${esc({ en_recinto: 'En recinto', enviada: 'Enviada', danada: 'Dañada' }[d.terminal.estado])}</p>
      <ul class="tl">${d.historial.map((h) => `<li><span class="badge b-${h.tipo}">${h.tipo}</span> <span class="d">${esc(h.fecha)}</span><br>${esc(h.detalle)}${h.notas && h.notas !== 'Sin Nota' ? `<br><span class="d">${esc(h.notas)}</span>` : ''}</li>`).join('')}</ul>`;
    $('#modal').showModal();
  } catch (e) { alert(e.message); }
}

/* ---------------------------- carga masiva ---------------------------- */
function renderCargar() {
  $('#main').innerHTML = `
    <div class="page-head"><h1>Carga masiva</h1></div>
    <section class="card" style="margin-top:16px">
      <p class="sub">Trabaja en Google Sheets con tres pestañas (<b>Altas</b>, <b>Movimientos</b>, <b>Danadas</b>), descárgalo como Excel y súbelo aquí.</p>
      <div class="steps">
        <div><h3>1 · Descarga la plantilla</h3>
          <div class="row"><a class="btn primary" href="/api/plantilla.xlsx">Plantilla Excel (3 pestañas)</a></div>
          <div class="row"><a class="btn" href="/api/plantilla/altas.csv">Altas.csv</a><a class="btn" href="/api/plantilla/movimientos.csv">Movimientos.csv</a><a class="btn" href="/api/plantilla/danadas.csv">Danadas.csv</a></div>
          <ol><li>En Google Sheets: Archivo → Importar → sube la plantilla.</li><li>Llena tus datos y borra las filas de ejemplo.</li><li>Archivo → Descargar → <b>Microsoft Excel (.xlsx)</b>.</li></ol></div>
        <div><h3>2 · Sube el archivo</h3>
          <div class="row"><input type="file" id="file" accept=".xlsx,.csv,.tsv,.txt"></div>
          <div class="row"><label>Tipo de carga&nbsp;<select id="tipo">
            <option value="auto">Automático (por nombre de pestaña/archivo)</option>
            <option value="altas">Altas</option><option value="movimientos">Movimientos</option><option value="danadas">Dañadas</option></select></label></div>
          <div class="row"><label>Recinto (opcional)&nbsp;<input type="text" id="recinto" placeholder="Ej. Toluca"></label></div>
          <p class="sub" style="margin:-4px 0 4px;font-size:12px">Se aplica a las altas que no traigan columna recinto. Si lo dejas vacío: “Sin Definir”.</p>
          <p class="sub" style="margin:8px 0 4px">…o pega filas copiadas de Google Sheets (con encabezados):</p>
          <textarea id="texto" placeholder="id	evento	fecha	destino&#10;TMYSO-0002	América vs Chivas	2026-02-15	CDMX"></textarea>
          <div class="row"><button id="validar">Validar</button><button id="importar" class="primary">Validar e importar</button></div></div>
      </div>
      <div id="resultado"></div>
    </section>
    <section class="card rules">
      <h3 style="margin-top:0">Reglas</h3>
      <ul>
        <li><b>Altas</b>: <code>id</code> (TMYSO-xxxx) y <code>serial</code> obligatorios; ambos únicos. <code>recinto</code>, <code>caja</code>, <code>fecha</code> y <code>notas</code> opcionales (recinto y caja valen “Sin Definir” si no vienen). También acepta una lista simple sin encabezados: ID | serie | “Caja N” (la caja aplica a las filas siguientes).</li>
        <li><b>Movimientos</b>: <code>id</code> y <code>tipo</code> (ENVIO / REGRESO) obligatorios; <code>fecha</code> opcional. En un ENVIO el <code>destino</code> es obligatorio. Solo se envía lo que está en recinto y solo regresa lo que está enviado.</li>
        <li><b>Dañadas</b>: <code>id</code>, <code>evento</code> y <code>destino</code> son <b>obligatorios</b>; <code>fecha</code> es opcional.</li>
        <li>Las tres cargas usan la misma columna <code>fecha</code> (<code>AAAA-MM-DD</code> o <code>DD/MM/AAAA</code>). Si no viene la columna o la celda está vacía, se usa la del día de la carga. Si una sola fila falla, <b>no se guarda nada</b> y verás qué corregir.</li>
      </ul>
    </section>`;
  const file = $('#file');
  const run = async (dryRun) => {
    const out = $('#resultado');
    const body = { tipo: $('#tipo').value, dryRun, recinto: $('#recinto').value.trim() };
    const f = file.files[0];
    try {
      if (f) {
        body.filename = f.name;
        const buf = new Uint8Array(await f.arrayBuffer());
        let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        body.data = btoa(bin);
      } else if ($('#texto').value.trim()) body.texto = $('#texto').value;
      else { out.innerHTML = '<div class="msg bad">Sube un archivo o pega datos primero.</div>'; return; }
      out.innerHTML = '<div class="msg info">Procesando…</div>';
      const r = await api('/api/importar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      pintarResultado(r);
      if (r.guardado) { await refreshCounts(); file.value = ''; $('#texto').value = ''; }
    } catch (e) { out.innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; }
  };
  $('#validar').onclick = () => run(true);
  $('#importar').onclick = () => run(false);
}

function pintarResultado(r) {
  const head = r.guardado ? '<div class="msg ok">✔ Importación completada y guardada.</div>'
    : r.ok ? '<div class="msg info">✔ Todo es válido. No se guardó nada (modo validar). Pulsa “Validar e importar” para guardar.</div>'
    : `<div class="msg bad">✖ Hay ${r.errores.length} error(es). No se guardó nada: corrige y vuelve a subir.</div>`;
  const res = `<div class="tablewrap"><table><thead><tr><th>Hoja</th><th>Tipo</th><th>Filas</th><th>Válidas</th></tr></thead><tbody>${r.resumen.map((s) =>
    `<tr style="cursor:default"><td>${esc(s.hoja)}</td><td>${esc(s.etiqueta)}</td><td>${s.filas}</td><td>${s.validas}</td></tr>`).join('')}</tbody></table></div>`;
  const ign = r.ignoradas && r.ignoradas.length ? `<p class="sub">Pestañas ignoradas: ${r.ignoradas.map(esc).join(', ')}</p>` : '';
  const errs = r.errores.length ? `<h3>Errores</h3><div class="tablewrap"><table><thead><tr><th>Hoja</th><th>Fila</th><th>ID</th><th>Problema</th></tr></thead><tbody>${r.errores.map((e) =>
    `<tr style="cursor:default"><td>${esc(e.hoja)}</td><td>${e.fila}</td><td class="mono">${esc(e.id)}</td><td class="wrap">${esc(e.mensaje)}</td></tr>`).join('')}</tbody></table></div>` : '';
  $('#resultado').innerHTML = head + res + ign + errs;
}

/* ---------------------------- router ---------------------------- */
async function route() {
  const v = (location.hash || '#recinto').slice(1);
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.v === v));
  try {
    if (v === 'cargar') { renderCargar(); refreshCounts(); }
    else await renderTabla(VIEWS[v] ? v : 'recinto');
  } catch (e) { $('#main').innerHTML = `<div class="card"><div class="msg bad">${esc(e.message)}</div></div>`; }
}
const setTheme = (t) => {
  document.documentElement.dataset.theme = t;
  $('#theme-label').textContent = t === 'dark' ? 'Modo claro' : 'Modo oscuro';
  try { localStorage.setItem('theme', t); } catch (e) {}
};
setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
$('#theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('#m-close').onclick = () => $('#modal').close();
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') e.target.close(); });
window.addEventListener('hashchange', route);
route();
