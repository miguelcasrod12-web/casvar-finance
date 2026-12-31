# CONTEXT.md — casvar-finance

## Resumen del proyecto (5 líneas)
1. App web/PWA de presupuesto quincenal para una pareja (Eli y Miguel), hecha con HTML, CSS y JavaScript puro (ES Modules), sin frameworks ni build step.
2. Gestiona cuentas por propietario, ingresos y gastos programados, movimientos ejecutados unificados (gasto, ingreso y transferencia), plantillas de gasto fijo y cierre/historial de quincenas.
3. La persistencia es dual: `localStorage` para modo local/offline y Supabase para sincronización en la nube.
4. Aplica automáticamente el 4x1000 (0,4 %) como gasto separado en cuentas no exentas, tanto en gastos ejecutados como en transferencias salientes.
5. Es una PWA instalable (manifest + service worker) desplegada como assets estáticos; el código vive en la rama QA y main es producción.

## Mapa de archivos y responsabilidad

| Archivo / carpeta | Responsabilidad |
|---|---|
| `index.html` | Único HTML: estructura mínima, contenedores (`#authRoot`, `#appShell`, `#app`, `#modalRoot`, `#toastRoot`) y carga de `styles.css` + `js/main.js` como módulo. |
| `styles.css` | Todo el diseño responsive mobile-first: variables de tema, header, navegación, tarjetas, KPIs, modales, badges y toasts. |
| `js/main.js` | Punto de entrada: inyecta los hooks reales (toast, render, sync, etc.), llama a `boot()` y registra el service worker. |
| `js/config.js` | Configuración: URL y Publishable Key de Supabase embebidas, `LOCAL_KEY`, `CLOUD_STATE_ID`, `SCHEMA_VERSION`, y detección de modo local/admin (`?local=1`, `?admin=1`). |
| `js/store.js` | Objeto `Repo` (estado global en memoria). Define `createEmptyState()`, `migrateState()` (convierte el modelo antiguo `executed_expenses`/`executed_incomes`/`transfers` a `movements`), carga/guardado en `localStorage`, y sincronización con Supabase (`loadFromCloud`, `pushCloud`, `syncFromCloud`, cola de push, detección de conflicto, `replaceAll`, `reset`). |
| `js/calc.js` | Lógica de negocio y cálculos sobre `Repo.state.movements`: saldos por cuenta, estados de programados, totales globales/por persona, 4x1000 automático (`maybeCreateTax`), instanciación de gastos fijos, cierre y desbloqueo de quincenas. |
| `js/ui.js` | Toda la UI: navegación, vistas de pantalla completa (Inicio, Cuentas, Programados, Movimientos, Cuenta del usuario), filtros, modal unificado de movimientos (`showMovementModal`), CRUD de programados/cuentas/plantillas, máscara de montos, confirmaciones y binding de eventos. |
| `js/auth.js` | Autenticación y arranque: pantalla de login/setup, login email/contraseña con Supabase, validación de miembro en `app_members`, carga de estado en nube y logout. |
| `js/seed.js` | Datos demo realistas (`buildDemoState`) para probar la app o cargar desde Config. |
| `js/utils.js` | Utilidades pequeñas: `uid`, `todayISO`, `formatCOP`. |
| `js/hooks.js` | Objeto de hooks con funciones no-op que `main.js` conecta a `ui.js`, para evitar dependencias circulares. |
| `manifest.webmanifest` | Metadatos PWA (nombre, icono, standalone, colores, orientación). |
| `sw.js` | Service worker con caché *network-first* y respaldo offline de los archivos del shell. |
| `icons/icon.svg` | Icono de la app (fondo azul con `$`). |
| `wrangler.jsonc` | Configuración de despliegue en Cloudflare Workers/Pages sirviendo el directorio raíz como assets. |
| `readme.md` | Documentación original (v0.1, algo desactualizada respecto al código actual v0.2). |
| `.wrangler/` | Caché local de Wrangler (cuenta de Cloudflare); no es código de la app. |
| `.git/` | Metadatos del repositorio (ramas `QA` y `main`, remoto en GitHub). |

