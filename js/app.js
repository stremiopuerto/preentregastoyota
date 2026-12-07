import * as db from "./db.js";
import { USUARIOS, pinAPass, COMERCIALES, MODELOS, SLOTS, HORAS, SEGUROS, RENTING, CHECKLIST, REPASO, TXT_RECORDATORIO, TXT_ENCUESTA } from "./config.js";
import * as F from "./fechas.js";
import { leerPDF, soloPagina, pintarPDF, tipoDocumento, leerOR, leerPermiso } from "./lector.js";

const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = s => (s || "").toLowerCase().replace(/(^|\s)\S/g, x => x.toUpperCase());

// ---------------- Estado ----------------
const S = { perfil: null, gente: {}, mode: "login", view: "prep", wview: "plan", cur: null, day: F.hoy(), pday: F.hoy(), pview: "dia", ajustes: {}, cache: {} };
window.S = S;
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
const notas = c => (c.notas || "").split(",").map(x => x.trim()).filter(Boolean);
const placasOficina = c => !!c.renting && RENTING.test(c.renting);
function tareasDe(c) {
  if (c.repaso_de) return [{ b: "Repaso", items: [...REPASO.map((t, i) => ({ id: "r" + i, t })), ...(cargar100(c) ? [{ id: "carga", t: "Cargado al 100 %", x: c.motor === "electrico" ? "ELÉCTRICO" : "ENCHUFABLE" }] : [])] }];
  return CHECKLIST.map((blk, bi) => {
    const items = [];
    blk.items.forEach((t, i) => {
      if (t === "Pegatina de combustible" && c.motor === "electrico") return;
      const it = { id: "b" + bi + "-" + i, t }; if (t.startsWith("Tapones")) it.opt = "no_trae";
      items.push(it);
      if (bi === 0 && i === 0 && isLC(c)) items.push({ id: "lc", t: "Rueda de repuesto Land Cruiser", x: "LC" });
    });
    if (bi === 2) {
      if (cargar100(c)) items.splice(2, 0, { id: "carga", t: "Cargado al 100 %", x: c.motor === "electrico" ? "ELÉCTRICO" : "ENCHUFABLE" });
      (c.accesorios || []).forEach((a, k) => items.push({ id: "acc" + k, t: a, x: "ACCESORIO", opt: "falta", acc: a }));
      if (c.marcacar) items.push({ id: "mc", t: "Marcacar", x: "OR" });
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
const cuando = c => c.entrega_fecha ? `${F.corta(c.entrega_fecha)} · ${c.entrega_hora || ""}h` : (c.tipo === "taxi" ? "Taxi" : "Sin cita");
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
const claves = c => [...(c.accesorios || []).map(a => "Accesorio: " + a), ...(cargar100(c) ? ["Cargar al 100 %"] : []), ...(c.marcacar ? ["Marcacar"] : []), ...(isLC(c) ? ["Rueda de repuesto"] : [])];
const matHTML = c => !c.matricula ? `<span class="mat none">${placasOficina(c) && !c.paquete_postal ? "Esperando paquete" : "Sin matrícula"}</span>` : `<span class="mat ${placasOficina(c) ? "blue" : ""}">${esc(c.matricula)}</span>`;
function tarjeta(c, T, PD) {
  const s = progreso(c, T), [e, cls] = estado(c, T, PD), fin = c.fin_at && e === "Terminado", fl = faltan(c, T);
  return `<div class="card ${fin ? "fin" : ""}" data-a="abrir" data-id="${c.id}">${etiquetas(c)}
   <div class="row1"><div class="title">${esc(c.modelo)} · ${esc(c.cliente)}</div><span class="badge ${cls}">${e}</span></div>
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
const hdr = (t, back) => `<header>${back ? `<button class="back" data-a="${back}">‹</button>` : ""}<h1 style="flex:1">${esc(t)}</h1><div class="hdr"><button class="sbtn" data-a="buscar" aria-label="Buscar">${ICO_LUPA}</button><button class="me" data-a="salir"><span class="av">${esc(S.perfil.iniciales)}</span>${esc(S.perfil.nombre.split(" ")[0])}</button></div></header>`;

// ---------------- Login ----------------
function renderLogin() {
  $("#root").innerHTML = `<div class="welcome"><div class="brand">PREENTREGAS<small>Hispaljarafe · Camas · versión ${window.VERSION || "?"}</small></div>
  <h1>Cada entrega es nuestra carta de presentación</h1>
  <p>El cliente solo ve el coche que le damos. Que salga perfecto depende de todos: detalle a detalle, en equipo.</p>
  <div class="who">${USUARIOS.map((u, i) => `<button data-a="elegir" data-i="${i}"><span class="av">${u.ini}</span><b>${esc(u.nombre)}</b><span>${u.d}</span></button>`).join("")}</div></div>`;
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
  (await db.perfiles()).forEach(p => S.gente[p.id] = p);
  if (puedeMarcar()) intento(db.apuntarJornada);
  S.ajustes = await intento(db.ajustes) || {};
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
  const dias = [F.hoy(), F.laborableSiguiente(F.hoy())];
  const { L, T, PD } = await datosPrep(S.day);
  S.cache.prep = { L, T, PD };
  const k = e => L.filter(c => estado(c, T, PD)[0] === e).length;
  $("#root").innerHTML = `<div class="app">${hdr("Preparación", esAdmin() ? "web" : "")}
  <div class="days">${dias.map(d => `<button class="${d === S.day ? "on" : ""}" data-a="dia" data-d="${d}">${d === F.hoy() ? "Hoy " : F.diaSemana(d).slice(0, 3) + " "}${F.corta(d)}</button>`).join("")}</div>
  <button class="sbar" data-a="buscar">${ICO_LUPA.replace("#1d1d1f", "#6e6e73")}<span>Buscar coche, cliente, matrícula, OR…</span></button>
  <div class="stats"><div class="st"><b>${L.length}</b><span>TOTAL</span></div><div class="st"><b style="color:#55555a">${k("Sin empezar")}</b><span>SIN EMPEZAR</span></div><div class="st"><b style="color:var(--blue)">${k("En curso")}</b><span>EN CURSO</span></div><div class="st"><b style="color:var(--ok)">${k("Terminado")}</b><span>TERMINADOS</span></div><div class="st"><b style="color:var(--bad)">${k("Desperfecto")}</b><span>DESPERF.</span></div></div>
  <div class="wrap">${L.map(c => tarjeta(c, T, PD)).join("") || `<div class="empty"><b>No hay coches para este día</b></div>`}</div></div>`;
}
async function renderFicha() {
  const c = await db.coche(S.cur);
  if (!c) { S.cur = null; toast("Ese coche ya no está disponible"); return render(); }
  const T = await db.tareas([c.id]), PD = (await db.pendientes()).filter(p => p.coche_id === c.id);
  S.cache.ficha = { c, T, PD };
  const s = progreso(c, T), [e, cls] = estado(c, T, PD), fin = c.fin_at && e === "Terminado", M = marcasDe(c, T), fl = faltan(c, T), ks = claves(c);
  const defs = PD.filter(p => p.tipo === "def" && !p.cerrado);
  $("#root").innerHTML = `<div class="app ficha ${fin ? "fin" : ""}">${hdr(c.modelo + " · " + c.cliente, "volver")}
  <div class="docs">${c.doc_or ? `<button class="or" data-a="doc" data-p="${esc(c.doc_or)}">Ver OR</button>` : `<button class="off">Sin OR todavía</button>`}${c.doc_permiso ? `<button class="pe" data-a="doc" data-p="${esc(c.doc_permiso)}">Ver permiso</button>` : `<button class="off">Sin permiso todavía</button>`}</div>
  <div class="wrap">${etiquetas(c)}
   ${fin ? `<div class="finbanner">✓ Terminado · ${esc(P(c.fin_por).nombre)} · ${F.horaDe(c.fin_at)}</div>` : ""}
   ${fl.length ? `<div class="avis" style="font-size:14px;margin:8px 0">Falta ${esc(fl.join(", "))}. El coche se termina y se entrega igual: queda apuntado en Pendientes.</div>` : ""}
   <div class="info"><div><small>${c.entrega_fecha ? "ENTREGA" : "PREPARAR"}</small><b>${c.entrega_fecha ? F.diaSemana(c.entrega_fecha).slice(0, 3) + " " + cuando(c) : F.corta(c.prep_dia)}</b></div><div><small>MATRÍCULA</small><b>${matHTML(c)}</b></div><div><small>Nº OR</small><b>${esc(c.or_num || "—")}</b></div><div><small>COMERCIAL</small><b>${esc(COMERCIALES[c.comercial] || c.comercial || "—")}</b></div></div>
   ${ks.length ? `<div class="key"><h4>OJO EN ESTE COCHE</h4>${ks.map(x => `<div>${esc(x)}</div>`).join("")}</div>` : ""}
   ${defs.map(d => `<div class="defect">${d.foto ? `<button class="ph" data-a="foto" data-p="${esc(d.foto)}">FOTO</button>` : ""}<div><b>Desperfecto</b> · ${esc(d.texto)}<br><small style="color:var(--mut)">${esc(P(d.creado_por).nombre)} · ${F.horaDe(d.creado_at)}</small></div></div>`).join("")}
   <div class="prog"><div class="bar ${s.p === 100 ? "full" : ""}"><i style="width:${s.p}%"></i></div><small>${s.d}/${s.t}</small></div>
   ${tareasDe(c).map(b => `<div class="block"><h3>${b.b}<span>${b.items.filter(t => M[t.id]).length}/${b.items.length}</span></h3>
     ${b.items.map(t => { const m = M[t.id], na = m && m.estado !== "hecho"; return `<div class="task ${m && !na ? "done" : ""} ${na ? (m.estado === "no_trae" ? "nt" : "na") : ""}" data-a="tarea" data-t="${t.id}">
       <div class="box">${m ? (na ? (m.estado === "no_trae" ? "–" : "!") : "✓") : ""}</div><div class="txt"><div class="t">${esc(t.t)}${t.x ? `<span class="x">${t.x}</span>` : ""}</div>${na ? `<div style="font-size:12px;color:var(--mut)">${m.estado === "no_trae" ? "No trae" : "Falta · apuntado en Pendientes"}</div>` : ""}</div>
       ${m ? `<div class="who2">${av(m.por)}${F.horaDe(m.at)}</div>` : (t.opt && puedeMarcar() ? `<button class="mini" data-a="opt" data-t="${t.id}" data-o="${t.opt}">${t.opt === "falta" ? "Falta" : "No trae"}</button>` : "")}</div>`; }).join("")}
   </div>`).join("")}
   <div class="tip">Un trapo para cada cosa · nunca mojado</div>
  </div></div>
  ${puedeMarcar() ? `<div class="bottom"><button class="btn redf" data-a="desperfecto">Desperfecto</button><button class="btn go" ${s.p < 100 || c.fin_at ? "disabled" : ""} data-a="terminar">${c.fin_at ? "Terminado ✓" : "Terminar"}</button></div>` : ""}`;
}
async function tocarTarea(tid) {
  if (!puedeMarcar()) return toast("Solo lectura");
  const { c, T } = S.cache.ficha; if (c.fin_at) return toast("Coche ya terminado");
  const m = marcasDe(c, T)[tid];
  if (m) { if (m.por !== S.uid) return toast(`Ya lo marcó ${P(m.por).nombre} a las ${F.horaDe(m.at)}`); await intento(() => db.desmarcar(c.id, tid)); }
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
async function verDoc(path, foto) {
  modal(`<h2>${foto ? "Foto" : "Documento"}</h2><div id="visor" class="visor"><p>Cargando…</p></div><button class="btn grey" style="width:100%;margin-top:10px" data-a="cerrar">Cerrar</button>`, true);
  await intento(async () => {
    if (foto) { const u = await db.urlFoto(path); $("#visor").innerHTML = `<img src="${esc(u)}" style="width:100%;border-radius:10px">`; }
    else await pintarPDF(await db.urlDoc(path), $("#visor"));
  }, "No se pudo abrir");
}

// ---------------- APP: Pendientes ----------------
async function datosPend() {
  const [PD, N] = await Promise.all([db.pendientes(), db.pendienteNotas()]);
  const ids = [...new Set(PD.map(p => p.coche_id))];
  const C = {}; for (const id of ids) { const c = await db.coche(id); if (c) C[id] = c; }
  return { PD, N, C };
}
function pendHTML({ PD, N, C }) {
  const it = p => { const c = C[p.coche_id] || { modelo: "Coche", cliente: "(ya no visible)" }, acc = p.tipo === "acc", notasP = N.filter(n => n.pendiente_id === p.id);
    return `<div class="item ${p.cerrado ? "ok" : ""}"><div class="h"><div><div class="ptit">${acc ? "Falta" : "Desperfecto"}: ${esc(p.texto)}</div><div class="line"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b></div><div class="line">${c.entrega_fecha ? "Entrega " + cuando(c) : ""}${c.comercial ? " · " + esc(COMERCIALES[c.comercial] || c.comercial) : ""}</div></div>
    ${p.cerrado ? `<span class="badge b-ok">${esc(p.cerrado)}</span>` : ""}</div>
    ${p.foto ? `<button class="mini" data-a="foto" data-p="${esc(p.foto)}" style="margin-top:6px">Ver foto</button>` : ""}
    ${notasP.length ? `<div class="log">${notasP.map(n => `<div>${esc(n.texto)}<br><small>${esc(P(n.por).nombre)} · ${F.fechaHoraDe(n.at)}</small></div>`).join("")}</div>` : ""}
    ${p.cerrado ? `<div class="line" style="margin-top:6px">${esc(P(p.cerrado_por).nombre)} · ${F.fechaHoraDe(p.cerrado_at)}</div>` : puedeMarcar() ? `<div class="acts">${acc ? `<button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Montado">Montado</button><button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Entregado en mano">Entregado en mano</button>` : `<button class="mini dark" data-a="cerrarP" data-id="${p.id}" data-k="Reparado">Reparado</button>`}<button class="mini" data-a="notaP" data-id="${p.id}">Añadir nota</button></div>` : ""}</div>`; };
  const A = PD.filter(p => !p.cerrado && p.tipo === "acc"), D = PD.filter(p => !p.cerrado && p.tipo === "def"), H = PD.filter(p => p.cerrado).slice(0, 30);
  return `<div class="howto">Cuando un accesorio falta o hay un desperfecto, el coche se termina y se entrega igual. Aquí queda apuntado hasta que se resuelva. Si hay un cambio (viene otro día, se lo has pasado a otro coche…), escríbelo con <b>Añadir nota</b>.</div>
  <div class="sec">Accesorios que faltan · ${A.length}</div>${A.map(it).join("") || '<div class="note">Nada pendiente</div>'}
  <div class="sec">Desperfectos · ${D.length}</div>${D.map(it).join("") || '<div class="note">Nada pendiente</div>'}
  <div class="sec">Resueltos</div>${H.map(it).join("")}`;
}
async function renderPendApp() { const d = await datosPend(); $("#root").innerHTML = `<div class="app">${hdr("Pendientes")}<div class="wrap">${pendHTML(d)}</div></div>`; }
async function renderHistApp() {
  const desde = F.sumar(F.hoy(), -10), L = (await db.cochesTerminadosDesde(desde)).sort((a, b) => (b.fin_at || "").localeCompare(a.fin_at || ""));
  $("#root").innerHTML = `<div class="app">${hdr("Historial")}<div class="wrap"><div class="sec">Terminados en los últimos 10 días</div>${L.map(c => `<div class="item ok" data-a="abrir" data-id="${c.id}"><div class="h"><div><div class="title" style="font-size:15px">${esc(c.modelo)} · ${esc(c.cliente)}</div><div class="line">Preparado ${F.corta(c.prep_dia)}${c.entrega_fecha ? " · Entrega " + cuando(c) : ""}</div></div><div style="text-align:right"><span class="badge b-ok">Terminado</span><div class="line" style="justify-content:flex-end">${av(c.fin_por)} ${F.horaDe(c.fin_at)}</div></div></div></div>`).join("") || '<div class="note">Nada todavía</div>'}</div></div>`;
}

// ---------------- WEB ----------------
const MENU = () => S.perfil.rol === "admin" ? [["plan", "Planning"], ["band", "Por citar"], ["vivo", "En vivo"], ["wa", "WhatsApp"], ["pend", "Pendientes"], ["taxi", "Taxis"], ["hist", "Historial"]]
  : S.perfil.rol === "seguros" ? [["plan", "Planning"]] : [["vivo", "En vivo"], ["plan", "Planning"]];
async function renderWeb() {
  const items = MENU();
  if (!items.find(x => x[0] === S.wview) && !(esAdmin() && S.wview === "aj")) S.wview = items[0][0];
  const vistas = { plan: webPlan, band: webBandeja, vivo: webVivo, wa: webWA, pend: async () => `<div class="top"><h1>Pendientes</h1></div><div style="max-width:680px">${pendHTML(await datosPend())}</div>`, taxi: webTaxis, hist: webHist, aj: webAjustes };
  let html; try { html = await vistas[S.wview](); } catch (e) { console.error(e); html = `<div class="note">No se pudo cargar: ${esc(e.message)}</div>`; }
  $("#root").innerHTML = `<div class="web"><div class="side"><h2>Preentregas <small style="font-size:11px;opacity:.5">v${window.VERSION || "?"}</small></h2><button class="sbox" data-a="buscar">Buscar cliente, chasis, matrícula, OR…</button><nav>${items.map(([k, t]) => `<button class="${S.wview === k ? "on" : ""}" data-a="wv" data-k="${k}">${t}</button>`).join("")}</nav>
  ${esAdmin() ? `<nav style="margin-top:auto"><button data-a="app">Abrir la app</button><button class="${S.wview === "aj" ? "on" : ""}" data-a="wv" data-k="aj">Ajustes</button></nav>` : ""}<button class="me" data-a="salir" style="${esAdmin() ? "" : "margin-top:auto"}"><span class="av">${esc(S.perfil.iniciales)}</span>${esc(S.perfil.nombre.split(" ")[0])}</button></div><div class="main">${html}</div></div>`;
}
const segClase = v => !v ? "ar" : /^ACTIVAR$/.test(v) ? "ar" : /ACTIVADO/.test(v) ? "act" : /^NO$/.test(v) ? "no" : "otro";
async function webPlan() {
  const edit = esAdmin(), seg = S.perfil.rol === "seguros";
  const head = `<div class="top"><h1>Planning de entregas</h1><div class="wk"><div class="seg2"><button class="${S.pview === "dia" ? "on" : ""}" data-a="pv" data-v="dia">Día</button><button class="${S.pview === "sem" ? "on" : ""}" data-a="pv" data-v="sem">Semana</button></div>${edit ? `<button class="addb" data-a="manual">+ Entrega manual</button>` : ""}</div></div>`;
  if (S.pview === "sem") {
    const W = F.semanaDe(S.pday), L = await db.cochesEntrega(W[0], W[4]);
    return head + `<div class="dnav"><button class="arr" data-a="dmove" data-n="-7">‹</button><b>Semana ${F.corta(W[0])} – ${F.corta(W[4])}</b><button class="arr" data-a="dmove" data-n="7">›</button></div>
    <div class="week">${W.map(d => { const rs = L.filter(c => c.entrega_fecha === d).sort((a, b) => HORAS.indexOf(a.entrega_hora) - HORAS.indexOf(b.entrega_hora)); return `<div class="wcol ${d === F.hoy() ? "today" : ""}"><button class="wh" data-a="irdia" data-d="${d}">${F.diaSemana(d)} ${F.corta(d).slice(0, 5)}${!F.laborable(d) ? "<span>Festivo</span>" : ""}</button>
     ${rs.map(c => `<div class="we ${(c.entrega_hora || "") > "14" ? "pm" : "am"}"><b>${esc(c.entrega_hora || "")}h</b> ${esc(c.modelo)}<br><span>${esc(c.cliente)}</span></div>`).join("") || `<div class="wfree">Sin entregas</div>`}</div>`; }).join("")}</div>`;
  }
  const L = await db.cochesEntrega(S.pday, S.pday), SG = await db.seguros(L.map(c => c.id)), T = await db.tareas(L.filter(c => c.prep_dia).map(c => c.id)), PD = (await db.pendientes()).filter(p => !p.cerrado);
  S.cache.plan = { L };
  const sg = id => (SG.find(x => x.coche_id === id) || {}).valor || "ACTIVAR";
  const prepCell = c => { if (!c.prep_dia) return ""; if (c.prep_dia > F.hoy() && !progreso(c, T).d) return `<span class="badge b-pend">Se prepara el ${F.corta(c.prep_dia)}</span>`; const [e, cls] = estado(c, T, PD); return `<span class="badge ${cls}">${e}</span>${faltan(c, T).length ? ' <span class="badge b-yel">Accesorio pdte.</span>' : ""}`; };
  const fila = (c, cls) => `<tr class="${cls}${edit ? " click" : ""}" ${edit ? `data-a="editar" data-id="${c.id}"` : ""}><td><b>${esc(c.entrega_hora || "")}h</b></td><td>${esc(c.modelo)}</td><td>${esc(c.chasis6 || "—")}</td><td class="cli">${esc(c.cliente)}${c.manual && !c.or_num ? ' <span class="badge b-pend">Manual · sin OR</span>' : ""}</td><td>${esc(c.comercial || "—")}</td>
   <td>${seg ? `<select class="segsel ${segClase(sg(c.id))}" data-a="seg" data-id="${c.id}">${[...new Set([...SEGUROS, sg(c.id)])].map(x => `<option ${x === sg(c.id) ? "selected" : ""}>${esc(x)}</option>`).join("")}<option value="__otro">Escribir otra cosa…</option></select>` : `<span class="sg ${segClase(sg(c.id))}">${esc(sg(c.id))}</span>`}</td>
   <td>${[...notas(c).map(n => `<span class="badge" style="background:#fff;color:var(--bad);border:1px solid #f5c2c8">${esc(n)}</span>`), c.renting ? `<span class="badge" style="background:var(--bluebg);color:var(--blue)">${esc(c.renting)}</span>` : ""].join(" ")}</td><td>${prepCell(c)}</td></tr>`;
  const turno = t => { const pm = t === "TARDE", dentro = h => pm ? (h || "") > "14" : (h || "") <= "14"; const rs = L.filter(c => dentro(c.entrega_hora));
    const hs = [...new Set([...SLOTS[t], ...rs.map(c => c.entrega_hora)])].sort((a, b) => HORAS.indexOf(a) - HORAS.indexOf(b)); let z = 0;
    return `<tr class="turno ${pm ? "pm" : "am"}"><td colspan="8">${pm ? "TARDE · 16:30 – 18:15h" : "MAÑANA · 09:00 – 12:30h"}</td></tr>` + hs.map(h => { const xs = rs.filter(c => c.entrega_hora === h);
      if (!xs.length) return `<tr class="free ${pm ? "pm" : "am"}${z++ % 2 ? "2" : "1"}"><td><b>${h}h</b></td><td colspan="7">Libre</td></tr>`;
      return xs.map(c => fila(c, (pm ? "pm" : "am") + (z++ % 2 ? "2" : "1"))).join(""); }).join(""); };
  const nwa = esAdmin() ? (await pendWA()).n : 0;
  return head + `<div class="dnav"><button class="ghost" ${S.pday === F.hoy() ? "disabled" : ""} data-a="irdia" data-d="${F.hoy()}">Hoy</button><button class="arr" data-a="dmove" data-n="-1">‹</button><b>${F.diaSemana(S.pday)} ${F.corta(S.pday)}</b><button class="arr" data-a="dmove" data-n="1">›</button><input type="date" id="dpick" value="${S.pday}">
  ${nwa ? `<button class="wapill" data-a="wv" data-k="wa">${nwa} WhatsApp por enviar hoy</button>` : ""}</div>
  ${seg ? `<div class="note">Edu: la columna <b>Seguro</b> es tuya. Elige del desplegable o escribe lo que necesites.</div>` : ""}
  <div class="day">${!F.laborable(S.pday) ? `<div class="empty"><b>Festivo o fin de semana</b>Sin entregas</div>` : `<table><tr><th>Hora</th><th>Modelo</th><th>Chasis</th><th>Cliente</th><th>Vendedor</th><th>Seguro</th><th>Observaciones</th><th>Preparación</th></tr>${turno("MAÑANA")}${turno("TARDE")}</table>`}</div>`;
}
const diaSel = (id, val) => `<select id="${id}">${[...new Set([val, ...F.siguientesLaborables(F.hoy(), 40)])].filter(Boolean).sort().map(d => `<option value="${d}" ${d === val ? "selected" : ""}>${F.diaSemana(d)} ${F.corta(d)}</option>`).join("")}</select>`;
const horaSel = (id, val) => `<select id="${id}"><optgroup label="Mañana">${SLOTS.MAÑANA.map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}</optgroup><optgroup label="Tarde">${SLOTS.TARDE.map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}</optgroup><optgroup label="Otras">${HORAS.filter(h => !SLOTS.MAÑANA.includes(h) && !SLOTS.TARDE.includes(h)).map(h => `<option ${h === val ? "selected" : ""}>${h}</option>`).join("")}</optgroup></select>`;
const comSel = (id, val) => `<select id="${id}"><option value="">—</option>${Object.entries(COMERCIALES).map(([k, v]) => `<option value="${k}" ${k === val ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
const modeloIn = (id, v) => `<input id="${id}" list="modelos" value="${esc(v || "")}" placeholder="Empieza a escribir…"><datalist id="modelos">${MODELOS.map(m => `<option value="${m}">`).join("")}</datalist>`;
const mismoDia = `<label class="chkl"><input type="checkbox" id="same"> Preparar el mismo día de la entrega (añade HACER 1º)</label>`;
const prepPara = (fecha, same) => same ? fecha : F.laborableAnterior(fecha);
function avisoPrep(fid, oid) {
  const f = () => { const v = $("#" + fid).value, sm = $("#same")?.checked; $("#" + oid).innerHTML = `Se prepara el <b>${F.diaSemana(prepPara(v, sm))} ${F.corta(prepPara(v, sm))}</b>`; };
  $("#" + fid).onchange = f; if ($("#same")) $("#same").onchange = () => { const o = $("#notas"); if (o) { const v = o.value.replace(/HACER 1º,?\s*/, ""); o.value = $("#same").checked ? "HACER 1º" + (v ? ", " + v : "") : v; } f(); }; f();
}
async function editarCita(id) {
  const c = S.cache.plan.L.find(x => x.id === id);
  modal(`<h2>Editar cita</h2><p>${esc(c.modelo)} · ${esc(c.cliente)}${c.or_num ? " · OR " + esc(c.or_num) : ""}</p>
  <div class="two"><div style="flex:1.4"><label>Día</label>${diaSel("ed", c.entrega_fecha)}</div><div style="flex:1"><label>Hora</label>${horaSel("eh", c.entrega_hora)}</div></div>${mismoDia}
  <div class="two"><div style="flex:1"><label>Cliente</label><input id="ec" value="${esc(c.cliente)}"></div><div style="flex:1"><label>Modelo</label>${modeloIn("em", c.modelo)}</div></div>
  <label>Comercial</label>${comSel("ev", c.comercial)}
  <div class="two"><div style="flex:1"><label>Teléfono (para WhatsApp)</label><input id="et" value="${esc(c.telefono || "")}"></div><div style="flex:1"><label>Matrícula</label><input id="emat" value="${esc(c.matricula || "")}"></div></div>
  ${c.renting ? `<label class="chkl"><input type="checkbox" id="epost" ${c.paquete_postal ? "checked" : ""}> Paquete postal recibido (permiso y placas)</label>` : ""}
  <label>Observaciones · las ven los chicos arriba en rojo</label><input id="notas" value="${esc(c.notas || "")}">
  <div class="note" id="ep" style="margin-bottom:10px"></div>
  <div class="two"><button class="btn grey" data-a="borrarCoche" data-id="${id}">Quitar del planning</button><button class="btn redf" data-a="guardarCita" data-id="${id}">Guardar</button></div>`, true);
  avisoPrep("ed", "ep");
}
async function guardarCita(id) {
  const c = S.cache.plan.L.find(x => x.id === id), f = $("#ed").value, same = $("#same").checked;
  const patch = { entrega_fecha: f, entrega_hora: $("#eh").value, prep_dia: prepPara(f, same), cliente: $("#ec").value.trim(), modelo: $("#em").value.trim(), comercial: $("#ev").value, notas: $("#notas").value.trim(), telefono: $("#et").value.replace(/\s/g, "") || null, matricula: $("#emat").value.replace(/\s/g, "").toUpperCase() || null };
  if ($("#epost")) patch.paquete_postal = $("#epost").checked;
  if (c.fin_at && f !== c.entrega_fecha) { patch.repaso_de = c.prep_dia; patch.fin_at = null; patch.fin_por = null; }
  await intento(async () => { await db.cambiarCoche(id, patch); cerrar(); toast(patch.repaso_de ? "Guardado. Saldrá como SOLO REPASAR" : "Cita guardada"); render(); });
}
async function webBandeja() {
  const L = (await db.cochesPorCitar()).filter(c => c.tipo !== "taxi").sort((a, b) => b.id - a.id);
  const bolas = L.concat(await db.cochesEntrega(F.hoy(), F.sumar(F.hoy(), 60))).filter(c => c.bola_homologar === null && (c.accesorios || []).some(a => /BOLA|ENGANCHE|REMOLQUE/i.test(a)));
  S.cache.band = { L };
  return `<div class="top"><h1>Por citar</h1><div class="wk"><button class="ghost" data-a="extra">+ EXPO / DEMO / REPASO</button><button class="addb" data-a="manual">+ Entrega manual</button></div></div>
  <label class="drop" id="drop"><b>Arrastra aquí las OR y los permisos</b><br>o pulsa para elegirlos, o pégalos con Ctrl+V. Se unen solos por bastidor.<input type="file" id="fdrop" accept="application/pdf" multiple style="display:none"></label>
  ${[...new Map(bolas.map(c => [c.id, c])).values()].map(c => `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span><b>¿Se homologa la bola?</b> ${esc(c.modelo)} · ${esc(c.cliente)}</span><span><button class="ghost" data-a="bola" data-id="${c.id}" data-v="1">Sí</button> <button class="ghost" data-a="bola" data-id="${c.id}" data-v="0">No</button></span></div>`).join("")}
  ${L.length ? `<div class="day"><table><tr><th>Modelo</th><th>Chasis</th><th>Nº OR</th><th>Cliente</th><th>Comercial</th><th>OR</th><th>Permiso</th><th>Accesorios</th><th></th></tr>
  ${L.map((c, i) => `<tr class="${i % 2 ? "z" : ""}"><td>${esc(c.modelo)}</td><td>${esc(c.chasis6 || "—")}</td><td><b>${esc(c.or_num || "—")}</b></td><td class="cli">${esc(c.cliente)}${c.renting ? ` <span class="badge" style="background:var(--bluebg);color:var(--blue)">${esc(c.renting)}</span>` : ""}</td><td>${esc(COMERCIALES[c.comercial] || c.comercial || "—")}</td><td>${c.doc_or ? '<span class="okc">✓</span>' : '<span class="koc">Falta</span>'}</td><td>${c.doc_permiso || c.matricula ? `<span class="okc">✓</span> ${esc(c.matricula || "")}` : (c.renting ? '<span class="badge b-pend">Por correo postal</span>' : '<span class="koc">Falta</span>')}</td><td style="white-space:normal">${esc((c.accesorios || []).join(", ") || "—")}</td>
  <td><div class="acts2"><button class="addb" data-a="citar" data-id="${c.id}">Citar</button><button class="ghost" data-a="borrarCoche" data-id="${c.id}">Quitar</button></div></td></tr>`).join("")}</table></div>` : `<div class="empty"><b>Nada por citar</b>Todo lo recibido ya tiene cita</div>`}`;
}
function citar(id) {
  const c = S.cache.band.L.find(x => x.id === id);
  modal(`<h2>Citar ${esc(c.modelo)} · ${esc(c.cliente)}</h2><p>${c.or_num ? "OR " + esc(c.or_num) + " · " : ""}${esc(COMERCIALES[c.comercial] || "")}</p>
  <div class="two"><div style="flex:1.4"><label>Día</label>${diaSel("cd", F.laborableSiguiente(F.laborableSiguiente(F.hoy())))}</div><div style="flex:1"><label>Hora</label>${horaSel("ch", "10:00")}</div></div>${mismoDia}
  <label>Observaciones · las ven los chicos arriba en rojo</label><input id="notas" value="${esc(c.notas || "")}" placeholder="HACER 1º, SIN PUBLI…">
  <div class="note" id="cp" style="margin-bottom:10px"></div>${btns("Citar", "guardarCitar")}`);
  S._cid = id; avisoPrep("cd", "cp");
}
async function guardarCitar() {
  const f = $("#cd").value, same = $("#same").checked;
  await intento(async () => { await db.cambiarCoche(S._cid, { entrega_fecha: f, entrega_hora: $("#ch").value, prep_dia: prepPara(f, same), notas: $("#notas").value.trim() }); cerrar(); S.pday = f; toast(`Citado el ${F.corta(f)}`); render(); });
}
function entregaManual() {
  modal(`<h2>Entrega manual</h2><p>Sin OR ni matrícula todavía. Cuando lleguen, se unen solas por el bastidor.</p>
  <label>Cliente (apellidos y nombre)</label><input id="mc"><div class="two"><div style="flex:1"><label>Modelo</label>${modeloIn("mm")}</div><div style="flex:1"><label>Bastidor (si lo sabes)</label><input id="mb"></div></div>
  <div class="two"><div style="flex:1.4"><label>Día</label>${diaSel("md", F.laborable(S.pday) && S.pday >= F.hoy() ? S.pday : F.laborableSiguiente(F.hoy()))}</div><div style="flex:1"><label>Hora</label>${horaSel("mh", "12:30")}</div></div>${mismoDia}
  <label>Comercial</label>${comSel("mv")}<label>Teléfono</label><input id="mt"><label>Observaciones</label><input id="notas">
  <div class="note" id="mp" style="margin-bottom:10px"></div>${btns("Añadir", "guardarManual")}`, true);
  avisoPrep("md", "mp");
}
async function guardarManual() {
  const f = $("#md").value, same = $("#same").checked;
  const o = { tipo: "entrega", manual: true, cliente: $("#mc").value.trim().toUpperCase() || "SIN NOMBRE", modelo: $("#mm").value.trim(), bastidor: $("#mb").value.trim().toUpperCase() || null, entrega_fecha: f, entrega_hora: $("#mh").value, prep_dia: prepPara(f, same), comercial: $("#mv").value || null, telefono: $("#mt").value.replace(/\s/g, "") || null, notas: $("#notas").value.trim() || null };
  await intento(async () => { await db.crearCoche(o); cerrar(); S.pday = f; S.wview = "plan"; toast("Entrega añadida"); render(); });
}
function extra() {
  modal(`<h2>Preparación sin entrega</h2><p>EXPO, DEMO o repaso. No ocupa hueco en el planning.</p>
  <label>Motivo</label><select id="xt"><option value="expo">EXPO</option><option value="demo">DEMO</option><option value="repaso">REPASO</option></select>
  <div class="two"><div style="flex:1"><label>Modelo</label>${modeloIn("xm")}</div><div style="flex:1"><label>Bastidor</label><input id="xb"></div></div>
  <label>Día de preparación</label>${diaSel("xd", F.laborableSiguiente(F.hoy()))}<label>Observaciones</label><input id="notas">${btns("Añadir", "guardarExtra")}`);
}
async function guardarExtra() {
  const t = $("#xt").value;
  const o = { tipo: t === "repaso" ? "entrega" : t, cliente: t === "expo" ? "Exposición" : t === "demo" ? "Demo" : "Repaso", modelo: $("#xm").value.trim(), bastidor: $("#xb").value.trim().toUpperCase() || null, prep_dia: $("#xd").value, notas: $("#notas").value.trim() || null, comercial: "VARU", repaso_de: t === "repaso" ? F.hoy() : null };
  await intento(async () => { await db.crearCoche(o); cerrar(); toast("Añadido a la preparación"); render(); });
}

// ----- Arrastrar documentos -----
// Lee un archivo por tres vías distintas (Outlook a veces solo deja una), todas empezadas en el mismo instante
function porFileReader(f) { return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsArrayBuffer(f); }); }
function porEntrada(en) { return new Promise((ok, ko) => en ? en.file(f => f.arrayBuffer().then(ok, ko), ko) : ko(new Error("sin entrada"))); }
const primeraBuena = ps => new Promise((ok, ko) => { let n = ps.length, err; ps.forEach(p => p.then(ok, e => { err = err || e; if (--n === 0) ko(err); })); });
const leerYa = (fs, ents = []) => fs.map((f, i) => { console.log("archivo", f.name, f.size, f.type, f.lastModified); const ps = [f.arrayBuffer(), porFileReader(f)]; if (ents[i]) ps.push(porEntrada(ents[i])); ps.forEach(p => p.catch(() => {})); return { name: f.name, tam: f.size, tipo: f.type, lectura: primeraBuena(ps) }; });
async function procesarArchivos(lista) {
  // lista: [{name, lectura: Promise<ArrayBuffer>}] — la lectura ya se empezó en el mismo instante de soltar
  const files = [];
  for (const f of lista) {
    try { const buf = await f.lectura; files.push({ name: f.name, arrayBuffer: async () => buf.slice(0) }); }
    catch (e) { console.error(e); toast(`No se pudo abrir ${f.name} (${e.name} · ${f.tam} bytes · ${f.tipo || "sin tipo"})`); }
  }
  for (const f of files) {
    toast("Leyendo " + f.name + "…");
    const r = await intento(() => leerPDF(f, toast), "No se pudo leer " + f.name);
    if (!r) continue;
    const txt = r.paginas.join("\n"), tipo = tipoDocumento(txt);
    if (tipo === "otro") { toast(f.name + ": no parece una OR ni un permiso"); continue; }
    const datos = tipo === "or" ? leerOR(r.paginas) : leerPermiso(txt);
    await new Promise(res => revisar(tipo, datos, r, res));
  }
  render();
}
async function revisar(tipo, d, r, fin) {
  const c6 = (d.bastidor || "").slice(-6);
  let existente = null;
  if (tipo === "or" && d.or_num) existente = (await db.cochePorOR(d.or_num))[0] || null;
  if (!existente && c6.length === 6) existente = (await db.cochePorChasis(c6))[0] || null;
  const dup = tipo === "or" && existente && existente.doc_or && existente.or_num === d.or_num;
  const corto = d.bastidor && d.bastidor.length !== 17;
  modal(`<h2>${tipo === "or" ? "Orden de reparación" : "Permiso de circulación"}</h2>
  <p>${existente ? `Se une a: <b>${esc(existente.modelo)} · ${esc(existente.cliente)}</b>${existente.entrega_fecha ? " (citado " + cuando(existente) + ")" : ""}` : "Coche nuevo: quedará en Por citar"}${r.ocr ? " · leída desde imagen, revisa los datos" : ""}</p>
  ${dup ? `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span>Esta OR ya estaba subida. Si guardas, se sustituye.</span></div>` : ""}
  ${corto ? `<div class="remindbar" style="background:#fff7d6;border-color:#f0d877"><span>El bastidor tiene ${d.bastidor.length} caracteres (deberían ser 17). Revísalo.</span></div>` : ""}
  <div class="two"><div style="flex:1"><label>Cliente</label><input id="rc" value="${esc(d.cliente || existente?.cliente || "")}"></div><div style="flex:1"><label>Modelo</label>${modeloIn("rm", d.modelo || existente?.modelo)}</div></div>
  <div class="two"><div style="flex:1.3"><label>Bastidor</label><input id="rb" value="${esc(d.bastidor || existente?.bastidor || "")}"></div><div style="flex:1"><label>${tipo === "or" ? "Nº OR" : "Matrícula"}</label><input id="rx" value="${esc(tipo === "or" ? d.or_num : d.matricula)}"></div></div>
  ${tipo === "or" ? `<div class="two"><div style="flex:1"><label>Comercial</label>${comSel("rv", d.comercial)}</div><div style="flex:1"><label>Tipo</label><select id="rt">${["entrega", "renting", "taxi", "expo", "demo", "sustitutivo"].map(t => `<option ${t === d.tipo ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
  <label>Accesorios (separados por ;)</label><input id="ra" value="${esc((d.accesorios || []).join("; "))}">
  <div class="two"><label class="chkl"><input type="checkbox" id="rmc" ${d.marcacar ? "checked" : ""}> Marcacar</label><div style="flex:1"><label>Teléfono</label><input id="rtel" value="${esc(d.telefono || "")}"></div></div>` : ""}
  <div class="two"><div style="flex:1"><label>Motor</label><select id="rmo">${[["normal", "Gasolina / híbrido"], ["enchufable", "Enchufable"], ["electrico", "Eléctrico"]].map(([k, v]) => `<option value="${k}" ${k === d.motor ? "selected" : ""}>${v}</option>`).join("")}</select></div><div style="flex:1"><label>Renting</label><input id="rr" value="${esc(d.renting || existente?.renting || "")}" placeholder="KINTO, ARVAL…"></div></div>
  <div class="two"><button class="btn grey" id="rno">Descartar</button><button class="btn redf" id="rsi">Guardar</button></div>`, true);
  $("#rno").onclick = () => { cerrar(); fin(); };
  $("#rsi").onclick = async () => {
    const o = { cliente: $("#rc").value.trim(), modelo: $("#rm").value.trim(), bastidor: $("#rb").value.trim().toUpperCase() || null, motor: $("#rmo").value, renting: $("#rr").value.trim().toUpperCase() || null };
    if (tipo === "or") Object.assign(o, { or_num: $("#rx").value.trim() || null, comercial: $("#rv").value || null, tipo: $("#rt").value, accesorios: $("#ra").value.split(";").map(x => x.trim()).filter(Boolean), marcacar: $("#rmc").checked, telefono: $("#rtel").value.replace(/\s/g, "") || existente?.telefono || null, manual: false });
    else o.matricula = $("#rx").value.replace(/\s/g, "").toUpperCase() || null;
    if (tipo === "or" && o.tipo === "taxi") o.taxi_or = true;
    if (existente && existente.motor !== "normal" && o.motor === "normal") o.motor = existente.motor;
    await intento(async () => {
      const c = existente ? await db.cambiarCoche(existente.id, o) : await db.crearCoche(o);
      const blob = tipo === "or" ? await soloPagina(r.buffer, r.ocr ? 0 : d.pagina) : new Blob([r.buffer], { type: "application/pdf" });
      const path = `coche_${c.id}/${tipo === "or" ? "or" : "permiso"}.pdf`;
      await db.subirDoc(path, blob);
      await db.cambiarCoche(c.id, tipo === "or" ? { doc_or: path } : { doc_permiso: path });
      toast("Guardado");
    }, "No se pudo guardar");
    cerrar(); fin();
  };
}

// ----- En vivo -----
async function webVivo() {
  const { L, T, PD } = await datosPrep(F.hoy());
  const J = await intento(() => db.jornadas(F.hoy())) || [];
  const al = [];
  L.forEach(c => {
    PD.filter(p => p.coche_id === c.id).forEach(p => al.push(`<div class="item" style="${p.tipo === "def" ? "background:var(--badbg);border-color:#f5c2c8" : "background:var(--yel);border-color:var(--yelline)"}">${p.tipo === "def" ? "Desperfecto" : "Falta"}: <b>${esc(p.texto)}</b><div class="line">${esc(c.modelo)} · ${esc(c.cliente)} · ${esc(P(p.creado_por).nombre)} · ${F.horaDe(p.creado_at)}</div></div>`));
    if (c.fin_at) al.push(`<div class="item ok"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b> terminado<div class="line">${esc(P(c.fin_por).nombre)} · ${F.horaDe(c.fin_at)}</div></div>`);
    if (!c.matricula && !(c.renting && !c.paquete_postal) && c.tipo !== "expo") al.push(`<div class="item" style="background:var(--orgbg);border-color:#f6c39e"><b>${esc(c.modelo)} · ${esc(c.cliente)}</b> · falta el permiso</div>`);
  });
  return `<div class="top"><h1>En vivo · ${F.corta(F.hoy())}</h1></div>
  <div class="note">Han empezado: ${J.length ? J.map(j => `<b>${esc(P(j.user_id).nombre)}</b> ${F.horaDe(j.inicio)}`).join(" · ") : "nadie todavía"}</div>
  <div class="grid2"><div><div class="sec">Avisos</div>${al.join("") || '<div class="note">Sin avisos</div>'}</div><div><div class="sec">Coches de hoy · ${L.length}</div>${L.map(c => tarjeta(c, T, PD)).join("")}</div></div>`;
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
  const a = S.ajustes, guia = (a.guias || {})[c.modelo];
  return (a.txt_rec || TXT_RECORDATORIO).replace("{nombre}", nombreDe(c) ? " " + nombreDe(c) : "").replace(/\{modelo\}/g, c.modelo || "coche").replace("{dia}", F.diaSemana(c.entrega_fecha).toLowerCase()).replace("{fecha}", F.corta(c.entrega_fecha)).replace("{hora}", (c.entrega_hora || "") + "h").replace("{video}", a.video || "[FALTA ENLACE DEL VÍDEO]").replace("{guia}", guia || "[FALTA LA GUÍA DE ESTE MODELO]");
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
  ${/\[FALTA/.test(txt) ? `<div class="remindbar" style="background:var(--yel);border-color:var(--yelline)"><span>Faltan enlaces del vídeo o de la guía de este modelo.</span><button class="ghost" data-a="wv" data-k="aj">Añadirlos</button></div>` : ""}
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
  <td>${c.entrega_fecha ? `<span class="badge b-curso">Yo · ${cuando(c)}</span>` : `<button class="ghost" data-a="taxiYo" data-id="${c.id}">La entrego yo</button>`} <button class="ghost" data-a="taxiFin" data-id="${c.id}" title="Quitar de la lista">✓ Entregado</button></td></tr>`).join("") || '<tr><td colspan="9">No hay taxis en curso</td></tr>'}</table></div>`;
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
  dmove: e => { const n = +e.dataset.n; if (Math.abs(n) === 7) S.pday = F.sumar(S.pday, n); else { let d = S.pday; do { d = F.sumar(d, n); } while (!F.laborable(d)); S.pday = d; } render(); },
  editar: e => editarCita(+e.dataset.id), guardarCita: e => guardarCita(+e.dataset.id),
  borrarCoche: async e => { if (!confirmar("¿Quitar este coche? Se borrarán sus datos y tareas.")) return; await intento(() => db.borrarCoche(+e.dataset.id)); cerrar(); render(); },
  manual: entregaManual, guardarManual, extra, guardarExtra, citar: e => citar(+e.dataset.id), guardarCitar,
  bola: async e => { await intento(() => db.cambiarCoche(+e.dataset.id, { bola_homologar: e.dataset.v === "1" })); render(); },
  wa: e => abrirWA(+e.dataset.id, e.dataset.t), copiarImg: e => copiarImg(e.dataset.m),
  guardarTel: async () => { const v = $("#nt").value.replace(/\s/g, ""); if (!movil(v)) return toast("Debe ser un móvil (6 o 7)"); await intento(() => db.cambiarCoche(S._wid, { telefono: v })); cerrar(); await render(); },
  taxiNuevo, guardarTaxi, taxiYo: e => taxiYo(+e.dataset.id),
  guardarTaxiYo: async () => { await intento(() => db.cambiarCoche(S._tid, { entrega_fecha: $("#yd").value, entrega_hora: $("#yh").value })); cerrar(); render(); },
  taxiChk: async e => { await intento(() => db.cambiarCoche(+e.dataset.id, { [e.dataset.k]: true })); render(); },
  taxiToma: async e => { await intento(() => db.cambiarCoche(+e.dataset.id, { taxi_toma: F.hoy() })); toast("Toma marcada como pedida"); render(); },
  taxiFin: async e => { if (!confirmar("¿Marcar este taxi como entregado? Desaparece de la lista.")) return; await intento(() => db.cambiarCoche(+e.dataset.id, { entregado: true })); render(); },
  guardarAj: guardarAjustes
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
  if (el.id === "dpick" && el.value) { S.pday = el.value; render(); }
  if (el.id === "hpick" && el.value) { S.hday = el.value; render(); }
  if (el.classList.contains("ajimg") && el.files[0]) subirInfografia(el.dataset.m, el.files[0]);
});
A.guardarSeg = async () => { const v = $("#so").value.trim(); if (v) await intento(() => db.ponerSeguro(S._sid, v.toUpperCase())); cerrar(); render(); };
// Pegar con Ctrl+V adjuntos copiados (Outlook: clic derecho en el adjunto → Copiar)
document.addEventListener("paste", e => {
  if (S.wview !== "band" || S.mode !== "w" || $("#modal").classList.contains("on")) return;
  const fs = [...(e.clipboardData?.files || [])].filter(f => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
  if (!fs.length) return toast("No he recibido ningún PDF al pegar");
  e.preventDefault(); procesarArchivos(leerYa(fs));
});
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

arrancar().catch(e => { console.error(e); S.mode = "login"; render(); });
