// Configuración pública de la app (sin contraseñas ni datos de clientes)
export const SUPA_URL = "https://xsjisbnupgzkjyqaltvy.supabase.co";
export const SUPA_KEY = "sb_publishable_5efg6z6JZIIGl86ULjB_Tg_DN8QFFjx";

// Personas que aparecen en la pantalla de bienvenida
export const USUARIOS = [
  { email: "manuel@preentregas.app",   nombre: "Manuel Luque",       ini: "ML", pin: true,  d: "App" },
  { email: "afranco@preentregas.app",  nombre: "Antonio Franco",    ini: "AF", pin: true,  d: "App" },
  { email: "david@preentregas.app",    nombre: "David Rete",        ini: "DR", pin: true,  d: "App" },
  { email: "agarrido@preentregas.app", nombre: "Antonio Garrido",   ini: "AG", pin: true,  d: "App" },
  { email: "miguel@preentregas.app",   nombre: "Miguel Martínez",   ini: "MM", pin: false, d: "App y web" },
  { email: "edu@preentregas.app",      nombre: "Edu Sandino",       ini: "ES", pin: false, d: "Web · Seguros" },
  { email: "varu@preentregas.app",     nombre: "Javi García Neyra", ini: "JG", pin: false, d: "Solo ver" }
];
export const pinAPass = pin => `Pre-${pin}-entregas`;

// Fecha simulada para probar (pon null para usar la fecha real)
export const FECHA_PRUEBA = null;

// Festivos que no salen solos (traslados y locales). Los nacionales y de Andalucía se calculan solos.
// Miguel puede marcar más desde el planning (completo, solo mañana o solo tarde).
export const FESTIVOS = ["2026-12-07"];

export const TIPOS = [["entrega", "VN"], ["renting", "KINTO/RENTING"], ["taxi", "Taxi"], ["expo", "Expo"], ["demo", "Demo"], ["sustitutivo", "Sustitutivo"]];
export const DUDOSOS = ["C-HR", "RAV4"];   // modelos que pueden ser enchufables o eléctricos sin que la OR lo diga

export const COMERCIALES = {
  FRAN: "Fran Cuder", JUAN: "Juan Lerma", PAYAN: "Javi Payán", PEPA: "Pepa", JAIME: "Jaime Mazón",
  MARMOL: "David Mármol", CARLOS: "Carlos Guillén", PABLO: "Pablo Rivera", GEMA: "Gema",
  ESPERANZA: "Esperanza", VARU: "Javi García Neyra", MIGUEL: "Miguel Martínez", MALAVER: "Malaver (taxis)"
};

export const MODELOS = ["Aygo X","Yaris","Yaris Cross","Corolla","Corolla Sedan","Corolla Touring Sports","Corolla Cross",
  "C-HR","C-HR+","RAV4","bZ4X","Urban Cruiser","Land Cruiser","Hilux","Proace","Proace City","Proace Max","Proace Verso","Mirai","Highlander"];

export const SLOTS = { MAÑANA: ["09:00","10:00","11:00","12:30"], TARDE: ["16:30","17:30","18:15"] };
export const HORAS = ["09:00","09:30","10:00","10:30","11:00","11:30","12:00","12:30","16:30","17:00","17:30","18:00","18:15"];
export const SEGUROS = ["ACTIVAR","ACTIVADO","ACTIVADO MM","ACTIVADO MAPFRE","NO"];
export const RENTING = /KINTO|ARVAL|CAIXA/i;

export const CHECKLIST = [
  { b: "Limpieza exterior", items: ["Poner alfombrilla de papel en la campa","Revisar presión de neumáticos (OJO rueda de repuesto)","Rellenar líquido limpiaparabrisas","Repasar gomas y juntas de ventanas (OJO restos de Marcacar)","Limpiar techo y antena (OJO techos panorámicos: USAR BANCO)","Limpiar llantas","Quitar barro de pasarruedas","Limpiar depósito de gasolina / enchufe"] },
  { b: "Limpieza interior", items: ["Limpiar sitio del conductor a fondo (marco de la puerta, bajos, roces del pie…)","Pedales limpios","Aspirado total","Posavasos","Quitar pegatinas","Retrovisor interior"] },
  { b: "Preentrega", items: ["Hacer preentrega: revisar que no hay testigos encendidos","Pulir con producto y con máquina si es necesario","Poner pegatina verde en la tapa del depósito","Poner tapones en los bajos del coche cuando corresponda","Colocar alfombrillas y poner encima alfombrilla de papel","Repasar cristales por DENTRO y FUERA con CRISTASOL (OJO restos de pegatinas, chupones…)"] },
  { b: "Final", items: ["Matrículas puestas y rectas","Repasar pasarruedas","Neumáticos limpios con vinilo","Repasar que no hay plásticos en cabeceros, visera parasol, pegatinas…","Caja regalo Toyota","Baliza V16"] }
];
export const REPASO = ["Presión de neumáticos","Polvo exterior y goterones","Cristales dentro y fuera","Interior y aspirado rápido","Sin testigos encendidos","Matrículas colocadas","Caja regalo Toyota","Baliza V16","Papel en alfombrilla piloto"];

