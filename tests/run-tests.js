/**
 * SIATGuard Bolivia v1.0.0 — Automated Test Suite (Zero External Dependencies)
 */
'use strict';

var assert = require('assert');
var fs = require('fs');
var path = require('path');
var os = require('os');
var vm = require('vm');
var childProcess = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var engine = require(path.join(ROOT, 'src', 'siatEngine.js'));

var passed = 0;
var failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    process.stdout.write('PASS: ' + name + '\n');
  } catch (err) {
    failed++;
    process.stderr.write('FAIL: ' + name + '\n  ' + (err && err.stack ? err.stack : err) + '\n');
  }
}

// 1. Multi-modality XML parsing + namespaces + CDATA + entities + Signature + xsi:nil
test('01. XML parsing across SIAT modalities, namespaces, CDATA, XML entities & Signature block', function () {
  var xmlCompraVenta =
    '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!-- Factura SIAT prueba -->\n' +
    '<ns2:facturaElectronicaCompraVenta xmlns:ns2="https://siat.impuestos.gob.bo/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
    '  <ns2:cabecera>\n' +
    '    <ns2:nitEmisor>1020304021</ns2:nitEmisor>\n' +
    '    <ns2:razonSocialEmisor><![CDATA[INDUSTRIAS "EL CÓNDOR" S.R.L. & HNOS.]]></ns2:razonSocialEmisor>\n' +
    '    <ns2:numeroFactura>9876</ns2:numeroFactura>\n' +
    '    <ns2:cuf>ABCDEF1234567890ABCDEF1234567890ABCDEF1234567890123456</ns2:cuf>\n' +
    '    <ns2:cufd>CUFD9988776655</ns2:cufd>\n' +
    '    <ns2:fechaEmision>2026-12-05T18:45:10.123-04:00</ns2:fechaEmision>\n' +
    '    <ns2:nombreRazonSocial>COMERCIAL &amp; LOGÍSTICA &quot;ÑANDÚ&quot; &lt;LPZ&gt;</ns2:nombreRazonSocial>\n' +
    '    <ns2:numeroDocumento>4892103017</ns2:numeroDocumento>\n' +
    '    <ns2:complemento xsi:nil="true"/>\n' +
    '    <ns2:montoTotal>1250.00</ns2:montoTotal>\n' +
    '    <ns2:montoTotalSujetoIva>1200.00</ns2:montoTotalSujetoIva>\n' +
    '    <ns2:descuentoAdicional>50.00</ns2:descuentoAdicional>\n' +
    '    <ns2:montoGiftCard>50.00</ns2:montoGiftCard>\n' +
    '    <ns2:codigoExcepcion>0</ns2:codigoExcepcion>\n' +
    '  </ns2:cabecera>\n' +
    '  <ns2:detalle>\n' +
    '    <ns2:descripcion>SERVICIO DE SOPORTE &amp; CONFIGURACIÓN</ns2:descripcion>\n' +
    '    <ns2:subTotal>1300.00</ns2:subTotal>\n' +
    '  </ns2:detalle>\n' +
    '  <ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">\n' +
    '    <ds:SignedInfo><ds:SignatureValue>FAKEBASE64SIGNATURE</ds:SignatureValue></ds:SignedInfo>\n' +
    '  </ds:Signature>\n' +
    '</ns2:facturaElectronicaCompraVenta>';

  var parsed = engine.parseInvoiceXml(xmlCompraVenta, 'ns_compra.xml');
  assert.strictEqual(parsed.parseOk, true);
  assert.strictEqual(parsed.modalidadXml, 'facturaElectronicaCompraVenta');
  assert.strictEqual(parsed.nitEmisor, '1020304021');
  assert.strictEqual(parsed.razonSocialEmisor, 'INDUSTRIAS "EL CÓNDOR" S.R.L. & HNOS.');
  assert.strictEqual(parsed.nombreRazonSocial, 'COMERCIAL & LOGÍSTICA "ÑANDÚ" <LPZ>');
  assert.strictEqual(parsed.numeroFactura, '9876');
  assert.strictEqual(parsed.cufd, 'CUFD9988776655');
  assert.strictEqual(parsed.complemento, '');
  assert.strictEqual(parsed.fechaInfo.formattedDMY, '05/12/2026');
  assert.strictEqual(parsed.montoTotal, 1250);
  assert.strictEqual(parsed.descuentoAdicional, 50);
  assert.strictEqual(parsed.montoGiftCard, 50);
  assert.strictEqual(parsed.importeTotalCompraRCV, 1300);
  assert.strictEqual(parsed.montoTotalSujetoIva, 1200);
  assert.strictEqual(parsed.creditoFiscal, 156);

  var xmlComputarizadaTasaCero =
    '<facturaComputarizadaTasaCero><cabecera>' +
    '<nitEmisor>555111222</nitEmisor><razonSocialEmisor>EDITORIAL ANDES</razonSocialEmisor>' +
    '<numeroFactura>12</numeroFactura><cuf>CUFTASA0001</cuf>' +
    '<fechaEmision>2026-12-01T09:00:00</fechaEmision><numeroDocumento>4892103017</numeroDocumento>' +
    '<montoTotal>500.00</montoTotal><montoTotalSujetoIva>0</montoTotalSujetoIva>' +
    '</cabecera></facturaComputarizadaTasaCero>';
  var parsedTC = engine.parseInvoiceXml(xmlComputarizadaTasaCero, 'tc.xml');
  assert.strictEqual(parsedTC.parseOk, true);
  assert.strictEqual(parsedTC.isTasaCero, true);
  assert.strictEqual(parsedTC.exentoTasaCero, 500);
  assert.strictEqual(parsedTC.creditoFiscal, 0);
});

