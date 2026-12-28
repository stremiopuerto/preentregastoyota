import * as db from "./db.js";
import { NOMBRES_PILA, EMPRESA, apellidosPrimero, nombrePila, ordenNombre, USUARIOS, pinAPass, COMERCIALES, MODELOS, SLOTS, HORAS, SEGUROS, RENTING, CHECKLIST, REPASO, TXT_RECORDATORIO, TXT_ENCUESTA, TIPOS, DUDOSOS, FESTIVOS, VEHICULOS_HOMO, BOLAS, CERT_TALLER } from "./config.js";
import * as F from "./fechas.js";
import { leerPDF, soloPagina, pintarPDF, tipoDocumento, leerOR, leerPermiso, leerCierre, buscarBastidor, leerTelefono, trabajadorOCR, pdfLib, paginasEnBlanco, pdfACanvas, numerosPorPagina, textoPaginas } from "./lector.js";

const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = s => (s || "").toLowerCase().replace(/(^|\s)\S/g, x => x.toUpperCase());

// ---------------- Estado ----------------
const S = { perfil: null, gente: {}, mode: "login", view: "prep", wview: "plan", cur: null, day: F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy()), pday: F.hoy(), pview: "dia", ajustes: {}, cache: {} };
window.S = S;
const verHoras = () => S.perfil?.rol !== "prep";               // los chicos no ven horas de nadie
const hora = ts => verHoras() ? F.horaDe(ts) : "";
const fechaHora = ts => verHoras() ? F.fechaHoraDe(ts) : "";
const P = id => S.gente[id] || { nombre: "—", iniciales: "?" };
const esAdmin = () => S.perfil?.rol === "admin";
const puedeMarcar = () => ["admin", "prep"].includes(S.perfil?.rol);

// ---------------- Utilidades de interfaz ----------------
function toast(t) { const e = $("#toast"); e.textContent = t; e.style.display = "block"; clearTimeout(toast._t); toast._t = setTimeout(() => e.style.display = "none", 2800); }
function modal(html, big) { $("#sheet").className = "sheet" + (big ? " big" : ""); $("#sheet").innerHTML = html; $("#modal").classList.add("on"); document.documentElement.classList.add("bloq"); }
function cerrar() { $("#modal").classList.remove("on"); document.documentElement.classList.remove("bloq"); }
// En la app (móvil de los chicos): sin zoom y sin seleccionar texto. El zoom solo se permite en el visor de OR y permiso.
function ponerZoom(permitir) {
  const m = document.querySelector('meta[name="viewport"]'); if (!m) return;
  m.content = permitir ? "width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes" : "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no";
}
function modoApp() { const app = S.mode === "m" || S.mode === "login"; document.body.classList.toggle("modoapp", app); if (!$("#visorx")?.classList.contains("on")) ponerZoom(!app); }
const btns = (ok, fn) => `<div class="two"><button class="btn grey" data-a="cerrar">Cancelar</button><button class="btn redf" data-a="${fn}">${ok}</button></div>`;
const av = id => `<span class="ini">${esc(P(id).iniciales)}</span>`;
async function intento(fn, msg) { try { return await fn(); } catch (e) { console.error(e); toast((msg || "Error") + ": " + e.message); } }
const ICO_LUPA = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1d1d1f" stroke-width="2.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';

// ---------------- Lógica de coches ----------------
const isLC = c => /land/i.test(c.modelo || "");
const cargar100 = c => c.motor === "electrico" || c.motor === "enchufable";
const dudoso = c => DUDOSOS.includes(c.modelo) && c.motor === "normal" && !c.motor_ok && !c.doc_permiso;
const notas = c => (c.notas || "").split(",").map(x => x.trim()).filter(Boolean);
// KINTO y cualquier renting son lo mismo: las placas y el permiso llegan siempre por correo postal
const esRenting = c => !!c.renting || c.tipo === "renting";
const placasOficina = esRenting;
const esExpo = c => c.tipo === "repaso";
const faltaTel = c => !c.telefono && !!c.cliente && !/HISPALJARAFE|SIN CLIENTE|SIN ENTREGA|REPASO/i.test(c.cliente) && !["taxi", "repaso", "expo", "demo", "sustitutivo"].includes(c.tipo);
const bast8 = c => c.bastidor ? c.bastidor.slice(-8) : (c.chasis6 || "—");   // el bastidor se muestra siempre con sus 8 últimos caracteres
// Coches que se preparan pero no se citan: demo y expo (vengan de OR o se creen a mano) y los sustitutivos dados de alta como «sin entrega»
const sinEnt = c => !c.entrega_fecha && (c.sin_entrega === true || ["expo", "demo"].includes(c.tipo) || (c.manual && c.tipo === "sustitutivo" && /SIN ENTREGA/.test(c.cliente || "")));
const TAREAS_EXPO = ["Aspirar vehículos", "Repasar coches", "Cargar batería"];
// La toma taquimétrica y las homologaciones son trámites, no accesorios que se monten
const esTramite = a => /TAQUIM|TACOGRAF|HOMOLOGACI/i.test(a || "");
const accesoriosDe = c => (c.accesorios || []).map((a, k) => ({ a, k })).filter(x => !esTramite(x.a));
function tareasDe(c) {
  if (esExpo(c)) return [{ b: "Repasar exposición", items: TAREAS_EXPO.map((t, i) => ({ id: "x" + i, t })) }];
  const carga = cargar100(c) ? [{ id: "carga", t: "Cargado al 100 %", x: c.motor === "electrico" ? "ELÉCTRICO" : "ENCHUFABLE" }] : [];
  if (c.trabajo === "accesorios") {   // solo montar accesorios: sin limpieza
    const it = [...accesoriosDe(c).map(({ a, k }) => ({ id: "acc" + k, t: a, x: "ACCESORIO", opt: "falta", acc: a })), ...(c.marcacar ? [{ id: "mc", t: "Marcacar", x: "OR" }] : []), ...carga];
    return [{ b: "Solo accesorios · no limpiar", items: it.length ? it : [{ id: "obs", t: "Hacer lo que indican las observaciones", x: "MIGUEL" }] }];
  }
  if (c.trabajo === "repaso" && !c.repaso_de) return [{ b: "Repaso", items: [...REPASO.map((t, i) => ({ id: "r" + i, t })), ...carga] }];
  if (c.repaso_de) return [{ b: "Repaso", items: [...REPASO.map((t, i) => ({ id: "r" + i, t })), ...(cargar100(c) ? [{ id: "carga", t: "Cargado al 100 %", x: c.motor === "electrico" ? "ELÉCTRICO" : "ENCHUFABLE" }] : [])] }];
  return CHECKLIST.map((blk, bi) => {
    const items = [];
    blk.items.forEach((t0, i) => { let t = t0;
      if (/pegatina verde/i.test(t) && c.motor === "electrico") return;            // sin depósito
      if (/depósito de gasolina \/ enchufe/i.test(t)) t = c.motor === "electrico" ? "Limpiar tapa del enchufe de carga" : c.motor === "enchufable" ? "Limpiar tapa del depósito y del enchufe de carga" : "Limpiar tapa del depósito de gasolina";
      const it = { id: "b" + bi + "-" + i, t }; if (/tapones/i.test(t)) it.opt = "no_trae";
      items.push(it);
      if (bi === 0 && i === 1 && isLC(c)) items.push({ id: "lc", t: "Rueda de repuesto Land Cruiser", x: "LC" });
    });
    if (bi === 2) {
      if (cargar100(c)) items.splice(2, 0, { id: "carga", t: "Cargado al 100 %", x: c.motor === "electrico" ? "ELÉCTRICO" : "ENCHUFABLE" });
      accesoriosDe(c).forEach(({ a, k }) => items.push({ id: "acc" + k, t: a, x: "ACCESORIO", opt: "falta", acc: a }));
      if (c.marcacar) items.push({ id: "mc", t: "Marcacar", x: "OR" });
      if (dudoso(c)) items.splice(2, 0, { id: "cargadud", t: "Mirar si es enchufable o eléctrico: si lo es, cargar al 100 %", x: "COMPROBAR" });
    }
    return { b: blk.b, items };
  });
}
const todas = c => tareasDe(c).flatMap(b => b.items);
const marcasDe = (c, T) => Object.fromEntries((T || []).filter(t => t.coche_id === c.id).map(t => [t.tarea, t]));
function progreso(c, T) { const M = marcasDe(c, T), L = todas(c); const d = L.filter(t => M[t.id]).length; return { d, t: L.length, p: L.length ? Math.round(d / L.length * 100) : 0 }; }
function estado(c, T, PD) {
  if ((PD || []).some(p => p.coche_id === c.id && p.tipo === "def" && !p.cerrado)) return ["Desperfecto", "b-bad"];
  if (c.fin_at) return ["Terminado", "b-ok"];
  return progreso(c, T).d > 0 ? ["En curso", "b-curso"] : ["Sin empezar", "b-pend"];
}
const faltan = (c, T) => accesoriosDe(c).filter(({ k }) => marcasDe(c, T)["acc" + k]?.estado === "falta").map(x => x.a);
const cuando = c => esExpo(c) ? "Aspirar · repasar · cargar batería" : c.entrega_fecha ? `${F.corta(c.entrega_fecha)} · ${c.entrega_hora || ""}h` : (c.tipo === "taxi" ? "Taxi" : "Sin cita");
function etiquetas(c) {
  const L = [];
  if (c.prep_dia && c.prep_dia < F.hoy() && !c.fin_at) L.push(`<span class="l org">SIN TERMINAR DEL ${F.corta(c.prep_dia)}</span>`);
  if (["expo", "demo", "sustitutivo"].includes(c.tipo)) L.push(`<span class="l pur">${c.tipo.toUpperCase()}</span>`);
  if (c.tipo === "taxi") L.push(`<span class="l pur">TAXI</span>`);
  if (c.repaso_de || c.trabajo === "repaso") L.push(`<span class="l teal">SOLO REPASAR</span>`);
  if (c.trabajo === "accesorios") L.push(`<span class="l red">SOLO ACCESORIOS · NO LIMPIAR</span>`);

  if (c.manual && !c.or_num) L.push(`<span class="l grey">SIN OR</span>`);
  if (placasOficina(c)) L.push(`<span class="l blue">${c.paquete_postal ? "PLACAS EN OFICINA" : "ESPERANDO PAQUETE POSTAL"}</span>`);
  notas(c).forEach(n => L.push(`<span class="l red">${esc(n)}</span>`));
  return `<div class="lab">${L.join("")}</div>`;
}
const claves = c => [...accesoriosDe(c).map(({ a }) => "Accesorio: " + a), ...(cargar100(c) ? ["Cargar al 100 %"] : []), ...(dudoso(c) ? ["¿Enchufable? Comprobar"] : []), ...(c.marcacar ? ["Marcacar"] : []), ...(isLC(c) ? ["Rueda de repuesto"] : [])];
const matHTML = c => esExpo(c) ? "" : !c.matricula ? `<span class="mat none">${placasOficina(c) && !c.paquete_postal ? "Esperando paquete" : "Sin matrícula"}</span>` : `<span class="mat ${placasOficina(c) ? "blue" : ""}">${esc(c.matricula)}</span>`;
function tarjeta(c, T, PD) {
  const s = progreso(c, T), [e, cls] = estado(c, T, PD), fin = c.fin_at && e === "Terminado", fl = faltan(c, T);
  return `<div class="card ${fin ? "fin" : ""}" data-a="abrir" data-id="${c.id}">${etiquetas(c)}
   <div class="row1"><div class="title">${esExpo(c) ? "Repasar exposición" : esc(c.modelo) + " · " + esc(c.cliente)}</div><span class="badge ${cls}">${e}</span></div>
   <div class="line"><b>${cuando(c)}</b>${esExpo(c) ? "" : `<span>Bastidor <b class="b8">${esc(bast8(c))}</b></span>`}${matHTML(c)}${c.or_num ? `<span>OR <b>${esc(c.or_num)}</b></span>` : ""}</div>
   ${!fin && claves(c).length ? `<div class="ico">${claves(c).map(k => `<span>${esc(k)}</span>`).join("")}</div>` : ""}
   ${fl.length ? `<div class="avis">Falta ${esc(fl.join(", "))} · se entrega igual</div>` : ""}
   <div class="prog"><div class="bar ${s.p === 100 ? "full" : ""}"><i style="width:${s.p}%"></i></div><small>${fin ? av(c.fin_por) : s.p + "%"}</small></div></div>`;
}
const orden = (a, b) => ((!!a.fin_at) - (!!b.fin_at)) || (notas(b).includes("HACER 1º") - notas(a).includes("HACER 1º")) || ((a.prep_dia || "") < (b.prep_dia || "") ? -1 : 1) || ((a.entrega_fecha || "9") + (a.entrega_hora || "")).localeCompare((b.entrega_fecha || "9") + (b.entrega_hora || ""));

// ---------------- Router ----------------
async function render() {
  $("#tabs").style.display = "none"; modoApp();
  if (S.mode === "login") return renderLogin();
  if (S.mode === "w") return renderWeb();
  if (S.cur) return renderFicha();
  $("#tabs").style.display = "flex";
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.v === S.view));
  avisosPend();
  if (S.view === "prep") return renderPrep();
  if (S.view === "pend") return renderPendApp();
  if (S.view === "hist") return renderHistApp();
}
const hdr = (t, back) => bannerSim() + (F.enPrueba() ? `<div class="prueba">MODO PRUEBA · hoy es ${F.diaSemana(F.hoy()).toLowerCase()} ${F.corta(F.hoy())}</div>` : "") + `<header>${back === "volver" ? `<button class="back" data-a="volver">‹</button>` : ""}<h1 style="flex:1">${esc(t)}</h1><div class="hdr">${esAdmin() ? `<button class="swap" data-a="web" title="Ir a la web">WEB</button>` : ""}<button class="sbtn" data-a="buscar" aria-label="Buscar">${ICO_LUPA}</button><button class="me" data-a="salir"><span class="av">${esc(S.perfil.iniciales)}</span>${esc(S.perfil.nombre.split(" ")[0])}</button></div></header>`;

// ---------------- Login ----------------
const ICO_VIRUS = '<svg width="30" height="30" viewBox="0 0 32 32" fill="none" stroke="#fff" stroke-linecap="round"><g stroke-width="2"><circle cx="16" cy="16" r="5.2" fill="#fff"/><path d="M16 7.5v3.3M16 21.2v3.3M7.5 16h3.3M21.2 16h3.3M10 10l2.3 2.3M19.7 19.7l2.3 2.3M22 10l-2.3 2.3M12.3 19.7L10 22"/></g><circle cx="16" cy="16" r="13.5" stroke-width="2.8"/><path d="M6.5 25.5l19-19" stroke-width="2.8"/></svg>';
const ICO_ESCUDO = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>';
function renderLogin() {
  const ios = /iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone;
  const persona = (u, i) => `<button class="usr" data-a="elegir" data-i="${i}"><span class="av">${u.ini}</span><span class="nm"><b>${esc(u.nombre)}</b><small>${u.pin ? "PIN" : u.d}</small></span></button>`;
  const lav = USUARIOS.map((u, i) => [u, i]).filter(([u]) => u.pin), ofi = USUARIOS.map((u, i) => [u, i]).filter(([u]) => !u.pin);
  $("#root").innerHTML = `<div class="welcome w3 wj">
  <div class="banda">
    <img class="logo3" src="logo.png" alt="Hispaljarafe Toyota" onerror="this.remove()">
    <img class="appbig" src="lavadero-192.png?v=2" alt="">
    <div class="nombreapp">TEAM PREENTREGAS</div>
    <div class="lema">Cada entrega es nuestra carta de presentación</div>
  </div>
  <div class="zona"><div class="cochefondo"></div>
  <div class="grupo3"><div class="tit3">Lavadero y preparación</div><div class="who3">${lav.map(([u, i]) => persona(u, i)).join("")}</div></div>
  <div class="grupo3"><div class="tit3">Oficina</div><div class="who3">${ofi.map(([u, i]) => persona(u, i)).join("")}</div></div>
  <div class="cochem"></div>
  <button class="instalar" data-a="instalar" ${S._instalar ? "" : "hidden"}>Instalar en este móvil</button>
  ${ios ? `<p class="ayuda">En iPhone: <b>Compartir</b> → <b>Añadir a pantalla de inicio</b></p>` : ""}
  <div class="seguro3">${ICO_VIRUS}<div><b>Libre de virus · conexión segura</b><span>No se descarga ni se instala ningún archivo</span></div></div>
  <p class="pie3">Hispaljarafe · Nimo Gordillo Aljarafe S.L. · Uso interno · v${window.VERSION || "?"}</p>
  </div>
</div>`;
}
function pintarPin() { const v = $("#pinv"); if (v) v.textContent = (S._verPin ? S._pin : "●".repeat(S._pin.length)) + "·".repeat(4 - S._pin.length); }
// Mensajes claros cuando no se puede entrar
function errorEntrada(e, u) {
  const m = (e && e.message) || "";
  if (/invalid login|invalid.*credential|invalid grant/i.test(m)) return u.pin ? "PIN incorrecto" : "Contraseña incorrecta";
  if (/fetch|network|load failed|timeout|NetworkError/i.test(m)) return "Sin conexión. Revisa la cobertura o el wifi y prueba otra vez";
  if (/rate|too many/i.test(m)) return "Demasiados intentos seguidos. Espera un minuto y vuelve a probar";
  if (/email not confirmed/i.test(m)) return "Este usuario no está activado. Avisa a Miguel";
  return "No se pudo entrar: " + m;
}
function pedirClave(i) {
  const u = USUARIOS[i];
  if (u.pin) {
    S._pin = "";
    S._verPin = false;
    modal(`<h2>${esc(u.nombre)}</h2><p>Teclea tu PIN para empezar la jornada</p><div class="pinwrap"><div class="pinbox" id="pinv">····</div><button class="ojo" data-a="verPin" title="Ver el PIN" aria-label="Ver el PIN"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div>
    <div class="pad">${[1,2,3,4,5,6,7,8,9,"",0,"⌫"].map(k => k === "" ? "<span></span>" : `<button data-a="pin" data-k="${k}">${k}</button>`).join("")}</div>
    <button class="btn grey" style="width:100%;margin-top:10px" data-a="cerrar">Cancelar</button>`);
  } else {
    modal(`<h2>${esc(u.nombre)}</h2><p>Escribe tu contraseña</p><form id="fpass"><div class="pwwrap"><input id="pw" type="password" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" required><button type="button" class="ojo" data-a="verPw" title="Ver contraseña" aria-label="Ver contraseña"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div><div class="two"><button type="button" class="btn grey" data-a="cerrar">Cancelar</button><button class="btn redf">Entrar</button></div></form>`);
    setTimeout(() => $("#pw").focus(), 50);
    $("#fpass").onsubmit = e => { e.preventDefault(); login(u, $("#pw").value); };
  }
  S._u = u;
}
async function login(u, password) {
  if (S._entrando) return; S._entrando = true;
  try {
    try { await db.entrar(u.email, password); }
    catch (e) { if (!/fetch|network|load failed|timeout/i.test(e.message)) throw e; await new Promise(r => setTimeout(r, 1200)); await db.entrar(u.email, password); }   // un corte de red: se reintenta solo
    await arrancar();
    cerrar();
  } catch (e) { console.error(e); toast(errorEntrada(e, u)); S._pin = ""; pintarPin(); }
  finally { S._entrando = false; }
}
async function arrancar() {
  const ses = await db.sesion();
  if (!ses) { S.mode = "login"; return render(); }
  S.perfil = await db.miPerfil(ses.user.id);
  if (!S.perfil) { await db.salir(); toast("Este usuario no tiene perfil. Avisa a Miguel."); S.mode = "login"; return render(); }
  S.uid = ses.user.id;
  const [gente, aj] = await Promise.all([db.perfiles(), db.ajustes().catch(() => ({}))]);
  gente.forEach(p => S.gente[p.id] = p);
  if (puedeMarcar()) intento(db.apuntarJornada);
  S.ajustes = aj || {}; F.ponerFestivos(S.ajustes.festivos);
  const r = S.perfil.rol;
  S.mode = r === "prep" ? "m" : "w"; S.wview = r === "invitado" ? "vivo" : "plan";
  if (esAdmin()) intento(limpiezaDocs);
  if (esAdmin() && !S.ajustes.apellidos2) intento(nombresAApellidos);
  db.escuchar(() => { clearTimeout(S._rt); S._rt = setTimeout(() => { if (!$("#modal").classList.contains("on")) render(); }, 700); });
  render();
}

// ---------------- APP: Preparación ----------------
async function datosPrep(dia) {
  const L = await db.cochesPrepDia(dia);
  const primerLab = F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy());
  if (dia === primerLab) { const A = (await db.cochesArrastrados(dia)).filter(c => !c.entregado); A.forEach(c => { if (!L.some(x => x.id === c.id)) L.push(c); }); }
  const T = await db.tareas(L.map(c => c.id));
  const PD = (await db.pendientes()).filter(p => !p.cerrado);
  return { L: L.sort(orden), T, PD };
}
async function renderPrep() {
  const { L, T, PD } = await datosPrep(S.day);
  S.cache.prep = { L, T, PD };
  const k = e => L.filter(c => estado(c, T, PD)[0] === e).length;
  $("#root").innerHTML = `<div class="app">${hdr("Preparación", esAdmin() ? "web" : "")}
  <div class="days2"><button class="arr" data-a="diaMover" data-n="-1" ${S.day <= F.hoy() ? "disabled" : ""}>‹</button><label class="dsel"><b>${S.day === F.hoy() ? "Hoy" : F.diaSemana(S.day)}</b><span>${F.corta(S.day)}${F.festivo(S.day) ? " · FESTIVO" : ""}</span><input type="date" id="apick" min="${F.hoy()}" value="${S.day}"></label><button class="arr" data-a="diaMover" data-n="1">›</button>${S.day !== F.hoy() ? `<button class="hoyb" data-a="dia" data-d="${F.hoy()}">Hoy</button>` : ""}</div>
  <button class="sbar" data-a="buscar">${ICO_LUPA.replace("#1d1d1f", "#6e6e73")}<span>Buscar coche, cliente, matrícula, OR…</span></button>
  <div class="stats"><div class="st"><b>${L.length}</b><span>TOTAL</span></div><div class="st"><b style="color:#55555a">${k("Sin empezar")}</b><span>SIN EMPEZAR</span></div><div class="st"><b style="color:var(--blue)">${k("En curso")}</b><span>EN CURSO</span></div><div class="st"><b style="color:var(--ok)">${k("Terminado")}</b><span>TERMINADOS</span></div><div class="st"><b style="color:var(--bad)">${k("Desperfecto")}</b><span>DESPERF.</span></div></div>
  <div class="wrap">${L.map(c => tarjeta(c, T, PD)).join("") || `<div class="empty"><b>${F.festivo(S.day) === "completo" ? "FESTIVO" : "No hay coches para este día"}</b></div>`}</div></div>`;
}
async function renderFicha() {
  const c = await db.coche(S.cur);
  if (!c) { S.cur = null; toast("Ese coche ya no está disponible"); return render(); }
  const T = await db.tareas([c.id]), PD = (await db.pendientes()).filter(p => p.coche_id === c.id);
  S.cache.ficha = { c, T, PD };
  const s = progreso(c, T), [e, cls] = estado(c, T, PD), fin = c.fin_at && e === "Terminado", M = marcasDe(c, T), fl = faltan(c, T), ks = claves(c);
  const defs = PD.filter(p => p.tipo === "def" && !p.cerrado);
  $("#root").innerHTML = `<div class="app ficha ${fin ? "fin" : ""}">${hdr(esExpo(c) ? "Repasar exposición" : c.modelo + " · " + c.cliente, "volver")}
  ${esExpo(c) ? "" : `<div class="docs">`}${esExpo(c) ? "" : c.doc_or ? `<button class="or" data-a="doc" data-p="${esc(c.doc_or)}">Ver OR</button>` : `<button class="off">Sin OR todavía</button>`}${esExpo(c) ? "" : c.doc_permiso ? `<button class="pe" data-a="doc" data-p="${esc(c.doc_permiso)}">Ver permiso</button>` : `<button class="off">Sin permiso todavía</button>`}${esExpo(c) ? "" : "</div>"}
  <div class="wrap">${etiquetas(c)}
   ${fin ? `<div class="finbanner">✓ Terminado · ${esc(P(c.fin_por).nombre)}${hora(c.fin_at) ? " · " + hora(c.fin_at) : ""}</div>` : ""}
   ${fl.length ? `<div class="avis" style="font-size:14px;margin:8px 0">Falta ${esc(fl.join(", "))}. El coche se termina y se entrega igual: queda apuntado en Pendientes.</div>` : ""}
   <div class="info" style="${esExpo(c) ? "display:none" : ""}"><div><small>${c.entrega_fecha ? "ENTREGA" : "PREPARAR"}</small><b>${c.entrega_fecha ? F.diaSemana(c.entrega_fecha).slice(0, 3) + " " + cuando(c) : F.corta(c.prep_dia)}</b></div><div><small>MATRÍCULA</small><b>${matHTML(c)}</b></div><div><small>Nº OR</small><b>${esc(c.or_num || "—")}</b></div><div><small>COMERCIAL</small><b>${esc(COMERCIALES[c.comercial] || c.comercial || "—")}</b></div></div>
   ${ks.length ? `<div class="key"><h4>OJO EN ESTE COCHE</h4>${ks.map(x => `<div>${esc(x)}</div>`).join("")}</div>` : ""}
   ${defs.map(d => `<div class="defect">${d.foto ? `<button class="ph" data-a="foto" data-p="${esc(d.foto)}">FOTO</button>` : ""}<div><b>Desperfecto</b> · ${esc(d.texto)}<br><small style="color:var(--mut)">${esc(P(d.creado_por).nombre)}${hora(d.creado_at) ? " · " + hora(d.creado_at) : ""}</small></div></div>`).join("")}
   <div class="prog"><div class="bar ${s.p === 100 ? "full" : ""}"><i style="width:${s.p}%"></i></div><small>${s.d}/${s.t}</small></div>
   ${esExpo(c) || c.trabajo === "accesorios" ? "" : `<div class="aviso-limpieza"><b>USAR PRODUCTOS ADECUADOS</b>NO REPASAR CON TRAPO MOJADO: ENSUCIA MÁS QUE LIMPIA</div>`}
   ${tareasDe(c).map(b => `<div class="block"><h3>${b.b}<span>${b.items.filter(t => M[t.id]).length}/${b.items.length}</span></h3>
     ${b.items.map(t => { const m = M[t.id], na = m && m.estado !== "hecho"; return `<div class="task ${m && !na ? "done" : ""} ${na ? (m.estado === "no_trae" ? "nt" : "na") : ""}" data-a="tarea" data-t="${t.id}">
       <div class="box">${m ? (na ? (m.estado === "no_trae" ? "–" : "!") : "✓") : ""}</div><div class="txt"><div class="t">${esc(t.t)}${t.x ? `<span class="x">${t.x}</span>` : ""}</div>${na ? `<div style="font-size:12px;color:var(--mut)">${m.estado === "no_trae" ? "No trae" : "Falta · apuntado en Pendientes"}</div>` : ""}</div>
       ${m ? `<div class="who2">${av(m.por)}${hora(m.at)}</div>` : (t.opt && puedeMarcar() ? `<button class="mini" data-a="opt" data-t="${t.id}" data-o="${t.opt}">${t.opt === "falta" ? "Falta" : "No trae"}</button>` : "")}</div>`; }).join("")}
   </div>`).join("")}

  </div></div>
  ${puedeMarcar() ? `<div class="bottom"><button class="btn redf" data-a="desperfecto">Desperfecto</button><button class="btn go" ${s.p < 100 || c.fin_at ? "disabled" : ""} data-a="terminar">${c.fin_at ? "Terminado ✓" : "Terminar"}</button></div>` : ""}`;
}
async function tocarTarea(tid) {
  if (!puedeMarcar()) return toast("Solo lectura");
  const { c, T } = S.cache.ficha; if (c.fin_at) return toast("Coche ya terminado");
  const m = marcasDe(c, T)[tid];
  if (m) { if (m.por !== S.uid) return toast(`Ya lo marcó ${P(m.por).nombre}${hora(m.at) ? " a las " + hora(m.at) : ""}`); await intento(() => db.desmarcar(c.id, tid)); }
  else await intento(() => db.marcar(c.id, tid, "hecho"));
  renderFicha();
}
async function opcionTarea(tid, o) {
  const { c } = S.cache.ficha; if (c.fin_at) return toast("Coche ya terminado");
  await intento(async () => {
    await db.marcar(c.id, tid, o);
    if (o === "falta") { const it = todas(c).find(x => x.id === tid); await db.crearPendiente(c.id, "acc", it.acc); toast("Apuntado. Puedes terminar el coche igual"); }
  });
  renderFicha();
}
function pedirDesperfecto() {
  modal(`<h2>Desperfecto / Aviso</h2><p>Foto obligatoria. Miguel recibe el aviso y queda en Pendientes.</p>
  <label class="photo" id="phl">Hacer foto<input type="file" id="phf" accept="image/*" capture="environment" style="display:none"></label>
  <textarea id="dt" placeholder="¿Qué pasa?"></textarea>${btns("Enviar aviso", "guardarDesperfecto")}`);
  $("#phf").onchange = () => { if ($("#phf").files[0]) { $("#phl").firstChild.textContent = "✓ Foto añadida"; $("#phl").style.color = "var(--ok)"; } };
}
async function comprimir(file) {
  const img = await createImageBitmap(file); const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const cv = document.createElement("canvas"); cv.width = img.width * k; cv.height = img.height * k; cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  return await new Promise(r => cv.toBlob(r, "image/jpeg", 0.8));
}
async function guardarDesperfecto() {
  const f = $("#phf").files[0]; if (!f) return toast("Falta la foto");
  const c = S.cache.ficha.c, txt = $("#dt").value.trim() || "Sin descripción";
  await intento(async () => { const path = `coche_${c.id}/${Date.now()}.jpg`; await db.subirFoto(path, await comprimir(f)); await db.crearPendiente(c.id, "def", txt, path); cerrar(); toast("Aviso enviado a Miguel"); renderFicha(); });
}
function verDoc(path, foto) { return abrirVisor(() => foto ? db.urlFoto(path) : db.urlDoc(path), foto ? "Foto" : /permiso/.test(path) ? "Permiso de circulación" : "Orden de reparación", foto); }

