# Pruebas de carga, estrés y DoS (k6 + JMeter) — SOLO LOCAL

Carpeta sugerida en el repo del backend: `backend/pruebas-carga/`. **k6 y JMeter son herramientas aparte
(binarios): no van en `package.json`.** Cada escenario es un script JS de k6; k6 simula N usuarios virtuales
(VUs) haciendo peticiones y mide tiempos y errores.

```
pruebas-carga/
├── k6/
│   ├── lib/common.js     # JWT, candado "solo local", creación del quiz de prueba
│   ├── smoke.js          # 1. Smoke: 1 VU, 30 s
│   ├── carga-40.js       # 2. Carga normal: 40 estudiantes + 1 docente, ~5,5 min
│   ├── pico-quiz.js      # 3. Pico de apertura de quiz: 40 estudiantes a la vez
│   ├── estres.js         # 4. Estrés: escalones 20→300 VUs, ~8,5 min
│   └── dos-local.js      # 5. DoS local: inundación, fuerza bruta, PDF concurrente, cuerpo gigante
├── jmeter/walking-dictionary.jmx   # Plan JMeter equivalente (carga, pico y 2 grupos de DoS deshabilitados)
├── scripts/resumen.mjs             # arma la tabla del informe desde resultados/*.json (lo usa el CI)
├── sql/seed-carga.sql              # 60 estudiantes de carga (usuario e inscripción 1001..1060)
├── sql/limpiar-carga.sql           # borra lo que dejan las pruebas
└── resultados/                     # aquí salen los --summary-export de k6 y los .jtl de JMeter
```

## Por qué solo en local

Render y Supabase prohíben pruebas de estrés o DoS sin autorización: el tráfico pasa por infraestructura
compartida de terceros y pueden bloquear la IP o suspender la cuenta. Por eso:

- `carga-40`, `pico-quiz`, `estres` y `dos-local` llaman a `asegurarLocal()` y **se niegan a correr** si
  `BASE_URL` no es `localhost`/`127.0.0.1`. El plan JMeter hace lo mismo en el `setUp` (si `HOST` no es local,
  detiene la prueba).
- Solo `smoke.js` admite otro host, y únicamente un **entorno de pruebas separado, con aviso previo**
  (pocos VUs, pocos minutos).

> **Limitación a declarar en el informe:** el local mide el código del backend y la base, pero **no** la capacidad
> real de Render y Supabase. Los números sirven como comparación relativa (antes/después de un cambio), no como
> garantía para producción. Además, k6, el backend y PostgreSQL comparten la misma máquina y compiten por CPU.

## 1. Preparar el entorno local

Hace falta PostgreSQL con `init.sql` + `seed.sql` (el seed trae el curso 1, la docente Ana con id 1 y el mazo 1
con 6 tarjetas `revisado_docente`, que el quiz necesita para generar preguntas).

**Opción A — Docker (repo infra):** `docker compose up -d` y luego
```bash
docker exec -i walking_dictionary_db psql -U "$DB_USER" -d "$DB_NAME" < sql/seed-carga.sql
```
**Opción B — backend con `npm start` y PostgreSQL propio:**
```bash
psql "$DATABASE_URL" -f ../init.sql -f ../seed.sql -f sql/seed-carga.sql
cd .. && npm ci   # carpeta backend
```
Variables del backend (como en `funcionales.yml`; `JWT_SECRET` debe ser el MISMO que recibe k6):
```bash
export DB_HOST=localhost DB_PORT=5432 DB_USER=... DB_PASSWORD=... DB_NAME=walking_dictionary
export PORT=5000 JWT_SECRET=<mínimo 32 caracteres> DISABLE_AUTH=false
export GOOGLE_CLIENT_ID=ci.apps.googleusercontent.com CORS_ORIGINS=http://localhost:3000
export RATE_LIMIT_AUTH_MAX=20            # déjelo en 20: dos-local.js (ataque B) comprueba que bloquea
export RATE_LIMIT_REPORTES_MAX=1000 RATE_LIMIT_ADMIN_MAX=1000
export RATE_LIMIT_GLOBAL_MAX=1000000     # OBLIGATORIO: por defecto es 1000 por IP cada 15 min (ver nota)
npm start
```
> **Límite global por IP (OWASP H-07).** Desde `develop` el backend rechaza con 429 a la IP que pase de
> `RATE_LIMIT_GLOBAL_MAX` (1000) solicitudes en 15 min. Todos los VUs salen de una sola IP, así que sin subir
> esa variable las pruebas reciben 429 a los pocos segundos y no miden nada. Para medir capacidad se sube a
> 1000000; para ver qué pasaría con el valor real de producción corra `carga-40` SIN esa variable (en el CI es
> la variante `carga-40-limites-reales`). Un % alto de errores en esa variante es un hallazgo del informe: si
> los 40 estudiantes salen por la misma IP pública, comparten esas 1000 solicitudes.

El login real es con Google (interactivo), así que los VUs **firman el JWT** igual que
`AutenticacionService.emitirSesion` (HS256 con `id_usuario`, `email`, `rol`), como ya hacen las pruebas funcionales.

## 2. Ejecutar (desde `pruebas-carga/`)

