import type { Context, Next } from 'hono';

export async function localWorkspaceMiddleware(c: Context, next: Next) {
  c.set('userId', 'local-user');
  await next();
}
