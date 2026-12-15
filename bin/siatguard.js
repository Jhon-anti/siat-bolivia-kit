#!/usr/bin/env node
/**
 * SIATGuard Bolivia v1.0.0 — CLI
 * Zero-dependency offline validator & exporter for Bolivian SIN/SIAT XML invoices.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var engine = require('../src/siatEngine');

function printHelp() {
  var helpText = [
    'SIATGuard Bolivia v' + engine.VERSION + ' — Validador Offline XML SIAT (SIN)',
    '',
    'Uso:',
    '  siatguard --input <carpeta_o_xmls> [opciones]',
    '  siatguard --demo [opciones]',
    '',
    'Opciones principales:',
    '  --input <ruta>           Carpeta con archivos .xml o lista separada por coma',
    '  --nit <nit_comprador>    NIT/CI del comprador esperado (detecta NIT distinto)',
    '  --period <AAAA-MM>       Periodo RCV declarado (ej. 2026-12)',
    '  --form110-date <AAAA-MM-DD>  Fecha referencia Form. 110 (límite 120 días DS 21531)',
    '  --sep <;|pipe>           Separador CSV: ";" (defecto) o "|" / "pipe"',
    '  --out-rcv <archivo.csv>  Exporta CSV Oficial SIAT Registro de Compras (RCV)',
    '  --out-form110 <archivo.csv>  Exporta Planilla RC-IVA Form. 110 con filtro 120 días',
    '  --out-excel <archivo.xls>    Exporta libro Excel SpreadsheetML (.xls) de 3 hojas',
    '  --demo                   Ejecuta lote de prueba con 6 XML SIAT realistas',
    '  --json                   Imprime reporte estructurado en formato JSON',
    '  --strict                 Devuelve código de salida 2 si hay facturas rechazadas',
    '  --help, -h               Muestra esta ayuda',
    '  --version, -v            Muestra la versión',
    '',
    'Ejemplo:',
    '  siatguard --demo --out-rcv rcv.csv --out-form110 form110.csv --out-excel reporte.xls',
    '  siatguard --input ./facturas_dic --nit 4892103017 --period 2026-12 --out-excel dic.xls',
    ''
  ].join('\n');
  process.stdout.write(helpText);
}

function parseArgs(argv) {
  var args = {
    inputs: [],
    nit: '',
    period: '',
    form110Date: '',
    sep: ';',
    outRcv: '',
    outForm110: '',
    outExcel: '',
    demo: false,
    json: false,
    strict: false,
    help: false,
    version: false
  };

  for (var i = 0; i < argv.length; i++) {
    var token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--version' || token === '-v') {
      args.version = true;
    } else if (token === '--demo') {
      args.demo = true;
    } else if (token === '--json') {
      args.json = true;
    } else if (token === '--strict') {
      args.strict = true;
    } else if (token === '--input' || token === '-i') {
      if (i + 1 >= argv.length) throw new Error('Falta valor para --input');
      args.inputs.push(argv[++i]);
    } else if (token.indexOf('--input=') === 0) {
      args.inputs.push(token.slice('--input='.length));
    } else if (token === '--nit') {
      if (i + 1 >= argv.length) throw new Error('Falta valor para --nit');
      args.nit = argv[++i];
    } else if (token.indexOf('--nit=') === 0) {
      args.nit = token.slice('--nit='.length);
    } else if (token === '--period') {
      if (i + 1 >= argv.length) throw new Error('Falta valor para --period');
      args.period = argv[++i];
    } else if (token.indexOf('--period=') === 0) {
      args.period = token.slice('--period='.length);
    } else if (token === '--form110-date') {
      if (i + 1 >= argv.length) throw new Error('Falta valor para --form110-date');
      args.form110Date = argv[++i];
    } else if (token.indexOf('--form110-date=') === 0) {
      args.form110Date = token.slice('--form110-date='.length);
    } else if (token === '--sep') {
      if (i + 1 >= argv.length) throw new Error('Falta valor para --sep');
      args.sep = argv[++i];
    } else if (token.indexOf('--sep=') === 0) {
      args.sep = token.slice('--sep='.length);
    } else if (token === '--out-rcv') {
      if (i + 1 >= argv.length) throw new Error('Falta valor para --out-rcv');
      args.outRcv = argv[++i];
    } else if (token.indexOf('--out-rcv=') === 0) {
      args.outRcv = token.slice('--out-rcv='.length);
    } else if (token === '--out-form110') {
      if (i + 1 >= argv.length) throw new Error('Falta valor para --out-form110');
      args.outForm110 = argv[++i];
    } else if (token.indexOf('--out-form110=') === 0) {
      args.outForm110 = token.slice('--out-form110='.length);
    } else if (token === '--out-excel') {
      if (i + 1 >= argv.length) throw new Error('Falta valor para --out-excel');
      args.outExcel = argv[++i];
    } else if (token.indexOf('--out-excel=') === 0) {
      args.outExcel = token.slice('--out-excel='.length);
    } else if (token.charAt(0) === '-') {
      throw new Error('Opción desconocida: ' + token);
    } else {
      args.inputs.push(token);
    }
  }
  return args;
}

function collectXmlFiles(rawInputs) {
  var entries = [];
  var seenPaths = Object.create(null);

  function addFile(filePath) {
    var abs = path.resolve(filePath);
    if (seenPaths[abs]) return;
    seenPaths[abs] = true;
    var content = fs.readFileSync(abs, 'utf8');
    entries.push({
      fileName: path.basename(abs),
      fullPath: abs,
      xml: content
    });
  }

  function scanDir(dirPath) {
    var items = fs.readdirSync(dirPath, { withFileTypes: true }).sort(function (a, b) {
      return a.name.localeCompare(b.name);
    });
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var full = path.join(dirPath, item.name);
      if (item.isDirectory()) {
        scanDir(full);
      } else if (item.isFile() && /\.xml$/i.test(item.name)) {
        addFile(full);
      }
    }
  }

  for (var i = 0; i < rawInputs.length; i++) {
    var parts = rawInputs[i].split(',').filter(Boolean);
    for (var p = 0; p < parts.length; p++) {
      var target = parts[p].trim();
      if (!fs.existsSync(target)) {
        throw new Error('La ruta no existe: ' + target);
      }
      var stat = fs.statSync(target);
      if (stat.isDirectory()) {
        scanDir(target);
      } else if (stat.isFile()) {
        addFile(target);
      }
    }
  }

  return entries;
}

function ensureParentDir(filePath) {
  var dir = path.dirname(path.resolve(filePath));
  fs.mkdirSync(dir, { recursive: true });
}

function printHumanReport(result, writtenFiles) {
  var s = result.summary;
  var rcv = s.rcv;
  var f110 = s.form110;
  var lines = [];

  lines.push('========================================================================');
  lines.push('  SIATGuard Bolivia v' + result.version + ' — Auditoría Offline XML SIAT');
  lines.push('========================================================================');
  lines.push(
    '  NIT Comprador: ' +
      (result.options.targetNit || 'Todos (sin filtro)') +
      ' | Periodo RCV: ' +
      (result.options.period || 'Todos') +
      ' | Ref Form.110: ' +
      f110.referenceDateDMY
  );
  lines.push('------------------------------------------------------------------------');

  for (var i = 0; i < result.invoices.length; i++) {
    var inv = result.invoices[i];
    var badge =
      inv.estadoGeneral === 'VALIDA'
        ? '[OK]    '
        : inv.estadoGeneral === 'ADVERTENCIA'
        ? '[ALERTA]'
        : '[ERROR] ';
    lines.push(
      '  #' +
        inv.rowNumber +
        ' ' +
        badge +
        ' ' +
        inv.fileName +
        ' | Fact. ' +
        (inv.numeroFactura || '-') +
        ' | NIT Emisor: ' +
        (inv.nitEmisor || '-') +
        ' | Total: Bs ' +
        engine.formatMoney(Number.isFinite(inv.montoTotal) ? inv.montoTotal : 0) +
        ' | Base IVA: Bs ' +
        engine.formatMoney(Number.isFinite(inv.montoTotalSujetoIva) ? inv.montoTotalSujetoIva : 0) +
        ' | CF 13%: Bs ' +
        engine.formatMoney(inv.creditoFiscal)
    );
    for (var a = 0; a < inv.alerts.length; a++) {
      var al = inv.alerts[a];
      lines.push('       -> [' + al.code + '] ' + al.message);
    }
  }

  lines.push('------------------------------------------------------------------------');
  lines.push(
    '  RESUMEN LOTE: ' +
      s.totalFacturas +
      ' facturas | Válidas: ' +
      s.validasGeneral +
      ' | Advertencias: ' +
      s.conAdvertencias +
      ' | Rechazadas: ' +
      s.rechazadasGeneral +
      ' | CUF Duplicados: ' +
      s.duplicateCufCount
  );
  lines.push(
    '  RCV COMPRAS : ' +
      rcv.validCount +
      ' válidas / ' +
      rcv.invalidCount +
      ' observadas | Base Válida: Bs ' +
      engine.formatMoney(rcv.totalBaseCreditoFiscal) +
      ' | Crédito Fiscal 13%: Bs ' +
      engine.formatMoney(rcv.totalCreditoFiscal13)
  );
  lines.push(
    '  FORM. 110   : ' +
      f110.validCount +
      ' vigentes / ' +
      f110.rejectedCount +
      ' rechazadas (>120 días: ' +
      f110.expired120Count +
      ') | Crédito Fiscal 13% Neto: Bs ' +
      engine.formatMoney(f110.creditoFiscal13Neto)
  );

  if (writtenFiles.length > 0) {
    lines.push('------------------------------------------------------------------------');
    for (var w = 0; w < writtenFiles.length; w++) {
      lines.push('  Archivo generado: ' + writtenFiles[w]);
    }
  }
  lines.push('========================================================================');

  process.stdout.write(lines.join('\n') + '\n');
}

function main() {
  var args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write('Error de argumentos: ' + err.message + '\n');
    process.exit(1);
  }

  if (args.help) {
    printHelp();
    process.exit(0);
  }
  if (args.version) {
    process.stdout.write('SIATGuard Bolivia v' + engine.VERSION + '\n');
    process.exit(0);
  }

  if (!args.demo && args.inputs.length === 0) {
    process.stderr.write(
      'Error: Debes especificar --input <carpeta_o_xml> o --demo. Usa --help para ver ejemplos.\n'
    );
    process.exit(1);
  }

  var entries;
  var nit = args.nit;
  var period = args.period;
  var form110Date = args.form110Date;

  if (args.demo) {
    var demo = engine.getDemoInvoices();
    entries = demo.files;
    if (!nit) nit = demo.defaultConfig.targetNit;
    if (!period) period = demo.defaultConfig.period;
    if (!form110Date) form110Date = demo.defaultConfig.form110Date;
  } else {
    try {
      entries = collectXmlFiles(args.inputs);
    } catch (err) {
      process.stderr.write('Error leyendo archivos XML: ' + err.message + '\n');
      process.exit(1);
    }
    if (entries.length === 0) {
      process.stderr.write('No se encontraron archivos .xml en la ruta indicada.\n');
      process.exit(1);
    }
  }

  var result = engine.validateBatch(entries, {
    targetNit: nit,
    period: period,
    form110Date: form110Date
  });

  var writtenFiles = [];
  if (args.outRcv) {
    ensureParentDir(args.outRcv);
    var rcvCsv = engine.exportRcvCsv(result, { delimiter: args.sep });
    fs.writeFileSync(args.outRcv, rcvCsv, 'utf8');
    writtenFiles.push(path.resolve(args.outRcv));
  }
  if (args.outForm110) {
    ensureParentDir(args.outForm110);
    var f110Csv = engine.exportForm110Csv(result, { delimiter: args.sep });
    fs.writeFileSync(args.outForm110, f110Csv, 'utf8');
    writtenFiles.push(path.resolve(args.outForm110));
  }
  if (args.outExcel) {
    ensureParentDir(args.outExcel);
    var xlsXml = engine.exportExcelSpreadsheetML(result);
    fs.writeFileSync(args.outExcel, xlsXml, 'utf8');
    writtenFiles.push(path.resolve(args.outExcel));
  }

  if (args.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    printHumanReport(result, writtenFiles);
  }

  if (args.strict && result.summary.rechazadasGeneral > 0) {
    process.exit(2);
  }
}

main();
