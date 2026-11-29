// Configuración de Vitest para las pruebas unitarias del backend (carpeta tests/).
// Las pruebas simulan los repositorios con vi.mock: no necesitan PostgreSQL ni Docker.

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // Cada prueba arranca sin mocks ni variables de entorno de la anterior.
    clearMocks: true,
    restoreMocks: true,
    unstubEnvs: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      // Misma lista que sonar.coverage.exclusions (sonar-project.properties), para que el número
      // local coincida con el de SonarQube. Ver la justificación allá.
      exclude: [
        'src/routes/**',
        'src/models/**',
        'src/config/**',
        'src/repositories/**',
      ],
      // lcov: lo lee SonarQube (sonar.javascript.lcov.reportPaths en sonar-project.properties).
      // projectRoot '..' escribe las rutas desde la raíz del repo (backend/src/...), que es desde
      // donde SonarQube las resuelve.
      reporter: ['text', 'html', ['lcov', { projectRoot: '..' }]],
            // Umbrales de cobertura (línea base de calidad, 25-nov-2026). Si la cobertura
      // baja de estos valores, "npm run test:coverage" falla y el pipeline también.
      thresholds: {
        lines: 80,
        statements: 80,
        functions: 80,
        branches: 80,
      },
    },
  },
});
