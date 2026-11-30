// Pruebas unitarias de src/services/WordnetService.js — sugerencias léxicas con WordNet, HU-011
// (HU-4.2 en CLAUDE.md): CA-11.1, CA-11.2, CA-11.3.
//
// Aislamiento de node-wordnet: el servicio lo carga con createRequire(import.meta.url), un require
// de CommonJS que vi.mock('node-wordnet') no intercepta. Por eso se simula node:module: su
// createRequire devuelve un require falso que entrega una clase WordNet simulada y un wordnet-db
// con una ruta ficticia. Así nunca se carga node-wordnet ni es6-shim (que reemplaza la Promise
// global y rompe Vitest, ver decisión del 2026-10-22) y no se leen los archivos de WordNet.
// WordnetCacheRepository también se simula: no hay base de datos.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const wn = vi.hoisted(() => ({ lookupAsync: vi.fn(), getAsync: vi.fn(), rutas: [], requeridos: [] }));

vi.mock('node:module', async (importOriginal) => {
  const real = await importOriginal();
  class WordNetFalso {
    constructor(ruta) {
      wn.rutas.push(ruta);
    }
    lookupAsync(...args) {
      return wn.lookupAsync(...args);
    }
    getAsync(...args) {
      return wn.getAsync(...args);
    }
  }
  const requireFalso = (id) => {
    wn.requeridos.push(id);
    if (id === 'node-wordnet') return WordNetFalso;
    if (id === 'wordnet-db') return { path: '/wordnet-db/falso' };
    throw new Error(`require inesperado en la prueba: ${id}`);
  };
  return { ...real, createRequire: () => requireFalso };
});

vi.mock('../../src/repositories/WordnetCacheRepository.js', () => ({
  WordnetCacheRepository: { buscarPorPalabra: vi.fn(), guardarSense: vi.fn() },
}));

const { WordnetService } = await import('../../src/services/WordnetService.js');
const { WordnetCacheRepository } = await import('../../src/repositories/WordnetCacheRepository.js');

const vacias = () => ({ sinonimos: [], hiperonimos: [], hiponimos: [], familia: [] });
const sugerenciasVacias = () => ({
  sustantivos: vacias(),
  verbos: vacias(),
  adjetivos: vacias(),
  adverbios: vacias(),
});

/** Resultado de lookupAsync o getAsync de node-wordnet. */
const synset = (pos, synonyms, extra = {}) => ({ pos, synonyms, ...extra });
/** Pointer de un synset: símbolo, offset destino, pos destino y sourceTarget. */
const ptr = (pointerSymbol, synsetOffset, pos = 'n', sourceTarget = '0000') => ({
  pointerSymbol,
  synsetOffset,
  pos,
  sourceTarget,
});

/** getAsync devuelve el synset registrado para cada offset (undefined si no hay). */
function conSynsets(porOffset) {
  wn.getAsync.mockImplementation(async (offset) => {
    const valor = porOffset[offset];
    if (valor instanceof Error) throw valor;
    return valor;
  });
}

beforeEach(() => {
  WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([]);
  WordnetCacheRepository.guardarSense.mockResolvedValue({});
  wn.lookupAsync.mockResolvedValue([]);
  conSynsets({});
});

describe('WordnetService — carga de WordNet', () => {
  it('crea WordNet con la ruta de wordnet-db sin cargar node-wordnet real', () => {
    expect(wn.requeridos).toEqual(['node-wordnet', 'wordnet-db']);
    expect(wn.rutas).toEqual(['/wordnet-db/falso']);
  });
});

