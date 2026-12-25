// Lectura de OR y permisos de circulación en el navegador (los PDF no salen del ordenador hasta que se guardan)
import { MODELOS, COMERCIALES, RENTING } from "./config.js";

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
const TESS = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const PDFLIB = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";

let pdfjs = null;
async function cargarPdfjs() {
  if (!pdfjs) { pdfjs = await import(PDFJS); pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; }
  return pdfjs;
}
function cargarScript(src, global) {
  if (window[global]) return Promise.resolve(window[global]);
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = () => res(window[global]); s.onerror = rej; document.head.appendChild(s); });
}

// Agrupa los trozos de texto de una página en líneas, como "pdftotext -layout"
export function lineasDePagina(items) {
  const filas = [];
  items.filter(i => i.str && i.str.trim()).forEach(i => {
    const y = i.transform[5], x = i.transform[4];
    let f = filas.find(r => Math.abs(r.y - y) < 3);
    if (!f) { f = { y, t: [] }; filas.push(f); }
    f.t.push({ x, s: i.str, w: i.width || i.str.length * 4 });
  });
  filas.sort((a, b) => b.y - a.y);
  return filas.map(f => {
    f.t.sort((a, b) => a.x - b.x);
    let out = "", fin = null;
    f.t.forEach(p => { if (fin !== null) out += (p.x - fin > 12 ? "    " : (p.x - fin > 1.5 ? " " : "")); out += p.s; fin = p.x + p.w; });
    return out;
  });
}

// Devuelve { paginas: [texto], ocr: bool, buffer }
export async function leerPDF(file, progreso = () => {}) {
  const lib = await cargarPdfjs();
  const buffer = await file.arrayBuffer();
  const doc = await lib.getDocument({ data: buffer.slice(0) }).promise;
  const paginas = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n);
    const tc = await p.getTextContent();
    paginas.push(lineasDePagina(tc.items).join("\n"));
  }
  const total = paginas.join("").replace(/\s/g, "").length;
  if (total > 80) return { paginas, ocr: false, buffer };
  // Sin texto (impreso como imagen): reconocer el texto de las primeras páginas
  progreso("Leyendo la imagen del documento (unos segundos)…");
  const w = await trabajadorOCR();
  const textos = [];
  for (let n = 1; n <= Math.min(doc.numPages, 2); n++) {
    const p = await doc.getPage(n);
    const vp = p.getViewport({ scale: 4 });                     // ~290 ppp: lo que mejor lee el OCR
    const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: ctx, viewport: vp }).promise;
    const r = await w.recognize(c);
    textos.push(r.data.text);
  }
  return { paginas: textos, ocr: true, buffer };
}
let _ocr = null;
export function trabajadorOCR() {             // se crea una vez y se reutiliza (la primera vez descarga el idioma)
  if (!_ocr) _ocr = cargarScript(TESS, "Tesseract").then(T => T.createWorker("spa")).catch(e => { _ocr = null; throw e; });
  return _ocr;
}

// Recorta el PDF a una sola página (la buena de la OR)
export async function soloPagina(buffer, indice) {
  const L = await cargarScript(PDFLIB, "PDFLib");
  const src = await L.PDFDocument.load(buffer);
  if (src.getPageCount() <= 1) return new Blob([buffer], { type: "application/pdf" });
  const out = await L.PDFDocument.create();
  const [pg] = await out.copyPages(src, [indice]);
  out.addPage(pg);
  return new Blob([await out.save()], { type: "application/pdf" });
}

// Pinta un PDF guardado dentro de un contenedor (solo ver, sin botón de descarga)
export async function pintarPDF(url, cont) {
  const lib = await cargarPdfjs();
  const doc = await lib.getDocument({ url }).promise;
  cont.innerHTML = "";
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n);
    const ancho = Math.min(cont.clientWidth || 800, 1100);
    const vp0 = p.getViewport({ scale: 1 });
    const vp = p.getViewport({ scale: (ancho / vp0.width) * Math.max(2, window.devicePixelRatio || 1) });   // nítido también al ampliar
    const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
    c.style.width = "100%"; c.oncontextmenu = e => e.preventDefault();
    cont.appendChild(c);
    await p.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
  }
}

