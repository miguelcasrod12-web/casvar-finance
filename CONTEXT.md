# CONTEXTO casvar-finance

App: presupuesto quincenal para pareja (Eli y Miguel). HTML + CSS + JS puro (ES Modules), sin frameworks ni build.

## Ambientes
- Repo: casvar-finance.
- Rama de pruebas: QA (en mayúsculas).
- Rama de producción: main.
- Producción web (Cloudflare Workers): https://casvar-finance.miguelcasrod12.workers.dev
- NO tocar main ni desplegar sin pedido explícito.

## Arquitectura
- index.html: solo estructura.
- styles.css: estilos.
- js/config.js: URL y Publishable Key de Supabase.
- js/store.js: persistencia dual (localStorage + Supabase workspace_state id='main') con sync manual y modal de conflicto.
- js/calc.js: reglas de negocio y cálculos.
- js/ui.js: pantallas, modales, filtros y eventos.
- js/auth.js: login y arranque.
- manifest.webmanifest + sw.js + icons/: PWA.

## Reglas de negocio (estilo Odoo/Excel)
- Quincenas manuales: una open (activa) y una draft (borrador).
- Cerrar quincena: bloquea movimientos, calcula sobrante por cuenta, promueve draft a open y crea nuevo draft instanciando gastos fijos.
- Programados (sin cuenta) vs Ejecutados (con cuenta y responsable). Un programado puede tener múltiples ejecutados.
- Gastos fijos: plantillas (many2one) con is_fixed=true; si el nombre no existe, se crea automáticamente.
- 4x1000 (0.4%) automático como gasto separado en cuentas no exentas para gastos ejecutados y transferencias salientes.
- Transferencias entre cuentas no afectan presupuesto.
- Totales: por cuenta, por persona, global; más "Total proyectado".
- Filtros predeterminados:
  - Gastos programados: sin ejecutados.
  - Ingresos programados: sin ejecutados.
  - Todos los ejecutados: sin 4x1000, agrupado por responsable.
- UI: COP con separador de miles en vivo; fecha por defecto hoy; filtros tipo lista; confirmación destructiva con cuenta regresiva de 8s.

## Validación local
- node --check js/*.js
- Servidor local: npx serve .   (o python -m http.server 8000)

## Reglas para el agente
- Leer este archivo primero.
- Abrir solo los archivos necesarios.
- Cambios pequeños y verificables.
- Entregar resumen de cambios y cómo probar.