describe('WordnetService.obtenerFamilia — validación de la palabra', () => {
  it.each([undefined, null, '', 123, ['cook']])('rechaza %j con 400 REQUIRED_FIELDS_MISSING', async (palabra) => {
    await expect(WordnetService.obtenerFamilia(palabra)).rejects.toMatchObject({
      status: 400,
      code: 'REQUIRED_FIELDS_MISSING',
    });
    expect(WordnetCacheRepository.buscarPorPalabra).not.toHaveBeenCalled();
  });

  it('rechaza una palabra de solo espacios con 400 REQUIRED_FIELDS_MISSING', async () => {
    await expect(WordnetService.obtenerFamilia('   ')).rejects.toMatchObject({
      status: 400,
      code: 'REQUIRED_FIELDS_MISSING',
    });
  });

  it('rechaza más de 150 caracteres con 400 FIELD_TOO_LONG', async () => {
    await expect(WordnetService.obtenerFamilia('a'.repeat(151))).rejects.toMatchObject({
      status: 400,
      code: 'FIELD_TOO_LONG',
    });
    expect(WordnetCacheRepository.buscarPorPalabra).not.toHaveBeenCalled();
  });

  it('acepta exactamente 150 caracteres', async () => {
    await expect(WordnetService.obtenerFamilia('a'.repeat(150))).resolves.toMatchObject({ encontrado: false });
  });

  it('recorta y pasa a minúsculas la palabra antes de buscarla (CA-1.3.3)', async () => {
    const resultado = await WordnetService.obtenerFamilia('  Cooking ');

    expect(WordnetCacheRepository.buscarPorPalabra).toHaveBeenCalledWith('cooking');
    expect(wn.lookupAsync).toHaveBeenCalledWith('cooking');
    expect(resultado.palabra).toBe('cooking');
  });
});

