import type { FastifyPluginAsync } from 'fastify';
import { projectsRoutes } from './projects.routes.js';

/** Person B's projects module. Register under /api/staff/v1. */
export const projectsModule: FastifyPluginAsync = async (app) => {
  await app.register(projectsRoutes);
};
