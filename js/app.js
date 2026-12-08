import * as db from "./db.js";
import { USUARIOS, pinAPass, COMERCIALES, MODELOS, SLOTS, HORAS, SEGUROS, RENTING, CHECKLIST, REPASO, TXT_RECORDATORIO, TXT_ENCUESTA, TIPOS, DUDOSOS, FESTIVOS, VEHICULOS_HOMO, BOLAS, CERT_TALLER } from "./config.js";
import * as F from "./fechas.js";
import { leerPDF, soloPagina, pintarPDF, tipoDocumento, leerOR, leerPermiso, buscarBastidor, trabajadorOCR, pdfLib, paginasEnBlanco } from "./lector.js";

const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = s => (s || "").toLowerCase().replace(/(^|\s)\S/g, x => x.toUpperCase());

// ---------------- Estado ----------------
const S = { perfil: null, gente: {}, mode: "login", view: "prep", wview: "plan", cur: null, day: F.hoy(), pday: F.hoy(), pview: "dia", ajustes: {}, cache: {} };
window.S = S;
const verHoras = () => S.perfil?.rol !== "prep";               // los chicos no ven horas de nadie
const hora = ts => verHoras() ? F.horaDe(ts) : "";
const fechaHora = ts => verHoras() ? F.fechaHoraDe(ts) : "";
const P = id => S.gente[id] || { nombre: "—", iniciales: "?" };
const esAdmin = () => S.perfil?.rol === "admin";
const puedeMarcar = () => ["admin", "prep"].includes(S.perfil?.rol);

// ---------------- Utilidades de interfaz ----------------
function toast(t) { const e = $("#toast"); e.textContent = t; e.style.display = "block"; clearTimeout(toast._t); toast._t = setTimeout(() => e.style.display = "none", 2800); }
function modal(html, big) { $("#sheet").className = "sheet" + (big ? " big" : ""); $("#sheet").innerHTML = html; $("#modal").classList.add("on"); }
function cerrar() { $("#modal").classList.remove("on"); }
const btns = (ok, fn) => `<div class="two"><button class="btn grey" data-a="cerrar">Cancelar</button><button class="btn redf" data-a="${fn}">${ok}</button></div>`;
const av = id => `<span class="ini">${esc(P(id).iniciales)}</span>`;
async function intento(fn, msg) { try { return await fn(); } catch (e) { console.error(e); toast((msg || "Error") + ": " + e.message); } }
const ICO_LUPA = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1d1d1f" stroke-width="2.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';

// ---------------- Lógica de coches ----------------
const isLC = c => /land/i.test(c.modelo || "");
const cargar100 = c => c.motor === "electrico" || c.motor === "enchufable";
const dudoso = c => DUDOSOS.includes(c.modelo) && c.motor === "normal" && !c.motor_ok && !c.doc_permiso;
const notas = c => (c.notas || "").split(",").map(x => x.trim()).filter(Boolean);
const placasOficina = c => !!c.renting && RENTING.test(c.renting);
const esExpo = c => c.tipo === "repaso";
const sinEnt = c => c.sin_entrega === true || (c.manual && ["expo", "demo", "sustitutivo"].includes(c.tipo) && !c.entrega_fecha && /SIN ENTREGA/.test(c.cliente || ""));
const TAREAS_EXPO = ["Aspirar vehículos", "Repasar coches", "Cargar batería"];
function tareasDe(c) {
  if (esExpo(c)) return [{ b: "Repasar exposición", items: TAREAS_EXPO.map((t, i) => ({ id: "x" + i, t })) }];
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
      (c.accesorios || []).forEach((a, k) => items.push({ id: "acc" + k, t: a, x: "ACCESORIO", opt: "falta", acc: a }));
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
const faltan = (c, T) => (c.accesorios || []).filter((a, k) => marcasDe(c, T)["acc" + k]?.estado === "falta");
const cuando = c => esExpo(c) ? "Aspirar · repasar · cargar batería" : c.entrega_fecha ? `${F.corta(c.entrega_fecha)} · ${c.entrega_hora || ""}h` : (c.tipo === "taxi" ? "Taxi" : "Sin cita");
function etiquetas(c) {
  const L = [];
  if (c.prep_dia && c.prep_dia < F.hoy() && !c.fin_at) L.push(`<span class="l org">SIN TERMINAR DEL ${F.corta(c.prep_dia)}</span>`);
  if (["expo", "demo", "sustitutivo"].includes(c.tipo)) L.push(`<span class="l pur">${c.tipo.toUpperCase()}</span>`);
  if (c.tipo === "taxi") L.push(`<span class="l pur">TAXI</span>`);
  if (c.repaso_de) L.push(`<span class="l teal">SOLO REPASAR</span>`);

  if (c.manual && !c.or_num) L.push(`<span class="l grey">SIN OR</span>`);
  if (placasOficina(c)) L.push(`<span class="l blue">${c.paquete_postal ? "PLACAS EN OFICINA" : "ESPERANDO PAQUETE POSTAL"}</span>`);
  notas(c).forEach(n => L.push(`<span class="l red">${esc(n)}</span>`));
  return `<div class="lab">${L.join("")}</div>`;
}
const claves = c => [...(c.accesorios || []).map(a => "Accesorio: " + a), ...(cargar100(c) ? ["Cargar al 100 %"] : []), ...(dudoso(c) ? ["¿Enchufable? Comprobar"] : []), ...(c.marcacar ? ["Marcacar"] : []), ...(isLC(c) ? ["Rueda de repuesto"] : [])];
const matHTML = c => esExpo(c) ? "" : !c.matricula ? `<span class="mat none">${placasOficina(c) && !c.paquete_postal ? "Esperando paquete" : "Sin matrícula"}</span>` : `<span class="mat ${placasOficina(c) ? "blue" : ""}">${esc(c.matricula)}</span>`;
function tarjeta(c, T, PD) {
  const s = progreso(c, T), [e, cls] = estado(c, T, PD), fin = c.fin_at && e === "Terminado", fl = faltan(c, T);
  return `<div class="card ${fin ? "fin" : ""}" data-a="abrir" data-id="${c.id}">${etiquetas(c)}
   <div class="row1"><div class="title">${esExpo(c) ? "Repasar exposición" : esc(c.modelo) + " · " + esc(c.cliente)}</div><span class="badge ${cls}">${e}</span></div>
   <div class="line"><b>${cuando(c)}</b>${matHTML(c)}${c.or_num ? `<span>OR <b>${esc(c.or_num)}</b></span>` : ""}</div>
   ${!fin && claves(c).length ? `<div class="ico">${claves(c).map(k => `<span>${esc(k)}</span>`).join("")}</div>` : ""}
   ${fl.length ? `<div class="avis">Falta ${esc(fl.join(", "))} · se entrega igual</div>` : ""}
   <div class="prog"><div class="bar ${s.p === 100 ? "full" : ""}"><i style="width:${s.p}%"></i></div><small>${fin ? av(c.fin_por) : s.p + "%"}</small></div></div>`;
}
const orden = (a, b) => ((!!a.fin_at) - (!!b.fin_at)) || (notas(b).includes("HACER 1º") - notas(a).includes("HACER 1º")) || ((a.prep_dia || "") < (b.prep_dia || "") ? -1 : 1) || ((a.entrega_fecha || "9") + (a.entrega_hora || "")).localeCompare((b.entrega_fecha || "9") + (b.entrega_hora || ""));

// ---------------- Router ----------------
async function render() {
  $("#tabs").style.display = "none";
  if (S.mode === "login") return renderLogin();
  if (S.mode === "w") return renderWeb();
  if (S.cur) return renderFicha();
  $("#tabs").style.display = "flex";
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.v === S.view));
  if (S.view === "prep") return renderPrep();
  if (S.view === "pend") return renderPendApp();
  if (S.view === "hist") return renderHistApp();
}
const hdr = (t, back) => (F.enPrueba() ? `<div class="prueba">MODO PRUEBA · hoy es ${F.diaSemana(F.hoy()).toLowerCase()} ${F.corta(F.hoy())}</div>` : "") + `<header>${back === "volver" ? `<button class="back" data-a="volver">‹</button>` : ""}<h1 style="flex:1">${esc(t)}</h1><div class="hdr">${esAdmin() ? `<button class="swap" data-a="web" title="Ir a la web">WEB</button>` : ""}<button class="sbtn" data-a="buscar" aria-label="Buscar">${ICO_LUPA}</button><button class="me" data-a="salir"><span class="av">${esc(S.perfil.iniciales)}</span>${esc(S.perfil.nombre.split(" ")[0])}</button></div></header>`;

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
function pedirClave(i) {
  const u = USUARIOS[i];
  if (u.pin) {
    S._pin = "";
    modal(`<h2>${esc(u.nombre)}</h2><p>Teclea tu PIN para empezar la jornada</p><div class="pinbox" id="pinv">····</div>
    <div class="pad">${[1,2,3,4,5,6,7,8,9,"",0,"⌫"].map(k => k === "" ? "<span></span>" : `<button data-a="pin" data-k="${k}">${k}</button>`).join("")}</div>
    <button class="btn grey" style="width:100%;margin-top:10px" data-a="cerrar">Cancelar</button>`);
  } else {
    modal(`<h2>${esc(u.nombre)}</h2><p>Escribe tu contraseña</p><form id="fpass"><input id="pw" type="password" autocomplete="current-password" required><div class="two"><button type="button" class="btn grey" data-a="cerrar">Cancelar</button><button class="btn redf">Entrar</button></div></form>`);
    setTimeout(() => $("#pw").focus(), 50);
    $("#fpass").onsubmit = e => { e.preventDefault(); login(u, $("#pw").value); };
  }
  S._u = u;
}
async function login(u, password) {
  try {
    await db.entrar(u.email, password);
    await arrancar();
    cerrar();
  } catch (e) { toast(/invalid/i.test(e.message) ? (u.pin ? "PIN incorrecto" : "Contraseña incorrecta") : "No se pudo entrar: " + e.message); S._pin = ""; if ($("#pinv")) $("#pinv").textContent = "····"; }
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
  db.escuchar(() => { clearTimeout(S._rt); S._rt = setTimeout(() => { if (!$("#modal").classList.contains("on")) render(); }, 700); });
  render();
}

