# Reglas de lectura de documentos (sin datos de clientes)

## Permiso de circulación (autorización provisional DGT, PDF con texto)
- Campos por etiqueta: `Matrícula:`, `Titular:`, `Modelo:`, `Bastidor:`, `Renting:` (S/N), `Propulsión:`, `CO2:`, `Variante:`, `Versión:`, `Servicio:`.
- Tipo de motor:
  - `Propulsión: ELÉCTRICO` → eléctrico (Cargar al 100 %).
  - `Propulsión: GASOLINA` y CO2 ≤ 60 g/km → enchufable (Cargar al 100 %). Ej.: RAV4 var. AXAP62 (30 g), C-HR var. MAXH21 (51 g).
  - Resto → híbrido/gasolina normal.
- Variante `XEKM…` = C-HR+ eléctrico (el permiso pone solo "TOYOTA C-HR").
- Renting (KINTO, ARVAL, CaixaRenting…): el permiso NO llega en PDF. Llega por correo postal junto con las placas.
  - La ficha se crea con la OR. Tipo renting detectado por la OR (pendiente de que Eva explique cómo distinguir DEMO, EXPO, SUSTITUTIVO, KINTO RENT, ARVAL…).
  - Check "Paquete postal recibido (permiso + placas)": hasta entonces → "Esperando paquete postal"; después → matrícula (la teclea Miguel) en azul "Placas en oficina".
  - El día de la entrega Miguel puede escanear el permiso y adjuntarlo a la ficha.

## OR / presupuesto / documento interno (Hispaljarafe, sistema TDN)
- Nº OR: `TDN-26 NNNNN` → guardar `NNNNN`.
- Bastidor: tras `N° BASTIDOR:`; validar 17 caracteres (hay casos de 16: avisar y cruzar con el permiso).
- Modelo/versión: línea tras `MARCA - MODELO - VERSIÓN`. Si contiene `Plug-in` → enchufable; `Electric`/`bZ4X`/`C-HR+` → eléctrico; `Hybrid 48V` = mild hybrid (no carga).
- Formatos vistos:
  1. PRESUPUESTO 5 págs (con texto): la hoja buena es la que contiene `N° BASTIDOR` (pág. 2).
  2. Documento interno – almacén, 1 pág (con texto).
  3. ORDEN DE REPARACIÓN 11 págs (con texto; copias concesionario/cliente): usar la 1ª hoja con `N° BASTIDOR`. Cliente real en "CLIENTE (contacto de referencia)"; el de facturación es el concesionario. Operaciones: texto en líneas con prefijo `D` antes de `N° OPERACIÓN`, etiquetas PREENTREGA / ACCESORIO n.
  4. Impresos como imagen (Laura, Eva): OCR en español a 300 ppp; 11/11 bastidores y nº OR leídos bien.
- Operaciones: cada `N° OPERACIÓN` → línea con número + descripción. `PREENTREGA …` contiene el comercial; el resto son accesorios/trabajos (MARCACAR, PROTECTOR…, ALFOMBRILLAS…, ENGANCHE/BOLA…).
- Comercial dentro de la operación de preentrega: tokens GEMA, FRAN, PAYAN, JAIME, PABLO RIVERA, JAVIER NEYRA, "RENTING …", MALAVER = empresa de taxis → la OR se asocia al taxi (pestaña Taxis, check OR) por bastidor.
- Bola/enganche en operaciones → preguntar a Miguel "¿Se homologa?" (Sí/No). Solo si dice Sí pasa a Homologaciones.
- Duplicados: mismo nº OR subido dos veces → avisar y no crear otra ficha.
