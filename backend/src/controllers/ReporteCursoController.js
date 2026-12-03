/**
 * @file ReporteCursoController.js
 * @brief HU-020: controlador REST del reporte de estudiantes del curso en PDF.
 * Solo arma la respuesta HTTP; los datos y el PDF salen de ReporteCursoPDFService.
 */

import { ReporteCursoPDFService } from '../services/ReporteCursoPDFService.js';

export const ReporteCursoController = {
  /**
   * @brief HU-020: GET /api/v1/reports/students/export-pdf?curso_id=
   * El rol y el id del usuario salen del JWT (req.usuario), nunca del body. El curso sale de la
   * query. La regla de acceso (CA-20.3: solo docente y solo de su curso) vive en
   * ReporteCursoService.
   *
   * @param {import('express').Request} req - req.usuario (sesión) y req.query.curso_id.
   * @param {import('express').Response} res - 200 con el PDF como descarga
   * (reporte-estudiantes-curso.pdf), o el status y código del error que lance el servicio.
   */
  async exportarPdf(req, res) {
    try {
      const pdf = await ReporteCursoPDFService.generarPdf(req.usuario, req.query.curso_id);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="reporte-estudiantes-curso.pdf"');
      return res.status(200).send(Buffer.from(pdf));
    } catch (error) {
      return res.status(error.status || 500).json({
        error: error.message,
        code: error.code,
      });
    }
  },
};