export const TXT_RECORDATORIO = "Hola{nombre}, le escribe Miguel Martínez, de Hispaljarafe Toyota (Camas). Le recordamos su cita para la entrega de su {modelo}{matricula}: {dia} {fecha} a las {hora}.\n\nPara que la entrega sea más ágil, le dejamos:\n- Vídeo para configurar la app de Toyota en su móvil: {video}\n- Guía básica de su {modelo}: {guia}\n\nAsí en la entrega podremos dedicarnos a resolver sus dudas y conectar su teléfono. Si necesita cambiar la cita, responda a este mensaje.\n\nUn saludo.";
export const TXT_ENCUESTA = "Hola{nombre}, soy Miguel Martínez, de Hispaljarafe Toyota. Espero que esté disfrutando de su {modelo}.\n\nEn estos días le llegará por correo electrónico una breve encuesta de Toyota sobre la entrega de su vehículo. Le agradeceríamos mucho que dedicara un par de minutos a responderla: su opinión nos ayuda a mejorar.\n\nMuchas gracias y un saludo.";

// ---------- Homologación de bolas: catálogo sacado de los expedientes aceptados ----------
export const VEHICULOS_HOMO = [
  { re: /HILUX/i, denominacion: "TOYOTA HILUX", tipo: "AN1P(EU,N)", variante: "GUN125(LD)", contrasena: "e6*2007/46*0337*15" },
  { re: /LAND|LC ?250/i, denominacion: "TOYOTA LAND CRUISER", tipo: "J25M(T)", variante: "GDJ251(N)", contrasena: "e6*2018/858*00296*02" },
  { re: /RAV/i, denominacion: "TOYOTA RAV4", tipo: "XA6(M)", variante: "AXAP62(N)", contrasena: "e5*2018/858*00502*03" },
  { re: /C-?HR/i, denominacion: "TOYOTA C-HR", tipo: "AX2T(M)", variante: "ZYX20(H)", contrasena: "e6*2018/858*00294*04" },
  { re: /PROACE/i, denominacion: "Proace City Verso Electric", tipo: "E", variante: "Z", contrasena: "e2*2007/46*0685*11" },
  { re: /AYGO/i, denominacion: "TOYOTA AYGO X", tipo: "AB7(JP)", variante: "MABH10(H)", contrasena: "e6*2018/858*00060*05" }
];
const NOTA = aim => `Nota: La instalación de este accesorio ha sido realizada según el manual de instalación con referencia original TOYOTA ${aim}.`;
export const BOLAS = [
  { ref: "PW960-0K006", modelo: /HILUX/i, clase: "De brida", aim: "AIM 006 428-4",
    texto: "Instalación de dispositivo de acoplamiento mecánico, comercializado por TOYOTA y fabricado por Brink Towing Systems B.V., con referencia PW960-0K006, clase F, tipo 5733 y con contraseña de homologación E11*55R-01*10041, e instalación de bola comercializada por TOYOTA con referencia PZ408-00551-01, con contraseña de homologación E11*55R-01*5950, clase A50-X, tipo 530097, apto para remolques de ejes centrales y de barra de tracción, incluido en la homologación de tipo del vehículo." },
  { ref: "PW960-60010", modelo: /LAND|LC ?250/i, clase: "Fija", aim: "AIM 006 300-2",
    texto: "Instalación de dispositivo de acoplamiento mecánico, comercializado por TOYOTA y fabricado por BRINK B.V., con referencia PW960-60010, clase A50-X, tipo 40165 y con contraseña de homologación E11*55R-02*12152, apto para remolques de ejes centrales y de barra de tracción. Incluido en la homologación de tipo del vehículo." },
  { ref: "PW960-60012", modelo: /LAND|LC ?250/i, clase: "Desmontable", aim: "AIM 006 302-4",
    texto: "Instalación de dispositivo de acoplamiento mecánico, comercializado por TOYOTA y fabricado por BRINK B.V., con referencia PW960-60012, clase A50-X, tipo 40119 y con contraseña de homologación E11*55R-02*12150, apto para remolques de ejes centrales y de barra de tracción. Incluido en la homologación de tipo del vehículo." },
  { ref: "PW960-42015", modelo: /RAV/i, clase: "Fija", aim: "AIM 006 553-4",
    texto: "Instalación de dispositivo de acoplamiento mecánico, comercializado por TOYOTA y fabricado por Brink Towing Systems B.V., con referencia PW960-42015, clase A50-X, tipo 40240 y con contraseña de homologación E11*55R-02*13086, apto para remolques de ejes centrales y de barras de tracción." },
  { ref: "PW960-42016", modelo: /RAV/i, clase: "Desmontable vertical", aim: "AIM 006 555-3",
    texto: "Instalación de dispositivo de acoplamiento mecánico, comercializado por TOYOTA y fabricado por BRINK TOWING SYSTEMS B.V., con referencia PW960-42016, clase A50-X, tipo 40242 y con contraseña de homologación E11*55R-02*13087, apto para remolques de ejes centrales y de barras de tracción." },
  { ref: "PW960-42009", modelo: /RAV/i, clase: "Fija (RAV4 anterior / PHEV)", aim: "AIM 006 490-1",
    texto: "Instalación de dispositivo de acoplamiento mecánico, comercializado por TOYOTA y fabricado por Brink Towing Systems B.V., con referencia PW960-42009, clase A50-X, tipo 6279 y con contraseña de homologación E11*55R-01*11329, apto para remolques de ejes centrales y de barra de tracción." },
  { ref: "PW960-10017", modelo: /C-?HR/i, clase: "Desmontable vertical", aim: "AIM 005 285-4",
    texto: "Instalación de dispositivo de acoplamiento mecánico, comercializado por TOYOTA y fabricado por Brink B.V., con referencia PW960-10017, clase A50-X, tipo 6960 y con contraseña de homologación E11*55R-02*12049, apto para remolques de ejes centrales y de barras de tracción." },
  { ref: "PZ4L0-H5552", modelo: /PROACE/i, clase: "Fija", aim: "AIM 006 408-1",
    texto: "Instalación de dispositivo de acoplamiento, comercializado por TOYOTA, con referencia PZ4L0-H5552 y contraseña de homologación E24*55R-01*0448, apto para remolques de ejes centrales, incluido en la homologación de tipo del vehículo." },
  { ref: "PW962-0H005", modelo: /AYGO/i, clase: "Portabicicletas (no remolca)", aim: "AIM 006 623-4",
    texto: "Instalación de soporte portabicicletas comercializados por TOYOTA, con referencia PW962-0H005, incluido en la homologación de tipo del vehículo. Dispositivo no apto para remolcar (Instala etiqueta identificativa en portón trasero). Carga vertical máxima: 50kg. Tipificada con el Código de Reforma: 8.52" }
].map(b => ({ ...b, nota: NOTA(b.aim) }));
// Textos del certificado de taller. Lo que va entre **dos asteriscos** sale en negrita.
export const CERT_TALLER = {
  cabecera: ["MANUAL DE REFORMAS EN VEHÍCULOS", "ANEXO III del R.D. 866/2010", "MODELO CERTIFICADO DEL TALLER"],
  intro: "**D. Mario Gregorio de Tejada Muñoz**, expresamente autorizado por la Empresa: **Nimo Gordillo Aljarafe S.L.**, domicilio en Camas (41900), provincia de Sevilla, Avd. Extremadura nº 5 y 7, con teléfono 955982215 y dedicada a la actividad de Reparación de vehículos (Mecánica), con n.º de registro industrial **SE 41038894** y n.º de registro especial (1) **2653**",
  certifica: "Que la mencionada empresa ha realizado la/s reforma/s, y asume la responsabilidad de la ejecución, sobre el vehículo marca **TOYOTA**, tipo **{tipo}**, variante **{variante}**, con contraseña de homologación **{contrasena}** y denominación comercial **{denominacion}**, matrícula **{matricula}** y n.º de bastidor **{bastidor}** de acuerdo con:",
  puntos: ["La normativa vigente en materia de reformas de vehículos.", "Las normas del fabricante del vehículo aplicables a la/s reforma/s llevadas a cabo en dicho vehículo.", "El proyecto técnico de la/s reforma/s, adjunto al expediente."],
  observaciones: "**OBSERVACIONES: (2)**",
  garantia: "Garantizando que se cumple lo previsto en el artículo 6 del Reglamento General de vehículos y, en su caso, en el artículo 9 del Real Decreto 1457/1986, de 10 de enero, por el que se regula la actividad industrial en talleres de vehículos automóviles, de equipos y sus componentes, modificado por 455/2010, de 16 de abril.",
  firma: ["**Firma y sello**", "Fdo.: **Mario Gregorio de Tejada Muñoz**", "Responsable técnico"]
};