Instale k6 desde https://grafana.com/docs/k6/latest/set-up/install-k6/ (`k6 version` para comprobar).
```bash
export JWT_SECRET=<el mismo del backend>
k6 run -e JWT_SECRET=$JWT_SECRET --summary-export=resultados/smoke.json    k6/smoke.js
k6 run -e JWT_SECRET=$JWT_SECRET --summary-export=resultados/carga-40.json k6/carga-40.js
k6 run -e JWT_SECRET=$JWT_SECRET --summary-export=resultados/pico-quiz.json k6/pico-quiz.js
k6 run -e JWT_SECRET=$JWT_SECRET --summary-export=resultados/estres.json   k6/estres.js
k6 run -e JWT_SECRET=$JWT_SECRET --summary-export=resultados/dos-local.json k6/dos-local.js
```
Parámetros opcionales (`-e NOMBRE=valor`): `VUS` (carga/pico), `SUBIDA`/`SOSTENIDO`/`BAJADA` (carga),
`APERTURA_SEG`, `PENSAR_MIN`/`PENSAR_MAX` (pico), `PASO` y `ESCALONES` (estrés, p. ej. `20,40,80`),
`RPS` y `VUS_PDF` (DoS), `BASE_URL`.

**Reinicie el backend entre `dos-local` y cualquier otra prueba**: el ataque B deja bloqueada la IP en el
limitador de `/auth` (contador en memoria). Al terminar, `psql ... -f sql/limpiar-carga.sql` borra los quices y
estudiantes de carga.

### Qué hace cada escenario

| # | Escenario | Qué simula | Pasa si… |
|---|---|---|---|
| 1 | Smoke | 1 VU recorre los endpoints principales (invitado, estudiante, docente) | 100 % de checks, errores < 1 %, p95 < 800 ms |
| 2 | Carga 40 | 40 estudiantes (mezcla ponderada: quices 35 %, mazos 25 %, diccionario 20 %, detalle 10 %, repaso SM-2 10 %) + 1 docente | errores < 1 %, p95 < 800 ms (500 ms por endpoint clave) |
| 3 | Pico de quiz | 40 estudiantes entran a la vez al abrir el quiz: preguntas → responder → enviar → ver resultado. VUs 1-5 reintentan (409); VUs 6-10 hacen doble envío simultáneo (un 201 y un 409) | p95 preguntas < 1 s, p95 envío < 1,5 s, sin 5xx, la clave de respuestas nunca se filtra |
| 4 | Estrés | 20 → 40 → 80 → 120 → 160 → 200 → 300 VUs, casi sin pausa | informativo: se busca el escalón donde sube p95 o aparecen errores |
| 5 | DoS local | A inundación 300 req/s a `GET /decks`; B fuerza bruta a `/auth/google`; C 20 VUs exportando PDF (pdf-lib); D cuerpo de 1 MB; mientras una sonda mide `/health` | la sonda sigue en 200, 0 respuestas 5xx, B recibe 429, D recibe 413 |

Se evitan a propósito las rutas con límite por IP (`/users/:id`, `POST /decks/:id/cards`,
`/students/:id/context`: 300 por 15 min y por IP): con todos los VUs en una sola IP devolverían 429 y taparían
los tiempos reales. Los reportes PDF de `/reports` (límite 30) tampoco se incluyen en la carga.

## 3. JMeter

`jmeter/walking-dictionary.jmx` (JMeter 5.6.x, requiere Java). Se ejecuta en modo CLI:
```bash
jmeter -n -t jmeter/walking-dictionary.jmx -JJWT_SECRET=$JWT_SECRET \
       -Jusuarios=40 -Jrampa=60 -Jduracion=300 -JAPERTURA_SEG=15 \
       -l resultados/jmeter.jtl -e -o resultados/jmeter-html
```
Grupos: `setUp` (guardia local + crea el quiz), **Carga 40 estudiantes**, **Pico de apertura de quiz**
(Synchronizing Timer: los 40 hilos disparan juntos) y dos grupos de **DoS deshabilitados**
(inundación y fuerza bruta). Para correr un DoS, habilítelo en la GUI de JMeter y úselo solo contra `localhost`.
El plan corre los grupos en serie; para una sola prueba, deshabilite los demás.

> El `.jmx` se generó y se comprobó como XML bien formado, pero **nunca se ha ejecutado**: no hay
> JMeter instalado donde se preparó. Ábralo una vez en la GUI y haga una corrida corta
> (`-Jusuarios=2 -Jduracion=20`) antes de usarlo para el informe. El Slowloris (conexiones lentas) no lo cubre
> ni k6 ni este plan.

## 4. GitHub Actions

El workflow `.github/workflows/pruebas-carga.yml` corre estos mismos escenarios en el CI, contra un PostgreSQL y un
backend desechables dentro del runner (nada sale a Render ni a Supabase). En un PR que toque esta carpeta corre solo
el smoke; el botón **Run workflow** o el cron semanal (martes) corren la suite completa. Cada escenario sube su
artefacto `carga-<escenario>` y el job final deja la tabla en la pestaña *Summary* y en `informe-pruebas-carga`.
Un runner de GitHub comparte CPU entre k6, backend y base y varía entre ejecuciones: úselo para comparar, no como
valor absoluto.

## 5. Entregable para el informe

Llene `INFORME_TABLA.md` con los números de `resultados/*.json` (`http_req_duration → p(95)`,
`http_req_failed → value`) y copie las limitaciones del apartado "Por qué solo en local".
