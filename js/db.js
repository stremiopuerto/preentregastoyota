// Capa de datos: todo lo que habla con Supabase pasa por aquí
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPA_URL, SUPA_KEY } from "./config.js";

import { enSim } from "./fechas.js";
const SIM = enSim();                                   // en simulación solo se ven y se crean coches de prueba
export const sb = createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: true, storageKey: "preentregas-sesion" } });
// ¿Existe ya la columna «sim»? (hasta que se ejecute 09_simulacion.sql la web funciona igual que antes, sin simulación)
const HAY_SIM = await Promise.resolve(sb.from("coches").select("sim").limit(1)).then(r => !(r.error && r.error.code === "42703")).catch(() => true);
const SIMF = HAY_SIM ? { sim: SIM } : {};
export const haySim = () => HAY_SIM;

const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

// ---------- Sesión ----------
export async function entrar(email, password) {
  ok(await sb.auth.signInWithPassword({ email, password }));
  try { localStorage.setItem("preentregas-dia", hoyISO()); } catch (e) {}
}
export async function salir() { await sb.auth.signOut(); }
export async function sesion() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return null;
  let dia = null; try { dia = localStorage.getItem("preentregas-dia"); } catch (e) {}
  if (dia && dia !== hoyISO()) { await salir(); return null; }   // la sesión dura solo el día
  return data.session;
}
// Al volver a la app (móvil bloqueado, pestaña en segundo plano): renueva la sesión si hace falta. false = hay que volver a entrar
export async function refrescar() {
  const { data } = await sb.auth.getSession(); const ses = data.session;
  if (!ses) return false;
  let dia = null; try { dia = localStorage.getItem("preentregas-dia"); } catch (e) {}
  if (dia && dia !== hoyISO()) { await salir(); return false; }
  if (ses.expires_at && ses.expires_at * 1000 - Date.now() < 5 * 60 * 1000) {
    const { error } = await sb.auth.refreshSession();
    if (error) { if (/fetch|network/i.test(error.message)) return true; await salir(); return false; }
  }
  return true;
}
export async function miPerfil(uid) { return ok(await sb.from("perfiles").select("*").eq("id", uid).maybeSingle()); }
export async function perfiles() { return ok(await sb.from("perfiles").select("*")); }
export async function apuntarJornada() {
  if (SIM) return;                                    // en simulación no se apunta la jornada de verdad
  const { error } = await sb.from("jornadas").insert({});
  if (error && !/duplicate|unique/i.test(error.message)) throw new Error(error.message);
}
export async function jornadas(dia) { return ok(await sb.from("jornadas").select("*").eq("dia", dia)); }

// ---------- Coches ----------
export async function cochesPrepDia(dia) { return ok(await sb.from("coches").select("*").match(SIMF).eq("prep_dia", dia)); }
export async function cochesArrastrados(dia) {
  return ok(await sb.from("coches").select("*").match(SIMF).lt("prep_dia", dia).is("fin_at", null));
}
export async function cochesEntrega(desde, hasta) {
  return ok(await sb.from("coches").select("*").match(SIMF).gte("entrega_fecha", desde).lte("entrega_fecha", hasta));
}
export async function cochesPorCitar() {
  return ok(await sb.from("coches").select("*").match(SIMF).is("entrega_fecha", null));
}
export async function cochesBola() { return ok(await sb.from("coches").select("*").match(SIMF).eq("bola_homologar", true)); }
export async function cochesTaxi() { return ok(await sb.from("coches").select("*").match(SIMF).eq("tipo", "taxi")); }
export async function cochesTerminadosDesde(desde) {
  return ok(await sb.from("coches").select("*").match(SIMF).gte("prep_dia", desde).not("fin_at", "is", null));
}
export async function cochePorChasis(chasis6) { return ok(await sb.from("coches").select("*").match(SIMF).eq("chasis6", chasis6)); }
export async function cochePorOR(or) { return ok(await sb.from("coches").select("*").match(SIMF).eq("or_num", or)); }
export async function cochesIds(ids) { if (!ids.length) return []; return ok(await sb.from("coches").select("*").match(SIMF).in("id", ids)); }
export async function buscarNombre(palabra) { return ok(await sb.from("coches").select("*").match(SIMF).ilike("cliente", `%${palabra}%`).limit(30)); }
export async function cochesNombres() { return ok(await sb.from("coches").select("id, cliente, manual").match(SIMF)); }
export async function coche(id) { return ok(await sb.from("coches").select("*").match(SIMF).eq("id", id).maybeSingle()); }
export async function buscar(q) {
  const t = `%${q}%`;
  const [a, b, c, d] = await Promise.all([
    sb.from("coches").select("*").match(SIMF).ilike("cliente", t).limit(15),
    sb.from("coches").select("*").match(SIMF).ilike("bastidor", t).limit(15),
    sb.from("coches").select("*").match(SIMF).ilike("matricula", t).limit(15),
    sb.from("coches").select("*").match(SIMF).ilike("or_num", t).limit(15)
  ]);
  const m = new Map();
  [a, b, c, d].forEach(r => (r.data || []).forEach(x => m.set(x.id, x)));
  return [...m.values()];
}
export async function crearCoche(obj) { return ok(await sb.from("coches").insert({ ...obj, ...SIMF }).select().single()); }
export async function cambiarCoche(id, patch) { return ok(await sb.from("coches").update(patch).eq("id", id).match(SIMF).select().single()); }
export async function borrarCoche(id) { ok(await sb.from("coches").delete().eq("id", id).match(SIMF)); }
export async function terminar(id) { ok(await sb.rpc("terminar_coche", { p_coche: id })); }

