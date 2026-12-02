import type { FastifyPluginAsync } from 'fastify';
import { onboardingRoutes } from './onboarding.routes.js';

/** Person B's onboarding module. Register under /api/staff/v1. All routes need team.manage. */
export const onboardingModule: FastifyPluginAsync = async (app) => {
  await app.register(onboardingRoutes);
};