// ---------------- APP: Pendientes ----------------
async function datosPend() {
  const [PD, N] = await Promise.all([db.pendientes(), db.pendienteNotas()]);
  const ids = [...new Set(PD.map(p => p.coche_id))];
  const C = {}; (await db.cochesIds(ids)).forEach(c => C[c.id] = c);
  return { PD, N, C };
}
function pendHTML({ PD, N, C }) {
  const it = p => { const c = C[p.coche_id] || { modelo: "Coche", cliente: "(ya no visible)" }, acc = p.tipo === "acc", notasP = N.filter(n => n.pendiente_id === p.id);
    return `<div class="item ${p.cerrado ? "ok" : ""}"><div class="h"><div><div class="ptit">${acc ? "Falta" : "Desperfecto"}: ${esc(p.texto)}</div><div class="line"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b></div><div class="line">${c.entrega_fecha ? "Entrega " + cuando(c) : ""}${c.comercial ? " · " + esc(COMERCIALES[c.comercial] || c.comercial) : ""}</div></div>
    ${p.cerrado ? `<span class="badge b-ok">${esc(p.cerrado)}</span>` : ""}</div>
    ${p.foto ? `<button class="mini" data-a="foto" data-p="${esc(p.foto)}" style="margin-top:6px">Ver foto</button>` : ""}
    ${notasP.length ? `<div class="log">${notasP.map(n => `<div>${esc(n.texto)}<br><small>${esc(P(n.por).nombre)}${verHoras() ? " · " + F.fechaHoraDe(n.at) : ""}</small></div>`).join("")}</div>` : ""}
    ${p.cerrado ? `<div class="line" style="margin-top:6px">${esc(P(p.cerrado_por).nombre)}${verHoras() ? " · " + F.fechaHoraDe(p.cerrado_at) : ""}${esAdmin() ? ` <button class="mini" data-a="reabrirP" data-id="${p.id}">Reabrir</button>` : ""}</div>` : puedeMarcar() ? `<div class="acts">${acc ? `<button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Montado">Montado</button><button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Entregado en mano">Entregado en mano</button>` : `<button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Reparado">Reparado</button>`}<button class="mini" data-a="notaP" data-id="${p.id}">Añadir nota</button></div>` : ""}</div>`; };
  const A = PD.filter(p => !p.cerrado && p.tipo === "acc"), D = PD.filter(p => !p.cerrado && p.tipo === "def"), H = PD.filter(p => p.cerrado).slice(0, 30);
  const porCoche = Object.values(A.reduce((o, p) => ((o[p.coche_id] = o[p.coche_id] || []).push(p), o), {}));
  const ficha = ps => { const c = C[ps[0].coche_id] || { modelo: "Coche", cliente: "(ya no visible)" }, uno = ps.length === 1;
    return `<div class="item accgrupo"><div class="ptit">${uno ? "Falta 1 accesorio" : `Faltan ${ps.length} accesorios`}</div><div class="line"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b></div><div class="line">${c.entrega_fecha ? "Entrega " + cuando(c) : ""}${c.comercial ? " · " + esc(COMERCIALES[c.comercial] || c.comercial) : ""}</div>
    ${ps.map(p => { const nt = N.filter(n => n.pendiente_id === p.id); return `<div class="accrow"><label><input type="checkbox" class="accsel" value="${p.id}" ${uno ? "checked" : ""}> <span>${esc(p.texto)}</span></label>${p.foto ? `<button class="mini" data-a="foto" data-p="${esc(p.foto)}">Foto</button>` : ""}<button class="mini" data-a="notaP" data-id="${p.id}">Nota</button>${nt.length ? `<div class="log">${nt.map(n => `<div>${esc(n.texto)}<br><small>${esc(P(n.por).nombre)}${verHoras() ? " · " + F.fechaHoraDe(n.at) : ""}</small></div>`).join("")}</div>` : ""}</div>`; }).join("")}
    ${puedeMarcar() ? `<div class="acts">${uno ? "" : `<span class="accq">Marca cuál y pulsa:</span>`}<button class="mini dark" data-a="cerrarSel" data-k="Montado">Montado</button><button class="mini dark" data-a="cerrarSel" data-k="Entregado en mano">Entregado en mano</button></div>` : ""}</div>`; };
  return `<div class="howto">Cuando un accesorio falta o hay un desperfecto, el coche se termina y se entrega igual. Aquí queda apuntado hasta que se resuelva. Si hay un cambio (viene otro día, se lo has pasado a otro coche…), escríbelo con <b>Añadir nota</b>.</div>
  <div class="sec">Accesorios que faltan · ${A.length}</div>${porCoche.map(ficha).join("") || '<div class="note">Nada pendiente</div>'}
  <div class="sec">Desperfectos · ${D.length}</div>${D.map(it).join("") || '<div class="note">Nada pendiente</div>'}
  <div class="sec">Resueltos</div>${H.map(it).join("")}`;
}
// Aviso con número cuando hay algo pendiente (accesorios que faltan o desperfectos): menú de la web y pestaña de la app
async function avisosPend() {
  try { const n = (await db.pendientes()).filter(p => !p.cerrado).length; S.nPend = n;
    const pinta = (b, t) => { if (b) b.innerHTML = t + (n ? ` <span class="confn">${n}</span>` : ""); };
    pinta($('.side [data-k="pend"]'), "Pendientes"); pinta($('#tabs button[data-v="pend"]'), "Pendientes"); } catch (e) {}
}
async function renderPendApp() { const d = await datosPend(); $("#root").innerHTML = `<div class="app">${hdr("Pendientes")}<div class="wrap">${pendHTML(d)}</div></div>`; }
async function renderHistApp() {
  const desde = F.sumar(F.hoy(), -10), L = (await db.cochesTerminadosDesde(desde)).sort((a, b) => (b.fin_at || "").localeCompare(a.fin_at || ""));
  $("#root").innerHTML = `<div class="app">${hdr("Historial")}<div class="wrap"><div class="sec">Terminados en los últimos 10 días</div>${L.map(c => `<div class="item ok" data-a="abrir" data-id="${c.id}"><div class="h"><div><div class="title" style="font-size:15px">${esc(c.modelo)} · ${esc(c.cliente)}</div><div class="line">Preparado ${F.corta(c.prep_dia)}${c.entrega_fecha ? " · Entrega " + cuando(c) : ""}</div></div><div style="text-align:right"><span class="badge b-ok">Terminado</span><div class="line" style="justify-content:flex-end">${av(c.fin_por)} ${hora(c.fin_at)}</div></div></div></div>`).join("") || '<div class="note">Nada todavía</div>'}</div></div>`;
}

// ---------------- WEB ----------------
const MENU = () => S.perfil.rol === "admin"
  ? { arriba: [["plan", "Planning Entregas"], ["lav", "Planning Lavadero"], ["band", "Citas pendientes"], ["vivo", "En vivo"], ["wa", "WhatsApp", "nwa"], ["taxi", "Taxis", "ntaxi"], ["homo", "Homologaciones", "nhomo"], ["pend", "Pendientes"], ["hist", "Historial"]], abajo: [] }
  : S.perfil.rol === "seguros" ? { arriba: [["plan", "Planning Entregas"]], abajo: [] } : { arriba: [["vivo", "En vivo"], ["plan", "Planning Entregas"]], abajo: [] };
const liveDot = () => F.lavaderoAbierto() ? '<i class="live" title="El lavadero está trabajando"></i>' : '<i class="live off" title="Lavadero cerrado (trabaja L–V de 07 a 15h)"></i>';
const navBtn = ([k, t, cls]) => `<button class="${cls || ""} ${S.wview === k || (k === "band" && S.wview === "conf") ? "on" : ""}" data-a="wv" data-k="${k}">${k === "vivo" ? liveDot() : ""}${t}${k === "conf" && S.nConf ? ` <span class="confn">! ${S.nConf}</span>` : ""}</button>`;
const bannerSim = () => F.enSim() ? `<div class="simbar">SIMULACIÓN · hoy es ${F.diaSemana(F.hoy()).toLowerCase()} ${F.corta(F.hoy())} · coches de prueba <button data-a="salirSim">Salir</button></div>` : "";
const bannerPrueba = () => F.enSim() ? bannerSim() : F.enPrueba() ? `<div class="prueba">MODO PRUEBA · la app cree que hoy es ${F.diaSemana(F.hoy()).toLowerCase()} ${F.corta(F.hoy())}</div>` : "";
async function renderWeb() {
  const M = MENU(), movil = innerWidth < 760;
  if (movil && esAdmin()) M.arriba = [...M.arriba, ["aj", "Ajustes"]];
  const todos = [...M.arriba, ...M.abajo];
  if (!todos.find(x => x[0] === S.wview) && !(esAdmin() && S.wview === "aj") && !(S.wview === "conf" && todos.find(x => x[0] === "band"))) S.wview = M.arriba[0][0];
  // 1) el menú aparece al instante; 2) el contenido cuando llegan los datos
  if (!$("#root > .web")) $("#root").innerHTML = `<div class="web"><div class="side"></div><div class="main"></div></div>`;
  $(".side").innerHTML = `<h2>Team Preentregas <small>v${window.VERSION || "?"}</small></h2>
  <div class="sfila"><button class="sbox" data-a="buscar">${ICO_LUPA}<span>Buscar…</span></button>${esAdmin() ? `<button class="swap" data-a="app" title="Ir a la app del lavadero">APP</button>` : ""}</div>
  <nav>${M.arriba.map(navBtn).join("")}</nav>
  ${movil ? "" : `<nav class="abajo">${M.abajo.map(navBtn).join("")}${esAdmin() ? navBtn(["aj", "Ajustes"]) : ""}</nav>`}
  <button class="me" data-a="salir"><span class="av">${esc(S.perfil.iniciales)}</span>${esc(S.perfil.nombre.split(" ")[0])}</button>`;
  const vistas = { plan: webPlan, lav: webLavadero, band: webBandeja, conf: webConf, vivo: webVivo, wa: webWA, pend: async () => `<div class="top"><h1>Pendientes</h1></div><div style="max-width:680px">${pendHTML(await datosPend())}</div>`, taxi: webTaxis, homo: webHomo, hist: webHist, aj: webAjustes };
  const turno = S._turno = (S._turno || 0) + 1, vista = S.wview;
  let html; try { html = await vistas[vista](); } catch (e) { console.error(e); html = `<div class="note">No se pudo cargar: ${esc(e.message)}</div>`; }
  if (turno !== S._turno) return;                  // llegó otra pantalla mientras tanto
  $(".main").innerHTML = bannerPrueba() + html;
  avisosPend();
}
const segClase = v => !v ? "ar" : /^ACTIVAR$/.test(v) ? "ar" : /ACTIVADO/.test(v) ? "act" : /^NO$/.test(v) ? "no" : "otro";
const ICO_LAPIZ = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>';
// Casillas comunes de los modales de edición: el estado se puede corregir a mano
const extrasEdicion = c => `<div class="chkrow"><label class="chkl"><input type="checkbox" id="xfin" ${c.fin_at ? "checked" : ""}> Preparación terminada${c.fin_at ? ` <small>(${esc(P(c.fin_por).nombre || "")} ${F.corta(c.fin_at.slice(0, 10))})</small>` : ""}</label>
  <label class="chkl"><input type="checkbox" id="xbola" ${c.bola_homologar ? "checked" : ""}> Homologar bola de remolque</label></div>`;