// 2. 13% Credito Fiscal IVA exact rounding
test('02. 13% Credito Fiscal IVA calculation and 2-decimal rounding', function () {
  assert.strictEqual(engine.computeCreditoFiscal13(1500), 195);
  assert.strictEqual(engine.computeCreditoFiscal13(350), 45.5);
  assert.strictEqual(engine.computeCreditoFiscal13(153.85), 20);
  assert.strictEqual(engine.computeCreditoFiscal13(100.04), 13.01);
  assert.strictEqual(engine.computeCreditoFiscal13(99.99), 13);
  assert.strictEqual(engine.computeCreditoFiscal13(0), 0);
  assert.strictEqual(engine.computeCreditoFiscal13(-50), 0);
});

// 3. Duplicate CUF detection across batch
test('03. Duplicate CUF detection across batch prevents double-counting Credito Fiscal', function () {
  var demo = engine.getDemoInvoices();
  var batch = engine.validateBatch([demo.files[0], demo.files[3]], {
    targetNit: '4892103017',
    period: '2026-12',
    form110Date: '2026-12-15'
  });

  assert.strictEqual(batch.summary.duplicateCufCount, 1);
  assert.strictEqual(batch.invoices[0].rcvValida, true);
  assert.ok(
    batch.invoices[0].alerts.some(function (a) {
      return a.code === 'CUF_DUPLICADO_ORIGEN';
    })
  );
  assert.strictEqual(batch.invoices[1].rcvValida, false);
  assert.strictEqual(batch.invoices[1].form110Valida, false);
  assert.ok(
    batch.invoices[1].alerts.some(function (a) {
      return a.code === 'CUF_DUPLICADO';
    })
  );
  // Only counted ONCE (1500 * 0.13 = 195), NOT 390!
  assert.strictEqual(batch.summary.rcv.totalCreditoFiscal13, 195);
  assert.strictEqual(batch.summary.form110.creditoFiscal13Neto, 195);
});