No existen `package.json`, tests ni build step: todo se sirve directamente.

## Reglas de negocio clave

### Quincenas
- Una quincena **activa** (`open`) y una en **borrador** (`draft`); las cerradas quedan `closed` en solo lectura.
- Los estados de ciclo de vida de un programado (`borrador`, `precerrado`, `cerrado`) son **derivados**; el único estado almacenado de la quincena es `open` / `draft` / `closed`.
- **Cerrar quincena activa**: bloquea movimientos, calcula el sobrante real por cuenta (`opening + ingresos - gastos - transferencias salientes + transferencias entrantes`), copia ese sobrante como saldo de apertura de la siguiente, promueve el borrador a activa y crea un nuevo borrador instanciando los gastos fijos (`is_fixed = true`).
- **Desbloquear** una cerrada la devuelve a `open`; si había otra activa, esa pasa a `draft`.
- Los gastos fijos se copian al borrador al cerrar una quincena o al crear una quincena nueva cuando ya existe una activa.

### Programado vs. ejecutado
- **Programado**: plan sin cuenta; tiene `programmed_amount`. **Movimiento (ejecutado)**: registro real en la colección única `Repo.state.movements`, con `type: 'gasto' | 'ingreso' | 'transferencia'`, monto, fecha, responsable, `created_by` y trazabilidad. Un programado admite **múltiples ejecuciones** (parciales).
- **Modelo único de movimiento**: gasto usa `source_account_id` (resta de esa cuenta); ingreso usa `destination_account_id` (suma a esa cuenta); transferencia usa ambos (`source_account_id` → `destination_account_id`). Las referencias al programado son `programmed_expense_id` / `programmed_income_id`; el 4x1000 es un gasto separado con `is_tax: true` y `related_movement_id` apuntando al movimiento que lo generó.
- Estados calculados de ejecución: `pendiente` (nada ejecutado), `parcial` (< programado), `completo` (= programado), `excedido` (> programado).
- Se permiten gastos e ingresos esporádicos sin programado asociado.
- Los 4x1000 de gastos y transferencias se crean con el mismo modelo (`type: 'gasto'`, `is_tax: true`). Al deshacer el movimiento original se elimina también su 4x1000.

### 4x1000
- Se genera automáticamente un gasto separado (`is_tax = true`, `related_movement_id`) en cuentas **no exentas** sobre gastos ejecutados y transferencias salientes.
- Tasa configurable por cuenta (por defecto `0.004` = 0,4 %), redondeo al peso. La cuenta exenta no genera impuesto.
- Al deshacer un gasto o una transferencia, se elimina también su 4x1000 asociado.
- La vista **Movimientos** oculta el 4x1000 por defecto (interruptor "Mostrar 4x1000" para verlo).

### Transferencias
- Mueven saldo entre cuentas de cualquier propietario; **no** afectan el presupuesto de gastos/ingresos.
- La cuenta origen debe ser distinta de la destino. Pueden generar 4x1000 en la cuenta origen si no está exenta.
- El responsable y `created_by` de una transferencia es el usuario actual.
- Se registran desde el mismo formulario unificado de movimientos, eligiendo el tipo `Transferencia`.