function leerExtras(c, p) {
  const fin = $("#xfin")?.checked, bola = $("#xbola")?.checked;
  if (fin === true && !c.fin_at) Object.assign(p, { fin_at: new Date().toISOString(), fin_por: S.uid });
  if (fin === false && c.fin_at) Object.assign(p, { fin_at: null, fin_por: null });
  if (bola !== undefined && bola !== !!c.bola_homologar) p.bola_homologar = bola;
  return p;
}
// Botón de quitar/borrar: círculo rojo con una X
const botonX = (accion, attrs, t = "Quitar") => `<button class="xbtn" data-a="${accion}" ${attrs} title="${t}" aria-label="${t}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
const lapiz = (accion, id, t = "Editar") => `<button class="pen" data-a="${accion}" data-id="${id}" title="${t}" aria-label="${t}">${ICO_LAPIZ}</button>`;
const MOTOR = { normal: "Gasolina / híbrido", enchufable: "Enchufable (PHEV)", electrico: "Eléctrico (BEV)" };
const motorBadge = c => dudoso(c) ? `<button class="badge b-yel" style="border:0;cursor:pointer" data-a="motorRapido" data-id="${c.id}" title="Pulsa para decir qué motor es">¿PHEV / BEV?</button>` : c.motor === "enchufable" ? '<span class="badge b-phev">PHEV</span>' : c.motor === "electrico" ? '<span class="badge b-bev">BEV</span>' : "";
const tipoTxt = t => (TIPOS.find(x => x[0] === t) || [t, t || "VN"])[1];
const botonDoc = (p, t) => p ? `<button class="vdoc ok" data-a="doc" data-p="${esc(p)}">${t}</button>` : `<span class="vdoc no">${t}</span>`;
// Etiquetas de colores junto al cliente: renting (KINTO, ARVAL…), DEMO, EXPO, SUST, taxi, repaso
const COLOR_TIPO = { renting: "t-rent", demo: "t-demo", expo: "t-expo", sustitutivo: "t-sust", taxi: "t-taxi", repaso: "t-rep" };
const etiquetasTipo = c => esRenting(c) ? ` <span class="badge t-rent">${c.renting && !/KINTO/i.test(c.renting) ? esc(c.renting) + "/RENTING" : "KINTO/RENTING"}</span>` : c.tipo && c.tipo !== "entrega" ? ` <span class="badge ${COLOR_TIPO[c.tipo] || ""}">${{ demo: "DEMO", expo: "EXPO", sustitutivo: "SUST", taxi: "TAXI", repaso: "REPASO" }[c.tipo] || esc(c.tipo)}</span>` : "";
const zonaDocs = (peq) => `<label class="drop ${peq ? "peq" : ""}" id="drop"><span class="subirb">⬆ Subir OR y permisos</span> <span class="dropt">o arrástralos aquí</span><input type="file" id="fdrop" accept="application/pdf,.zip,application/zip,image/*" multiple style="display:none"></label>`;

// ----- Planning -----
const estadoDia = d => F.finde(d) ? "finde" : F.festivo(d);   // null | finde | completo | mañana | tarde
function festSel(d) {
  if (!esAdmin() || F.finde(d)) return "";
  const v = F.festivo(d) || "laborable";
  return `<select id="festSel" class="festsel ${v !== "laborable" ? "on" : ""}" title="Marcar festivo">${[["laborable", "Día laborable"], ["completo", "FESTIVO todo el día"], ["mañana", "FESTIVO por la mañana"], ["tarde", "FESTIVO por la tarde"]].map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("")}</select>`;
}
async function webPlan() {
  const edit = esAdmin(), seg = S.perfil.rol === "seguros";
  const head = `<div class="top"><h1>Planning de entregas</h1><div class="wk"><div class="seg2"><button class="${S.pview === "dia" ? "on" : ""}" data-a="pv" data-v="dia">Día</button><button class="${S.pview === "sem" ? "on" : ""}" data-a="pv" data-v="sem">Semana</button></div>${edit ? `<button class="ghost bloqb" data-a="bloquear">Bloquear horas</button><button class="ghost sinb" data-a="sinEntrega">+ Preparar DEMO/EXPO/SUST</button><button class="addb" data-a="manual">+ Cita manual</button>` : ""}</div></div>${edit ? zonaDocs(true) : ""}`;
  const movil = innerWidth < 760;
  const headM = `<div class="mhead"><div class="seg2"><button class="${S.pview === "dia" ? "on" : ""}" data-a="pv" data-v="dia">Día</button><button class="${S.pview === "sem" ? "on" : ""}" data-a="pv" data-v="sem">Semana</button></div>
    ${edit ? `<div class="macc"><label class="mbtn subirm" title="Subir OR y permisos">Subir docs<input type="file" id="fdrop" accept="application/pdf,.zip,application/zip,image/*" multiple style="display:none"></label><button class="mbtn" data-a="sinEntrega">DEMO/EXPO/SUST</button><button class="mbtn" data-a="bloquear">Bloquear</button><button class="mbtn rojo" data-a="manual">+ Cita</button></div>` : ""}</div>`;
  const dnavM = (txt, n) => `<div class="mdnav"><button class="arr" data-a="dmove" data-n="-${n}">‹</button><label class="mdia">${txt}<input type="date" id="dpick" value="${S.pday}"></label><button class="arr" data-a="dmove" data-n="${n}">›</button>${S.pday !== F.hoy() ? `<button class="mhoy" data-a="irdia" data-d="${F.hoy()}">Hoy</button>` : ""}</div>`;
  if (S.pview === "sem" && movil) {
    const W = F.semanaDe(S.pday), L = await db.cochesEntrega(W[0], W[4]);
    return headM + dnavM(`<b>Semana</b><span>${F.corta(W[0]).slice(0, 5)} – ${F.corta(W[4]).slice(0, 5)}</span>`, 7) + W.map(d => { const fe = estadoDia(d), rs = L.filter(c => c.entrega_fecha === d).sort((a, b) => (a.entrega_hora || "").localeCompare(b.entrega_hora || ""));
      return `<button class="mwd ${d === F.hoy() ? "hoy" : ""} ${fe === "completo" ? "fest" : ""}" data-a="irdia" data-d="${d}"><b>${F.diaSemana(d)} ${F.corta(d).slice(0, 5)}</b><span>${fe ? "FESTIVO" + (fe === "completo" ? "" : " " + fe) : rs.length ? rs.length + " entrega" + (rs.length > 1 ? "s" : "") : "Sin entregas"}</span>${rs.map(c => `<small>${esc(c.entrega_hora)}h · ${esc(c.modelo)} · ${esc((c.cliente || "").toUpperCase())}</small>`).join("")}</button>`; }).join("");
  }
  if (S.pview === "sem") {
    const W = F.semanaDe(S.pday), L = await db.cochesEntrega(W[0], W[4]);
    return head + `<div class="dnav"><button class="arr" data-a="dmove" data-n="-7">‹</button><b>Semana ${F.corta(W[0])} – ${F.corta(W[4])}</b><button class="arr" data-a="dmove" data-n="7">›</button></div>
    <div class="week">${W.map(d => { const fe = estadoDia(d), rs = L.filter(c => c.entrega_fecha === d).sort((a, b) => (a.entrega_hora || "").localeCompare(b.entrega_hora || "")); return `<div class="wcol ${d === F.hoy() ? "today" : ""} ${fe === "completo" ? "fest" : ""}"><button class="wh" data-a="irdia" data-d="${d}">${F.diaSemana(d)} ${F.corta(d).slice(0, 5)}${fe ? `<span class="festtag">FESTIVO${fe === "completo" ? "" : " " + fe.toUpperCase()}</span>` : ""}</button>
     ${rs.map(c => `<div class="we ${(c.entrega_hora || "") > "14" ? "pm" : "am"}">${esc(c.entrega_hora || "")}h ${esc(c.modelo)}<br><b>${esc((c.cliente || "").toUpperCase())}</b></div>`).join("") || `<div class="wfree">${fe === "completo" ? "FESTIVO" : "Sin entregas"}</div>`}</div>`; }).join("")}</div>`;
  }
  const [L, prepDia] = await Promise.all([db.cochesEntrega(S.pday, S.pday), db.cochesPrepDia(S.pday)]);
  const EX = prepDia.filter(esExpo), SE = prepDia.filter(sinEnt), conPrep = [...L.filter(c => c.prep_dia), ...EX, ...SE].map(c => c.id);
  const [SG, T, PD, wa] = await Promise.all([db.seguros(L.map(c => c.id)), db.tareas(conPrep), db.pendientes(), esAdmin() ? pendWA() : null]);
  const PDa = PD.filter(p => !p.cerrado);
  S.cache.plan = { L };
  const sg = id => (SG.find(x => x.coche_id === id) || {}).valor || "ACTIVAR";
  const prepCell = c => { if (!c.prep_dia) return ""; if (c.prep_dia > F.hoy() && !progreso(c, T).d) return `<span class="badge b-pend">Se prepara el ${F.corta(c.prep_dia)}</span>`; const [e, cls] = estado(c, T, PDa); return `<span class="badge ${cls}">${e}${e === "En curso" ? " · " + progreso(c, T).p + "%" : ""}</span>${faltan(c, T).length ? ' <span class="badge b-yel">Accesorio pdte.</span>' : ""}`; };
  const fila = (c, cls) => `<tr class="${cls} cita"><td class="h">${esc(c.entrega_hora || "")}h</td><td data-l="Modelo">${esc(c.modelo)} ${motorBadge(c)}</td><td data-l="Bastidor"><b>${esc(bast8(c))}</b> ${campaBadge(c)}</td><td data-l="Matrícula">${c.matricula ? `<b>${esc(c.matricula)}</b>` : '<span class="koc">—</span>'}</td><td class="cli" data-l="Cliente"><b>${esc(c.cliente)}</b>${c.manual && !c.or_num ? ' <span class="badge b-pend">Manual · sin OR</span>' : ""}</td><td data-l="Vendedor">${esc(c.comercial || "—")}</td>
   <td data-l="Seguro">${seg ? `<select class="segsel ${segClase(sg(c.id))}" data-a="seg" data-id="${c.id}">${[...new Set([...SEGUROS, sg(c.id)])].map(x => `<option ${x === sg(c.id) ? "selected" : ""}>${esc(x)}</option>`).join("")}<option value="__otro">Escribir otra cosa…</option></select>` : `<span class="sg ${segClase(sg(c.id))}">${esc(sg(c.id))}</span>`}</td>
   <td data-l="Observ.">${[...notas(c).map(n => `<span class="badge" style="background:#fff;color:var(--bad);border:1px solid #f5c2c8">${esc(n)}</span>`), esRenting(c) ? etiquetasTipo(c).trim() : ""].join(" ")}</td><td data-l="Preparación">${prepCell(c)}</td><td class="docsc" data-l="Documentos">${botonDoc(c.doc_or, "OR")}${botonDoc(c.doc_permiso, "Permiso")}</td><td class="pencell">${edit ? lapiz("editar", c.id, "Cambiar día, hora o datos") : ""}</td></tr>`;
  const fe = estadoDia(S.pday);
  const turno = t => { const pm = t === "TARDE", dentro = h => pm ? (h || "") > "14" : (h || "") <= "14"; const rs = L.filter(c => dentro(c.entrega_hora));
    const cab = `<tr class="turno ${pm ? "pm" : "am"}"><td colspan="11">${pm ? "TARDE · 16:30 – 18:15h" : "MAÑANA · 09:00 – 12:30h"}</td></tr>`;
    if (fe === (pm ? "tarde" : "mañana")) return cab + `<tr class="festrow"><td colspan="11">FESTIVO${rs.length ? " · ojo, hay citas a esta hora" : ""}</td></tr>` + rs.map(c => fila(c, "festrow2")).join("");
    const hs = [...new Set([...SLOTS[t], ...rs.map(c => c.entrega_hora)])].sort((a, b) => (a || "").localeCompare(b || "")); let z = 0;
    return cab + hs.map(h => { const xs = rs.filter(c => c.entrega_hora === h);
      const bl = bloqueoEn(S.pday, h);
      if (!xs.length && bl && hs.find(x => bloqueoEn(S.pday, x) === bl) !== h) return "";   // un bloqueo = una sola franja
      if (!xs.length) return bl ? `<tr class="bloq"><td colspan="11"><div class="bloqc"><b>BLOQUEADO</b><span>${esc(bl.motivo)} · ${bl.desde}–${bl.hasta}</span>${edit ? `${botonX("quitarBloqueo", `data-f="${S.pday}" data-i="${bloqueosDe(S.pday).indexOf(bl)}"`, "Quitar bloqueo")}` : ""}</div></td></tr>` : `<tr class="free ${pm ? "pm" : "am"}${z++ % 2 ? "2" : "1"}"><td>${h}h</td><td colspan="10">Libre</td></tr>`;
      return (bl ? `<tr class="bloqojo"><td colspan="11">Ojo: hora bloqueada (${esc(bl.motivo)}) y hay cita</td></tr>` : "") + xs.map(c => fila(c, (pm ? "pm" : "am") + (z++ % 2 ? "2" : "1"))).join(""); }).join(""); };
  const tabla = `<table><tr><th>Hora</th><th>Modelo</th><th>Bastidor</th><th>Matrícula</th><th>Cliente</th><th>Vendedor</th><th>Seguro</th><th>Observaciones</th><th>Preparación</th><th>Documentos</th><th></th></tr>${turno("MAÑANA")}${turno("TARDE")}</table>`;
  const expoHTML = EX.map(c => { const [e, cls] = estado(c, T, PDa); return `<div class="expofila"><b>REPASAR EXPOSICIÓN</b><span>${TAREAS_EXPO.join(" · ")}</span><span class="badge ${cls}">${e}${c.fin_at ? " · " + esc(P(c.fin_por).iniciales) + " " + F.horaDe(c.fin_at) : ""}</span>${edit ? botonX("borrarCoche", `data-id="${c.id}"`, "Quitar") : ""}</div>`; }).join("");
  const seHTML = SE.map(c => sinEntFila(c, T, PDa, false, edit)).join("");
  if (innerWidth < 760) {   // móvil: fichas pequeñas
    const ficha = c => `<div class="fm"><div class="fm1"><b>${esc(c.entrega_hora || "")}h</b><span>${esc(c.modelo)}</span>${motorBadge(c)}${edit ? lapiz("editar", c.id) : ""}</div>
      <div class="fmc">${esc(c.cliente)}</div>
      <div class="fm2"><span>Bastidor <b>${esc(bast8(c))}</b></span><span>Matrícula <b>${esc(c.matricula || "—")}</b></span><span>${esc(COMERCIALES[c.comercial] || c.comercial || "—")}</span></div>
      <div class="fm4">${prepCell(c)} ${campaBadge(c)}</div>
      <div class="fm3">${botonDoc(c.doc_or, "Ver OR")}${botonDoc(c.doc_permiso, "Ver permiso")}</div></div>`;
    const grupo = (t, pm) => { const rs = L.filter(c => pm ? (c.entrega_hora || "") > "14" : (c.entrega_hora || "") <= "14").sort((a, b) => (a.entrega_hora || "").localeCompare(b.entrega_hora || "")); const libres = SLOTS[t].filter(h => !rs.some(c => c.entrega_hora === h) && !bloqueoEn(S.pday, h)); const bls = bloqueosDe(S.pday).filter(b => pm ? b.hasta > "14" : b.desde < "14");
      return `<div class="fmt ${pm ? "pm" : "am"}">${t === "MAÑANA" ? "Mañana" : "Tarde"}${fe === (pm ? "tarde" : "mañana") ? " · FESTIVO" : ""}</div>${bls.map(b => `<div class="fmb"><b>BLOQUEADO</b><span>${esc(b.motivo)} · ${b.desde}–${b.hasta}</span></div>`).join("")}${rs.map(ficha).join("")}${libres.length && fe !== (pm ? "tarde" : "mañana") ? `<div class="fml">Libre: ${libres.join(" · ")}</div>` : ""}`; };
    const cuerpoM = fe === "finde" ? `<div class="empty"><b>Fin de semana</b></div>` : fe === "completo" && !L.length ? `<div class="festbig">FESTIVO<small>${esc(F.nombreFestivo(S.pday))}</small></div>` : grupo("MAÑANA", false) + grupo("TARDE", true);
    return headM + dnavM(`<b>${S.pday === F.hoy() ? "Hoy · " : ""}${F.diaSemana(S.pday)}</b><span>${F.corta(S.pday)}${fe && fe !== "finde" ? " · FESTIVO" : ""}</span>`, 1) + expoHTML + seHTML + cuerpoM;
  }
  const cuerpo = fe === "finde" ? `<div class="empty"><b>Fin de semana</b>Sin entregas</div>`
    : fe === "completo" ? `<div class="festbig">FESTIVO<small>${esc(F.nombreFestivo(S.pday))}</small></div>${L.length ? `<div class="note">Ojo: hay ${L.length} cita${L.length > 1 ? "s" : ""} puesta${L.length > 1 ? "s" : ""} este día.</div>` + tabla : ""}` : tabla;
  return head + `<div class="dnav"><button class="ghost" ${S.pday === F.hoy() ? "disabled" : ""} data-a="irdia" data-d="${F.hoy()}">Hoy</button><button class="arr" data-a="dmove" data-n="-1">‹</button><b>${F.diaSemana(S.pday)} ${F.corta(S.pday)}</b><button class="arr" data-a="dmove" data-n="1">›</button><input type="date" id="dpick" value="${S.pday}">${festSel(S.pday)}
  ${wa && wa.n ? `<button class="wapill" data-a="wv" data-k="wa">${wa.n} WhatsApp por enviar hoy</button>` : wa && wa.envHoy ? `<button class="wapill ok" data-a="wv" data-k="wa">✓ WhatsApp de hoy enviados (${wa.envHoy})</button>` : ""}</div>
  ${seg ? `<div class="note">Edu: la columna <b>Seguro</b> es tuya. Elige del desplegable o escribe lo que necesites.</div>` : ""}
  ${expoHTML}${seHTML}<div class="day ${fe === "completo" ? "festday" : ""}">${cuerpo}</div>`;
}
async function marcarFestivo(v) {
  const m = { ...(S.ajustes.festivos || {}) };
  const oficial = F.oficiales(+S.pday.slice(0, 4))[S.pday] || FESTIVOS.includes(S.pday);
  if (v === "laborable" && !oficial) delete m[S.pday]; else if (v === "completo" && oficial) delete m[S.pday]; else m[S.pday] = v;
  await intento(async () => { await db.guardarAjuste("festivos", m); S.ajustes.festivos = m; F.ponerFestivos(m); toast(v === "laborable" ? "Día laborable" : "Marcado FESTIVO" + (v === "completo" ? "" : " por la " + v)); render(); });
}
// ----- Horas bloqueadas (médico, reunión…) -----
const HORAS_B = ["08:00", "08:30", ...HORAS.filter(h => h < "13"), "13:00", "13:30", "14:00", "15:00", "16:00", ...HORAS.filter(h => h > "14"), "18:30", "19:00"].filter((h, i, a) => a.indexOf(h) === i).sort();
const bloqueosDe = d => ((S.ajustes.bloqueos || {})[d] || []);
const bloqueoEn = (d, h) => h && bloqueosDe(d).find(b => h >= b.desde && h < b.hasta);
function bloquear() {
  const d0 = F.laborable(S.pday) && S.pday >= F.hoy() ? S.pday : F.laborableSiguiente(F.hoy());
  const opts = (id, v) => `<select id="${id}">${HORAS_B.map(h => `<option ${h === v ? "selected" : ""}>${h}</option>`).join("")}</select>`;
  modal(`<h2>Bloquear horas</h2><p>Para que no se cite en ese tramo (médico, reunión…). Se ve en el planning en gris.</p>
  <label>Día</label>${diaSel("bd", d0)}
  <div class="two" style="margin:6px 0"><button class="ghost" data-a="bRapido" data-d="09:00" data-h="13:00">Toda la mañana</button><button class="ghost" data-a="bRapido" data-d="16:30" data-h="19:00">Toda la tarde</button><button class="ghost" data-a="bRapido" data-d="08:00" data-h="19:00">Todo el día</button></div>
  <div class="two"><div style="flex:1"><label>Desde</label>${opts("bdes", "09:00")}</div><div style="flex:1"><label>Hasta</label>${opts("bhas", "11:00")}</div></div>
  <label>Motivo</label><input id="bmot" placeholder="Médico, reunión, formación…">
  <div id="blis"></div>${btns("Bloquear", "guardarBloqueo")}`);
  const lista = () => { const L = bloqueosDe($("#bd").value); $("#blis").innerHTML = L.length ? `<div class="sec" style="margin-top:10px">Ya bloqueado ese día</div>${L.map((b, i) => `<div class="bloqli"><span><b>${b.desde}–${b.hasta}</b> ${esc(b.motivo || "")}</span>${botonX("quitarBloqueo", `data-f="${$("#bd").value}" data-i="${i}"`, "Quitar bloqueo")}</div>`).join("")}` : ""; };
  $("#bd").onchange = lista; lista();
}
async function guardarBloqueos(m) { await db.guardarAjuste("bloqueos", m); S.ajustes.bloqueos = m; }
const diaSel = (id, val) => `<select id="${id}">${[...new Set([val, ...F.siguientesLaborables(F.hoy(), 40)])].filter(Boolean).sort().map(d => `<option value="${d}" ${d === val ? "selected" : ""}>${F.diaSemana(d)} ${F.corta(d)}${F.festivo(d) ? " · FESTIVO " + F.festivo(d).toUpperCase() : ""}</option>`).join("")}</select>`;
const horaSel = (id, val) => `<select id="${id}"><optgroup label="Mañana">${SLOTS.MAÑANA.map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}</optgroup><optgroup label="Tarde">${SLOTS.TARDE.map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}</optgroup><optgroup label="Otras">${[...new Set([...HORAS.filter(h => !SLOTS.MAÑANA.includes(h) && !SLOTS.TARDE.includes(h)), ...(val && !HORAS.includes(val) ? [val] : [])])].sort().map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}<option value="__otra">Otra hora…</option></optgroup></select>`;
const comSel = (id, val) => `<select id="${id}"><option value="">—</option>${Object.entries(COMERCIALES).map(([k, v]) => `<option value="${k}" ${k === val ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
const modeloIn = (id, v) => `<input id="${id}" list="modelos" value="${esc(v || "")}" placeholder="Empieza a escribir…"><datalist id="modelos">${MODELOS.map(m => `<option value="${m}">`).join("")}</datalist>`;
const motorSel = (id, v) => `<select id="${id}">${Object.entries(MOTOR).map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("")}</select>`;
const tipoSel = (id, v) => `<select id="${id}">${TIPOS.map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("")}</select>`;
const mismoDia = `<label class="chkl"><input type="checkbox" id="same"> Preparar el mismo día de la entrega (añade HACER 1º)</label>`;
const prepPara = (fecha, same) => same ? fecha : F.laborableAnterior(fecha);
function avisoPrep(fid, oid) {
  const hid = fid.replace(/d$/, "h");
  const f = () => { const v = $("#" + fid).value, sm = $("#same")?.checked, bl = bloqueoEn(v, $("#" + hid)?.value);
    $("#" + oid).innerHTML = `Se prepara el <b>${F.diaSemana(prepPara(v, sm))} ${F.corta(prepPara(v, sm))}</b>` + (bl ? `<div class="bloqaviso">Esa hora está bloqueada: <b>${esc(bl.motivo)}</b> (${bl.desde}–${bl.hasta})</div>` : ""); };
  if ($("#" + hid)) $("#" + hid).addEventListener("change", f);
  $("#" + fid).onchange = f; if ($("#same")) $("#same").onchange = () => { const o = $("#notas"); if (o) { const v = o.value.replace(/HACER 1º,?\s*/, ""); o.value = $("#same").checked ? "HACER 1º" + (v ? ", " + v : "") : v; } f(); }; f();
}
async function editarCita(id) {
  const c = S.cache.plan.L.find(x => x.id === id);
  modal(`<h2>Editar cita</h2><p>${esc(c.modelo)} · ${esc(c.cliente)}${c.or_num ? " · OR " + esc(c.or_num) : ""}</p>
  <div class="two"><div style="flex:1.4"><label>Día</label>${diaSel("ed", c.entrega_fecha)}</div><div style="flex:1"><label>Hora</label>${horaSel("eh", c.entrega_hora)}</div></div>${mismoDia}
  <div class="two"><div style="flex:1"><label>Cliente</label><input id="ec" value="${esc(c.cliente)}"></div><div style="flex:1"><label>Modelo</label>${modeloIn("em", c.modelo)}</div></div>
  <div class="two"><div style="flex:1"><label>Motor</label>${motorSel("emo", c.motor)}</div><div style="flex:1"><label>Comercial</label>${comSel("ev", c.comercial)}</div></div>
  <div class="two"><div style="flex:1"><label>Teléfono (para WhatsApp)</label><input id="et" value="${esc(c.telefono || "")}"></div><div style="flex:1"><label>Matrícula</label><input id="emat" value="${esc(c.matricula || "")}"></div></div>
  <div class="two"><div style="flex:1.4"><label>Bastidor</label><input id="eb" value="${esc(c.bastidor || "")}"></div><div style="flex:1"><label>Nº OR</label><input id="eor" value="${esc(c.or_num || "")}"></div></div>
  <label>Accesorios (separados por ;)</label><input id="eac" value="${esc((c.accesorios || []).join("; "))}">
  ${esRenting(c) ? `<label class="chkl"><input type="checkbox" id="epost" ${c.paquete_postal ? "checked" : ""}> Paquete postal recibido (permiso y placas)</label>` : ""}
  <label>Observaciones · las ven los chicos arriba en rojo</label><input id="notas" value="${esc(c.notas || "")}">
  <button class="linkb" data-a="verCambios" data-id="${c.id}">Ver cambios de este coche</button>
  <div class="note" id="ep" style="margin-bottom:10px"></div>
  <div class="two"><button class="btn grey" data-a="quitarPlanning" data-id="${id}">Quitar del planning</button><button class="btn redf" data-a="guardarCita" data-id="${id}">Guardar</button></div>`, true);
  avisoPrep("ed", "ep");
}
async function guardarCita(id) {
  const c = S.cache.plan.L.find(x => x.id === id), f = $("#ed").value, same = $("#same").checked;
  const patch = { entrega_fecha: f, entrega_hora: $("#eh").value, prep_dia: prepPara(f, same), cliente: $("#ec").value.trim().toUpperCase(), modelo: $("#em").value.trim(), comercial: $("#ev").value, notas: $("#notas").value.trim(), telefono: $("#et").value.replace(/\s/g, "") || null, matricula: $("#emat").value.replace(/\s/g, "").toUpperCase() || null };
  Object.assign(patch, { motor: $("#emo").value, motor_ok: true });   // guardado a mano: el motor queda confirmado
  if ($("#epost")) patch.paquete_postal = $("#epost").checked;
  Object.assign(patch, { bastidor: $("#eb").value.replace(/\s/g, "").toUpperCase() || null, or_num: $("#eor").value.trim() || null, accesorios: $("#eac").value.split(";").map(x => x.trim()).filter(Boolean) });
  const finAntes = !!c.fin_at; leerExtras(c, patch);
  if (finAntes && f !== c.entrega_fecha) { patch.repaso_de = c.prep_dia; patch.fin_at = null; patch.fin_por = null; }
  await intento(async () => { await db.cambiarCoche(id, patch); await marcarRevisar(id, []); cerrar(); toast(patch.repaso_de ? "Guardado. Saldrá como SOLO REPASAR" : "Cita guardada"); render(); });
}

// ----- Campa (Excel de Antonio Garrido): ¿está el coche físicamente aquí? -----
const campa = () => S.ajustes.campa || null;
function enCampa(c) {
  const k = campa(); if (!k || (!c.bastidor && !c.matricula)) return null;
  if (c.bastidor && k.vins.some(v => v === c.bastidor || (c.bastidor.length >= 8 && v.endsWith(c.bastidor.slice(-8))))) return true;
  if (c.matricula && k.mats.includes(c.matricula)) return true;
  return false;
}
const campaBadge = c => { const e = enCampa(c); return e === null ? "" : e ? '<span class="badge b-campa">En campa</span>' : '<span class="badge b-nocampa">No está en campa</span>'; };
async function subirCampa(f) {
  await intento(async () => {
    const XLSX = await new Promise((ok, ko) => { if (window.XLSX) return ok(window.XLSX); const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"; sc.onload = () => ok(window.XLSX); sc.onerror = () => ko(new Error("no se pudo cargar el lector de Excel")); document.head.appendChild(sc); });
    const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
    const vins = new Set(), mats = new Set();
    wb.SheetNames.forEach(n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false }).forEach(fila => fila.forEach(v => {
      const t = String(v || "").toUpperCase().replace(/[\s.\-]/g, "");
      (t.match(/[A-HJ-NPR-Z0-9]{17}/g) || []).forEach(x => vins.add(x));
      (t.match(/\d{4}[BCDFGHJKLMNPRSTVWXYZ]{3}/g) || []).forEach(x => mats.add(x));
    })));
    if (!vins.size && !mats.size) throw new Error("no he encontrado bastidores ni matrículas en ese Excel");
    const k = { at: new Date().toISOString(), vins: [...vins], mats: [...mats] };   // solo bastidores y matrículas, nada más
    await db.guardarAjuste("campa", k); S.ajustes.campa = k;
    toast(`Campa actualizada: ${vins.size} bastidores`); render();
  }, "Excel de campa");
}

// Una sola vez: los clientes ya guardados pasan a «Apellido1 Apellido2 Nombre» (los metidos a mano se dejan como se escribieron)
async function nombresAApellidos() {
  const L = await db.cochesNombres(); let n = 0;
  const hecho = !!S.ajustes.apellidos;                         // la 1ª pasada (v56) ya ordenó los leídos de documentos
  for (const c of L) { if (!c.cliente) continue; const x = !hecho && !c.manual ? apellidosPrimero(c.cliente) : ordenNombre(c.cliente);
    if (x !== c.cliente) { await db.cambiarCoche(c.id, { cliente: x }); n++; } }
  await db.guardarAjuste("apellidos", S.ajustes.apellidos || new Date().toISOString()); await db.guardarAjuste("apellidos2", new Date().toISOString()); S.ajustes.apellidos = S.ajustes.apellidos2 = true;
  if (n) { toast(`${n} clientes ordenados por apellidos`); render(); }
}
// ----- Simulación: coches de prueba (solo existen con sim = true) -----
async function crearSimulacion() {
  if (!F.enSim()) return;
  const H = F.hoy(), A1 = F.laborableAnterior(H), A2 = F.laborableAnterior(A1), A3 = F.laborableAnterior(A2), M = F.laborableSiguiente(H), M2 = F.laborableSiguiente(M);
  // 1) fuera los coches de prueba anteriores
  for (const c of await db.cochesNombres()) await db.borrarCoche(c.id);
  // 2) un PDF de muestra para «Ver OR» y «Ver permiso»
  const { PDFDocument, StandardFonts } = await pdfLib();
  const hoja = async t => { const d = await PDFDocument.create(), pg = d.addPage([595, 842]), f = await d.embedFont(StandardFonts.HelveticaBold);
    pg.drawText(t, { x: 60, y: 760, size: 26, font: f }); pg.drawText("Documento de prueba de la simulacion", { x: 60, y: 720, size: 14, font: f }); return new Blob([await d.save()], { type: "application/pdf" }); };
  await db.subirDoc("sim/or.pdf", await hoja("ORDEN DE REPARACION (SIMULACION)"), "application/pdf");
  await db.subirDoc("sim/permiso.pdf", await hoja("PERMISO DE CIRCULACION (SIMULACION)"), "application/pdf");
  const at = (d, h) => new Date(`${d}T${h}:00`).toISOString();
  const chicos = Object.entries(S.gente || {}).filter(([, g]) => g.rol === "prep").map(([id]) => id), quien = i => chicos.length ? chicos[i % chicos.length] : S.uid;
  let n = 0; const vin = () => "JTDSIMU" + String(Date.now() % 1e6).padStart(6, "0") + String(++n).padStart(4, "0");
  const base = (cli, mod, com, extra) => ({ tipo: "entrega", cliente: cli, modelo: mod, motor: "normal", motor_ok: true, bastidor: vin(), comercial: com, or_num: "9" + String(Date.now() % 10000).padStart(4, "0") + n,
    telefono: "6" + String(10000000 + n * 1234567).slice(0, 8), doc_or: "sim/or.pdf", doc_permiso: "sim/permiso.pdf", matricula: (1000 + n) + " MZX", accesorios: [], ...extra });
  const L = [
    // entregados hace 2 días: les toca la encuesta hoy
    base("LÓPEZ RUIZ ANA", "Yaris Cross", "FRAN", { prep_dia: A3, entrega_fecha: A2, entrega_hora: "10:00", fin_at: at(A3, "12:10"), entregado: true, wa_recordatorio: at(A3, "18:30") }),
    base("MORENO DÍAZ PABLO", "Corolla", "GEMA", { prep_dia: A3, entrega_fecha: A2, entrega_hora: "12:00", fin_at: at(A3, "13:00"), entregado: true, wa_recordatorio: at(A3, "18:31"), accesorios: ["PROTECTOR MALETERO"] }),
    base("ROMERO GIL LUCÍA", "C-HR", "JUAN", { prep_dia: A3, entrega_fecha: A2, entrega_hora: "17:00", fin_at: at(A3, "11:20"), entregado: true, wa_recordatorio: at(A3, "18:32") }),
    // entregados ayer
    base("NAVARRO SOTO JAVIER", "RAV4", "PAYAN", { prep_dia: A2, entrega_fecha: A1, entrega_hora: "09:30", fin_at: at(A2, "10:40"), entregado: true, wa_recordatorio: at(A2, "18:30") }),
    base("CASTRO VEGA ELENA", "Aygo X", "PEPA", { prep_dia: A2, entrega_fecha: A1, entrega_hora: "16:30", fin_at: at(A2, "12:00"), entregado: true, wa_recordatorio: at(A2, "18:31") }),
    // hoy: ya preparados ayer (terminados) y dos que se terminan hoy por la mañana
    base("RUBIO MARÍN CARLOS", "Corolla Touring Sports", "JAIME", { prep_dia: A1, entrega_fecha: H, entrega_hora: "09:00", fin_at: at(A1, "11:00"), wa_recordatorio: at(A1, "18:30") }),
    base("ORTEGA PRIETO SARA", "Yaris", "MARMOL", { prep_dia: A1, entrega_fecha: H, entrega_hora: "10:30", fin_at: at(A1, "12:30"), wa_recordatorio: at(A1, "18:31"), accesorios: ["ALFOMBRILLAS"] }),
    base("DELGADO CANO RAÚL", "C-HR+", "CARLOS", { prep_dia: A1, entrega_fecha: H, entrega_hora: "12:00", fin_at: at(A1, "13:40"), wa_recordatorio: at(A1, "18:32"), renting: "KINTO", tipo: "renting" }),
    base("MÉNDEZ PASCUAL ISABEL", "Corolla Cross", "PABLO", { prep_dia: A1, entrega_fecha: H, entrega_hora: "16:30", fin_at: at(A1, "14:10"), wa_recordatorio: at(A1, "18:33"), accesorios: ["PROTECTOR DE ASIENTOS", "TORNILLOS ANTIRROBO"] }),
    base("SANTOS IGLESIAS MARIO", "Yaris Cross", "ESPERANZA", { prep_dia: A1, entrega_fecha: H, entrega_hora: "18:00", fin_at: at(A1, "14:40"), wa_recordatorio: at(A1, "18:34"), notas: "Cliente con prisa: dejar el coche en la puerta" }),
    // mañana: se preparan hoy y hay que mandarles el recordatorio
    base("FUENTES LEÓN ANTONIO", "RAV4", "FRAN", { prep_dia: H, entrega_fecha: M, entrega_hora: "09:00", accesorios: ["BOLA DE REMOLQUE"], bola_homologar: true }),
    base("CABRERA ROJAS MARTA", "Corolla", "GEMA", { prep_dia: H, entrega_fecha: M, entrega_hora: "10:00", accesorios: ["CRISTALES OSCURECIDOS"] }),
    base("VARGAS MOLINA DIEGO", "bZ4X", "JUAN", { prep_dia: H, entrega_fecha: M, entrega_hora: "11:30", motor: "electrico" }),
    base("HERRERA CALVO NURIA", "C-HR", "VARU", { prep_dia: H, entrega_fecha: M, entrega_hora: "16:30", renting: "KINTO", tipo: "renting" }),
    base("GALLEGO PEÑA SERGIO", "Yaris", "PAYAN", { prep_dia: H, entrega_fecha: M, entrega_hora: "19:00", accesorios: ["PROTECTOR MALETERO"] }),
    // pasado mañana
    base("LOZANO RAMOS BEATRIZ", "Aygo X", "PEPA", { prep_dia: M, entrega_fecha: M2, entrega_hora: "10:00" }),
    base("PIZARRO NIETO ÁLVARO", "Corolla Sedan", "CARLOS", { prep_dia: M, entrega_fecha: M2, entrega_hora: "12:00", motor: "enchufable" }),
    base("BRAVO SERRANO ROCÍO", "C-HR+", "JAIME", { prep_dia: M, entrega_fecha: M2, entrega_hora: "17:00" }),
    // por citar: dos listos, uno sin permiso, uno sin teléfono y uno con bola sin decidir (salen en Conflictos)
    base("CAMPOS REYES MANUEL", "Yaris Cross", "MARMOL", {}),
    base("VIDAL ARIAS SONIA", "Corolla Cross", "ESPERANZA", {}),
    base("PARRA CORTÉS RUBÉN", "RAV4", "PABLO", { doc_permiso: null, matricula: null }),
    base("MEDINA GUERRERO PILAR", "Yaris", "FRAN", { telefono: null }),
    base("SÁEZ MONTERO IVÁN", "Hilux", "GEMA", { accesorios: ["BOLA DE REMOLQUE"], bola_homologar: null }),
    // sin entrega: demo y sustitutivo para preparar hoy
    { tipo: "demo", manual: true, cliente: "DEMO · SIN ENTREGA", modelo: "C-HR+", motor: "enchufable", motor_ok: true, bastidor: vin(), prep_dia: H },
    { tipo: "sustitutivo", manual: true, cliente: "SUSTITUTIVO · SIN ENTREGA", modelo: "Yaris", motor: "normal", motor_ok: true, bastidor: vin(), prep_dia: M },
    // taxis de Malaver
    { ...base("TAXI MALAVER 1", "Corolla Sedan", "MALAVER", { doc_permiso: null, matricula: null, telefono: null }), tipo: "taxi", taxi_cierre: true, taxi_or: true, prep_dia: H },
    { ...base("TAXI MALAVER 2", "Corolla Sedan", "MALAVER", { doc_permiso: null, matricula: null, telefono: null }), tipo: "taxi", taxi_cierre: true, prep_dia: M2 },
    // taxi que entrego yo: ya lavado, esperando cita en Citas pendientes
    { ...base("RUIZ TAXISTA JOSÉ", "Corolla Sedan", "MALAVER", { matricula: null, doc_permiso: null }), tipo: "taxi", taxi_cierre: true, taxi_or: true, prep_dia: A2, fin_at: at(A2, "11:30"), taxi_malaver: A1, taxi_vuelta: H, _yo: true }
  ];
  let hechos = 0;
  const yo = [];
  for (const o of L) { const esYo = o._yo; delete o._yo; if (o.fin_at && !o.fin_por) o.fin_por = quien(hechos); const c = await db.crearCoche(o); if (esYo && c) yo.push(c.id); hechos++; }
  if (yo.length) { const T = [...new Set([...(S.ajustes.taxiYo || []), ...yo])]; await db.guardarAjuste("taxiYo", T); S.ajustes.taxiYo = T; }
  return hechos;
}
// Mensajes claros para errores de la base de datos
const errorBD = e => /coches_or_num_key/.test(e && e.message || "") ? "Esa OR ya está en la web real. Para subirla también en la simulación, ejecuta en Supabase el archivo 10_or_simulacion.sql" : null;
// ----- Conflictos: lo que quedó por resolver al subir documentos -----
async function datosConf() {
  const [L0, prox] = await Promise.all([db.cochesPorCitar(), db.cochesEntrega(F.hoy(), F.sumar(F.hoy(), 60))]);
  const L = [...new Map(L0.concat(prox).map(c => [c.id, c])).values()];
  const noDup = new Set(S.ajustes.noDuplicados || []);
  const dups = posiblesDuplicados(L0.filter(c => c.tipo !== "taxi" && !esExpo(c))).filter(([a, b]) => !noDup.has([a.id, b.id].sort((x, y) => x - y).join("-")));
  const bolas = L.filter(c => c.bola_homologar === null && (c.accesorios || []).some(a => /BOLA|ENGANCHE|REMOLQUE/i.test(a)));
  const ids = Object.keys(S.ajustes.revisar || {}).map(Number).filter(id => (S.ajustes.revisar[id] || []).length);
  const rev = ids.length ? (await db.cochesIds(ids)).filter(c => !c.wa_encuesta) : [];
  const sinTel = L.filter(c => faltaTel(c) && !rev.some(r => r.id === c.id));
  return { dups, bolas, rev, sinTel, n: dups.length + bolas.length + rev.length + sinTel.length };
}
function pintarConfMenu() { const b = $('.side [data-k="conf"]'); if (b) b.innerHTML = "Conflictos" + (S.nConf ? ` <span class="confn">! ${S.nConf}</span>` : ""); }
async function webConf() {
  const d = await datosConf(); S.nConf = d.n; pintarConfMenu();
  const caja = (tit, L) => L.length ? `<div class="confsec"><h3>${tit} <span>${L.length}</span></h3>${L.join("")}</div>` : "";
  const fila = (txt, botones) => `<div class="confrow"><div class="conft">${txt}</div><div class="acts2">${botones}</div></div>`;
  const coche = (c, que) => `<div class="confc"><b>${esc(c.cliente)}</b><span>${esc(c.modelo)} · bastidor ${esc(bast8(c))}${c.or_num ? " · OR " + esc(c.or_num) : ""}${c.matricula ? " · " + esc(c.matricula) : ""}</span>${que ? `<small>${que}</small>` : ""}</div>`;
  const docs = c => `${c.doc_or ? `<button class="vdoc ok" data-a="doc" data-p="${esc(c.doc_or)}">Ver OR</button>` : ""}${c.doc_permiso ? `<button class="vdoc ok" data-a="doc" data-p="${esc(c.doc_permiso)}">Ver permiso</button>` : ""}`;
  return `<div class="top"><h1>Conflictos</h1><button class="ghost" data-a="wv" data-k="band">← Citas pendientes</button></div>
  ${d.n ? `<div class="note">Lo que no se pudo decidir solo al subir los documentos. Resuélvelo cuando lo sepas: al resolverlo desaparece de aquí.</div>` : `<div class="confok">✓ No hay nada pendiente de resolver</div>`}
  ${caja("¿Es el mismo coche?", d.dups.map(([a, b]) => `<div class="confpar">${fila(coche(a), docs(a))}${fila(coche(b), docs(b))}<div class="confq"><span>¿Son el mismo coche?</span><button class="addb okb2" data-a="unir" data-id="${a.id}" data-b="${b.id}">Sí, unir</button><button class="ghost" data-a="noUnir" data-id="${a.id}" data-b="${b.id}">No, son distintos</button></div></div>`))}
  ${caja("Datos de la OR por comprobar", d.rev.map(c => fila(coche(c, (S.ajustes.revisar[c.id] || []).map(x => "⚠ " + esc(x.txt)).join("<br>")),
    `${docs(c)}<button class="ghost" data-a="editarDatos" data-id="${c.id}">Corregir</button><button class="addb okb2" data-a="revOk" data-id="${c.id}">Está bien</button>`)))}
  ${caja("¿Se homologa la bola?", d.bolas.map(c => fila(coche(c, esc((c.accesorios || []).filter(x => /BOLA|ENGANCHE|REMOLQUE/i.test(x)).join(", "))), `${docs(c)}<button class="addb okb2" data-a="bola" data-id="${c.id}" data-v="1">Sí</button><button class="ghost" data-a="bola" data-id="${c.id}" data-v="0">No</button>`)))}
  ${caja("Sin teléfono", d.sinTel.map(c => fila(coche(c), `<button class="addb okb2" data-a="telOR" data-id="${c.id}">Buscar en la OR o añadirlo</button>`)))}`;
}
// ----- Citas pendientes -----
const sinAcentos = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
// Nombres compuestos y abreviaturas: Mª Carmen = María Carmen = Maricarmen
const nombreNormal = s => sinAcentos(s).replace(/\bM[ªA]?\s*\.\s*|\bMª\s*/g, "MARIA ").replace(/\bMARI(?=(CARMEN|JOSE|LUZ|ANGELES|SOL|PAZ|CRUZ|NIEVES|ISABEL|TERE|TERESA|PILAR|LOLA|JESUS)\b)/g, "MARIA ").replace(/\bJOSEMA\b/g, "JOSE MARIA").replace(/\bJUANMA\b/g, "JUAN MANUEL");
const palabras = s => nombreNormal(s).replace(/[^A-Z ]/g, " ").split(/\s+/).filter(w => w.length >= 3 && !["DEL", "LOS", "LAS", "SRA", "SR"].includes(w));
// Mismo cliente: 2 apellidos iguales; o 1 apellido igual cuando uno de los dos solo trae uno y los nombres de pila encajan (Carmen ⊂ María Carmen)
function mismoCliente(a, b) {
  const A = palabras(a), B = palabras(b); if (!A.length || !B.length) return false;
  const apA = A.filter(w => !NOMBRES_PILA.has(w)), apB = B.filter(w => !NOMBRES_PILA.has(w));
  const apComunes = apA.filter(w => apB.includes(w));
  if (apComunes.length >= 2) return true;
  if (apComunes.length === 1 && (apA.length < 2 || apB.length < 2)) {
    const pA = A.filter(w => NOMBRES_PILA.has(w)), pB = B.filter(w => NOMBRES_PILA.has(w));
    if (!pA.length || !pB.length) return true;
    return pA.every(w => pB.includes(w)) || pB.every(w => pA.includes(w));
  }
  return false;
}
function posiblesDuplicados(L) {
  const P = [];
  L.forEach(a => L.forEach(b => {
    if (a.id >= b.id) return;
    const docsDistintos = (a.doc_or && !a.doc_permiso && b.doc_permiso && !b.doc_or) || (b.doc_or && !b.doc_permiso && a.doc_permiso && !a.doc_or);
    const mismoBast = a.chasis6 && a.chasis6 === b.chasis6;
    if (mismoBast || (docsDistintos && mismoCliente(a.cliente, b.cliente))) P.push(a.doc_or ? [a, b] : [b, a]);
  }));
  return P;
}
const norm = t => (t || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const COLS_BAND = {
  modelo: { t: "Modelo", val: c => c.modelo || "" }, bastidor: { t: "Bastidor", val: c => c.bastidor ? bast8(c) : "" }, matricula: { t: "Matrícula", val: c => c.matricula || "" },
  cliente: { t: "Cliente", val: c => c.cliente || "" }, comercial: { t: "Comercial", val: c => COMERCIALES[c.comercial] || c.comercial || "" },
  docor: { t: "OR", val: c => c.doc_or ? "Subida" : "Falta" },
  permiso: { t: "Permiso", val: c => c.doc_permiso ? "Subido" : c.matricula ? "Solo matrícula" : "Falta" }, acc: { t: "Accesorios", val: c => accesoriosDe(c).map(x => x.a).join(", ") + (c.marcacar ? " Marcacar" : "") },
  lavado: { t: "Lavado", val: c => c.fin_at ? "Lavado" : c.prep_dia ? "Se prepara" : "Sin mandar" }
};
async function webBandeja() {
  const [L0, prox] = await Promise.all([db.cochesPorCitar(), db.cochesEntrega(F.hoy(), F.sumar(F.hoy(), 60))]);
  // Arriba: los que tienen OR y matrícula (por permiso o escrita a mano), porque hay que citarlos ya
  const listo = c => !!(c.doc_or && (c.doc_permiso || c.matricula)) && !sinEnt(c);
  // Demo, expo y sustitutivos sin entrega van en la misma lista (se ven en la columna Tipo); al terminarlos desaparecen
  const yo = new Set(S.ajustes.taxiYo || []);             // taxis que entrego yo: esperan aquí la cita
  const L1 = L0.filter(c => (c.tipo !== "taxi" || yo.has(c.id)) && !esExpo(c) && !(sinEnt(c) && c.fin_at)).sort((a, b) => (listo(b) - listo(a)) || b.id - a.id);
  // Filtros por columna y orden al pulsar la cabecera
  const fil = S.bandFil || {}, ord = S.bandOrd;
  const L = L1.filter(c => Object.entries(fil).every(([k, v]) => !v || COLS_BAND[k].val(c) === v));
  if (ord) L.sort((a, b) => { const x = COLS_BAND[ord.k].val(a), y = COLS_BAND[ord.k].val(b); return (x === y ? 0 : x === "" ? 1 : y === "" ? -1 : x.localeCompare(y, "es", { numeric: true })) * ord.d; });
  const T = await db.tareas(L.filter(c => c.prep_dia).map(c => c.id));
  const lavado = c => c.fin_at ? `<span class="badge b-ok">Lavado ✓ ${F.corta(c.fin_at.slice(0, 10)).slice(0, 5)}</span>` : c.prep_dia ? (progreso(c, T).d ? `<span class="badge b-curso">Preparando ${F.corta(c.prep_dia).slice(0, 5)}</span>` : `<button class="badge b-pend" style="border:0;cursor:pointer" data-a="prepararYa" data-id="${c.id}" title="Cambiar el día o quitarlo">Se prepara ${F.corta(c.prep_dia).slice(0, 5)} ✎</button>`) : `<button class="ghost prepb" data-a="prepararYa" data-id="${c.id}">Preparar ya</button>`;
  const k = campa();
  S.cache.band = { L };
  const cf = await datosConf(); S.nConf = cf.n; pintarConfMenu();
  const doc = (p, t) => `<button class="vdoc ok" data-a="doc" data-p="${esc(p)}">Ver ${t}</button>`;
  return `<div class="top"><h1>Citas pendientes</h1><label class="ghost campab">Subir Excel de campa<input type="file" id="fcampa" accept=".xlsx,.xls,.csv" style="display:none"></label></div>${zonaDocs()}
  ${k ? `<div class="note">Campa actualizada el ${F.fechaHoraDe(k.at)} · ${k.vins.length} coches en la lista</div>` : `<div class="note">Sube el Excel de vehículos en campa para saber qué coches están físicamente aquí.</div>`}
  <button class="confb ${cf.n ? "hay" : ""}" data-a="wv" data-k="conf">${cf.n ? `⚠ Conflictos <b>${cf.n}</b> · pendientes de resolver` : "✓ Conflictos · nada pendiente"}</button>
  ${Object.values(fil).some(Boolean) ? `<div class="note">Mostrando ${L.length} de ${L1.length} · <button class="linkb" style="display:inline;padding:0" data-a="bandLimpiar">Quitar filtros</button></div>` : ""}
  ${L1.length ? `<div class="day"><table class="tfil"><tr><th class="nro">Nº</th>${Object.entries(COLS_BAND).map(([k, d]) => { const vals = [...new Set(L1.map(c => COLS_BAND[k].val(c)))].sort((x, y) => (x || "~").localeCompare(y || "~", "es", { numeric: true }));
    return `<th class="hf ${fil[k] || (ord && ord.k === k) ? "on" : ""}"><span>${d.t}${ord && ord.k === k ? (ord.d > 0 ? " ▲" : " ▼") : ""} <i class="flecha">▾</i></span>${fil[k] ? `<small>${esc(fil[k] || "(vacío)")}</small>` : ""}
    <select class="hsel" data-k="${k}" title="Ordenar o filtrar ${d.t}"><option value="" selected disabled hidden></option><optgroup label="Ordenar"><option value="__az">A → Z</option><option value="__za">Z → A</option>${ord && ord.k === k ? '<option value="__sinorden">Orden normal</option>' : ""}</optgroup><optgroup label="Mostrar">${fil[k] ? '<option value="__todos">Todos (quitar filtro)</option>' : ""}${vals.map(v => `<option value="${esc(v)}">${esc(v || "(vacío)")}</option>`).join("")}</optgroup></select></th>`; }).join("")}<th></th></tr>
  ${L.map((c, i) => `<tr class="${i % 2 ? "z" : ""} cita"><td class="nro" data-l="Nº">${i + 1}</td><td data-l="Modelo">${esc(c.modelo)} ${motorBadge(c)}</td><td data-l="Bastidor"><b>${esc(bast8(c))}</b> ${campaBadge(c)}</td><td data-l="Matrícula">${c.matricula ? `<b>${esc(c.matricula)}</b>` : '<span class="koc">—</span>'}</td><td class="cli" data-l="Cliente"><b>${esc(c.cliente)}</b>${etiquetasTipo(c)}</td><td data-l="Comercial">${esc(COMERCIALES[c.comercial] || c.comercial || "—")}</td>
  <td data-l="OR">${c.doc_or ? doc(c.doc_or, "OR") : '<span class="xroja" title="Falta" aria-label="Falta">✕</span>'}</td><td data-l="Permiso">${c.doc_permiso ? doc(c.doc_permiso, "permiso") : c.matricula ? `<span class="okc">✓</span> ${esc(c.matricula)}` : (esRenting(c) ? '<span class="badge b-pend">Correo postal</span>' : '<span class="xroja" title="Falta" aria-label="Falta">✕</span>')}</td><td style="white-space:normal" data-l="Accesorios">${esc(accesoriosDe(c).map(x => x.a).join(", ") || "—")}${c.marcacar ? " · Marcacar" : ""}${(c.accesorios || []).some(esTramite) ? ' <span class="badge b-curso" title="Trámite, no accesorio">Toma taquimétrica</span>' : ""}</td>
  <td data-l="Lavado">${lavado(c)}</td><td><div class="acts2">${lapiz("editarDatos", c.id)}${sinEnt(c) ? '<span class="badge b-pur" title="No se cita: se prepara y desaparece al terminarlo">Sin cita</span>' : `<button class="addb" data-a="citar" data-id="${c.id}">Citar</button>`}${botonX("borrarCoche", `data-id="${c.id}"`, "Borrar coche")}</div></td></tr>`).join("") || '<tr><td colspan="13">Ningún coche con esos filtros</td></tr>'}</table></div>` : `<div class="empty"><b>Nada pendiente de cita</b>Todo lo recibido ya está citado</div>`}`;
}
function editarDatos(id) {
  const c = S.cache.band.L.find(x => x.id === id);
  modal(`<h2>Editar datos</h2><p>${c.or_num ? "OR " + esc(c.or_num) : "Sin OR"}${c.doc_permiso ? " · con permiso" : ""}</p>
  <div class="two"><div style="flex:1"><label>Cliente</label><input id="dc" value="${esc(c.cliente)}"></div><div style="flex:1"><label>Modelo</label>${modeloIn("dm", c.modelo)}</div></div>
  <div class="two"><div style="flex:1"><label>Motor</label>${motorSel("dmo", c.motor)}</div><div style="flex:1"><label>Tipo</label>${tipoSel("dt", c.tipo)}</div></div>
  <div class="two"><div style="flex:1.3"><label>Bastidor</label><input id="db" value="${esc(c.bastidor || "")}"></div><div style="flex:1"><label>Matrícula</label><input id="dmat" value="${esc(c.matricula || "")}"></div></div>
  <div class="two"><div style="flex:1"><label>Nº OR</label><input id="dor" value="${esc(c.or_num || "")}"></div><div style="flex:1"><label>Comercial</label>${comSel("dv", c.comercial)}</div></div>
  <label>Accesorios (separados por ;)</label><input id="dac" value="${esc((c.accesorios || []).join("; "))}">
  <div class="two"><div style="flex:1"><label>Teléfono</label><input id="dtel" value="${esc(c.telefono || "")}"></div><div style="flex:1"><label>Renting</label><input id="dr" value="${esc(c.renting || "")}" placeholder="KINTO, ARVAL…"></div></div>
  <label>Observaciones · las ven los chicos arriba en rojo</label><input id="dno" value="${esc(c.notas || "")}">
  <div class="two"><div style="flex:1"><label>Día de preparación (vacío = sin mandar)</label><input type="date" id="dpd" value="${esc(c.prep_dia || "")}"></div></div>
  <button class="linkb" data-a="verCambios" data-id="${c.id}">Ver cambios de este coche</button>
  <div class="two"><button class="btn grey" data-a="cerrar">Cancelar</button><button class="btn redf" data-a="guardarDatos" data-id="${id}">Guardar</button></div>`, true);
}
async function guardarDatos(id) {
  const c = S.cache.band.L.find(x => x.id === id);
  const p = { cliente: ordenNombre($("#dc").value.trim().toUpperCase()), modelo: $("#dm").value.trim(), motor: $("#dmo").value, tipo: $("#dt").value, bastidor: $("#db").value.replace(/\s/g, "").toUpperCase() || null, matricula: $("#dmat").value.replace(/\s/g, "").toUpperCase() || null, or_num: $("#dor").value.trim() || null, comercial: $("#dv").value || null, accesorios: $("#dac").value.split(";").map(x => x.trim()).filter(Boolean), telefono: $("#dtel").value.replace(/\s/g, "") || null, renting: $("#dr").value.trim().toUpperCase() || null };
  p.motor_ok = true;   // guardado a mano: el motor queda confirmado (no vuelve a preguntar PHEV/BEV)
  p.notas = $("#dno").value.trim() || null; p.prep_dia = $("#dpd").value || null; leerExtras(c, p);
  await intento(async () => { await db.cambiarCoche(id, p); await marcarRevisar(id, []); cerrar(); toast("Datos guardados"); render(); });
}
async function unir(aId, bId) {   // a se queda (la de la OR), b se borra
  const [a, b] = await Promise.all([db.coche(aId), db.coche(bId)]);
  if (!confirmar(`¿Unir en un solo coche?\n\n${a.cliente} (OR ${a.or_num || "—"})\n${b.cliente} (permiso ${b.matricula || ""})`)) return;
  await intento(async () => {
    const p = {};
    ["matricula", "doc_permiso", "doc_or", "bastidor", "telefono", "renting", "comercial", "notas", "entrega_fecha", "entrega_hora", "prep_dia"].forEach(k => { if (!a[k] && b[k]) p[k] = b[k]; });
    if (b.doc_permiso) Object.assign(p, { modelo: b.modelo || a.modelo, motor: b.motor, motor_ok: true });
    if (!(a.accesorios || []).length && (b.accesorios || []).length) p.accesorios = b.accesorios;
    const orB = !a.or_num && b.or_num ? b.or_num : null;
    await db.borrarCoche(bId);
    await db.cambiarCoche(aId, orB ? { ...p, or_num: orB } : p);
    toast("Unidos en un solo coche"); render();
  });
}
function citar(id) {
  const c = S.cache.band.L.find(x => x.id === id);
  modal(`<h2>Citar ${esc(c.modelo)} · ${esc(c.cliente)}</h2><p>${c.or_num ? "OR " + esc(c.or_num) + " · " : ""}${esc(COMERCIALES[c.comercial] || "")}</p>
  ${dudoso(c) ? `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span>La OR no aclara si es enchufable o eléctrico. Confírmalo con el lápiz o cuando llegue el permiso.</span></div>` : ""}
  <div class="two"><div style="flex:1.4"><label>Día</label>${diaSel("cd", F.laborableSiguiente(F.laborableSiguiente(F.hoy())))}</div><div style="flex:1"><label>Hora</label>${horaSel("ch", "10:00")}</div></div>${mismoDia}
  <label>Observaciones · las ven los chicos arriba en rojo</label><input id="notas" value="${esc(c.notas || "")}" placeholder="HACER 1º, SIN PUBLI…">
  <div class="note" id="cp" style="margin-bottom:10px"></div>${btns("Citar", "guardarCitar")}`);
  S._cid = id; avisoPrep("cd", "cp");
}
async function guardarCitar() {
  const f = $("#cd").value, same = $("#same").checked;
  const c = S.cache.band.L.find(x => x.id === S._cid), p = { entrega_fecha: f, entrega_hora: $("#ch").value, prep_dia: prepPara(f, same), notas: $("#notas").value.trim() };
  if (c && c.fin_at) Object.assign(p, { repaso_de: c.prep_dia, fin_at: null, fin_por: null });   // ya estaba lavado: solo repaso
  await intento(async () => { await db.cambiarCoche(S._cid, p); cerrar(); S.pday = f; toast(`Citado el ${F.corta(f)}${c && c.fin_at ? " · saldrá como SOLO REPASAR" : ""}`); render(); });
}
function entregaManual() {
  modal(`<h2>Cita manual</h2><p>Sin OR ni matrícula todavía. Cuando lleguen, se unen solas por el bastidor o por el nombre.</p>
  <label>Cliente (apellidos y nombre)</label><input id="mc"><div class="two"><div style="flex:1"><label>Modelo</label>${modeloIn("mm")}</div><div style="flex:1"><label>Bastidor (si lo sabes)</label><input id="mb"></div></div>
  <div class="two"><div style="flex:1"><label>Motor</label>${motorSel("mmo", "normal")}</div><div style="flex:1"><label>Comercial</label>${comSel("mv")}</div></div>
  <div class="two"><div style="flex:1.4"><label>Día</label>${diaSel("md", F.laborable(S.pday) && S.pday >= F.hoy() ? S.pday : F.laborableSiguiente(F.hoy()))}</div><div style="flex:1"><label>Hora</label>${horaSel("mh", "12:30")}</div></div>${mismoDia}
  <label>Teléfono</label><input id="mt"><label>Observaciones</label><input id="notas">
  <div class="note" id="mp" style="margin-bottom:10px"></div>${btns("Añadir", "guardarManual")}`, true);
  avisoPrep("md", "mp");
}
async function guardarManual() {
  const f = $("#md").value, same = $("#same").checked;
  const o = { tipo: "entrega", manual: true, cliente: ordenNombre($("#mc").value.trim().toUpperCase()) || "SIN NOMBRE", modelo: $("#mm").value.trim(), motor: $("#mmo").value, motor_ok: $("#mmo").value !== "normal", bastidor: $("#mb").value.replace(/\s/g, "").toUpperCase() || null, entrega_fecha: f, entrega_hora: $("#mh").value, prep_dia: prepPara(f, same), comercial: $("#mv").value || null, telefono: $("#mt").value.replace(/\s/g, "") || null, notas: $("#notas").value.trim() || null };
  await intento(async () => { await db.crearCoche(o); cerrar(); S.pday = f; S.wview = "plan"; toast("Cita añadida"); render(); });
}

async function subirManuales(fs) {
  const m = { ...(S.ajustes.manuales || {}) }, ok = [], ko = [];
  for (const f of fs) {
    toast(`Mirando ${f.name}…`); let ref = null; const num = t => t.replace(/[^0-9]/g, "");
    const buscar = t => BOLAS.find(b => num(t).includes(num(b.aim)));
    let b = buscar(f.name);
    if (!b) try { const r = await leerPDF({ name: f.name, arrayBuffer: () => f.arrayBuffer() }, () => {}); b = buscar(r.paginas.join(" ").replace(/AIM\s*/gi, "\n").split("\n").map(l => l.slice(0, 14)).join(" ")) || BOLAS.find(x => r.paginas.join(" ").includes(x.ref)); } catch (e) { console.error(e); }
    if (!b) { ko.push(f.name); continue; }
    const path = `manuales/${b.ref}.pdf`; await db.subirDoc(path, f); m[b.ref] = path; ok.push(`${b.aim} (${b.ref})`);
  }
  await db.guardarAjuste("manuales", m); S.ajustes.manuales = m; render();
  modal(`<h2>Manuales</h2>${ok.map(t => `<div class="resu"><b>✓ ${esc(t)}</b></div>`).join("")}${ko.map(t => `<div class="resu ko"><b>✕ ${esc(t)}</b><span>No sé de qué bola es. Súbelo en su fila.</span></div>`).join("")}<button class="btn redf" style="width:100%;margin-top:12px" data-a="cerrar">Vale</button>`);
}
async function verFirma() { const f = await firmaBytes(); if (!f) return; const u = URL.createObjectURL(new Blob([f.bytes], { type: "image/png" }));
  modal(`<h2>Firma y sello</h2><p>Así saldrá en el certificado (fondo transparente).</p><div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px;text-align:center"><img src="${u}" style="max-width:100%;max-height:260px"></div><button class="btn redf" style="width:100%;margin-top:12px" data-a="cerrar">Vale</button>`); }
// ----- Preparar un coche que no se entrega (demo, expo, sustitutivo) -----
function sinEntFila(c, T, PDa, conDia, edit = esAdmin()) {
  const [e, cls] = estado(c, T, PDa);
  return `<div class="expofila sinf"><b>${esc(c.tipo.toUpperCase())} · SIN ENTREGA${/SIN ENTREGA/.test(c.cliente || "") ? "" : " · " + esc(c.cliente)}</b>${conDia && !c.prep_dia ? `<button class="ghost prepb" data-a="editarSE" data-id="${c.id}">Poner día</button>` : ""}<span>${conDia && c.prep_dia ? `<b>${F.diaSemana(c.prep_dia).slice(0, 3)} ${F.corta(c.prep_dia).slice(0, 5)}</b> · ` : ""}${esc(c.modelo)} · Bastidor <b>${esc(bast8(c))}</b>${c.matricula ? " · " + esc(c.matricula) : ""}${c.notas ? ` · <i>${esc(c.notas)}</i>` : ""}</span>${campaBadge(c)}<span class="badge ${cls}">${e}</span>${edit ? `${lapiz("editarSE", c.id, "Cambiar día, datos u observaciones")}` : ""}</div>`;
}
async function editarSE(id) {
  const c = await db.coche(id);
  modal(`<h2>Preparar DEMO/EXPO/SUST</h2><p>${esc(c.modelo)}${c.bastidor ? " · " + esc(c.bastidor) : ""}</p>
  <div class="two"><div style="flex:1"><label>Para</label><select id="set">${[["demo", "Demo"], ["expo", "Exposición"], ["sustitutivo", "Sustitutivo"]].map(([k, t]) => `<option value="${k}" ${k === c.tipo ? "selected" : ""}>${t}</option>`).join("")}</select></div><div style="flex:1"><label>Lo pide</label>${comSel("sev", c.comercial)}</div></div>
  <div class="two"><div style="flex:1"><label>Modelo</label>${modeloIn("sem", c.modelo)}</div><div style="flex:1"><label>Motor</label>${motorSel("semo", c.motor)}</div></div>
  <div class="two"><div style="flex:1.4"><label>Bastidor</label><input id="seb" value="${esc(c.bastidor || "")}"></div><div style="flex:1"><label>Matrícula</label><input id="semat" value="${esc(c.matricula || "")}"></div></div>
  <label>Día de preparación</label>${diaSel("sed", c.prep_dia || F.hoy())}
  <label>Observaciones (las ven los chicos)</label><input id="seno" value="${esc(c.notas || "")}">
  <div class="chkrow"><label class="chkl"><input type="checkbox" id="xfin" ${c.fin_at ? "checked" : ""}> Preparación terminada</label></div><button class="linkb" data-a="verCambios" data-id="${c.id}">Ver cambios de este coche</button>
  <div class="two" style="margin-top:12px"><button class="btn grey" data-a="borrarCoche" data-id="${id}">Quitar del planning</button><button class="btn redf" data-a="guardarSE" data-id="${id}">Guardar</button></div>`, true);
}
async function guardarSE(id) {
  const c = await db.coche(id), tipo = $("#set").value, p = { tipo, ...(/SIN ENTREGA/.test(c.cliente || "") ? { cliente: tipo.toUpperCase() + " · SIN ENTREGA" } : {}), comercial: $("#sev").value || null, modelo: $("#sem").value.trim(), motor: $("#semo").value,
    bastidor: $("#seb").value.replace(/\s/g, "").toUpperCase() || null, matricula: $("#semat").value.replace(/\s/g, "").toUpperCase() || null, prep_dia: $("#sed").value || null, notas: $("#seno").value.trim() || null };
  leerExtras(c, p);
  await intento(async () => { await db.cambiarCoche(id, p); cerrar(); toast("Guardado"); render(); });
}
function sinEntrega() {
  const d0 = F.laborable(S.pday) && S.pday >= F.hoy() ? S.pday : F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy());
  modal(`<h2>Preparar DEMO/EXPO/SUST</h2><p>Demo, exposición o sustitutivo: los chicos lo preparan con el checklist completo, pero no entra en el planning de entregas ni en Citas pendientes.</p>
  <label class="drop peq" id="secap"><b>Pega o sube la captura</b> del Customer Contract (Ctrl+V) y relleno modelo, bastidor y color<input type="file" id="fcap" accept="image/*,application/pdf" style="display:none"></label><div class="note" id="secapn" style="display:none"></div>
  <div class="two"><div style="flex:1"><label>Para</label><select id="set">${[["demo", "Demo"], ["expo", "Exposición"], ["sustitutivo", "Sustitutivo"]].map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></div><div style="flex:1"><label>Lo pide</label>${comSel("sev", "VARU")}</div></div>
  <div class="two"><div style="flex:1"><label>Modelo</label>${modeloIn("sem")}</div><div style="flex:1"><label>Motor</label>${motorSel("semo", "normal")}</div></div>
  <div class="two"><div style="flex:1.4"><label>Bastidor</label><input id="seb"></div><div style="flex:1"><label>Matrícula</label><input id="semat" placeholder="Si la tiene"></div></div>
  <div class="two"><div style="flex:1"><label>Color</label><input id="secol"></div><div style="flex:1.2"><label>Día de preparación</label>${diaSel("sed", d0)}</div></div>
  <label>Observaciones</label><input id="seno">${btns("Mandar a preparar", "guardarSinEntrega")}`, true);
}
async function leerCaptura(file) {
  const n = $("#secapn"); n.style.display = ""; n.textContent = "Leyendo la captura…";
  try {
    let txt;
    if (/pdf/i.test(file.type)) txt = (await leerPDF({ name: file.name, arrayBuffer: () => file.arrayBuffer() }, t => n.textContent = t)).paginas.join("\n");
    else {
      const img = await createImageBitmap(file), c = document.createElement("canvas"); c.width = img.width * 2; c.height = img.height * 2;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0, c.width, c.height); const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
      let osc = 0; for (let i = 0; i < p.length; i += 400) osc += (p[i] + p[i + 1] + p[i + 2]) < 300; const invertir = osc > p.length / 800;   // pantalla negra → invertir
      for (let i = 0; i < p.length; i += 4) { let v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; if (invertir) v = 255 - v; v = v > 150 ? 255 : 0; p[i] = p[i + 1] = p[i + 2] = v; }
      x.putImageData(d, 0, 0); txt = (await (await trabajadorOCR()).recognize(c)).data.text;
    }
    const lin = txt.split(/\n/), g = re => ((txt.match(re) || [])[1] || "").trim();
    const vin = (g(/Identif\S*\s*:?\s*([A-Z0-9 ]{17,20})/i).replace(/\s/g, "").replace(/O/g, "0").match(/[A-HJ-NPR-Z0-9]{17}/) || [buscarBastidor(txt) || ""])[0];
    const iMod = lin.findIndex(l => /Modelo/i.test(l)), zona = lin.slice(Math.max(iMod, 0), iMod + 3).join(" ");
    const mod = [...MODELOS].sort((a, b) => b.length - a.length).find(m => new RegExp("\\b" + m.replace(/[+]/g, "\\+").replace(/ /g, "\\s*") + "\\b", "i").test(zona));
    const color = g(/Color\.*\s*:?\s*\d{3}\s+([A-Za-zÁÉÍÓÚáéíóúñÑ ]+?)(?:\s{2,}|\s+Tapicer|$)/m);
    const mat = g(/Matr[ií]cula\.*\s*:?\s*(\d{4}\s?[BCDFGHJKLMNPRSTVWXYZ]{3})/i);
    if (mod) $("#sem").value = mod; if (vin) $("#seb").value = vin; if (color) $("#secol").value = color; if (mat) $("#semat").value = mat.replace(/\s/g, "");
    if (/plug|phev/i.test(zona)) $("#semo").value = "enchufable"; else if (/\bbev\b|el[eé]ctric|bz4x/i.test(zona)) $("#semo").value = "electrico";
    n.innerHTML = vin ? `Leído: <b>${esc(mod || "modelo ?")}</b> · bastidor <b>${esc(vin)}</b>${color ? " · " + esc(color) : ""}. Revísalo antes de guardar.` : "No he encontrado el bastidor en la captura. Escríbelo a mano.";
  } catch (e) { console.error(e); n.textContent = "No pude leer la captura: " + e.message; }
}
document.addEventListener("paste", e => { if (!$("#secap")) return; const f = [...(e.clipboardData?.files || [])][0]; if (f) { e.preventDefault(); leerCaptura(f); } });
async function guardarSinEntrega() {
  const tipo = $("#set").value, bastidor = $("#seb").value.replace(/\s/g, "").toUpperCase(), d = $("#sed").value, modelo = $("#sem").value.trim();
  if (!modelo) return toast("Falta el modelo");
  if (bastidor && bastidor.length !== 17 && !confirmar("El bastidor no tiene 17 caracteres. ¿Guardar igualmente?")) return;
  const notas = [$("#secol").value.trim(), $("#seno").value.trim()].filter(Boolean).join(" · ") || null;
  await intento(async () => {
    if (bastidor) { const ya = (await db.cochePorChasis(bastidor.slice(-6))).find(x => x.bastidor === bastidor && !x.fin_at);
      if (ya && !confirmar(`Ese bastidor ya está en la web (${ya.cliente}). ¿Crear otro igualmente?`)) return; }
    await db.crearCoche({ tipo, manual: true, cliente: tipo.toUpperCase() + " · SIN ENTREGA", modelo, motor: $("#semo").value, motor_ok: true, bastidor: bastidor || null, matricula: $("#semat").value.replace(/\s/g, "").toUpperCase() || null, prep_dia: d, comercial: $("#sev").value || null, notas });
    cerrar(); S.pday = d; S.wview = "plan"; toast(`Mandado a preparar el ${F.diaSemana(d).toLowerCase()} ${F.corta(d)}`); render();
  });
}

// ----- Arrastrar documentos -----
// Lee un archivo por tres vías distintas (Outlook a veces solo deja una), todas empezadas en el mismo instante
function porFileReader(f) { return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsArrayBuffer(f); }); }
function porEntrada(en) { return new Promise((ok, ko) => en ? en.file(f => f.arrayBuffer().then(ok, ko), ko) : ko(new Error("sin entrada"))); }
const primeraBuena = ps => new Promise((ok, ko) => { let n = ps.length, err; ps.forEach(p => p.then(ok, e => { err = err || e; if (--n === 0) ko(err); })); });
const leerYa = (fs, ents = []) => fs.map((f, i) => { const ps = [f.arrayBuffer(), porFileReader(f)]; if (ents[i]) ps.push(porEntrada(ents[i])); ps.forEach(p => p.catch(() => {})); return { name: f.name, tam: f.size, tipo: f.type, lectura: primeraBuena(ps) }; });
// Una captura (por ejemplo de Toshiko) o una foto se convierte en un PDF de una página
async function imagenAPdf(buf, tipo) {
  const bmp = await createImageBitmap(new Blob([buf], { type: tipo || "image/png" })), cv = document.createElement("canvas");
  cv.width = bmp.width; cv.height = bmp.height; const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0);
  const png = new Uint8Array(await (await new Promise(r => cv.toBlob(r, "image/png"))).arrayBuffer());   // sin pérdida: se lee mejor
  const { PDFDocument } = await pdfLib(), d = await PDFDocument.create(), im = await d.embedPng(png), k = 0.5;      // al leerla se amplía al doble
  d.addPage([bmp.width * k, bmp.height * k]).drawImage(im, { x: 0, y: 0, width: bmp.width * k, height: bmp.height * k });
  return (await d.save()).buffer;
}
// Abre un .zip en el navegador (sin librerías) y devuelve los PDF que contiene
async function abrirZip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), dec = new TextDecoder();
  let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("ZIP dañado");
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true); const out = [];
  for (let i = 0; i < n; i++) {
    const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true), ln = v.getUint16(p + 28, true), lx = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const nombre = dec.decode(u8.subarray(p + 46, p + 46 + ln)); p += 46 + ln + lx + lc;
    if (!/\.pdf$/i.test(nombre) || /(^|\/)(__MACOSX|\.)/.test(nombre)) continue;
    const ini = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), datos = u8.slice(ini, ini + tam);
    let bytes;
    if (metodo === 0) bytes = datos;
    else if (metodo === 8) bytes = new Uint8Array(await new Response(new Blob([datos]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    else continue;
    out.push({ name: nombre.split("/").pop(), buf: bytes.buffer });
  }
  return out;
}
async function procesarArchivos(lista) {
  const files = [], hechos = [];
  for (const f of lista) {
    try { const buf = await f.lectura, b = new Uint8Array(buf);
      if (b[0] === 0x50 && b[1] === 0x4B && b[2] === 0x03 && b[3] === 0x04) {          // ZIP: se abre y se leen los PDF de dentro
        const dentro = await abrirZip(buf); if (!dentro.length) hechos.push({ ok: false, nombre: f.name, txt: "El ZIP no tiene ningún PDF dentro." });
        dentro.forEach(x => files.push({ name: x.name, arrayBuffer: async () => x.buf.slice(0) }));
      } else if ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xFF && b[1] === 0xD8) || /^image\//.test(f.tipo || "") || /\.(png|jpe?g|webp)$/i.test(f.name)) {   // captura o foto: se pasa a PDF y se lee como un escaneo
        const pdf = await imagenAPdf(buf, f.tipo); files.push({ name: f.name.replace(/\.[a-z]+$/i, "") + ".pdf", arrayBuffer: async () => pdf.slice(0) });
      } else files.push({ name: f.name, arrayBuffer: async () => buf.slice(0) }); }
    catch (e) { console.error(e); hechos.push({ ok: false, nombre: f.name, txt: "No se pudo abrir. Guárdalo en el Escritorio y arrástralo desde allí." }); }
  }
  // Un escaneo con varias OR dentro se separa en una OR por archivo (por el nº de OR de cada página)
  for (let k = files.length - 1; k >= 0; k--) {
    const f = files[k]; let nums;
    try { nums = await numerosPorPagina(await f.arrayBuffer(), t => modal(`<h2>Preparando el escaneo</h2><div class="cargando"><i></i><div><b>${esc(f.name)}</b><br><span>${esc(t)}</span></div></div>`)); } catch (e) { console.error(e); continue; }
    if (!nums) continue;
    const grupos = []; nums.forEach((n, i) => { const g = grupos[grupos.length - 1]; if (!g || (n && g.n && n !== g.n)) grupos.push({ n, pags: [i] }); else { g.pags.push(i); if (!g.n) g.n = n; } });
    if (grupos.length < 2) continue;
    const { PDFDocument } = await pdfLib(), orig = await PDFDocument.load(await f.arrayBuffer()), partes = [];
    for (const g of grupos) { const d = await PDFDocument.create(); (await d.copyPages(orig, g.pags)).forEach(pg => d.addPage(pg)); const b = await d.save();
      partes.push({ name: `OR ${g.n || "sin número"} (${f.name})`, n: g.n, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }); }
    files.splice(k, 1, ...partes);
  }
  // La misma OR repetida en el lote (p. ej. dos escaneos que se solapan): se lee una sola vez
  { const vistos = new Set(); for (let k = 0; k < files.length; k++) { const n = files[k].n; if (!n) continue; if (vistos.has(n)) { hechos.push({ ok: true, titulo: `OR ${n}`, txt: "Repetida en el lote: ya se ha leído una vez" }); files.splice(k--, 1); } else vistos.add(n); } }
  const estado = (i, txt) => modal(`<h2>Leyendo documentos</h2><div class="cargando"><i></i><div><b>${i + 1} de ${files.length} · ${esc(files[i].name)}</b><br><span>${esc(txt)}</span></div></div>`);
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    estado(i, "Leyendo…");
    let r;
    try { r = await leerPDF(f, t => estado(i, t)); } catch (e) { console.error(e); hechos.push({ ok: false, nombre: f.name, txt: "No se pudo leer: " + e.message }); continue; }
    const txt = r.paginas.join("\n");
    if (/Informe de conformidad/i.test(txt)) { hechos.push(await guardarConformidad(txt, r.buffer, f.name)); continue; }
    if (/INSPECCIONES T[EÉ]CNICAS/i.test(txt) && /\bD\.2\b/.test(txt)) { hechos.push(await guardarFicha(txt, r.buffer)); continue; }
    let tipo = tipoDocumento(txt);
    if (tipo === "cierre") { hechos.push(await guardarCierre(leerCierre(txt))); continue; }
    if (tipo === "otro") tipo = /permiso|circulaci/i.test(f.name) ? "permiso" : await preguntarTipo(f.name);
    if (!tipo) { hechos.push({ ok: false, nombre: f.name, txt: "Descartado" }); continue; }
    const datos = tipo === "or" ? leerOR(r.paginas, r.tsv, r.segunda) : leerPermiso(txt);
    if (!datos.bastidor) datos.bastidor = buscarBastidor(f.name.replace(/[_\-.]/g, " "));
    const res = await new Promise(ok => revisar(tipo, datos, r, ok));
    if (res) hechos.push({ nombre: f.name, ...res });
  }
  // Resumen: qué se ha guardado solo y qué se ha revisado
  const conDatos = hechos.filter(h => h.datos), resto = hechos.filter(h => !h.datos), nRev = conDatos.filter(h => h.datos.rev.length).length;
  const celda = (h, k, v) => { const r = h.datos.rev.find(x => x.k === k); return `<td class="${r ? "rvd" : ""}" title="${r ? esc(r.txt) : "Confirmado en el documento"}">${esc(v || "—")}</td>`; };
  const tablaOR = conDatos.length ? `<p>${conDatos.length} OR leídas · <b>${conDatos.length - nRev} confirmadas</b>${nRev ? ` · <b class="koc">${nRev} para revisar</b> (en amarillo; también quedan marcadas «⚠ Revisar» en Citas pendientes)` : ""}</p>
    <div class="day"><table class="resutab"><tr><th></th><th>OR</th><th>Cliente</th><th>Teléfono</th><th>Bastidor</th><th>Modelo</th><th>Accesorios</th></tr>${conDatos.map(h => `<tr><td>${h.datos.rev.length ? '<span class="koc" title="' + esc(h.datos.rev.map(x => x.txt).join(" · ")) + '">⚠</span>' : '<span class="okc">✓</span>'}</td>${celda(h, "or", h.datos.or)}${celda(h, "cliente", h.datos.cliente)}${celda(h, "telefono", h.datos.tel)}${celda(h, "bastidor", h.datos.bast)}${celda(h, "modelo", h.datos.modelo)}${celda(h, "operaciones", h.datos.acc)}</tr>${h.datos.rev.length ? `<tr class="rvtxt"><td></td><td colspan="6">${esc(h.datos.rev.map(x => x.txt).join(" · "))}</td></tr>` : ""}`).join("")}</table></div>` : "";
  if (hechos.length) modal(`<h2>Documentos procesados</h2>${tablaOR}${resto.map(h => `<div class="resu ${h.ok === false ? "ko" : ""}"><b>${h.ok === false ? "✕" : "✓"} ${esc(h.titulo || h.nombre)}</b><span>${esc(h.txt)}</span></div>`).join("")}
    <button class="btn redf" style="width:100%;margin-top:12px" data-a="cerrar">Vale</button>`, !!tablaOR);
  else cerrar();
  if (hechos.some(h => h.nuevo) && S.wview === "plan") S.wview = hechos.every(h => /^Taxi/.test(h.titulo || "")) ? "taxi" : "band";
  render();
}
async function guardarConformidad(txt, buffer, nombre) {
  const vin = (txt.match(/bastidor\s+([A-HJ-NPR-Z0-9]{17})/i) || txt.match(/\b([A-HJ-NPR-Z0-9]{17})\b/) || [])[1], num = (txt.match(/\b(20\d\dTO\d{4,6})\b/) || [])[1] || "";
  const c = vin ? (await db.cochePorChasis(vin.slice(-6))).find(x => !x.bastidor || x.bastidor === vin) : null;
  if (!c) return { ok: false, titulo: "Certificado de conformidad " + num, txt: `No encuentro el coche con bastidor ${vin || "?"}. ¿Está dado de alta?` };
  const path = `coche_${c.id}/homo_conf.pdf`; await db.subirDoc(path, new Blob([buffer], { type: "application/pdf" }));
  if (!c.bola_homologar) await db.cambiarCoche(c.id, { bola_homologar: true });
  await guardarHomo(c.id, { docs: { ...(homo(c.id).docs || {}), conf: path }, conformidad: num });
  return { titulo: "Certificado de conformidad " + num, txt: `Guardado en la homologación de ${c.cliente} (${c.matricula || bast8(c)})` };
}
// Cierre económico → taxi (el PDF no se guarda: lleva precios y márgenes; solo se apuntan los datos del coche)
async function guardarCierre(d) {
  if (!d.cliente) return { ok: false, titulo: "Cierre económico", txt: "No he podido leer el cliente. Dalo de alta con «+ Nuevo taxi»." };
  let ex = d.bastidor ? (await db.cochePorChasis(d.bastidor.slice(-6))).find(x => !x.bastidor || x.bastidor === d.bastidor) : null;
  if (!ex) { const ape = d.cliente.split(" ").filter(w => w.length > 3).slice(-2); const cand = ape.length ? await db.buscarNombre(ape[0]) : [];
    ex = cand.find(x => x.tipo === "taxi" && !x.entregado && mismoCliente(x.cliente, d.cliente) && (!x.bastidor || !d.bastidor || x.bastidor === d.bastidor)); }
  const o = { tipo: "taxi", taxi_cierre: true, comercial: "MALAVER" };
  if (!ex) { await db.crearCoche({ ...o, cliente: d.cliente, modelo: d.modelo, motor: d.motor, motor_ok: true, bastidor: d.bastidor || null });
    return { titulo: `Taxi · ${d.cliente}`, txt: `${d.modelo}${d.bastidor ? " · " + d.bastidor.slice(-8) : " · sin bastidor en el cierre"} · añadido a Taxis. Ponle día de lavado cuando quieras.`, nuevo: true }; }
  if (!ex.bastidor && d.bastidor) o.bastidor = d.bastidor; if (!ex.modelo) o.modelo = d.modelo;
  await db.cambiarCoche(ex.id, o);
  return { titulo: `Taxi · ${ex.cliente}`, txt: ex.tipo === "taxi" && ex.taxi_cierre ? "Ya estaba en Taxis (no lo duplico)" : "Ya existía (por la OR): marcado como taxi con cierre ✓" };
}
// Ficha técnica / tarjeta ITV («DOCU»): si el coche es taxi marca Docu ✓; si lleva bola va a Homologaciones
async function guardarFicha(txt, buffer) {
  const vin = (txt.match(/\bE\s+([A-HJ-NPR-Z0-9]{17})\b/) || [])[1] || buscarBastidor(txt), mat = (txt.match(/\b(\d{4}[BCDFGHJKLMNPRSTVWXYZ]{3})\b/) || [])[1];
  const c = vin ? (await db.cochePorChasis(vin.slice(-6))).find(x => !x.bastidor || x.bastidor === vin) : null;
  const ref = vin ? vin.slice(-8) : "?";
  if (!c) return { ok: false, titulo: "Ficha técnica " + ref, txt: `No encuentro el coche con bastidor ${ref}. Sube antes su cierre, OR o permiso.` };
  const conBola = c.bola_homologar === true || (c.bola_homologar !== false && (c.accesorios || []).some(a => /BOLA|ENGANCHE|REMOLQUE/i.test(a)));
  const blob = new Blob([buffer], { type: "application/pdf" }), cambio = {}; if (!c.matricula && mat) cambio.matricula = mat;
  if (c.tipo === "taxi" || !conBola) {
    const path = `coche_${c.id}/docu.pdf`; await db.subirDoc(path, blob);
    if (c.tipo === "taxi") cambio.taxi_docu = true; if (Object.keys(cambio).length) await db.cambiarCoche(c.id, cambio);
    const m = { ...(S.ajustes.docus || {}), [c.id]: path }; await db.guardarAjuste("docus", m); S.ajustes.docus = m;
    return { titulo: (c.tipo === "taxi" ? "DOCU del taxi · " : "Ficha técnica · ") + c.cliente, txt: c.tipo === "taxi" ? `${c.modelo} · ${ref} · Docu ✓` : `${c.modelo} · ${ref} · guardada (sin homologación)` };
  }
  const path = `coche_${c.id}/homo_ft.pdf`; await db.subirDoc(path, blob);
  if (!c.bola_homologar) cambio.bola_homologar = true; if (Object.keys(cambio).length) await db.cambiarCoche(c.id, cambio);
  await guardarHomo(c.id, { docs: { ...(homo(c.id).docs || {}), ft: path }, completada: null });
  return { titulo: "Ficha técnica " + (mat || c.matricula || ref), txt: `Guardada en la homologación de ${c.cliente}` };
}
function preguntarTipo(nombre) {
  return new Promise(res => {
    modal(`<h2>¿Qué documento es?</h2><p>No he reconocido <b>${esc(nombre)}</b>. Si es una OR o un permiso, dímelo y lo leo igual.</p>
    <div class="two"><button class="btn grey" id="tq0">Descartar</button><button class="btn redf" id="tq1">Es una OR</button><button class="btn redf" id="tq2">Es un permiso</button></div>`);
    $("#tq0").onclick = () => res(null); $("#tq1").onclick = () => res("or"); $("#tq2").onclick = () => res("permiso");
  });
}
// Busca el coche al que pertenece el documento. Devuelve [{coche, por: "or"|"bastidor"|"nombre"}] ordenado de más a menos seguro
async function candidatos(tipo, d) {
  const largo = palabras(d.cliente).filter(w => !NOMBRES_PILA.has(w)).sort((a, b) => b.length - a.length)[0] || palabras(d.cliente)[0];
  const [porOR, porBast, porNom] = await Promise.all([
    tipo === "or" && d.or_num ? db.cochePorOR(d.or_num) : [],
    d.bastidor && d.bastidor.length >= 6 ? db.cochePorChasis(d.bastidor.slice(-6)) : [],
    largo ? db.buscarNombre(largo) : []
  ]);
  const M = new Map();
  porOR.forEach(c => M.set(c.id, { coche: c, por: "or" }));
  porBast.filter(c => !c.bastidor || !d.bastidor || c.bastidor === d.bastidor).forEach(c => M.has(c.id) || M.set(c.id, { coche: c, por: "bastidor" }));
  porNom.filter(c => !c.fin_at && mismoCliente(c.cliente, d.cliente) && (!c.bastidor || !d.bastidor || c.bastidor.slice(-6) === d.bastidor.slice(-6)) && (tipo === "or" ? !c.doc_or || c.or_num === d.or_num : !c.doc_permiso))
    .forEach(c => M.has(c.id) || M.set(c.id, { coche: c, por: "nombre" }));
  const peso = { or: 3, bastidor: 2, nombre: 1 };
  return [...M.values()].sort((a, b) => peso[b.por] - peso[a.por]);
}
const etiquetaMotor = (modelo, motor) => `${modelo || "?"} · ${{ normal: "gasolina/híbrido", enchufable: "enchufable", electrico: "eléctrico" }[motor] || motor}`;
// Lee, decide y guarda. Solo abre la ventana de revisión si hay alguna duda.
async function recomprobarOR() {
  const L = (await db.cochesPorCitar()).concat(await db.cochesEntrega(F.hoy(), F.sumar(F.hoy(), 60))).filter((c, i, a) => c.doc_or && a.findIndex(x => x.id === c.id) === i);
  const cambios = [], marcados = []; let leidas = 0, escaneadas = 0;
  for (const [i, c] of L.entries()) {
    modal(`<h2>Comprobando OR</h2><div class="cargando"><i></i><div><b>${i + 1} de ${L.length}</b><br><span>${esc(c.cliente)}</span></div></div>`);
    try {
      const pags = await textoPaginas(await bytesDoc(c.doc_or));
      if (pags.join("").replace(/\s/g, "").length < 200) { escaneadas++; continue; }   // escaneada: no se vuelve a leer aquí
      const r = leerOR(pags); leidas++;
      const p = {}; if (r.telefono && r.telefono !== c.telefono) { p.telefono = r.telefono; cambios.push(`${c.cliente}: teléfono ${c.telefono || "—"} → ${r.telefono}`); }
      if (Object.keys(p).length) await db.cambiarCoche(c.id, p);
      const rev = Object.entries(r.verificacion || {}).filter(([k, x]) => x.n !== "ok" && !(k === "telefono" && (c.tipo === "taxi" || /HISPALJARAFE|SIN CLIENTE/i.test(c.cliente))));
      if (r.bastidor && c.bastidor && r.bastidor !== c.bastidor) rev.push(["bastidor", { n: "duda", txt: `La OR dice ${r.bastidor.slice(-8)} y el coche tiene ${c.bastidor.slice(-8)}` }]);
      if (r.or_num && c.or_num && r.or_num !== c.or_num) rev.push(["or", { n: "duda", txt: `La OR dice ${r.or_num} y el coche tiene ${c.or_num}` }]);
      if (rev.length) { await marcarRevisar(c.id, rev.map(([k, x]) => ({ k, n: x.n, txt: x.txt }))); marcados.push(c.cliente); }
    } catch (e) { console.error(e); }
  }
  modal(`<h2>OR comprobadas</h2><p>${leidas} OR digitales revisadas${escaneadas ? ` · ${escaneadas} escaneadas sin volver a leer` : ""}.</p>
  ${cambios.length ? `<div class="resu"><b>Teléfonos corregidos (${cambios.length})</b><span>${cambios.map(esc).join("<br>")}</span></div>` : '<div class="resu"><b>✓ Ningún teléfono que corregir</b></div>'}
  ${marcados.length ? `<div class="resu ko"><b>⚠ Marcados para revisar (${marcados.length})</b><span>${marcados.map(esc).join(", ")}</span></div>` : ""}
  <button class="btn redf" style="width:100%;margin-top:12px" data-a="cerrar">Vale</button>`, true);
  render();
}
async function marcarRevisar(id, lista) {
  const m = { ...(S.ajustes.revisar || {}) }; if (lista && lista.length) m[id] = lista; else if (m[id]) delete m[id]; else return;
  S.ajustes.revisar = m; await db.guardarAjuste("revisar", m);
}
async function revisar(tipo, d, r, fin) {
  const C = await candidatos(tipo, d);
  let sel = C[0] || null;
  const dudasDe = (sel) => {
    const ex = sel?.coche, av = [];
    const oficial = tipo === "permiso" ? d : ex && ex.doc_permiso ? ex : null;   // el permiso manda en modelo y motor
    const deOR = tipo === "or" ? d : ex;
    if (tipo === "or" && ex && ex.doc_or && ex.or_num === d.or_num) av.push("Esta OR ya estaba subida. Si guardas, se sustituye.");
    if (!d.bastidor) av.push("No he podido leer el bastidor. Escríbelo (pulsa «Ver documento»).");
    else if (d.bastidor.length !== 17) av.push(`El bastidor leído tiene ${d.bastidor.length} caracteres (deberían ser 17). Revísalo.`);
    if (tipo === "or" && !d.or_num) av.push("No he podido leer el número de OR.");
    else if (tipo === "or" && !/^\d{5}$/.test(d.or_num)) av.push(`Revisa el nº de OR: he leído «${esc(d.or_num)}» y suelen tener 5 cifras.`);
    if (!d.cliente && !d.sinCliente) av.push("No he podido leer el nombre del cliente.");
    if (!d.modelo) av.push("No he podido leer el modelo.");
    if (tipo === "permiso" && !d.matricula) av.push("No he podido leer la matrícula.");
    if (tipo === "or" && d.nCabeceras > d.nOps) av.push(`La OR tiene ${d.nCabeceras} operaciones y solo he leído ${d.nOps}. Revisa los accesorios con «Ver documento».`);
    if (sel && sel.por === "nombre") av.push(`Lo uno a <b>${esc(ex.cliente)}</b> porque el nombre se parece${ex.bastidor ? "" : " (ese coche no tiene bastidor todavía)"}. Confirma que es el mismo.`);
    if (C.filter(x => x.por === "nombre").length > 1 && (!sel || sel.por === "nombre")) av.push("Hay varios coches con un nombre parecido. Elige el bueno arriba.");
    if (oficial && deOR && deOR.modelo && oficial !== deOR && (deOR.modelo !== oficial.modelo || deOR.motor !== oficial.motor) && !(deOR.motor === "normal" && !d.motorSeguro && tipo === "permiso"))
      av.push(`Discrepancia: la OR dice «${etiquetaMotor(deOR.modelo, deOR.motor)}» y el permiso «${etiquetaMotor(oficial.modelo, oficial.motor)}». Se guarda lo del permiso.`);
    if (tipo === "or" && !oficial && !d.motorSeguro && DUDOSOS.includes(d.modelo)) av.push(`La OR solo dice «${esc(d.modelo)}» sin aclarar si es enchufable o eléctrico${d.modelo === "C-HR" ? " (puede ser C-HR+)" : ""}. Elígelo si lo sabes; si no, se confirmará solo con el permiso.`);
    return { av, oficial };
  };
  const valores = (sel) => {
    const ex = sel?.coche, { oficial } = dudasDe(sel);
    return { cliente: (d.cliente || ex?.cliente || (d.sinCliente ? "HISPALJARAFE (SIN CLIENTE EN LA OR)" : "")).toUpperCase(), modelo: oficial ? oficial.modelo : d.modelo || ex?.modelo || "", motor: oficial ? oficial.motor : d.motor,
      bastidor: d.bastidor || ex?.bastidor || "", x: tipo === "or" ? d.or_num : d.matricula, renting: d.renting || ex?.renting || "", comercial: d.comercial || ex?.comercial || "",
      tipo: d.tipo, accesorios: d.accesorios || [], telefono: d.telefono || ex?.telefono || "", motor_ok: !!(oficial || d.motorSeguro || !DUDOSOS.includes(oficial ? oficial.modelo : d.modelo)) };
  };
  const guardar = async (v, ex, auto) => {
    const o = { cliente: v.cliente, modelo: v.modelo, bastidor: v.bastidor || null, motor: v.motor, motor_ok: v.motor_ok, renting: v.renting || null };
    if (tipo === "or") Object.assign(o, { or_num: v.x || null, comercial: v.comercial || null, tipo: v.tipo, accesorios: v.accesorios, marcacar: !!d.marcacar, telefono: v.telefono || null, manual: false });
    else o.matricula = v.x || null;
    if (tipo === "or" && o.tipo === "taxi") o.taxi_or = true;
    if (tipo === "or" && (o.accesorios || []).some(a => /HOMOLOGA/i.test(a)) && ex?.bola_homologar !== false) o.bola_homologar = true;   // la OR ya lo dice: no se pregunta
    if (ex?.cliente && !/SIN CLIENTE/.test(ex.cliente) && (tipo === "permiso" || ex.doc_or)) o.cliente = ex.cliente;   // el nombre que ya tenía (el de la OR) se respeta
    const c = ex ? await db.cambiarCoche(ex.id, o) : await db.crearCoche(o);
    const blob = tipo === "or" ? await soloPagina(r.buffer, d.pagina || 0) : new Blob([r.buffer], { type: "application/pdf" });
    const path = `coche_${c.id}/${tipo === "or" ? "or" : "permiso"}.pdf`;
    await db.subirDoc(path, blob);
    await db.cambiarCoche(c.id, tipo === "or" ? { doc_or: path } : { doc_permiso: path });
    const titulo = `${tipo === "or" ? "OR" : "Permiso"} · ${o.cliente} · ${o.modelo}`;
    const txt = ex ? `Unido a ${ex.cliente}${ex.entrega_fecha ? " (cita " + F.corta(ex.entrega_fecha) + " " + (ex.entrega_hora || "") + "h)" : ""}` : "Nuevo en Citas pendientes";
    const sinTel = tipo === "or" && !o.telefono && !(ex && ex.telefono) && o.cliente && !/HISPALJARAFE|SIN CLIENTE/i.test(o.cliente) && o.tipo !== "taxi";
    const extra = (tipo === "or" ? ` · OR ${o.or_num || "?"} · ${o.accesorios.length ? o.accesorios.join(", ") : "sin accesorios"}${o.marcacar ? " · Marcacar" : ""}` : ` · ${o.matricula || ""}`) + (sinTel ? " · ⚠ SIN TELÉFONO: añádelo con el lápiz" : "");
    // Comprobación cruzada: lo que no se ha podido confirmar queda marcado «⚠ Revisar» (si lo viste en la ventana de revisión, ya está revisado)
    let rev = [];
    if (tipo === "or" && auto) rev = Object.entries(d.verificacion || {}).filter(([k, x]) => x.n !== "ok" && !(k === "telefono" && (o.tipo === "taxi" || /HISPALJARAFE|SIN CLIENTE/i.test(o.cliente) || (ex && ex.telefono)))).map(([k, x]) => ({ k, n: x.n, txt: x.txt }));
    await marcarRevisar(c.id, rev);
    const datos = tipo === "or" ? { id: c.id, or: o.or_num, cliente: o.cliente, tel: o.telefono || (ex && ex.telefono) || "", bast: (o.bastidor || "").slice(-8), modelo: o.modelo, acc: (o.accesorios || []).filter(a => !esTramite(a)).join(", ") + (o.marcacar ? (o.accesorios.length ? ", " : "") + "Marcacar" : ""), rev } : null;
    return { titulo, txt: txt + extra, nuevo: !ex, datos };
  };
  // ¿Todo claro? Se guarda sin preguntar
  const primera = dudasDe(sel);
  if (!primera.av.length) {
    try { fin(await guardar(valores(sel), sel?.coche, true)); } catch (e) { console.error(e); fin({ ok: false, txt: errorBD(e) || "No se pudo guardar: " + e.message }); }
    return;
  }
  const pinta = () => {
    const ex = sel?.coche, { av } = dudasDe(sel), v = valores(sel);
    modal(`<h2>Revisa: ${tipo === "or" ? "orden de reparación" : "permiso de circulación"}</h2>
    ${r.ocr ? `<p>Leído desde imagen.</p>` : ""}
    ${av.map(a => `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span>${a}</span></div>`).join("")}
    <label>Se une a</label><select id="rj"><option value="">Coche nuevo (queda en Citas pendientes)</option>${C.map(({ coche: c, por }) => `<option value="${c.id}" ${ex && c.id === ex.id ? "selected" : ""}>${esc(c.cliente)} · ${esc(c.modelo || "")}${c.or_num ? " · OR " + esc(c.or_num) : ""}${c.entrega_fecha ? " · citado " + F.corta(c.entrega_fecha) : ""} (${por === "nombre" ? "nombre parecido" : por === "or" ? "misma OR" : "mismo bastidor"})</option>`).join("")}</select>
    <div class="two"><div style="flex:1"><label>Cliente</label><input id="rc" value="${esc(v.cliente)}"></div><div style="flex:1"><label>Modelo</label>${modeloIn("rm", v.modelo)}</div></div>
    <div class="two"><div style="flex:1.3"><label>Bastidor</label><input id="rb" value="${esc(v.bastidor)}"></div><div style="flex:1"><label>${tipo === "or" ? "Nº OR" : "Matrícula"}</label><input id="rx" value="${esc(v.x)}"></div></div>
    <div class="two"><div style="flex:1"><label>Motor</label>${motorSel("rmo", v.motor)}</div><div style="flex:1"><label>Renting</label><input id="rr" value="${esc(v.renting)}" placeholder="KINTO, ARVAL…"></div></div>
    ${tipo === "or" ? `<div class="two"><div style="flex:1"><label>Comercial</label>${comSel("rv", v.comercial)}</div><div style="flex:1"><label>Tipo</label>${tipoSel("rt", v.tipo)}</div></div>
    <label>Accesorios (separados por ;)</label><input id="ra" value="${esc(v.accesorios.join("; "))}">
    <div class="two"><div style="flex:1"><label>Teléfono</label><input id="rtel" value="${esc(v.telefono)}"></div><div style="flex:1"><label>Marcacar</label><div class="ro">${d.marcacar ? "Sí, lo pide la OR" : "No lo pide la OR"}</div></div></div>` : ""}
    <div class="two"><button class="btn verde" id="rver">Ver documento</button><button class="btn grey" id="rno">Descartar</button><button class="btn redf" id="rsi">Guardar</button></div>`, true);
    $("#rj").onchange = () => { sel = C.find(x => x.coche.id === +$("#rj").value) || null; pinta(); };
    $("#rver").onclick = () => verBuffer(r.buffer);
    $("#rno").onclick = () => fin({ ok: false, nombre: "", titulo: (tipo === "or" ? "OR" : "Permiso") + " · " + (d.cliente || ""), txt: "Descartado" });
    $("#rsi").onclick = async () => {
      const motorElegido = $("#rmo").value;
      const nv = { cliente: $("#rc").value.trim().toUpperCase(), modelo: $("#rm").value.trim(), bastidor: $("#rb").value.replace(/\s/g, "").toUpperCase(), x: $("#rx").value.replace(/\s/g, "").toUpperCase(), motor: motorElegido, renting: $("#rr").value.trim().toUpperCase(),
        motor_ok: true };   // lo has visto en la ventana de revisión: ya no se vuelve a preguntar
      if (tipo === "or") Object.assign(nv, { comercial: $("#rv").value, tipo: $("#rt").value, accesorios: $("#ra").value.split(";").map(x => x.trim()).filter(Boolean), telefono: $("#rtel").value.replace(/\s/g, "") });
      try { fin(await guardar(nv, sel?.coche)); } catch (e) { console.error(e); toast(errorBD(e) || "No se pudo guardar: " + e.message); }
    };
  };
  pinta();
}
// Visor de documentos a pantalla completa, con zoom, encima de cualquier ventana
async function abrirVisor(obtenerUrl, titulo, foto) {
  let v = $("#visorx"); if (!v) { v = document.createElement("div"); v.id = "visorx"; document.body.appendChild(v); }
  S._zoom = 1;
  v.innerHTML = `<div class="vx"><div class="visorbar"><b>${esc(titulo)}</b><span><button class="ghost" data-a="zoom" data-z="-1" aria-label="Alejar">−</button><button class="ghost" data-a="zoom" data-z="1" aria-label="Ampliar">+</button><button class="btn redf" data-a="cerrarVisor">Cerrar</button></span></div><div id="visor" class="visor"><p>Cargando…</p></div></div>`;
  v.classList.add("on"); ponerZoom(true); document.documentElement.classList.add("bloq");
  try {
    const url = await obtenerUrl();
    if (foto) $("#visor").innerHTML = `<img src="${esc(url)}">`; else await pintarPDF(url, $("#visor"));
  } catch (e) { console.error(e); $("#visor").innerHTML = `<p>No se pudo abrir: ${esc(e.message)}</p>`; }
}
function cerrarVisorExtra() { modoApp(); if (!$("#modal").classList.contains("on")) document.documentElement.classList.remove("bloq"); }
const verBuffer = buf => abrirVisor(async () => URL.createObjectURL(new Blob([buf], { type: "application/pdf" })), "Documento que estás subiendo");