// ---------- Reconocer qué es cada documento ----------
export function tipoDocumento(texto) {
  const t = texto.toUpperCase();
  if (/INFORME DE LA VENTA V\.?N/.test(t) && /CLIENTE/.test(t)) return "cierre";
  if (/AUTORIZACI[OÓ]N PROVISIONAL DE CIRCULACI|PERMISO DE CIRCULACI/.test(t) && /BASTIDOR/.test(t)) return "permiso";
  if (/TDN-?\s?\d{2}/.test(t) || /N[°º?O]?\s*BASTIDOR/.test(t)) return "or";
  return "otro";
}

const VIN = /\b([A-HJ-NPR-Z0-9]{16,17})\b/;
// Arregla los errores típicos del reconocimiento de imagen en un bastidor (O→0, I→1, Q→0) y quita espacios
export function bastidorLimpio(s) {
  const t = (s || "").toUpperCase().replace(/[\s.\-]/g, "").replace(/[OQ]/g, "0").replace(/I/g, "1");
  return /^[A-HJ-NPR-Z0-9]{16,17}$/.test(t) ? t : "";
}
// Busca un bastidor en un texto: primero tras la palabra BASTIDOR, después cualquier código de fábrica conocido
const FABRICAS = "JTM|JTD|JTN|JTE|JTH|JTK|JTL|JTJ|JTF|NMT|SB1|YAR|VNK|MR0|MR1|AHT|TMB|TW1|5TD|4T1|2T3";
export function buscarBastidor(t) {
  const u = (t || "").toUpperCase();
  const tras = u.match(/BASTIDOR[^A-Z0-9]{0,6}([A-Z0-9][A-Z0-9 ]{14,22})/);
  if (tras) { const crudo = tras[1].split(/\s{2,}|\n/)[0].replace(/\s/g, ""); for (let n = 17; n >= 16; n--) { const b = bastidorLimpio(crudo.slice(0, n)); if (b) return b; } }
  const m = u.match(new RegExp("\\b((?:" + FABRICAS + ")[A-Z0-9]{13,14})\\b"));
  if (m) return bastidorLimpio(m[1]);
  const v = u.match(VIN); if (v) return v[1];
  const corto = u.match(/BASTIDOR[^A-Z0-9]{0,6}([A-HJ-NPR-Z0-9]{14,16})\b/); return corto ? corto[1] : "";
}
const limpiar = s => (s || "").replace(/\s{2,}.*/, "").trim();

export function modeloNormal(txt) {
  const t = (txt || "").toUpperCase();
  if (/C-HR\+|C-HR\s*PLUS|XEKM/.test(t)) return "C-HR+";
  if (/BZ4X/.test(t)) return "bZ4X";
  if (/COROLLA\s*(SD|SEDAN|BERLINA)/.test(t)) return "Corolla Sedan";
  if (/COROLLA\s*CROSS/.test(t)) return "Corolla Cross";
  if (/COROLLA\s*(TS|TOURING)/.test(t)) return "Corolla Touring Sports";
  if (/YARIS\s*CROSS/.test(t)) return "Yaris Cross";
  if (/PROACE\s*CITY/.test(t)) return "Proace City";
  if (/PROACE\s*MAX/.test(t)) return "Proace Max";
  if (/PROACE\s*VERSO/.test(t)) return "Proace Verso";
  if (/LAND\s*CRUISER/.test(t)) return "Land Cruiser";
  if (/URBAN\s*CRUISER/.test(t)) return "Urban Cruiser";
  if (/AYGO/.test(t)) return "Aygo X";
  for (const m of ["Corolla","Yaris","C-HR","RAV4","Hilux","Proace","Mirai","Highlander"]) if (t.includes(m.toUpperCase())) return m;
  return "";
}