### Filtros predeterminados
- Gastos programados: **sin ejecutados**.
- Ingresos programados: **sin ejecutados**.
- **Movimientos** (vista de pantalla completa; reemplaza a "Todos los ejecutados" y la pestaña independiente de Transferencias fue eliminada): por defecto **oculta los 4x1000**, con filtros múltiples tipo chips para persona (`responsable`), cuenta y tipo (gasto/ingreso/transferencia), más interruptor "Mostrar 4x1000". Dentro de cada filtro se pueden seleccionar varias opciones a la vez (OR); entre filtros se combinan (AND). El selector de cuentas es dinámico: muestra solo las cuentas de las personas seleccionadas y descarta selecciones de cuentas que dejen de aplicar. El filtro por cuenta incluye transferencias donde la cuenta sea origen o destino.
- En móvil (`< 640px`) el panel de filtros de Movimientos es colapsable: un botón "Filtros (n)" lo abre/cierra y muestra el número de filtros activos; los chips tienen área táctil ampliada y hay opción "Limpiar". En escritorio el panel se muestra siempre.
- En móvil (`< 768px`) las acciones principales de la quincena se agrupan en un botón flotante `+` abajo a la derecha (con fondo para cerrar): Registrar gasto, Registrar ingreso, Transferir y Programar. "Programar" se despliega en un submenú con `Ingreso` y `Gasto` como dos burbujas adicionales apiladas a la izquierda de la burbuja principal y ~15-20% más pequeñas; cada opción abre el modal de programación correspondiente. El FAB se muestra en Inicio, Programados y Movimientos. Los botones equivalentes del encabezado se mantienen en escritorio.
- En móvil (`< 640px`) las 6 tarjetas KPI de totales de la quincena se muestran en cuadrícula de 2 columnas × 3 filas, con tipografía y padding reducidos. Las tarjetas son: Total disponible, Ingresos Ejecutados, Gastos Ejecutados, Ingresos Programados, Gastos Programados y Total proyectado; estas dos últimas usan los programados sin movimientos asociados. Cada pareja tiene estilo propio: totales en azul, ejecutados en verde y programados en morado. En escritorio (`>= 1024px`) las 6 tarjetas quedan en una sola fila de 6 columnas; no hay tarjetas de dos valores ni notas `kpi-sub`.
- Cada KPI del inicio es clicable y navega filtrado: Total disponible → Cuentas; Ingresos Ejecutados → Movimientos tipo ingreso; Gastos Ejecutados → Movimientos tipo gasto con 4x1000 visible; Ingresos Programados → Programados filtrado a ingresos; Gastos Programados → Programados filtrado a gastos; Total proyectado → Programados (todos).
- Cuentas: filtro por propietario (`all` / `eli` / `miguel`); los botones de "Total Eli / Total Miguel" navegan a Cuentas con dicho filtro.
- En modales de ejecución, las cuentas se filtran por el responsable seleccionado.

### Totales
- Por cuenta: saldo inicial/apertura, ingresos, gastos (incluye 4x1000), transferencias y **disponible real**.
- Por persona (propietario de cuentas): ingresos, gastos y disponible real.
- Globales: disponible, ingresos y gastos ejecutados.
- **Total proyectado** (`calcQuincenaTotals.totalProyectado`): ingresos ejecutados + ingresos programados sin ejecutar − gastos ejecutados − gastos programados sin ejecutar. **Regla confirmada por negocio:** es intencional que mida **solo la quincena actual**; **no** debe incluir el saldo de apertura/acumulado ni el `globalDisponible`.

### Plantillas y cuentas
- Plantillas de gasto (`expense_templates`) con `is_fixed`, monto default y cuenta sugerida. Comportamiento **many2one**: al programar un gasto con un nombre existente se reutiliza la plantilla; si no existe, se crea automáticamente.
- Cuentas con propietario (`owner_id`), saldo inicial, tasa e `is_exempt`.
- Perfiles fijos `eli` y `miguel`. En nube el miembro se resuelve desde `app_members` por `user_id` (mapeo por `display_name`).

## Convenciones UI