// ----- En vivo -----
async function webVivo() {
  const { L, T, PD } = await datosPrep(F.hoy());
  const J = await intento(() => db.jornadas(F.hoy())) || [];
  const al = [];
  L.forEach(c => {
    PD.filter(p => p.coche_id === c.id).forEach(p => al.push(`<div class="item" style="${p.tipo === "def" ? "background:var(--badbg);border-color:#f5c2c8" : "background:var(--yel);border-color:var(--yelline)"}">${p.tipo === "def" ? "Desperfecto" : "Falta"}: <b>${esc(p.texto)}</b><div class="line">${esc(c.modelo)} · ${esc(c.cliente)} · ${esc(P(p.creado_por).nombre)} · ${F.horaDe(p.creado_at)}</div></div>`));
    if (c.fin_at) al.push(`<div class="item ok"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b> terminado<div class="line">${esc(P(c.fin_por).nombre)} · ${F.horaDe(c.fin_at)}</div></div>`);
    if (!c.matricula && !(esRenting(c) && !c.paquete_postal) && c.tipo !== "expo" && c.tipo !== "taxi" && !esExpo(c) && !sinEnt(c)) al.push(`<div class="item" style="background:var(--orgbg);border-color:#f6c39e"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b> · falta el permiso</div>`);
  });
  return `<div class="top"><h1>${liveDot(true)}En vivo · ${F.corta(F.hoy())}</h1><span class="note" style="margin:0">${F.lavaderoAbierto() ? "Lavadero trabajando (07–15h)" : "Lavadero cerrado"}</span></div>
  <div class="note">Han empezado: ${J.length ? J.map(j => `<b>${esc(P(j.user_id).nombre)}</b> ${F.horaDe(j.inicio)}`).join(" · ") : "nadie todavía"}</div>
  <div class="grid2"><div><div class="sec">Avisos</div>${al.join("") || '<div class="note">Sin avisos</div>'}</div><div><div class="sec">Coches de hoy pendientes · ${L.filter(c => !c.fin_at).length} de ${L.length}</div>${L.filter(c => !c.fin_at).map(c => tarjeta(c, T, PD)).join("") || '<div class="note">Todos terminados</div>'}</div></div>`;
}

