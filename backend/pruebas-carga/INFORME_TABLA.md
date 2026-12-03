# Pruebas de carga, estrés y DoS — resultados (insumo del informe consolidado)

> **Plantilla por llenar.** Las celdas vacías (`___`) se completan con las corridas del equipo, ejecutadas en
> su propia máquina siguiendo `README.md`. Fuente de cada número: `resultados/*.json`
> (`http_req_duration → p(95)`, `http_req_failed → value`, `http_reqs → count`).

Herramienta: k6 versión `___` · JMeter versión `___`. Fecha de ejecución: `___`. **Todo contra `localhost`.**
Equipo de la corrida (CPU / RAM / SO): `___`. Base: `init.sql` + `seed.sql` + `sql/seed-carga.sql`.

## Tabla de resultados

| # | Escenario | VUs | Duración | Peticiones | p95 | % errores | Hallazgos |
|---|---|---|---|---|---|---|---|
| 1 | Smoke | 1 | 30 s | ___ | ___ | ___ | ___ |
| 2 | Carga normal (40 estudiantes + 1 docente) | 41 | ~5,5 min | ___ | ___ | ___ | ___ |
| 3 | Pico de apertura de quiz | 40 simultáneos | ___ | ___ | ___ (preguntas ___ / envío ___) | ___ | ___ |
| 4 | Estrés (20→300) | hasta 300 | ~8,5 min | ___ | ___ | ___ | ___ |
| 5 | DoS local (4 ataques + sonda) | hasta ___ | ~3 min 10 s | ___ | ___ (sonda `/health` ___) | ___ | ___ |
| 6 | JMeter (carga y pico) | ___ | ___ | ___ | ___ | ___ | ___ |

### 4. Estrés por escalón (VUs objetivo → p95)

| Escalón (VUs) | p95 | media | % errores |
|---|---|---|---|
| 20 | ___ | ___ | ___ |
| 40 | ___ | ___ | ___ |
| 80 | ___ | ___ | ___ |
| 120 | ___ | ___ | ___ |
| 160 | ___ | ___ | ___ |
| 200 | ___ | ___ | ___ |
| 300 | ___ | ___ | ___ |

Escalón donde el p95 supera 500 ms o aparecen errores: `___`.

### 5. DoS local — qué se ataca y qué debería pasar según el código

| Ataque | Qué se hace | Esperado (por el código) | Resultado |
|---|---|---|---|
| A. Inundación | 300 req/s durante 1 min a `GET /decks` sin sesión | La sonda `/health` sigue en 200 y 0 respuestas 5xx | ___ |
| B. Fuerza bruta a `/auth/google` | 60 intentos con token inválido desde una IP | 20 primeros 400/401 y el resto 429 (`RATE_LIMIT_AUTH_MAX=20`) | ___ |
| C. PDF concurrente | 20 VUs exportando PDF de mazo y de quiz (pdf-lib) 45 s | Respuestas 200 y el servicio sigue respondiendo | ___ |
| D. Cuerpo gigante | 5 peticiones con cuerpo de 1 MB | 413 (límite de `express.json()`) | ___ |

## Puntos a verificar (salen de leer el código, no de una medición)

1. **Límites por IP.** `GET /users/:id`, `GET /students/:id/context`, `POST /decks/:id/cards` y `/aportes` tienen
   cada uno un límite de 300 solicitudes por 15 min por IP (`/reports`: 30; `/admin`: 100; `/auth`: 20 fallidas).
   Si los estudiantes comparten IP (red del salón o NAT de la universidad), comparten ese contador. El front llama
   a `GET /users/:id` al restablecer la sesión (`AuthProvider.jsx`). Confirmar con la docente desde qué red entran
   y, si es una sola IP, valorar subir el límite o limitar por usuario autenticado (`keyGenerator`).
   `app.js` ya declara `trust proxy 1`, así que en Render la IP vista es la del cliente.
2. **Pool de PostgreSQL.** `src/config/db.js` no define `max`: `pg` usa 10 conexiones por defecto. Si el estrés
   muestra latencia alta, probar con un `max` mayor antes de atribuirla al pool.
3. **Control de tiempo del quiz.** `fecha_inicio` y `tiempo_empleado_seg` los informa el cliente (decisión del
   2026-10-07, limitación conocida); la prueba de pico no la cubre.

## Limitaciones a declarar en el informe

- **El local mide el código del backend y la base, no la capacidad real de Render y Supabase.** Los números sirven
  como comparación relativa (antes y después de un cambio), no como garantía para producción.
- k6, el backend y PostgreSQL corren en la misma máquina: compiten por CPU y no hay latencia de red.
- La base de prueba es pequeña (6 tarjetas aprobadas en el mazo del quiz, ~68 usuarios); con miles de filas los
  tiempos de las consultas serán mayores.
- No se cubre Slowloris (conexiones lentas), ni la carga sobre las rutas con límite por IP (se evitan a propósito
  para no mezclar 429 con tiempos reales).
- Despliegue (Render/Supabase): solo se permitiría un smoke o una carga muy ligera sobre un entorno de pruebas
  separado y con aviso previo; estrés y DoS son solo locales.
