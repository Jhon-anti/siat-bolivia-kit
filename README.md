# SIATGuard Bolivia (`v1.0.0`)

**Validador offline, auditor de Crédito Fiscal IVA (13%) y exportador RCV / Formulario 110 / Excel para facturas electrónicas XML del SIAT (SIN — Bolivia).**

- **Cero dependencias externas** (`Node.js >= 18` para CLI y pruebas + `HTML/CSS/JS` puro en navegador).
- **100% offline y privado**: ni tus facturas XML, ni los NITs de tus clientes, ni tus montos salen de tu equipo. Cero credenciales SIAT requeridas.
- **Despliegue directo en GitHub Pages**: la carpeta `public/` es autocontenida (`public/index.html` + `public/siatEngine.js`) y funciona sin servidor ni build step (`https://jhon-anti.github.io/siat-bolivia-kit/`).

---

## ¿Qué problemas resuelve?

Contadores, auditores y contribuyentes en Bolivia pierden horas cada mes revisando manualmente archivos `.xml` descargados del SIAT Desktop o recibidos por correo antes de subir el **Registro de Compras y Ventas (RCV)** o armar el **Formulario 110 (RC-IVA)**.

**SIATGuard Bolivia** automatiza la auditoría previa en segundos:

1. **Parseo multi-modalidad SIN / SIAT** (`src/siatEngine.js`):
   - `facturaElectronicaCompraVenta` y `facturaComputarizadaCompraVenta`
   - `facturaElectronicaServicioBasico` y `facturaComputarizadaServicioBasico` (descuenta automáticamente `tasaAseo`, `tasaAlumbrado`, `otrasTasas` y montos no sujetos a IVA de la base fiscal)
   - `facturaElectronicaTasaCero` y `facturaComputarizadaTasaCero`
   - Hidrocarburos (regla 70% base IVA), Alquiler, Educativo, Hospital/Clínica y más
   - Soporta UTF-8 (con/sin BOM), secciones `<![CDATA[...]]>`, entidades XML (`&amp;`, `&lt;`, `&quot;`), prefijos de namespace (`ns2:`), `xsi:nil="true"` y bloques `<ds:Signature>`.
2. **Validaciones fiscales automáticas**:
   - **Cálculo 13% Crédito Fiscal IVA**: `Math.round(montoTotalSujetoIva * 0.13 * 100) / 100`.
   - **CUF duplicados**: detecta cualquier `cuf` repetido en el lote y excluye la copia duplicada para evitar doble cómputo de Crédito Fiscal.
   - **NIT / CI comprador distinto**: compara `numeroDocumento` (+ `complemento` si aplica) contra el NIT/CI objetivo del cliente.
   - **Plazo 120 días Formulario 110 RC-IVA (DS 21531 / RND SIN)**: calcula antigüedad exacta en días calendario y separa facturas vigentes (`<= 120 días`) vs rechazadas (`> 120 días` o fecha futura).
   - **Periodo RCV (`AAAA-MM`)**: marca facturas fuera del mes/año declarado.
   - **Alertas Tasa Cero / Base IVA = 0**: advierte facturas que no generan Crédito Fiscal 13%.
   - **Campos obligatorios faltantes**: CUF vacío, NIT emisor faltante, fecha inválida, importe negativo o XML corrupto.
3. **Tres exportaciones listas para trabajo contable**:
   - **CSV Oficial SIAT — Registro de Compras (RCV)** (UTF-8 BOM `\uFEFF`, separador configurable `;` o `|`, 15 columnas estándar RCV, fechas `DD/MM/YYYY`).
   - **Planilla RC-IVA Formulario 110** (`.csv` con antigüedad en días, estado válido/rechazado y resumen de Crédito Fiscal 13% neto).
   - **Libro Excel SpreadsheetML (`.xls`)** de **3 hojas** (`Registro Compras RCV`, `Planilla Form 110 RC-IVA`, `Resumen Ejecutivo`) con encabezados con formato, celdas numéricas `#,##0.00`, fórmulas `=SUM(...)` y totales válidos, compatible con Microsoft Excel y LibreOffice Calc.

---

## Uso rápido en Navegador (100% Offline)

1. Abre `public/index.html` directamente en Chrome, Edge o Firefox (o visita la versión publicada en `gh-pages`: `https://jhon-anti.github.io/siat-bolivia-kit/`).
2. Haz clic en **“Cargar 6 Facturas XML SIAT de Prueba (con alertas reales)”** para probar al instante con un lote realista, o arrastra tus propios `.xml`.
3. Ajusta opcionalmente **NIT Comprador**, **Periodo RCV (`AAAA-MM`)**, **Fecha Ref. Form. 110** y separador CSV (`;` o `|`).
4. Descarga el **CSV RCV**, la **Planilla Form. 110** o el **Libro Excel `.xls`**.

---

## Uso rápido por Línea de Comandos (CLI)

Requiere **Node.js 18 o superior** (sin `npm install`, cero dependencias).