// ----- Planning del lavadero en la web (lo mismo que ven los chicos, con control de Miguel) -----
async function webLavadero() {
  const d = S.lday || (F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy()));
  const { L, T, PD } = await datosPrep(d); S.cache.lav = { L };
  const k = e => L.filter(c => estado(c, T, PD)[0] === e).length;
  const fila = (c, i) => { const s = progreso(c, T), [e, cls] = estado(c, T, PD);
    return `<tr class="${i % 2 ? "z" : ""} ${c.fin_at ? "lavfin" : ""}"><td class="nro" data-l="Nº">${i + 1}</td><td><span class="badge ${cls}">${e}</span></td><td><b>${esExpo(c) ? "Repasar exposición" : esc(c.modelo)}</b> ${motorBadge(c)}</td><td><b>${esExpo(c) ? "—" : esc(bast8(c))}</b></td><td>${c.matricula ? `<b>${esc(c.matricula)}</b>` : "—"}</td>
    <td class="cli">${esc(c.cliente)}${c.trabajo === "accesorios" ? '<br><small class="koc">SOLO ACCESORIOS · NO LIMPIAR</small>' : c.trabajo === "repaso" ? '<br><small class="koc">SOLO REPASAR</small>' : ""}${c.prep_dia && c.prep_dia < d ? `<br><small class="koc">Sin terminar del ${F.corta(c.prep_dia).slice(0, 5)}</small>` : ""}${notas(c) ? `<br><small class="koc">${esc(notas(c))}</small>` : ""}</td>
    <td>${c.entrega_fecha ? `${F.diaSemana(c.entrega_fecha).slice(0, 3)} ${cuando(c)}` : '<span class="mut">Sin cita</span>'}</td>
    <td style="min-width:120px"><div class="prog" style="margin:0"><div class="bar ${s.p === 100 ? "full" : ""}"><i style="width:${s.p}%"></i></div><small>${c.fin_at ? esc(P(c.fin_por).nombre || "") : s.p + "%"}</small></div></td>
    <td style="white-space:nowrap">${lapiz("lavEditar", c.id, "Qué hay que hacer, tipo, día y observaciones")} <button class="ghost" data-a="lavAbrir" data-id="${c.id}">Ver ficha</button> <button class="${c.fin_at ? "ghost" : "addb okb2"}" data-a="finToggle" data-id="${c.id}">${c.fin_at ? "Reabrir" : "Dar por terminado"}</button></td></tr>`; };
  return `<div class="top"><h1>Planning Lavadero</h1><div class="acts2"><button class="arr" data-a="lavDia" data-n="-1">‹</button><input type="date" id="lpick" value="${d}" style="width:auto;margin:0"><button class="arr" data-a="lavDia" data-n="1">›</button><button class="ghost" data-a="lavDia" data-n="0">Hoy</button></div></div>
  <div class="note"><b>${F.diaSemana(d)} ${F.corta(d)}</b>${F.festivo(d) ? " · FESTIVO" : ""} · ${L.length} coches · ${k("Sin empezar")} sin empezar · ${k("En curso")} en curso · ${k("Terminado")} terminados. Con «Dar por terminado» lo das por hecho tú: sale del lavadero y no pasa al día siguiente.</div>
  <div class="day"><table><tr><th class="nro">Nº</th><th>Estado</th><th>Modelo</th><th>Bastidor</th><th>Matrícula</th><th>Cliente</th><th>Entrega</th><th>Progreso</th><th></th></tr>${L.map(fila).join("") || '<tr><td colspan="9">No hay coches para este día</td></tr>'}</table></div>`;
}

function lavEditar(id) {
  const c = S.cache.lav.L.find(x => x.id === id); S._lid = id;
  const TR = [["", "Preparación completa (limpieza + checklist)"], ["accesorios", "Solo montar accesorios · NO limpiar"], ["repaso", "Solo repasar"]];
  modal(`<h2>Lavadero · ${esc(c.modelo)}</h2><p>${esc(c.cliente)} · Bastidor ${esc(bast8(c))}</p>
  <label>Qué hay que hacer</label><select id="ltr">${TR.map(([k, t]) => `<option value="${k}" ${(c.trabajo || "") === k ? "selected" : ""}>${t}</option>`).join("")}</select>
  <div class="note" style="margin:6px 0 0">Los chicos lo ven en la app con su etiqueta y solo con las tareas que tocan.</div>
  <div class="two"><div style="flex:1"><label>Tipo</label>${tipoSel("ltp", c.tipo)}</div><div style="flex:1"><label>Día de lavadero</label><input type="date" id="ldd" value="${esc(c.prep_dia || "")}"></div></div>
  <label>Accesorios (separados por ;)</label><input id="lac" value="${esc((c.accesorios || []).join("; "))}">
  <label>Observaciones · las ven los chicos arriba en rojo</label><input id="lno" value="${esc(c.notas || "")}" placeholder="HACER 1º, solo montar la bola…">
  ${btns("Guardar", "guardarLav")}`, true);
}
async function guardarLav() {
  const c = S.cache.lav.L.find(x => x.id === S._lid), tipo = $("#ltp").value;
  const p = { trabajo: $("#ltr").value || null, tipo, prep_dia: $("#ldd").value || c.prep_dia, accesorios: $("#lac").value.split(";").map(x => x.trim()).filter(Boolean), notas: $("#lno").value.trim() || null };
  if (["expo", "demo"].includes(tipo) && c.entrega_fecha && confirmar(`Los ${tipo.toUpperCase()} no se entregan. ¿Le quito la cita del ${F.corta(c.entrega_fecha)}?`)) Object.assign(p, { entrega_fecha: null, entrega_hora: null });
  await intento(async () => { await db.cambiarCoche(c.id, p); cerrar(); toast("Guardado · los chicos ya lo ven así"); render(); });
}

// ----- WhatsApp -----
const movil = t => /^(\+?34)?[67]\d{8}$/.test((t || "").replace(/\s/g, ""));
const nombreDe = c => { const p = nombrePila(c.cliente); return p ? cap(p.split(" ")[0]) + (p.split(" ")[1] && NOMBRES_PILA.has(sinAcentos(p.split(" ")[1])) ? " " + cap(p.split(" ")[1]) : "") : ""; };
const waTo = (tel, txt) => "https://wa.me/34" + (tel || "").replace(/\D/g, "").replace(/^34(?=\d{9}$)/, "") + "?text=" + encodeURIComponent(txt);
async function pendWA() {
  const man = F.laborableSiguiente(F.hoy());
  const R = (await db.cochesEntrega(man, man)).filter(c => !c.wa_recordatorio);
  const E0 = await db.cochesEntrega(F.sumar(F.hoy(), -16), F.sumar(F.hoy(), -2)), hace7 = Date.parse(F.ahoraISO()) - 7 * 864e5, hoyD = F.hoy();
  // El teléfono se borra 7 días después de enviar la encuesta (así se puede deshacer si no llegó a enviarse)
  for (const c of E0.filter(c => c.wa_encuesta && c.telefono && Date.parse(c.wa_encuesta) < hace7)) { try { await db.cambiarCoche(c.id, { telefono: null }); c.telefono = null; } catch (e) {} }
  const om = new Set(S.ajustes.waOmitir || []);
  const E = E0.filter(c => c.telefono && !om.has(c.id) && (!c.wa_encuesta || Date.parse(c.wa_encuesta) >= hace7) && (c.wa_encuesta || c.entrega_fecha >= F.sumar(F.hoy(), -9)));
  const Rtodos = await db.cochesEntrega(man, man), envHoy = [...Rtodos.filter(c => c.wa_recordatorio), ...E.filter(c => c.wa_encuesta)].filter(c => diaLocal(c.wa_recordatorio || c.wa_encuesta) === hoyD).length;
  return { man, R, E, n: R.length + E.filter(c => !c.wa_encuesta).length, envHoy };
}
function textoRec(c) {
  const a = S.ajustes, guia = (a.guias || {})[c.modelo] || "";
  let t = (a.txt_rec || TXT_RECORDATORIO).replace("{nombre}", nombreDe(c) ? " " + nombreDe(c) : "").replace(/\{modelo\}/g, c.modelo || "coche").replace("{matricula}", c.matricula ? " (matrícula " + c.matricula + ")" : "")
    .replace("{dia}", F.diaSemana(c.entrega_fecha).toLowerCase()).replace("{fecha}", F.corta(c.entrega_fecha)).replace("{hora}", (c.entrega_hora || "") + "h").replace("{video}", a.video || "").replace("{guia}", guia);
  // Si falta algún enlace, se quita esa línea entera (el mensaje sigue siendo válido)
  t = t.split("\n").filter(l => !/^-\s.*:\s*$/.test(l.trim())).join("\n");
  if (!a.video && !guia) t = t.replace(/\n*Para que la entrega sea más ágil[^\n]*\n?/, "\n").replace(/\n*Así en la entrega[^\n]*\n?/, "\n");
  return t.replace(/\n{3,}/g, "\n\n").trim();
}
const textoEnc = c => (S.ajustes.txt_enc || TXT_ENCUESTA).replace("{nombre}", nombreDe(c) ? " " + nombreDe(c) : "").replace("{modelo}", c.modelo || "coche");
const diaLocal = t => { const d = new Date(t); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
async function webWA() {
  const hoy = F.hoy(), D = S.waDia || hoy, dias = F.semanaDe(D), lun = dias[0];
  await pendWA();                                              // borra los teléfonos de encuestas de hace más de 7 días
  const todos = await db.cochesEntrega(F.sumar(lun, -16), F.sumar(lun, 10)), desde = S.ajustes.waDesde || "", om = new Set(S.ajustes.waOmitir || []);
  S.cache.wa = { L: todos };
  const enviado = (c, k) => c[k] && c[k] >= desde;
  const envRec = d => todos.filter(c => enviado(c, "wa_recordatorio") && diaLocal(c.wa_recordatorio) === d);
  const envEnc = d => todos.filter(c => enviado(c, "wa_encuesta") && diaLocal(c.wa_encuesta) === d);
  const tocaRec = d => d < hoy ? [] : todos.filter(c => c.entrega_fecha === F.laborableSiguiente(d) && !c.wa_recordatorio).sort((a, b) => (a.entrega_hora || "").localeCompare(b.entrega_hora || ""));
  const tocaEnc = d => d < hoy ? [] : todos.filter(c => c.telefono && !c.wa_encuesta && !om.has(c.id) && c.entrega_fecha <= F.sumar(d, -2) && c.entrega_fecha >= F.sumar(d, -9) && (!desde || c.entrega_fecha >= desde.slice(0, 10) || d === hoy)).sort((a, b) => a.entrega_fecha.localeCompare(b.entrega_fecha));
  const tel = c => !c.telefono ? '<span class="badge b-yel">Sin teléfono</span>' : movil(c.telefono) ? esc(c.telefono) : `<span class="koc">${esc(c.telefono)}</span> <span class="badge b-yel">Fijo</span>`;
  const cal = dias.map(d => { const p = d < hoy, n = p ? envRec(d).length + envEnc(d).length : 0, r = tocaRec(d).length, e = tocaEnc(d).length;
    return `<button class="wad ${d === D ? "on" : ""} ${d === hoy ? "hoy" : ""}" data-a="waDia" data-d="${d}"><small>${F.diaSemana(d).slice(0, 2)} ${d.slice(8)}</small><b>${p ? (n ? "✓ " + n : "—") : (r + e ? `${r} · ${e}` : "—")}</b></button>`; }).join("");
  const pend = (L, t) => L.length ? L.map(c => `<div class="warow"><b>${t === "rec" ? esc(c.entrega_hora || "") + "h" : F.corta(c.entrega_fecha).slice(0, 5)}</b><span class="cli">${esc(c.cliente)}<small>${esc(c.modelo)} · ${tel(c)}</small></span><button class="wa" data-a="wa" data-t="${t}" data-id="${c.id}">${movil(c.telefono) ? "Enviar" : "Añadir móvil"}</button></div>`).join("") : `<div class="wavac">Nada que enviar</div>`;
  const env = (L, t) => L.length ? L.map(c => `<div class="warow"><b class="wacuando">${(x => F.corta(diaLocal(x)).slice(0, 5) + "<br>" + new Date(x).toTimeString().slice(0, 5))(c[t === "rec" ? "wa_recordatorio" : "wa_encuesta"])}</b><span class="cli">${esc(c.cliente)}<small>${esc(c.modelo)}</small></span><button class="ghost" data-a="waDeshacer" data-t="${t}" data-id="${c.id}" title="Si no llegó a enviarse">Deshacer</button></div>`).join("") : `<div class="wavac">Ninguno</div>`;
  const R = tocaRec(D), E = tocaEnc(D), pasado = D < hoy;
  return `<div class="top"><h1>WhatsApp</h1></div>
  <div class="wacal"><button class="ghost" data-a="waDia" data-d="${F.sumar(lun, -7)}" aria-label="Semana anterior">‹</button><div class="wads">${cal}</div><button class="ghost" data-a="waDia" data-d="${F.sumar(lun, 7)}" aria-label="Semana siguiente">›</button></div>
  <div class="note" style="margin:4px 0 10px">${D === hoy ? "Hoy" : F.diaSemana(D) + " " + F.corta(D)} · ${pasado ? "lo que se envió ese día" : "días pasados: lo enviado · hoy y siguientes: recordatorios · encuestas"}</div>
  ${pasado ? "" : `<div class="wagrid">
    <div class="wabox"><h3>Recordar cita <span>${R.length}</span></h3><p>Entregas del ${F.diaSemana(F.laborableSiguiente(D)).toLowerCase()} ${F.corta(F.laborableSiguiente(D))}</p>${pend(R, "rec")}</div>
    <div class="wabox"><h3>Encuesta <span>${E.length}</span></h3><p>Entregados hace 2 días o más</p>${pend(E, "enc")}</div></div>`}
  <div class="wagrid">
    <div class="wasent"><h3>Recordatorios enviados <span>${envRec(D).length}</span></h3>${env(envRec(D), "rec")}</div>
    <div class="wasent"><h3>Encuestas enviadas <span>${envEnc(D).length}</span></h3>${env(envEnc(D), "enc")}</div></div>
  <div class="note">Solo se marca como enviado si confirmas que lo enviaste; si te equivocas, pulsa «Deshacer». El teléfono del cliente se borra solo 7 días después de enviar la encuesta.
  <br><button class="ghost" style="margin-top:8px" data-a="waReset">Empezar de cero</button></div>`;
}
function abrirWA(id, tipo) {
  const c = S.cache.wa.L.find(x => x.id === id);
  if (!movil(c.telefono)) { modal(`<h2>${esc(c.cliente)}</h2><p>${c.telefono ? "En la OR viene un fijo (" + esc(c.telefono) + "). " : ""}Añade un móvil.</p><input id="nt" placeholder="6XX XXX XXX">${btns("Guardar", "guardarTel")}`); S._wid = id; return; }
  const txt = tipo === "rec" ? textoRec(c) : textoEnc(c), img = tipo === "rec" ? (S.ajustes.imgs || {})[c.modelo] : null;
  modal(`<h2>${tipo === "rec" ? "Recordar cita" : "Pedir encuesta"} · ${esc(c.cliente)}</h2><p>${esc(c.telefono)} · ${esc(c.modelo)}</p>

  <label>Mensaje (puedes retocarlo)</label><textarea id="rx" style="min-height:220px">${esc(txt)}</textarea>
  ${img ? `<div class="steps"><b>1.</b> Pulsa <b>Abrir WhatsApp</b> y envía el texto.<br><b>2.</b> Pulsa <b>Copiar infografía</b> y en el chat haz <b>Ctrl+V</b>.<div style="display:flex;gap:10px;align-items:center;margin-top:8px"><img src="${img}" style="height:60px;border-radius:6px"><button class="ghost" data-a="copiarImg" data-m="${esc(c.modelo)}">Copiar infografía</button></div></div>` : ""}
  <div class="two"><button class="btn grey" data-a="cerrar">Cancelar</button><a class="btn wa2" id="wl" href="${waTo(c.telefono, txt)}" target="_blank" rel="noopener">Abrir WhatsApp</a></div>`, true);
  $("#rx").oninput = () => $("#wl").href = waTo(c.telefono, $("#rx").value);
  if (F.enSim()) { $("#wl").removeAttribute("href"); $("#wl").removeAttribute("target"); $("#wl").textContent = "Simular envío"; $("#rx").oninput = null; toast("Simulación: no se abre WhatsApp de verdad"); }
  // No se marca nada hasta que confirmes que de verdad lo enviaste
  $("#wl").onclick = () => setTimeout(() => modal(`<h2>¿Has enviado el WhatsApp?</h2><p>${esc(c.cliente)} · ${tipo === "rec" ? "recordatorio de la cita" : "encuesta"}</p>
    <div class="two"><button class="btn grey" data-a="waNo">No, no lo envié</button><button class="btn wa2" data-a="waSi" data-id="${id}" data-t="${tipo}">Sí, enviado</button></div>`), 600);
}
async function copiarImg(m) { try { const b = await (await fetch(S.ajustes.imgs[m])).blob(); await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]); toast("Copiada. En el chat pulsa Ctrl+V"); } catch (e) { toast("No se pudo copiar: arrástrala al chat"); } }

