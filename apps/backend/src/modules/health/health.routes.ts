import { Router, type Router as ExpressRouter } from 'express';
import { asyncHandler } from '../../common/utils/async-handler.js';
import { getHealth, getLiveness, getReadiness } from './health.controller.js';

export const healthRouter: ExpressRouter = Router();

healthRouter.get('/', getHealth);
healthRouter.get('/live', getLiveness);
healthRouter.get('/ready', asyncHandler(getReadiness));
