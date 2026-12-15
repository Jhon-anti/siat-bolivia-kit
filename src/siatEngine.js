/**
 * SIATGuard Bolivia v1.0.0 — Core Engine (Zero Dependencies)
 *
 * Offline parser, validator & exporter for Bolivian SIN / SIAT XML electronic invoices:
 *  - Compra-Venta (Electronica / Computarizada)
 *  - Servicio Basico (Electronica / Computarizada, with non-IVA municipal tasas)
 *  - Tasa Cero IVA (Electronica / Computarizada)
 *  - Other SIAT sectors (Hidrocarburos, Alquiler, Educativo, Clinica, etc.)
 *
 * UMD module: works identically in Node.js (>= 18) and modern browsers (via window.SIATGuard).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SIATGuard = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var IVA_RATE = 0.13;
  var FORM110_MAX_DAYS = 120;
  var MS_PER_DAY = 86400000;

  var MODALITY_LABELS = {
    facturaElectronicaCompraVenta: 'Electrónica Compra-Venta',
    facturaComputarizadaCompraVenta: 'Computarizada Compra-Venta',
    facturaElectronicaServicioBasico: 'Electrónica Servicio Básico',
    facturaComputarizadaServicioBasico: 'Computarizada Servicio Básico',
    facturaElectronicaTasaCero: 'Electrónica Tasa Cero IVA',
    facturaComputarizadaTasaCero: 'Computarizada Tasa Cero IVA',
    facturaElectronicaAlquilerBienInmueble: 'Electrónica Alquiler',
    facturaComputarizadaAlquilerBienInmueble: 'Computarizada Alquiler',
    facturaElectronicaHidrocarburos: 'Electrónica Hidrocarburos',
    facturaComputarizadaHidrocarburos: 'Computarizada Hidrocarburos',
    facturaElectronicaEducativo: 'Electrónica Sector Educativo',
    facturaComputarizadaEducativo: 'Computarizada Sector Educativo',
    facturaElectronicaHospitalClinica: 'Electrónica Hospital/Clínica',
    facturaComputarizadaHospitalClinica: 'Computarizada Hospital/Clínica',
    facturaElectronicaTelecomunicaciones: 'Electrónica Telecomunicaciones',
    facturaComputarizadaTelecomunicaciones: 'Computarizada Telecomunicaciones',
    facturaElectronicaHotel: 'Electrónica Hoteles',
    facturaComputarizadaHotel: 'Computarizada Hoteles',
    facturaElectronicaTuristica: 'Electrónica Turística',
    facturaComputarizadaTuristica: 'Computarizada Turística',
    facturaElectronicaComercialExportacion: 'Electrónica Exportación',
    facturaComputarizadaComercialExportacion: 'Computarizada Exportación',
    facturaElectronicaPrevalorada: 'Electrónica Prevalorada',
    facturaComputarizadaPrevalorada: 'Computarizada Prevalorada'
  };

  function round2(value) {
    var num = Number(value);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * 100) / 100;
  }

  function computeCreditoFiscal13(montoTotalSujetoIva) {
    var base = Number(montoTotalSujetoIva);
    if (!Number.isFinite(base) || base <= 0) return 0;
    return Math.round(base * IVA_RATE * 100) / 100;
  }

  function formatMoney(value) {
    var num = round2(value);
    return num.toFixed(2);
  }

  function decodeXmlEntities(text) {
    if (typeof text !== 'string') return '';
    return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (match, entity) {
      if (entity === 'amp') return '&';
      if (entity === 'lt') return '<';
      if (entity === 'gt') return '>';
      if (entity === 'quot') return '"';
      if (entity === 'apos') return "'";
      if (entity.charAt(0) === '#') {
        var code =
          entity.charAt(1).toLowerCase() === 'x'
            ? parseInt(entity.slice(2), 16)
            : parseInt(entity.slice(1), 10);
        if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
      }
      return match;
    });
  }

  function escapeXml(text) {
    var str = text === null || text === undefined ? '' : String(text);
    // Remove illegal XML 1.0 control characters
    str = str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function escapeHtml(text) {
    var str = text === null || text === undefined ? '' : String(text);
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function restoreAndDecode(rawValue, cdataBlocks) {
    if (rawValue === null || rawValue === undefined) return '';
    var parts = String(rawValue).split(/(\uE000CDATA_\d+\uE001)/g);
    var out = '';
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg) continue;
      var m = /^\uE000CDATA_(\d+)\uE001$/.exec(seg);
      if (m) {
        out += cdataBlocks[Number(m[1])] || '';
      } else {
        out += decodeXmlEntities(seg);
      }
    }
    return out.trim();
  }

  function parseNumericField(str) {
    if (str === null || str === undefined || str === '') return null;
    var normalized = String(str).trim().replace(/,/g, '');
    if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return NaN;
    return Number(normalized);
  }

  /**
   * Parse Bolivian SIAT date strings into calendar-safe YYYY-MM-DD & UTC midnight ms.
   * SIAT fechaEmision uses local Bolivia time (UTC-4), e.g. "2026-12-04T10:15:22.410"
   * or "2026-12-04T10:15:22-04:00" or "2026-12-04".
   * If a trailing 'Z' UTC timestamp is passed, shift by -4 hours (Bolivia UTC-4).
   */
  function parseBoliviaDate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') {
      return { valid: false };
    }
    var trimmed = dateStr.trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(
      trimmed
    );
    if (!m) {
      return { valid: false };
    }

    var year = parseInt(m[1], 10);
    var month = parseInt(m[2], 10);
    var day = parseInt(m[3], 10);
    var hour = m[4] ? parseInt(m[4], 10) : 0;
    var minute = m[5] ? parseInt(m[5], 10) : 0;
    var second = m[6] ? parseInt(m[6], 10) : 0;
    var tz = m[7] || '';

    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      return { valid: false };
    }

    var check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return { valid: false };
    }

    if (tz.toUpperCase() === 'Z') {
      // Shift UTC timestamp to Bolivia local time (UTC-4)
      var boMs = Date.UTC(year, month - 1, day, hour, minute, second) - 4 * 3600 * 1000;
      var boDate = new Date(boMs);
      year = boDate.getUTCFullYear();
      month = boDate.getUTCMonth() + 1;
      day = boDate.getUTCDate();
    }

    var pad2 = function (n) {
      return n < 10 ? '0' + n : String(n);
    };
    var isoDate = year + '-' + pad2(month) + '-' + pad2(day);
    var yearMonth = year + '-' + pad2(month);
    var formattedDMY = pad2(day) + '/' + pad2(month) + '/' + year;
    var utcMidnightMs = Date.UTC(year, month - 1, day);

    return {
      valid: true,
      year: year,
      month: month,
      day: day,
      isoDate: isoDate,
      yearMonth: yearMonth,
      formattedDMY: formattedDMY,
      utcMidnightMs: utcMidnightMs
    };
  }

  function getTodayBoliviaIsoDate(nowDate) {
    var d = nowDate instanceof Date ? nowDate : new Date();
    // Bolivia is permanently UTC-4 (no DST)
    var bo = new Date(d.getTime() - 4 * 3600 * 1000);
    var y = bo.getUTCFullYear();
    var m = bo.getUTCMonth() + 1;
    var day = bo.getUTCDate();
    return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function getTagValue(xmlSegment, tagName, cdataBlocks) {
    var escapedTag = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Handle self-closing tag first or paired tag
    var re = new RegExp(
      '<(?:[A-Za-z_][\\w.-]*:)?' +
        escapedTag +
        '(?:\\s([^>]*?))?(?:\\/>|>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?' +
        escapedTag +
        '>)',
      'i'
    );
    var match = re.exec(xmlSegment);
    if (!match) return null;

    var attrs = match[1] || '';
    if (/\b(?:[A-Za-z_][\w.-]*:)?nil\s*=\s*["']true["']/i.test(attrs)) {
      return null;
    }
    if (match[2] === undefined) {
      // Self-closing tag without nil="true"
      return '';
    }
    return restoreAndDecode(match[2], cdataBlocks);
  }

  function findInvoiceRoot(cleanXml) {
    var openRe = /<((?:[A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*))(?:\s[^>]*)?>/g;
    var m = openRe.exec(cleanXml);
    if (!m) return null;

    var fullTagName = m[1];
    var localName = m[2];
    var escapedFull = fullTagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var closeRe = new RegExp('<\\/' + escapedFull + '\\s*>', 'i');
    var closeMatch = closeRe.exec(cleanXml.slice(m.index + m[0].length));
    if (!closeMatch) {
      return null;
    }

    var innerXml = cleanXml.slice(m.index + m[0].length, m.index + m[0].length + closeMatch.index);
    var hasCabecera = /<(?:[A-Za-z_][\w.-]*:)?cabecera(?:\s[^>]*)?>/i.test(innerXml);
    var looksLikeSiatRoot = /^(?:factura|notaFiscal)/i.test(localName);

    if (!hasCabecera && !looksLikeSiatRoot) {
      return null;
    }

    return {
      rootTag: localName,
      innerXml: innerXml,
      hasCabecera: hasCabecera
    };
  }

  function extractHeaderSection(rootInfo) {
    if (rootInfo.hasCabecera) {
      var cabMatch =
        /<(?:[A-Za-z_][\w.-]*:)?cabecera(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?cabecera>/i.exec(
          rootInfo.innerXml
        );
      if (cabMatch) return cabMatch[1];
    }
    // Fallback for flat XMLs without <cabecera>: remove <detalle> and <Signature> blocks
    return rootInfo.innerXml
      .replace(/<(?:[A-Za-z_][\w.-]*:)?Signature(?:\s[^>]*)?>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?Signature>/gi, '')
      .replace(/<(?:[A-Za-z_][\w.-]*:)?detalle(?:\s[^>]*)?>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?detalle>/gi, '');
  }

  function parseInvoiceXml(xmlText, fileName) {
    var sourceName = fileName || 'factura.xml';
    if (typeof xmlText !== 'string' || !xmlText.trim()) {
      return createErrorRecord(sourceName, 'XML_VACIO', 'El archivo XML está vacío.');
    }

    var cdataBlocks = [];
    var clean = xmlText.replace(/^\uFEFF/, '');
    clean = clean.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, function (_, inner) {
      var idx = cdataBlocks.length;
      cdataBlocks.push(inner);
      return '\uE000CDATA_' + idx + '\uE001';
    });
    clean = clean.replace(/<!--[\s\S]*?-->/g, '');
    clean = clean.replace(/<\?[\s\S]*?\?>/g, '');
    clean = clean.replace(/<!DOCTYPE[\s\S]*?>/gi, '');

    var rootInfo = findInvoiceRoot(clean);
    if (!rootInfo) {
      return createErrorRecord(
        sourceName,
        'XML_INVALIDO',
        'El archivo no contiene una estructura XML de factura SIAT válida.'
      );
    }

    var headerXml = extractHeaderSection(rootInfo);
    var rootTag = rootInfo.rootTag;
    var isTasaCero = /TasaCero/i.test(rootTag);

    var nitEmisor = getTagValue(headerXml, 'nitEmisor', cdataBlocks) || '';
    var razonSocialEmisor = getTagValue(headerXml, 'razonSocialEmisor', cdataBlocks) || '';
    var numeroFactura = getTagValue(headerXml, 'numeroFactura', cdataBlocks) || '';
    var cuf = getTagValue(headerXml, 'cuf', cdataBlocks) || '';
    var cufd = getTagValue(headerXml, 'cufd', cdataBlocks) || '';
    var fechaEmisionRaw = getTagValue(headerXml, 'fechaEmision', cdataBlocks) || '';
    var numeroDocumento = getTagValue(headerXml, 'numeroDocumento', cdataBlocks) || '';
    var complemento = getTagValue(headerXml, 'complemento', cdataBlocks) || '';
    var nombreRazonSocial = getTagValue(headerXml, 'nombreRazonSocial', cdataBlocks) || '';
    var codigoTipoDoc = getTagValue(headerXml, 'codigoTipoDocumentoIdentidad', cdataBlocks) || '';
    var codigoExcepcion = getTagValue(headerXml, 'codigoExcepcion', cdataBlocks) || '0';

    var montoTotalRaw = parseNumericField(getTagValue(headerXml, 'montoTotal', cdataBlocks));
    var montoSujetoIvaRaw = parseNumericField(
      getTagValue(headerXml, 'montoTotalSujetoIva', cdataBlocks)
    );
    var descuentoAdicionalRaw = parseNumericField(
      getTagValue(headerXml, 'descuentoAdicional', cdataBlocks)
    );
    var montoGiftCardRaw = parseNumericField(
      getTagValue(headerXml, 'montoGiftCard', cdataBlocks)
    );

    // Optional taxes/fees/exempt fields across SIAT modalities (Servicio Basico, ICE, IEHD, etc.)
    var tasaAseo = parseNumericField(getTagValue(headerXml, 'tasaAseo', cdataBlocks)) || 0;
    var tasaAlumbrado =
      parseNumericField(getTagValue(headerXml, 'tasaAlumbrado', cdataBlocks)) || 0;
    var otrasTasas = parseNumericField(getTagValue(headerXml, 'otrasTasas', cdataBlocks)) || 0;
    var ajusteNoSujetoIva =
      parseNumericField(getTagValue(headerXml, 'ajusteNoSujetoIva', cdataBlocks)) || 0;
    var otrosPagosNoSujetoIva =
      parseNumericField(getTagValue(headerXml, 'otrosPagosNoSujetoIva', cdataBlocks)) || 0;
    var montoIce = parseNumericField(getTagValue(headerXml, 'montoIce', cdataBlocks)) || 0;
    var montoIehd = parseNumericField(getTagValue(headerXml, 'montoIehd', cdataBlocks)) || 0;
    var montoExentoXml = parseNumericField(getTagValue(headerXml, 'montoExento', cdataBlocks)) || 0;

    var descuentoAdicional =
      descuentoAdicionalRaw !== null && Number.isFinite(descuentoAdicionalRaw)
        ? round2(descuentoAdicionalRaw)
        : 0;
    var montoGiftCard =
      montoGiftCardRaw !== null && Number.isFinite(montoGiftCardRaw) ? round2(montoGiftCardRaw) : 0;

    var montoTotal =
      montoTotalRaw !== null && Number.isFinite(montoTotalRaw) ? round2(montoTotalRaw) : NaN;

    var tasasIceIehd = round2(
      Math.max(0, tasaAseo) +
        Math.max(0, tasaAlumbrado) +
        Math.max(0, otrasTasas) +
        Math.max(0, ajusteNoSujetoIva) +
        Math.max(0, otrosPagosNoSujetoIva) +
        Math.max(0, montoIce) +
        Math.max(0, montoIehd)
    );

    var montoTotalSujetoIva;
    if (isTasaCero) {
      montoTotalSujetoIva =
        montoSujetoIvaRaw !== null && Number.isFinite(montoSujetoIvaRaw)
          ? round2(montoSujetoIvaRaw)
          : 0;
    } else if (montoSujetoIvaRaw !== null) {
      montoTotalSujetoIva = Number.isFinite(montoSujetoIvaRaw) ? round2(montoSujetoIvaRaw) : NaN;
    } else if (Number.isFinite(montoTotal)) {
      montoTotalSujetoIva = round2(Math.max(0, montoTotal - montoGiftCard - tasasIceIehd));
    } else {
      montoTotalSujetoIva = NaN;
    }

    var baseValida = Number.isFinite(montoTotalSujetoIva) ? Math.max(0, montoTotalSujetoIva) : 0;
    var totalValido = Number.isFinite(montoTotal) ? Math.max(0, montoTotal) : 0;

    var exentoTasaCero = 0;
    if (isTasaCero) {
      exentoTasaCero = round2(Math.max(0, totalValido - montoGiftCard - tasasIceIehd - baseValida));
    } else if (montoExentoXml > 0) {
      exentoTasaCero = round2(montoExentoXml);
    } else if (Number.isFinite(montoTotal) && Number.isFinite(montoTotalSujetoIva)) {
      var residual = round2(totalValido - montoGiftCard - tasasIceIehd - baseValida);
      if (residual > 0.009) {
        exentoTasaCero = residual;
      }
    }

    // RCV "Importe Total Compra" includes descuentoAdicional so that:
    // Importe Total Compra - ICE/Tasas - Exento - Descuentos - GiftCard = Base Credito Fiscal
    var importeTotalCompraRCV = Number.isFinite(montoTotal)
      ? round2(totalValido + Math.max(0, descuentoAdicional))
      : 0;

    var creditoFiscal =
      Number.isFinite(montoTotalSujetoIva) && montoTotalSujetoIva > 0
        ? computeCreditoFiscal13(montoTotalSujetoIva)
        : 0;

    var fechaInfo = parseBoliviaDate(fechaEmisionRaw);
    var modalityLabel = MODALITY_LABELS[rootTag] || rootTag;

    return {
      parseOk: true,
      fileName: sourceName,
      modalidadXml: rootTag,
      modalidad: modalityLabel,
      isTasaCero: isTasaCero,
      nitEmisor: nitEmisor.trim(),
      razonSocialEmisor: razonSocialEmisor.trim(),
      numeroFactura: numeroFactura.trim(),
      cuf: cuf.trim(),
      cufd: cufd.trim(),
      fechaEmision: fechaEmisionRaw.trim(),
      fechaInfo: fechaInfo,
      codigoTipoDocumentoIdentidad: codigoTipoDoc.trim(),
      numeroDocumento: numeroDocumento.trim(),
      complemento: complemento.trim(),
      nombreRazonSocial: nombreRazonSocial.trim(),
      codigoExcepcion: codigoExcepcion.trim(),
      montoTotal: montoTotal,
      importeTotalCompraRCV: importeTotalCompraRCV,
      montoTotalSujetoIva: montoTotalSujetoIva,
      tasasIceIehd: tasasIceIehd,
      exentoTasaCero: exentoTasaCero,
      descuentoAdicional: descuentoAdicional,
      montoGiftCard: montoGiftCard,
      creditoFiscal: creditoFiscal
    };
  }

  function createErrorRecord(fileName, code, message) {
    return {
      parseOk: false,
      parseErrorCode: code,
      parseErrorMessage: message,
      fileName: fileName,
      modalidadXml: 'Desconocida',
      modalidad: 'XML Inválido',
      isTasaCero: false,
      nitEmisor: '',
      razonSocialEmisor: '',
      numeroFactura: '',
      cuf: '',
      cufd: '',
      fechaEmision: '',
      fechaInfo: { valid: false },
      codigoTipoDocumentoIdentidad: '',
      numeroDocumento: '',
      complemento: '',
      nombreRazonSocial: '',
      codigoExcepcion: '0',
      montoTotal: NaN,
      importeTotalCompraRCV: 0,
      montoTotalSujetoIva: NaN,
      tasasIceIehd: 0,
      exentoTasaCero: 0,
      descuentoAdicional: 0,
      montoGiftCard: 0,
      creditoFiscal: 0
    };
  }

  function normalizeDocumentId(val) {
    if (val === null || val === undefined) return '';
    return String(val).trim().toUpperCase().replace(/\s+/g, '');
  }

  function buyerDocumentMatches(invoice, targetNit) {
    var target = normalizeDocumentId(targetNit);
    if (!target) return true;
    var doc = normalizeDocumentId(invoice.numeroDocumento);
    var comp = normalizeDocumentId(invoice.complemento);
    if (!doc) return false;
    var targetNoDash = target.replace(/-/g, '');
    if (doc === target || doc === targetNoDash) {
      return true;
    }
    if (comp) {
      if (doc + '-' + comp === target || doc + comp === targetNoDash) {
        return true;
      }
    }
    return false;
  }

  /**
   * Parse and validate a batch of XML invoices.
   * @param {Array<{fileName: string, xml: string}>} xmlEntries
   * @param {Object} options
   * @param {string} [options.targetNit] - Optional buyer NIT/CI to validate against
   * @param {string} [options.period] - Optional RCV period YYYY-MM
   * @param {string} [options.form110Date] - Optional reference date YYYY-MM-DD (defaults to today Bolivia time)
   */
  function validateBatch(xmlEntries, options) {
    var opts = options || {};
    var targetNit = opts.targetNit ? String(opts.targetNit).trim() : '';
    var period = opts.period ? String(opts.period).trim() : '';
    var form110DateStr = opts.form110Date
      ? String(opts.form110Date).trim()
      : getTodayBoliviaIsoDate();
    var refDateInfo = parseBoliviaDate(form110DateStr);
    if (!refDateInfo.valid) {
      refDateInfo = parseBoliviaDate(getTodayBoliviaIsoDate());
      form110DateStr = refDateInfo.isoDate;
    }

    var parsedList = (xmlEntries || []).map(function (entry) {
      if (typeof entry === 'string') {
        return parseInvoiceXml(entry, 'factura.xml');
      }
      return parseInvoiceXml(entry.xml || entry.content || '', entry.fileName || entry.name);
    });

    // Pass 1: track CUF occurrences across batch
    var cufRegistry = Object.create(null);
    for (var i = 0; i < parsedList.length; i++) {
      var inv = parsedList[i];
      var cufKey = inv.cuf ? inv.cuf.toUpperCase() : '';
      if (cufKey) {
        if (!cufRegistry[cufKey]) {
          cufRegistry[cufKey] = [];
        }
        cufRegistry[cufKey].push({ index: i, row: i + 1, fileName: inv.fileName });
      }
    }

    var duplicateCufs = [];
    Object.keys(cufRegistry).forEach(function (k) {
      if (cufRegistry[k].length > 1) {
        duplicateCufs.push({
          cuf: k,
          occurrences: cufRegistry[k]
        });
      }
    });

    // Pass 2: validate each invoice
    var validated = [];
    for (var idx = 0; idx < parsedList.length; idx++) {
      var item = parsedList[idx];
      var alerts = [];
      var rowNumber = idx + 1;

      if (!item.parseOk) {
        alerts.push({
          code: item.parseErrorCode || 'XML_INVALIDO',
          severity: 'error',
          scope: 'general',
          message: item.parseErrorMessage
        });
      } else {
        // 1. Mandatory fields
        if (!item.cuf) {
          alerts.push({
            code: 'CAMPO_FALTANTE_CUF',
            severity: 'error',
            scope: 'general',
            message: 'Falta el Código Único de Facturación (CUF).'
          });
        }
        if (!item.nitEmisor) {
          alerts.push({
            code: 'CAMPO_FALTANTE_NIT_EMISOR',
            severity: 'error',
            scope: 'general',
            message: 'Falta el NIT del proveedor (nitEmisor).'
          });
        }
        if (!item.numeroFactura) {
          alerts.push({
            code: 'CAMPO_FALTANTE_NRO_FACTURA',
            severity: 'error',
            scope: 'general',
            message: 'Falta el número de factura (numeroFactura).'
          });
        }
        if (!item.fechaInfo.valid) {
          alerts.push({
            code: 'FECHA_INVALIDA',
            severity: 'error',
            scope: 'general',
            message: 'Fecha de emisión faltante o con formato inválido.'
          });
        }
        if (!Number.isFinite(item.montoTotal) || item.montoTotal < 0) {
          alerts.push({
            code: 'MONTO_TOTAL_INVALIDO',
            severity: 'error',
            scope: 'general',
            message: 'Importe total inválido o negativo (montoTotal).'
          });
        }
        if (!Number.isFinite(item.montoTotalSujetoIva) || item.montoTotalSujetoIva < 0) {
          alerts.push({
            code: 'BASE_IVA_INVALIDA',
            severity: 'error',
            scope: 'general',
            message: 'Monto sujeto a IVA inválido o negativo (montoTotalSujetoIva).'
          });
        } else if (
          Number.isFinite(item.montoTotal) &&
          item.montoTotalSujetoIva > item.montoTotal + 0.01
        ) {
          alerts.push({
            code: 'BASE_IVA_INVALIDA',
            severity: 'error',
            scope: 'general',
            message: 'El monto sujeto a IVA supera al importe total de la factura.'
          });
        }

        // 2. Duplicate CUF check
        var key = item.cuf ? item.cuf.toUpperCase() : '';
        if (key && cufRegistry[key] && cufRegistry[key].length > 1) {
          var occs = cufRegistry[key];
          if (occs[0].index === idx) {
            alerts.push({
              code: 'CUF_DUPLICADO_ORIGEN',
              severity: 'warning',
              scope: 'general',
              message:
                'CUF repetido ' +
                occs.length +
                ' veces en el lote (ver fila(s) ' +
                occs
                  .slice(1)
                  .map(function (o) {
                    return '#' + o.row;
                  })
                  .join(', ') +
                '). Se conserva solo esta primera ocurrencia.'
            });
          } else {
            alerts.push({
              code: 'CUF_DUPLICADO',
              severity: 'error',
              scope: 'general',
              message:
                'CUF duplicado respecto a fila #' +
                occs[0].row +
                ' (' +
                occs[0].fileName +
                '). Excluida para evitar doble cómputo de Crédito Fiscal.'
            });
          }
        }

        // 3. Buyer NIT/CI mismatch check
        if (targetNit && !buyerDocumentMatches(item, targetNit)) {
          alerts.push({
            code: 'NIT_COMPRADOR_DISTINTO',
            severity: 'error',
            scope: 'general',
            message:
              'NIT/CI comprador (' +
              (item.numeroDocumento || 'vacío') +
              ') no coincide con el configurado (' +
              targetNit +
              ').'
          });
        } else if (
          !targetNit &&
          (!item.numeroDocumento ||
            item.numeroDocumento === '0' ||
            item.numeroDocumento === '99001' ||
            item.numeroDocumento === '99002' ||
            item.numeroDocumento === '99003')
        ) {
          alerts.push({
            code: 'NIT_GENERICO_SIN_NOMBRE',
            severity: 'warning',
            scope: 'general',
            message:
              'Factura emitida con documento genérico/sin NIT (' +
              (item.numeroDocumento || 'vacío') +
              '); verifique respaldo para Crédito Fiscal.'
          });
        }

        // 4. RCV Period check (YYYY-MM)
        if (period && item.fechaInfo.valid && item.fechaInfo.yearMonth !== period) {
          alerts.push({
            code: 'RCV_FUERA_DE_PERIODO',
            severity: 'error',
            scope: 'rcv',
            message:
              'Fecha (' +
              item.fechaInfo.formattedDMY +
              ') fuera del periodo RCV declarado (' +
              period +
              ').'
          });
        }

        // 5. Form 110 RC-IVA 120-day check (DS 21531)
        var daysAge = null;
        if (item.fechaInfo.valid && refDateInfo.valid) {
          daysAge = Math.floor(
            (refDateInfo.utcMidnightMs - item.fechaInfo.utcMidnightMs) / MS_PER_DAY
          );
          if (daysAge > FORM110_MAX_DAYS) {
            alerts.push({
              code: 'FORM110_VENCIDA_120_DIAS',
              severity: 'error',
              scope: 'form110',
              message:
                'Antigüedad de ' +
                daysAge +
                ' días respecto al ' +
                refDateInfo.formattedDMY +
                ' (> ' +
                FORM110_MAX_DAYS +
                ' días límite DS 21531 para Form. 110 RC-IVA).'
            });
          } else if (daysAge < 0) {
            alerts.push({
              code: 'FORM110_FECHA_FUTURA',
              severity: 'error',
              scope: 'form110',
              message:
                'Fecha de emisión posterior a la fecha de presentación Form. 110 (' +
                refDateInfo.formattedDMY +
                ').'
            });
          }
        }

        // 6. Tasa Cero / Base IVA = 0 warning
        if (
          item.isTasaCero ||
          (Number.isFinite(item.montoTotal) && item.montoTotal > 0 && item.montoTotalSujetoIva === 0)
        ) {
          alerts.push({
            code: 'TASA_CERO_SIN_IVA',
            severity: 'warning',
            scope: 'general',
            message:
              'Factura Tasa Cero o Base Sujeta a IVA = Bs 0.00. No genera Crédito Fiscal 13%.'
          });
        }
      }

      var generalErrors = alerts.filter(function (a) {
        return a.severity === 'error' && a.scope === 'general';
      });
      var rcvErrors = alerts.filter(function (a) {
        return a.severity === 'error' && (a.scope === 'general' || a.scope === 'rcv');
      });
      var form110Errors = alerts.filter(function (a) {
        return a.severity === 'error' && (a.scope === 'general' || a.scope === 'form110');
      });
      var warnings = alerts.filter(function (a) {
        return a.severity === 'warning';
      });

      var rcvValida = rcvErrors.length === 0;
      var form110Valida = form110Errors.length === 0;
      var hasAnyError = generalErrors.length > 0 || rcvErrors.length > 0 || form110Errors.length > 0;

      var estadoGeneral;
      if (hasAnyError) {
        estadoGeneral = 'RECHAZADA';
      } else if (warnings.length > 0) {
        estadoGeneral = 'ADVERTENCIA';
      } else {
        estadoGeneral = 'VALIDA';
      }

      var estadoRcvTexto;
      if (!rcvValida) {
        estadoRcvTexto =
          'ERROR: ' +
          rcvErrors
            .map(function (e) {
              return e.code;
            })
            .join(', ');
      } else if (item.isTasaCero || item.montoTotalSujetoIva === 0) {
        estadoRcvTexto = 'VALIDA (TASA CERO / SIN IVA)';
      } else if (warnings.length > 0) {
        estadoRcvTexto =
          'VALIDA (ALERTA: ' +
          warnings
            .map(function (w) {
              return w.code;
            })
            .join(', ') +
          ')';
      } else {
        estadoRcvTexto = 'VALIDA';
      }

      var estadoForm110Texto;
      if (!form110Valida) {
        estadoForm110Texto =
          'RECHAZADA: ' +
          form110Errors
            .map(function (e) {
              return e.code;
            })
            .join(', ');
      } else if (item.isTasaCero || item.montoTotalSujetoIva === 0) {
        estadoForm110Texto = 'SIN IVA (TASA CERO)';
      } else {
        estadoForm110Texto = 'VALIDA FORM 110';
      }

      var validCreditoFiscalRCV = rcvValida ? item.creditoFiscal : 0;
      var validCreditoFiscalForm110 = form110Valida ? item.creditoFiscal : 0;

      validated.push(
        Object.assign({}, item, {
          rowNumber: rowNumber,
          daysAge: daysAge !== undefined ? daysAge : null,
          alerts: alerts,
          errors: alerts.filter(function (a) {
            return a.severity === 'error';
          }),
          warnings: warnings,
          rcvValida: rcvValida,
          form110Valida: form110Valida,
          estadoGeneral: estadoGeneral,
          estadoRcvTexto: estadoRcvTexto,
          estadoForm110Texto: estadoForm110Texto,
          creditoFiscalValidoRCV: validCreditoFiscalRCV,
          creditoFiscalValidoForm110: validCreditoFiscalForm110
        })
      );
    }

    // Build summaries
    var rcvValidCount = 0;
    var rcvInvalidCount = 0;
    var warningCount = 0;
    var rcvTotalCompra = 0;
    var rcvTotalCompraRCV = 0;
    var rcvTotalTasas = 0;
    var rcvTotalExento = 0;
    var rcvTotalDescuentos = 0;
    var rcvTotalGiftCard = 0;
    var rcvTotalBaseIva = 0;
    var rcvTotalCreditoFiscal = 0;

    var form110ValidCount = 0;
    var form110RejectedCount = 0;
    var form110Expired120Count = 0;
    var form110TotalValido = 0;
    var form110BaseValida = 0;
    var form110CreditoFiscalNeto = 0;
    var form110TotalRechazado = 0;
    var form110CreditoFiscalRechazado = 0;

    var grossTotalLote = 0;

    for (var j = 0; j < validated.length; j++) {
      var v = validated[j];
      var safeTotal = Number.isFinite(v.montoTotal) ? v.montoTotal : 0;
      var safeBase = Number.isFinite(v.montoTotalSujetoIva) ? v.montoTotalSujetoIva : 0;
      grossTotalLote = round2(grossTotalLote + safeTotal);

      if (v.warnings.length > 0) warningCount++;

      if (v.rcvValida) {
        rcvValidCount++;
        rcvTotalCompra = round2(rcvTotalCompra + safeTotal);
        rcvTotalCompraRCV = round2(rcvTotalCompraRCV + v.importeTotalCompraRCV);
        rcvTotalTasas = round2(rcvTotalTasas + v.tasasIceIehd);
        rcvTotalExento = round2(rcvTotalExento + v.exentoTasaCero);
        rcvTotalDescuentos = round2(rcvTotalDescuentos + v.descuentoAdicional);
        rcvTotalGiftCard = round2(rcvTotalGiftCard + v.montoGiftCard);
        rcvTotalBaseIva = round2(rcvTotalBaseIva + safeBase);
        rcvTotalCreditoFiscal = round2(rcvTotalCreditoFiscal + v.creditoFiscal);
      } else {
        rcvInvalidCount++;
      }

      if (v.form110Valida) {
        form110ValidCount++;
        form110TotalValido = round2(form110TotalValido + safeTotal);
        form110BaseValida = round2(form110BaseValida + safeBase);
        form110CreditoFiscalNeto = round2(form110CreditoFiscalNeto + v.creditoFiscal);
      } else {
        form110RejectedCount++;
        form110TotalRechazado = round2(form110TotalRechazado + safeTotal);
        form110CreditoFiscalRechazado = round2(form110CreditoFiscalRechazado + v.creditoFiscal);
        if (
          v.alerts.some(function (a) {
            return a.code === 'FORM110_VENCIDA_120_DIAS';
          })
        ) {
          form110Expired120Count++;
        }
      }
    }

    return {
      version: VERSION,
      options: {
        targetNit: targetNit,
        period: period,
        form110Date: refDateInfo.isoDate
      },
      invoices: validated,
      summary: {
        totalFacturas: validated.length,
        validasGeneral: validated.filter(function (x) {
          return x.estadoGeneral === 'VALIDA';
        }).length,
        conAdvertencias: validated.filter(function (x) {
          return x.estadoGeneral === 'ADVERTENCIA';
        }).length,
        rechazadasGeneral: validated.filter(function (x) {
          return x.estadoGeneral === 'RECHAZADA';
        }).length,
        warningCount: warningCount,
        duplicateCufCount: duplicateCufs.length,
        duplicateCufs: duplicateCufs,
        grossTotalLote: grossTotalLote,
        rcv: {
          validCount: rcvValidCount,
          invalidCount: rcvInvalidCount,
          totalCompraValida: rcvTotalCompra,
          totalCompraRCV: rcvTotalCompraRCV,
          totalTasas: rcvTotalTasas,
          totalExento: rcvTotalExento,
          totalDescuentos: rcvTotalDescuentos,
          totalGiftCard: rcvTotalGiftCard,
          totalBaseCreditoFiscal: rcvTotalBaseIva,
          totalCreditoFiscal13: rcvTotalCreditoFiscal
        },
        form110: {
          referenceDate: refDateInfo.isoDate,
          referenceDateDMY: refDateInfo.formattedDMY,
          maxAgeDays: FORM110_MAX_DAYS,
          validCount: form110ValidCount,
          rejectedCount: form110RejectedCount,
          expired120Count: form110Expired120Count,
          totalImporteValido: form110TotalValido,
          totalBaseValida: form110BaseValida,
          creditoFiscal13Neto: form110CreditoFiscalNeto,
          totalImporteRechazado: form110TotalRechazado,
          creditoFiscalRechazado: form110CreditoFiscalRechazado
        }
      }
    };
  }

  function sanitizeCsvTextCell(value, delimiter) {
    var str = value === null || value === undefined ? '' : String(value);
    // Neutralize CSV formula injection on text fields starting with =, +, -, @
    if (/^[=+\-@]/.test(str)) {
      str = "'" + str;
    }
    var mustQuote =
      str.indexOf(delimiter) !== -1 ||
      str.indexOf('"') !== -1 ||
      str.indexOf('\n') !== -1 ||
      str.indexOf('\r') !== -1;
    if (mustQuote) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function formatCsvRow(cells, delimiter, numericIndices) {
    var numSet = numericIndices || {};
    return cells
      .map(function (cell, idx) {
        if (numSet[idx]) {
          var val = cell === null || cell === undefined ? '' : String(cell);
          return val.indexOf(delimiter) !== -1 ? '"' + val + '"' : val;
        }
        return sanitizeCsvTextCell(cell, delimiter);
      })
      .join(delimiter);
  }

  function resolveDelimiter(delim) {
    if (delim === '|' || delim === 'pipe') return '|';
    return ';';
  }

  /**
   * Export Official Bolivian SIAT RCV (Registro de Compras) CSV with UTF-8 BOM.
   */
  function exportRcvCsv(batchResult, options) {
    var opts = options || {};
    var delimiter = resolveDelimiter(opts.delimiter);
    var headers = [
      'N°',
      'Especificación',
      'NIT Proveedor',
      'Razón Social Proveedor',
      'Código de Autorización (CUF)',
      'Número Factura',
      'Fecha Factura',
      'Importe Total Compra',
      'Importe ICE/IEHD/Tasas',
      'Importe Exento / Tasa Cero',
      'Descuentos/Bonificaciones',
      'Importe Gift Card',
      'Importe Base Crédito Fiscal',
      'Crédito Fiscal (13%)',
      'Estado Validación'
    ];

    var numericCols = { 0: true, 1: true, 7: true, 8: true, 9: true, 10: true, 11: true, 12: true, 13: true };
    var lines = [formatCsvRow(headers, delimiter, {})];

    var list = (batchResult && batchResult.invoices) || [];
    for (var i = 0; i < list.length; i++) {
      var inv = list[i];
      var row = [
        String(inv.rowNumber),
        '1',
        inv.nitEmisor || '',
        inv.razonSocialEmisor || '',
        inv.cuf || '',
        inv.numeroFactura || '',
        inv.fechaInfo && inv.fechaInfo.valid ? inv.fechaInfo.formattedDMY : inv.fechaEmision || '',
        formatMoney(inv.importeTotalCompraRCV),
        formatMoney(inv.tasasIceIehd),
        formatMoney(inv.exentoTasaCero),
        formatMoney(inv.descuentoAdicional),
        formatMoney(inv.montoGiftCard),
        formatMoney(Number.isFinite(inv.montoTotalSujetoIva) ? inv.montoTotalSujetoIva : 0),
        formatMoney(inv.creditoFiscal),
        inv.estadoRcvTexto
      ];
      lines.push(formatCsvRow(row, delimiter, numericCols));
    }

    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  /**
   * Export Planilla RC-IVA Formulario 110 CSV (120-day expiration validation + valid/rejected totals).
   */
  function exportForm110Csv(batchResult, options) {
    var opts = options || {};
    var delimiter = resolveDelimiter(opts.delimiter);
    var includeSummaryFooter = opts.includeSummaryFooter !== false;

    var headers = [
      'N°',
      'NIT Proveedor',
      'Razón Social Proveedor',
      'Número Factura',
      'Código de Autorización (CUF)',
      'Fecha Emisión',
      'Días Antigüedad',
      'Importe Total',
      'Importe Base IVA',
      'Crédito Fiscal (13%)',
      'Crédito Fiscal Válido Form 110',
      'Estado Form 110',
      'Detalle Validación'
    ];

    var numericCols = { 0: true, 6: true, 7: true, 8: true, 9: true, 10: true };
    var lines = [formatCsvRow(headers, delimiter, {})];

    var list = (batchResult && batchResult.invoices) || [];
    for (var i = 0; i < list.length; i++) {
      var inv = list[i];
      var detailText =
        inv.alerts.length > 0
          ? inv.alerts
              .map(function (a) {
                return '[' + a.code + '] ' + a.message;
              })
              .join(' | ')
          : 'Cumple plazo <= 120 días DS 21531 y validaciones SIAT';

      var row = [
        String(inv.rowNumber),
        inv.nitEmisor || '',
        inv.razonSocialEmisor || '',
        inv.numeroFactura || '',
        inv.cuf || '',
        inv.fechaInfo && inv.fechaInfo.valid ? inv.fechaInfo.formattedDMY : inv.fechaEmision || '',
        inv.daysAge !== null && inv.daysAge !== undefined ? String(inv.daysAge) : '',
        formatMoney(Number.isFinite(inv.montoTotal) ? inv.montoTotal : 0),
        formatMoney(Number.isFinite(inv.montoTotalSujetoIva) ? inv.montoTotalSujetoIva : 0),
        formatMoney(inv.creditoFiscal),
        formatMoney(inv.creditoFiscalValidoForm110),
        inv.estadoForm110Texto,
        detailText
      ];
      lines.push(formatCsvRow(row, delimiter, numericCols));
    }

    if (includeSummaryFooter && batchResult && batchResult.summary && batchResult.summary.form110) {
      var f = batchResult.summary.form110;
      lines.push('');
      lines.push(
        formatCsvRow(
          [
            'RESUMEN FORM 110',
            'Fecha Ref: ' + f.referenceDateDMY,
            'Válidas: ' + f.validCount,
            'Rechazadas: ' + f.rejectedCount + ' (>120d: ' + f.expired120Count + ')',
            '',
            '',
            '',
            formatMoney(f.totalImporteValido),
            formatMoney(f.totalBaseValida),
            formatMoney(f.creditoFiscal13Neto),
            formatMoney(f.creditoFiscal13Neto),
            'TOTAL VALIDO FORM 110',
            'Rechazado Bs ' +
              formatMoney(f.totalImporteRechazado) +
              ' (CF perdido Bs ' +
              formatMoney(f.creditoFiscalRechazado) +
              ')'
          ],
          delimiter,
          { 7: true, 8: true, 9: true, 10: true }
        )
      );
    }

    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  function xmlCell(value, type, styleId, formula) {
    var styleAttr = styleId ? ' ss:StyleID="' + styleId + '"' : '';
    var formulaAttr = formula ? ' ss:Formula="' + escapeXml(formula) + '"' : '';
    if (type === 'Number') {
      var num = Number.isFinite(Number(value)) ? Number(value) : 0;
      return (
        '<Cell' +
        styleAttr +
        formulaAttr +
        '><Data ss:Type="Number">' +
        num.toFixed(2) +
        '</Data></Cell>'
      );
    }
    if (type === 'Integer') {
      var intVal = Number.isFinite(Number(value)) ? Math.round(Number(value)) : 0;
      return (
        '<Cell' +
        styleAttr +
        formulaAttr +
        '><Data ss:Type="Number">' +
        intVal +
        '</Data></Cell>'
      );
    }
    return (
      '<Cell' +
      styleAttr +
      formulaAttr +
      '><Data ss:Type="String">' +
      escapeXml(value) +
      '</Data></Cell>'
    );
  }

  /**
   * Export SpreadsheetML (.xls) XML workbook compatible with Microsoft Excel and LibreOffice Calc.
   */
  function exportExcelSpreadsheetML(batchResult) {
    var list = (batchResult && batchResult.invoices) || [];
    var s = (batchResult && batchResult.summary) || {};
    var opts = (batchResult && batchResult.options) || {};
    var f110 = s.form110 || {};
    var rcv = s.rcv || {};

    var rcvHeaders = [
      'N°',
      'Especificación',
      'NIT Proveedor',
      'Razón Social Proveedor',
      'Código de Autorización (CUF)',
      'Número Factura',
      'Fecha Factura',
      'Importe Total Compra',
      'Importe ICE/IEHD/Tasas',
      'Importe Exento / Tasa Cero',
      'Descuentos/Bonificaciones',
      'Importe Gift Card',
      'Importe Base Crédito Fiscal',
      'Crédito Fiscal (13%)',
      'Estado Validación'
    ];

    var rcvRowsXml = '';
    rcvRowsXml +=
      '<Row ss:Height="24">' +
      rcvHeaders
        .map(function (h) {
          return xmlCell(h, 'String', 'sHeader');
        })
        .join('') +
      '</Row>\n';

    var sumTotalCompra = 0;
    var sumTasas = 0;
    var sumExento = 0;
    var sumDesc = 0;
    var sumGift = 0;
    var sumBaseAll = 0;
    var sumCfAll = 0;

    for (var i = 0; i < list.length; i++) {
      var inv = list[i];
      var baseNum = Number.isFinite(inv.montoTotalSujetoIva) ? inv.montoTotalSujetoIva : 0;
      sumTotalCompra = round2(sumTotalCompra + inv.importeTotalCompraRCV);
      sumTasas = round2(sumTasas + inv.tasasIceIehd);
      sumExento = round2(sumExento + inv.exentoTasaCero);
      sumDesc = round2(sumDesc + inv.descuentoAdicional);
      sumGift = round2(sumGift + inv.montoGiftCard);
      sumBaseAll = round2(sumBaseAll + baseNum);
      sumCfAll = round2(sumCfAll + inv.creditoFiscal);

      var statusStyle = inv.rcvValida ? (inv.warnings.length > 0 ? 'sWarn' : 'sValid') : 'sError';
      rcvRowsXml +=
        '<Row ss:Height="20">' +
        xmlCell(inv.rowNumber, 'Integer', 'sInt') +
        xmlCell(1, 'Integer', 'sInt') +
        xmlCell(inv.nitEmisor || '', 'String', 'sText') +
        xmlCell(inv.razonSocialEmisor || '', 'String', 'sText') +
        xmlCell(inv.cuf || '', 'String', 'sText') +
        xmlCell(inv.numeroFactura || '', 'String', 'sText') +
        xmlCell(
          inv.fechaInfo && inv.fechaInfo.valid ? inv.fechaInfo.formattedDMY : inv.fechaEmision || '',
          'String',
          'sText'
        ) +
        xmlCell(inv.importeTotalCompraRCV, 'Number', 'sNumber') +
        xmlCell(inv.tasasIceIehd, 'Number', 'sNumber') +
        xmlCell(inv.exentoTasaCero, 'Number', 'sNumber') +
        xmlCell(inv.descuentoAdicional, 'Number', 'sNumber') +
        xmlCell(inv.montoGiftCard, 'Number', 'sNumber') +
        xmlCell(baseNum, 'Number', 'sNumber') +
        xmlCell(inv.creditoFiscal, 'Number', 'sNumber') +
        xmlCell(inv.estadoRcvTexto, 'String', statusStyle) +
        '</Row>\n';
    }

    var lastRow = list.length + 1;
    if (list.length > 0) {
      rcvRowsXml +=
        '<Row ss:Height="22">' +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('TOTAL BRUTO LOTE (' + list.length + ' facturas)', 'String', 'sTotalLabel') +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell(sumTotalCompra, 'Number', 'sTotal', '=SUM(R2C8:R' + lastRow + 'C8)') +
        xmlCell(sumTasas, 'Number', 'sTotal', '=SUM(R2C9:R' + lastRow + 'C9)') +
        xmlCell(sumExento, 'Number', 'sTotal', '=SUM(R2C10:R' + lastRow + 'C10)') +
        xmlCell(sumDesc, 'Number', 'sTotal', '=SUM(R2C11:R' + lastRow + 'C11)') +
        xmlCell(sumGift, 'Number', 'sTotal', '=SUM(R2C12:R' + lastRow + 'C12)') +
        xmlCell(sumBaseAll, 'Number', 'sTotal', '=SUM(R2C13:R' + lastRow + 'C13)') +
        xmlCell(sumCfAll, 'Number', 'sTotal', '=SUM(R2C14:R' + lastRow + 'C14)') +
        xmlCell('', 'String', 'sTotalLabel') +
        '</Row>\n';

      rcvRowsXml +=
        '<Row ss:Height="22">' +
        xmlCell('', 'String', 'sValid') +
        xmlCell('', 'String', 'sValid') +
        xmlCell('', 'String', 'sValid') +
        xmlCell(
          'TOTAL RCV VÁLIDO (' + (rcv.validCount || 0) + ' válidas)',
          'String',
          'sValid'
        ) +
        xmlCell('', 'String', 'sValid') +
        xmlCell('', 'String', 'sValid') +
        xmlCell('', 'String', 'sValid') +
        xmlCell(rcv.totalCompraRCV || 0, 'Number', 'sTotalValid') +
        xmlCell(rcv.totalTasas || 0, 'Number', 'sTotalValid') +
        xmlCell(rcv.totalExento || 0, 'Number', 'sTotalValid') +
        xmlCell(rcv.totalDescuentos || 0, 'Number', 'sTotalValid') +
        xmlCell(rcv.totalGiftCard || 0, 'Number', 'sTotalValid') +
        xmlCell(rcv.totalBaseCreditoFiscal || 0, 'Number', 'sTotalValid') +
        xmlCell(rcv.totalCreditoFiscal13 || 0, 'Number', 'sTotalValid') +
        xmlCell('LISTO PARA RCV', 'String', 'sValid') +
        '</Row>\n';
    }

    // Sheet 2: Planilla Form 110 RC-IVA
    var f110Headers = [
      'N°',
      'NIT Proveedor',
      'Razón Social Proveedor',
      'Número Factura',
      'Código de Autorización (CUF)',
      'Fecha Emisión',
      'Días Antigüedad',
      'Importe Total',
      'Base Crédito Fiscal',
      'Crédito Fiscal 13%',
      'Crédito Fiscal Válido Form 110',
      'Estado Form 110',
      'Observaciones'
    ];

    var f110RowsXml =
      '<Row ss:Height="24">' +
      f110Headers
        .map(function (h) {
          return xmlCell(h, 'String', 'sHeader');
        })
        .join('') +
      '</Row>\n';

    for (var k = 0; k < list.length; k++) {
      var item = list[k];
      var obs =
        item.alerts.length > 0
          ? item.alerts
              .map(function (a) {
                return a.message;
              })
              .join(' | ')
          : 'Vigente dentro de 120 días DS 21531';
      var fStyle = item.form110Valida ? (item.warnings.length > 0 ? 'sWarn' : 'sValid') : 'sError';
      f110RowsXml +=
        '<Row ss:Height="20">' +
        xmlCell(item.rowNumber, 'Integer', 'sInt') +
        xmlCell(item.nitEmisor || '', 'String', 'sText') +
        xmlCell(item.razonSocialEmisor || '', 'String', 'sText') +
        xmlCell(item.numeroFactura || '', 'String', 'sText') +
        xmlCell(item.cuf || '', 'String', 'sText') +
        xmlCell(
          item.fechaInfo && item.fechaInfo.valid
            ? item.fechaInfo.formattedDMY
            : item.fechaEmision || '',
          'String',
          'sText'
        ) +
        xmlCell(item.daysAge !== null ? item.daysAge : 0, 'Integer', 'sInt') +
        xmlCell(Number.isFinite(item.montoTotal) ? item.montoTotal : 0, 'Number', 'sNumber') +
        xmlCell(
          Number.isFinite(item.montoTotalSujetoIva) ? item.montoTotalSujetoIva : 0,
          'Number',
          'sNumber'
        ) +
        xmlCell(item.creditoFiscal, 'Number', 'sNumber') +
        xmlCell(item.creditoFiscalValidoForm110, 'Number', 'sNumber') +
        xmlCell(item.estadoForm110Texto, 'String', fStyle) +
        xmlCell(obs, 'String', 'sText') +
        '</Row>\n';
    }

    if (list.length > 0) {
      f110RowsXml +=
        '<Row ss:Height="22">' +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('TOTAL VÁLIDO FORM 110 (<= 120 días)', 'String', 'sValid') +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('', 'String', 'sTotalLabel') +
        xmlCell('Ref: ' + (f110.referenceDateDMY || ''), 'String', 'sTotalLabel') +
        xmlCell(f110.validCount || 0, 'Integer', 'sTotalLabel') +
        xmlCell(f110.totalImporteValido || 0, 'Number', 'sTotalValid') +
        xmlCell(f110.totalBaseValida || 0, 'Number', 'sTotalValid') +
        xmlCell(f110.creditoFiscal13Neto || 0, 'Number', 'sTotalValid') +
        xmlCell(f110.creditoFiscal13Neto || 0, 'Number', 'sTotalValid') +
        xmlCell('NETO 13% FORM 110', 'String', 'sValid') +
        xmlCell(
          'Rechazadas: ' +
            (f110.rejectedCount || 0) +
            ' (Bs ' +
            formatMoney(f110.totalImporteRechazado || 0) +
            ')',
          'String',
          'sTotalLabel'
        ) +
        '</Row>\n';
    }

    // Sheet 3: Resumen Ejecutivo
    var summaryPairs = [
      ['Herramienta', 'SIATGuard Bolivia v' + VERSION + ' (100% Offline)'],
      ['NIT / CI Comprador Configurado', opts.targetNit || 'No filtrado (todos)'],
      ['Periodo RCV Declarado', opts.period || 'No filtrado (todos los periodos)'],
      ['Fecha Referencia Form. 110 (120 días)', f110.referenceDateDMY || ''],
      ['Total Facturas Analizadas', s.totalFacturas || 0],
      ['Facturas RCV Válidas', rcv.validCount || 0],
      ['Facturas RCV Observadas/Rechazadas', rcv.invalidCount || 0],
      ['Grupos de CUF Duplicados', s.duplicateCufCount || 0],
      ['Total Compras Válidas RCV (Bs)', rcv.totalCompraValida || 0],
      ['Base Crédito Fiscal Válida RCV (Bs)', rcv.totalBaseCreditoFiscal || 0],
      ['Crédito Fiscal IVA 13% Válido RCV (Bs)', rcv.totalCreditoFiscal13 || 0],
      ['Facturas Form. 110 Válidas (<= 120 días)', f110.validCount || 0],
      ['Facturas Form. 110 Rechazadas (>120d / errores)', f110.rejectedCount || 0],
      ['Facturas Form. 110 Vencidas (>120 días)', f110.expired120Count || 0],
      ['Crédito Fiscal 13% Neto Form. 110 (Bs)', f110.creditoFiscal13Neto || 0]
    ];

    var summaryRowsXml =
      '<Row ss:Height="24">' +
      xmlCell('Concepto Fiscal / Resumen SIATGuard', 'String', 'sHeader') +
      xmlCell('Valor', 'String', 'sHeader') +
      '</Row>\n';

    for (var m = 0; m < summaryPairs.length; m++) {
      var label = summaryPairs[m][0];
      var val = summaryPairs[m][1];
      var isMoney = label.indexOf('(Bs)') !== -1;
      var isCount = typeof val === 'number' && !isMoney;
      summaryRowsXml +=
        '<Row ss:Height="20">' +
        xmlCell(label, 'String', 'sText') +
        xmlCell(val, isMoney ? 'Number' : isCount ? 'Integer' : 'String', isMoney ? 'sNumber' : isCount ? 'sInt' : 'sText') +
        '</Row>\n';
    }

    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<?mso-application progid="Excel.Sheet"?>\n' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"\n' +
      ' xmlns:o="urn:schemas-microsoft-com:office:office"\n' +
      ' xmlns:x="urn:schemas-microsoft-com:office:excel"\n' +
      ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n' +
      ' <Styles>\n' +
      '  <Style ss:ID="Default" ss:Name="Normal">\n' +
      '   <Alignment ss:Vertical="Center"/>\n' +
      '   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#0B1F33"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sHeader">\n' +
      '   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>\n' +
      '   <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#0B1F33"/></Borders>\n' +
      '   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>\n' +
      '   <Interior ss:Color="#0F4C81" ss:Pattern="Solid"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sText">\n' +
      '   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sInt">\n' +
      '   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>\n' +
      '   <NumberFormat ss:Format="0"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sNumber">\n' +
      '   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>\n' +
      '   <NumberFormat ss:Format="#,##0.00"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sTotalLabel">\n' +
      '   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>\n' +
      '   <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#334155"/></Borders>\n' +
      '   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0B1F33"/>\n' +
      '   <Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sTotal">\n' +
      '   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>\n' +
      '   <Borders>\n' +
      '    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#334155"/>\n' +
      '    <Border ss:Position="Bottom" ss:LineStyle="Double" ss:Weight="2" ss:Color="#0B1F33"/>\n' +
      '   </Borders>\n' +
      '   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0B1F33"/>\n' +
      '   <Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/>\n' +
      '   <NumberFormat ss:Format="#,##0.00"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sTotalValid">\n' +
      '   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>\n' +
      '   <Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#166534"/></Borders>\n' +
      '   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#166534"/>\n' +
      '   <Interior ss:Color="#DCFCE7" ss:Pattern="Solid"/>\n' +
      '   <NumberFormat ss:Format="#,##0.00"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sValid">\n' +
      '   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>\n' +
      '   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#166534"/>\n' +
      '   <Interior ss:Color="#DCFCE7" ss:Pattern="Solid"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sWarn">\n' +
      '   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>\n' +
      '   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#92400E"/>\n' +
      '   <Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/>\n' +
      '  </Style>\n' +
      '  <Style ss:ID="sError">\n' +
      '   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>\n' +
      '   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#991B1B"/>\n' +
      '   <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>\n' +
      '  </Style>\n' +
      ' </Styles>\n' +
      ' <Worksheet ss:Name="Registro Compras RCV">\n' +
      '  <Table>\n' +
      '   <Column ss:Width="35"/>\n' +
      '   <Column ss:Width="75"/>\n' +
      '   <Column ss:Width="90"/>\n' +
      '   <Column ss:Width="210"/>\n' +
      '   <Column ss:Width="240"/>\n' +
      '   <Column ss:Width="80"/>\n' +
      '   <Column ss:Width="85"/>\n' +
      '   <Column ss:Width="105"/>\n' +
      '   <Column ss:Width="105"/>\n' +
      '   <Column ss:Width="105"/>\n' +
      '   <Column ss:Width="105"/>\n' +
      '   <Column ss:Width="95"/>\n' +
      '   <Column ss:Width="115"/>\n' +
      '   <Column ss:Width="105"/>\n' +
      '   <Column ss:Width="180"/>\n' +
      rcvRowsXml +
      '  </Table>\n' +
      ' </Worksheet>\n' +
      ' <Worksheet ss:Name="Planilla Form 110 RC-IVA">\n' +
      '  <Table>\n' +
      '   <Column ss:Width="35"/>\n' +
      '   <Column ss:Width="90"/>\n' +
      '   <Column ss:Width="200"/>\n' +
      '   <Column ss:Width="80"/>\n' +
      '   <Column ss:Width="230"/>\n' +
      '   <Column ss:Width="85"/>\n' +
      '   <Column ss:Width="85"/>\n' +
      '   <Column ss:Width="95"/>\n' +
      '   <Column ss:Width="95"/>\n' +
      '   <Column ss:Width="95"/>\n' +
      '   <Column ss:Width="115"/>\n' +
      '   <Column ss:Width="170"/>\n' +
      '   <Column ss:Width="260"/>\n' +
      f110RowsXml +
      '  </Table>\n' +
      ' </Worksheet>\n' +
      ' <Worksheet ss:Name="Resumen Ejecutivo">\n' +
      '  <Table>\n' +
      '   <Column ss:Width="250"/>\n' +
      '   <Column ss:Width="180"/>\n' +
      summaryRowsXml +
      '  </Table>\n' +
      ' </Worksheet>\n' +
      '</Workbook>\n'
    );
  }

  /**
   * 6 Realistic Bolivian SIN/SIAT Test XML Invoices (demo pack with real alerts):
   *  1. Valid Compra-Venta
   *  2. Valid Servicio Basico (with tasaAseo & tasaAlumbrado deducted from IVA base)
   *  3. Tasa Cero (0% IVA warning)
   *  4. Duplicate CUF (collides with #1)
   *  5. Different Buyer NIT
   *  6. Expired > 120 days for Form 110 RC-IVA (and out of 2026-12 RCV period)
   */
  function getDemoInvoices() {
    var cufValid = '1A2B3C4D5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A30001';
    return {
      defaultConfig: {
        targetNit: '4892103017',
        period: '2026-12',
        form110Date: '2026-12-15'
      },
      files: [
        {
          fileName: '01_compra_venta_valida.xml',
          xml:
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<facturaElectronicaCompraVenta xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
            '  <cabecera>\n' +
            '    <nitEmisor>1020304021</nitEmisor>\n' +
            '    <razonSocialEmisor>DISTRIBUIDORA ANDINA DE EQUIPOS S.R.L.</razonSocialEmisor>\n' +
            '    <municipio>La Paz</municipio>\n' +
            '    <numeroFactura>1482</numeroFactura>\n' +
            '    <cuf>' +
            cufValid +
            '</cuf>\n' +
            '    <cufd>B102938475610293847561029384</cufd>\n' +
            '    <fechaEmision>2026-12-04T10:15:22.410</fechaEmision>\n' +
            '    <nombreRazonSocial>COMERCIAL ALTIPLANO S.R.L.</nombreRazonSocial>\n' +
            '    <codigoTipoDocumentoIdentidad>5</codigoTipoDocumentoIdentidad>\n' +
            '    <numeroDocumento>4892103017</numeroDocumento>\n' +
            '    <complemento xsi:nil="true"/>\n' +
            '    <montoTotal>1500.00</montoTotal>\n' +
            '    <montoTotalSujetoIva>1500.00</montoTotalSujetoIva>\n' +
            '    <montoGiftCard xsi:nil="true"/>\n' +
            '    <descuentoAdicional>0</descuentoAdicional>\n' +
            '    <codigoExcepcion>0</codigoExcepcion>\n' +
            '  </cabecera>\n' +
            '  <detalle>\n' +
            '    <actividadEconomica>465100</actividadEconomica>\n' +
            '    <codigoProductoSin>84110</codigoProductoSin>\n' +
            '    <descripcion>IMPRESORA TERMICA POS 80MM</descripcion>\n' +
            '    <cantidad>1</cantidad>\n' +
            '    <precioUnitario>1500.00</precioUnitario>\n' +
            '    <subTotal>1500.00</subTotal>\n' +
            '  </detalle>\n' +
            '</facturaElectronicaCompraVenta>'
        },
        {
          fileName: '02_servicio_basico_tasas.xml',
          xml:
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<facturaElectronicaServicioBasico xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
            '  <cabecera>\n' +
            '    <nitEmisor>1028375029</nitEmisor>\n' +
            '    <razonSocialEmisor>DISTRIBUIDORA ELECTRICA &amp; SERVICIOS DEL ORIENTE R.L.</razonSocialEmisor>\n' +
            '    <municipio>Santa Cruz de la Sierra</municipio>\n' +
            '    <numeroFactura>90421</numeroFactura>\n' +
            '    <cuf>2B3C4D5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A30002</cuf>\n' +
            '    <cufd>C202938475610293847561029385</cufd>\n' +
            '    <fechaEmision>2026-12-06T08:42:00.120</fechaEmision>\n' +
            '    <nombreRazonSocial>COMERCIAL ALTIPLANO S.R.L.</nombreRazonSocial>\n' +
            '    <codigoTipoDocumentoIdentidad>5</codigoTipoDocumentoIdentidad>\n' +
            '    <numeroDocumento>4892103017</numeroDocumento>\n' +
            '    <complemento xsi:nil="true"/>\n' +
            '    <tasaAseo>22.50</tasaAseo>\n' +
            '    <tasaAlumbrado>13.00</tasaAlumbrado>\n' +
            '    <montoTotal>385.50</montoTotal>\n' +
            '    <montoTotalSujetoIva>350.00</montoTotalSujetoIva>\n' +
            '    <montoGiftCard>0</montoGiftCard>\n' +
            '    <descuentoAdicional>0</descuentoAdicional>\n' +
            '    <codigoExcepcion>0</codigoExcepcion>\n' +
            '  </cabecera>\n' +
            '  <detalle>\n' +
            '    <descripcion>CONSUMO ENERGIA ELECTRICA NOVIEMBRE</descripcion>\n' +
            '    <subTotal>350.00</subTotal>\n' +
            '  </detalle>\n' +
            '</facturaElectronicaServicioBasico>'
        },
        {
          fileName: '03_tasa_cero_transporte.xml',
          xml:
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<facturaElectronicaTasaCero xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
            '  <cabecera>\n' +
            '    <nitEmisor>3104928014</nitEmisor>\n' +
            '    <razonSocialEmisor><![CDATA[TRANSPORTE INTERNACIONAL KOLLASUYO S.R.L.]]></razonSocialEmisor>\n' +
            '    <municipio>Cochabamba</municipio>\n' +
            '    <numeroFactura>318</numeroFactura>\n' +
            '    <cuf>3C4D5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A30003</cuf>\n' +
            '    <cufd>D302938475610293847561029386</cufd>\n' +
            '    <fechaEmision>2026-12-08T16:20:05.000</fechaEmision>\n' +
            '    <nombreRazonSocial>COMERCIAL ALTIPLANO S.R.L.</nombreRazonSocial>\n' +
            '    <codigoTipoDocumentoIdentidad>5</codigoTipoDocumentoIdentidad>\n' +
            '    <numeroDocumento>4892103017</numeroDocumento>\n' +
            '    <montoTotal>2400.00</montoTotal>\n' +
            '    <montoTotalSujetoIva>0.00</montoTotalSujetoIva>\n' +
            '    <descuentoAdicional>0</descuentoAdicional>\n' +
            '    <codigoExcepcion>0</codigoExcepcion>\n' +
            '  </cabecera>\n' +
            '  <detalle>\n' +
            '    <descripcion>FLETE INTERNACIONAL DE CARGA ARICA - EL ALTO</descripcion>\n' +
            '    <subTotal>2400.00</subTotal>\n' +
            '  </detalle>\n' +
            '</facturaElectronicaTasaCero>'
        },
        {
          fileName: '04_cuf_duplicado.xml',
          xml:
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<facturaComputarizadaCompraVenta xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
            '  <cabecera>\n' +
            '    <nitEmisor>1020304021</nitEmisor>\n' +
            '    <razonSocialEmisor>DISTRIBUIDORA ANDINA DE EQUIPOS S.R.L.</razonSocialEmisor>\n' +
            '    <numeroFactura>1482</numeroFactura>\n' +
            '    <cuf>' +
            cufValid +
            '</cuf>\n' +
            '    <cufd>B102938475610293847561029384</cufd>\n' +
            '    <fechaEmision>2026-12-04T10:15:22.410</fechaEmision>\n' +
            '    <nombreRazonSocial>COMERCIAL ALTIPLANO S.R.L.</nombreRazonSocial>\n' +
            '    <codigoTipoDocumentoIdentidad>5</codigoTipoDocumentoIdentidad>\n' +
            '    <numeroDocumento>4892103017</numeroDocumento>\n' +
            '    <montoTotal>1500.00</montoTotal>\n' +
            '    <montoTotalSujetoIva>1500.00</montoTotalSujetoIva>\n' +
            '    <descuentoAdicional>0</descuentoAdicional>\n' +
            '    <codigoExcepcion>0</codigoExcepcion>\n' +
            '  </cabecera>\n' +
            '</facturaComputarizadaCompraVenta>'
        },
        {
          fileName: '05_nit_comprador_distinto.xml',
          xml:
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<facturaElectronicaCompraVenta xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
            '  <cabecera>\n' +
            '    <nitEmisor>2048192013</nitEmisor>\n' +
            '    <razonSocialEmisor>IMPORTADORA ILLIMANI &amp; ASOCIADOS S.A.</razonSocialEmisor>\n' +
            '    <numeroFactura>775</numeroFactura>\n' +
            '    <cuf>5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A3B4C5D6E70005</cuf>\n' +
            '    <cufd>E502938475610293847561029388</cufd>\n' +
            '    <fechaEmision>2026-12-10T11:05:33.900</fechaEmision>\n' +
            '    <nombreRazonSocial>EMPRESA TERCERA S.R.L.</nombreRazonSocial>\n' +
            '    <codigoTipoDocumentoIdentidad>5</codigoTipoDocumentoIdentidad>\n' +
            '    <numeroDocumento>7788990011</numeroDocumento>\n' +
            '    <montoTotal>820.00</montoTotal>\n' +
            '    <montoTotalSujetoIva>820.00</montoTotalSujetoIva>\n' +
            '    <descuentoAdicional>0</descuentoAdicional>\n' +
            '    <codigoExcepcion>0</codigoExcepcion>\n' +
            '  </cabecera>\n' +
            '</facturaElectronicaCompraVenta>'
        },
        {
          fileName: '06_vencida_form110_120dias.xml',
          xml:
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<facturaComputarizadaCompraVenta xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n' +
            '  <cabecera>\n' +
            '    <nitEmisor>4059182018</nitEmisor>\n' +
            '    <razonSocialEmisor>LIBRERIA Y PAPELERIA SUCRE S.R.L.</razonSocialEmisor>\n' +
            '    <numeroFactura>5104</numeroFactura>\n' +
            '    <cuf>6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A3B4C5D6E7F80006</cuf>\n' +
            '    <cufd>F602938475610293847561029389</cufd>\n' +
            '    <fechaEmision>2026-07-10T09:12:40.000</fechaEmision>\n' +
            '    <nombreRazonSocial>COMERCIAL ALTIPLANO S.R.L.</nombreRazonSocial>\n' +
            '    <codigoTipoDocumentoIdentidad>5</codigoTipoDocumentoIdentidad>\n' +
            '    <numeroDocumento>4892103017</numeroDocumento>\n' +
            '    <montoTotal>640.00</montoTotal>\n' +
            '    <montoTotalSujetoIva>640.00</montoTotalSujetoIva>\n' +
            '    <descuentoAdicional>0</descuentoAdicional>\n' +
            '    <codigoExcepcion>0</codigoExcepcion>\n' +
            '  </cabecera>\n' +
            '</facturaComputarizadaCompraVenta>'
        }
      ]
    };
  }

  return {
    VERSION: VERSION,
    IVA_RATE: IVA_RATE,
    FORM110_MAX_DAYS: FORM110_MAX_DAYS,
    round2: round2,
    computeCreditoFiscal13: computeCreditoFiscal13,
    formatMoney: formatMoney,
    decodeXmlEntities: decodeXmlEntities,
    escapeXml: escapeXml,
    escapeHtml: escapeHtml,
    parseBoliviaDate: parseBoliviaDate,
    getTodayBoliviaIsoDate: getTodayBoliviaIsoDate,
    parseInvoiceXml: parseInvoiceXml,
    validateBatch: validateBatch,
    exportRcvCsv: exportRcvCsv,
    exportForm110Csv: exportForm110Csv,
    exportExcelSpreadsheetML: exportExcelSpreadsheetML,
    getDemoInvoices: getDemoInvoices
  };
});