// ---------------- APP: Preparación ----------------
async function datosPrep(dia) {
  const L = await db.cochesPrepDia(dia);
  if (dia === F.hoy()) { const A = await db.cochesArrastrados(dia); A.forEach(c => { if (!L.some(x => x.id === c.id)) L.push(c); }); }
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
   ${esExpo(c) ? "" : `<div class="aviso-limpieza"><b>USAR PRODUCTOS ADECUADOS</b>NO REPASAR CON TRAPO MOJADO: ENSUCIA MÁS QUE LIMPIA</div>`}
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
    ${p.cerrado ? `<div class="line" style="margin-top:6px">${esc(P(p.cerrado_por).nombre)}${verHoras() ? " · " + F.fechaHoraDe(p.cerrado_at) : ""}</div>` : puedeMarcar() ? `<div class="acts">${acc ? `<button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Montado">Montado</button><button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Entregado en mano">Entregado en mano</button>` : `<button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Reparado">Reparado</button>`}<button class="mini" data-a="notaP" data-id="${p.id}">Añadir nota</button></div>` : ""}</div>`; };
  const A = PD.filter(p => !p.cerrado && p.tipo === "acc"), D = PD.filter(p => !p.cerrado && p.tipo === "def"), H = PD.filter(p => p.cerrado).slice(0, 30);
  return `<div class="howto">Cuando un accesorio falta o hay un desperfecto, el coche se termina y se entrega igual. Aquí queda apuntado hasta que se resuelva. Si hay un cambio (viene otro día, se lo has pasado a otro coche…), escríbelo con <b>Añadir nota</b>.</div>
  <div class="sec">Accesorios que faltan · ${A.length}</div>${A.map(it).join("") || '<div class="note">Nada pendiente</div>'}
  <div class="sec">Desperfectos · ${D.length}</div>${D.map(it).join("") || '<div class="note">Nada pendiente</div>'}
  <div class="sec">Resueltos</div>${H.map(it).join("")}`;
}
async function renderPendApp() { const d = await datosPend(); $("#root").innerHTML = `<div class="app">${hdr("Pendientes")}<div class="wrap">${pendHTML(d)}</div></div>`; }
async function renderHistApp() {
  const desde = F.sumar(F.hoy(), -10), L = (await db.cochesTerminadosDesde(desde)).sort((a, b) => (b.fin_at || "").localeCompare(a.fin_at || ""));
  $("#root").innerHTML = `<div class="app">${hdr("Historial")}<div class="wrap"><div class="sec">Terminados en los últimos 10 días</div>${L.map(c => `<div class="item ok" data-a="abrir" data-id="${c.id}"><div class="h"><div><div class="title" style="font-size:15px">${esc(c.modelo)} · ${esc(c.cliente)}</div><div class="line">Preparado ${F.corta(c.prep_dia)}${c.entrega_fecha ? " · Entrega " + cuando(c) : ""}</div></div><div style="text-align:right"><span class="badge b-ok">Terminado</span><div class="line" style="justify-content:flex-end">${av(c.fin_por)} ${hora(c.fin_at)}</div></div></div></div>`).join("") || '<div class="note">Nada todavía</div>'}</div></div>`;
}

// ---------------- WEB ----------------
const MENU = () => S.perfil.rol === "admin"
  ? { arriba: [["plan", "Planning Entregas"], ["band", "Citas pendientes"], ["vivo", "En vivo"], ["wa", "WhatsApp", "nwa"], ["taxi", "Taxis", "ntaxi"], ["homo", "Homologaciones", "nhomo"], ["pend", "Pendientes"], ["hist", "Historial"]], abajo: [] }
  : S.perfil.rol === "seguros" ? { arriba: [["plan", "Planning Entregas"]], abajo: [] } : { arriba: [["vivo", "En vivo"], ["plan", "Planning Entregas"]], abajo: [] };
const liveDot = () => F.lavaderoAbierto() ? '<i class="live" title="El lavadero está trabajando"></i>' : '<i class="live off" title="Lavadero cerrado (trabaja L–V de 07 a 15h)"></i>';
const navBtn = ([k, t, cls]) => `<button class="${cls || ""} ${S.wview === k ? "on" : ""}" data-a="wv" data-k="${k}">${k === "vivo" ? liveDot() : ""}${t}</button>`;
const bannerPrueba = () => F.enPrueba() ? `<div class="prueba">MODO PRUEBA · la app cree que hoy es ${F.diaSemana(F.hoy()).toLowerCase()} ${F.corta(F.hoy())}</div>` : "";
async function renderWeb() {
  const M = MENU(), movil = innerWidth < 760;
  if (movil && esAdmin()) M.arriba = [...M.arriba, ["aj", "Ajustes"]];
  const todos = [...M.arriba, ...M.abajo];
  if (!todos.find(x => x[0] === S.wview) && !(esAdmin() && S.wview === "aj")) S.wview = M.arriba[0][0];
  // 1) el menú aparece al instante; 2) el contenido cuando llegan los datos
  if (!$("#root > .web")) $("#root").innerHTML = `<div class="web"><div class="side"></div><div class="main"></div></div>`;
  $(".side").innerHTML = `<h2>Team Preentregas <small>v${window.VERSION || "?"}</small></h2>
  <div class="sfila"><button class="sbox" data-a="buscar">${ICO_LUPA}<span>Buscar…</span></button>${esAdmin() ? `<button class="swap" data-a="app" title="Ir a la app del lavadero">APP</button>` : ""}</div>
  <nav>${M.arriba.map(navBtn).join("")}</nav>
  ${movil ? "" : `<nav class="abajo">${M.abajo.map(navBtn).join("")}${esAdmin() ? navBtn(["aj", "Ajustes"]) : ""}</nav>`}
  <button class="me" data-a="salir"><span class="av">${esc(S.perfil.iniciales)}</span>${esc(S.perfil.nombre.split(" ")[0])}</button>`;
  const vistas = { plan: webPlan, band: webBandeja, vivo: webVivo, wa: webWA, pend: async () => `<div class="top"><h1>Pendientes</h1></div><div style="max-width:680px">${pendHTML(await datosPend())}</div>`, taxi: webTaxis, homo: webHomo, hist: webHist, aj: webAjustes };
  const turno = S._turno = (S._turno || 0) + 1, vista = S.wview;
  let html; try { html = await vistas[vista](); } catch (e) { console.error(e); html = `<div class="note">No se pudo cargar: ${esc(e.message)}</div>`; }
  if (turno !== S._turno) return;                  // llegó otra pantalla mientras tanto
  $(".main").innerHTML = bannerPrueba() + html;
}
const segClase = v => !v ? "ar" : /^ACTIVAR$/.test(v) ? "ar" : /ACTIVADO/.test(v) ? "act" : /^NO$/.test(v) ? "no" : "otro";
const ICO_LAPIZ = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>';
const lapiz = (accion, id, t = "Editar") => `<button class="pen" data-a="${accion}" data-id="${id}" title="${t}" aria-label="${t}">${ICO_LAPIZ}</button>`;
const MOTOR = { normal: "Gasolina / híbrido", enchufable: "Enchufable (PHEV)", electrico: "Eléctrico (BEV)" };
const motorBadge = c => dudoso(c) ? '<span class="badge b-yel" title="La OR no aclara si es enchufable o eléctrico">¿PHEV / BEV?</span>' : c.motor === "enchufable" ? '<span class="badge b-phev">PHEV</span>' : c.motor === "electrico" ? '<span class="badge b-bev">BEV</span>' : "";
const tipoTxt = t => (TIPOS.find(x => x[0] === t) || [t, t || "VN"])[1];
const botonDoc = (p, t) => p ? `<button class="vdoc ok" data-a="doc" data-p="${esc(p)}">${t}</button>` : `<span class="vdoc no">${t}</span>`;
const zonaDocs = (peq) => `<label class="drop ${peq ? "peq" : ""}" id="drop"><b>Subir OR y permisos</b> · arrástralos aquí o pulsa para elegirlos<input type="file" id="fdrop" accept="application/pdf" multiple style="display:none"></label>`;

// ----- Planning -----
const estadoDia = d => F.finde(d) ? "finde" : F.festivo(d);   // null | finde | completo | mañana | tarde
function festSel(d) {
  if (!esAdmin() || F.finde(d)) return "";
  const v = F.festivo(d) || "laborable";
  return `<select id="festSel" class="festsel ${v !== "laborable" ? "on" : ""}" title="Marcar festivo">${[["laborable", "Día laborable"], ["completo", "FESTIVO todo el día"], ["mañana", "FESTIVO por la mañana"], ["tarde", "FESTIVO por la tarde"]].map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("")}</select>`;
}
async function webPlan() {
  const edit = esAdmin(), seg = S.perfil.rol === "seguros";
  const head = `<div class="top"><h1>Planning de entregas</h1><div class="wk"><div class="seg2"><button class="${S.pview === "dia" ? "on" : ""}" data-a="pv" data-v="dia">Día</button><button class="${S.pview === "sem" ? "on" : ""}" data-a="pv" data-v="sem">Semana</button></div>${edit ? `<button class="ghost bloqb" data-a="bloquear">Bloquear horas</button><button class="ghost expob" data-a="repExpo">+ Repasar exposición</button><button class="ghost sinb" data-a="sinEntrega">+ Preparar sin entrega</button><button class="addb" data-a="manual">+ Cita manual</button>` : ""}</div></div>${edit ? zonaDocs(true) : ""}`;
  const movil = innerWidth < 760;
  const headM = `<div class="mhead"><div class="seg2"><button class="${S.pview === "dia" ? "on" : ""}" data-a="pv" data-v="dia">Día</button><button class="${S.pview === "sem" ? "on" : ""}" data-a="pv" data-v="sem">Semana</button></div>
    ${edit ? `<div class="macc"><label class="mbtn" title="Subir OR y permisos">Subir docs<input type="file" id="fdrop" accept="application/pdf" multiple style="display:none"></label><button class="mbtn" data-a="repExpo">Exposición</button><button class="mbtn" data-a="sinEntrega">Sin entrega</button><button class="mbtn" data-a="bloquear">Bloquear</button><button class="mbtn rojo" data-a="manual">+ Cita</button></div>` : ""}</div>`;
  const dnavM = (txt, n) => `<div class="mdnav"><button class="arr" data-a="dmove" data-n="-${n}">‹</button><label class="mdia">${txt}<input type="date" id="dpick" value="${S.pday}"></label><button class="arr" data-a="dmove" data-n="${n}">›</button>${S.pday !== F.hoy() ? `<button class="mhoy" data-a="irdia" data-d="${F.hoy()}">Hoy</button>` : ""}</div>`;
  if (S.pview === "sem" && movil) {
    const W = F.semanaDe(S.pday), L = await db.cochesEntrega(W[0], W[4]);
    return headM + dnavM(`<b>Semana</b><span>${F.corta(W[0]).slice(0, 5)} – ${F.corta(W[4]).slice(0, 5)}</span>`, 7) + W.map(d => { const fe = estadoDia(d), rs = L.filter(c => c.entrega_fecha === d).sort((a, b) => HORAS.indexOf(a.entrega_hora) - HORAS.indexOf(b.entrega_hora));
      return `<button class="mwd ${d === F.hoy() ? "hoy" : ""} ${fe === "completo" ? "fest" : ""}" data-a="irdia" data-d="${d}"><b>${F.diaSemana(d)} ${F.corta(d).slice(0, 5)}</b><span>${fe ? "FESTIVO" + (fe === "completo" ? "" : " " + fe) : rs.length ? rs.length + " entrega" + (rs.length > 1 ? "s" : "") : "Sin entregas"}</span>${rs.map(c => `<small>${esc(c.entrega_hora)}h · ${esc(c.modelo)} · ${esc((c.cliente || "").toUpperCase())}</small>`).join("")}</button>`; }).join("");
  }
  if (S.pview === "sem") {
    const W = F.semanaDe(S.pday), L = await db.cochesEntrega(W[0], W[4]);
    return head + `<div class="dnav"><button class="arr" data-a="dmove" data-n="-7">‹</button><b>Semana ${F.corta(W[0])} – ${F.corta(W[4])}</b><button class="arr" data-a="dmove" data-n="7">›</button></div>
    <div class="week">${W.map(d => { const fe = estadoDia(d), rs = L.filter(c => c.entrega_fecha === d).sort((a, b) => HORAS.indexOf(a.entrega_hora) - HORAS.indexOf(b.entrega_hora)); return `<div class="wcol ${d === F.hoy() ? "today" : ""} ${fe === "completo" ? "fest" : ""}"><button class="wh" data-a="irdia" data-d="${d}">${F.diaSemana(d)} ${F.corta(d).slice(0, 5)}${fe ? `<span class="festtag">FESTIVO${fe === "completo" ? "" : " " + fe.toUpperCase()}</span>` : ""}</button>
     ${rs.map(c => `<div class="we ${(c.entrega_hora || "") > "14" ? "pm" : "am"}">${esc(c.entrega_hora || "")}h ${esc(c.modelo)}<br><b>${esc((c.cliente || "").toUpperCase())}</b></div>`).join("") || `<div class="wfree">${fe === "completo" ? "FESTIVO" : "Sin entregas"}</div>`}</div>`; }).join("")}</div>`;
  }
  const [L, prepDia] = await Promise.all([db.cochesEntrega(S.pday, S.pday), db.cochesPrepDia(S.pday)]);
  const EX = prepDia.filter(esExpo), SE = prepDia.filter(sinEnt), conPrep = [...L.filter(c => c.prep_dia), ...EX, ...SE].map(c => c.id);
  const [SG, T, PD, wa] = await Promise.all([db.seguros(L.map(c => c.id)), db.tareas(conPrep), db.pendientes(), esAdmin() ? pendWA() : null]);
  const PDa = PD.filter(p => !p.cerrado);
  S.cache.plan = { L };
  const sg = id => (SG.find(x => x.coche_id === id) || {}).valor || "ACTIVAR";
  const prepCell = c => { if (!c.prep_dia) return ""; if (c.prep_dia > F.hoy() && !progreso(c, T).d) return `<span class="badge b-pend">Se prepara el ${F.corta(c.prep_dia)}</span>`; const [e, cls] = estado(c, T, PDa); return `<span class="badge ${cls}">${e}</span>${faltan(c, T).length ? ' <span class="badge b-yel">Accesorio pdte.</span>' : ""}`; };
  const fila = (c, cls) => `<tr class="${cls} cita"><td class="h">${esc(c.entrega_hora || "")}h</td><td data-l="Modelo">${esc(c.modelo)} ${motorBadge(c)}</td><td data-l="Bastidor"><b>${esc(c.chasis6 || "—")}</b> ${campaBadge(c)}</td><td data-l="Matrícula">${c.matricula ? `<b>${esc(c.matricula)}</b>` : '<span class="koc">—</span>'}</td><td class="cli" data-l="Cliente"><b>${esc(c.cliente)}</b>${c.manual && !c.or_num ? ' <span class="badge b-pend">Manual · sin OR</span>' : ""}</td><td data-l="Vendedor">${esc(c.comercial || "—")}</td>
   <td data-l="Seguro">${seg ? `<select class="segsel ${segClase(sg(c.id))}" data-a="seg" data-id="${c.id}">${[...new Set([...SEGUROS, sg(c.id)])].map(x => `<option ${x === sg(c.id) ? "selected" : ""}>${esc(x)}</option>`).join("")}<option value="__otro">Escribir otra cosa…</option></select>` : `<span class="sg ${segClase(sg(c.id))}">${esc(sg(c.id))}</span>`}</td>
   <td data-l="Observ.">${[...notas(c).map(n => `<span class="badge" style="background:#fff;color:var(--bad);border:1px solid #f5c2c8">${esc(n)}</span>`), c.renting ? `<span class="badge" style="background:var(--bluebg);color:var(--blue)">${esc(c.renting)}</span>` : ""].join(" ")}</td><td data-l="Preparación">${prepCell(c)}</td><td class="docsc" data-l="Documentos">${botonDoc(c.doc_or, "OR")}${botonDoc(c.doc_permiso, "Permiso")}</td><td class="pencell">${edit ? lapiz("editar", c.id, "Cambiar día, hora o datos") : ""}</td></tr>`;
  const fe = estadoDia(S.pday);
  const turno = t => { const pm = t === "TARDE", dentro = h => pm ? (h || "") > "14" : (h || "") <= "14"; const rs = L.filter(c => dentro(c.entrega_hora));
    const cab = `<tr class="turno ${pm ? "pm" : "am"}"><td colspan="11">${pm ? "TARDE · 16:30 – 18:15h" : "MAÑANA · 09:00 – 12:30h"}</td></tr>`;
    if (fe === (pm ? "tarde" : "mañana")) return cab + `<tr class="festrow"><td colspan="11">FESTIVO${rs.length ? " · ojo, hay citas a esta hora" : ""}</td></tr>` + rs.map(c => fila(c, "festrow2")).join("");
    const hs = [...new Set([...SLOTS[t], ...rs.map(c => c.entrega_hora)])].sort((a, b) => HORAS.indexOf(a) - HORAS.indexOf(b)); let z = 0;
    return cab + hs.map(h => { const xs = rs.filter(c => c.entrega_hora === h);
      const bl = bloqueoEn(S.pday, h);
      if (!xs.length && bl && hs.find(x => bloqueoEn(S.pday, x) === bl) !== h) return "";   // un bloqueo = una sola franja
      if (!xs.length) return bl ? `<tr class="bloq"><td colspan="11"><div class="bloqc"><b>BLOQUEADO</b><span>${esc(bl.motivo)} · ${bl.desde}–${bl.hasta}</span>${edit ? `<button class="ghost" data-a="quitarBloqueo" data-f="${S.pday}" data-i="${bloqueosDe(S.pday).indexOf(bl)}">Quitar</button>` : ""}</div></td></tr>` : `<tr class="free ${pm ? "pm" : "am"}${z++ % 2 ? "2" : "1"}"><td>${h}h</td><td colspan="10">Libre</td></tr>`;
      return (bl ? `<tr class="bloqojo"><td colspan="11">Ojo: hora bloqueada (${esc(bl.motivo)}) y hay cita</td></tr>` : "") + xs.map(c => fila(c, (pm ? "pm" : "am") + (z++ % 2 ? "2" : "1"))).join(""); }).join(""); };
  const tabla = `<table><tr><th>Hora</th><th>Modelo</th><th>Bastidor</th><th>Matrícula</th><th>Cliente</th><th>Vendedor</th><th>Seguro</th><th>Observaciones</th><th>Preparación</th><th>Documentos</th><th></th></tr>${turno("MAÑANA")}${turno("TARDE")}</table>`;
  const expoHTML = EX.map(c => { const [e, cls] = estado(c, T, PDa); return `<div class="expofila"><b>REPASAR EXPOSICIÓN</b><span>${TAREAS_EXPO.join(" · ")}</span><span class="badge ${cls}">${e}${c.fin_at ? " · " + esc(P(c.fin_por).iniciales) + " " + F.horaDe(c.fin_at) : ""}</span>${edit ? `<button class="ghost" data-a="borrarCoche" data-id="${c.id}">Quitar</button>` : ""}</div>`; }).join("");
  const seHTML = SE.map(c => { const [e, cls] = estado(c, T, PDa); return `<div class="expofila sinf"><b>${esc(c.tipo.toUpperCase())} · SIN ENTREGA</b><span>${esc(c.modelo)} · Bastidor <b>${esc(c.chasis6 || "—")}</b>${c.matricula ? " · " + esc(c.matricula) : ""}${c.notas ? " · " + esc(c.notas) : ""}</span>${campaBadge(c)}<span class="badge ${cls}">${e}</span>${edit ? `<button class="ghost" data-a="borrarCoche" data-id="${c.id}">Quitar</button>` : ""}</div>`; }).join("");
  if (innerWidth < 760) {   // móvil: fichas pequeñas
    const ficha = c => `<div class="fm"><div class="fm1"><b>${esc(c.entrega_hora || "")}h</b><span>${esc(c.modelo)}</span>${motorBadge(c)}${edit ? lapiz("editar", c.id) : ""}</div>
      <div class="fmc">${esc(c.cliente)}</div>
      <div class="fm2"><span>Bastidor <b>${esc(c.chasis6 || "—")}</b></span><span>Matrícula <b>${esc(c.matricula || "—")}</b></span><span>${esc(COMERCIALES[c.comercial] || c.comercial || "—")}</span></div>
      <div class="fm4">${prepCell(c)} ${campaBadge(c)}</div>
      <div class="fm3">${botonDoc(c.doc_or, "Ver OR")}${botonDoc(c.doc_permiso, "Ver permiso")}</div></div>`;
    const grupo = (t, pm) => { const rs = L.filter(c => pm ? (c.entrega_hora || "") > "14" : (c.entrega_hora || "") <= "14").sort((a, b) => HORAS.indexOf(a.entrega_hora) - HORAS.indexOf(b.entrega_hora)); const libres = SLOTS[t].filter(h => !rs.some(c => c.entrega_hora === h) && !bloqueoEn(S.pday, h)); const bls = bloqueosDe(S.pday).filter(b => pm ? b.hasta > "14" : b.desde < "14");
      return `<div class="fmt ${pm ? "pm" : "am"}">${t === "MAÑANA" ? "Mañana" : "Tarde"}${fe === (pm ? "tarde" : "mañana") ? " · FESTIVO" : ""}</div>${bls.map(b => `<div class="fmb"><b>BLOQUEADO</b><span>${esc(b.motivo)} · ${b.desde}–${b.hasta}</span></div>`).join("")}${rs.map(ficha).join("")}${libres.length && fe !== (pm ? "tarde" : "mañana") ? `<div class="fml">Libre: ${libres.join(" · ")}</div>` : ""}`; };
    const cuerpoM = fe === "finde" ? `<div class="empty"><b>Fin de semana</b></div>` : fe === "completo" && !L.length ? `<div class="festbig">FESTIVO<small>${esc(F.nombreFestivo(S.pday))}</small></div>` : grupo("MAÑANA", false) + grupo("TARDE", true);
    return headM + dnavM(`<b>${S.pday === F.hoy() ? "Hoy · " : ""}${F.diaSemana(S.pday)}</b><span>${F.corta(S.pday)}${fe && fe !== "finde" ? " · FESTIVO" : ""}</span>`, 1) + expoHTML + seHTML + cuerpoM;
  }
  const cuerpo = fe === "finde" ? `<div class="empty"><b>Fin de semana</b>Sin entregas</div>`
    : fe === "completo" ? `<div class="festbig">FESTIVO<small>${esc(F.nombreFestivo(S.pday))}</small></div>${L.length ? `<div class="note">Ojo: hay ${L.length} cita${L.length > 1 ? "s" : ""} puesta${L.length > 1 ? "s" : ""} este día.</div>` + tabla : ""}` : tabla;
  return head + `<div class="dnav"><button class="ghost" ${S.pday === F.hoy() ? "disabled" : ""} data-a="irdia" data-d="${F.hoy()}">Hoy</button><button class="arr" data-a="dmove" data-n="-1">‹</button><b>${F.diaSemana(S.pday)} ${F.corta(S.pday)}</b><button class="arr" data-a="dmove" data-n="1">›</button><input type="date" id="dpick" value="${S.pday}">${festSel(S.pday)}
  ${wa && wa.n ? `<button class="wapill" data-a="wv" data-k="wa">${wa.n} WhatsApp por enviar hoy</button>` : ""}</div>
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
  const lista = () => { const L = bloqueosDe($("#bd").value); $("#blis").innerHTML = L.length ? `<div class="sec" style="margin-top:10px">Ya bloqueado ese día</div>${L.map((b, i) => `<div class="bloqli"><span><b>${b.desde}–${b.hasta}</b> ${esc(b.motivo || "")}</span><button class="ghost" data-a="quitarBloqueo" data-f="${$("#bd").value}" data-i="${i}">Quitar</button></div>`).join("")}` : ""; };
  $("#bd").onchange = lista; lista();
}
async function guardarBloqueos(m) { await db.guardarAjuste("bloqueos", m); S.ajustes.bloqueos = m; }
const diaSel = (id, val) => `<select id="${id}">${[...new Set([val, ...F.siguientesLaborables(F.hoy(), 40)])].filter(Boolean).sort().map(d => `<option value="${d}" ${d === val ? "selected" : ""}>${F.diaSemana(d)} ${F.corta(d)}${F.festivo(d) ? " · FESTIVO " + F.festivo(d).toUpperCase() : ""}</option>`).join("")}</select>`;
const horaSel = (id, val) => `<select id="${id}"><optgroup label="Mañana">${SLOTS.MAÑANA.map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}</optgroup><optgroup label="Tarde">${SLOTS.TARDE.map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}</optgroup><optgroup label="Otras">${HORAS.filter(h => !SLOTS.MAÑANA.includes(h) && !SLOTS.TARDE.includes(h)).map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}</optgroup></select>`;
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
  ${c.renting ? `<label class="chkl"><input type="checkbox" id="epost" ${c.paquete_postal ? "checked" : ""}> Paquete postal recibido (permiso y placas)</label>` : ""}
  <label>Observaciones · las ven los chicos arriba en rojo</label><input id="notas" value="${esc(c.notas || "")}">
  <div class="note" id="ep" style="margin-bottom:10px"></div>
  <div class="two"><button class="btn grey" data-a="quitarPlanning" data-id="${id}">Quitar del planning</button><button class="btn redf" data-a="guardarCita" data-id="${id}">Guardar</button></div>`, true);
  avisoPrep("ed", "ep");
}
async function guardarCita(id) {
  const c = S.cache.plan.L.find(x => x.id === id), f = $("#ed").value, same = $("#same").checked;
  const patch = { entrega_fecha: f, entrega_hora: $("#eh").value, prep_dia: prepPara(f, same), cliente: $("#ec").value.trim().toUpperCase(), modelo: $("#em").value.trim(), comercial: $("#ev").value, notas: $("#notas").value.trim(), telefono: $("#et").value.replace(/\s/g, "") || null, matricula: $("#emat").value.replace(/\s/g, "").toUpperCase() || null };
  if ($("#emo").value !== c.motor) Object.assign(patch, { motor: $("#emo").value, motor_ok: true });
  if ($("#epost")) patch.paquete_postal = $("#epost").checked;
  if (c.fin_at && f !== c.entrega_fecha) { patch.repaso_de = c.prep_dia; patch.fin_at = null; patch.fin_por = null; }
  await intento(async () => { await db.cambiarCoche(id, patch); cerrar(); toast(patch.repaso_de ? "Guardado. Saldrá como SOLO REPASAR" : "Cita guardada"); render(); });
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

// ----- Citas pendientes -----
const sinAcentos = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
// Nombres compuestos y abreviaturas: Mª Carmen = María Carmen = Maricarmen
const nombreNormal = s => sinAcentos(s).replace(/\bM[ªA]?\s*\.\s*|\bMª\s*/g, "MARIA ").replace(/\bMARI(?=(CARMEN|JOSE|LUZ|ANGELES|SOL|PAZ|CRUZ|NIEVES|ISABEL|TERE|TERESA|PILAR|LOLA|JESUS)\b)/g, "MARIA ").replace(/\bJOSEMA\b/g, "JOSE MARIA").replace(/\bJUANMA\b/g, "JUAN MANUEL");
const palabras = s => nombreNormal(s).replace(/[^A-Z ]/g, " ").split(/\s+/).filter(w => w.length >= 3 && !["DEL", "LOS", "LAS", "SRA", "SR"].includes(w));
const NOMBRES_PILA = new Set(["MARIA", "JOSE", "JUAN", "ANTONIO", "MANUEL", "FRANCISCO", "CARMEN", "ANA", "DOLORES", "PILAR", "ISABEL", "LUIS", "JAVIER", "CARLOS", "MIGUEL", "RAFAEL", "PEDRO", "ANGEL", "JESUS", "DAVID", "PABLO", "ROCIO", "JOSEFA", "ANTONIA", "LAURA", "ELENA", "TERESA", "LUCIA", "CRISTINA", "MERCEDES", "ROSARIO", "CONCEPCION", "FERNANDO", "SERGIO", "ALEJANDRO", "ENRIQUE", "RAMON", "VICENTE", "ALBERTO", "JORGE", "DANIEL", "ANDRES", "VICTOR", "IGNACIO", "ALVARO", "ADRIAN", "DIEGO", "RAUL", "IVAN", "RUBEN", "OSCAR", "MARTA", "SARA", "PAULA", "RAQUEL", "SONIA", "BEATRIZ", "SILVIA", "PATRICIA", "NURIA", "MONICA", "INMACULADA", "ENCARNACION", "ANGELES", "AMPARO", "REYES", "GLORIA", "SOLEDAD", "MACARENA", "ESPERANZA", "BONIFACIO"]);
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
async function webBandeja() {
  const [L0, prox] = await Promise.all([db.cochesPorCitar(), db.cochesEntrega(F.hoy(), F.sumar(F.hoy(), 60))]);
  const L = L0.filter(c => c.tipo !== "taxi" && !esExpo(c) && !sinEnt(c)).sort((a, b) => b.id - a.id);
  const T = await db.tareas(L.filter(c => c.prep_dia).map(c => c.id));
  const lavado = c => c.fin_at ? `<span class="badge b-ok">Lavado ✓ ${F.corta(c.fin_at.slice(0, 10)).slice(0, 5)}</span>` : c.prep_dia ? `<span class="badge ${progreso(c, T).d ? "b-curso" : "b-pend"}">${progreso(c, T).d ? "Preparando" : "Se prepara"} ${F.corta(c.prep_dia).slice(0, 5)}</span>` : `<button class="ghost prepb" data-a="prepararYa" data-id="${c.id}">Preparar ya</button>`;
  const k = campa();
  const bolas = [...new Map(L.concat(prox).filter(c => c.bola_homologar === null && (c.accesorios || []).some(a => /BOLA|ENGANCHE|REMOLQUE/i.test(a))).map(c => [c.id, c])).values()];
  S.cache.band = { L };
  const dups = posiblesDuplicados(L);
  const doc = (p, t) => `<button class="vdoc ok" data-a="doc" data-p="${esc(p)}">Ver ${t}</button>`;
  return `<div class="top"><h1>Citas pendientes</h1><label class="ghost campab">Subir Excel de campa<input type="file" id="fcampa" accept=".xlsx,.xls,.csv" style="display:none"></label></div>${zonaDocs()}
  ${k ? `<div class="note">Campa actualizada el ${F.fechaHoraDe(k.at)} · ${k.vins.length} coches en la lista</div>` : `<div class="note">Sube el Excel de vehículos en campa para saber qué coches están físicamente aquí.</div>`}
  ${dups.map(([a, b]) => `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span><b>¿Es el mismo coche?</b> ${esc(a.cliente)} (OR) y ${esc(b.cliente)} (permiso)</span><span><button class="ghost" data-a="unir" data-id="${a.id}" data-b="${b.id}">Unir en uno</button></span></div>`).join("")}
  ${bolas.map(c => `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span><b>¿Se homologa la bola?</b> ${esc(c.modelo)} · ${esc(c.cliente)}</span><span><button class="ghost" data-a="bola" data-id="${c.id}" data-v="1">Sí</button> <button class="ghost" data-a="bola" data-id="${c.id}" data-v="0">No</button></span></div>`).join("")}
  ${L.length ? `<div class="day"><table><tr><th>Modelo</th><th>Bastidor</th><th>Matrícula</th><th>Nº OR</th><th>Cliente</th><th>Comercial</th><th>Tipo</th><th>OR</th><th>Permiso</th><th>Accesorios</th><th>Lavado</th><th></th></tr>
  ${L.map((c, i) => `<tr class="${i % 2 ? "z" : ""} cita"><td data-l="Modelo">${esc(c.modelo)} ${motorBadge(c)}</td><td data-l="Bastidor"><b>${esc(c.chasis6 || "—")}</b> ${campaBadge(c)}</td><td data-l="Matrícula">${c.matricula ? `<b>${esc(c.matricula)}</b>` : '<span class="koc">—</span>'}</td><td data-l="Nº OR">${esc(c.or_num || "—")}</td><td class="cli" data-l="Cliente"><b>${esc(c.cliente)}</b>${c.renting ? ` <span class="badge" style="background:var(--bluebg);color:var(--blue)">${esc(c.renting)}</span>` : ""}</td><td data-l="Comercial">${esc(COMERCIALES[c.comercial] || c.comercial || "—")}</td><td data-l="Tipo">${tipoTxt(c.tipo)}</td>
  <td data-l="OR">${c.doc_or ? doc(c.doc_or, "OR") : '<span class="koc">Falta</span>'}</td><td data-l="Permiso">${c.doc_permiso ? doc(c.doc_permiso, "permiso") : c.matricula ? `<span class="okc">✓</span> ${esc(c.matricula)}` : (c.renting ? '<span class="badge b-pend">Por correo postal</span>' : '<span class="koc">Falta</span>')}</td><td style="white-space:normal" data-l="Accesorios">${esc((c.accesorios || []).join(", ") || "—")}${c.marcacar ? " · Marcacar" : ""}</td>
  <td data-l="Lavado">${lavado(c)}</td><td><div class="acts2">${lapiz("editarDatos", c.id)}<button class="addb" data-a="citar" data-id="${c.id}">Citar</button><button class="ghost" data-a="borrarCoche" data-id="${c.id}">Borrar</button></div></td></tr>`).join("")}</table></div>` : `<div class="empty"><b>Nada pendiente de cita</b>Todo lo recibido ya está citado</div>`}`;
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
  <div class="two"><button class="btn grey" data-a="cerrar">Cancelar</button><button class="btn redf" data-a="guardarDatos" data-id="${id}">Guardar</button></div>`, true);
}
async function guardarDatos(id) {
  const c = S.cache.band.L.find(x => x.id === id);
  const p = { cliente: $("#dc").value.trim().toUpperCase(), modelo: $("#dm").value.trim(), motor: $("#dmo").value, tipo: $("#dt").value, bastidor: $("#db").value.replace(/\s/g, "").toUpperCase() || null, matricula: $("#dmat").value.replace(/\s/g, "").toUpperCase() || null, or_num: $("#dor").value.trim() || null, comercial: $("#dv").value || null, accesorios: $("#dac").value.split(";").map(x => x.trim()).filter(Boolean), telefono: $("#dtel").value.replace(/\s/g, "") || null, renting: $("#dr").value.trim().toUpperCase() || null };
  if (p.motor !== c.motor || p.modelo !== c.modelo) p.motor_ok = true;
  await intento(async () => { await db.cambiarCoche(id, p); cerrar(); toast("Datos guardados"); render(); });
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
  const o = { tipo: "entrega", manual: true, cliente: $("#mc").value.trim().toUpperCase() || "SIN NOMBRE", modelo: $("#mm").value.trim(), motor: $("#mmo").value, motor_ok: $("#mmo").value !== "normal", bastidor: $("#mb").value.replace(/\s/g, "").toUpperCase() || null, entrega_fecha: f, entrega_hora: $("#mh").value, prep_dia: prepPara(f, same), comercial: $("#mv").value || null, telefono: $("#mt").value.replace(/\s/g, "") || null, notas: $("#notas").value.trim() || null };
  await intento(async () => { await db.crearCoche(o); cerrar(); S.pday = f; S.wview = "plan"; toast("Cita añadida"); render(); });
}

// ----- Preparar un coche que no se entrega (demo, expo, sustitutivo) -----
function sinEntrega() {
  const d0 = F.laborable(S.pday) && S.pday >= F.hoy() ? S.pday : F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy());
  modal(`<h2>Preparar sin entrega</h2><p>Demo, exposición o sustitutivo: los chicos lo preparan con el checklist completo, pero no entra en el planning de entregas ni en Citas pendientes.</p>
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
async function procesarArchivos(lista) {
  const files = [], hechos = [];
  for (const f of lista) {
    try { const buf = await f.lectura; files.push({ name: f.name, arrayBuffer: async () => buf.slice(0) }); }
    catch (e) { console.error(e); hechos.push({ ok: false, nombre: f.name, txt: "No se pudo abrir. Guárdalo en el Escritorio y arrástralo desde allí." }); }
  }
  const estado = (i, txt) => modal(`<h2>Leyendo documentos</h2><div class="cargando"><i></i><div><b>${i + 1} de ${files.length} · ${esc(files[i].name)}</b><br><span>${esc(txt)}</span></div></div>`);
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    estado(i, "Leyendo…");
    let r;
    try { r = await leerPDF(f, t => estado(i, t)); } catch (e) { console.error(e); hechos.push({ ok: false, nombre: f.name, txt: "No se pudo leer: " + e.message }); continue; }
    const txt = r.paginas.join("\n");
    if (/Informe de conformidad/i.test(txt)) { hechos.push(await guardarConformidad(txt, r.buffer, f.name)); continue; }
    let tipo = tipoDocumento(txt);
    if (tipo === "otro") tipo = /permiso|circulaci/i.test(f.name) ? "permiso" : await preguntarTipo(f.name);
    if (!tipo) { hechos.push({ ok: false, nombre: f.name, txt: "Descartado" }); continue; }
    const datos = tipo === "or" ? leerOR(r.paginas) : leerPermiso(txt);
    if (!datos.bastidor) datos.bastidor = buscarBastidor(f.name.replace(/[_\-.]/g, " "));
    const res = await new Promise(ok => revisar(tipo, datos, r, ok));
    if (res) hechos.push({ nombre: f.name, ...res });
  }
  // Resumen: qué se ha guardado solo y qué se ha revisado
  if (hechos.length) modal(`<h2>Documentos procesados</h2>${hechos.map(h => `<div class="resu ${h.ok === false ? "ko" : ""}"><b>${h.ok === false ? "✕" : "✓"} ${esc(h.titulo || h.nombre)}</b><span>${esc(h.txt)}</span></div>`).join("")}
    <button class="btn redf" style="width:100%;margin-top:12px" data-a="cerrar">Vale</button>`);
  else cerrar();
  if (hechos.some(h => h.nuevo) && S.wview === "plan") S.wview = "band";
  render();
}
async function guardarConformidad(txt, buffer, nombre) {
  const vin = (txt.match(/bastidor\s+([A-HJ-NPR-Z0-9]{17})/i) || txt.match(/\b([A-HJ-NPR-Z0-9]{17})\b/) || [])[1], num = (txt.match(/\b(20\d\dTO\d{4,6})\b/) || [])[1] || "";
  const c = vin ? (await db.cochePorChasis(vin.slice(-6))).find(x => !x.bastidor || x.bastidor === vin) : null;
  if (!c) return { ok: false, titulo: "Certificado de conformidad " + num, txt: `No encuentro el coche con bastidor ${vin || "?"}. ¿Está dado de alta?` };
  const path = `coche_${c.id}/homo_conf.pdf`; await db.subirDoc(path, new Blob([buffer], { type: "application/pdf" }));
  if (!c.bola_homologar) await db.cambiarCoche(c.id, { bola_homologar: true });
  await guardarHomo(c.id, { docs: { ...(homo(c.id).docs || {}), conf: path }, conformidad: num });
  return { titulo: "Certificado de conformidad " + num, txt: `Guardado en la homologación de ${c.cliente} (${c.matricula || c.chasis6})` };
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
  const guardar = async (v, ex) => {
    const o = { cliente: v.cliente, modelo: v.modelo, bastidor: v.bastidor || null, motor: v.motor, motor_ok: v.motor_ok, renting: v.renting || null };
    if (tipo === "or") Object.assign(o, { or_num: v.x || null, comercial: v.comercial || null, tipo: v.tipo, accesorios: v.accesorios, marcacar: !!d.marcacar, telefono: v.telefono || null, manual: false });
    else o.matricula = v.x || null;
    if (tipo === "or" && o.tipo === "taxi") o.taxi_or = true;
    if (ex?.cliente && !/SIN CLIENTE/.test(ex.cliente) && (tipo === "permiso" || ex.doc_or)) o.cliente = ex.cliente;   // el nombre que ya tenía (el de la OR) se respeta
    const c = ex ? await db.cambiarCoche(ex.id, o) : await db.crearCoche(o);
    const blob = tipo === "or" ? await soloPagina(r.buffer, d.pagina || 0) : new Blob([r.buffer], { type: "application/pdf" });
    const path = `coche_${c.id}/${tipo === "or" ? "or" : "permiso"}.pdf`;
    await db.subirDoc(path, blob);
    await db.cambiarCoche(c.id, tipo === "or" ? { doc_or: path } : { doc_permiso: path });
    const titulo = `${tipo === "or" ? "OR" : "Permiso"} · ${o.cliente} · ${o.modelo}`;
    const txt = ex ? `Unido a ${ex.cliente}${ex.entrega_fecha ? " (cita " + F.corta(ex.entrega_fecha) + " " + (ex.entrega_hora || "") + "h)" : ""}` : "Nuevo en Citas pendientes";
    const extra = tipo === "or" ? ` · OR ${o.or_num || "?"} · ${o.accesorios.length ? o.accesorios.join(", ") : "sin accesorios"}${o.marcacar ? " · Marcacar" : ""}` : ` · ${o.matricula || ""}`;
    return { titulo, txt: txt + extra, nuevo: !ex };
  };
  // ¿Todo claro? Se guarda sin preguntar
  const primera = dudasDe(sel);
  if (!primera.av.length) {
    try { fin(await guardar(valores(sel), sel?.coche)); } catch (e) { console.error(e); fin({ ok: false, txt: "No se pudo guardar: " + e.message }); }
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
        motor_ok: v.motor_ok || motorElegido !== v.motor || !DUDOSOS.includes($("#rm").value.trim()) };
      if (tipo === "or") Object.assign(nv, { comercial: $("#rv").value, tipo: $("#rt").value, accesorios: $("#ra").value.split(";").map(x => x.trim()).filter(Boolean), telefono: $("#rtel").value.replace(/\s/g, "") });
      try { fin(await guardar(nv, sel?.coche)); } catch (e) { console.error(e); toast("No se pudo guardar: " + e.message); }
    };
  };
  pinta();
}
// Visor de documentos a pantalla completa, con zoom, encima de cualquier ventana
async function abrirVisor(obtenerUrl, titulo, foto) {
  let v = $("#visorx"); if (!v) { v = document.createElement("div"); v.id = "visorx"; document.body.appendChild(v); }
  S._zoom = 1;
  v.innerHTML = `<div class="vx"><div class="visorbar"><b>${esc(titulo)}</b><span><button class="ghost" data-a="zoom" data-z="-1" aria-label="Alejar">−</button><button class="ghost" data-a="zoom" data-z="1" aria-label="Ampliar">+</button><button class="btn redf" data-a="cerrarVisor">Cerrar</button></span></div><div id="visor" class="visor"><p>Cargando…</p></div></div>`;
  v.classList.add("on");
  try {
    const url = await obtenerUrl();
    if (foto) $("#visor").innerHTML = `<img src="${esc(url)}">`; else await pintarPDF(url, $("#visor"));
  } catch (e) { console.error(e); $("#visor").innerHTML = `<p>No se pudo abrir: ${esc(e.message)}</p>`; }
}
const verBuffer = buf => abrirVisor(async () => URL.createObjectURL(new Blob([buf], { type: "application/pdf" })), "Documento que estás subiendo");

