// Pruebas unitarias de src/controllers/DiccionarioController.js — Diccionario Global, HU-016
// (CA-16.1, CA-16.2, CA-16.3). Incluye la validación del parámetro q que agregó el arreglo del
// fuzzing con Schemathesis (run #29). DiccionarioService se simula: no hay base de datos.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DiccionarioController } from '../../src/controllers/DiccionarioController.js';
import { DiccionarioService } from '../../src/services/DiccionarioService.js';
import { llamar } from '../helpers/http.js';

vi.mock('../../src/services/DiccionarioService.js', () => ({
  DiccionarioService: { listarVocabulario: vi.fn(), obtenerDetalle: vi.fn() },
}));

const tarjeta = { id_tarjeta: 4, palabra: 'house', traduccion: 'casa', estado: 'revisado_docente' };

beforeEach(() => {
  DiccionarioService.listarVocabulario.mockResolvedValue([]);
});

describe('DiccionarioController.listar — validación de q', () => {
  // Fuzzing Schemathesis run #29: GET /dictionary?q=%00 respondía 500 (byte nulo en PostgreSQL).
  it.each(['\u0000', 'ho\u0000use', 'linea\nnueva'])('rechaza con 400 INVALID_QUERY q = %j sin consultar', async (q) => {
    const { status, body } = await llamar(DiccionarioController, 'listar', { query: { q } });
    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_QUERY');
    expect(DiccionarioService.listarVocabulario).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'house', 'café 👍'])('acepta q = %j', async (q) => {
    const query = q === undefined ? {} : { q };
    expect((await llamar(DiccionarioController, 'listar', { query })).status).toBe(200);
  });

  // Express convierte ?q=a&q=b en un arreglo y ?q[x]=1 en un objeto.
  it.each([[['a', 'b']], [{ x: '1' }]])('rechaza con 400 INVALID_QUERY un q que no es texto (%j)', async (q) => {
    const { status, body } = await llamar(DiccionarioController, 'listar', { query: { q } });
    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_QUERY');
    expect(DiccionarioService.listarVocabulario).not.toHaveBeenCalled();
  });
});

describe('DiccionarioController.listar — CA-16.1, CA-16.2, CA-16.3', () => {
  it('CA-16.1: sin q consulta todo el vocabulario aprobado y lo devuelve', async () => {
    DiccionarioService.listarVocabulario.mockResolvedValue([tarjeta]);
    const { status, body } = await llamar(DiccionarioController, 'listar');
    expect(DiccionarioService.listarVocabulario).toHaveBeenCalledWith('');
    expect(status).toBe(200);
    expect(body).toEqual({ success: true, message: 'Vocabulario consultado correctamente.', data: [tarjeta] });
  });

  it('CA-16.2: con q pasa el término al servicio y devuelve las coincidencias', async () => {
    DiccionarioService.listarVocabulario.mockResolvedValue([tarjeta]);
    const { status, body } = await llamar(DiccionarioController, 'listar', { query: { q: 'hou' } });
    expect(DiccionarioService.listarVocabulario).toHaveBeenCalledWith('hou');
    expect(status).toBe(200);
    expect(body.data).toEqual([tarjeta]);
  });

  it('CA-16.3: búsqueda sin coincidencias responde 200 con data vacía y el término en el mensaje', async () => {
    const { status, body } = await llamar(DiccionarioController, 'listar', { query: { q: '  zzz  ' } });
    expect(status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: 'No se encontraron palabras que coincidan con "zzz".',
      data: [],
    });
  });

  it.each([undefined, '   '])('CA-16.3: sin término (q = %j) y sin palabras aprobadas avisa que el diccionario está vacío', async (q) => {
    const query = q === undefined ? {} : { q };
    const { status, body } = await llamar(DiccionarioController, 'listar', { query });
    expect(status).toBe(200);
    expect(body.message).toBe('No hay palabras aprobadas disponibles en el Diccionario Global.');
    expect(body.data).toEqual([]);
  });

  it('un error del servicio responde 500 y se registra en consola', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    DiccionarioService.listarVocabulario.mockRejectedValue(new Error('BD caída'));
    const { status, body } = await llamar(DiccionarioController, 'listar', { query: { q: 'house' } });
    expect(status).toBe(500);
    expect(body).toEqual({ error: 'No fue posible consultar el Diccionario Global' });
    expect(error).toHaveBeenCalled();
  });
});

describe('DiccionarioController.obtenerPorId — detalle de una tarjeta aprobada (CA-16.1)', () => {
  it('devuelve 200 con la tarjeta aprobada', async () => {
    DiccionarioService.obtenerDetalle.mockResolvedValue(tarjeta);
    const { status, body } = await llamar(DiccionarioController, 'obtenerPorId', { params: { card_id: '4' } });
    expect(DiccionarioService.obtenerDetalle).toHaveBeenCalledWith(4);
    expect(status).toBe(200);
    expect(body).toEqual(tarjeta);
  });

  it('acepta el id máximo de INT (2147483647)', async () => {
    DiccionarioService.obtenerDetalle.mockResolvedValue(tarjeta);
    const { status } = await llamar(DiccionarioController, 'obtenerPorId', { params: { card_id: '2147483647' } });
    expect(status).toBe(200);
    expect(DiccionarioService.obtenerDetalle).toHaveBeenCalledWith(2147483647);
  });

  it('una tarjeta inexistente o no aprobada responde 404 CARD_NOT_FOUND', async () => {
    DiccionarioService.obtenerDetalle.mockResolvedValue(null);
    const { status, body } = await llamar(DiccionarioController, 'obtenerPorId', { params: { card_id: '99' } });
    expect(status).toBe(404);
    expect(body.code).toBe('CARD_NOT_FOUND');
  });

  // Formato: solo dígitos sin cero inicial.
  it.each(['0', '-1', 'abc', '4.0', ' 4', '04', '0x4', '4e0', ''])('rechaza el id %j con 400 INVALID_ID sin consultar', async (card_id) => {
    const { status, body } = await llamar(DiccionarioController, 'obtenerPorId', { params: { card_id } });
    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_ID');
    expect(DiccionarioService.obtenerDetalle).not.toHaveBeenCalled();
  });

  // Pasan la expresión regular pero se salen del rango de INT de PostgreSQL.
  it.each(['2147483648', '99999999999999999999'])('rechaza el id fuera de rango %j con 400 INVALID_ID', async (card_id) => {
    const { status, body } = await llamar(DiccionarioController, 'obtenerPorId', { params: { card_id } });
    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_ID');
    expect(DiccionarioService.obtenerDetalle).not.toHaveBeenCalled();
  });

  it('un error del servicio responde 500 y se registra en consola', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    DiccionarioService.obtenerDetalle.mockRejectedValue(new Error('BD caída'));
    const { status, body } = await llamar(DiccionarioController, 'obtenerPorId', { params: { card_id: '4' } });
    expect(status).toBe(500);
    expect(body).toEqual({ error: 'No fue posible consultar la tarjeta' });
    expect(error).toHaveBeenCalled();
  });
});
