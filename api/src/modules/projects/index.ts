import type { FastifyPluginAsync } from 'fastify';
import { customersRoutes } from './customers.routes.js';
import { filesRoutes } from './files.routes.js';
import { projectsRoutes } from './projects.routes.js';

/** Person B's projects module. Register under /api/staff/v1. */
export const projectsModule: FastifyPluginAsync = async (app) => {
  await app.register(projectsRoutes);
  await app.register(customersRoutes);
  await app.register(filesRoutes);
};
