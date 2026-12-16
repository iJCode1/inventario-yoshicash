# Inventario de terminales SPIN

Control de inventario de terminales de pago SPIN durante una temporada de la Liga MX.
Cada terminal se identifica por su **ID (`TMYSO-xxxx`)** y su **número de serie**.

## Requisitos
- **Node.js 22.13 o superior** (usa SQLite integrado; no hay que instalar nada con npm).

## Uso
```bash
cd ~/projects/inventario-spin
npm start          # o: node --disable-warning=ExperimentalWarning server.js
# abre http://localhost:3000
```
Variables opcionales: `PORT=4000`, `DB_PATH=/ruta/inventario.db`.

La base de datos es un solo archivo: `data/inventario.db`. **Respáldalo copiando ese archivo.**

## Vistas
| Vista | Qué muestra |
|---|---|
| En recinto | Terminales que deben estar físicamente en el recinto y funcionales |
| Enviadas | Terminales enviadas a otro lugar: cuál, cuándo y a dónde |
| Dañadas | Terminales dañadas: evento, fecha de envío y destino |

Haz clic en cualquier fila para ver el **historial completo** de esa terminal. Cada vista se puede buscar, ordenar y exportar a CSV.

## Carga masiva (Google Sheets / Excel / CSV)
1. En la app → **Cargar datos** → descarga la plantilla (`plantillas/plantilla_inventario_spin.xlsx`).
2. Súbela a Google Sheets (Archivo → Importar). Tiene 3 pestañas:
   - **Altas**: `id` (o `id_interno`), `serial` (o `numero_serial`), `recinto` (opc.), `caja` (opc.), `fecha` (opc.), `notas` (opc.). También acepta la lista simple de la carga inicial sin encabezados: ID | serie | "Caja N" (la caja aplica a las filas siguientes).
   - **Movimientos**: `id`, `tipo` (ENVIO / REGRESO), `fecha` (opc.), `destino` (obligatorio en ENVIO), `notas`
   - **Danadas**: `id`, `evento`, `fecha`, `destino`, `notas` → **evento y destino son obligatorios**; `fecha` opcional
3. Descarga desde Sheets como `.xlsx` y súbelo. Se importan las 3 pestañas en orden (Altas → Movimientos → Danadas).
   También puedes subir un CSV por tipo o pegar filas copiadas directamente de Sheets.

`recinto` y `caja` valen **Sin Definir** cuando el archivo no los trae (en la pantalla de carga puedes escribir un recinto que se aplique a todas las altas sin esa columna).

Reglas: si **una sola fila** falla, no se guarda nada y se muestra la lista de errores (hoja, fila, ID, motivo).
Solo se puede enviar lo que está en recinto; solo regresa lo que está enviado; una dañada ya no se mueve.
Las 3 cargas usan la misma columna `fecha`: `AAAA-MM-DD` o `DD/MM/AAAA`. Si una fecha (alta, movimiento o envío de dañada) no viene, se usa la fecha del día de la carga.

## Estructura
```
server.js         API + servidor estático
lib/db.js         esquema SQLite (terminales, movimientos, danadas)
lib/importer.js   validación e importación (transaccional)
lib/xlsx.js       lector/escritor .xlsx sin dependencias
public/           interfaz web
```

## ¿Y si quieres base de datos en la nube?
SQLite local es gratis y no requiere cuentas. Si luego quieres acceso desde varios equipos, el esquema se migra
tal cual a **Supabase** (Postgres, plan gratuito) o **Turso** (SQLite en la nube, plan gratuito).