export function leerPermiso(texto) {
  const g = (re) => { const m = texto.match(re); return m ? m[1].trim() : ""; };
  const matricula = g(/Matr[ií]cula:\s*([0-9]{4}\s?[A-Z]{3})/).replace(/\s/g, "");
  const bastidor = bastidorLimpio(g(/Bastidor:\s*([A-Z0-9]{16,17})/)) || buscarBastidor(texto);
  const titular = limpiar(g(/Titular:\s*([^\n]+)/));
  const modeloTxt = limpiar(g(/Modelo:\s*([^\n]+)/));
  const variante = limpiar(g(/Variante:\s*([^\n]+)/));
  const prop = limpiar(g(/Propulsi[oó]n:\s*([^\n]+)/)).toUpperCase();
  const co2 = parseFloat(g(/CO2:\s*([\d.,]+)/).replace(",", ".")) || null;
  const rent = g(/Renting:\s*([SN])/);
  let motor = "normal";
  if (/EL[EÉ]CTRIC/.test(prop)) motor = "electrico";
  else if (co2 !== null && co2 <= 60) motor = "enchufable";
  let modelo = modeloNormal(modeloTxt + " " + variante);
  if (motor === "electrico" && /XEKM/.test(variante)) modelo = "C-HR+";
  const rentingEmpresa = (titular.match(RENTING) || [""])[0].toUpperCase() || (rent === "S" ? "RENTING" : "");
  const sinCliente = /NIMO GORDILLO|HISPALJARAFE/i.test(titular);   // coche a nombre del concesionario (stock, demo…)
  return { matricula, bastidor, cliente: sinCliente ? "" : titular, sinCliente, modelo, motor, motorSeguro: true, renting: rentingEmpresa || null };
}