- **Montos en COP**: formato `$ 1.234.567` con separador de miles mediante `formatCOP`; los inputs de monto usan máscara en vivo de miles (`formatThousands`/`parseCOPInput`) y `inputmode="numeric"`.
- **Formulario único de movimientos**: el tipo de movimiento (`Gasto`, `Ingreso`, `Transferencia`) define los campos de cuenta y el efecto sobre saldos; en ejecuciones de programados el tipo queda fijado.
- **Fechas**: las quincenas usan `YYYY-MM-DD` con `<input type="date">`. Los movimientos (`executed_at`) almacenan fecha y hora local de Colombia como `YYYY-MM-DDTHH:mm` (helper `nowLocalDateTime`), usan `<input type="datetime-local">` y se muestran como `DD/MM/YYYY HH:mm` con `formatDateTime`; los registros antiguos solo-fecha se muestran con `00:00`. La fecha/hora actual se calcula en zona `America/Bogota` para evitar que UTC adelante el día en la noche. El `updated_at` de sincronización es ISO completo.
- **Many2one**: selector/autocompletado con `<datalist>` para conceptos y descripciones, reutilizando valores existentes; al programar gasto, reutiliza o crea la plantilla por nombre normalizado (sin distinguir mayúsculas/espacios).
- **Confirmación destructiva**: los borrados usan un modal con **cuenta regresiva de 8 s** (`showDeleteConfirmModal`) antes de habilitar el botón. Las acciones administrativas masivas (cargar demo, borrar todo) exigen escribir una palabra exacta (`showTypedConfirmModal`).
- **Filtros**: controles tipo select/listas con valor por defecto; las secciones se acceden desde la navegación principal, sin pestañas internas.
- **Tarjetas externas y detalle**: en Cuentas, Programados y Movimientos la tarjeta muestra solo resumen (dos líneas en cuentas; descripción + programado/ejecutado y barra mínima inferior en programados; descripción + valor y fecha/cuenta en movimientos). Al hacer clic o pulsar Enter/Espacio se abre un modal de detalle; las acciones (editar, ejecutar/registrar, eliminar/deshacer) viven dentro del modal. Movimientos usa color por tipo: verde ingreso, rojo gasto, blanco transferencia y morado 4x1000. Programados usa color por tipo (verde ingreso/rojo gasto) y un punto de estado arriba a la izquierda (gris borrador, rojo pendiente/excedido, amarillo parcial, verde completo); la barra de progreso queda pegada al borde inferior.
- **Navegación**: ya no hay pestañas internas; las secciones son vistas de pantalla completa. En escritorio y móvil el menú apunta a `Inicio`, `Cuentas`, `Programados`, `Movimientos` y `Cuenta`. En móvil la barra inferior usa nombres cortos: `Cuentas`, `Prog.`, `Inicio`, `Mov.` y `Cuenta`. **Inicio** (`route: 'inicio'`) muestra el encabezado de la quincena, los 6 KPIs, los últimos 10 movimientos (sin 4x1000) y un botón "Ver más" que navega a Movimientos. **Programados** agrupa Gastos programados, Ingresos programados y el Borrador, con filtros `Todos`/`Gastos`/`Ingresos`. **Cuenta** (`route: 'cuenta'`) es del usuario (perfil, usuario actual/cierre de sesión, Configuración y Historial); las cuentas bancarias están en **Cuentas**. La vista de Plantillas existe en código pero ya no está en el menú. La vista de **Movimientos** tiene botones de encabezado "Registrar Gasto", "Registrar Ingreso" y "Transferencia".
- **Responsive mobile-first**, iconografía con emojis, toasts para feedback, badges para estado/ciclo, tarjetas y KPIs.
- **Auth**: email/contraseña con Supabase; alternativa "usar solo en este dispositivo" con `?local=1`.
- **Modo admin**: `?admin=1` o modo local habilita botones de demo/borrado; en nube afectan a ambos usuarios.
- **Sincronización**: indicador de estado (guardando/conflicto/error/sincronizado); ante conflicto se pregunta si recargar de la nube o sobrescribir con cambios locales.

## Flujo Git y despliegue

- Rama de trabajo/pruebas: **QA** (en mayúsculas). Rama de producción: **main**.
- Se trabaja en QA y se integra a main por *fast-forward* solo cuando el usuario lo pida.
- **No tocar main sin pedido explícito.**
- **No hacer push ni desplegar sin pedido explícito.**
- Producción web (Cloudflare Workers): https://casvar-finance.miguelcasrod12.workers.dev
- Despliegue configurado con `wrangler.jsonc` (assets del directorio raíz). No ejecutar `wrangler deploy` por iniciativa propia.
- Cambios pequeños y verificables; entregar resumen de cambios y cómo probar.
- Validación local sugerida: `node --check js/*.js` y servidor estático (`npx serve .` o `python -m http.server 8000`).
