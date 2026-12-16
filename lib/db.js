'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS terminales (
  id          TEXT PRIMARY KEY,                       -- TMYSO-xxxx
  serial      TEXT NOT NULL UNIQUE,                   -- número de serie
  estado      TEXT NOT NULL DEFAULT 'en_recinto'
              CHECK (estado IN ('en_recinto','enviada','danada')),
  fecha_alta  TEXT NOT NULL,
  notas       TEXT,
  caja        TEXT NOT NULL DEFAULT 'Sin Definir',    -- caja física (ej. "Caja 3")
  recinto     TEXT NOT NULL DEFAULT 'Sin Definir',    -- recinto (ej. "Toluca")
  creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS movimientos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  terminal_id TEXT NOT NULL REFERENCES terminales(id),
  tipo        TEXT NOT NULL CHECK (tipo IN ('ENVIO','REGRESO')),
  fecha       TEXT NOT NULL,
  destino     TEXT,
  notas       TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS danadas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  terminal_id TEXT NOT NULL UNIQUE REFERENCES terminales(id),
  evento      TEXT NOT NULL,                          -- evento donde salió dañada
  fecha_envio TEXT NOT NULL,                          -- cuándo se envió
  destino     TEXT NOT NULL,                          -- a dónde se envió
  notas       TEXT,
  creado      TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_mov_terminal ON movimientos(terminal_id);
CREATE INDEX IF NOT EXISTS idx_term_estado ON terminales(estado);
`;

function open(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // migración de bases anteriores
  const have = db.prepare('PRAGMA table_info(terminales)').all().map((c) => c.name);
  for (const col of ['caja', 'recinto']) {
    if (!have.includes(col)) db.exec(`ALTER TABLE terminales ADD COLUMN ${col} TEXT NOT NULL DEFAULT 'Sin Definir'`);
  }
  return db;
}

module.exports = { open };
