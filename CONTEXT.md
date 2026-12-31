# CONTEXT.md — casvar-finance

## Resumen del proyecto (5 líneas)
1. App web/PWA de presupuesto quincenal para una pareja (Eli y Miguel), hecha con HTML, CSS y JavaScript puro (ES Modules), sin frameworks ni build step.
2. Gestiona cuentas por propietario, ingresos y gastos programados vs. ejecutados, transferencias, plantillas de gasto fijo y cierre/historial de quincenas.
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
| `js/store.js` | Objeto `Repo` (estado global en memoria). Define `createEmptyState()`, carga/guardado en `localStorage`, y sincronización con Supabase (`loadFromCloud`, `pushCloud`, `syncFromCloud`, cola de push, detección de conflicto, `replaceAll`, `reset`). |
| `js/calc.js` | Lógica de negocio y cálculos: saldos por cuenta, estados de programados, totales globales/por persona, 4x1000 automático (`maybeCreateTax`), instanciación de gastos fijos, cierre y desbloqueo de quincenas. |
| `js/ui.js` | Toda la UI: navegación, vistas (Quincena, Cuentas, Historial, Config), tabs, filtros, modales CRUD, máscara de montos, confirmaciones y binding de eventos. |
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
- **Programado**: plan sin cuenta; tiene `programmed_amount`. **Ejecutado**: movimiento real con cuenta, responsable, fecha, `created_by` y trazabilidad. Un programado admite **múltiples ejecuciones** (parciales).
- Estados calculados de ejecución: `pendiente` (nada ejecutado), `parcial` (< programado), `completo` (= programado), `excedido` (> programado).
- Se permiten gastos e ingresos esporádicos sin programado asociado.

### 4x1000
- Se genera automáticamente un gasto separado (`is_tax = true`, `related_executed_id`) en cuentas **no exentas** sobre gastos ejecutados y transferencias salientes.
- Tasa configurable por cuenta (por defecto `0.004` = 0,4 %), redondeo al peso. La cuenta exenta no genera impuesto.
- Al deshacer un gasto o una transferencia, se elimina también su 4x1000 asociado.
- El estado "Todos los ejecutados" excluye el 4x1000 por defecto (`sin_4x1000`), pero existe filtro para verlo.

### Transferencias
- Mueven saldo entre cuentas de cualquier propietario; **no** afectan el presupuesto de gastos/ingresos.
- La cuenta origen debe ser distinta de la destino. Pueden generar 4x1000 en la cuenta origen si no está exenta.
- El responsable y `created_by` de una transferencia es el usuario actual.

### Filtros predeterminados
- Gastos programados: **sin ejecutados**.
- Ingresos programados: **sin ejecutados**.
- Todos los ejecutados: **sin 4x1000**, con filtros adicionales por persona (`responsable`), tipo (gasto/ingreso/ambos) y 4x1000.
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
- **Fechas**: se almacenan como `YYYY-MM-DD` (`todayISO`); los campos de fecha usan `<input type="date">` y por defecto la fecha de hoy. El `updated_at` de sincronización es ISO completo.
- **Many2one**: selector/autocompletado con `<datalist>` para conceptos y descripciones, reutilizando valores existentes; al programar gasto, reutiliza o crea la plantilla por nombre normalizado (sin distinguir mayúsculas/espacios).
- **Confirmación destructiva**: los borrados usan un modal con **cuenta regresiva de 8 s** (`showDeleteConfirmModal`) antes de habilitar el botón. Las acciones administrativas masivas (cargar demo, borrar todo) exigen escribir una palabra exacta (`showTypedConfirmModal`).
- **Filtros**: controles tipo select/listas con valor por defecto; la barra de tabs maneja las secciones de la quincena.
- **Navegación**: cuatro vistas principales (`Quincena`, `Cuentas`, `Historial`, `Config`) con nav de escritorio y móvil; la vista de Plantillas existe en código pero ya no está en el menú.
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