// 4. Buyer NIT/CI mismatch validation (including CI complement & generic 99002)
test('04. Buyer NIT/CI mismatch validation and CI complement matching', function () {
  var makeXml = function (cuf, doc, comp) {
    return (
      '<facturaElectronicaCompraVenta><cabecera>' +
      '<nitEmisor>1020304021</nitEmisor><razonSocialEmisor>PROVEEDOR S.A.</razonSocialEmisor>' +
      '<numeroFactura>10</numeroFactura><cuf>' +
      cuf +
      '</cuf><fechaEmision>2026-12-05T10:00:00</fechaEmision>' +
      '<numeroDocumento>' +
      doc +
      '</numeroDocumento>' +
      (comp ? '<complemento>' + comp + '</complemento>' : '') +
      '<montoTotal>100.00</montoTotal><montoTotalSujetoIva>100.00</montoTotalSujetoIva>' +
      '</cabecera></facturaElectronicaCompraVenta>'
    );
  };

  var res = engine.validateBatch(
    [
      { fileName: 'ok.xml', xml: makeXml('CUF1', '6892341', '1A') },
      { fileName: 'other.xml', xml: makeXml('CUF2', '99002', '') }
    ],
    { targetNit: '6892341-1A', period: '2026-12', form110Date: '2026-12-15' }
  );

  assert.strictEqual(res.invoices[0].rcvValida, true);
  assert.strictEqual(res.invoices[1].rcvValida, false);
  assert.ok(
    res.invoices[1].alerts.some(function (a) {
      return a.code === 'NIT_COMPRADOR_DISTINTO';
    })
  );
  assert.strictEqual(res.summary.rcv.totalCreditoFiscal13, 13);
});

// 5. 120-day Form 110 RC-IVA expiration boundary test (120 vs 121 days) & future dates
test('05. Form 110 RC-IVA 120-day limit exact boundary (120 valid, 121 rejected, future rejected)', function () {
  var makeInv = function (cuf, dateStr, amount) {
    return (
      '<facturaComputarizadaCompraVenta><cabecera>' +
      '<nitEmisor>1020304021</nitEmisor><razonSocialEmisor>LIBRERIA</razonSocialEmisor>' +
      '<numeroFactura>55</numeroFactura><cuf>' +
      cuf +
      '</cuf><fechaEmision>' +
      dateStr +
      '</fechaEmision><numeroDocumento>4892103017</numeroDocumento>' +
      '<montoTotal>' +
      amount +
      '</montoTotal><montoTotalSujetoIva>' +
      amount +
      '</montoTotalSujetoIva>' +
      '</cabecera></facturaComputarizadaCompraVenta>'
    );
  };

  // Reference date: 2026-12-15
  // 120 days before 2026-12-15 -> 2026-08-17 (14+30+31+30+15 = 120 days)
  // 121 days before 2026-12-15 -> 2026-08-16 (121 days)
  var res = engine.validateBatch(
    [
      { fileName: 'day120.xml', xml: makeInv('CUF_120', '2026-08-17T23:59:00', '1000.00') },
      { fileName: 'day121.xml', xml: makeInv('CUF_121', '2026-08-16T10:00:00', '500.00') },
      { fileName: 'future.xml', xml: makeInv('CUF_FUT', '2026-12-20T09:00:00', '200.00') }
    ],
    { targetNit: '4892103017', form110Date: '2026-12-15' }
  );

  assert.strictEqual(res.invoices[0].daysAge, 120);
  assert.strictEqual(res.invoices[0].form110Valida, true);

  assert.strictEqual(res.invoices[1].daysAge, 121);
  assert.strictEqual(res.invoices[1].form110Valida, false);
  assert.ok(
    res.invoices[1].alerts.some(function (a) {
      return a.code === 'FORM110_VENCIDA_120_DIAS';
    })
  );

  assert.strictEqual(res.invoices[2].daysAge, -5);
  assert.strictEqual(res.invoices[2].form110Valida, false);
  assert.ok(
    res.invoices[2].alerts.some(function (a) {
      return a.code === 'FORM110_FECHA_FUTURA';
    })
  );

  assert.strictEqual(res.summary.form110.validCount, 1);
  assert.strictEqual(res.summary.form110.rejectedCount, 2);
  assert.strictEqual(res.summary.form110.expired120Count, 1);
  assert.strictEqual(res.summary.form110.totalImporteValido, 1000);
  assert.strictEqual(res.summary.form110.totalImporteRechazado, 700);
  assert.strictEqual(res.summary.form110.creditoFiscal13Neto, 130);
});

