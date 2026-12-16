'use strict';
const { writeWorkbook } = require('./xlsx');
const { toCsv } = require('./csv');

// Cada plantilla: encabezados + filas de ejemplo (bórralas antes de cargar tus datos reales).
const PLANTILLAS = {
  altas: {
    hoja: 'Altas',
    widths: [16, 22, 14, 12, 16, 40],
    rows: [
      ['id', 'serial', 'recinto', 'caja', 'fecha', 'notas'],
      ['TMYSO-0001', '2842271950', 'Toluca', 'Caja 1', '2026-01-05', 'Lote inicial Apertura'],
      ['TMYSO-0002', '2842270529', 'Toluca', 'Caja 1', '2026-01-05', ''],
    ],
  },
  movimientos: {
    hoja: 'Movimientos',
    widths: [16, 14, 16, 24, 40],
    rows: [
      ['id', 'tipo', 'fecha', 'destino', 'notas'],
      ['TMYSO-0001', 'ENVIO', '2026-02-10', 'Monterrey', 'Envío por partido a domicilio'],
      ['TMYSO-0001', 'REGRESO', '2026-02-20', '', 'Regresó al recinto'],
    ],
  },
  danadas: {
    hoja: 'Danadas',
    widths: [16, 36, 16, 24, 40],
    rows: [
      ['id', 'evento', 'fecha', 'destino', 'notas'],
      ['TMYSO-0002', 'América vs Chivas - J7', '2026-02-15', 'Proveedor CDMX', 'Pantalla rota'],
    ],
  },
};

function plantillaXlsx() {
  return writeWorkbook(Object.values(PLANTILLAS).map((p) => ({ name: p.hoja, rows: p.rows, widths: p.widths })));
}
function plantillaCsv(tipo) {
  const p = PLANTILLAS[tipo];
  return p ? toCsv(p.rows) : null;
}
module.exports = { PLANTILLAS, plantillaXlsx, plantillaCsv };