// ----- En vivo -----
async function webVivo() {
  const { L, T, PD } = await datosPrep(F.hoy());
  const J = await intento(() => db.jornadas(F.hoy())) || [];
  const al = [];
  L.forEach(c => {
    PD.filter(p => p.coche_id === c.id).forEach(p => al.push(`<div class="item" style="${p.tipo === "def" ? "background:var(--badbg);border-color:#f5c2c8" : "background:var(--yel);border-color:var(--yelline)"}">${p.tipo === "def" ? "Desperfecto" : "Falta"}: <b>${esc(p.texto)}</b><div class="line">${esc(c.modelo)} · ${esc(c.cliente)} · ${esc(P(p.creado_por).nombre)} · ${F.horaDe(p.creado_at)}</div></div>`));
    if (c.fin_at) al.push(`<div class="item ok"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b> terminado<div class="line">${esc(P(c.fin_por).nombre)} · ${F.horaDe(c.fin_at)}</div></div>`);
    if (!c.matricula && !(c.renting && !c.paquete_postal) && c.tipo !== "expo" && !esExpo(c) && !sinEnt(c)) al.push(`<div class="item" style="background:var(--orgbg);border-color:#f6c39e"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b> · falta el permiso</div>`);
  });
  return `<div class="top"><h1>${liveDot(true)}En vivo · ${F.corta(F.hoy())}</h1><span class="note" style="margin:0">${F.lavaderoAbierto() ? "Lavadero trabajando (07–15h)" : "Lavadero cerrado"}</span></div>
  <div class="note">Han empezado: ${J.length ? J.map(j => `<b>${esc(P(j.user_id).nombre)}</b> ${F.horaDe(j.inicio)}`).join(" · ") : "nadie todavía"}</div>
  <div class="grid2"><div><div class="sec">Avisos</div>${al.join("") || '<div class="note">Sin avisos</div>'}</div><div><div class="sec">Coches de hoy pendientes · ${L.filter(c => !c.fin_at).length} de ${L.length}</div>${L.filter(c => !c.fin_at).map(c => tarjeta(c, T, PD)).join("") || '<div class="note">Todos terminados</div>'}</div></div>`;
}

