// Vytvoří soubor Excelu (.xlsx) přímo v prohlížeči, bez dalších knihoven.
// HeliosExcel.stahni("soubor.xlsx", [{ nazev: "2026", sirky: [20, 30], radky: [["Jméno", "E-mail"], ["Jan", "jan@…"]] }])
// První řádek je hlavička. Čísla se uloží jako čísla, všechno ostatní jako text (nikdy jako vzorec).
(function (root) {
  function x(s) { return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function sloupec(i) { return String.fromCharCode(65 + i); }
  var HL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', M = "http://schemas.openxmlformats.org/", MAIN = M + "spreadsheetml/2006/main", REL = M + "officeDocument/2006/relationships";

  function list(l) {
    var posl = sloupec(l.radky[0].length - 1) + l.radky.length;
    return HL + '<worksheet xmlns="' + MAIN + '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
      l.sirky.map(function (s, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + s + '" customWidth="1"/>'; }).join("") + "</cols><sheetData>" +
      l.radky.map(function (r, y) {
        return '<row r="' + (y + 1) + '">' + r.map(function (b, i) {
          var a = ' r="' + sloupec(i) + (y + 1) + '"' + (y ? "" : ' s="1"');
          return typeof b === "number" ? "<c" + a + "><v>" + b + "</v></c>" : "<c" + a + ' t="inlineStr"><is><t xml:space="preserve">' + x(b) + "</t></is></c>";
        }).join("") + "</row>";
      }).join("") + '</sheetData><autoFilter ref="A1:' + posl + '"/></worksheet>';
  }
  function soubory(listy) {
    var o = {};
    o["[Content_Types].xml"] = HL + '<Types xmlns="' + M + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      listy.map(function (l, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("") + "</Types>";
    o["_rels/.rels"] = HL + '<Relationships xmlns="' + M + 'package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    o["xl/workbook.xml"] = HL + '<workbook xmlns="' + MAIN + '" xmlns:r="' + REL + '"><sheets>' + listy.map(function (l, i) { return '<sheet name="' + x(l.nazev) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") + "</sheets></workbook>";
    o["xl/_rels/workbook.xml.rels"] = HL + '<Relationships xmlns="' + M + 'package/2006/relationships">' + listy.map(function (l, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + REL + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("") + '<Relationship Id="rId' + (listy.length + 1) + '" Type="' + REL + '/styles" Target="styles.xml"/></Relationships>';
    o["xl/styles.xml"] = HL + '<styleSheet xmlns="' + MAIN + '"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>';
    listy.forEach(function (l, i) { o["xl/worksheets/sheet" + (i + 1) + ".xml"] = list(l); });
    return o;
  }

  // .xlsx je obyčejný ZIP; stačí uložit soubory bez komprese
  function crc(b) {
    for (var c = -1, i = 0; i < b.length; i++) { c ^= b[i]; for (var k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
    return (c ^ -1) >>> 0;
  }
  function zip(o) {
    var enc = new TextEncoder(), casti = [], adresar = [], pozice = 0, n = 0;
    function cisla(p) { var v = new DataView(new ArrayBuffer(p.reduce(function (s, a) { return s + a[1]; }, 0))), i = 0; p.forEach(function (a) { if (a[1] === 2) v.setUint16(i, a[0], true); else v.setUint32(i, a[0], true); i += a[1]; }); return new Uint8Array(v.buffer); }
    Object.keys(o).forEach(function (jm) {
      var j = enc.encode(jm), d = enc.encode(o[jm]);
      var spol = [[20, 2], [0x800, 2], [0, 2], [0, 2], [33, 2], [crc(d), 4], [d.length, 4], [d.length, 4], [j.length, 2], [0, 2]];
      casti.push(cisla([[0x04034b50, 4]].concat(spol)), j, d);
      adresar.push(cisla([[0x02014b50, 4], [20, 2]].concat(spol, [[0, 2], [0, 2], [0, 2], [0, 4], [pozice, 4]])), j);
      pozice += 30 + j.length + d.length; n++;
    });
    var velikost = adresar.reduce(function (s, a) { return s + a.length; }, 0);
    return new Blob(casti.concat(adresar, [cisla([[0x06054b50, 4], [0, 2], [0, 2], [n, 2], [n, 2], [velikost, 4], [pozice, 4], [0, 2]])]), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  var api = {
    vytvor: function (listy) { return zip(soubory(listy)); },
    stahni: function (nazev, listy) {
      var a = document.createElement("a"); a.href = URL.createObjectURL(api.vytvor(listy)); a.download = nazev;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
    }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.HeliosExcel = api;
})(this);