// 6. RCV period mismatch & missing mandatory fields / malformed XML
test('06. RCV period mismatch, missing mandatory fields, negative amounts & invalid XML handling', function () {
  var outOfPeriodXml =
    '<facturaElectronicaCompraVenta><cabecera>' +
    '<nitEmisor>1020304021</nitEmisor><razonSocialEmisor>NOV S.A.</razonSocialEmisor>' +
    '<numeroFactura>88</numeroFactura><cuf>CUFNOV88</cuf>' +
    '<fechaEmision>2026-11-30T15:00:00</fechaEmision><numeroDocumento>4892103017</numeroDocumento>' +
    '<montoTotal>200</montoTotal><montoTotalSujetoIva>200</montoTotalSujetoIva>' +
    '</cabecera></facturaElectronicaCompraVenta>';

  var missingFieldsXml =
    '<facturaElectronicaCompraVenta><cabecera>' +
    '<nitEmisor></nitEmisor><razonSocialEmisor>MAL</razonSocialEmisor>' +
    '<numeroFactura></numeroFactura><cuf></cuf>' +
    '<fechaEmision>fecha-mala</fechaEmision><montoTotal>-10</montoTotal>' +
    '</cabecera></facturaElectronicaCompraVenta>';

  var brokenXml = '<html><body>No soy una factura SIAT</body></html>';

  var res = engine.validateBatch(
    [
      { fileName: 'nov.xml', xml: outOfPeriodXml },
      { fileName: 'missing.xml', xml: missingFieldsXml },
      { fileName: 'broken.xml', xml: brokenXml }
    ],
    { period: '2026-12', form110Date: '2026-12-15' }
  );

  assert.strictEqual(res.invoices[0].rcvValida, false);
  assert.ok(
    res.invoices[0].alerts.some(function (a) {
      return a.code === 'RCV_FUERA_DE_PERIODO';
    })
  );

  var missingCodes = res.invoices[1].alerts.map(function (a) {
    return a.code;
  });
  assert.ok(missingCodes.indexOf('CAMPO_FALTANTE_CUF') !== -1);
  assert.ok(missingCodes.indexOf('CAMPO_FALTANTE_NIT_EMISOR') !== -1);
  assert.ok(missingCodes.indexOf('CAMPO_FALTANTE_NRO_FACTURA') !== -1);
  assert.ok(missingCodes.indexOf('FECHA_INVALIDA') !== -1);
  assert.ok(missingCodes.indexOf('MONTO_TOTAL_INVALIDO') !== -1);

  assert.strictEqual(res.invoices[2].parseOk, false);
  assert.strictEqual(res.invoices[2].rcvValida, false);
});

// 7. Servicio Basico (tasas), Tasa Cero warning & Hidrocarburos 70% IVA base
test('07. Servicio Basico tasas deduction, Tasa Cero warning & Hidrocarburos 70% fuel IVA rule', function () {
  var demo = engine.getDemoInvoices();
  var fuelXml =
    '<facturaElectronicaHidrocarburos><cabecera>' +
    '<nitEmisor>1020555019</nitEmisor><razonSocialEmisor>ESTACION DE SERVICIO SUR</razonSocialEmisor>' +
    '<numeroFactura>402</numeroFactura><cuf>CUFGAS402</cuf>' +
    '<fechaEmision>2026-12-11T08:30:00</fechaEmision><numeroDocumento>4892103017</numeroDocumento>' +
    '<montoTotal>200.00</montoTotal><montoTotalSujetoIva>140.00</montoTotalSujetoIva>' +
    '</cabecera></facturaElectronicaHidrocarburos>';

  var res = engine.validateBatch([demo.files[1], demo.files[2], { fileName: 'fuel.xml', xml: fuelXml }], {
    targetNit: '4892103017',
    period: '2026-12',
    form110Date: '2026-12-15'
  });

  // Servicio Basico: 385.50 total, 35.50 tasas, 350.00 base, 45.50 CF
  assert.strictEqual(res.invoices[0].tasasIceIehd, 35.5);
  assert.strictEqual(res.invoices[0].montoTotalSujetoIva, 350);
  assert.strictEqual(res.invoices[0].creditoFiscal, 45.5);

  // Tasa Cero: warning + 0 CF
  assert.strictEqual(res.invoices[1].creditoFiscal, 0);
  assert.strictEqual(res.invoices[1].exentoTasaCero, 2400);
  assert.ok(
    res.invoices[1].warnings.some(function (w) {
      return w.code === 'TASA_CERO_SIN_IVA';
    })
  );

  // Fuel 70% rule: 200 total, 140 base, 60 exempt IEHD, 18.20 CF
  assert.strictEqual(res.invoices[2].montoTotalSujetoIva, 140);
  assert.strictEqual(res.invoices[2].exentoTasaCero, 60);
  assert.strictEqual(res.invoices[2].creditoFiscal, 18.2);
});