export function leerOR(paginas) {
  // Página buena: la primera con "BASTIDOR"
  let idx = paginas.findIndex(p => /BASTIDOR/i.test(p));
  if (idx < 0) idx = 0;
  // Escaneos: quita las rayas «|» del reconocimiento al principio de línea y normaliza «MARCA = MODELO»
  const t = paginas[idx].replace(/^[\s|¦!¡]+(?=\S)/gm, "").replace(/MARCA\s*[=—–]\s*MODELO/gi, "MARCA - MODELO").replace(/NOMBRE\s*[=—–]\s*APELLIDOS/gi, "NOMBRE - APELLIDOS");
  const or_num = (t.match(/TDN-?\s?\d{2}\s+(\d{4,6})/) || [])[1] || "";
  const bastidor = buscarBastidor(t) || buscarBastidor(paginas.join("\n"));
  // Cliente: "contacto de referencia" (OR de taller) o el primer cliente. La línea buena es "Nombre - Dirección, CP - Pueblo"
  let cliente = "";
  const ref = t.split(/contacto de referencia\)?/i)[1];
  const zona = (ref || t.split(/NOMBRE\s*-\s*APELLIDOS[^\n]*\n/i)[1] || t.split(/\nCLIENTE\s*\n/)[1] || "").split("\n").slice(0, 8);
  // Fuera cabeceras, correos, teléfonos y DNI (en los escaneos el reconocimiento a veces los mezcla)
  const malaLinea = l => /^(MATR|FECHA|NOMBRE|E-?MAIL|TEL[EÉ]FONO|DNI)/i.test(l.trim()) || /APELLIDOS|DIRECCI[OÓ]N\b|C[OÓ]DIGO POSTAL|@|\.(COM|ES|ORG|NET)\b|WWW\.|\+34|\b\d{8}[A-Z]\b/i.test(l);
  const lineaCli = zona.find(l => /\s[-–]\s.*\d{5}/.test(l) && !malaLinea(l)) || zona.find(l => l.trim().length > 3 && !malaLinea(l)) || "";
  cliente = lineaCli.trim().replace(/^(Sr[a]?\.?|D\.|Dña\.?|FA)\s+/i, "").split(/\s+[-–]\s+|\.-\s*/)[0].replace(/[\s.,;:|-]+$/, "").trim();
  if (!cliente) { const m = t.match(/^([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){1,4}?)\s+Toyota\b/m); if (m) cliente = m[1]; }   // hoja resumen
  const sinCliente = /HISPALJARAFE|NIMO GORDILLO/i.test(cliente);
  if (sinCliente) cliente = "";
  // Modelo y versión
  const zonaV = (t.split(/MARCA\s*-\s*MODELO\s*-\s*VERSI[OÓ]N[^\n]*\n/i)[1] || t.split(/VEH[IÍ]CULO\s*\n/i)[1] || "").split("\n").slice(0, 8);
  const lineaV = zonaV.find(l => /\b(MY|NG|MC)\d{2}\b/.test(l) && /Toyota|Hybrid|e-CVT|Suv|CV\b|Diesel|Plug|Electric|Pick/i.test(l)) || zonaV.find(l => /\bToyota\s+(?!Toyota\b)[A-Z]/.test(l));
  const mv = lineaV || (zonaV.length ? zonaV.slice(0, 3).join(" ") : "");
  const modeloTxt = ((mv.match(/Toyota|Hybrid|CVT|Suv|Diesel|Plug|Electric/i) ? mv : "") || (t.match(/Toyota\s+(?:Toyota\s+)?[A-Z][^\n]{0,120}(?:\n[^\n]{0,80})?/) || [""])[0]).replace(/\bRAV[A]\b/g, "RAV4");
  const modelo = modeloNormal(modeloTxt);
  let motor = "normal", motorSeguro = false;
  if (/PLUG-?IN|PHEV/i.test(modeloTxt)) { motor = "enchufable"; motorSeguro = true; }
  if (/ELECTRIC|EL[EÉ]CTRICO|BEV|BZ4X|C-HR\+/i.test(modeloTxt)) { motor = "electrico"; motorSeguro = true; }
  if (motor === "normal" && /HYBRID|H[IÍ]BRIDO|HEV|GASOLINA|DI[EÉ]SEL|D-4D/i.test(modeloTxt)) motorSeguro = true;
  // ---- Operaciones ----
  const L = t.split("\n").map(l => l.trim()).filter(Boolean);
  const esCab = l => (/N.{0,3}OPERACI[OÓ0]N/i.test(l) || /^\S{0,2}\s*OPERACI[OÓ0]N\b/i.test(l)) && !/DETALLES/i.test(l);
  const esMDO = l => /^M\s*[|l1I]?\s*MD[O0]\b/i.test(l) || /^MD[O0]\b/i.test(l) || /^M\s*[|l1I]?\s*Mano de obra/i.test(l);
  const esFinOp = l => /Total\s+Imponible\s+Opera/i.test(l);
  const esTotal = l => /Total\s+Imponible|^TOTAL\b|BASE IMPONIBLE/i.test(l);
  const limpiaTrozo = l => l.replace(/N.{0,3}OPERACI[OÓ0]N/i, " ").replace(/(^|\s+)UD[S5$]\b.*$/i, "").replace(/^\s*\d{1,2}\s+/, "")
    .replace(/^(ACCESORIO\s*\d+|PREENTREGA|MARCACAR|OPERACI[OÓ]N)\s+D\s+/i, "").replace(/^D\s+(?=\S)/, "").replace(/^[^A-Za-zÁÉÍÓÚÑ(]+/, "").trim();
  // 1) Por bloques: todo lo que hay entre el fin de una operación y su línea "M MDO" es el título (puede ocupar varias líneas, encima o debajo de "Nº OPERACIÓN")
  const bloques = []; let nCabeceras = 0;
  { const ini = L.findIndex(esCab); let cur = [], trasMDO = false, conNum = false;
    const cierra = () => { if (cur.length) bloques.push(cur.join(" ")); cur = []; conNum = false; };
    if (ini >= 0) for (const l of L.slice(ini)) {
      if (/^TOTAL$|^TOTAL\s+A\s+PAGAR|BASE IMPONIBLE/i.test(l)) break;
      if (esCab(l)) { nCabeceras++; trasMDO = false; if (conNum) cierra(); }
      if (esMDO(l)) { cierra(); trasMDO = true; continue; }
      if (trasMDO) { if (esFinOp(l)) trasMDO = false; continue; }
      if (esTotal(l)) continue;
      const numerada = /^[|\s]*\d{1,2}[|\s.]+[A-ZÁÉÍÓÚÑ]/.test(l.replace(/^.*?N.{0,3}OPERACI[OÓ0]N\s*/i, ""));
      if (numerada && conNum) cierra();                          // falta la línea "M MDO": empieza otra operación
      const tr = limpiaTrozo(l); if (tr && /[A-ZÁÉÍÓÚÑ]{2,}/.test(tr)) { cur.push(tr); if (numerada) conNum = true; }
    }
    cierra(); }
  // 2) Hoja resumen "DETALLES DE LA OPERACIÓN" (cuando solo llega esa página)
  const resumen = [];
  { const ini = L.findIndex(l => /DETALLES DE LA OPERACI/i.test(l));
    if (ini >= 0) for (const l of L.slice(ini + 1)) {
      if (/BASE IMPONIBLE|^TOTAL/i.test(l)) break;
      let s = l.replace(/\s*-?\d+[.,]\d{2}\s*€?\s*$/, "").replace(/^\S{1,2}\s+/, "").trim();
      const h = s.length / 2; if (s.length % 2 === 0 && s.slice(0, h) === s.slice(h)) s = s.slice(0, h);   // texto duplicado del PDF
      if (/[A-ZÁÉÍÓÚÑ]{3,}/.test(s) && !/^\d+$/.test(s)) resumen.push(s);
    } }
  // 3) Por patrones sueltos (último recurso)
  const sueltas = [];
  L.forEach(l => { const m = l.match(/^(\d{1,2})\s{1,}([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9 .,*()\/+\-]{3,}?)(\s{2,}|\s+UD[S5$]\.?|$)/); if (m && !/^\d+\s+(M|MDO)\b/.test(l)) sueltas.push(m[2].trim()); });
  const ops = (bloques.length ? bloques : resumen.length ? resumen : sueltas).map(o => o.replace(/\s{2,}/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/[,;\s]+$/, "").trim()).filter(Boolean);
  // Una operación puede traer varios accesorios: "PROTECTOR DE MALETERO/MARCACAR", "SILLA…, ALFOMBRILLAS…, CARGADOR"
  const partes = o => { const r = []; let n = 0, cur = ""; for (const ch of o) { if (ch === "(") n++; if (ch === ")") n--; if (n <= 0 && ch === ",") { r.push(cur); cur = ""; } else cur += ch; } r.push(cur); return r.flatMap(x => x.split(/(?<=[A-ZÁÉÍÓÚÑa-z]{4})\s*\/\s*(?=[A-ZÁÉÍÓÚÑa-z]{4})/)).map(x => x.trim()).filter(x => x.length > 2); };
  const nOps = ops.length;
  let comercial = "", tipo = "entrega", marcacar = false;
  const accesorios = [];
  const asesor = ((t.match(/ASESOR DE SERVICIO:?[^\n]*\n\s*([A-ZÁÉÍÓÚÑa-záéíóúñ]+\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]+)/i) || [])[1] || "").toLowerCase();
  const items = ops.flatMap(o => /PREENTREGA|PREPARACI[OÓ]N/i.test(o) ? [o] : partes(o));
  items.forEach(o => {
    const u = o.toUpperCase();
    if (/PREENTREGA|PREPARACI[OÓ]N/.test(u)) {
      comercial = comercial || detectarComercial(u);
      if (/MALAVER|TAXI/.test(u)) tipo = "taxi";
      else if (/RENTING/.test(u)) tipo = "renting";
      else if (/\bDEMO\b/.test(u)) tipo = "demo";
      else if (/\bEXPO/.test(u)) tipo = "expo";
      else if (/SUSTITUT/.test(u)) tipo = "sustitutivo";
      return;
    }
    if (/MARCACAR/.test(u)) { marcacar = true; return; }
    const lim = o.replace(/\b(UD[S5]\.?|PRECIO|DTO-?PROMO|MANO DE OBRA|MDO)\b.*$/i, "").replace(/\s*[|¦!¡]\s*/g, " ").replace(/^(ACCESORIO|ACC)\s*\d*\s*[:¡!|.\-]*\s*/i, "").replace(/^OPERACI[OÓ0]N\s+/i, "").replace(/\s{2,}/g, " ").trim();
    const mitad = lim.length / 2, lim2 = lim.length % 2 === 0 || true ? (lim.slice(0, Math.floor(mitad)).trim().toLowerCase() === lim.slice(Math.ceil(mitad)).trim().toLowerCase() ? lim.slice(0, Math.floor(mitad)).trim() : lim) : lim;
    if ((asesor && lim2.toLowerCase().startsWith(asesor)) || /\btotal\b|registro (especial|mercantil)|inscrita|inscripci[oó]n|\bhoja\s+se\b|\bfolio\b|C\.?I\.?F\b|imponible/i.test(lim2) || (lim2.match(/[A-Za-zÁÉÍÓÚÑáéíóúñ]/g) || []).length < 5 || !/[A-Za-zÁÉÍÓÚÑáéíóúñ]{4,}/.test(lim2)) return;
    o = lim2;
    const a = o.charAt(0) + o.slice(1).toLowerCase();
    if (!accesorios.some(x => x.toLowerCase() === a.toLowerCase())) accesorios.push(a);
  });
  if (/MALAVER/i.test(t)) tipo = "taxi";
  if (!comercial) comercial = detectarComercial(t.toUpperCase());
  const bola = accesorios.some(a => /BOLA|ENGANCHE|REMOLQUE/i.test(a));
  const telefono = leerTelefono(paginas.join("\n"));
  const renting = (t.match(RENTING) || [""])[0].toUpperCase() || null;
  const r = { pagina: idx, nOps, nCabeceras, sinCliente, or_num, bastidor, cliente, modelo, motor, motorSeguro, modeloTxt: modeloTxt.replace(/\s+/g, " ").trim().slice(0, 120), comercial, tipo, accesorios, marcacar, bola, telefono, renting };
  r.verificacion = verificarOR(paginas, r);
  return r;
}

