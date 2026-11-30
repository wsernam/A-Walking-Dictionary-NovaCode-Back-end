// Pruebas unitarias de src/services/TarjetaService.js — detalle de una tarjeta con sus etiquetas de
// contexto (HU-2.2, CA-2.2.3), lo usa GET /api/v1/cards/:id. Los repositorios se simulan: no hay
// base de datos.

import { describe, it, expect, vi } from 'vitest';
import { TarjetaService } from '../../src/services/TarjetaService.js';
import { TarjetaRepository } from '../../src/repositories/TarjetaRepository.js';
import { EtiquetaContextoRepository } from '../../src/repositories/EtiquetaContextoRepository.js';

vi.mock('../../src/repositories/TarjetaRepository.js', () => ({
  TarjetaRepository: { obtenerPorId: vi.fn() },
}));
vi.mock('../../src/repositories/EtiquetaContextoRepository.js', () => ({
  EtiquetaContextoRepository: { listarPorTarjeta: vi.fn() },
}));

const tarjeta = {
  id_tarjeta: 7,
  mazo_id: 2,
  palabra: 'wahala',
  traduccion: 'problema',
  definicion: 'trouble',
  estado: 'revisado_docente',
};

describe('TarjetaService.obtenerDetalleTarjeta — CA-2.2.3', () => {
  it('devuelve la tarjeta con su registro y su variante regional en etiquetas_contexto', async () => {
    const etiquetas = [
      { id_etiqueta: 1, tarjeta_id: 7, tipo: 'registro', valor: 'slang' },
      { id_etiqueta: 2, tarjeta_id: 7, tipo: 'variante_regional', valor: 'nigeriano' },
    ];
    TarjetaRepository.obtenerPorId.mockResolvedValue(tarjeta);
    EtiquetaContextoRepository.listarPorTarjeta.mockResolvedValue(etiquetas);

    const detalle = await TarjetaService.obtenerDetalleTarjeta(7);

    expect(TarjetaRepository.obtenerPorId).toHaveBeenCalledWith(7);
    expect(EtiquetaContextoRepository.listarPorTarjeta).toHaveBeenCalledWith(7);
    expect(detalle).toEqual({ ...tarjeta, etiquetas_contexto: etiquetas });
  });

  it('una tarjeta sin etiquetas devuelve etiquetas_contexto vacío', async () => {
    TarjetaRepository.obtenerPorId.mockResolvedValue(tarjeta);
    EtiquetaContextoRepository.listarPorTarjeta.mockResolvedValue([]);

    const detalle = await TarjetaService.obtenerDetalleTarjeta(7);

    expect(detalle.etiquetas_contexto).toEqual([]);
    expect(detalle.palabra).toBe('wahala');
  });

  it('no modifica el objeto que devuelve el repositorio', async () => {
    const original = { ...tarjeta };
    TarjetaRepository.obtenerPorId.mockResolvedValue(original);
    EtiquetaContextoRepository.listarPorTarjeta.mockResolvedValue([]);

    await TarjetaService.obtenerDetalleTarjeta(7);

    expect(original).not.toHaveProperty('etiquetas_contexto');
  });

  it('una tarjeta inexistente devuelve null sin consultar las etiquetas', async () => {
    TarjetaRepository.obtenerPorId.mockResolvedValue(null);

    await expect(TarjetaService.obtenerDetalleTarjeta(999)).resolves.toBeNull();
    expect(EtiquetaContextoRepository.listarPorTarjeta).not.toHaveBeenCalled();
  });

  it('propaga el error si falla la consulta de la tarjeta', async () => {
    TarjetaRepository.obtenerPorId.mockRejectedValue(new Error('BD caída'));

    await expect(TarjetaService.obtenerDetalleTarjeta(7)).rejects.toThrow('BD caída');
    expect(EtiquetaContextoRepository.listarPorTarjeta).not.toHaveBeenCalled();
  });

  it('propaga el error si falla la consulta de las etiquetas', async () => {
    TarjetaRepository.obtenerPorId.mockResolvedValue(tarjeta);
    EtiquetaContextoRepository.listarPorTarjeta.mockRejectedValue(new Error('BD caída'));

    await expect(TarjetaService.obtenerDetalleTarjeta(7)).rejects.toThrow('BD caída');
  });
});