// ----- WhatsApp -----
const movil = t => /^(\+?34)?[67]\d{8}$/.test((t || "").replace(/\s/g, ""));
const EMPRESA = /\b(S\.?L\.?U?|S\.?A\.?|TRANSPORTES|GR[UÚ]AS|AYUNTAMIENTO|JUNTA|ESTACI[OÓ]N|SERVICIO|INGENIER|AGRO|AUTOS|GESTI|RENTING|KINTO|ARVAL|EXPOSICI|DEMO)\b/i;
const nombreDe = c => { const w = (c.cliente || "").trim().split(/\s+/); return EMPRESA.test(c.cliente || "") || w.length < 2 ? "" : cap(w[0]); };
const waTo = (tel, txt) => "https://wa.me/34" + (tel || "").replace(/\D/g, "").replace(/^34(?=\d{9}$)/, "") + "?text=" + encodeURIComponent(txt);
async function pendWA() {
  const man = F.laborableSiguiente(F.hoy());
  const R = (await db.cochesEntrega(man, man)).filter(c => !c.wa_recordatorio);
  const E = (await db.cochesEntrega(F.sumar(F.hoy(), -9), F.sumar(F.hoy(), -2))).filter(c => !c.wa_encuesta && c.telefono);
  return { man, R, E, n: R.length + E.length };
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
async function webWA() {
  const { man, R, E } = await pendWA();
  const todosMan = await db.cochesEntrega(man, man);
  S.cache.wa = { L: [...todosMan, ...E] };
  const tel = c => !c.telefono ? '<span class="badge b-yel">Sin teléfono</span>' : movil(c.telefono) ? esc(c.telefono) : `<span class="koc">${esc(c.telefono)}</span> <span class="badge b-yel">Fijo</span>`;
  const fila = (c, k, tipo) => `<tr class="${k % 2 ? "z" : ""}"><td><b>${tipo === "rec" ? esc(c.entrega_hora) + "h" : F.corta(c.entrega_fecha)}</b></td><td class="cli">${esc(c.cliente)}</td><td>${esc(c.modelo)}</td><td>${tel(c)}</td><td style="text-align:right">${(tipo === "rec" ? c.wa_recordatorio : c.wa_encuesta) ? `<span class="badge b-ok">Enviado</span>` : `<button class="wa" data-a="wa" data-t="${tipo}" data-id="${c.id}">${movil(c.telefono) ? "Enviar" : "Añadir móvil"}</button>`}</td></tr>`;
  return `<div class="top"><h1>WhatsApp de hoy</h1></div>
  <div class="sec">1 · Recordar la cita · entregas del ${F.diaSemana(man).toLowerCase()} ${F.corta(man)} · ${R.length} por enviar</div>
  <div class="day"><table>${todosMan.sort((a, b) => HORAS.indexOf(a.entrega_hora) - HORAS.indexOf(b.entrega_hora)).map((c, k) => fila(c, k, "rec")).join("") || "<tr><td>Sin entregas ese día</td></tr>"}</table></div>
  <div class="sec">2 · Pedir la encuesta · entregados hace 2 días o más · ${E.length} por enviar</div>
  <div class="day"><table>${E.map((c, k) => fila(c, k, "enc")).join("") || "<tr><td>Nada pendiente</td></tr>"}</table></div>
  <div class="note">Después de enviar la encuesta, el teléfono del cliente se borra automáticamente.</div>`;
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
  $("#wl").onclick = () => setTimeout(async () => { await intento(() => db.cambiarCoche(id, tipo === "rec" ? { wa_recordatorio: new Date().toISOString() } : { wa_encuesta: new Date().toISOString(), telefono: null })); cerrar(); render(); }, 400);
}
async function copiarImg(m) { try { const b = await (await fetch(S.ajustes.imgs[m])).blob(); await navigator.clipboard.write([new ClipboardItem({ "image/png": b })]); toast("Copiada. En el chat pulsa Ctrl+V"); } catch (e) { toast("No se pudo copiar: arrástrala al chat"); } }

// ----- Taxis -----
const necesitaToma = c => !/corolla sedan|bz4x/i.test(c.modelo || "");
const taxiOk = c => c.taxi_cierre && c.taxi_or && c.taxi_docu && (!necesitaToma(c) || c.taxi_toma);
async function webTaxis() {
  const L = (await db.cochesTaxi()).filter(c => !c.entregado).sort((a, b) => (taxiOk(a) - taxiOk(b)) || (a.prep_dia || "").localeCompare(b.prep_dia || ""));
  const T = await db.tareas(L.map(c => c.id)); S.cache.taxi = { L };
  const chk = (c, k, lab) => c[k] ? '<span class="okc">✓</span>' : `<button class="ghost" data-a="taxiChk" data-id="${c.id}" data-k="${k}">${lab}</button>`;
  const nt = L.filter(c => necesitaToma(c) && !c.taxi_toma).length;
  return `<div class="top"><h1>Taxis</h1><button class="addb" data-a="taxiNuevo">+ Nuevo taxi (cierre económico)</button></div>
  ${nt ? `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span><b>Recordatorio:</b> pedir la toma taquimétrica de ${nt} taxi${nt > 1 ? "s" : ""}.</span></div>` : ""}
  <div class="day"><table><tr><th>Modelo</th><th>Cliente</th><th>Bastidor</th><th>Cierre</th><th>OR</th><th>Docu</th><th>Toma taquimétrica</th><th>Lavadero</th><th>Entrega</th></tr>
  ${L.map((c, k) => `<tr class="${k % 2 ? "z" : ""}${taxiOk(c) ? " tok" : ""}"><td><b>${esc(c.modelo)}</b></td><td class="cli">${esc(c.cliente)}</td><td>${esc(c.chasis6 || "—")}</td><td>${chk(c, "taxi_cierre", "Marcar")}</td><td>${chk(c, "taxi_or", "Marcar")}</td><td>${chk(c, "taxi_docu", "Marcar")}</td>
  <td>${!necesitaToma(c) ? '<span style="color:#b0b0b6">No aplica</span>' : c.taxi_toma ? `<span class="okc">✓</span> <small style="color:var(--mut)">pedida ${F.corta(c.taxi_toma)}</small>` : `<button class="ghost warnb" data-a="taxiToma" data-id="${c.id}">Pedir toma</button>`}</td>
  <td>${c.fin_at ? '<span class="badge b-ok">Terminado</span>' : progreso(c, T).d ? '<span class="badge b-curso">En curso</span>' : `<span class="badge b-pend">${c.prep_dia ? F.corta(c.prep_dia) : "Sin día"}</span>`}</td>
  <td>${c.entrega_fecha ? `<span class="badge b-curso">Yo · ${cuando(c)}</span>` : `<button class="ghost" data-a="taxiYo" data-id="${c.id}">La entrego yo</button>`} <button class="ghost" data-a="taxiFin" data-id="${c.id}" title="Quitar de la lista">✓ Entregado</button></td></tr>`).join("") || '<tr><td colspan="11">No hay taxis en curso</td></tr>'}</table></div>`;
}
function taxiNuevo() {
  modal(`<h2>Nuevo taxi</h2><p>Datos del cierre económico</p>
  <div class="two"><div style="flex:1"><label>Apellidos</label><input id="ta"></div><div style="flex:1"><label>Nombre</label><input id="tn"></div></div>
  <div class="two"><div style="flex:1"><label>Modelo</label>${modeloIn("tm", "Corolla Sedan")}</div><div style="flex:1"><label>Bastidor</label><input id="tb"></div></div>
  <label>Día de preparación</label>${diaSel("td", F.laborableSiguiente(F.hoy()))}${btns("Añadir", "guardarTaxi")}`);
}
async function guardarTaxi() {
  const o = { tipo: "taxi", comercial: "MALAVER", cliente: ($("#ta").value + " " + $("#tn").value).trim().toUpperCase(), modelo: $("#tm").value.trim(), bastidor: $("#tb").value.trim().toUpperCase() || null, prep_dia: $("#td").value, taxi_cierre: true };
  await intento(async () => { const prev = o.bastidor ? (await db.cochePorChasis(o.bastidor.slice(-6)))[0] : null; if (prev) await db.cambiarCoche(prev.id, o); else await db.crearCoche(o); cerrar(); toast("Taxi añadido a la preparación"); render(); });
}
function taxiYo(id) {
  modal(`<h2>La entrego yo</h2><p>Se añade también a tu planning de entregas.</p><div class="two"><div style="flex:1.4"><label>Día</label>${diaSel("yd", F.laborableSiguiente(F.hoy()))}</div><div style="flex:1"><label>Hora</label>${horaSel("yh", "10:00")}</div></div>${btns("Guardar", "guardarTaxiYo")}`); S._tid = id;
}

// ----- Homologaciones de bola de remolque -----
// Flujo: permiso + ficha técnica → PC FT.pdf → certificado de taller → solicitud → conformidad → imprimir todo
const DOCS_HOMO = [["ft", "Ficha técnica"], ["cert", "Cert. taller firmado"], ["conf", "Cert. conformidad"]];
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
async function datosPermiso(c) {          // tipo, variante y contraseña, si el permiso los trae en texto
  if (!c.doc_permiso) return {};
  try { const b = await bytesDoc(c.doc_permiso), r = await leerPDF({ name: "permiso.pdf", arrayBuffer: async () => b.buffer.slice(0) }, () => {}), t = r.paginas.join("\n");
    const g = re => ((t.match(re) || [])[1] || "").trim();
    return { contrasena: g(/\b([eE]\d{1,2}\*\d{4}\/\d+\*\d+\*\d+)/), variante: g(/Variante:?\s*([A-Z0-9()]+)/i), tipo: g(/\bTipo:?\s*([A-Z0-9]+\([A-Z,]+\))/) };
  } catch (e) { return {}; }
}
async function generarCert(id) {
  const c = await db.coche(id), v = vehiculoHomo(c), b = elegirBola(c);
  toast("Leyendo el permiso…"); const p = await datosPermiso(c);
  const ini = { tipo: p.tipo || v.tipo, variante: p.variante || v.variante, contrasena: p.contrasena || v.contrasena, denominacion: v.denominacion, matricula: c.matricula || "", bastidor: c.bastidor || "" };
  const varios = BOLAS.filter(x => x.modelo.test(c.modelo || "")).length > 1;
  modal(`<h2>Certificado de taller</h2><p>${esc(c.modelo)} · ${esc(c.cliente)}. Revisa los datos y genera el PDF para imprimir, sellar y firmar.</p>
  ${!p.contrasena ? `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span>Tipo, variante y contraseña vienen del catálogo del modelo. Compruébalos con la ficha técnica (en Land Cruiser la contraseña puede acabar en *02 o *03).</span></div>` : ""}
  ${varios && !homo(id).bola ? `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span>Este modelo tiene varias bolas. He elegido <b>${esc(b ? b.clase : "—")}</b> por lo que dice la OR; cámbiala si no es esa.</span></div>` : ""}
  <label>Bola montada</label><select id="cb">${BOLAS.map(x => `<option value="${x.ref}" ${b && x.ref === b.ref ? "selected" : ""}>${x.ref} · ${esc(x.clase)} · ${esc(x.modelo.source.replace(/[\\/|?^$]|i$/g, " ").replace(/\s+/g, " ").trim())}</option>`).join("")}</select>
  <div class="two"><div style="flex:1"><label>Tipo</label><input id="ct" value="${esc(ini.tipo)}"></div><div style="flex:1"><label>Variante</label><input id="cv" value="${esc(ini.variante)}"></div></div>
  <div class="two"><div style="flex:1.3"><label>Contraseña de homologación</label><input id="cc" value="${esc(ini.contrasena)}"></div><div style="flex:1"><label>Denominación comercial</label><input id="cdn" value="${esc(ini.denominacion)}"></div></div>
  <div class="two"><div style="flex:1"><label>Matrícula</label><input id="cm" value="${esc(ini.matricula)}"></div><div style="flex:1.3"><label>Bastidor</label><input id="cbs" value="${esc(ini.bastidor)}"></div></div>
  <label>Fecha del certificado</label><input type="date" id="cf" value="${F.hoyReal()}">
  ${btns("Generar PDF", "guardarCert")}`, true);
  S._certId = id;
}
async function pdfCert(d, bola) {
  const { PDFDocument, StandardFonts, rgb } = await pdfLib(), doc = await PDFDocument.create(), pag = doc.addPage([595, 842]);
  const f = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold);
  const X = 70, W = 595 - 140; let y = 770;
  const linea = (t, o = {}) => { const fo = o.b ? fb : f, sz = o.s || 10.5; const pal = t.split(" "); let l = "";
    const pinta = txt => { const w = fo.widthOfTextAtSize(txt, sz); pag.drawText(txt, { x: o.c ? (595 - w) / 2 : X + (o.i || 0), y, size: sz, font: fo, color: rgb(0, 0, 0) }); y -= sz * 1.45; };
    pal.forEach(p => { const prueba = l ? l + " " + p : p; if (fo.widthOfTextAtSize(prueba, sz) > W - (o.i || 0)) { pinta(l); l = p; } else l = prueba; }); if (l) pinta(l); };
  CERT_TALLER.cabecera.forEach(t => linea(t, { b: true, c: true, s: 12 })); y -= 22;
  linea(CERT_TALLER.intro); y -= 10; linea("CERTIFICA", { b: true, c: true, s: 12 }); y -= 8;
  linea(CERT_TALLER.certifica.replace(/\{(\w+)\}/g, (_, k) => d[k] || "")); y -= 4;
  CERT_TALLER.puntos.forEach(t => linea("-  " + t, { i: 18 })); y -= 10;
  linea("OBSERVACIONES: (2)", { b: true }); y -= 4; linea(bola.texto); y -= 6; linea(bola.nota); y -= 10;
  linea(CERT_TALLER.garantia); y -= 18;
  linea(`Camas a ${fechaLarga(d.fecha)}`); y -= 80;
  CERT_TALLER.firma.forEach(t => linea(t));
  return await doc.save();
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
const nombreHomo = (c, sufijo) => `${(c.matricula || c.chasis6 || "SIN-MATRICULA").toUpperCase()} ${sufijo}.pdf`;
async function webHomo() {
  const L = (await db.cochesBola()).sort((a, b) => (a.entrega_fecha || "9").localeCompare(b.entrega_fecha || "9"));
  const estado = c => { const h = homo(c.id), d = h.docs || {};
    if (h.itv) return ["ITV pasada", "b-ok"]; if (d.conf) return ["Listo para ITV", "b-ok"]; if (h.solicitado) return ["Solicitado " + F.corta(h.solicitado).slice(0, 5), "b-curso"];
    if (c.doc_permiso && d.ft && d.cert) return ["Listo para solicitar", "b-curso"]; if (h.generado) return ["Falta firmar y subir cert.", "b-yel"]; if (c.doc_permiso && d.ft) return ["Falta cert. taller", "b-yel"];
    return ["Esperando permiso y ficha", "b-pend"]; };
  const slot = (c, k, t) => { const p = (homo(c.id).docs || {})[k];
    return `<div class="hslot ${p ? "ok" : ""}"><span>${t}</span>${p ? `<button class="vdoc ok" data-a="doc" data-p="${esc(p)}">Ver</button>` : ""}<label class="ghost">${p ? "Cambiar" : "Subir"}<input type="file" class="fhomo" data-id="${c.id}" data-k="${k}" accept="application/pdf,image/*" style="display:none"></label></div>`; };
  return `<div class="top"><h1>Homologaciones</h1></div>
  ${L.length ? L.map(c => { const h = homo(c.id), d = h.docs || {}, [e, cls] = estado(c); return `<div class="item homo"><div class="h"><div><div class="title" style="font-size:15px">${esc(c.modelo)} · ${esc(c.cliente)}</div>
    <div class="line">Matrícula <b>${esc(c.matricula || "—")}</b> · Bastidor <b>${esc(c.bastidor || "—")}</b>${c.entrega_fecha ? " · Entrega " + cuando(c) : ""}</div>
    <div class="line">${esc((c.accesorios || []).filter(a => /BOLA|ENGANCHE|REMOLQUE|PORTABIC/i.test(a)).join(", "))}</div>
    ${(() => { const bo = elegirBola(c); return bo ? `<div class="line">Bola: <b>${bo.ref}</b> · ${esc(bo.clase)} · Manual <b>${bo.aim}</b> <button class="ghost mini2" data-a="homoManual" data-ref="${bo.ref}">${(S.ajustes.manuales || {})[bo.ref] ? "Descargar manual" : "Manual sin subir"}</button></div>` : `<div class="line koc">Modelo sin bola en el catálogo</div>`; })()}</div>
    <div style="text-align:right"><span class="badge ${cls}">${e}</span></div></div>
    <div class="hslots"><div class="hslot ${c.doc_permiso ? "ok" : ""}"><span>Permiso</span>${c.doc_permiso ? `<button class="vdoc ok" data-a="doc" data-p="${esc(c.doc_permiso)}">Ver</button>` : '<small>llega con las OR y permisos</small>'}</div>${DOCS_HOMO.map(([k, t]) => slot(c, k, t)).join("")}</div>
    <div class="hacc">
      <button class="addb" data-a="homoPCFT" data-id="${c.id}" ${c.doc_permiso && d.ft ? "" : "disabled"}>Descargar ${esc(nombreHomo(c, "PC FT"))}</button>
      <button class="addb" data-a="homoGenerar" data-id="${c.id}">${h.generado ? "Volver a generar" : "Generar"} certificado de taller</button>
      <button class="addb" data-a="homoCert" data-id="${c.id}" ${d.cert ? "" : "disabled"} title="${d.cert ? "" : "Sube primero el certificado firmado y sellado"}">Descargar ${esc(nombreHomo(c, "CERT TALLER"))}</button>
      <button class="ghost" data-a="homoMarca" data-id="${c.id}" data-k="solicitado">${h.solicitado ? "✓ Solicitado " + F.corta(h.solicitado).slice(0, 5) : "Marcar solicitado"}</button>
      <button class="ghost prin" data-a="homoImprimir" data-id="${c.id}" ${c.doc_permiso || Object.keys(d).length ? "" : "disabled"}>Imprimir todo</button>
      <button class="ghost" data-a="homoMarca" data-id="${c.id}" data-k="itv">${h.itv ? "✓ ITV pasada" : "ITV pasada"}</button>
      <button class="ghost" data-a="homoQuitar" data-id="${c.id}">Quitar</button>
    </div></div>`; }).join("") : `<div class="empty"><b>No hay homologaciones pendientes</b>Cuando contestes «Sí» a «¿Se homologa la bola?», el coche aparecerá aquí</div>`}`;
}

// ----- Historial (web) -----
async function webHist() {
  const d = S.hday || F.hoy();
  const L = (await db.cochesPrepDia(d)).sort(orden), T = await db.tareas(L.map(c => c.id));
  return `<div class="top"><h1>Historial</h1><input type="date" id="hpick" value="${d}" style="width:auto;margin:0"></div>
  <div class="sec">Preparación del ${F.diaSemana(d)} ${F.corta(d)} · ${L.length} coches</div>
  <div style="max-width:760px">${L.map(c => `<div class="item ${c.fin_at ? "ok" : ""}"><div class="h"><div><div class="title" style="font-size:15px">${esc(c.modelo)} · ${esc(c.cliente)}</div><div class="line">${c.entrega_fecha ? "Entrega " + cuando(c) : ""} ${c.or_num ? "· OR " + esc(c.or_num) : ""}</div></div>
  <div style="text-align:right">${c.fin_at ? `<span class="badge b-ok">Terminado</span><div class="line" style="justify-content:flex-end">${av(c.fin_por)} ${F.horaDe(c.fin_at)}</div>` : `<span class="badge b-org">Sin terminar</span><div class="line">${progreso(c, T).d}/${progreso(c, T).t} tareas</div>`}
  <div class="acts2" style="justify-content:flex-end;margin-top:6px"><button class="ghost" data-a="abrir" data-id="${c.id}">Ver ficha</button>${c.doc_or ? `<button class="ghost" data-a="doc" data-p="${esc(c.doc_or)}">OR</button>` : ""}${c.doc_permiso ? `<button class="ghost" data-a="doc" data-p="${esc(c.doc_permiso)}">Permiso</button>` : ""}</div></div></div></div>`).join("") || '<div class="note">Ese día no hubo preparación</div>'}</div>`;
}

// ----- Ajustes -----
async function webAjustes() {
  const a = S.ajustes, ms = MODELOS;
  return `<div class="top"><h1>Ajustes</h1></div><div class="grid2"><div>
  <div class="sec">Recordatorio de cita</div><div class="item"><label>Texto</label><textarea id="ajr" style="min-height:200px">${esc(a.txt_rec || TXT_RECORDATORIO)}</textarea>
  <label>Enlace del vídeo de la app</label><input id="ajv" value="${esc(a.video || "")}" placeholder="https://…"><button class="mini dark" data-a="guardarAj">Guardar</button></div>
  <div class="sec">Encuesta</div><div class="item"><textarea id="aje" style="min-height:160px">${esc(a.txt_enc || TXT_ENCUESTA)}</textarea><button class="mini dark" data-a="guardarAj">Guardar</button></div></div>
  <div><div class="sec">Guía e infografía por modelo</div><div class="item">${ms.map(m => `<label>${m}</label><div class="two"><input class="ajg" data-m="${m}" value="${esc((a.guias || {})[m] || "")}" placeholder="Enlace https://…"><label class="ghost" style="flex:none">${(a.imgs || {})[m] ? "Cambiar imagen" : "Subir imagen"}<input type="file" accept="image/*" data-m="${m}" class="ajimg" style="display:none"></label></div>`).join("")}<button class="mini dark" data-a="guardarAj">Guardar</button></div>
  <div class="sec">Manuales de bolas (se suben una vez)</div><div class="item">${BOLAS.map(b => `<div class="manrow"><span><b>${b.ref}</b> · ${esc(b.clase)} · ${b.aim}</span>${(a.manuales || {})[b.ref] ? '<span class="okc">✓ Subido</span>' : ""}<label class="ghost">${(a.manuales || {})[b.ref] ? "Cambiar" : "Subir"}<input type="file" class="fmanual" data-ref="${b.ref}" accept="application/pdf" style="display:none"></label></div>`).join("")}</div>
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
    $("#qr").innerHTML = R.map(c => `<button class="res" data-a="abrir" data-id="${c.id}"><small>${c.entrega_fecha ? "ENTREGA " + cuando(c) : c.prep_dia ? "PREPARACIÓN " + F.corta(c.prep_dia) : "POR CITAR"}</small><b>${esc(c.modelo)} · ${esc(c.cliente)}</b><span>${esc(c.matricula || "sin matrícula")} · OR ${esc(c.or_num || "—")} · chasis ${esc(c.chasis6 || "—")}</span></button>`).join("") || "<p>Sin resultados</p>";
  }, 300); };
}

// ---------------- Acciones (un solo manejador de clics) ----------------
const A = {
  cerrar, elegir: e => pedirClave(+e.dataset.i),
  pin: async e => { const k = e.dataset.k; if (k === "⌫") S._pin = S._pin.slice(0, -1); else if (S._pin.length < 4) S._pin += k; $("#pinv").textContent = "●".repeat(S._pin.length) + "·".repeat(4 - S._pin.length); if (S._pin.length === 4) { $("#pinv").textContent = "Entrando…"; await login(S._u, pinAPass(S._pin)); } },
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
  volver: () => { S.cur = null; if (esAdmin() && S._desdeWeb) S.mode = "w"; render(); },
  tarea: e => tocarTarea(e.dataset.t), opt: e => opcionTarea(e.dataset.t, e.dataset.o),
  terminar: async () => { await intento(() => db.terminar(S.cur)); toast("¡Coche terminado!"); renderFicha(); },
  desperfecto: pedirDesperfecto, guardarDesperfecto,
  doc: e => verDoc(e.dataset.p), foto: e => verDoc(e.dataset.p, true),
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
  prepararYa: e => { const id = +e.dataset.id, d0 = F.laborable(F.hoy()) ? F.hoy() : F.laborableSiguiente(F.hoy());
    modal(`<h2>Mandar a preparar</h2><p>Los chicos lo lavan y preparan, pero sigue pendiente de cita. Cuando lo cites, saldrá como SOLO REPASAR.</p><label>Día de preparación</label>${diaSel("pyd", d0)}${btns("Mandar a preparar", "guardarPrepararYa")}`); S._pyid = id; },
  guardarPrepararYa: async () => { const d = $("#pyd").value; await intento(async () => { await db.cambiarCoche(S._pyid, { prep_dia: d }); cerrar(); toast(`Mandado a preparar el ${F.diaSemana(d).toLowerCase()} ${F.corta(d)}`); render(); }); },
  borrarCoche: async e => { if (!confirmar("¿BORRAR este coche por completo? Desaparece de todas partes con sus tareas. Si solo quieres quitar la cita, usa el lápiz → Quitar del planning.")) return; await intento(() => db.borrarCoche(+e.dataset.id)); cerrar(); render(); },
  manual: entregaManual, guardarManual, sinEntrega, guardarSinEntrega, citar: e => citar(+e.dataset.id), guardarCitar,
  editarDatos: e => editarDatos(+e.dataset.id), guardarDatos: e => guardarDatos(+e.dataset.id), unir: e => unir(+e.dataset.id, +e.dataset.b),
  instalar: async () => { if (!S._instalar) return; S._instalar.prompt(); await S._instalar.userChoice; S._instalar = null; render(); },
  bola: async e => { const si = e.dataset.v === "1"; await intento(() => db.cambiarCoche(+e.dataset.id, { bola_homologar: si })); toast(si ? "Añadido a Homologaciones" : "Sin homologación"); render(); },
  homoGenerar: e => intento(() => generarCert(+e.dataset.id), "Certificado"),
  guardarCert: async () => { const id = S._certId, bola = BOLAS.find(b => b.ref === $("#cb").value);
    const d = { tipo: $("#ct").value.trim(), variante: $("#cv").value.trim(), contrasena: $("#cc").value.trim(), denominacion: $("#cdn").value.trim(), matricula: $("#cm").value.replace(/\s/g, "").toUpperCase(), bastidor: $("#cbs").value.replace(/\s/g, "").toUpperCase(), fecha: $("#cf").value || F.hoyReal() };
    if (!d.matricula || !d.bastidor || !d.contrasena) return toast("Faltan matrícula, bastidor o contraseña");
    await intento(async () => { descargar(await pdfCert(d, bola), `${d.matricula} CERT TALLER.pdf`); await guardarHomo(id, { bola: bola.ref, generado: F.hoy() }); cerrar(); toast("Imprímelo, séllalo, fírmalo y sube el escaneado en «Cert. taller firmado»"); render(); }, "Certificado"); },
  homoManual: async e => { const ref = e.dataset.ref, p = (S.ajustes.manuales || {})[ref]; if (!p) return toast("Ese manual aún no está subido en Ajustes");
    await intento(async () => { const b = BOLAS.find(x => x.ref === ref); descargar(await bytesDoc(p), `Manual ${ref} ${b ? b.aim : ""}.pdf`); }, "Manual"); },
  homoPCFT: async e => { const id = +e.dataset.id, c = await db.coche(id), d = homo(id).docs || {};
    await intento(async () => { toast("Uniendo permiso y ficha técnica…"); descargar(await unirPDFs([await bytesDoc(c.doc_permiso), await bytesDoc(d.ft)]), nombreHomo(c, "PC FT")); }, "PC FT"); },
  homoCert: async e => { const id = +e.dataset.id, c = await db.coche(id), d = homo(id).docs || {};
    await intento(async () => descargar(await bytesDoc(d.cert), nombreHomo(c, "CERT TALLER")), "Certificado"); },
  homoImprimir: async e => { const id = +e.dataset.id, c = await db.coche(id), d = homo(id).docs || {};
    await intento(async () => { toast("Preparando todo para imprimir…");
      const bo = elegirBola(c), man = bo ? (S.ajustes.manuales || {})[bo.ref] : null;
      const partes = [c.doc_permiso, d.ft, d.cert, man, d.conf].filter(Boolean);   // PC + FT, cert. taller, manual, conformidad
      const w = window.open("", "_blank"); const u = URL.createObjectURL(new Blob([await unirPDFs(await Promise.all(partes.map(bytesDoc)))], { type: "application/pdf" }));
      if (w) w.location = u; else descargar(await (await fetch(u)).arrayBuffer(), nombreHomo(c, "HOMOLOGACION COMPLETA")); }, "Imprimir"); },
  homoMarca: async e => { const id = +e.dataset.id, k = e.dataset.k; await intento(async () => { await guardarHomo(id, { [k]: homo(id)[k] ? null : F.hoy() }); render(); }); },
  homoPaso: async e => { const id = e.dataset.id, k = e.dataset.k, m = JSON.parse(JSON.stringify(S.ajustes.homolog || {})); m[id] = m[id] || {}; m[id][k] = m[id][k] ? null : F.hoy();
    await intento(async () => { await db.guardarAjuste("homolog", m); S.ajustes.homolog = m; render(); }); },
  homoQuitar: async e => { if (!confirmar("¿Quitar de Homologaciones?")) return; await intento(async () => { await db.cambiarCoche(+e.dataset.id, { bola_homologar: false }); render(); }); },
  wa: e => abrirWA(+e.dataset.id, e.dataset.t), copiarImg: e => copiarImg(e.dataset.m),
  guardarTel: async () => { const v = $("#nt").value.replace(/\s/g, ""); if (!movil(v)) return toast("Debe ser un móvil (6 o 7)"); await intento(() => db.cambiarCoche(S._wid, { telefono: v })); cerrar(); await render(); },
  taxiNuevo, guardarTaxi, taxiYo: e => taxiYo(+e.dataset.id),
  guardarTaxiYo: async () => { await intento(() => db.cambiarCoche(S._tid, { entrega_fecha: $("#yd").value, entrega_hora: $("#yh").value })); cerrar(); render(); },
  taxiChk: async e => { await intento(() => db.cambiarCoche(+e.dataset.id, { [e.dataset.k]: true })); render(); },
  taxiToma: async e => { await intento(() => db.cambiarCoche(+e.dataset.id, { taxi_toma: F.hoy() })); toast("Toma marcada como pedida"); render(); },
  taxiFin: async e => { if (!confirmar("¿Marcar este taxi como entregado? Desaparece de la lista.")) return; await intento(() => db.cambiarCoche(+e.dataset.id, { entregado: true })); render(); },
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
  cerrarVisor: () => $("#visorx").classList.remove("on"),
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
  const fs = [...(e.clipboardData?.files || [])].filter(f => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
  if (!fs.length) return toast("No he recibido ningún PDF al pegar");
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
  const ok = fs.map((f, i) => /\.pdf$/i.test(f.name) || f.type === "application/pdf" ? i : -1).filter(i => i >= 0);
  if (!ok.length) return toast(fs.length ? "Solo se aceptan PDF" : "No ha llegado ningún archivo. Prueba a arrastrar el adjunto otra vez.");
  procesarArchivos(leerYa(ok.map(i => fs[i]), ok.map(i => ents[i])));
});
document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => { S.view = b.dataset.v; S.cur = null; render(); scrollTo(0, 0); });
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") cerrar(); });

// Atrás: gesto del móvil (Android) y deslizar desde el borde izquierdo (iPhone)
function hayAtras() { return $("#visorx")?.classList.contains("on") || $("#modal").classList.contains("on") || S.cur || (S.mode === "w" && S.wview !== MENU().arriba[0][0]) || (S.mode === "m" && S.view !== "prep"); }
function atras() {
  if ($("#visorx")?.classList.contains("on")) return $("#visorx").classList.remove("on");
  if ($("#modal").classList.contains("on")) return cerrar();
  if (S.cur) { S.cur = null; if (esAdmin() && S._desdeWeb) S.mode = "w"; return render(); }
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
