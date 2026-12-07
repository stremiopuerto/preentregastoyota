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
  // Sin texto (impreso como imagen): reconocer el texto de la primera página
  progreso("Leyendo la imagen del documento…");
  const T = await cargarScript(TESS, "Tesseract");
  const p = await doc.getPage(1);
  const vp = p.getViewport({ scale: 3 });
  const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
  await p.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
  const r = await T.recognize(c, "spa");
  return { paginas: [r.data.text], ocr: true, buffer };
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
  const doc = await lib.getDocument(url).promise;
  cont.innerHTML = "";
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n);
    const ancho = Math.min(cont.clientWidth || 800, 1100);
    const vp0 = p.getViewport({ scale: 1 });
    const vp = p.getViewport({ scale: (ancho / vp0.width) * (window.devicePixelRatio || 1) });
    const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
    c.style.width = "100%"; c.oncontextmenu = e => e.preventDefault();
    cont.appendChild(c);
    await p.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
  }
}

// ---------- Reconocer qué es cada documento ----------
export function tipoDocumento(texto) {
  const t = texto.toUpperCase();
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
  if (tras) { for (let n = 17; n >= 16; n--) { const b = bastidorLimpio(tras[1].replace(/\s/g, "").slice(0, n)); if (b) return b; } }
  const m = u.match(new RegExp("\\b((?:" + FABRICAS + ")[A-Z0-9]{13,14})\\b"));
  if (m) return bastidorLimpio(m[1]);
  const v = u.match(VIN); return v ? v[1] : "";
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
  return { matricula, bastidor, cliente: titular, modelo, motor, motorSeguro: true, renting: rentingEmpresa || null };
}

export function leerOR(paginas) {
  // Página buena: la primera con "BASTIDOR"
  let idx = paginas.findIndex(p => /BASTIDOR/i.test(p));
  if (idx < 0) idx = 0;
  const t = paginas[idx];
  const or_num = (t.match(/TDN-?\s?\d{2}\s+(\d{4,6})/) || [])[1] || "";
  const bastidor = buscarBastidor(t) || buscarBastidor(paginas.join("\n"));
  // Cliente: "contacto de referencia" (OR de taller) o el primer cliente
  let cliente = "";
  const ref = t.split(/contacto de referencia\)?/i)[1];
  const bloque = ref || t.split(/NOMBRE\s*-\s*APELLIDOS[^\n]*\n/i)[1] || "";
  const linea = (ref ? ref.split(/NOMBRE\s*-\s*APELLIDOS[^\n]*\n/i)[1] || ref : bloque).split("\n").find(l => l.trim());
  if (linea) cliente = linea.trim().replace(/^Sr[a]?\.?\s+/i, "").split(/\s+-\s+/)[0].trim();
  // Modelo y versión
  const mv = (t.split(/MARCA\s*-\s*MODELO\s*-\s*VERSI[OÓ]N[^\n]*\n/i)[1] || "").split("\n").slice(0, 3).join(" ");
  const modeloTxt = mv || (t.match(/Toyota[^\n]{0,120}/i) || [""])[0];
  const modelo = modeloNormal(modeloTxt);
  let motor = "normal", motorSeguro = false;
  if (/PLUG-?IN|PHEV/i.test(modeloTxt)) { motor = "enchufable"; motorSeguro = true; }
  if (/ELECTRIC|EL[EÉ]CTRICO|BEV|BZ4X|C-HR\+/i.test(modeloTxt)) { motor = "electrico"; motorSeguro = true; }
  if (motor === "normal" && /HYBRID|H[IÍ]BRIDO|HEV|GASOLINA|DI[EÉ]SEL|D-4D/i.test(modeloTxt)) motorSeguro = true;
  // Operaciones
  const ops = [];
  const L = t.split("\n").map(l => l.trim()).filter(Boolean);
  L.forEach((l, i) => {
    let m = l.match(/^(\d{1,2})\s{1,}([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9 .,*()\/+\-]{3,}?)(\s{2,}|\s+UDS\.|$)/);
    if (m && !/^\d+\s+(M|MDO)\b/.test(l)) ops.push(m[2].trim());
    m = l.match(/^D\s+(.{4,})$/);            // formato orden de reparación
    if (m) { const prev = L[i - 1] && !/OPERACI|Total|Mano de obra/i.test(L[i - 1]) && /^[A-ZÁÉÍÓÚÑ0-9 ,()\-]+$/.test(L[i - 1]) ? L[i - 1] + " " : ""; ops.push((prev + m[1]).trim()); }
  });
  const limpias = [...new Set(ops.map(o => o.replace(/\s+(UDS|PRECIO|DTO).*$/i, "").trim()))].filter(o => !/^(PREENTREGA VN\. NO COGER|TOTAL|BASE IMPONIBLE)/i.test(o));
  let comercial = "", tipo = "entrega", marcacar = false;
  const accesorios = [];
  limpias.forEach(o => {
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
    accesorios.push(o.charAt(0) + o.slice(1).toLowerCase());
  });
  if (/MALAVER/i.test(t)) tipo = "taxi";
  if (!comercial) comercial = detectarComercial(t.toUpperCase());
  const bola = accesorios.some(a => /BOLA|ENGANCHE|REMOLQUE/i.test(a));
  const telefono = ((t.match(/\+?34\s?([6-9](?:\s?\d){8})/) || [])[1] || "").replace(/\s/g, "");
  const renting = (t.match(RENTING) || [""])[0].toUpperCase() || null;
  return { pagina: idx, or_num, bastidor, cliente, modelo, motor, motorSeguro, modeloTxt: modeloTxt.replace(/\s+/g, " ").trim().slice(0, 120), comercial, tipo, accesorios, marcacar, bola, telefono, renting };
}

function detectarComercial(u) {
  const pares = [["NEYRA","VARU"],["VARU","VARU"],["PAYAN","PAYAN"],["PAYÁN","PAYAN"],["LERMA","JUAN"],["JUAN","JUAN"],["FRAN","FRAN"],["CUDER","FRAN"],["PEPA","PEPA"],["JAIME","JAIME"],["MAZ","JAIME"],["MARMOL","MARMOL"],["MÁRMOL","MARMOL"],["GUILLEN","CARLOS"],["CARLOS","CARLOS"],["PABLO","PABLO"],["RIVERA","PABLO"],["GEMA","GEMA"],["ESPERANZA","ESPERANZA"],["MALAVER","MALAVER"],["MIGUEL","MIGUEL"]];
  for (const [k, v] of pares) if (new RegExp("\\b" + k).test(u)) return v;
  return "";
}