// Nombres de pila más comunes (para saber qué parte del nombre es el nombre y cuál los apellidos)
export const NOMBRES_PILA = new Set(["MARIA", "JOSE", "JUAN", "ANTONIO", "MANUEL", "FRANCISCO", "CARMEN", "ANA", "DOLORES", "PILAR", "ISABEL", "LUIS", "JAVIER", "CARLOS", "MIGUEL", "RAFAEL", "PEDRO", "ANGEL", "JESUS", "DAVID", "PABLO", "ROCIO", "JOSEFA", "ANTONIA", "LAURA", "ELENA", "TERESA", "LUCIA", "CRISTINA", "MERCEDES", "ROSARIO", "CONCEPCION", "FERNANDO", "SERGIO", "ALEJANDRO", "ENRIQUE", "RAMON", "VICENTE", "ALBERTO", "JORGE", "DANIEL", "ANDRES", "VICTOR", "IGNACIO", "ALVARO", "ADRIAN", "DIEGO", "RAUL", "IVAN", "RUBEN", "OSCAR", "MARTA", "SARA", "PAULA", "RAQUEL", "SONIA", "BEATRIZ", "SILVIA", "PATRICIA", "NURIA", "MONICA", "INMACULADA", "ENCARNACION", "ANGELES", "AMPARO", "REYES", "GLORIA", "SOLEDAD", "MACARENA", "ESPERANZA", "BONIFACIO"]);
// Empresas: su nombre no se reordena
export const EMPRESA = /\b(S\.?L\.?[UP]?|S\.?A\.?U?|S\.?C\.?|C\.?B\.?|S\.?COOP|SOCIEDAD|ABOGADOS|ASESORES|TRANSPORTES|GR[UÚ]AS|AYUNTAMIENTO|JUNTA|ESTACI[OÓ]N|SERVICIO|INGENIER|AGRO|AUTOS|GESTI|RENTING|KINTO|ARVAL|CAIXA|EXPOSICI|DEMO|HISPALJARAFE|TAXI|MALAVER)\b/i;
const PARTICULAS = new Set(["DE", "DEL", "LA", "LAS", "LOS", "Y", "I", "SAN", "SANTA", "VAN", "VON", "DA", "DOS"]);
const sinTilde = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
// Los documentos traen «NOMBRE APELLIDO1 APELLIDO2»; en la web se guarda y se ve «APELLIDO1 APELLIDO2 NOMBRE»
export function apellidosPrimero(n) {
  const t = (n || "").replace(/\s+/g, " ").trim(); if (!t || EMPRESA.test(t) || /,/.test(t)) return t.replace(/^(.+?),\s*(.+)$/, "$1 $2");
  const w = t.split(" "); if (w.length < 2) return t;
  const pila = x => NOMBRES_PILA.has(sinTilde(x).replace(/^M[ªA]?\.?$/, "MARIA"));
  let g = 0; while (g < w.length - 1 && (pila(w[g]) || (g > 0 && PARTICULAS.has(sinTilde(w[g])) && pila(w[g + 1] || "")))) g++;
  if (!g) {                                           // nombre que no está en la lista: los apellidos son los dos últimos (con sus «de», «del»…)
    const grupos = []; let i = w.length - 1;
    while (i >= 1 && grupos.length < 2) { let j = i; while (j - 1 >= 1 && PARTICULAS.has(sinTilde(w[j - 1]))) j--; grupos.unshift(w.slice(j, i + 1).join(" ")); i = j - 1; }
    g = i + 1; if (g < 1) g = 1;
  }
  return [...w.slice(g), ...w.slice(0, g)].join(" ");
}
// Nombre de pila de un cliente guardado como «APELLIDO1 APELLIDO2 NOMBRE»
export function nombrePila(n) {
  const t = (n || "").replace(/\s+/g, " ").trim(); if (!t || EMPRESA.test(t)) return "";
  const w = t.split(" "); if (w.length < 2) return "";
  const pila = x => NOMBRES_PILA.has(sinTilde(x).replace(/^M[ªA]?\.?$/, "MARIA"));
  let k = w.length; while (k > 1 && pila(w[k - 1])) k--;
  if (k < w.length) return w.slice(k).join(" ");
  let i = 0, grupos = 0; while (i < w.length - 1 && grupos < 2) { while (i < w.length - 1 && PARTICULAS.has(sinTilde(w[i]))) i++; i++; grupos++; }
  return w.slice(i).join(" ");
}
// Si un nombre viene claramente como «Nombre Apellidos» (empieza por un nombre de pila conocido y no acaba en uno), lo pasa a «Apellidos Nombre»
export function ordenNombre(n) {
  const t = (n || "").replace(/\s+/g, " ").trim(), w = t.split(" "); if (w.length < 2 || EMPRESA.test(t)) return t;
  const pila = x => NOMBRES_PILA.has(sinTilde(x).replace(/^M[ªA]?\.?$/, "MARIA"));
  return pila(w[0]) && !pila(w[w.length - 1]) ? apellidosPrimero(t) : t;
}
