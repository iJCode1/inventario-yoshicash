'use strict';
// Validación e importación masiva. Todo ocurre en UNA transacción:
// si hay cualquier error (o es "solo validar") se hace ROLLBACK y no se guarda nada.

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

const ID_RE = /^TMYSO-[A-Z0-9]{3,8}$/;

const TIPOS = {
  altas: {
    label: 'Altas',
    orden: 1,
    req: ['id', 'serial'],
    cols: {
      id: ['id', 'id_terminal', 'terminal', 'tmyso', 'id_spin', 'id_interno', 'tmyso_id'],
      serial: ['serial', 'numero_de_serie', 'numero_serial', 'no_serial', 'no_serie', 'n_serie', 'num_serie', 'serie', 'sn'],
      fecha: ['fecha', 'fecha_alta', 'fecha_de_alta', 'alta'],
      caja: ['caja', 'no_caja', 'numero_de_caja'],
      recinto: ['recinto', 'sede', 'estadio'],
      notas: ['notas', 'nota', 'observaciones', 'comentarios'],
    },
  },
  movimientos: {
    label: 'Movimientos',
    orden: 2,
    req: ['id', 'tipo'],
    cols: {
      id: ['id', 'id_terminal', 'terminal', 'tmyso', 'id_spin', 'id_interno', 'tmyso_id'],
      tipo: ['tipo', 'movimiento', 'tipo_de_movimiento', 'tipo_movimiento'],
      fecha: ['fecha', 'fecha_movimiento', 'fecha_de_movimiento', 'fecha_envio', 'fecha_de_envio'],
      destino: ['destino', 'ciudad', 'ciudad_destino', 'a_donde', 'enviada_a'],
      notas: ['notas', 'nota', 'observaciones', 'comentarios'],
    },
  },
  danadas: {
    label: 'Dañadas',
    orden: 3,
    req: ['id', 'evento', 'destino'],
    cols: {
      id: ['id', 'id_terminal', 'terminal', 'tmyso', 'id_spin', 'id_interno', 'tmyso_id'],
      evento: ['evento', 'partido', 'juego', 'evento_danada', 'evento_dano', 'evento_donde_se_dano'],
      fecha: ['fecha', 'fecha_envio', 'fecha_de_envio', 'fecha_devolucion', 'fecha_de_devolucion'],
      destino: ['destino', 'a_donde', 'enviada_a', 'ciudad', 'enviada_a_donde'],
      notas: ['notas', 'nota', 'observaciones', 'comentarios'],
    },
  },
};

function tipoDeNombre(nombre) {
  const n = norm(nombre);
  if (n.startsWith('alta')) return 'altas';
  if (n.startsWith('mov') || n.startsWith('env') || n.startsWith('salida')) return 'movimientos';
  if (n.startsWith('dan')) return 'danadas';
  return null;
}

function normSerial(v) {
  v = String(v ?? '').trim();
  if (/^\d+(\.0+)?$/.test(v)) return v.replace(/\.0+$/, '');            // 2842271950.0 -> 2842271950
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(v)) { const n = Number(v); if (Number.isSafeInteger(n)) return String(n); }
  return v;
}
const ES_CAJA = /^caja\b/i;
const SIN_DEFINIR = 'Sin Definir';
const SIN_NOTA = 'Sin Nota';

/** Adivina el tipo de una hoja por su contenido (encabezados, o lista cruda ID | serie | caja). */
function detectarTipo(rows) {
  const r = rows.find((x) => x && x.some((c) => String(c ?? '').trim() !== ''));
  if (!r) return null;
  if (ID_RE.test(String(r[0] ?? '').trim().toUpperCase())) return 'altas';
  const hdr = new Set(r.map(norm));
  for (const [t, def] of Object.entries(TIPOS)) {
    if (def.req.every((k) => [k, ...def.cols[k]].some((a) => hdr.has(a)))) return t;
  }
  return null;
}

