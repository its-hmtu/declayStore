import { Router } from 'express';
import { adminProtect, requireRole } from '@/middlewares/admin.middleware';
import ReportService from './report.service';
import ReportController from './report.controller';

// Admin: /api/admin/reports — revenue figures, so admin & super_admin only.
export function createAdminReportRouter(): Router {
  const router = Router();
  const controller = new ReportController(new ReportService());

  router.use(adminProtect, requireRole('admin', 'super_admin'));
  router.get('/top-skus', controller.topSkus);
  router.get('/daily-revenue', controller.dailyRevenue);
  router.get('/product-views', controller.productViews);
  router.get('/campaign-performance', controller.campaignPerformance);
  router.get('/recommendation-ctr', controller.recommendationCtr);

  return router;
}