function detectarComercial(u) {
  const pares = [["NEYRA","VARU"],["VARU","VARU"],["PAYAN","PAYAN"],["PAYÁN","PAYAN"],["LERMA","JUAN"],["JUAN","JUAN"],["FRAN","FRAN"],["CUDER","FRAN"],["PEPA","PEPA"],["JAIME","JAIME"],["MAZ","JAIME"],["MARMOL","MARMOL"],["MÁRMOL","MARMOL"],["GUILLEN","CARLOS"],["CARLOS","CARLOS"],["PABLO","PABLO"],["RIVERA","PABLO"],["GEMA","GEMA"],["ESPERANZA","ESPERANZA"],["MALAVER","MALAVER"],["MIGUEL","MIGUEL"]];
  for (const [k, v] of pares) if (new RegExp("\\b" + k).test(u)) return v;
  return "";
}

// Para unir PDF y convertir fotos en PDF (homologaciones)
export const pdfLib = () => cargarScript(PDFLIB, "PDFLib");

// Páginas en blanco de un PDF (se pinta cada página en pequeño y se mira si casi todo es blanco)
export async function paginasEnBlanco(bytes) {
  const lib = await cargarPdfjs(), doc = await lib.getDocument({ data: bytes.slice(0) }).promise, blancas = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n), vp0 = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: 120 / vp0.width });
    const c = document.createElement("canvas"); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: ctx, viewport: vp }).promise;
    const d = ctx.getImageData(0, 0, c.width, c.height).data; let tinta = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 600) tinta++;
    if (tinta / (c.width * c.height) < 0.003) blancas.push(n - 1);
  }
  return blancas;
}