// ----- Taxis -----
// Toma taquimétrica: todos los taxis salvo Corolla Sedan y bZ4X, y salvo los que marques a mano como «no lleva»
const necesitaToma = c => !/corolla sedan|bz4x/i.test(c.modelo || "") && !(S.ajustes.sinToma || {})[c.id];
const taxiOk = c => c.taxi_cierre && c.taxi_or && c.taxi_docu && (!necesitaToma(c) || c.taxi_toma);
// Etapas de un taxi: cierre → (OR) → día de lavado (lo eliges tú) → lavado → Malaver rotula → lo entrega Malaver, o vuelve y lo entregas tú
const etapaTaxi = c => c.entregado ? 6 : (c.taxi_vuelta || c.entrega_fecha || (S.ajustes.taxiYo || []).includes(c.id)) ? 5 : c.taxi_malaver ? 4 : c.fin_at ? 3 : c.prep_dia ? 2 : 1;
const ETAPAS_TAXI = { 1: ["Sin día de lavado", "Cuando quieras que se prepare, ponle día"], 2: ["En el lavadero", ""], 3: ["Lavado · listo para llevar a Malaver", ""], 4: ["En Malaver rotulando", "Lo entrega Malaver, o vuelve a la tienda y lo entregas tú"], 5: ["En la tienda · lo entrego yo", ""], 6: ["Entregados", ""] };
async function webTaxis() {
  const TT = await db.cochesTaxi(), ent = !!S.taxiEnt, nEnt = TT.filter(c => c.entregado).length;
  const L = TT.filter(c => !!c.entregado === ent);
  const T = await db.tareas(L.map(c => c.id)); S.cache.taxi = { L };
  const chk = (c, k, lab) => c[k] ? `<button class="okc tick" data-a="taxiChk" data-id="${c.id}" data-k="${k}" title="Pulsa para desmarcar">✓</button>` : `<button class="ghost" data-a="taxiChk" data-id="${c.id}" data-k="${k}">${lab}</button>`;
  const nt = L.filter(c => necesitaToma(c) && !c.taxi_toma).length;
  const lavado = c => c.fin_at ? `<span class="badge b-ok">Lavado ${F.corta(c.fin_at.slice(0, 10)).slice(0, 5)}</span>` : c.prep_dia ? `<button class="badge ${progreso(c, T).d ? "b-curso" : "b-pend"}" style="border:0;cursor:pointer" data-a="taxiDia" data-id="${c.id}" title="Cambiar día">${progreso(c, T).d ? "En curso" : F.diaSemana(c.prep_dia).slice(0, 3) + " " + F.corta(c.prep_dia).slice(0, 5)}</button>` : `<button class="addb" data-a="taxiDia" data-id="${c.id}">Poner día</button>`;
  const destino = c => { const e = etapaTaxi(c);
    if (e === 6) return `<span class="badge b-ok">${c.entrega_fecha ? "Lo entregué yo " + F.corta(c.entrega_fecha) : "Entregado por Malaver"}</span> <button class="ghost" data-a="taxiFin" data-id="${c.id}">Deshacer</button>`;
    if (e === 5) return `${c.taxi_malaver ? `<small class="mut">Rotulado en Malaver · vuelto ${c.taxi_vuelta ? F.corta(c.taxi_vuelta).slice(0, 5) : ""}</small> ` : ""}${c.entrega_fecha ? `<button class="badge b-curso" style="border:0;cursor:pointer" data-a="taxiYo" data-id="${c.id}">Cita ${cuando(c)}</button>` : `<button class="addb" data-a="taxiYo" data-id="${c.id}">Dar cita</button>`} <button class="ghost" data-a="taxiFin" data-id="${c.id}">✓ Entregado</button>`;
    if (e === 4) return `<small class="mut">Desde ${F.corta(c.taxi_malaver).slice(0, 5)}</small> <button class="ghost" data-a="taxiFin" data-id="${c.id}">✓ Lo entregó Malaver</button> <button class="ghost" data-a="taxiVuelta" data-id="${c.id}">Vuelve a la tienda</button>`;
    return `<button class="ghost" data-a="taxiMalaver" data-id="${c.id}" ${e === 3 ? "" : 'title="Aún no está lavado"'}>Llevado a Malaver</button> <button class="ghost" data-a="taxiYo" data-id="${c.id}">Lo entrego yo</button>`; };
  const fila = (c, k) => `<tr class="${k % 2 ? "z" : ""}"><td class="nro" data-l="Nº">${k + 1}</td><td><b>${esc(c.modelo)}</b></td><td class="cli">${esc(c.cliente)}${c.notas ? `<br><small class="koc">${esc(c.notas)}</small>` : ""}</td><td>${esc(bast8(c))}</td><td>${chk(c, "taxi_cierre", "Marcar")}</td><td>${c.doc_or ? `<button class="vdoc ok" data-a="doc" data-p="${esc(c.doc_or)}">Ver</button>` : chk(c, "taxi_or", "Marcar")}</td><td>${(S.ajustes.docus || {})[c.id] && c.taxi_docu ? `<button class="vdoc ok" data-a="doc" data-p="${esc(S.ajustes.docus[c.id])}">Ver</button>` : chk(c, "taxi_docu", "Marcar")}</td>
  <td>${!necesitaToma(c) ? `<span style="color:#b0b0b6">No aplica</span>${(S.ajustes.sinToma || {})[c.id] ? ` <button class="mini" data-a="tomaSi" data-id="${c.id}" title="Volver a pedir toma">deshacer</button>` : ""}` : c.taxi_toma ? `<button class="okc tick" data-a="taxiChk" data-id="${c.id}" data-k="taxi_toma" title="Pulsa para desmarcar">✓</button> <small style="color:var(--mut)">${F.corta(c.taxi_toma).slice(0, 5)}</small>` : `<button class="ghost warnb" data-a="taxiToma" data-id="${c.id}">Pedir toma</button> <button class="mini" data-a="tomaNo" data-id="${c.id}" title="Este coche no lleva toma taquimétrica">No lleva</button>`}</td>
  <td>${lavado(c)}</td><td class="tdest">${destino(c)}</td><td class="pencell">${lapiz("taxiEditar", c.id, "Editar taxi")}</td></tr>`;
  const cab = `<tr><th class="nro">Nº</th><th>Modelo</th><th>Cliente</th><th>Bastidor</th><th>Cierre</th><th>OR</th><th>Docu</th><th>Toma</th><th>Lavadero</th><th>Malaver / entrega</th><th></th></tr>`;
  const grupos = ent ? [6] : [1, 2, 3, 4, 5];
  const cuerpo = grupos.map(g => { const G = L.filter(c => etapaTaxi(c) === g).sort((a, b) => (a.prep_dia || a.creado_at || "").localeCompare(b.prep_dia || b.creado_at || "")); if (!G.length) return "";
    return `<div class="sec">${ETAPAS_TAXI[g][0]} · ${G.length}${ETAPAS_TAXI[g][1] ? ` <small style="text-transform:none;font-weight:500">— ${ETAPAS_TAXI[g][1]}</small>` : ""}</div><div class="day"><table>${cab}${G.map(fila).join("")}</table></div>`; }).join("");
  return `<div class="top"><h1>Taxis</h1><div class="acts2"><button class="ghost" data-a="taxiEnt">${ent ? "← Volver a taxis en curso" : `Taxis entregados (${nEnt})`}</button><button class="addb" data-a="taxiNuevo">+ Nuevo taxi (cierre económico)</button></div></div>
  ${ent ? "" : `<label class="drop peq" id="drop"><b>Sube aquí CIERRES, OR y DOCU</b> · arrástralos o pulsa (varios a la vez) · cada uno va solo a su taxi por el bastidor<input type="file" id="fdrop" accept="application/pdf,.zip,application/zip,image/*" multiple style="display:none"></label>`}
  ${nt && !ent ? `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span><b>Recordatorio:</b> pedir la toma taquimétrica de ${nt} taxi${nt > 1 ? "s" : ""}.</span></div>` : ""}
  ${cuerpo || `<div class="empty"><b>${ent ? "Ningún taxi entregado todavía" : "No hay taxis en curso"}</b></div>`}`;
}
function taxiNuevo() {
  modal(`<h2>Nuevo taxi</h2><p>Datos del cierre económico</p>
  <div class="two"><div style="flex:1"><label>Apellidos</label><input id="ta"></div><div style="flex:1"><label>Nombre</label><input id="tn"></div></div>
  <div class="two"><div style="flex:1"><label>Modelo</label>${modeloIn("tm", "Corolla Sedan")}</div><div style="flex:1"><label>Bastidor</label><input id="tb"></div></div>
  <label>Día de lavado (puedes dejarlo para luego)</label><input type="date" id="td" value="">${btns("Añadir", "guardarTaxi")}`);
}
async function guardarTaxi() {
  const o = { tipo: "taxi", comercial: "MALAVER", cliente: ($("#ta").value + " " + $("#tn").value).trim().toUpperCase(), modelo: $("#tm").value.trim(), bastidor: $("#tb").value.trim().toUpperCase() || null, prep_dia: $("#td").value || null, taxi_cierre: true };
  await intento(async () => { const prev = o.bastidor ? (await db.cochePorChasis(o.bastidor.slice(-6)))[0] : null; if (prev) await db.cambiarCoche(prev.id, o); else await db.crearCoche(o); cerrar(); toast(o.prep_dia ? "Taxi añadido al lavadero" : "Taxi añadido · ponle día cuando quieras"); render(); });
}
function taxiYo(id) {
  const c = S.cache.taxi.L.find(x => x.id === id);
  modal(`<h2>Lo entrego yo</h2><p>${esc(c.modelo)} · ${esc(c.cliente)}. Entra en tu Planning Entregas como una entrega normal.${c.fin_at ? " Como ya está lavado, el día anterior saldrá como SOLO REPASAR." : ""}</p>
  <div class="two"><div style="flex:1.4"><label>Día</label>${diaSel("yd", c.entrega_fecha || F.laborableSiguiente(F.hoy()))}</div><div style="flex:1"><label>Hora</label>${horaSel("yh", c.entrega_hora || "10:00")}</div></div>${mismoDia}
  <div class="note" id="yp" style="margin-bottom:10px"></div>
  ${c.entrega_fecha ? `<button class="btn grey" style="width:100%;margin-bottom:8px" data-a="taxiSinCita">Quitar la cita</button>` : `<button class="btn grey" style="width:100%;margin-bottom:8px" data-a="taxiYoSinCita">Aún no tengo la cita · pasarlo a Citas pendientes</button>`}${btns("Guardar con esta cita", "guardarTaxiYo")}`, true); S._tid = id; avisoPrep("yd", "yp");
}

// ----- Homologaciones de bola de remolque -----
// Flujo: permiso + ficha técnica → PC FT.pdf → certificado de taller → solicitud → conformidad → imprimir todo
const DOCS_HOMO = [["ft", "Ficha técnica"]];
// Elige la bola por el modelo y lo que dice la OR (fija / desmontable)
function elegirBola(c) {
  const h = homo(c.id); if (h.bola) return BOLAS.find(b => b.ref === h.bola);
  const cand = BOLAS.filter(b => b.modelo.test(c.modelo || "")), acc = (c.accesorios || []).join(" ");
  if (cand.length <= 1) return cand[0] || null;
  if (/DESMONT|EXTRA[IÍ]BLE|VERTICAL/i.test(acc)) return cand.find(b => /desmontable/i.test(b.clase)) || cand[0];
  return cand.find(b => /^fija$/i.test(b.clase)) || cand[0];
}
const vehiculoHomo = c => VEHICULOS_HOMO.find(v => v.re.test(c.modelo || "")) || { denominacion: "TOYOTA " + (c.modelo || "").toUpperCase(), tipo: "", variante: "", contrasena: "" };
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const fechaLarga = iso => `${iso.slice(8, 10)} de ${MESES[+iso.slice(5, 7) - 1]} de ${iso.slice(0, 4)}`;
// Tipo, variante, contraseña y denominación: del permiso y de la ficha técnica (texto del PDF)
async function textoDoc(path) {
  const b = await bytesDoc(path), r = await leerPDF({ name: "d.pdf", arrayBuffer: async () => b.buffer.slice(0) }, () => {}); return r.paginas.join("\n");
}
async function datosDocs(c) {
  const h = homo(c.id), d = h.docs || {}, out = {};
  const g = (t, re) => ((t.match(re) || [])[1] || "").trim();
  try { if (d.ft) { const t = await textoDoc(d.ft), d2 = t.match(/D\.2\s+([A-Z0-9]+\([A-Z,]+\))\s*\/\s*([A-Z0-9]+\([A-Z,]+\))/);
      if (d2) { out.tipo = d2[1]; out.variante = d2[2]; } out.contrasena = g(t, /\bK\s+([eE]\d{1,2}\*\d{4}\/\d+\*\d+\*\d+)/); out.denominacion = g(t, /D\.3\s+([A-Z0-9 \-]+?)(?:\s{2,}|\n)/); } } catch (e) { console.error(e); }
  try { if (c.doc_permiso) { const t = await textoDoc(c.doc_permiso);
      out.tipo = out.tipo || g(t, /\bTipo:\s*([A-Z0-9]+\([A-Z,]+\))/); out.variante = out.variante || g(t, /\bVariante:\s*([A-Z0-9]+\([A-Z,]+\))/);
      out.contrasena = out.contrasena || g(t, /Contraseña Homologaci[oó]n:\s*([eE]\d{1,2}\*\d{4}\/\d+\*\d+\*\d+)/); out.denominacion = out.denominacion || g(t, /Modelo:\s*(TOYOTA [A-Z0-9 \-]+?)(?:\s{2,}|\n)/);
      out.matricula = g(t, /Matr[ií]cula:\s*(\d{4}[A-Z]{3})/); } } catch (e) { console.error(e); }
  Object.keys(out).forEach(k => { if (!out[k]) delete out[k]; }); return out;
}
async function datosCert(c) {          // todo lo que necesita el certificado, sin preguntar si se puede
  const h = homo(c.id), v = vehiculoHomo(c), leidos = await datosDocs(c), b = elegirBola(c);
  const d = { tipo: v.tipo, variante: v.variante, contrasena: v.contrasena, denominacion: v.denominacion, ...leidos, matricula: (leidos.matricula || c.matricula || "").toUpperCase(), bastidor: (c.bastidor || "").toUpperCase(), fecha: F.hoyReal(), ...(h.datos || {}) };
  d.bola = (h.datos || {}).bola || (b && b.ref);
  const dudas = [];
  if (!leidos.contrasena && !(h.datos || {}).contrasena) dudas.push("La contraseña de homologación sale del catálogo, no de la ficha técnica. Compruébala.");
  if (BOLAS.filter(x => x.modelo.test(c.modelo || "")).length > 1 && !h.bola && !(h.datos || {}).bola && !bolaSegura(c)) dudas.push("Este modelo tiene varias bolas y la OR no dice cuál. Elige la correcta.");
  if (!d.matricula || !d.bastidor || !d.bola) dudas.push("Faltan datos.");
  return { d, dudas };
}
const bolaSegura = c => /DESMONT|EXTRA[IÍ]BLE|VERTICAL|FIJA/i.test((c.accesorios || []).join(" "));
async function generarCert(id, formato, revisar) {
  const c = await db.coche(id); toast("Leyendo permiso y ficha técnica…");
  const { d, dudas } = await datosCert(c);
  if (!revisar && !dudas.length) return bajarCert(id, d, formato);
  modal(`<h2>Certificado de taller</h2><p>${esc(c.modelo)} · ${esc(c.cliente)}</p>
  ${dudas.map(x => `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span>${esc(x)}</span></div>`).join("")}
  <label>Bola montada</label><select id="cb">${BOLAS.map(x => `<option value="${x.ref}" ${x.ref === d.bola ? "selected" : ""}>${x.ref} · ${esc(x.clase)} · ${x.aim}</option>`).join("")}</select>
  <div class="two"><div style="flex:1"><label>Tipo</label><input id="ct" value="${esc(d.tipo)}"></div><div style="flex:1"><label>Variante</label><input id="cv" value="${esc(d.variante)}"></div></div>
  <div class="two"><div style="flex:1.3"><label>Contraseña de homologación</label><input id="cc" value="${esc(d.contrasena)}"></div><div style="flex:1"><label>Denominación comercial</label><input id="cdn" value="${esc(d.denominacion)}"></div></div>
  <div class="two"><div style="flex:1"><label>Matrícula</label><input id="cm" value="${esc(d.matricula)}"></div><div style="flex:1.3"><label>Bastidor</label><input id="cbs" value="${esc(d.bastidor)}"></div></div>
  <label>Fecha del certificado</label><input type="date" id="cf" value="${esc(d.fecha)}">
  <div class="two" style="margin-top:14px"><button class="btn redf" style="flex:1" data-a="guardarCert" data-f="pdf">Guardar y bajar PDF</button><button class="btn" style="flex:1" data-a="guardarCert" data-f="docx">Guardar y bajar Word</button></div>
  <button class="btn ghost" style="width:100%;margin-top:8px" data-a="cerrar">Cancelar</button>`, true);
  S._certId = id;
}
async function bajarCert(id, d, formato) {
  const bola = BOLAS.find(b => b.ref === d.bola), firma = await firmaBytes();
  const P = parrafosCert(d, bola), nom = `${d.matricula} CERT TALLER`;
  if (formato === "docx") descargarComo(await docxCert(P, firma), nom + ".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  else descargar(await pdfCert(P, firma), nom + ".pdf");
  await guardarHomo(id, { bola: bola.ref, generado: F.hoy() });
}
// Abre el cuadro de imprimir del navegador con el PDF, sin abrir pestañas. Si el navegador no deja, lo descarga.
function imprimirPDF(bytes, nombre) {
  const u = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  document.querySelectorAll("iframe.impr").forEach(f => f.remove());
  const f = document.createElement("iframe"); f.className = "impr"; f.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0";
  let hecho = false;
  f.onload = () => setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); hecho = true; } catch (e) { console.error(e); } if (!hecho) { descargar(bytes, nombre); toast("Descargado: ábrelo y dale a imprimir"); } }, 400);
  f.src = u; document.body.appendChild(f);
}
function descargarComo(bytes, nombre, tipo) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: tipo })); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); }
async function firmaBytes() {
  const p = S.ajustes.firma; if (!p) return null; if (S._firma && S._firma.p === p) return S._firma.b;
  try { const b = await bytesDoc(p), im = await createImageBitmap(new Blob([b])); S._firma = { p, b: { bytes: b, w: im.width, h: im.height } }; return S._firma.b; } catch (e) { console.error(e); return null; }
}
// Párrafos del certificado (los usan el PDF y el Word)
// En OBSERVACIONES van en negrita los datos que cambian de una bola a otra
const negritaBola = t => t
  .replace(/(fabricad[oa]s? por )([^,]+)/g, "$1**$2**")
  .replace(/(referencia (?:original TOYOTA )?)((?:AIM )?[A-Z0-9][A-Z0-9 \-]*[0-9])/g, "$1**$2**")
  .replace(/(clase )([A-Z0-9\-]+)/g, "$1**$2**")
  .replace(/(tipo )([0-9][A-Z0-9]*)/g, "$1**$2**")
  .replace(/(homologación )([Ee]\d+\*[0-9A-Z\-]+\*[0-9]+)/g, "$1**$2**")
  .replace(/(Carga vertical máxima: )([0-9]+ ?kg)/g, "$1**$2**")
  .replace(/(Código de Reforma: )([0-9.]+)/g, "$1**$2**");
