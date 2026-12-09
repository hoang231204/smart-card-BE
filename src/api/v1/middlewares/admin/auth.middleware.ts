import {
  authenticateJWT,
  authorizeRoles,
  signAccessToken,
  type AuthUserPayload,
} from '../client/auth.middleware';

export {
  authenticateJWT,
  authorizeRoles,
  signAccessToken,
  type AuthUserPayload,
};

export const requireAdmin = authorizeRoles('ADMIN');
export const requireAdminOrOperator = authorizeRoles('ADMIN', 'OPERATOR');
