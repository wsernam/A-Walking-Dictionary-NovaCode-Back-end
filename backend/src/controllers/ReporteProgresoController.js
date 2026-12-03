/**
 * @file ReporteProgresoController.js
 * @brief HU-018: controlador REST del reporte de progreso individual del estudiante en PDF.
 * Solo arma la respuesta HTTP; los datos y el PDF salen de ReporteProgresoPDFService.
 */

import { ReporteProgresoPDFService } from '../services/ReporteProgresoPDFService.js';

export const ReporteProgresoController = {
  /**
   * @brief HU-018: GET /api/v1/reports/students/:id/progress/export-pdf
   * El rol y el id del usuario salen del JWT (req.usuario), nunca del body ni de la query.
   * La regla de acceso (CA-18.3) vive en ReporteProgresoService.
   *
   * @param {import('express').Request} req - req.usuario (sesión) y req.params.id (estudiante).
   * @param {import('express').Response} res - 200 con el PDF como descarga
   * (reporte-progreso-estudiante.pdf), o el status y código del error que lance el servicio.
   */
  async exportarPdf(req, res) {
    try {
      const pdf = await ReporteProgresoPDFService.generarPdf(req.usuario, req.params.id);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="reporte-progreso-estudiante.pdf"');
      return res.status(200).send(Buffer.from(pdf));
    } catch (error) {
      return res.status(error.status || 500).json({
        error: error.message,
        code: error.code,
      });
    }
  },
};