// 8. CSV RCV and Form 110 export (UTF-8 BOM, ; and | delimiters, formula injection defense)
test('08. CSV RCV & Form 110 export with UTF-8 BOM, ; vs | delimiters & CSV formula defense', function () {
  var evilXml =
    '<facturaElectronicaCompraVenta><cabecera>' +
    '<nitEmisor>1020304021</nitEmisor>' +
    '<razonSocialEmisor>=CMD|&apos;/C calc&apos;!A0; &quot;TEST&quot;</razonSocialEmisor>' +
    '<numeroFactura>77</numeroFactura><cuf>CUFEVIL77</cuf>' +
    '<fechaEmision>2026-12-12T12:00:00</fechaEmision><numeroDocumento>4892103017</numeroDocumento>' +
    '<montoTotal>100.00</montoTotal><montoTotalSujetoIva>100.00</montoTotalSujetoIva>' +
    '</cabecera></facturaElectronicaCompraVenta>';

  var batch = engine.validateBatch([{ fileName: 'evil.xml', xml: evilXml }], {
    targetNit: '4892103017',
    period: '2026-12',
    form110Date: '2026-12-15'
  });

  var csvSemi = engine.exportRcvCsv(batch, { delimiter: ';' });
  assert.strictEqual(csvSemi.charAt(0), '\uFEFF');
  var linesSemi = csvSemi.slice(1).trim().split('\r\n');
  assert.strictEqual(linesSemi.length, 2);
  assert.ok(linesSemi[0].indexOf('Código de Autorización (CUF)') !== -1);
  assert.ok(linesSemi[0].split(';').length === 15);
  assert.ok(linesSemi[1].indexOf("'=CMD") !== -1, 'Should neutralize leading = formula injection');
  assert.ok(linesSemi[1].indexOf('12/12/2026') !== -1);

  var csvPipe = engine.exportRcvCsv(batch, { delimiter: '|' });
  var headerPipeCols = csvPipe.slice(1).split('\r\n')[0].split('|');
  assert.strictEqual(headerPipeCols.length, 15);

  var csvF110 = engine.exportForm110Csv(batch, { delimiter: ';' });
  assert.strictEqual(csvF110.charAt(0), '\uFEFF');
  assert.ok(csvF110.indexOf('RESUMEN FORM 110') !== -1);
  assert.ok(csvF110.indexOf('VALIDA FORM 110') !== -1);
});

