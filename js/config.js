// Configuración pública de la app (sin contraseñas ni datos de clientes)
export const SUPA_URL = "https://xsjisbnupgzkjyqaltvy.supabase.co";
export const SUPA_KEY = "sb_publishable_5efg6z6JZIIGl86ULjB_Tg_DN8QFFjx";

// Personas que aparecen en la pantalla de bienvenida
export const USUARIOS = [
  { email: "manuel@preentregas.app",   nombre: "Manuel",            ini: "M",  pin: true,  d: "App" },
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

export const TIPOS = [["entrega", "VN"], ["renting", "Renting"], ["taxi", "Taxi"], ["expo", "Expo"], ["demo", "Demo"], ["sustitutivo", "Sustitutivo"]];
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
