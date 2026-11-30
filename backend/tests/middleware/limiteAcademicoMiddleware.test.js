// Pruebas unitarias de src/middleware/limiteAcademicoMiddleware.js: límite de 300 solicitudes por IP
// cada 15 minutos en las rutas académicas (OWASP H-07; HU-023, decisión del 2026-11-15). No
// corresponde a un CA del backlog: es seguridad transversal. Igual que limiteGlobalMiddleware.test.js,
// levanta un Express mínimo en un puerto libre y le hace peticiones reales.

import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import { crearLimiteAcademico } from '../../src/middleware/limiteAcademicoMiddleware.js';

const LIMITE = 300;
const VENTANA_SEGUNDOS = 15 * 60;

let servidor;
let base;

/** Monta cada limitador en su propia ruta: { '/a': limitador, ... }. */
async function levantar(rutas) {
  const app = express();
  for (const [ruta, limitador] of Object.entries(rutas)) {
    app.get(ruta, limitador, (_req, res) => res.status(200).json({ ok: true }));
  }
  await new Promise((resolver) => {
    servidor = app.listen(0, '127.0.0.1', resolver);
  });
  base = `http://127.0.0.1:${servidor.address().port}`;
}

/** Hace `n` peticiones seguidas y devuelve sus códigos de estado. */
async function pedir(ruta, n) {
  const estados = [];
  for (let i = 0; i < n; i += 1) {
    const respuesta = await fetch(`${base}${ruta}`);
    await respuesta.arrayBuffer();
    estados.push(respuesta.status);
  }
  return estados;
}

afterEach(async () => {
  await new Promise((resolver) => servidor.close(resolver));
});

describe('crearLimiteAcademico — límite de las rutas académicas (OWASP H-07)', () => {
  it('deja pasar 300 solicitudes y responde 429 RATE_LIMITED a la siguiente', async () => {
    await levantar({ '/ping': crearLimiteAcademico() });

    const estados = await pedir('/ping', LIMITE);
    expect(estados.every((estado) => estado === 200)).toBe(true);

    const rechazada = await fetch(`${base}/ping`);
    expect(rechazada.status).toBe(429);
    expect(await rechazada.json()).toEqual({
      error: 'Demasiadas solicitudes. Intenta de nuevo en unos minutos.',
      code: 'RATE_LIMITED',
    });
  });

  it('informa el límite y la ventana de 15 minutos con las cabeceras estándar (draft-7)', async () => {
    await levantar({ '/ping': crearLimiteAcademico() });

    const respuesta = await fetch(`${base}/ping`);
    expect(respuesta.headers.get('ratelimit')).toContain(`limit=${LIMITE}`);
    expect(respuesta.headers.get('ratelimit')).toContain(`remaining=${LIMITE - 1}`);
    expect(respuesta.headers.get('ratelimit-policy')).toContain(`w=${VENTANA_SEGUNDOS}`);
  });

  it('no envía las cabeceras antiguas X-RateLimit-*', async () => {
    await levantar({ '/ping': crearLimiteAcademico() });

    const respuesta = await fetch(`${base}/ping`);
    expect(respuesta.headers.get('x-ratelimit-limit')).toBeNull();
    expect(respuesta.headers.get('x-ratelimit-remaining')).toBeNull();
  });

  it('la respuesta 429 trae Retry-After', async () => {
    await levantar({ '/ping': crearLimiteAcademico() });
    await pedir('/ping', LIMITE);

    const rechazada = await fetch(`${base}/ping`);
    expect(rechazada.status).toBe(429);
    expect(Number(rechazada.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('cada instancia lleva su propio contador: agotar una no bloquea la otra', async () => {
    await levantar({ '/mazos': crearLimiteAcademico(), '/estudio': crearLimiteAcademico() });

    await pedir('/mazos', LIMITE);
    expect((await fetch(`${base}/mazos`)).status).toBe(429);

    const otra = await fetch(`${base}/estudio`);
    expect(otra.status).toBe(200);
    expect(otra.headers.get('ratelimit')).toContain(`remaining=${LIMITE - 1}`);
  });

  it('las rutas que usan la misma instancia comparten el contador', async () => {
    const compartido = crearLimiteAcademico();
    await levantar({ '/uno': compartido, '/dos': compartido });

    await pedir('/uno', LIMITE - 1);
    expect((await fetch(`${base}/dos`)).status).toBe(200);
    expect((await fetch(`${base}/uno`)).status).toBe(429);
  });
});