// Cierre económico de taxi (Informe de la venta V.N.): cliente, modelo, bastidor y fecha
export function leerCierre(texto) {
  const lin = texto.split("\n").map(l => l.trim()), g = re => ((texto.match(re) || [])[1] || "").trim();
  const cliente = g(/CLIENTE\s+(.+?)\s{2,}C\.P\./).replace(/\s+/g, " ").toUpperCase();
  const f = g(/FECHA\s+(\d{2})-(\d{2})-(\d{2})/) && texto.match(/FECHA\s+(\d{2})-(\d{2})-(\d{2})/);
  const fecha = f ? `20${f[3]}-${f[2]}-${f[1]}` : "";
  const iM = lin.findIndex(l => /^MODELO\b/.test(l) && /BASTIDOR/.test(l)), lm = iM >= 0 ? lin[iM + 1] || "" : "";
  const modeloTxt = lm.replace(/\b[A-HJ-NPR-Z0-9]{17}\b/, "").trim();
  const vin = (lm.match(/\b([A-HJ-NPR-Z0-9]{17})\b/) || [])[1] || (texto.split(/ORDEN TALLER/)[0].match(/\b([A-HJ-NPR-Z0-9]{17})\b/) || [])[1] || "";
  const u = modeloTxt.toUpperCase();
  const modelo = /BZ4X/.test(u) ? "bZ4X" : /COROLLA\s+(SD|SEDAN)/.test(u) ? "Corolla Sedan" : /COROLLA\s+(TS|TOURING)/.test(u) ? "Corolla Touring Sports" : /COROLLA\s+CROSS/.test(u) ? "Corolla Cross"
    : /C-?HR\+/.test(u) ? "C-HR+" : /C-?HR/.test(u) ? "C-HR" : /YARIS\s+CROSS/.test(u) ? "Yaris Cross" : /YARIS/.test(u) ? "Yaris" : /PROACE\s+CITY/.test(u) ? "Proace City" : /PROACE/.test(u) ? "Proace" : /RAV/.test(u) ? "RAV4" : /COROLLA/.test(u) ? "Corolla" : modeloTxt.split(" - ")[0];
  const motor = /BZ4X|KWH|ELECTRIC|BEV/.test(u) ? "electrico" : /PLUG|PHEV/.test(u) ? "enchufable" : "normal";
  return { cliente, fecha, modelo, modeloTxt, bastidor: vin, motor };
}

