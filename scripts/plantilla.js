'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { plantillaXlsx, plantillaCsv, PLANTILLAS } = require('../lib/plantillas');

const dir = path.join(__dirname, '..', 'plantillas');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'plantilla_inventario_spin.xlsx'), plantillaXlsx());
for (const t of Object.keys(PLANTILLAS)) fs.writeFileSync(path.join(dir, `plantilla_${t}.csv`), plantillaCsv(t));
console.log('Plantillas generadas en', dir);