// 9. Excel SpreadsheetML (.xls) generation & XML/XSS escaping safety
test('09. Excel SpreadsheetML (.xls) generation with 3 sheets, styles, totals & XML XSS escaping', function () {
  var xssXml =
    '<facturaElectronicaCompraVenta><cabecera>' +
    '<nitEmisor>1020304021</nitEmisor>' +
    '<razonSocialEmisor><![CDATA[<script>alert(1)</script></Data><Cell>EMPRESA & CIA]]></razonSocialEmisor>' +
    '<numeroFactura>999</numeroFactura><cuf>CUFXSS999</cuf>' +
    '<fechaEmision>2026-12-12T12:00:00</fechaEmision><numeroDocumento>4892103017</numeroDocumento>' +
    '<montoTotal>200.00</montoTotal><montoTotalSujetoIva>200.00</montoTotalSujetoIva>' +
    '</cabecera></facturaElectronicaCompraVenta>';

  var batch = engine.validateBatch([{ fileName: 'xss.xml', xml: xssXml }], {
    targetNit: '4892103017',
    period: '2026-12',
    form110Date: '2026-12-15'
  });

  var xls = engine.exportExcelSpreadsheetML(batch);
  assert.ok(xls.indexOf('<?mso-application progid="Excel.Sheet"?>') !== -1);
  assert.ok(xls.indexOf('<Worksheet ss:Name="Registro Compras RCV">') !== -1);
  assert.ok(xls.indexOf('<Worksheet ss:Name="Planilla Form 110 RC-IVA">') !== -1);
  assert.ok(xls.indexOf('<Worksheet ss:Name="Resumen Ejecutivo">') !== -1);
  assert.ok(xls.indexOf('ss:StyleID="sHeader"') !== -1);
  assert.ok(xls.indexOf('ss:Formula="=SUM(') !== -1);
  // Raw <script> or </Data><Cell> MUST NOT appear unescaped!
  assert.strictEqual(xls.indexOf('<script>'), -1);
  assert.strictEqual(xls.indexOf('</Data><Cell>EMPRESA'), -1);
  assert.ok(xls.indexOf('&lt;script&gt;alert(1)&lt;/script&gt;') !== -1);
});