// Primera página de un PDF pintada en un canvas (para sacar la firma y el sello de un escaneo)
export async function pdfACanvas(buffer, escala = 3) {
  const lib = await cargarPdfjs(), doc = await lib.getDocument({ data: new Uint8Array(buffer).slice(0) }).promise, p = await doc.getPage(1), vp = p.getViewport({ scale: escala });
  const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: x, viewport: vp }).promise; return c;
}

// Nº de OR de cada página (para separar un escaneo con varias OR dentro). Lee solo la cabecera de cada página.
export async function numerosPorPagina(buffer, progreso = () => {}) {
  const lib = await cargarPdfjs(), doc = await lib.getDocument({ data: new Uint8Array(buffer).slice(0) }).promise;
  if (doc.numPages < 2) return null;
  const num = t => ((t.replace(/[Oo]/g, "0").match(/TDN-?\s?\d{2}[^0-9\n]{0,4}(\d{4,6})/) || [])[1] || "");
  const out = []; let w = null;
  for (let n = 1; n <= doc.numPages; n++) {
    progreso(`Buscando las OR del escaneo: página ${n} de ${doc.numPages}`);
    const p = await doc.getPage(n), tc = await p.getTextContent(), txt = lineasDePagina(tc.items).join("\n");
    if (txt.replace(/\s/g, "").length > 80) { out.push(num(txt)); continue; }
    const vp = p.getViewport({ scale: 2.2 }), c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: ctx, viewport: vp }).promise;
    const cab = document.createElement("canvas"); cab.width = c.width; cab.height = Math.round(c.height * 0.3); cab.getContext("2d").drawImage(c, 0, 0);
    w = w || await trabajadorOCR(); out.push(num((await w.recognize(cab)).data.text));
  }
  return out;
}

// Teléfono del cliente. Primero el que va justo después de la etiqueta TELÉFONO; nunca fechas, importes, nº de OR, DNI ni el del concesionario.
const TEL_CASA = ["955440423", "955982215"];
function limpiaTel(t) {
  let x = t; for (let i = 0; i < 3; i++) x = x.replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, "0");
  return x.replace(/\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-](19|20)\d{2}\b/g, " ")      // fechas con año completo (24.12.2026)
    .replace(/TDN-?\s?\d{2}\s?\d{3,6}/gi, " ")                         // nº de OR / presupuesto
    .replace(/\d+,\d{2}\s*€?|\d+\.\d{2}\s*€/g, " ")                    // importes (0,76 € · 38.00 €)
    .replace(/\b\d{8}[A-Z]\b|\b[A-Z]\d{7}[A-Z0-9]\b/g, " ")             // DNI / CIF
    .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/g, " ");                          // bastidor
}
const RE_TEL = /(?:\+\s?3\s?4|\b0{0,2}34)?[\s.\-]*([6-9](?:[\s.\-]?\d){8})(?!\d)/;
export function telefonosOR(t) {
  const x = limpiaTel(t), out = [];
  const add = (m, como) => { if (!m) return; const n = m[1].replace(/\D/g, ""); if (n.length === 9 && !TEL_CASA.includes(n)) out.push({ n, como }); };
  for (const m of x.matchAll(/TEL[EÉ]FONO\b[^\n\d+]{0,25}\n?([^\n]{0,40})/gi)) add(m[1].match(RE_TEL), "etiqueta");      // TELÉFONO ↵ 6XX XXX XXX
  for (const m of x.matchAll(/\+\s?3\s?4[\s.\-]*([6-9](?:[\s.\-]?\d){8})(?!\d)/g)) add(m, "prefijo");                  // +34 …
  for (const m of x.matchAll(/^[\s|]*(?:\+?34[\s.\-]*)?([6-9](?:[\s.\-]?\d){8})[\s|]*$/gm)) add(m, "línea");           // una línea con solo el número
  return out;
}
export function leerTelefono(t) { const L = telefonosOR(t); return (L.find(x => x.como === "etiqueta") || L.find(x => x.como === "prefijo") || L.find(x => x.como === "línea") || {}).n || ""; }