function parrafosCert(d, bola) {
  const runs = (plantilla, vals = {}) => plantilla.split(/\*\*(.+?)\*\*/).map((t, i) => ({ t: t.replace(/\{(\w+)\}/g, (_, k) => vals[k] || ""), b: i % 2 === 1 })).filter(r => r.t);
  const P = [];
  CERT_TALLER.cabecera.forEach((t, i) => P.push({ r: [{ t, b: true }], al: "center", sz: 12, after: i === 2 ? 26 : 2 }));
  P.push({ r: runs(CERT_TALLER.intro), al: "just", after: 14 });
  P.push({ r: [{ t: "CERTIFICA", b: true }], al: "center", sz: 12, after: 12 });
  P.push({ r: runs(CERT_TALLER.certifica, d), al: "just", after: 6 });
  CERT_TALLER.puntos.forEach(t => P.push({ r: runs(t), al: "just", vineta: true, after: 3 }));
  P.push({ r: runs(CERT_TALLER.observaciones), al: "left", before: 12, after: 6 });
  P.push({ r: runs(negritaBola(bola.texto)), al: "just", after: 8 });
  P.push({ r: runs(negritaBola(bola.nota)), al: "just", after: 12 });
  P.push({ r: runs(CERT_TALLER.garantia), al: "just", after: 22 });
  P.push({ r: [{ t: `Camas a ${fechaLarga(d.fecha)}`, b: false }], al: "right", after: 0 });
  CERT_TALLER.firma.forEach((t, i) => P.push({ r: runs(t), al: "right", firma: i === 0, bloqueFirma: true }));   // la firma y el sello van en el hueco, encima de «Firma y sello»
  return P;
}
const FIRMA_MAX = { w: 190, h: 95 };            // tamaño máximo de firma+sello en el papel (puntos)
const medidaFirma = f => { const k = Math.min(FIRMA_MAX.w / f.w, FIRMA_MAX.h / f.h); return { w: f.w * k, h: f.h * k }; };
async function pdfCert(P, firma) {
  const { PDFDocument, StandardFonts, rgb } = await pdfLib(), doc = await PDFDocument.create(); let pag = doc.addPage([595, 842]);
  const fn = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold), img = firma ? await doc.embedPng(firma.bytes) : null;
  const X = 70, W = 595 - 140, SZ = 10.5; let y = 800;
  // la columna de la firma: tan ancha como su línea más larga (así las tres líneas empiezan a la misma altura, pegadas a la derecha)
  S._anchoFirma = Math.max(...P.filter(p => p.bloqueFirma).map(p => p.r.reduce((a, r) => a + [...r.t].reduce((b, ch) => b + (r.b ? fb : fn).widthOfTextAtSize(ch, SZ), 0), 0)));
  for (const p of P) {
    const sz = p.sz || SZ, ind = p.vineta ? 18 : 0, ancho = W - ind; y -= p.before || 0;
    if (p.firma) { const alto = img ? medidaFirma(firma).h : 0; y -= Math.max(95, alto + 20); if (img) { const m = medidaFirma(firma); pag.drawImage(img, { x: X + W - Math.max(m.w, S._anchoFirma), y: y + sz * 1.2, width: m.w, height: m.h }); } }
    // palabras (una palabra puede tener trozos en negrita y sin negrita, p. ej. "TOYOTA,")
    const pal = []; let cur = null;
    p.r.forEach(r => r.t.split(/(\s+)/).forEach(t => { if (!t) return; if (/^\s+$/.test(t)) { cur = null; return; }
      if (!cur) { cur = { seg: [] }; pal.push(cur); } cur.seg.push({ t, f: r.b ? fb : fn }); }));
    const ancho1 = (t, f) => [...t].reduce((a, ch) => a + f.widthOfTextAtSize(ch, sz), 0);   // sin kerning: así lo pinta pdf-lib
    pal.forEach(o => { o.ww = o.seg.reduce((a, g) => a + ancho1(g.t, g.f), 0); });
    const sp = ancho1(" ", fn), lineas = []; let ln = [], cw = 0;
    pal.forEach(o => { if (ln.length && cw + sp + o.ww > ancho) { lineas.push(ln); ln = []; cw = 0; } cw += (ln.length ? sp : 0) + o.ww; ln.push(o); });
    if (ln.length) lineas.push(ln);
    lineas.forEach((ln, li) => {
      if (y < 34) { pag = doc.addPage([595, 842]); y = 800; }
      const natural = ln.reduce((a, o) => a + o.ww, 0), total = natural + sp * (ln.length - 1);
      const justo = p.al === "just" && li < lineas.length - 1 && ln.length > 1, hueco = justo ? (ancho - natural) / (ln.length - 1) : sp;
      let x = p.al === "center" ? (595 - total) / 2 : p.bloqueFirma ? X + W - S._anchoFirma : p.al === "right" ? X + W - total : X + ind;
      if (p.vineta && li === 0) pag.drawText("-", { x: X + 4, y, size: sz, font: fn, color: rgb(0, 0, 0) });
      ln.forEach(o => { let xx = x; o.seg.forEach(g => { pag.drawText(g.t, { x: xx, y, size: sz, font: g.f, color: rgb(0, 0, 0) }); xx += ancho1(g.t, g.f); }); x += o.ww + hueco; });
      y -= sz * 1.42;
    });
    y -= p.after || 0;
  }
  return await doc.save();
}
// ---- Word (.docx) hecho a mano: un zip sin comprimir con el XML del documento ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = d => { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipSinComprimir(files) {
  const enc = new TextEncoder(), partes = [], central = []; let off = 0;
  for (const f of files) {
    const n = enc.encode(f.name), d = typeof f.data === "string" ? enc.encode(f.data) : f.data, crc = crc32(d);
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    partes.push(new Uint8Array(h.buffer), n, d);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), n); off += 30 + n.length + d.length;
  }
  const cs = central.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...partes, ...central, new Uint8Array(e.buffer)]).arrayBuffer();
}
async function docxCert(P, firma) {
  const x = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const JC = { just: "both", center: "center", right: "right", left: "left" };
  const run = (r, sz) => `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${r.b ? "<w:b/>" : ""}<w:sz w:val="${Math.round(sz * 2)}"/></w:rPr><w:t xml:space="preserve">${x(r.t)}</w:t></w:r>`;
  const EMU = 12700; let imgXML = "";
  if (firma) { const m = medidaFirma(firma), cx = Math.round(m.w * EMU), cy = Math.round(m.h * EMU);
    imgXML = `<w:p><w:pPr><w:ind w:left="5200"/><w:spacing w:before="400" w:after="0"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Firma y sello"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="firma.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdFirma"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`; }
  const cuerpo = P.map(p => { const sz = p.sz || 10.5;
    const pp = p.bloqueFirma ? `<w:pPr><w:jc w:val="left"/><w:ind w:left="5200"/><w:spacing w:before="0" w:after="0" w:line="300" w:lineRule="auto"/></w:pPr>` : `<w:pPr><w:jc w:val="${JC[p.al]}"/><w:spacing w:before="${Math.round((p.before || 0) * 20)}" w:after="${Math.round((p.after || 0) * 20)}" w:line="300" w:lineRule="auto"/>${p.vineta ? '<w:ind w:left="567" w:hanging="283"/>' : ""}</w:pPr>`;
    const runs = (p.vineta ? [{ t: "-\t", b: false }] : []).concat(p.r).map(r => run(r, sz)).join("");
    return (p.firma ? (imgXML || `<w:p><w:pPr><w:spacing w:before="0" w:after="1900"/></w:pPr></w:p>`) : "") + `<w:p>${pp}${runs}</w:p>`; }).join("");
  const docXML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${cuerpo}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="1400" w:bottom="680" w:left="1400" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const files = [
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: "word/_rels/document.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${firma ? '<Relationship Id="rIdFirma" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/firma.png"/>' : ""}</Relationships>` },
    { name: "word/document.xml", data: docXML }];
  if (firma) files.push({ name: "word/media/firma.png", data: firma.bytes });
  return new Uint8Array(await zipSinComprimir(files));
}
// Firma y sello: la foto del folio se limpia (fondo transparente) y se recorta
async function prepararFirma(file) {
  // 1) Origen: foto/escaneo en imagen o PDF escaneado (se pinta la primera página)
  let src;
  if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)) src = await pdfACanvas(await file.arrayBuffer(), 3);
  else { const im = await createImageBitmap(file), k = Math.min(1, 3600 / Math.max(im.width, im.height)); src = document.createElement("canvas"); src.width = Math.round(im.width * k); src.height = Math.round(im.height * k); src.getContext("2d").drawImage(im, 0, 0, src.width, src.height); }
  const W = src.width, H = src.height, sx = src.getContext("2d"), d = sx.getImageData(0, 0, W, H), p = d.data;
  const lum = i => 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2], muestras = [];
  for (let i = 0; i < p.length; i += 4 * 97) muestras.push(lum(i)); muestras.sort((a, b) => a - b);
  const fondo = muestras[Math.floor(muestras.length * 0.6)], corte = fondo - 45, lleno = fondo - 110;   // el papel es lo más abundante
  // 2) Mapa de tinta en celdas de 16 px y el grupo de tinta más grande (descarta motas sueltas del escáner)
  const T = 16, cw = Math.ceil(W / T), ch = Math.ceil(H / T), cel = new Uint32Array(cw * ch);
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4; if (lum(i) < corte) cel[((y / T) | 0) * cw + ((x / T) | 0)]++; }
  const visto = new Uint8Array(cw * ch); let mejor = null;
  for (let k = 0; k < cel.length; k++) { if (cel[k] < 3 || visto[k]) continue;
    const pila = [k], g = { x0: cw, y0: ch, x1: 0, y1: 0, tinta: 0 }; visto[k] = 1;
    while (pila.length) { const q = pila.pop(), qx = q % cw, qy = (q / cw) | 0; g.tinta += cel[q]; g.x0 = Math.min(g.x0, qx); g.x1 = Math.max(g.x1, qx); g.y0 = Math.min(g.y0, qy); g.y1 = Math.max(g.y1, qy);
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const nx = qx + dx, ny = qy + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue; const n = ny * cw + nx; if (!visto[n] && cel[n] >= 3) { visto[n] = 1; pila.push(n); } } }
    if (!mejor || g.tinta > mejor.tinta) mejor = g; }
  if (!mejor) throw new Error("No veo la firma en el documento");
  const m = 20, x0 = Math.max(0, mejor.x0 * T - m), y0 = Math.max(0, mejor.y0 * T - m), x1 = Math.min(W, (mejor.x1 + 1) * T + m), y1 = Math.min(H, (mejor.y1 + 1) * T + m);
  // 3) Recorte con fondo transparente (la tinta conserva su color) y tamaño final razonable
  const k = Math.min(1, 1400 / Math.max(x1 - x0, y1 - y0)), o = document.createElement("canvas"); o.width = Math.round((x1 - x0) * k); o.height = Math.round((y1 - y0) * k);
  const ox = o.getContext("2d"); ox.imageSmoothingQuality = "high"; ox.drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, o.width, o.height);
  const od = ox.getImageData(0, 0, o.width, o.height), q = od.data;
  for (let i = 0; i < q.length; i += 4) { const l = 0.299 * q[i] + 0.587 * q[i + 1] + 0.114 * q[i + 2]; q[i + 3] = l >= corte ? 0 : l <= lleno ? 255 : Math.round((corte - l) / (corte - lleno) * 255); }
  ox.putImageData(od, 0, 0);
  return await new Promise(ok => o.toBlob(ok, "image/png"));
}
const homo = id => (S.ajustes.homolog || {})[id] || {};
async function guardarHomo(id, cambio) {
  const m = JSON.parse(JSON.stringify(S.ajustes.homolog || {})); m[id] = { ...(m[id] || {}), ...cambio };
  await db.guardarAjuste("homolog", m); S.ajustes.homolog = m;
}
async function aPDF(file) {                                   // PDF tal cual; foto → PDF de una página A4
  const buf = await file.arrayBuffer();
  if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)) return new Uint8Array(buf);
  const { PDFDocument } = await pdfLib(), doc = await PDFDocument.create();
  const jpg = await comprimir(file), img = await doc.embedJpg(await jpg.arrayBuffer());
  const pag = doc.addPage([595, 842]), k = Math.min(555 / img.width, 802 / img.height);
  pag.drawImage(img, { x: (595 - img.width * k) / 2, y: (842 - img.height * k) / 2, width: img.width * k, height: img.height * k });
  return await doc.save();
}
async function bytesDoc(path) { return new Uint8Array(await (await fetch(await db.urlDoc(path))).arrayBuffer()); }
async function unirPDFs(lista) {
  const { PDFDocument } = await pdfLib(), out = await PDFDocument.create();
  for (const b of lista) {                                     // sin páginas en blanco
    const d = await PDFDocument.load(b, { ignoreEncryption: true }), blancas = await paginasEnBlanco(b).catch(() => []);
    const buenas = d.getPageIndices().filter(i => !blancas.includes(i));
    (await out.copyPages(d, buenas.length ? buenas : d.getPageIndices())).forEach(p => out.addPage(p));
  }
  return await out.save();
}
function descargar(bytes, nombre) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })); a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); }
const nombreHomo = (c, sufijo) => `${(c.matricula || (c.bastidor ? c.bastidor.slice(-8) : "SIN-MATRICULA")).toUpperCase()} ${sufijo}.pdf`;
async function webHomo() {
  const todos = await db.cochesBola(), hist = !!S.homoHist;
  const L = todos.filter(c => !!homo(c.id).completada === hist).sort((a, b) => hist ? (homo(b.id).completada || "").localeCompare(homo(a.id).completada || "") : (a.entrega_fecha || "9").localeCompare(b.entrega_fecha || "9"));
  const nHist = todos.filter(c => homo(c.id).completada).length;
  const estado = c => { const h = homo(c.id), d = h.docs || {};
    if (h.completada) return ["Completada " + F.corta(h.completada), "b-ok"]; if (h.solicitado) return ["Solicitado " + F.corta(h.solicitado).slice(0, 5), "b-curso"];
    if (c.doc_permiso && d.ft) return ["Listo para solicitar", "b-curso"]; if (c.doc_permiso) return ["Falta ficha técnica", "b-yel"]; if (d.ft) return ["Falta permiso", "b-yel"];
    return ["Esperando permiso y ficha", "b-pend"]; };
  const slot = (c, k, t) => { const p = (homo(c.id).docs || {})[k];
    return `<div class="hslot ${p ? "ok" : ""}"><span>${t}</span>${p ? `<button class="vdoc ok" data-a="doc" data-p="${esc(p)}">Ver</button>` : ""}<label class="ghost">${p ? "Cambiar" : "Subir"}<input type="file" class="fhomo" data-id="${c.id}" data-k="${k}" accept="application/pdf,image/*" style="display:none"></label></div>`; };
  const tarjeta = c => { const h = homo(c.id), d = h.docs || {}, [e, cls] = estado(c), listo = !!(c.doc_permiso && d.ft), bo = elegirBola(c), man = bo && (S.ajustes.manuales || {})[bo.ref];
    return `<div class="item homo"><div class="h"><div><div class="title" style="font-size:15px">${esc(c.modelo)} · ${esc(c.cliente)}</div>
    <div class="line">Matrícula <b>${esc(c.matricula || "—")}</b> · Bastidor <b>${esc(bast8(c))}</b>${c.entrega_fecha ? " · Entrega " + cuando(c) : ""}</div>
    <div class="line">${esc((c.accesorios || []).filter(a => /BOLA|ENGANCHE|REMOLQUE|PORTABIC/i.test(a)).join(", "))}</div>
    ${bo ? `<div class="line">Bola <b>${bo.ref}</b> · ${esc(bo.clase)} · Manual <b>${bo.aim}</b></div>` : `<div class="line koc">Modelo sin bola en el catálogo</div>`}</div>
    <div style="text-align:right;display:flex;gap:6px;align-items:center;justify-content:flex-end"><span class="badge ${cls}">${e}</span>${bo ? lapiz("homoRevisar", c.id, "Revisar o cambiar los datos del certificado") : ""}${hist ? "" : botonX("homoQuitar", `data-id="${c.id}"`, "Quitar de Homologaciones")}</div></div>
    ${hist ? "" : `<div class="hslots"><div class="hslot ${c.doc_permiso ? "ok" : ""}"><span>Permiso</span>${c.doc_permiso ? `<button class="vdoc ok" data-a="doc" data-p="${esc(c.doc_permiso)}">Ver</button>` : '<small>arrástralo arriba</small>'}</div>${DOCS_HOMO.map(([k, t]) => slot(c, k, t)).join("")}<div class="hslot ${man ? "ok" : ""}"><span>Manual ${bo ? bo.aim : ""}</span>${man ? `<button class="vdoc ok" data-a="doc" data-p="${esc(man)}">Ver</button>` : '<small>súbelo en Ajustes</small>'}</div></div>`}
    <div class="hacc">
      <button class="addb" data-a="homoPCFT" data-id="${c.id}" ${listo ? "" : "disabled"}>${esc(nombreHomo(c, "PC FT"))}</button>
      <button class="addb" data-a="homoGenerar" data-f="pdf" data-id="${c.id}" ${bo ? "" : "disabled"}>${esc(nombreHomo(c, "CERT TALLER"))}</button>
      <button class="ghost" data-a="homoGenerar" data-f="docx" data-id="${c.id}" ${bo ? "" : "disabled"}>Cert. taller en Word</button>
      <button class="addb" data-a="homoManual" data-id="${c.id}" ${man ? "" : "disabled"}>Manual ${bo ? bo.aim : ""}</button>
      <button class="ghost prin" data-a="homoImprimir" data-id="${c.id}" ${listo ? "" : "disabled"}>Imprimir todo</button>
      ${hist ? `<button class="ghost" data-a="homoReabrir" data-id="${c.id}">Reabrir</button>` : `<button class="ghost" data-a="homoMarca" data-id="${c.id}" data-k="solicitado">${h.solicitado ? "✓ Solicitado " + F.corta(h.solicitado).slice(0, 5) : "Marcar solicitado"}</button>
      <button class="addb okb" data-a="homoCompletar" data-id="${c.id}" ${listo ? "" : "disabled"}>Solicitud completada</button>
`}
    </div></div>`; };
  return `<div class="top"><h1>${hist ? "Historial de homologaciones" : "Homologaciones"}</h1>${hist ? "" : `<button class="addb" data-a="homoAnadir">+ Añadir coche</button>`}<button class="ghost" data-a="homoHist">${hist ? "← Volver a pendientes" : `Historial de homologaciones (${nHist})`}</button></div>
  ${hist ? "" : `<label class="drop peq" id="drop"><b>Sube aquí PERMISO y FICHA TÉCNICA</b> · arrástralos o pulsa · cada uno va solo a su coche por el bastidor<input type="file" id="fdrop" accept="application/pdf,.zip,application/zip,image/*" multiple style="display:none"></label>`}
  ${L.length ? L.map(tarjeta).join("") : hist ? `<div class="empty"><b>Todavía no hay homologaciones completadas</b></div>` : `<div class="empty"><b>No hay homologaciones pendientes</b>Cuando la OR diga «requiere homologación» o contestes «Sí» a «¿Se homologa la bola?», el coche aparecerá aquí</div>`}`;
}

// ----- Historial (web) -----
// ----- Registro de cambios (lo escribe la base de datos sola) -----
const CAMPOS = { cliente: "Cliente", modelo: "Modelo", bastidor: "Bastidor", matricula: "Matrícula", or_num: "Nº OR", comercial: "Comercial", motor: "Motor", motor_ok: "Motor comprobado", renting: "Renting", paquete_postal: "Paquete postal", accesorios: "Accesorios", marcacar: "Marcacar", notas: "Observaciones", prep_dia: "Día de preparación", entrega_fecha: "Día de entrega", entrega_hora: "Hora de entrega", telefono: "Teléfono", repaso_de: "Solo repasar", bola_homologar: "Homologar bola", taxi_cierre: "Taxi: cierre", taxi_or: "Taxi: OR", taxi_docu: "Taxi: docu", taxi_toma: "Taxi: toma taquimétrica", entregado: "Taxi entregado", trabajo: "Trabajo en lavadero", taxi_malaver: "Taxi llevado a Malaver", taxi_vuelta: "Taxi vuelto a la tienda", doc_or: "Documento OR", doc_permiso: "Documento permiso", fin_at: "Preparación terminada", fin_por: "Terminado por", wa_recordatorio: "WhatsApp recordatorio", wa_encuesta: "WhatsApp encuesta", tipo: "Tipo", manual: "Manual" };
const valorCambio = (campo, v) => { if (v == null || v === "") return "—"; if (v === "true") return "Sí"; if (v === "false") return "No";
  if (campo === "fin_por" || campo === "creado_por") return P(v).nombre || v; if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return F.fechaHoraDe(v); if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return F.corta(v);
  if (campo === "comercial") return COMERCIALES[v] || v; if (/^doc_/.test(campo)) return "subido"; if (v.startsWith("[")) { try { return JSON.parse(v).join("; ") || "—"; } catch (e) {} } return v; };
const filaCambio = (x, conCoche) => `<div class="cmb"><span class="cmbt">${F.fechaHoraDe(x.at)}</span><span class="cmbp">${esc(P(x.por).nombre || "Sistema")}</span>${conCoche ? `<b class="cmbc">${esc(x.coche || "")}</b>` : ""}
  <span>${x.accion === "alta" ? "Alta del coche" : x.accion === "borrado" ? `<b class="koc">Borrado</b> ${esc(x.antes || "")}` : `<b>${esc(CAMPOS[x.campo] || x.campo)}</b>: ${esc(valorCambio(x.campo, x.antes))} → <b>${esc(valorCambio(x.campo, x.despues))}</b>`}</span></div>`;
async function cambiosCoche(id) {
  let L; try { L = await db.cambios(id, 200); } catch (e) { return toast("Falta activar el registro de cambios (06_cambios.sql)"); }
  modal(`<h2>Cambios de este coche</h2>${L.length ? `<div class="cmbl">${L.map(x => filaCambio(x, false)).join("")}</div>` : '<p>Sin cambios registrados todavía.</p>'}<button class="btn redf" style="width:100%;margin-top:12px" data-a="cerrar">Vale</button>`, true);
}
async function webCambios() {
  let L, falta = false; try { L = await db.cambios(null, 400); } catch (e) { L = []; falta = true; }
  const q = (S.cmbq || "").toUpperCase(), F2 = q ? L.filter(x => [x.coche, CAMPOS[x.campo], x.antes, x.despues, P(x.por).nombre].join(" ").toUpperCase().includes(q)) : L;
  return `<div class="top"><h1>Historial</h1><div class="seg2"><button data-a="histV" data-v="dia">Preparación por día</button><button class="on" data-a="histV" data-v="cmb">Registro de cambios</button></div></div>
  ${falta ? `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span>Para activarlo, ejecuta una vez <b>supabase/06_cambios.sql</b> en Supabase (SQL Editor → pegar → Run). Desde ese momento se apunta todo solo.</span></div>` : ""}
  <input id="cmbq" placeholder="Buscar: cliente, modelo, campo, persona…" value="${esc(S.cmbq || "")}" style="max-width:420px">
  <div class="cmbl" style="max-width:900px">${F2.map(x => filaCambio(x, true)).join("") || '<div class="note">Sin cambios</div>'}</div>`;
}
async function webHist() {
  if (S.histV === "cmb") return webCambios();
  const d = S.hday || F.hoy();
  const L = (await db.cochesPrepDia(d)).sort(orden), T = await db.tareas(L.map(c => c.id));
  return `<div class="top"><h1>Historial</h1><div class="acts2">${esAdmin() ? `<div class="seg2"><button class="on" data-a="histV" data-v="dia">Preparación por día</button><button data-a="histV" data-v="cmb">Registro de cambios</button></div>` : ""}<input type="date" id="hpick" value="${d}" style="width:auto;margin:0"></div></div>
  <div class="sec">Preparación del ${F.diaSemana(d)} ${F.corta(d)} · ${L.length} coches</div>
  <div style="max-width:760px">${L.map(c => `<div class="item ${c.fin_at ? "ok" : ""}"><div class="h"><div><div class="title" style="font-size:15px">${esc(c.modelo)} · ${esc(c.cliente)}</div><div class="line">${c.entrega_fecha ? "Entrega " + cuando(c) : ""} ${c.or_num ? "· OR " + esc(c.or_num) : ""}</div></div>
  <div style="text-align:right">${c.fin_at ? `<span class="badge b-ok">Terminado</span><div class="line" style="justify-content:flex-end">${av(c.fin_por)} ${F.horaDe(c.fin_at)}</div>` : `<span class="badge b-org">Sin terminar</span><div class="line">${progreso(c, T).d}/${progreso(c, T).t} tareas</div>`}
  <div class="acts2" style="justify-content:flex-end;margin-top:6px">${esAdmin() ? `<button class="ghost" data-a="finToggle" data-id="${c.id}">${c.fin_at ? "Reabrir" : "Marcar terminado"}</button>` : ""}<button class="ghost" data-a="abrir" data-id="${c.id}">Ver ficha</button>${c.doc_or ? `<button class="ghost" data-a="doc" data-p="${esc(c.doc_or)}">OR</button>` : ""}${c.doc_permiso ? `<button class="ghost" data-a="doc" data-p="${esc(c.doc_permiso)}">Permiso</button>` : ""}</div></div></div></div>`).join("") || '<div class="note">Ese día no hubo preparación</div>'}</div>`;
}

// ----- Ajustes -----
async function webAjustes() {
  const a = S.ajustes, ms = MODELOS;
  const proxMie = (() => { let d = F.hoyReal(); while (F.diaSemana(d) !== "Miércoles") d = F.sumar(d, 1); return d; })();
  const simBox = `<div class="sec">Simulación</div><div class="item">${F.enSim()
    ? `<p><b>Estás en la simulación</b> (hoy es ${F.diaSemana(F.hoy()).toLowerCase()} ${F.corta(F.hoy())}). Solo se ven coches de prueba; tu trabajo real no se toca.</p>
       <p>En el móvil de Manuel Luque (o de otro compañero) abre esta dirección y entra con su PIN:<br><b class="simurl">${esc(location.origin + location.pathname)}?sim=${F.fechaSim()}</b></p>
       <div class="two"><button class="btn redf" data-a="crearSim">Crear coches de prueba</button><button class="btn grey" data-a="salirSim">Salir de la simulación</button></div>
       <p class="note">«Crear coches de prueba» borra los de prueba anteriores y pone unos nuevos: entregados hace 2 días, de hoy, de mañana y de pasado, por citar, taxis, demo y homologaciones.</p>`
    : `<p>Prueba la web y la app con coches inventados, como si fuera otro día. Tu trabajo real no se ve ni se toca.</p>
       <label>Día que quieres simular</label><input type="date" id="simd" value="${proxMie}"><button class="mini dark" data-a="entrarSim">Entrar en la simulación</button>`}</div>`;
  return `<div class="top"><h1>Ajustes</h1></div>${simBox}<div class="grid2"><div>
  <div class="sec">Recordatorio de cita</div><div class="item"><label>Texto</label><textarea id="ajr" style="min-height:200px">${esc(a.txt_rec || TXT_RECORDATORIO)}</textarea>
  <label>Enlace del vídeo de la app</label><input id="ajv" value="${esc(a.video || "")}" placeholder="https://…"><button class="mini dark" data-a="guardarAj">Guardar</button></div>
  <div class="sec">Encuesta</div><div class="item"><textarea id="aje" style="min-height:160px">${esc(a.txt_enc || TXT_ENCUESTA)}</textarea><button class="mini dark" data-a="guardarAj">Guardar</button></div></div>
  <div><div class="sec">Guía e infografía por modelo</div><div class="item">${ms.map(m => `<label>${m}</label><div class="two"><input class="ajg" data-m="${m}" value="${esc((a.guias || {})[m] || "")}" placeholder="Enlace https://…"><label class="ghost" style="flex:none">${(a.imgs || {})[m] ? "Cambiar imagen" : "Subir imagen"}<input type="file" accept="image/*" data-m="${m}" class="ajimg" style="display:none"></label></div>`).join("")}<button class="mini dark" data-a="guardarAj">Guardar</button></div>
  <div class="sec">Comprobar las OR ya subidas</div><div class="item"><div class="manrow"><span>Vuelve a leer las OR digitales de los coches que aún no se han entregado, con el lector actual. Corrige los teléfonos mal leídos y marca «⚠ Revisar» lo que no cuadre. No cambia nada más.</span><button class="ghost" data-a="recomprobar">Comprobar ahora</button></div></div>
  <div class="sec">Firma y sello del Cert. taller</div><div class="item"><div class="manrow"><span>${a.firma ? "Se pone sola en cada certificado (PDF y Word). Guardada en privado." : "Sube el escaneo (PDF) o una foto del folio con la firma y el sello. Limpio el fondo y la recorto sola."}</span>${a.firma ? '<button class="vdoc ok" data-a="verFirma">Ver</button>' : ""}<label class="ghost">${a.firma ? "Cambiar" : "Subir"}<input type="file" id="ffirma" accept="image/*,application/pdf" style="display:none"></label></div></div>
  <div class="sec">Manuales de bolas (se suben una vez)</div><div class="item"><div class="manrow"><span>Puedes seleccionar todos a la vez: los reconozco por el número AIM.</span><label class="ghost">Subir varios<input type="file" id="fmanuales" accept="application/pdf" multiple style="display:none"></label></div>${BOLAS.map(b => `<div class="manrow"><span><b>${b.ref}</b> · ${esc(b.clase)} · ${b.aim}</span>${(a.manuales || {})[b.ref] ? `<button class="vdoc ok" data-a="doc" data-p="${esc(a.manuales[b.ref])}">Ver</button>` : ""}<label class="ghost">${(a.manuales || {})[b.ref] ? "Cambiar" : "Subir"}<input type="file" class="fmanual" data-ref="${b.ref}" accept="application/pdf" style="display:none"></label></div>`).join("")}</div>
  <div class="sec">Equipo</div><div class="item">${Object.values(S.gente).map(p => `<div class="line"><b>${esc(p.nombre)}</b> · ${p.rol}</div>`).join("")}<div class="note" style="margin-top:8px">Para añadir a alguien: créalo en Supabase (Authentication → Users) y asígnale el rol con SQL, como hicimos con Varu.</div></div></div></div>`;
}
async function guardarAjustes() {
  const guias = {}; document.querySelectorAll(".ajg").forEach(i => { if (i.value.trim()) guias[i.dataset.m] = i.value.trim(); });
  await intento(async () => {
    await db.guardarAjuste("txt_rec", $("#ajr").value); await db.guardarAjuste("txt_enc", $("#aje").value);
    await db.guardarAjuste("video", $("#ajv").value.trim()); await db.guardarAjuste("guias", guias);
    S.ajustes = await db.ajustes(); toast("Ajustes guardados");
  });
}
async function subirInfografia(m, file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1400 / img.width), cv = document.createElement("canvas");
  cv.width = img.width * k; cv.height = img.height * k; cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  const imgs = { ...(S.ajustes.imgs || {}), [m]: cv.toDataURL("image/png") };
  await intento(async () => { await db.guardarAjuste("imgs", imgs); S.ajustes.imgs = imgs; toast("Infografía de " + m + " guardada"); render(); });
}

// ----- Limpieza de documentos (más de 1 mes desde la entrega) -----
async function limpiezaDocs() {
  const lim = F.sumar(F.hoy(), -31);
  const L = (await db.cochesEntrega("2000-01-01", lim)).filter(c => c.doc_or || c.doc_permiso);
  if (!L.length) return;
  await db.borrarDocs(L.flatMap(c => [c.doc_or, c.doc_permiso].filter(Boolean)));
  for (const c of L) await db.cambiarCoche(c.id, { doc_or: null, doc_permiso: null, telefono: null });
}

// ----- Buscar -----
function buscarUI() {
  modal(`<h2>Buscar</h2><input id="q" placeholder="Cliente, chasis, matrícula, nº OR…"><div id="qr"></div>`, true);
  setTimeout(() => $("#q").focus(), 50);
  $("#q").oninput = () => { clearTimeout(S._q); S._q = setTimeout(async () => {
    const v = $("#q").value.trim(); if (v.length < 2) { $("#qr").innerHTML = ""; return; }
    const R = await intento(() => db.buscar(v)) || [];
    $("#qr").innerHTML = R.map(c => `<button class="res" data-a="abrir" data-id="${c.id}"><small>${c.entrega_fecha ? "ENTREGA " + cuando(c) : c.prep_dia ? "PREPARACIÓN " + F.corta(c.prep_dia) : "POR CITAR"}</small><b>${esc(c.modelo)} · ${esc(c.cliente)}</b><span>${esc(c.matricula || "sin matrícula")} · OR ${esc(c.or_num || "—")} · chasis ${esc(bast8(c))}</span></button>`).join("") || "<p>Sin resultados</p>";
  }, 300); };
}