// ---------- Tareas ----------
export async function tareas(ids) {
  if (!ids.length) return [];
  return ok(await sb.from("tareas").select("*").in("coche_id", ids));
}
export async function marcar(coche_id, tarea, estado = "hecho") { ok(await sb.from("tareas").insert({ coche_id, tarea, estado })); }
export async function desmarcar(coche_id, tarea) { ok(await sb.from("tareas").delete().eq("coche_id", coche_id).eq("tarea", tarea)); }

// ---------- Seguros ----------
export async function seguros(ids) {
  if (!ids.length) return [];
  return ok(await sb.from("seguros").select("*").in("coche_id", ids));
}
export async function ponerSeguro(coche_id, valor) {
  ok(await sb.from("seguros").upsert({ coche_id, valor, at: new Date().toISOString() }));
}

// ---------- Pendientes ----------
export async function pendientes() { return ok(await sb.from("pendientes").select(HAY_SIM ? "*, coches!inner(sim)" : "*").match(HAY_SIM ? { "coches.sim": SIM } : {}).order("creado_at", { ascending: false }).limit(200)); }
export async function pendienteNotas() { return ok(await sb.from("pendiente_notas").select("*").order("at")); }
export async function crearPendiente(coche_id, tipo, texto, foto = null) {
  ok(await sb.from("pendientes").insert({ coche_id, tipo, texto, foto }));
}
export async function cerrarPendiente(id, cerrado, uid) {
  ok(await sb.from("pendientes").update({ cerrado, cerrado_por: uid, cerrado_at: new Date().toISOString() }).eq("id", id));
}
export async function cambios(cocheId, limite = 300) {
  if (SIM) return [];                                 // los coches de prueba no dejan registro de cambios
  let q = sb.from("cambios").select("*").order("at", { ascending: false }).limit(limite); if (cocheId) q = q.eq("coche_id", cocheId); return ok(await q);
}
export async function reabrirPendiente(id) { ok(await sb.from("pendientes").update({ cerrado: null, cerrado_por: null, cerrado_at: null }).eq("id", id)); }
export async function notaPendiente(pendiente_id, texto) { ok(await sb.from("pendiente_notas").insert({ pendiente_id, texto })); }

// ---------- Ajustes ----------
export async function ajustes() {
  const rows = ok(await sb.from("ajustes").select("*"));
  return Object.fromEntries(rows.map(r => [r.clave, r.valor]));
}
export async function guardarAjuste(clave, valor) { ok(await sb.from("ajustes").upsert({ clave, valor })); }

// ---------- Archivos ----------
export async function subirDoc(path, blob, contentType = "application/pdf") {
  ok(await sb.storage.from("documentos").upload(path, blob, { upsert: true, contentType }));
}
export async function urlDoc(path) { return ok(await sb.storage.from("documentos").createSignedUrl(path, 300)).signedUrl; }
export async function borrarDocs(paths) { if (paths.length) ok(await sb.storage.from("documentos").remove(paths)); }
export async function subirFoto(path, blob) {
  ok(await sb.storage.from("fotos").upload(path, blob, { upsert: true, contentType: "image/jpeg" }));
}
export async function urlFoto(path) { return ok(await sb.storage.from("fotos").createSignedUrl(path, 300)).signedUrl; }

// ---------- Tiempo real ----------
export function escuchar(cb) {
  return sb.channel("cambios")
    .on("postgres_changes", { event: "*", schema: "public", table: "tareas" }, cb)
    .on("postgres_changes", { event: "*", schema: "public", table: "coches" }, cb)
    .on("postgres_changes", { event: "*", schema: "public", table: "pendientes" }, cb)
    .subscribe();
}

// ---------- Fechas ----------
export function hoyISO() {
  const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
