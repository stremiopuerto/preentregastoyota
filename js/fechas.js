import { FESTIVOS, FECHA_PRUEBA } from "./config.js";
const WD = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
export const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export const deISO = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const hoyReal = () => iso(new Date());
// Simulación: la web y la app trabajan con coches de prueba y creen que hoy es otro día.
// Se entra con la dirección ?sim=AAAA-MM-DD (o desde Ajustes) y se sale con ?sim=no. Queda guardado en ese aparato.
const SIM = (() => { try {
  const u = new URLSearchParams(location.search), v = u.get("sim");
  if (v !== null) { if (/^\d{4}-\d{2}-\d{2}$/.test(v)) localStorage.setItem("preentregas-sim", v); else localStorage.removeItem("preentregas-sim");
    u.delete("sim"); history.replaceState(null, "", location.pathname + (u.toString() ? "?" + u : "") + location.hash); }
  return localStorage.getItem("preentregas-sim");
} catch (e) { return null; } })();
export const enSim = () => !!SIM;
export const fechaSim = () => SIM;
export const entrarSim = d => { try { localStorage.setItem("preentregas-sim", d); } catch (e) {} location.reload(); };
export const salirSim = () => { try { localStorage.removeItem("preentregas-sim"); } catch (e) {} location.reload(); };
export const hoy = () => SIM || FECHA_PRUEBA || hoyReal();
// Momento actual; en simulación, el día simulado con la hora de verdad (así lo enviado sale en ese día)
export const ahoraISO = () => SIM ? new Date(`${SIM}T${new Date().toTimeString().slice(0, 8)}`).toISOString() : new Date().toISOString();
export const enPrueba = () => !SIM && !!FECHA_PRUEBA && FECHA_PRUEBA !== hoyReal();
export const corta = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(2, 4) : "";
export const diaSemana = s => WD[deISO(s).getDay()];
export const sumar = (s, n) => { const d = deISO(s); d.setDate(d.getDate() + n); return iso(d); };

// ---- Festivos ----
function pascua(y) { // domingo de Pascua (algoritmo de Gauss/Meeus)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1; return iso(new Date(y, mes - 1, dia));
}
const _cache = {};
export function oficiales(y) {
  if (_cache[y]) return _cache[y];
  const p = pascua(y), o = {};
  [["01-01", "Año Nuevo"], ["01-06", "Reyes"], ["02-28", "Día de Andalucía"], ["05-01", "Día del Trabajo"], ["08-15", "Asunción"], ["10-12", "Fiesta Nacional"], ["11-01", "Todos los Santos"], ["12-06", "Constitución"], ["12-08", "Inmaculada"], ["12-25", "Navidad"]].forEach(([md, n]) => o[y + "-" + md] = n);
  o[sumar(p, -3)] = "Jueves Santo"; o[sumar(p, -2)] = "Viernes Santo";
  return _cache[y] = o;
}
let MARCADOS = {};                        // { "2026-12-24": "tarde" | "mañana" | "completo" | "laborable" }
export const ponerFestivos = o => { MARCADOS = o || {}; };
export function festivo(s) {               // null | "completo" | "mañana" | "tarde"
  if (MARCADOS[s]) return MARCADOS[s] === "laborable" ? null : MARCADOS[s];
  if (FESTIVOS.includes(s) || oficiales(+s.slice(0, 4))[s]) return "completo";
  return null;
}
export const nombreFestivo = s => oficiales(+s.slice(0, 4))[s] || (MARCADOS[s] && MARCADOS[s] !== "laborable" ? "Marcado por Miguel" : FESTIVOS.includes(s) ? "Festivo trasladado" : "");
export const finde = s => { const g = deISO(s).getDay(); return g === 0 || g === 6; };
export const laborable = s => !finde(s) && festivo(s) !== "completo";

export function siguientesLaborables(desde, n) { const L = []; let s = desde; while (L.length < n) { if (laborable(s)) L.push(s); s = sumar(s, 1); } return L; }
export function laborableAnterior(s) { let x = sumar(s, -1); while (!laborable(x)) x = sumar(x, -1); return x; }
export function laborableSiguiente(s) { let x = sumar(s, 1); while (!laborable(x)) x = sumar(x, 1); return x; }
export function semanaDe(s) { const d = deISO(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const L = []; for (let i = 0; i < 5; i++) { const x = new Date(d); x.setDate(d.getDate() + i); L.push(iso(x)); } return L; }
export const horaAhora = () => { const d = new Date(); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + "h"; };
export const horaDe = ts => { if (!ts) return ""; const d = new Date(ts); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + "h"; };
export const fechaHoraDe = ts => { if (!ts) return ""; const d = new Date(ts); return corta(iso(d)) + " " + horaDe(ts); };
// Lavadero trabajando ahora mismo (L–V 07:00–15:00, día laborable)
export const lavaderoAbierto = () => { const d = new Date(), h = d.getHours() + d.getMinutes() / 60; return laborable(hoy()) && h >= 7 && h < 15; };