describe('WordnetService.obtenerFamilia — CA-11.2 (respuesta desde wordnet_cache)', () => {
  it('si la palabra está en caché responde desde ahí sin consultar WordNet ni guardar', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([
      {
        sentido: 1,
        sinonimos: [{ palabra: 'cookery', pos: 'n' }],
        hiperonimos: [{ palabra: 'preparation', pos: 'n' }],
        hiponimos: [{ palabra: 'baking', pos: 'n' }],
        familia: [{ palabra: 'cook', pos: 'v' }],
      },
    ]);

    const resultado = await WordnetService.obtenerFamilia('cooking');

    expect(wn.lookupAsync).not.toHaveBeenCalled();
    expect(WordnetCacheRepository.guardarSense).not.toHaveBeenCalled();
    expect(resultado).toMatchObject({ palabra: 'cooking', encontrado: true, desde_cache: true, fuente: 'WordNet 3.1' });
    expect(resultado.sugerencias.sustantivos).toEqual({
      sinonimos: ['cookery'],
      hiperonimos: ['preparation'],
      hiponimos: ['baking'],
      familia: [],
    });
    expect(resultado.sugerencias.verbos.familia).toEqual(['cook']);
  });

  it('agrupa por categoría gramatical: n, v, a y s (adjetivo satélite) y r', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([
      {
        sinonimos: [],
        hiperonimos: [],
        hiponimos: [],
        familia: [
          { palabra: 'fast', pos: 'n' },
          { palabra: 'speed', pos: 'v' },
          { palabra: 'quick', pos: 'a' },
          { palabra: 'rapid', pos: 's' },
          { palabra: 'quickly', pos: 'r' },
          { palabra: 'raro', pos: 'x' },
        ],
      },
    ]);

    const { sugerencias } = await WordnetService.obtenerFamilia('fast');

    expect(sugerencias.sustantivos.familia).toEqual(['fast']);
    expect(sugerencias.verbos.familia).toEqual(['speed']);
    expect(sugerencias.adjetivos.familia).toEqual(['quick', 'rapid']);
    expect(sugerencias.adverbios.familia).toEqual(['quickly']);
  });

  it('une los sentidos sin repetir palabras (ignora mayúsculas) y convierte "_" en espacio', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([
      { sinonimos: [{ palabra: 'ice_cream', pos: 'n' }], hiperonimos: [], hiponimos: [], familia: [] },
      { sinonimos: [{ palabra: 'Ice Cream', pos: 'n' }, { palabra: 'gelato', pos: 'n' }], hiperonimos: [], hiponimos: [], familia: [] },
    ]);

    const { sugerencias } = await WordnetService.obtenerFamilia('icecream');

    expect(sugerencias.sustantivos.sinonimos).toEqual(['ice cream', 'gelato']);
  });

  it('en sinónimos, un texto toma la categoría del primer sinónimo del sentido', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([
      { sinonimos: [{ palabra: 'run', pos: 'v' }, 'sprint'], hiperonimos: [], hiponimos: [], familia: [] },
    ]);

    const { sugerencias } = await WordnetService.obtenerFamilia('race');

    expect(sugerencias.verbos.sinonimos).toEqual(['run', 'sprint']);
  });

  it('un objeto sin pos toma la categoría por defecto del sentido', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([
      { sinonimos: [{ palabra: 'run', pos: 'v' }, { palabra: 'dash' }], hiperonimos: [], hiponimos: [], familia: [] },
    ]);

    const { sugerencias } = await WordnetService.obtenerFamilia('race');

    expect(sugerencias.verbos.sinonimos).toEqual(['run', 'dash']);
  });

  it('ignora relaciones que no son arreglo, elementos nulos, vacíos o sin categoría', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([
      {
        sinonimos: ['sin_categoria'], // el primer sinónimo es texto: no hay pos del sentido
        hiperonimos: null,
        hiponimos: 'no es arreglo',
        familia: [null, 42, { palabra: '', pos: 'n' }, { palabra: '   ', pos: 'n' }, { pos: 'n' }],
      },
    ]);

    const resultado = await WordnetService.obtenerFamilia('nada');

    expect(resultado.encontrado).toBe(true);
    expect(resultado.sugerencias).toEqual(sugerenciasVacias());
  });

  // [POSIBLE ERROR] La respuesta desde WordNet trae `accion` (mostrar_sugerencias o
  // registrar_palabra, CA-11.3), pero la que sale de la caché no la trae: el front recibe dos
  // formas distintas según si la palabra ya se había consultado.
  it('[POSIBLE ERROR] la respuesta desde caché no trae el campo accion', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([
      { sinonimos: [{ palabra: 'cookery', pos: 'n' }], hiperonimos: [], hiponimos: [], familia: [] },
    ]);

    const resultado = await WordnetService.obtenerFamilia('cooking');

    expect(resultado).not.toHaveProperty('accion');
  });

  // [POSIBLE ERROR] El código dice soportar elementos guardados como texto ("dependiendo de datos
  // anteriores"), pero en hiperónimos, hipónimos y familia un texto llega sin categoría
  // (posPorDefecto = null) y se descarta en silencio.
  it('[POSIBLE ERROR] descarta hiperónimos, hipónimos y familia guardados como texto', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockResolvedValue([
      {
        sinonimos: [{ palabra: 'cookery', pos: 'n' }],
        hiperonimos: ['preparation'],
        hiponimos: ['baking'],
        familia: ['cook'],
      },
    ]);

    const { sugerencias } = await WordnetService.obtenerFamilia('cooking');

    expect(sugerencias.sustantivos).toEqual({ sinonimos: ['cookery'], hiperonimos: [], hiponimos: [], familia: [] });
  });
});

