// Utilidades compartidas por los escenarios k6 de A Walking Dictionary.
//
// - Los usuarios virtuales (VUs) no pueden iniciar sesión con Google (es interactivo), así que
//   firman el JWT igual que AutenticacionService.emitirSesion (HS256, claims id_usuario/email/rol).
//   Por eso JWT_SECRET tiene que ser el MISMO del backend que se está probando.
// - Los estudiantes de carga los crea sql/seed-carga.sql con ids fijos (1001..1060) y la
//   inscripción tiene el mismo id que el usuario (id_inscripcion = id_usuario).

import http from 'k6/http';
import crypto from 'k6/crypto';
import encoding from 'k6/encoding';
import { fail } from 'k6';

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');
export const API = `${BASE_URL}/api/v1`;
export const JWT_SECRET = __ENV.JWT_SECRET;

export const CURSO_ID = 1;
export const MAZO_CON_TARJETAS_APROBADAS = 1; // seed.sql: "Stitch by Stitch", 6 tarjetas revisado_docente
export const ID_BASE = 1001; // sql/seed-carga.sql
export const TOTAL_ESTUDIANTES = Number(__ENV.ESTUDIANTES || 60);
export const DOCENTE = { id_usuario: 1, email: 'ana.docente@unicauca.edu.co', rol: 'docente' };

/**
 * Candado de seguridad: estrés, DoS, carga y pico solo corren contra la máquina local.
 * Render y Supabase prohíben pruebas de estrés/DoS sin autorización y pueden bloquear la IP o
 * suspender la cuenta. Solo smoke.js puede apuntar a otro host (entorno de pruebas, con aviso).
 */
export function asegurarLocal() {
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|host\.docker\.internal|\[::1\])(:\d+)?(\/|$)/i;
  if (!local.test(BASE_URL)) {
    fail(
      `BASE_URL=${BASE_URL} no es local. Este escenario solo se ejecuta contra localhost ` +
        '(Render/Supabase no permiten pruebas de carga, estrés ni DoS). Abortando.'
    );
  }
}

function b64url(texto) {
  return encoding.b64encode(texto, 'rawurl');
}

export function firmarJwt(claims) {
  if (!JWT_SECRET) {
    fail('Falta JWT_SECRET: ejecute k6 con -e JWT_SECRET=<el mismo del backend local>.');
  }
  const ahora = Math.floor(Date.now() / 1000);
  const cabecera = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const cuerpo = b64url(JSON.stringify({ ...claims, iat: ahora, exp: ahora + 4 * 3600 }));
  const firma = encoding.b64encode(
    crypto.hmac('sha256', JWT_SECRET, `${cabecera}.${cuerpo}`, 'binary'),
    'rawurl'
  );
  return `${cabecera}.${cuerpo}.${firma}`;
}

/** Claims del estudiante de carga número n (1..TOTAL_ESTUDIANTES). */
export function claimsEstudiante(n) {
  const sufijo = String(n).padStart(2, '0');
  return { id_usuario: ID_BASE + n - 1, email: `carga${sufijo}@carga.local`, rol: 'estudiante' };
}

/** Número de estudiante que le toca a un VU (si hay más VUs que estudiantes, se reutilizan). */
export function estudianteDeVu() {
  return ((__VU - 1) % TOTAL_ESTUDIANTES) + 1;
}

const cacheTokens = {};
export function tokenEstudiante(n) {
  if (!cacheTokens[n]) cacheTokens[n] = firmarJwt(claimsEstudiante(n));
  return cacheTokens[n];
}
export function tokenDocente() {
  if (!cacheTokens.docente) cacheTokens.docente = firmarJwt(DOCENTE);
  return cacheTokens.docente;
}

/** Parámetros de petición con JWT y una etiqueta `endpoint` para medir p95 por ruta. */
export function conToken(token, endpoint, extra = {}) {
  return {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    tags: { endpoint },
    ...extra,
  };
}

export function sinToken(endpoint, extra = {}) {
  return { tags: { endpoint }, ...extra };
}

/**
 * Crea un quiz como la docente (POST /quizzes/generate) y devuelve { id, preguntas }.
 * Se llama desde setup(): cada ejecución usa un quiz nuevo porque un estudiante solo puede
 * enviar una vez por quiz (índice único quiz_id + estudiante_id).
 */
export function crearQuiz({ aperturaEnSeg = 0, ventanaMin = 120, limiteMin = 30, titulo = 'Quiz de carga' } = {}) {
  const ahora = Date.now();
  const cuerpo = {
    curso_id: CURSO_ID,
    titulo: `${titulo} ${new Date(ahora).toISOString()}`,
    mazo_ids: [MAZO_CON_TARJETAS_APROBADAS],
    fecha_apertura: new Date(ahora + aperturaEnSeg * 1000).toISOString(),
    fecha_cierre: new Date(ahora + aperturaEnSeg * 1000 + ventanaMin * 60 * 1000).toISOString(),
    tiempo_limite_min: limiteMin,
  };
  const r = http.post(`${API}/quizzes/generate`, JSON.stringify(cuerpo), conToken(tokenDocente(), 'setup_generar_quiz'));
  if (r.status !== 201) {
    fail(`setup: no se pudo generar el quiz (${r.status}): ${r.body}. ¿Se cargó seed.sql y sql/seed-carga.sql?`);
  }
  const datos = r.json();
  return { id: datos.quiz.id_quiz, apertura: cuerpo.fecha_apertura };
}

/** Texto del resumen de un tiempo de espera aleatorio (pensar entre pantallas), en segundos. */
export function pensar(minimo, maximo) {
  return minimo + Math.random() * (maximo - minimo);
}
