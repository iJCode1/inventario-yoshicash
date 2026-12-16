'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('./lib/db');
const { parseCsv } = require('./lib/csv');
const { readWorkbook } = require('./lib/xlsx');
const { importar, detectarTipo, tipoDeNombre, TIPOS } = require('./lib/importer');
const { plantillaXlsx, plantillaCsv } = require('./lib/plantillas');

const PORT = Number(process.env.PORT) || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'inventario.db');
const PUBLIC = path.join(__dirname, 'public');
const db = open(DB_PATH);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const json = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};

function readBody(req, limit = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Archivo demasiado grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/* ------------------------------ consultas ------------------------------ */
const QUERIES = {
  en_recinto: `SELECT t.id, t.serial, t.recinto, t.caja, t.fecha_alta, t.notas
    FROM terminales t WHERE t.estado='en_recinto' ORDER BY t.id`,
  enviada: `SELECT t.id, t.serial, m.fecha, m.destino, m.notas
    FROM terminales t
    JOIN movimientos m ON m.id = (SELECT MAX(id) FROM movimientos WHERE terminal_id=t.id AND tipo='ENVIO')
    WHERE t.estado='enviada' ORDER BY m.fecha DESC, t.id`,
  danada: `SELECT t.id, t.serial, d.evento, d.fecha_envio, d.destino, d.notas
    FROM terminales t JOIN danadas d ON d.terminal_id=t.id
    WHERE t.estado='danada' ORDER BY d.fecha_envio DESC, t.id`,
};

function resumen() {
  const c = { en_recinto: 0, enviada: 0, danada: 0 };
  for (const r of db.prepare('SELECT estado, COUNT(*) n FROM terminales GROUP BY estado').all()) c[r.estado] = r.n;
  const porDestino = db.prepare(`SELECT m.destino, COUNT(*) n FROM terminales t
    JOIN movimientos m ON m.id=(SELECT MAX(id) FROM movimientos WHERE terminal_id=t.id AND tipo='ENVIO')
    WHERE t.estado='enviada' GROUP BY m.destino ORDER BY n DESC`).all();
  return { ...c, total: c.en_recinto + c.enviada + c.danada, porDestino };
}

function detalle(id) {
  const t = db.prepare('SELECT * FROM terminales WHERE id=?').get(id.toUpperCase());
  if (!t) return null;
  const ev = [{ fecha: t.fecha_alta, orden: 0, tipo: 'ALTA', detalle: `Alta en el inventario · Recinto: ${t.recinto} · ${t.caja}`, notas: t.notas }];
  for (const m of db.prepare('SELECT * FROM movimientos WHERE terminal_id=? ORDER BY id').all(t.id))
    ev.push({ fecha: m.fecha, orden: 1 + m.id, tipo: m.tipo, detalle: m.destino ? `Destino: ${m.destino}` : '', notas: m.notas });
  const d = db.prepare('SELECT * FROM danadas WHERE terminal_id=?').get(t.id);
  if (d) ev.push({ fecha: d.fecha_envio, orden: 1e9, tipo: 'DAÑADA', detalle: `Evento: ${d.evento} · Enviada a: ${d.destino}`, notas: d.notas });
  ev.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.orden - b.orden));
  return { terminal: t, historial: ev };
}

/* ------------------------------ importación ------------------------------ */
function seccionesDesdeRequest(body) {
  const tipoSel = body.tipo && body.tipo !== 'auto' ? body.tipo : null;
  if (tipoSel && !TIPOS[tipoSel]) throw new Error('Tipo de carga inválido');
  const nombre = String(body.filename || '');
  const esXlsx = /\.xlsx$/i.test(nombre);
  const secciones = [], ignoradas = [];

  if (body.data && esXlsx) {
    const sheets = readWorkbook(Buffer.from(body.data, 'base64'));
    if (!sheets.length) throw new Error('El archivo no contiene hojas');
    for (const s of sheets) {
      const t = tipoDeNombre(s.name) || detectarTipo(s.rows);
      if (t && (!tipoSel || t === tipoSel)) secciones.push({ hoja: s.name, tipo: t, rows: s.rows });
      else ignoradas.push(s.name);
    }
    if (!secciones.length && tipoSel) { // ninguna pestaña con nombre reconocible: usa la primera
      secciones.push({ hoja: sheets[0].name, tipo: tipoSel, rows: sheets[0].rows });
      ignoradas.length = 0;
    }
    if (!secciones.length) throw new Error('No reconocí el contenido del archivo. Usa pestañas llamadas Altas, Movimientos o Danadas, o elige el tipo de carga manualmente.');
  } else {
    let texto = body.texto;
    if (body.data) texto = Buffer.from(body.data, 'base64').toString('utf8');
    if (!texto || !texto.trim()) throw new Error('No se recibió ningún dato');
    const rows = parseCsv(texto);
    const tipo = tipoSel || tipoDeNombre(nombre.replace(/\.[a-z]+$/i, '')) || detectarTipo(rows);
    if (!tipo) throw new Error('Elige el tipo de carga (Altas, Movimientos o Dañadas) o nombra el archivo con ese nombre.');
    secciones.push({ hoja: nombre || TIPOS[tipo].label, tipo, rows });
  }
  return { secciones, ignoradas };
}

/* ------------------------------ servidor ------------------------------ */
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);

    if (req.method === 'GET' && p === '/api/resumen') return json(res, 200, resumen());
    if (req.method === 'GET' && p === '/api/terminales') {
      const q = QUERIES[url.searchParams.get('estado')];
      if (!q) return json(res, 400, { error: 'estado inválido' });
      return json(res, 200, db.prepare(q).all());
    }
    if (req.method === 'GET' && p.startsWith('/api/terminales/')) {
      const d = detalle(p.slice('/api/terminales/'.length));
      return d ? json(res, 200, d) : json(res, 404, { error: 'Terminal no encontrada' });
    }
    if (req.method === 'GET' && p === '/api/plantilla.xlsx') {
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="plantilla_inventario_spin.xlsx"' });
      return res.end(plantillaXlsx());
    }
    const mCsv = p.match(/^\/api\/plantilla\/(altas|movimientos|danadas)\.csv$/);
    if (req.method === 'GET' && mCsv) {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="plantilla_${mCsv[1]}.csv"` });
      return res.end(plantillaCsv(mCsv[1]));
    }
    if (req.method === 'POST' && p === '/api/importar') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'Solicitud inválida' }); }
      try {
        const { secciones, ignoradas } = seccionesDesdeRequest(body);
        const out = importar(db, secciones, { dryRun: !!body.dryRun, recintoDefault: body.recinto });
        return json(res, 200, { ...out, ignoradas });
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
    }

    // estáticos
    if (req.method === 'GET') {
      const file = path.normalize(path.join(PUBLIC, p === '/' ? 'index.html' : p));
      if (file.startsWith(PUBLIC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
        return fs.createReadStream(file).pipe(res);
      }
    }
    json(res, 404, { error: 'No encontrado' });
  } catch (e) {
    console.error(e);
    json(res, 500, { error: 'Error interno: ' + e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Inventario SPIN en http://localhost:${PORT}`);
  console.log(`Base de datos: ${DB_PATH}`);
});