describe('WordnetService.obtenerFamilia — CA-11.3 (palabra que no está en WordNet)', () => {
  it.each([[[]], [null], [undefined]])('si WordNet devuelve %j sugiere registrar la palabra manualmente', async (resultados) => {
    wn.lookupAsync.mockResolvedValue(resultados);

    const resultado = await WordnetService.obtenerFamilia('wahala');

    expect(resultado).toEqual({
      palabra: 'wahala',
      encontrado: false,
      desde_cache: false,
      fuente: 'WordNet 3.1',
      sugerencias: sugerenciasVacias(),
      accion: {
        tipo: 'registrar_palabra',
        mensaje: 'No se encontraron coincidencias en WordNet. Puede registrar la palabra manualmente.',
      },
    });
    expect(WordnetCacheRepository.guardarSense).not.toHaveBeenCalled();
  });

  it('si la palabra existe pero no tiene relaciones, también sugiere registrarla', async () => {
    wn.lookupAsync.mockResolvedValue([synset('n', ['zyzzyva'], { def: 'a weevil' })]);

    const resultado = await WordnetService.obtenerFamilia('zyzzyva');

    expect(resultado).toMatchObject({ encontrado: true, desde_cache: false, sugerencias: sugerenciasVacias() });
    expect(resultado.accion).toEqual({
      tipo: 'registrar_palabra',
      mensaje: 'La palabra existe en WordNet, pero no se encontraron relaciones adicionales para sugerir.',
    });
    expect(WordnetCacheRepository.guardarSense).toHaveBeenCalledTimes(1);
  });
});

