import { FESTIVOS } from "./config.js";
const WD = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
export const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export const deISO = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const hoy = () => iso(new Date());
export const corta = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(2, 4) : "";
export const diaSemana = s => WD[deISO(s).getDay()];
export const laborable = s => { const g = deISO(s).getDay(); return g > 0 && g < 6 && !FESTIVOS.includes(s); };
export const sumar = (s, n) => { const d = deISO(s); d.setDate(d.getDate() + n); return iso(d); };
export function siguientesLaborables(desde, n) { const L = []; let s = desde; while (L.length < n) { if (laborable(s)) L.push(s); s = sumar(s, 1); } return L; }
export function laborableAnterior(s) { let x = sumar(s, -1); while (!laborable(x)) x = sumar(x, -1); return x; }
export function laborableSiguiente(s) { let x = sumar(s, 1); while (!laborable(x)) x = sumar(x, 1); return x; }
export function semanaDe(s) { const d = deISO(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const L = []; for (let i = 0; i < 5; i++) { const x = new Date(d); x.setDate(d.getDate() + i); L.push(iso(x)); } return L; }
export const horaAhora = () => { const d = new Date(); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + "h"; };
export const horaDe = ts => { if (!ts) return ""; const d = new Date(ts); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + "h"; };
export const fechaHoraDe = ts => { if (!ts) return ""; const d = new Date(ts); return corta(iso(d)) + " " + horaDe(ts); };