// Comprobación cruzada de una OR: cada dato debe aparecer de forma coherente en el documento.
// ok = confirmado · duda = leído pero sin confirmar · falta = no leído
export function verificarOR(paginas, r) {
  const t = paginas.join("\n"), v = {}, sinAcento = x => (x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const tels = telefonosOR(t), distintos = [...new Set(tels.map(x => x.n))];
  if (!r.telefono) v.telefono = { n: "falta", txt: "No viene teléfono en la OR" };
  else if (distintos.length > 1) v.telefono = { n: "duda", txt: `Hay varios teléfonos en la OR (${distintos.join(", ")}): comprueba cuál es` };
  else if (tels.filter(x => x.n === r.telefono).length >= 2 || tels.some(x => x.n === r.telefono && x.como === "etiqueta")) v.telefono = { n: "ok" };
  else v.telefono = { n: "duda", txt: "Teléfono leído fuera de su casilla: compruébalo" };
  const nums = [...new Set([...t.matchAll(/TDN-?\s?\d{2}\s?(\d{5})/g)].map(m => m[1]))];
  v.or = !r.or_num ? { n: "falta", txt: "Sin nº de OR" } : nums.length > 1 ? { n: "duda", txt: `Salen varios nº de OR: ${nums.join(", ")}` } : nums.length === 1 && nums[0] === r.or_num ? { n: "ok" } : { n: "duda", txt: "Nº de OR sin confirmar" };
  if (r.sinCliente) v.cliente = { n: "ok" };
  else if (!r.cliente) v.cliente = { n: "falta", txt: "Sin nombre de cliente" };
  else {   // en la OR completa el nombre sale también en «PRESUPUESTO TDN-… para Nombre» y en la firma; si no están esas páginas, no se puede cruzar
    const c = sinAcento(r.cliente), veces = sinAcento(t).split(c).length - 1, cruzable = /TDN-?\s?\d{2}\s?\d{5}\s+para\s+/i.test(t);
    v.cliente = !cruzable || veces >= 2 ? { n: "ok" } : { n: "duda", txt: "El nombre no coincide en todas las páginas: compruébalo" }; }
  if (!r.bastidor) v.bastidor = { n: "falta", txt: "Sin bastidor" };
  else if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(r.bastidor)) v.bastidor = { n: "duda", txt: "El bastidor no tiene el formato correcto" };
  else v.bastidor = t.replace(/\s/g, "").includes(r.bastidor) ? { n: "ok" } : { n: "duda", txt: "Bastidor leído por reconocimiento de imagen: compruébalo" };
  v.modelo = r.modelo ? { n: "ok" } : { n: "falta", txt: "Sin modelo" };
  return v;
}

// Solo el texto de cada página (sin reconocimiento de imagen). Para volver a comprobar OR digitales ya subidas.
export async function textoPaginas(buffer) {
  const lib = await cargarPdfjs(), doc = await lib.getDocument({ data: new Uint8Array(buffer).slice(0) }).promise, out = [];
  for (let n = 1; n <= doc.numPages; n++) { const p = await doc.getPage(n); out.push(lineasDePagina((await p.getTextContent()).items).join("\n")); }
  return out;
}