describe('WordnetService.obtenerFamilia — CA-11.1 (consulta a WordNet)', () => {
  it('agrupa sinónimos, hiperónimos, hipónimos y familia léxica por categoría', async () => {
    wn.lookupAsync.mockResolvedValue([
      synset('n', ['cooking', 'cookery', 'preparation'], {
        def: 'the act of preparing food',
        ptrs: [ptr('@', 100), ptr('~', 200), ptr('+', 300, 'v', '0101')],
      }),
    ]);
    conSynsets({
      100: synset('n', ['change_of_state']),
      200: synset('n', ['baking', 'frying']),
      300: synset('v', ['cook', 'fix']),
    });

    const resultado = await WordnetService.obtenerFamilia('cooking');

    expect(resultado).toMatchObject({ palabra: 'cooking', encontrado: true, desde_cache: false });
    expect(resultado.sugerencias.sustantivos).toEqual({
      sinonimos: ['cookery', 'preparation'],
      hiperonimos: ['change of state'],
      hiponimos: ['baking', 'frying'],
      familia: [],
    });
    expect(resultado.sugerencias.verbos.familia).toEqual(['cook']);
    expect(resultado.accion).toEqual({
      tipo: 'mostrar_sugerencias',
      mensaje: 'Se encontraron términos relacionados en WordNet.',
    });
  });

  it('reconoce los hiperónimos y hipónimos de instancia (@i y ~i)', async () => {
    wn.lookupAsync.mockResolvedValue([synset('n', ['river'], { ptrs: [ptr('@i', 100), ptr('~i', 200)] })]);
    conSynsets({ 100: synset('n', ['stream']), 200: synset('n', ['nile']) });

    const { sugerencias } = await WordnetService.obtenerFamilia('river');

    expect(sugerencias.sustantivos.hiperonimos).toEqual(['stream']);
    expect(sugerencias.sustantivos.hiponimos).toEqual(['nile']);
  });

  it('ignora los pointers que no son @, @i, ~, ~i ni +', async () => {
    wn.lookupAsync.mockResolvedValue([
      synset('n', ['cooking'], { ptrs: [ptr('-c', 100), ptr('%p', 200), ptr('!', 300)] }),
    ]);

    const { sugerencias } = await WordnetService.obtenerFamilia('cooking');

    expect(wn.getAsync).not.toHaveBeenCalled();
    expect(sugerencias).toEqual(sugerenciasVacias());
  });

  it('no consulta dos veces el mismo pointer', async () => {
    wn.lookupAsync.mockResolvedValue([synset('n', ['cooking'], { ptrs: [ptr('@', 100), ptr('@', 100)] })]);
    conSynsets({ 100: synset('n', ['activity']) });

    await WordnetService.obtenerFamilia('cooking');

    expect(wn.getAsync).toHaveBeenCalledTimes(1);
    expect(wn.getAsync).toHaveBeenCalledWith(100, 'n');
  });

  it('si un pointer falla lo registra con console.warn y sigue con los demás', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    wn.lookupAsync.mockResolvedValue([synset('n', ['cooking'], { ptrs: [ptr('@', 100), ptr('~', 200)] })]);
    conSynsets({ 100: new Error('offset inválido'), 200: synset('n', ['baking']) });

    const { sugerencias } = await WordnetService.obtenerFamilia('cooking');

    expect(aviso).toHaveBeenCalledWith('No se pudo resolver pointer @ 100/n:', 'offset inválido');
    expect(sugerencias.sustantivos.hiponimos).toEqual(['baking']);
  });

  it('salta los synsets destino vacíos o sin lista de sinónimos', async () => {
    wn.lookupAsync.mockResolvedValue([
      synset('n', ['cooking'], { ptrs: [ptr('@', 100), ptr('@', 200)] }),
    ]);
    conSynsets({ 100: null, 200: { pos: 'n', synonyms: 'no es arreglo' } });

    const { sugerencias } = await WordnetService.obtenerFamilia('cooking');

    expect(sugerencias).toEqual(sugerenciasVacias());
  });

  it.each([
    ['0000', ['cook', 'fix', 'ready']], // relación semántica: todo el synset
    [undefined, ['cook', 'fix', 'ready']], // sin sourceTarget: se toma como 0000
    ['0102', ['fix']], // relación léxica: palabra 2 del synset destino
    ['010a', ['cook', 'fix', 'ready']], // índice mayor que el synset: respaldo con todo el synset
    ['0100', ['cook', 'fix', 'ready']], // índice 0: respaldo con todo el synset
    ['01zz', ['cook', 'fix', 'ready']], // índice no hexadecimal: respaldo con todo el synset
  ])('con sourceTarget %j toma %j del synset destino', async (sourceTarget, esperado) => {
    const pointer = { pointerSymbol: '+', synsetOffset: 300, pos: 'v', sourceTarget };
    wn.lookupAsync.mockResolvedValue([synset('n', ['cooking'], { ptrs: [pointer] })]);
    conSynsets({ 300: synset('v', ['cook', 'fix', 'ready']) });

    const { sugerencias } = await WordnetService.obtenerFamilia('cooking');

    expect(sugerencias.verbos.familia).toEqual(esperado);
  });

  it('no sugiere la misma palabra consultada ni palabras vacías', async () => {
    wn.lookupAsync.mockResolvedValue([
      synset('n', ['Cooking', 'cookery'], { ptrs: [ptr('+', 300, 'v')] }),
    ]);
    conSynsets({ 300: synset('v', ['COOKING', '', '__', 'cook']) });

    const { sugerencias } = await WordnetService.obtenerFamilia('cooking');

    expect(sugerencias.sustantivos.sinonimos).toEqual(['cookery']);
    expect(sugerencias.verbos.familia).toEqual(['cook']);
  });

  it('omite los sentidos con una categoría que no maneja y los synsets destino sin categoría', async () => {
    wn.lookupAsync.mockResolvedValue([
      synset('x', ['raro']),
      synset('n', ['cooking'], { ptrs: [ptr('@', 100)] }),
    ]);
    conSynsets({ 100: synset('x', ['desconocida']) });

    const { sugerencias } = await WordnetService.obtenerFamilia('cooking');

    expect(sugerencias).toEqual(sugerenciasVacias());
    // El sentido "x" se salta, pero cuenta para el número de sentido del siguiente.
    expect(WordnetCacheRepository.guardarSense).toHaveBeenCalledTimes(1);
    expect(WordnetCacheRepository.guardarSense.mock.calls[0][0].sentido).toBe(2);
  });

  it('un resultado con ptrs pero sin synonyms usa solo las relaciones', async () => {
    wn.lookupAsync.mockResolvedValue([{ pos: 'n', ptrs: [ptr('@', 100)] }]);
    conSynsets({ 100: synset('n', ['activity']) });

    const { sugerencias } = await WordnetService.obtenerFamilia('cooking');

    expect(sugerencias.sustantivos).toEqual({ sinonimos: [], hiperonimos: ['activity'], hiponimos: [], familia: [] });
  });

  it('un resultado sin synonyms ni ptrs no falla', async () => {
    wn.lookupAsync.mockResolvedValue([{ pos: 'v' }]);

    const resultado = await WordnetService.obtenerFamilia('cooking');

    expect(resultado.sugerencias).toEqual(sugerenciasVacias());
    expect(WordnetCacheRepository.guardarSense.mock.calls[0][0]).toMatchObject({
      sinonimos: [],
      hiperonimos: [],
      hiponimos: [],
      familia: [],
    });
  });
});

