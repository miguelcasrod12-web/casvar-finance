# Presupuesto Familiar · Eli & Miguel (v0.1)

Aplicación web responsive (mobile-first) para gestionar el presupuesto quincenal de una pareja, construida con HTML, CSS y JavaScript puro (ES Modules), sin frameworks ni build step, con persistencia en `localStorage`.

## Características implementadas en v0.1
- **Quincenas manuales**: Una quincena `open` (activa) y una `draft` (borrador). Al cerrar la activa, se bloquea, calcula sobrantes por cuenta, promueve el borrador a activa y crea un nuevo borrador instanciando los gastos fijos (`is_fixed = true`).
- **Programado vs. Ejecutado**: Gastos e ingresos programados sin cuenta; movimientos reales unificados en `Repo.state.movements` con `type: gasto | ingreso | transferencia`, responsable (`responsible_id`) y trazabilidad (`created_by`). Múltiples ejecuciones por programado.
- **Estados dinámicos**: `borrador`, `activo`, `precerrado`, `cerrado` y progreso `pendiente`, `parcial`, `completo`, `excedido`.
- **4x1000 automático**: Aplicado a gastos ejecutados y transferencias salientes desde cuentas no exentas, como gasto separado (`is_tax = true`, `related_movement_id`).
- **Transferencias**: Entre cuentas de cualquier propietario, sin afectar el presupuesto de gastos/ingresos; se registran desde el mismo formulario de movimientos.
- **Historial**: Quincenas cerradas en solo lectura con opción de desbloquear con confirmación.
- **Datos demo**: Botón para cargar y borrar datos de prueba.

## Cómo abrir localmente
Como utiliza `type="module"`, simplemente ábrelo con un servidor estático local:
```bash
# Opción 1: Python
python3 -m http.server 8000

# Opción 2: Node
npx serve .
```
Luego visita `http://localhost:8000`.

## Cómo subir a GitHub Pages
1. Crea un repositorio en GitHub y sube `index.html` y `README.md`.
2. Ve a **Settings → Pages**.
3. En **Source**, selecciona la rama `main` y la carpeta `/ (root)`.
4. Guarda y accede a la URL pública generada.

## Migración futura a Supabase
La persistencia está encapsulada en el objeto `Repo` (en `localStorage`). Para migrar a Supabase:
1. Reemplaza `Repo.load()` y `Repo.save()` por consultas `supabase.from(...).select/insert/update/delete`.
2. Agrega Supabase Auth (Google OAuth o email/contraseña) para reemplazar el selector local de `Eli` / `Miguel`.
3. Activa políticas RLS para que ambos perfiles compartan el mismo workspace.
