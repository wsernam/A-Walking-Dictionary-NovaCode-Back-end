// Pruebas unitarias de src/services/DiccionarioService.js — Diccionario Global, HU-016
// (CA-16.1, CA-16.2, CA-16.3). DiccionarioRepository se simula: no hay base de datos. Que solo se
// devuelvan tarjetas aprobadas lo hace la consulta SQL del repositorio, que no se prueba aquí.

import { describe, it, expect, vi } from 'vitest';
import { DiccionarioService } from '../../src/services/DiccionarioService.js';
import { DiccionarioRepository } from '../../src/repositories/DiccionarioRepository.js';

vi.mock('../../src/repositories/DiccionarioRepository.js', () => ({
  DiccionarioRepository: { listarAprobadas: vi.fn(), obtenerAprobadaPorId: vi.fn() },
}));

const tarjeta = { id_tarjeta: 4, palabra: 'house', traduccion: 'casa', estado: 'revisado_docente' };

describe('DiccionarioService.listarVocabulario — CA-16.1, CA-16.2, CA-16.3', () => {
  it('CA-16.1: sin término consulta todo el vocabulario aprobado', async () => {
    DiccionarioRepository.listarAprobadas.mockResolvedValue([tarjeta]);

    await expect(DiccionarioService.listarVocabulario()).resolves.toEqual([tarjeta]);
    expect(DiccionarioRepository.listarAprobadas).toHaveBeenCalledWith('');
  });

  it('CA-16.2: pasa el término al repositorio sin los espacios de los extremos', async () => {
    DiccionarioRepository.listarAprobadas.mockResolvedValue([tarjeta]);

    await expect(DiccionarioService.listarVocabulario('  hou  ')).resolves.toEqual([tarjeta]);
    expect(DiccionarioRepository.listarAprobadas).toHaveBeenCalledWith('hou');
  });

  it('conserva los espacios internos y las mayúsculas del término', async () => {
    DiccionarioRepository.listarAprobadas.mockResolvedValue([]);

    await DiccionarioService.listarVocabulario(' Ice Cream ');
    expect(DiccionarioRepository.listarAprobadas).toHaveBeenCalledWith('Ice Cream');
  });

  it('un término de solo espacios se consulta como vacío', async () => {
    DiccionarioRepository.listarAprobadas.mockResolvedValue([]);

    await DiccionarioService.listarVocabulario('   ');
    expect(DiccionarioRepository.listarAprobadas).toHaveBeenCalledWith('');
  });

  it('CA-16.3: sin coincidencias devuelve un arreglo vacío sin error', async () => {
    DiccionarioRepository.listarAprobadas.mockResolvedValue([]);

    await expect(DiccionarioService.listarVocabulario('zzz')).resolves.toEqual([]);
  });

  it('propaga el error del repositorio', async () => {
    DiccionarioRepository.listarAprobadas.mockRejectedValue(new Error('BD caída'));

    await expect(DiccionarioService.listarVocabulario('house')).rejects.toThrow('BD caída');
  });
});

describe('DiccionarioService.obtenerDetalle — detalle de una tarjeta aprobada (CA-16.1)', () => {
  it('devuelve la tarjeta aprobada del repositorio', async () => {
    DiccionarioRepository.obtenerAprobadaPorId.mockResolvedValue(tarjeta);

    await expect(DiccionarioService.obtenerDetalle(4)).resolves.toEqual(tarjeta);
    expect(DiccionarioRepository.obtenerAprobadaPorId).toHaveBeenCalledWith(4);
  });

  it('una tarjeta inexistente o no aprobada devuelve null', async () => {
    DiccionarioRepository.obtenerAprobadaPorId.mockResolvedValue(null);

    await expect(DiccionarioService.obtenerDetalle(99)).resolves.toBeNull();
  });

  it('propaga el error del repositorio', async () => {
    DiccionarioRepository.obtenerAprobadaPorId.mockRejectedValue(new Error('BD caída'));

    await expect(DiccionarioService.obtenerDetalle(4)).rejects.toThrow('BD caída');
  });
});