// ---------------- Acciones (un solo manejador de clics) ----------------
const A = {
  cerrar, elegir: e => pedirClave(+e.dataset.i),
  pin: async e => { const k = e.dataset.k; if (k === "⌫") S._pin = S._pin.slice(0, -1); else if (S._pin.length < 4) S._pin += k; pintarPin(); if (S._pin.length === 4) { $("#pinv").textContent = "Entrando…"; await login(S._u, pinAPass(S._pin)); } },
  salir: async () => { if (!confirmar("¿Cerrar sesión?")) return; await db.salir(); S.mode = "login"; S.perfil = null; render(); },
  buscar: buscarUI, web: () => { S.mode = "w"; S.cur = null; render(); }, app: () => { S.mode = "m"; S.view = "prep"; S.cur = null; render(); },
  dia: e => { S.day = e.dataset.d; render(); },
  diaMover: e => {   // día a día (solo se saltan sábados y domingos); la fecha cambia al instante para no pulsar dos veces
    let d = S.day; const n = +e.dataset.n; do { d = F.sumar(d, n); } while (F.finde(d));
    S.day = d < F.hoy() ? F.hoy() : d;
    const t = $(".days2 .dsel"); if (t) t.innerHTML = `<b>${S.day === F.hoy() ? "Hoy" : F.diaSemana(S.day)}</b><span>${F.corta(S.day)}${F.festivo(S.day) ? " · FESTIVO" : ""}</span>`;
    clearTimeout(S._dm); S._dm = setTimeout(render, 150);
  },
  abrir: e => { cerrar(); if (S.perfil.rol === "seguros") return; S.mode = "m"; S.cur = +e.dataset.id; render(); scrollTo(0, 0); },
  volver: () => { S.cur = null; if (esAdmin() && S._desdeWeb) S.mode = "w"; S._desdeWeb = false; render(); },
  tarea: e => tocarTarea(e.dataset.t), opt: e => opcionTarea(e.dataset.t, e.dataset.o),
  terminar: async () => { await intento(() => db.terminar(S.cur)); toast("¡Coche terminado!"); renderFicha(); },
  desperfecto: pedirDesperfecto, guardarDesperfecto,
  doc: e => verDoc(e.dataset.p), foto: e => verDoc(e.dataset.p, true),
  cerrarSel: async e => { const ids = [...e.closest(".item").querySelectorAll(".accsel:checked")].map(x => +x.value);
    if (!ids.length) return toast("Marca qué accesorio se ha resuelto");
    await intento(async () => { for (const id of ids) await db.cerrarPendiente(id, e.dataset.k, S.uid); }); toast(e.dataset.k + (ids.length > 1 ? ` (${ids.length})` : "")); render(); avisosPend(); },
  cerrarP: async e => { await intento(() => db.cerrarPendiente(+e.dataset.id, e.dataset.k, S.uid)); toast(e.dataset.k); render(); },
  notaP: e => { modal(`<h2>Añadir nota</h2><textarea id="nt" placeholder="Ej.: viene el 10/12 a las 10h a montarlo · se lo he pasado al coche de…"></textarea>${btns("Guardar", "guardarNota")}`); S._pid = +e.dataset.id; },
  guardarNota: async () => { const t = $("#nt").value.trim(); if (t) await intento(() => db.notaPendiente(S._pid, t)); cerrar(); render(); },
  wv: e => { cerrar(); S.mode = "w"; S.wview = e.dataset.k; render(); scrollTo(0, 0); },
  pv: e => { S.pview = e.dataset.v; render(); }, irdia: e => { S.pday = e.dataset.d; S.pview = "dia"; render(); },
  dmove: e => { const n = +e.dataset.n; if (Math.abs(n) === 7) S.pday = F.sumar(S.pday, n); else { let d = S.pday; do { d = F.sumar(d, n); } while (F.finde(d)); S.pday = d; } render(); },
  editar: e => editarCita(+e.dataset.id), guardarCita: e => guardarCita(+e.dataset.id),
  quitarPlanning: async e => {
    const id = +e.dataset.id, c = (S.cache.plan?.L || []).find(x => x.id === id) || await db.coche(id);
    if (!confirmar("¿Quitar la cita? El coche vuelve a Citas pendientes" + (c.fin_at ? " marcado como lavado." : "."))) return;
    await intento(async () => { await db.cambiarCoche(id, c.fin_at ? { entrega_fecha: null, entrega_hora: null } : { entrega_fecha: null, entrega_hora: null, prep_dia: null }); cerrar(); toast("Vuelve a Citas pendientes"); render(); });
  },
  prepararYa: e => { const id = +e.dataset.id, yaDia = (((S.cache.band || {}).L || []).find(c => c.id === id) || {}).prep_dia || null, d0 = yaDia || (F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy()));
    modal(`<h2>Mandar a preparar</h2><p>Los chicos lo lavan y preparan, pero sigue pendiente de cita. Cuando lo cites, saldrá como SOLO REPASAR.</p><label>Día de preparación</label>${diaSel("pyd", d0)}${btns("Mandar a preparar", "guardarPrepararYa")}${yaDia ? `<button class="btn" style="width:100%;margin-top:8px" data-a="quitarPrepararYa">No prepararlo (quitar del lavadero)</button>` : ""}`); S._pyid = id; },
  quitarPrepararYa: async () => { await intento(async () => { await db.cambiarCoche(S._pyid, { prep_dia: null }); cerrar(); toast("Quitado del lavadero: vuelve a «Preparar ya»"); render(); }); },
  guardarPrepararYa: async () => { const d = $("#pyd").value; await intento(async () => { await db.cambiarCoche(S._pyid, { prep_dia: d }); cerrar(); toast(`Mandado a preparar el ${F.diaSemana(d).toLowerCase()} ${F.corta(d)}`); render(); }); },
  borrarCoche: async e => { if (!confirmar("¿BORRAR este coche por completo? Desaparece de todas partes con sus tareas. Si solo quieres quitar la cita, usa el lápiz → Quitar del planning.")) return; await intento(() => db.borrarCoche(+e.dataset.id)); cerrar(); render(); },
  manual: entregaManual, guardarManual, sinEntrega, guardarSinEntrega, editarSE: e => editarSE(+e.dataset.id), guardarSE: e => guardarSE(+e.dataset.id), citar: e => citar(+e.dataset.id), guardarCitar,
  editarDatos: e => editarDatos(+e.dataset.id), guardarDatos: e => guardarDatos(+e.dataset.id), unir: e => unir(+e.dataset.id, +e.dataset.b),
  instalar: async () => { if (!S._instalar) return; S._instalar.prompt(); await S._instalar.userChoice; S._instalar = null; render(); },
  bola: async e => { const si = e.dataset.v === "1"; await intento(() => db.cambiarCoche(+e.dataset.id, { bola_homologar: si })); toast(si ? "Añadido a Homologaciones" : "Sin homologación"); render(); },
  homoGenerar: e => intento(() => generarCert(+e.dataset.id, e.dataset.f), "Certificado"),
  homoRevisar: e => intento(() => generarCert(+e.dataset.id, "pdf", true), "Certificado"),
  guardarCert: async e => { const id = S._certId, f = e.dataset.f;
    const d = { bola: $("#cb").value, tipo: $("#ct").value.trim(), variante: $("#cv").value.trim(), contrasena: $("#cc").value.trim(), denominacion: $("#cdn").value.trim(), matricula: $("#cm").value.replace(/\s/g, "").toUpperCase(), bastidor: $("#cbs").value.replace(/\s/g, "").toUpperCase(), fecha: $("#cf").value || F.hoyReal() };
    if (!d.matricula || !d.bastidor || !d.contrasena) return toast("Faltan matrícula, bastidor o contraseña");
    await intento(async () => { const { fecha, ...fijo } = d; await guardarHomo(id, { datos: fijo, bola: d.bola }); await bajarCert(id, d, f); cerrar(); render(); }, "Certificado"); },
  homoManual: async e => { const c = await db.coche(+e.dataset.id), b = elegirBola(c), p = b && (S.ajustes.manuales || {})[b.ref]; if (!p) return toast("Ese manual aún no está subido en Ajustes");
    await intento(async () => descargar(await bytesDoc(p), `${(c.matricula || bast8(c)).toUpperCase()} MANUAL ${b.aim}.pdf`), "Manual"); },
  verFirma: () => verFirma(),
  noUnir: async e => { const k = [+e.dataset.id, +e.dataset.b].sort((x, y) => x - y).join("-"), L = [...new Set([...(S.ajustes.noDuplicados || []), k])].slice(-300);
    await intento(async () => { await db.guardarAjuste("noDuplicados", L); S.ajustes.noDuplicados = L; toast("Vale: no se vuelve a preguntar por estos dos"); render(); }); },
  verPin: () => { S._verPin = !S._verPin; pintarPin(); },
  verPw: () => { const i = $("#pw"); i.type = i.type === "password" ? "text" : "password"; i.focus(); },
  bandOrden: e => { const k = e.dataset.k, o = S.bandOrd; S.bandOrd = !o || o.k !== k ? { k, d: 1 } : o.d > 0 ? { k, d: -1 } : null; render(); },
  bandLimpiar: () => { S.bandFil = {}; render(); },
  lavEditar: e => lavEditar(+e.dataset.id), guardarLav: () => guardarLav(),
  lavDia: e => { const n = +e.dataset.n, d0 = S.lday || F.hoy(); let d = n === 0 ? F.hoy() : F.sumar(d0, n); while (!F.laborable(d) && n !== 0) d = F.sumar(d, n); S.lday = d; render(); },
  lavAbrir: e => { S.mode = "m"; S.cur = +e.dataset.id; S._desdeWeb = true; render(); },
  motorRapido: e => { const id = +e.dataset.id; modal(`<h2>¿Qué motor es?</h2><p>La OR no lo aclara. Elige y no se vuelve a preguntar.</p>
    <div class="two" style="flex-wrap:wrap"><button class="btn" data-a="motorFijar" data-id="${id}" data-m="normal">Híbrido / gasolina</button><button class="btn" data-a="motorFijar" data-id="${id}" data-m="enchufable">Enchufable (PHEV)</button><button class="btn" data-a="motorFijar" data-id="${id}" data-m="electrico">Eléctrico (BEV)</button></div>
    <button class="btn grey" style="width:100%;margin-top:8px" data-a="cerrar">Cancelar</button>`); },
  motorFijar: async e => { await intento(async () => { await db.cambiarCoche(+e.dataset.id, { motor: e.dataset.m, motor_ok: true }); cerrar(); toast("Motor guardado"); render(); }); },
  histV: e => { S.histV = e.dataset.v; render(); }, verCambios: e => cambiosCoche(+e.dataset.id),
  homoHist: () => { S.homoHist = !S.homoHist; render(); },
  homoCompletar: async e => { const id = +e.dataset.id; if (!confirmar("¿Solicitud completada? Pasa al Historial de homologaciones. El coche sigue en Pendientes o en el Planning como esté.")) return;
    await intento(async () => { await guardarHomo(id, { completada: F.hoy() }); toast("Homologación archivada"); render(); }); },
  homoReabrir: async e => { await intento(async () => { await guardarHomo(+e.dataset.id, { completada: null }); toast("Vuelve a Homologaciones"); render(); }); },
  homoPCFT: async e => { const id = +e.dataset.id, c = await db.coche(id), d = homo(id).docs || {};
    await intento(async () => { toast("Uniendo permiso y ficha técnica…"); descargar(await unirPDFs([await bytesDoc(c.doc_permiso), await bytesDoc(d.ft)]), nombreHomo(c, "PC FT")); }, "PC FT"); },
  homoCert: async e => { const id = +e.dataset.id, c = await db.coche(id), d = homo(id).docs || {};
    await intento(async () => descargar(await bytesDoc(d.cert), nombreHomo(c, "CERT TALLER")), "Certificado"); },
  homoImprimir: async e => { const id = +e.dataset.id, c = await db.coche(id), d = homo(id).docs || {};
    await intento(async () => { toast("Preparando todo para imprimir…");
      const { d: dc } = await datosCert(c), bo = BOLAS.find(b => b.ref === dc.bola), man = bo ? (S.ajustes.manuales || {})[bo.ref] : null;
      const lista = [await bytesDoc(c.doc_permiso), await bytesDoc(d.ft)];
      if (bo) lista.push(await pdfCert(parrafosCert(dc, bo), await firmaBytes()));
      if (man) lista.push(await bytesDoc(man)); if (d.conf) lista.push(await bytesDoc(d.conf));
      imprimirPDF(await unirPDFs(lista), nombreHomo(c, "HOMOLOGACION COMPLETA"));
      if (!man) toast("Ojo: falta el manual (súbelo en Ajustes)"); }, "Imprimir"); },
  homoMarca: async e => { const id = +e.dataset.id, k = e.dataset.k; await intento(async () => { await guardarHomo(id, { [k]: homo(id)[k] ? null : F.hoy() }); render(); }); },
  homoPaso: async e => { const id = e.dataset.id, k = e.dataset.k, m = JSON.parse(JSON.stringify(S.ajustes.homolog || {})); m[id] = m[id] || {}; m[id][k] = m[id][k] ? null : F.hoy();
    await intento(async () => { await db.guardarAjuste("homolog", m); S.ajustes.homolog = m; render(); }); },
  homoQuitar: async e => { if (!confirmar("¿Quitar de Homologaciones?")) return; await intento(async () => { await db.cambiarCoche(+e.dataset.id, { bola_homologar: false }); render(); }); },
  wa: e => abrirWA(+e.dataset.id, e.dataset.t), copiarImg: e => copiarImg(e.dataset.m),
  guardarTel: async () => { const v = $("#nt").value.replace(/\s/g, ""); if (!movil(v)) return toast("Debe ser un móvil (6 o 7)"); await intento(() => db.cambiarCoche(S._wid, { telefono: v })); cerrar(); await render(); },
  taxiNuevo, guardarTaxi, taxiYo: e => taxiYo(+e.dataset.id),
  guardarTaxiYo: async () => { const c = S.cache.taxi.L.find(x => x.id === S._tid), f = $("#yd").value;
    const p = { entrega_fecha: f, entrega_hora: $("#yh").value, prep_dia: prepPara(f, $("#same").checked) };
    if (c.fin_at && !c.repaso_de) Object.assign(p, { repaso_de: c.prep_dia, fin_at: null, fin_por: null });
    if (c.taxi_malaver && !c.taxi_vuelta) p.taxi_vuelta = F.hoy();
    await intento(async () => { await db.cambiarCoche(S._tid, p); cerrar(); toast(`Cita el ${F.corta(f)}${p.repaso_de ? " · el día anterior SOLO REPASAR" : ""}`); render(); }); },
  taxiYoSinCita: async () => { const c = S.cache.taxi.L.find(x => x.id === S._tid), L = [...new Set([...(S.ajustes.taxiYo || []), c.id])];
    await intento(async () => { await db.guardarAjuste("taxiYo", L); S.ajustes.taxiYo = L; if (c.taxi_malaver && !c.taxi_vuelta) await db.cambiarCoche(c.id, { taxi_vuelta: F.hoy() });
      cerrar(); toast("En Citas pendientes" + (c.fin_at ? " como ya lavado" : "") + " · cuando lo cites, el día anterior va al lavadero"); render(); }); },
  taxiSinCita: async () => { const L = [...new Set([...(S.ajustes.taxiYo || []), S._tid])];
    await intento(async () => { await db.cambiarCoche(S._tid, { entrega_fecha: null, entrega_hora: null }); await db.guardarAjuste("taxiYo", L); S.ajustes.taxiYo = L; cerrar(); toast("Cita quitada · vuelve a Citas pendientes"); render(); }); },
  taxiDia: e => { const c = S.cache.taxi.L.find(x => x.id === +e.dataset.id); S._tid = c.id;
    modal(`<h2>Día de lavado</h2><p>${esc(c.modelo)} · ${esc(c.cliente)}</p><label>Día</label>${diaSel("tdd", c.prep_dia && c.prep_dia >= F.hoy() ? c.prep_dia : F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy()))}
    <label>Observaciones para los chicos (opcional)</label><input id="tdn" value="${esc(c.notas || "")}" placeholder="HACER 1º…"><div class="note" id="tdp" style="margin-bottom:10px"></div>
    ${c.prep_dia ? `<button class="btn grey" style="width:100%;margin-bottom:8px" data-a="taxiSinDia">Quitar del lavadero</button>` : ""}${btns("Guardar", "guardarTaxiDia")}`); avisoPrep("tdd", "tdp"); },
  guardarTaxiDia: async () => { const d = $("#tdd").value; await intento(async () => { await db.cambiarCoche(S._tid, { prep_dia: d, notas: $("#tdn").value.trim() || null }); cerrar(); toast(`Al lavadero el ${F.diaSemana(d).toLowerCase()} ${F.corta(d)}`); render(); }); },
  taxiSinDia: async () => { await intento(async () => { await db.cambiarCoche(S._tid, { prep_dia: null }); cerrar(); toast("Quitado del lavadero"); render(); }); },
  taxiMalaver: async e => { const c = S.cache.taxi.L.find(x => x.id === +e.dataset.id); if (!c.fin_at && !confirmar("Aún no está marcado como lavado. ¿Llevado a Malaver igualmente?")) return;
    await intento(async () => { await db.cambiarCoche(c.id, { taxi_malaver: F.hoy() }); toast("En Malaver rotulando"); render(); }); },
  taxiVuelta: async e => { await intento(async () => { await db.cambiarCoche(+e.dataset.id, { taxi_vuelta: F.hoy() }); toast("De vuelta en la tienda · dale cita cuando quedes con el cliente"); render(); }); },
  taxiChk: async e => { const c = S.cache.taxi.L.find(x => x.id === +e.dataset.id), k = e.dataset.k, v = c && c[k];
    if (v && !confirmar("¿Desmarcar?")) return; await intento(() => db.cambiarCoche(+e.dataset.id, { [k]: v ? (k === "taxi_toma" ? null : false) : (k === "taxi_toma" ? F.hoy() : true) })); render(); },
  taxiEnt: () => { S.taxiEnt = !S.taxiEnt; render(); },
  taxiEditar: e => { const c = S.cache.taxi.L.find(x => x.id === +e.dataset.id); S._tid = c.id;
    modal(`<h2>Editar taxi</h2><div class="two"><div style="flex:1"><label>Cliente</label><input id="tc" value="${esc(c.cliente)}"></div><div style="flex:1"><label>Modelo</label>${modeloIn("tm", c.modelo)}</div></div>
    <label>Tipo · si no es taxi, cámbialo y pasa a Citas pendientes</label>${tipoSel("ttp", c.tipo)}
    <label class="chkl"><input type="checkbox" id="tbola" ${c.bola_homologar ? "checked" : ""}> Homologar bola de remolque</label>
    <div class="two"><div style="flex:1.4"><label>Bastidor</label><input id="tb" value="${esc(c.bastidor || "")}"></div><div style="flex:1"><label>Matrícula</label><input id="tmat" value="${esc(c.matricula || "")}"></div></div>
    <div class="two"><div style="flex:1"><label>Día de preparación</label><input type="date" id="td" value="${esc(c.prep_dia || "")}"></div><div style="flex:1"><label>Nº OR</label><input id="tor" value="${esc(c.or_num || "")}"></div></div>
    <div class="two"><div style="flex:1"><label>Llevado a Malaver</label><input type="date" id="tmal" value="${esc(c.taxi_malaver || "")}"></div><div style="flex:1"><label>Vuelto a la tienda</label><input type="date" id="tvue" value="${esc(c.taxi_vuelta || "")}"></div></div>
    <label>Observaciones · las ven los chicos</label><input id="tno" value="${esc(c.notas || "")}">
    <div class="chkrow"><label class="chkl"><input type="checkbox" id="xfin" ${c.fin_at ? "checked" : ""}> Preparación terminada</label></div><button class="linkb" data-a="verCambios" data-id="${c.id}">Ver cambios de este coche</button>
    <div class="two"><button class="btn grey" data-a="borrarCoche" data-id="${c.id}">Borrar taxi</button><button class="btn redf" data-a="guardarTaxiEd">Guardar</button></div>`, true); },
  guardarTaxiEd: async () => { const c = S.cache.taxi.L.find(x => x.id === S._tid);
    const p = leerExtras(c, { cliente: $("#tc").value.trim().toUpperCase(), modelo: $("#tm").value.trim(), bastidor: $("#tb").value.replace(/\s/g, "").toUpperCase() || null, matricula: $("#tmat").value.replace(/\s/g, "").toUpperCase() || null, prep_dia: $("#td").value || null, or_num: $("#tor").value.trim() || null, notas: $("#tno").value.trim() || null, taxi_malaver: $("#tmal").value || null, taxi_vuelta: $("#tvue").value || null, tipo: $("#ttp").value, bola_homologar: $("#tbola").checked ? true : (c.bola_homologar ? false : c.bola_homologar) });
    await intento(async () => { await db.cambiarCoche(c.id, p); cerrar(); toast("Taxi guardado"); render(); }); },
  finToggle: async e => { const c = await db.coche(+e.dataset.id);
    if (c.fin_at && !confirmar("¿Reabrir? Los chicos lo verán otra vez como pendiente de terminar.")) return;
    if (!c.fin_at && !confirmar(`¿Das por terminado ${c.modelo} · ${c.cliente}? Sale del planning del lavadero y no pasa al día siguiente, aunque queden tareas sin marcar.`)) return;
    await intento(async () => { await db.cambiarCoche(c.id, c.fin_at ? { fin_at: null, fin_por: null } : { fin_at: new Date().toISOString(), fin_por: S.uid }); toast(c.fin_at ? "Reabierto" : "Marcado terminado"); render(); }); },
  reabrirP: async e => { await intento(async () => { await db.reabrirPendiente(+e.dataset.id); toast("Vuelve a pendientes"); render(); }); },
  telOR: async e => { const id = +e.dataset.id, c = await db.coche(id), abrir = () => ["band", "conf"].includes(S.wview) ? editarDatos(id) : editarCita(id);
    if (!c.doc_or) return abrir();
    toast("Buscando el teléfono en la OR…");
    try { const t = leerTelefono(await textoDoc(c.doc_or)); if (t) { await db.cambiarCoche(id, { telefono: t }); toast("Teléfono " + t + " leído de la OR"); return render(); } } catch (x) { console.error(x); }
    toast("La OR no trae teléfono: escríbelo a mano"); abrir(); },
  tomaNo: async e => { const m = { ...(S.ajustes.sinToma || {}), [+e.dataset.id]: true }; await intento(async () => { await db.guardarAjuste("sinToma", m); S.ajustes.sinToma = m; toast("Sin toma taquimétrica para este coche"); render(); }); },
  tomaSi: async e => { const m = { ...(S.ajustes.sinToma || {}) }; delete m[+e.dataset.id]; await intento(async () => { await db.guardarAjuste("sinToma", m); S.ajustes.sinToma = m; render(); }); },
  verRevisar: async e => { const id = +e.dataset.id, c = await db.coche(id), L = (S.ajustes.revisar || {})[id] || [];
    modal(`<h2>Revisar · ${esc(c.cliente)}</h2><p>Esto no se ha podido confirmar al leer la OR ${esc(c.or_num || "")}:</p>${L.map(x => `<div class="resu"><b>⚠ ${esc({ telefono: "Teléfono", cliente: "Cliente", bastidor: "Bastidor", or: "Nº de OR", modelo: "Modelo", operaciones: "Accesorios" }[x.k] || x.k)}</b><span>${esc(x.txt)} · leído: <b>${esc({ telefono: c.telefono, cliente: c.cliente, bastidor: c.bastidor, or: c.or_num, modelo: c.modelo, operaciones: (c.accesorios || []).join(", ") }[x.k] || "—")}</b></span></div>`).join("")}
    <div class="two" style="margin-top:12px;flex-wrap:wrap">${c.doc_or ? `<button class="btn" data-a="doc" data-p="${esc(c.doc_or)}">Ver OR</button>` : ""}<button class="btn" data-a="revCorregir" data-id="${id}">Corregir</button><button class="btn wa2" data-a="revOk" data-id="${id}">Está bien</button></div>`); },
  revOk: async e => { await intento(async () => { await marcarRevisar(+e.dataset.id, []); cerrar(); toast("Revisado"); render(); }); },
  revCorregir: e => { const id = +e.dataset.id; cerrar(); S.wview === "band" ? editarDatos(id) : editarCita(id); },
  recomprobar: () => recomprobarOR(),
  waSi: async e => { const id = +e.dataset.id, t = e.dataset.t; await intento(async () => { await db.cambiarCoche(id, t === "rec" ? { wa_recordatorio: F.ahoraISO() } : { wa_encuesta: F.ahoraISO() }); cerrar(); toast("Marcado como enviado"); render(); }); },
  waNo: () => { cerrar(); toast("Sigue pendiente de enviar"); },
  waDia: e => { S.waDia = e.dataset.d; render(); },
  homoAnadir: () => { modal(`<h2>Añadir a Homologaciones</h2><p class="note">Busca el coche por cliente, bastidor, matrícula u OR.</p><input id="hq" placeholder="Escribe al menos 3 letras o números" autocomplete="off"><div id="hres" style="margin-top:10px"></div><button class="btn grey" style="width:100%;margin-top:10px" data-a="cerrar">Cerrar</button>`);
    let t; $("#hq").focus(); $("#hq").oninput = () => { clearTimeout(t); const q = $("#hq").value.trim(); if (q.length < 3) { $("#hres").innerHTML = ""; return; }
      t = setTimeout(async () => { const L = await db.buscar(q);
        $("#hres").innerHTML = L.length ? L.map(c => `<div class="confrow"><div class="conft"><div class="confc"><b>${esc(c.cliente)}</b><span>${esc(c.modelo)} · ${esc(bast8(c))}${c.entrega_fecha ? " · entrega " + F.corta(c.entrega_fecha) : ""}</span></div></div>${c.bola_homologar ? `<span class="badge b-ok">Ya está</span>` : `<button class="addb okb2" data-a="homoSi" data-id="${c.id}">Añadir</button>`}</div>`).join("") : `<p class="note">No encuentro ningún coche con «${esc(q)}».</p>`; }, 300); }; },
  homoSi: async e => { await intento(async () => { await db.cambiarCoche(+e.dataset.id, { bola_homologar: true }); cerrar(); toast("Añadido a Homologaciones"); render(); }); },
  entrarSim: () => { const d = $("#simd").value; if (!d) return toast("Elige el día"); F.entrarSim(d); },
  salirSim: () => { if (confirmar("¿Salir de la simulación? Vuelves a tu trabajo real (los coches de prueba se quedan guardados aparte).")) F.salirSim(); },
  crearSim: async () => { if (!confirmar("¿Crear los coches de prueba? Se borran los de prueba que hubiera. Tu trabajo real no se toca.")) return;
    toast("Creando coches de prueba…");
    try { const n = await crearSimulacion(); toast(`${n} coches de prueba creados`); S.wview = "plan"; render(); }
    catch (e) { console.error(e); toast(/sim/i.test(e.message || "") ? "Falta ejecutar en Supabase el archivo 09_simulacion.sql" : "No se pudo: " + (e.message || e)); } },
  waReset: async () => {
    const { E } = await pendWA(), pend = E.filter(c => !c.wa_encuesta);
    if (!confirmar(`¿Empezar de cero? Se vacían las listas de enviados${pend.length ? ` y se quitan ${pend.length} encuesta(s) pendiente(s) (${pend.map(c => c.cliente).join(", ")})` : ""}. No se borra ningún coche.`)) return;
    await intento(async () => { const om = [...new Set([...(S.ajustes.waOmitir || []), ...pend.map(c => c.id)])], desde = new Date().toISOString();
      await db.guardarAjuste("waOmitir", om); await db.guardarAjuste("waDesde", desde); S.ajustes.waOmitir = om; S.ajustes.waDesde = desde; toast("WhatsApp empezado de cero"); render(); });
  },
  waDeshacer: async e => { if (!confirmar("¿Marcar como NO enviado?")) return; await intento(async () => { await db.cambiarCoche(+e.dataset.id, e.dataset.t === "rec" ? { wa_recordatorio: null } : { wa_encuesta: null }); render(); }); },
  taxiToma: async e => { await intento(() => db.cambiarCoche(+e.dataset.id, { taxi_toma: F.hoy() })); toast("Toma marcada como pedida"); render(); },
  taxiFin: async e => { const c = S.cache.taxi.L.find(x => x.id === +e.dataset.id); await intento(() => db.cambiarCoche(+e.dataset.id, { entregado: !c.entregado })); toast(c.entregado ? "Vuelve a taxis en curso" : "Pasa a Taxis entregados"); render(); },
  guardarAj: guardarAjustes,
  bloquear, bRapido: e => { $("#bdes").value = e.dataset.d; $("#bhas").value = e.dataset.h; },
  guardarBloqueo: async () => {
    const f = $("#bd").value, desde = $("#bdes").value, hasta = $("#bhas").value, motivo = $("#bmot").value.trim() || "Bloqueado";
    if (hasta <= desde) return toast("La hora final debe ser posterior");
    const m = JSON.parse(JSON.stringify(S.ajustes.bloqueos || {}));
    Object.keys(m).forEach(k => { if (k < F.sumar(F.hoy(), -7)) delete m[k]; });   // limpia los antiguos
    (m[f] = m[f] || []).push({ desde, hasta, motivo }); m[f].sort((a, b) => a.desde.localeCompare(b.desde));
    await intento(async () => { await guardarBloqueos(m); cerrar(); S.pday = f; toast(`Bloqueado ${desde}–${hasta}`); render(); });
  },
  quitarBloqueo: async e => {
    const m = JSON.parse(JSON.stringify(S.ajustes.bloqueos || {})), f = e.dataset.f;
    (m[f] || []).splice(+e.dataset.i, 1); if (m[f] && !m[f].length) delete m[f];
    await intento(async () => { await guardarBloqueos(m); toast("Desbloqueado"); if ($("#modal").classList.contains("on") && $("#bd")) { cerrar(); bloquear(); } else render(); });
  },
  repExpo: async () => {
    const dia = F.laborable(S.pday) && S.pday >= F.hoy() ? S.pday : F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy());
    await intento(async () => {
      if ((await db.cochesPrepDia(dia)).some(c => esExpo(c) && !c.fin_at)) return toast(`Ya está pedido para el ${F.diaSemana(dia).toLowerCase()} ${F.corta(dia)}`);
      await db.crearCoche({ tipo: "repaso", cliente: "REPASO EXPOSICIÓN", modelo: "Exposición", prep_dia: dia, motor: "normal", motor_ok: true });
      S.pday = dia; toast(`Repasar exposición añadido al ${F.diaSemana(dia).toLowerCase()} ${F.corta(dia)}`); render();
    });
  },
  cerrarVisor: () => { $("#visorx").classList.remove("on"); cerrarVisorExtra(); },
  zoom: e => { S._zoom = Math.max(1, Math.min(3, S._zoom + (+e.dataset.z) * 0.5)); document.querySelectorAll("#visor canvas, #visor img").forEach(c => c.style.width = (S._zoom * 100) + "%"); }
};
function confirmar(t) { return window.confirm(t); }
document.addEventListener("click", e => {
  const el = e.target.closest("[data-a]"); if (!el) return;
  if (el.tagName === "SELECT" || el.tagName === "INPUT") return;
  const fn = A[el.dataset.a]; if (!fn) return;
  if (el.dataset.a === "abrir" && S.mode === "w") S._desdeWeb = true;
  e.preventDefault(); fn(el);
});
document.addEventListener("change", e => {
  const el = e.target;
  if (el.matches("select[data-a=seg]")) {
    const id = +el.dataset.id;
    if (el.value === "__otro") { modal(`<h2>Seguro</h2><input id="so" placeholder="Ej.: PDTE. LLAMAR CLIENTE">${btns("Guardar", "guardarSeg")}`); S._sid = id; return; }
    intento(async () => { await db.ponerSeguro(id, el.value); toast("Seguro: " + el.value); render(); });
  }
  if (el.id === "fdrop") procesarArchivos(leerYa([...el.files]));
  if (el.id === "fcampa" && el.files[0]) subirCampa(el.files[0]);
  if (el.id === "fcap" && el.files[0]) leerCaptura(el.files[0]);
  if (el.id === "cmbq") { S.cmbq = el.value; render(); }
  if (el.id === "lpick" && el.value) { S.lday = el.value; render(); }
  // «Otra hora…»: se escribe la hora que sea (19:15, 20:00…) y queda elegida
  if (el.tagName === "SELECT" && el.value === "__otra") {
    const prev = el.dataset.prev || "10:00"; el.value = prev;
    let t = document.getElementById(el.id + "_o"); if (!t) { t = document.createElement("input"); t.type = "time"; t.step = 300; t.id = el.id + "_o"; t.className = "otrah"; el.after(t); }
    t.value = prev; t.focus(); try { t.showPicker(); } catch (x) {}
    t.onchange = () => { if (!t.value) return; let op = [...el.options].find(o => o.value === t.value); if (!op) { op = new Option(t.value, t.value); el.querySelector('optgroup[label="Otras"]').insertBefore(op, el.querySelector('option[value="__otra"]')); } el.value = t.value; el.dataset.prev = t.value; el.dispatchEvent(new Event("change", { bubbles: true })); };
  } else if (el.tagName === "SELECT" && /^\d\d:\d\d$/.test(el.value)) el.dataset.prev = el.value;
  if (el.classList.contains("hsel")) { const k = el.dataset.k, v = el.value, f = { ...(S.bandFil || {}) };
    if (v === "__az" || v === "__za") S.bandOrd = { k, d: v === "__az" ? 1 : -1 }; else if (v === "__sinorden") S.bandOrd = null; else if (v === "__todos") delete f[k]; else f[k] = v;
    S.bandFil = f; render(); }
  if (el.id === "ffirma" && el.files[0]) intento(async () => { toast("Limpiando la firma…"); const png = await prepararFirma(el.files[0]); const path = "ajustes/firma_sello.png";
    await db.subirDoc(path, png, "image/png"); await db.guardarAjuste("firma", path); S.ajustes.firma = path; S._firma = null; toast("Firma y sello guardados"); render(); verFirma(); }, "Firma");
  if (el.id === "fmanuales" && el.files.length) subirManuales([...el.files]);
  if (el.classList.contains("fmanual") && el.files[0]) { const ref = el.dataset.ref, f = el.files[0];
    intento(async () => { toast("Subiendo manual (puede tardar)…"); const path = `manuales/${ref}.pdf`; await db.subirDoc(path, f);
      const m = { ...(S.ajustes.manuales || {}), [ref]: path }; await db.guardarAjuste("manuales", m); S.ajustes.manuales = m; toast("Manual " + ref + " guardado"); render(); }, "Subir manual"); }
  if (el.classList.contains("fhomo") && el.files[0]) { const id = +el.dataset.id, k = el.dataset.k, f = el.files[0];
    intento(async () => { toast("Subiendo…"); const path = `coche_${id}/homo_${k}.pdf`; await db.subirDoc(path, new Blob([await aPDF(f)], { type: "application/pdf" }));
      await guardarHomo(id, { docs: { ...(homo(id).docs || {}), [k]: path } }); toast("Guardado"); render(); }, "Subir documento"); }
  if (el.id === "dpick" && el.value) { S.pday = el.value; render(); }
  if (el.id === "apick" && el.value) { S.day = el.value < F.hoy() ? F.hoy() : el.value; render(); }
  if (el.id === "festSel") marcarFestivo(el.value);
  if (el.id === "hpick" && el.value) { S.hday = el.value; render(); }
  if (el.classList.contains("ajimg") && el.files[0]) subirInfografia(el.dataset.m, el.files[0]);
});
A.guardarSeg = async () => { const v = $("#so").value.trim(); if (v) await intento(() => db.ponerSeguro(S._sid, v.toUpperCase())); cerrar(); render(); };
// Pegar con Ctrl+V adjuntos copiados (Outlook: clic derecho en el adjunto → Copiar)
document.addEventListener("paste", e => {
  if (!["band", "plan"].includes(S.wview) || S.mode !== "w" || $("#modal").classList.contains("on")) return;
  const fs = [...(e.clipboardData?.files || [])].filter(f => /\.(pdf|zip|png|jpe?g|webp)$/i.test(f.name) || /pdf|zip|image\//.test(f.type));
  if (!fs.length) return toast("No he recibido ningún PDF ni captura al pegar");
  e.preventDefault(); procesarArchivos(leerYa(fs));
});
document.addEventListener("dragenter", e => { if (e.target.closest && e.target.closest("#drop")) trabajadorOCR().catch(() => {}); });
document.addEventListener("dragover", e => { if (e.target.closest("#drop")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; e.target.closest("#drop").classList.add("over"); } });
document.addEventListener("dragleave", e => { const d = e.target.closest("#drop"); if (d) d.classList.remove("over"); });
document.addEventListener("drop", e => {
  const d = e.target.closest("#drop"); if (!d) return; e.preventDefault(); d.classList.remove("over");
  const dt = e.dataTransfer, fs = [], ents = [];
  // Outlook entrega el adjunto como archivo temporal: hay que leerlo YA, dentro de este mismo evento
  if (dt.items && dt.items.length) for (const it of dt.items) { if (it.kind === "file") { const en = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null; const f = it.getAsFile(); if (f) { fs.push(f); ents.push(en); } } }
  if (!fs.length) fs.push(...dt.files);
  const ok = fs.map((f, i) => /\.(pdf|zip|png|jpe?g|webp)$/i.test(f.name) || /pdf|zip|image\//.test(f.type) ? i : -1).filter(i => i >= 0);
  if (!ok.length) return toast(fs.length ? "Solo se aceptan PDF, ZIP o capturas (imágenes)" : "No ha llegado ningún archivo. Prueba a arrastrar el adjunto otra vez.");
  procesarArchivos(leerYa(ok.map(i => fs[i]), ok.map(i => ents[i])));
});
document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => { S.view = b.dataset.v; S.cur = null; render(); scrollTo(0, 0); });
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") cerrar(); });

// Atrás: gesto del móvil (Android) y deslizar desde el borde izquierdo (iPhone)
function hayAtras() { return $("#visorx")?.classList.contains("on") || $("#modal").classList.contains("on") || S.cur || (S.mode === "w" && S.wview !== MENU().arriba[0][0]) || (S.mode === "m" && S.view !== "prep"); }
function atras() {
  if ($("#visorx")?.classList.contains("on")) { $("#visorx").classList.remove("on"); return cerrarVisorExtra(); }
  if ($("#modal").classList.contains("on")) return cerrar();
  if (S.cur) { S.cur = null; if (esAdmin() && S._desdeWeb) S.mode = "w"; S._desdeWeb = false; return render(); }
  if (S.mode === "w" && S.wview !== MENU().arriba[0][0]) { S.wview = MENU().arriba[0][0]; return render(); }
  if (S.mode === "m" && S.view !== "prep") { S.view = "prep"; return render(); }
}
history.replaceState({ raiz: true }, ""); history.pushState({ app: 1 }, "");
addEventListener("popstate", () => { if (hayAtras()) { atras(); history.pushState({ app: 1 }, ""); } else history.back(); });
let _tx = null, _ty = 0;
addEventListener("touchstart", e => { const t = e.touches[0]; _tx = t.clientX < 24 ? t.clientX : null; _ty = t.clientY; }, { passive: true });
addEventListener("touchend", e => { if (_tx === null) return; const t = e.changedTouches[0]; if (t.clientX - _tx > 70 && Math.abs(t.clientY - _ty) < 60 && hayAtras()) atras(); _tx = null; }, { passive: true });
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); S._instalar = e; const b = $(".instalar"); if (b) b.hidden = false; });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
setInterval(() => { const b = document.querySelector('.side [data-k="vivo"]'); if (b) b.innerHTML = liveDot() + "En vivo"; }, 60000);
let _movil = innerWidth < 760; addEventListener("resize", () => { const m = innerWidth < 760; if (m !== _movil) { _movil = m; if (S.mode === "w") render(); } });
async function comprobarVersion() {
  try { const v = (await (await fetch("version.txt?t=" + Date.now(), { cache: "no-store" })).text()).trim();
    if (v && window.VERSION && v !== window.VERSION && !sessionStorage.getItem("recargado-" + v)) { sessionStorage.setItem("recargado-" + v, "1"); location.replace(location.pathname + "?v=" + v); } } catch (e) {}
}
comprobarVersion(); setInterval(comprobarVersion, 5 * 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) comprobarVersion(); });
arrancar().catch(e => { console.error(e); S.mode = "login"; render(); });


// Si el móvil estuvo bloqueado o la pestaña dormida, se renueva la sesión antes de que falle nada
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || S.mode === "login" || !S.perfil) return;
  try { if (!(await db.refrescar())) { S.mode = "login"; S.perfil = null; cerrar(); toast("La sesión ha caducado. Vuelve a entrar"); render(); } } catch (e) { console.error(e); }
});