```bash
# Ejecutar demostración con 6 XML reales en consola
node bin/siatguard.js --demo

# Validar una carpeta mensual y exportar los 3 reportes
node bin/siatguard.js \
  --input ./samples \
  --nit 4892103017 \
  --period 2026-12 \
  --form110-date 2026-12-15 \
  --out-rcv ./out/rcv_dic2026.csv \
  --out-form110 ./out/form110_dic2026.csv \
  --out-excel ./out/libro_dic2026.xls
```

### Opciones del CLI

| Flag | Descripción |
| :--- | :--- |
| `--input <ruta>` | Carpeta con archivos `.xml` (escaneo recursivo) o rutas separadas por coma |
| `--nit <nit_ci>` | NIT o CI del comprador esperado (ej. `4892103017` o `6892341-1A`) |
| `--period <AAAA-MM>` | Periodo RCV a validar (ej. `2026-12`) |
| `--form110-date <AAAA-MM-DD>` | Fecha de referencia para regla de 120 días Form. 110 (por defecto: hoy en Bolivia UTC-4) |
| `--sep <; \| pipe>` | Delimitador CSV: `;` (por defecto) o `|` |
| `--out-rcv <archivo.csv>` | Guarda el CSV Oficial SIAT Registro de Compras |
| `--out-form110 <archivo.csv>` | Guarda la Planilla RC-IVA Form. 110 con totales válidos vs rechazados |
| `--out-excel <archivo.xls>` | Guarda el libro Excel SpreadsheetML (`.xls`) de 3 hojas |
| `--demo` | Ejecuta el lote demo integrado de 6 facturas XML SIAT |
| `--json` | Emite salida estructurada JSON |
| `--strict` | Devuelve código de salida `2` si existen facturas rechazadas |
| `--help`, `-h` | Muestra ayuda del CLI |

---

## Pruebas automatizadas

```bash
npm test
```

Ejecuta `tests/run-tests.js` (12 pruebas unitarias e integración sin dependencias externas): parseo multi-modalidad, redondeo 13% IVA, CUF duplicados, NIT comprador distinto, frontera exacta de 120/121 días Form. 110, periodo RCV, exportación CSV con protección contra inyección de fórmulas, SpreadsheetML `.xls` con escape XML/XSS, ejecución real del CLI en subproceso, sincronía de `public/siatEngine.js` y auditoría WCAG 2.2 AA / offline de `public/index.html`.

---

## Estructura del proyecto

```text
mode1_bolivia_siat/
├── bin/
│   └── siatguard.js          # CLI zero-dep para terminal y automatización por carpetas
├── public/
│   ├── index.html            # Interfaz web 100% offline WCAG 2.2 AA (lista para gh-pages)
│   └── siatEngine.js         # Copia sincronizada del motor UMD (sin rutas ../src/)
├── samples/                  # 6 XML SIAT realistas de prueba (Compra-Venta, Serv. Básico, Tasa Cero, alertas)
├── src/
│   └── siatEngine.js         # Motor UMD único (Node.js + Navegador)
├── tests/
│   └── run-tests.js          # Suite de 12 pruebas automatizadas (`npm test`)
├── BOLIVIA_QR_LAUNCH_KIT.md  # Kit comercial de lanzamiento Bolivia (Marketplace, Grupos, QR Simple)
├── LICENSE                   # Licencia MIT
├── package.json              # Cero dependencias
└── README.md
```

---

## Licencia Comercial / Estudio Contable y Contacto

- **Licencia Pro Individual**: `180 BOB` pago único (`25 USDT BEP20`) — uso offline ilimitado Web portable + CLI + actualizaciones v1.x.
- **Licencia Estudio Contable Multi-NIT**: `350 BOB` pago único (`49 USDT BEP20`) — múltiples NITs de clientes + automatización por carpetas + soporte de configuración de plantillas.
- **Pago directo en Bolivia**: **QR Simple (Takenos / Meru — 0% comisión)**.
- **Pago Directo en USDT (BEP20 — BNB Smart Chain, 0% comisión)**:
  - **Pro Individual (`25 USDT BEP20`)**: [https://jhon-anti.github.io/pay/?sku=siatguard-pro&amount=25&lang=es](https://jhon-anti.github.io/pay/?sku=siatguard-pro&amount=25&lang=es)
  - **Estudio Contable Multi-NIT (`49 USDT BEP20`)**: [https://jhon-anti.github.io/pay/?sku=siatguard-estudio&amount=49&lang=es](https://jhon-anti.github.io/pay/?sku=siatguard-estudio&amount=49&lang=es)
  - **Wallet receptora (red BNB Smart Chain / BEP20 únicamente)**: `0x61515a25cbb855ff66851c8699fdcaf3b5d5fc5b`
  - **Contrato oficial USDT BSC (`18` decimales)**: `0x55d398326f99059fF775485246999027B3197955`
- **Contacto oficial**: `silvajhonpro1997@gmail.com`

---

> *Nota legal: SIATGuard Bolivia es una herramienta independiente de apoyo y validación contable offline. No almacena credenciales ni se conecta a los servidores del Servicio de Impuestos Nacionales (SIN).*