// 10. CLI subprocess execution (--demo + --input + exports)
test('10. CLI subprocess execution generates valid RCV CSV, Form 110 CSV & Excel .xls outputs', function () {
  var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siatguard-test-'));
  try {
    var outRcv = path.join(tmpDir, 'rcv.csv');
    var outF110 = path.join(tmpDir, 'form110.csv');
    var outXls = path.join(tmpDir, 'reporte.xls');

    var proc = childProcess.spawnSync(
      process.execPath,
      [
        path.join(ROOT, 'bin', 'siatguard.js'),
        '--input',
        path.join(ROOT, 'samples'),
        '--nit',
        '4892103017',
        '--period',
        '2026-12',
        '--form110-date',
        '2026-12-15',
        '--out-rcv',
        outRcv,
        '--out-form110',
        outF110,
        '--out-excel',
        outXls
      ],
      { encoding: 'utf8' }
    );

    assert.strictEqual(proc.status, 0, 'CLI stderr: ' + proc.stderr);
    assert.ok(proc.stdout.indexOf('Crédito Fiscal 13%: Bs 240.50') !== -1);
    assert.ok(fs.existsSync(outRcv));
    assert.ok(fs.existsSync(outF110));
    assert.ok(fs.existsSync(outXls));

    var rcvContent = fs.readFileSync(outRcv, 'utf8');
    assert.strictEqual(rcvContent.charAt(0), '\uFEFF');
    assert.ok(rcvContent.indexOf('CUF_DUPLICADO') !== -1);

    var xlsContent = fs.readFileSync(outXls, 'utf8');
    assert.ok(xlsContent.indexOf('<Workbook') !== -1);

    // Also test --demo --json
    var demoProc = childProcess.spawnSync(
      process.execPath,
      [path.join(ROOT, 'bin', 'siatguard.js'), '--demo', '--json'],
      { encoding: 'utf8' }
    );
    assert.strictEqual(demoProc.status, 0);
    var parsedJson = JSON.parse(demoProc.stdout);
    assert.strictEqual(parsedJson.summary.totalFacturas, 6);
    assert.strictEqual(parsedJson.summary.rcv.totalCreditoFiscal13, 240.5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// 11. Browser public/siatEngine.js sync & isolated VM sandbox execution
test('11. Browser bundle public/siatEngine.js matches src/siatEngine.js and loads cleanly in browser sandbox', function () {
  var srcCode = fs.readFileSync(path.join(ROOT, 'src', 'siatEngine.js'), 'utf8');
  var pubCode = fs.readFileSync(path.join(ROOT, 'public', 'siatEngine.js'), 'utf8');
  assert.strictEqual(pubCode, srcCode, 'public/siatEngine.js must stay synced with src/siatEngine.js');

  var sandbox = { globalThis: null };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(pubCode, sandbox);

  assert.ok(sandbox.SIATGuard, 'Browser bundle must expose global SIATGuard');
  var demo = sandbox.SIATGuard.getDemoInvoices();
  var result = sandbox.SIATGuard.validateBatch(demo.files, demo.defaultConfig);
  assert.strictEqual(result.summary.totalFacturas, 6);
  assert.strictEqual(result.summary.rcv.totalCreditoFiscal13, 240.5);
  assert.strictEqual(
    sandbox.SIATGuard.escapeHtml('<img src=x onerror="alert(1)">'),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'
  );
});

// 12. public/index.html standalone offline, security & WCAG 2.2 AA audit
test('12. public/index.html standalone GitHub Pages compatibility, offline privacy & WCAG 2.2 AA check', function () {
  var html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');

  // Must load ./siatEngine.js locally with zero broken ../src/ relative imports
  assert.ok(html.indexOf('<script src="./siatEngine.js"></script>') !== -1);
  assert.strictEqual(html.indexOf('../src/'), -1, 'Must not reference ../src/');

  // Zero external CDN script/stylesheet requests (100% offline)
  assert.strictEqual(/<script[^>]+src=["']https?:\/\//i.test(html), false);
  assert.strictEqual(/<link[^>]+href=["']https?:\/\//i.test(html), false);

  // Spanish offline privacy badge, demo button, QR Simple pricing & mailto
  assert.ok(html.indexOf('100% offline en tu navegador') !== -1);
  assert.ok(html.indexOf('Cargar 6 Facturas XML SIAT de Prueba (con alertas reales)') !== -1);
  assert.ok(html.indexOf('180 BOB') !== -1);
  assert.ok(html.indexOf('350 BOB') !== -1);
  assert.ok(html.indexOf('mailto:silvajhonpro1997@gmail.com') !== -1);

  // WCAG 2.2 AA structural essentials & XSS escaping usage
  assert.ok(html.indexOf('lang="es"') !== -1);
  assert.ok(html.indexOf('class="skip-link"') !== -1);
  assert.ok(html.indexOf(':focus-visible') !== -1);
  assert.ok(html.indexOf('min-height: 44px') !== -1);
  assert.ok(html.indexOf('aria-live="polite"') !== -1);
  assert.ok(html.indexOf('role="dialog"') !== -1);
  assert.ok(html.indexOf('aria-modal="true"') !== -1);
  assert.ok(html.indexOf('engine.escapeHtml') !== -1);
  assert.strictEqual((html.match(/<h1[\s>]/g) || []).length, 1, 'Must have exactly one <h1>');

  // Inline JS syntax verification & DOM ID consistency
  var scriptMatches = html.match(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi) || [];
  var inlineCount = 0;
  for (var sIdx = 0; sIdx < scriptMatches.length; sIdx++) {
    var inner = scriptMatches[sIdx].replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    if (inner.trim()) {
      inlineCount++;
      new vm.Script(inner, { filename: 'public/index.html#script_' + inlineCount });
    }
  }
  assert.ok(inlineCount >= 1, 'Expected inline application script in public/index.html');

  var htmlIds = Object.create(null);
  html.replace(/\sid="([^"]+)"/g, function (_, idVal) {
    htmlIds[idVal] = true;
    return _;
  });
  html.replace(/document\.getElementById\('([^']+)'\)/g, function (_, targetId) {
    assert.ok(htmlIds[targetId], 'Missing DOM id referenced in JS: #' + targetId);
    return _;
  });
});

process.stdout.write('\n----------------------------------------\n');
process.stdout.write('SIATGuard Tests: ' + passed + ' passed, ' + failed + ' failed\n');
if (failed > 0) {
  process.exit(1);
}