describe('WordnetService.obtenerFamilia — CA-11.2 (guardado en wordnet_cache)', () => {
  it('guarda cada sentido con su número (1, 2...), su definición y sus relaciones con pos', async () => {
    wn.lookupAsync.mockResolvedValue([
      synset('n', ['cooking', 'cookery'], { def: 'the act of preparing food', ptrs: [ptr('@', 100)] }),
      synset('v', ['cook'], { gloss: 'prepare a hot meal', ptrs: [ptr('~', 200, 'v')] }),
      synset('a', ['cooked']),
    ]);
    conSynsets({ 100: synset('n', ['change_of_state']), 200: synset('v', ['bake']) });

    await WordnetService.obtenerFamilia('cooking');

    const guardados = WordnetCacheRepository.guardarSense.mock.calls.map(([datos]) => datos);
    expect(guardados).toEqual([
      {
        palabra: 'cooking',
        sentido: 1,
        definicion: 'the act of preparing food',
        sinonimos: [{ palabra: 'cookery', pos: 'n' }],
        hiperonimos: [{ palabra: 'change of state', pos: 'n' }],
        hiponimos: [],
        familia: [],
        fuente: 'WordNet 3.1',
      },
      {
        palabra: 'cooking',
        sentido: 2,
        definicion: 'prepare a hot meal', // sin def usa gloss
        sinonimos: [{ palabra: 'cook', pos: 'v' }],
        hiperonimos: [],
        hiponimos: [{ palabra: 'bake', pos: 'v' }],
        familia: [],
        fuente: 'WordNet 3.1',
      },
      {
        palabra: 'cooking',
        sentido: 3,
        definicion: null, // sin def ni gloss
        sinonimos: [{ palabra: 'cooked', pos: 'a' }],
        hiperonimos: [],
        hiponimos: [],
        familia: [],
        fuente: 'WordNet 3.1',
      },
    ]);
  });

  // [POSIBLE ERROR] guardarSense acepta categoria_gramatical (columna de wordnet_cache) y el
  // servicio tiene el pos de cada sentido, pero no se lo pasa: la columna queda siempre en NULL.
  it('[POSIBLE ERROR] no guarda la categoría gramatical del sentido', async () => {
    wn.lookupAsync.mockResolvedValue([synset('v', ['cook', 'fix'])]);

    await WordnetService.obtenerFamilia('cook');

    expect(WordnetCacheRepository.guardarSense.mock.calls[0][0]).not.toHaveProperty('categoria_gramatical');
  });

  it('propaga el error si falla la lectura de la caché', async () => {
    WordnetCacheRepository.buscarPorPalabra.mockRejectedValue(new Error('BD caída'));

    await expect(WordnetService.obtenerFamilia('cooking')).rejects.toThrow('BD caída');
    expect(wn.lookupAsync).not.toHaveBeenCalled();
  });

  it('propaga el error si falla el guardado en caché', async () => {
    wn.lookupAsync.mockResolvedValue([synset('v', ['cook', 'fix'])]);
    WordnetCacheRepository.guardarSense.mockRejectedValue(new Error('BD caída'));

    await expect(WordnetService.obtenerFamilia('cook')).rejects.toThrow('BD caída');
  });
});