function hoy() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Acepta YYYY-MM-DD, DD/MM/YYYY y números de serie de Excel/Sheets. Devuelve YYYY-MM-DD o null. */
function parseFecha(v) {
  v = String(v ?? '').trim();
  if (!v) return null;
  let y, m, d, x;
  if ((x = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
  else if ((x = v.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
  else if (/^\d{5}(\.\d+)?$/.test(v)) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(+v) * 86400000);
    y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function normTipoMov(v) {
  const n = norm(v);
  if (['envio', 'enviar', 'enviada', 'enviado', 'salida', 'sale'].includes(n)) return 'ENVIO';
  if (['regreso', 'retorno', 'regresa', 'regresada', 'regresado', 'entrada', 'devolucion'].includes(n)) return 'REGRESO';
  return null;
}

/**
 * sections: [{ hoja: string, tipo: 'altas'|'movimientos'|'danadas', rows: string[][] }]
 * Devuelve { ok, dryRun, resumen: [...], errores: [...] }
 */
function importar(db, sections, { dryRun = false, recintoDefault = '' } = {}) {
  const errores = [];
  const resumen = [];
  const ordered = [...sections].sort((a, b) => TIPOS[a.tipo].orden - TIPOS[b.tipo].orden);

  db.exec('BEGIN');
  try {
    for (const sec of ordered) {
      const def = TIPOS[sec.tipo];
      const err = (fila, id, mensaje) => errores.push({ hoja: sec.hoja, fila, id: id || '', mensaje });
      const res = { hoja: sec.hoja, tipo: sec.tipo, etiqueta: def.label, filas: 0, validas: 0 };
      resumen.push(res);

      const rows = sec.rows;
      let h = rows.findIndex((r) => r && r.some((c) => String(c ?? '').trim() !== ''));
      if (h < 0) { err(1, '', 'La hoja está vacía'); continue; }

      const idx = {};
      // Carga inicial sin encabezados: columnas ID | serie | "Caja N" (la caja aplica a las filas siguientes)
      const sinEncabezado = sec.tipo === 'altas' && ID_RE.test(String(rows[h][0] ?? '').trim().toUpperCase());
      let cajaActual = '';
      if (sinEncabezado) { idx.id = 0; idx.serial = 1; idx.notas = 2; h -= 1; }
      else rows[h].forEach((cell, i) => {
        const n = norm(cell);
        for (const [key, aliases] of Object.entries(def.cols)) {
          if (idx[key] === undefined && (n === key || aliases.includes(n))) idx[key] = i;
        }
      });
      const faltan = def.req.filter((k) => idx[k] === undefined);
      if (faltan.length) {
        err(h + 1, '', `Faltan columnas obligatorias: ${faltan.join(', ')}. Encabezados encontrados: ${rows[h].filter(Boolean).join(', ') || '(ninguno)'}`);
        continue;
      }
      const cell = (r, k) => (idx[k] === undefined ? '' : String(r[idx[k]] ?? '').trim());

      for (let i = h + 1; i < rows.length; i++) {
        const r = rows[i] || [];
        if (r.every((c) => String(c ?? '').trim() === '')) continue;
        res.filas++;
        const fila = i + 1;
        const id = cell(r, 'id').toUpperCase();
        const before = errores.length;
        const fail = (m) => err(fila, id, m);

        if (!id) { fail('Falta el ID de la terminal'); continue; }
        if (!ID_RE.test(id)) { fail(`ID inválido "${id}" (formato esperado: TMYSO-xxxx)`); continue; }

        if (sec.tipo === 'altas') {
          const serial = normSerial(cell(r, 'serial'));
          let caja = cell(r, 'caja');
          let notas = cell(r, 'notas');
          if (sinEncabezado) {
            if (ES_CAJA.test(notas)) { cajaActual = notas; notas = ''; }
            caja = cajaActual;
          }
          caja = caja || SIN_DEFINIR;
          const recinto = cell(r, 'recinto') || String(recintoDefault || '').trim() || SIN_DEFINIR;
          if (!serial) { fail('Falta el número de serie'); continue; }
          let fecha = hoy();
          if (cell(r, 'fecha')) {
            fecha = parseFecha(cell(r, 'fecha'));
            if (!fecha) { fail(`Fecha de alta inválida "${cell(r, 'fecha')}"`); continue; }
          }
          if (db.prepare('SELECT 1 FROM terminales WHERE id=?').get(id)) { fail('El ID ya está dado de alta'); continue; }
          const dup = db.prepare('SELECT id FROM terminales WHERE UPPER(serial)=UPPER(?)').get(serial);
          if (dup) { fail(`El número de serie ${serial} ya pertenece a ${dup.id}`); continue; }
          db.prepare('INSERT INTO terminales (id, serial, estado, fecha_alta, notas, caja, recinto) VALUES (?,?,?,?,?,?,?)')
            .run(id, serial, 'en_recinto', fecha, notas || SIN_NOTA, caja, recinto);
        } else {
          const t = db.prepare('SELECT * FROM terminales WHERE id=?').get(id);
          if (!t) { fail('La terminal no existe (primero hay que darla de alta)'); continue; }

          if (sec.tipo === 'movimientos') {
            const tipo = normTipoMov(cell(r, 'tipo'));
            if (!tipo) { fail(`Tipo de movimiento inválido "${cell(r, 'tipo')}" (usa ENVIO o REGRESO)`); continue; }
            const fecha = cell(r, 'fecha') ? parseFecha(cell(r, 'fecha')) : hoy();
            if (!fecha) { fail(`Fecha inválida "${cell(r, 'fecha')}" (usa AAAA-MM-DD o DD/MM/AAAA)`); continue; }
            const destino = cell(r, 'destino');
            if (tipo === 'ENVIO') {
              if (!destino) { fail('El destino es obligatorio en un ENVIO'); continue; }
              if (t.estado !== 'en_recinto') { fail(`No se puede enviar: la terminal está "${t.estado}"`); continue; }
              db.prepare("UPDATE terminales SET estado='enviada' WHERE id=?").run(id);
            } else {
              if (t.estado !== 'enviada') { fail(`No se puede registrar regreso: la terminal está "${t.estado}"`); continue; }
              db.prepare("UPDATE terminales SET estado='en_recinto' WHERE id=?").run(id);
            }
            db.prepare('INSERT INTO movimientos (terminal_id, tipo, fecha, destino, notas) VALUES (?,?,?,?,?)')
              .run(id, tipo, fecha, destino || null, cell(r, 'notas') || SIN_NOTA);
          } else {
            const evento = cell(r, 'evento');
            const destino = cell(r, 'destino');
            const fecha = cell(r, 'fecha') ? parseFecha(cell(r, 'fecha')) : hoy();
            if (!evento) { fail('El evento es obligatorio en terminales dañadas'); continue; }
            if (!fecha) { fail(`Fecha de envío inválida "${cell(r, 'fecha')}"`); continue; }
            if (!destino) { fail('El destino es obligatorio en terminales dañadas'); continue; }
            if (t.estado === 'danada') { fail('La terminal ya está registrada como dañada'); continue; }
            db.prepare("UPDATE terminales SET estado='danada' WHERE id=?").run(id);
            db.prepare('INSERT INTO danadas (terminal_id, evento, fecha_envio, destino, notas) VALUES (?,?,?,?,?)')
              .run(id, evento, fecha, destino, cell(r, 'notas') || SIN_NOTA);
          }
        }
        if (errores.length === before) res.validas++;
      }
    }
    const ok = errores.length === 0;
    if (ok && !dryRun) db.exec('COMMIT'); else db.exec('ROLLBACK');
    return { ok, dryRun: !!dryRun, guardado: ok && !dryRun, resumen, errores };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
}

module.exports = { importar, detectarTipo, tipoDeNombre, TIPOS, parseFecha, norm };
