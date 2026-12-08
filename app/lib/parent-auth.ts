// Parent endpoints use the shared mobile-app auth (see api-auth.ts)
import { signToken as signApiToken } from './api-auth';

export { json, withParent, type Parent } from './api-auth';

export const signToken = (id: string, version: number, days = 90) => signApiToken('parent', id, version, days);
