
import jwt from "jsonwebtoken";

export interface JWTPayload {
  sub?: string;
  email?: string;
  name?: string;
  roles?: string[];
  permissions?: string[];
  exp?: number;
  iat?: number;
  [key: string]: unknown;
}

export class JWTHelper {
  decode(token: string): JWTPayload {
    try {
      const decoded = jwt.decode(token);
      if (!decoded || typeof decoded === "string") {
        throw new Error("Invalid token format");
      }
      return decoded as JWTPayload;
    } catch (error) {
      throw new Error(`Failed to decode JWT: ${(error as Error).message}`);
    }
  }

  isExpired(token: string): boolean {
    try {
      const decoded = this.decode(token);

      if (!decoded.exp) {
        return false;
      }

      const now = Math.floor(Date.now() / 1000);
      return decoded.exp < now;
    } catch {
      return true;
    }
  }

  getRemainingTime(token: string): number {
    try {
      const decoded = this.decode(token);

      if (!decoded.exp) {
        return Infinity;
      }

      const now = Math.floor(Date.now() / 1000);
      const remaining = decoded.exp - now;

      return remaining > 0 ? remaining : 0;
    } catch {
      return 0;
    }
  }

  extractClaims(token: string): Record<string, unknown> {
    return this.decode(token);
  }

  extractRoles(token: string): string[] {
    const decoded = this.decode(token);

    if (decoded.roles && Array.isArray(decoded.roles)) {
      return decoded.roles;
    }

    if (
      decoded["https://example.app/roles"] &&
      Array.isArray(decoded["https://example.app/roles"])
    ) {
      return decoded["https://example.app/roles"] as string[];
    }

    if (decoded.role && Array.isArray(decoded.role)) {
      return decoded.role as string[];
    }

    if (typeof decoded.role === "string") {
      return [decoded.role];
    }

    return [];
  }

  extractPermissions(token: string): string[] {
    const decoded = this.decode(token);

    if (decoded.permissions && Array.isArray(decoded.permissions)) {
      return decoded.permissions;
    }

    if (
      decoded["https://example.app/permissions"] &&
      Array.isArray(decoded["https://example.app/permissions"])
    ) {
      return decoded["https://example.app/permissions"] as string[];
    }

    if (decoded.scope) {
      if (typeof decoded.scope === "string") {
        return decoded.scope.split(" ");
      }
      if (Array.isArray(decoded.scope)) {
        return decoded.scope as string[];
      }
    }

    return [];
  }

  hasRole(token: string, role: string): boolean {
    const roles = this.extractRoles(token);
    return roles.includes(role);
  }

  hasPermission(token: string, permission: string): boolean {
    const permissions = this.extractPermissions(token);
    return permissions.includes(permission);
  }

  getExpirationDate(token: string): Date | null {
    const decoded = this.decode(token);

    if (!decoded.exp) {
      return null;
    }

    return new Date(decoded.exp * 1000);
  }

  getIssueDate(token: string): Date | null {
    const decoded = this.decode(token);

    if (!decoded.iat) {
      return null;
    }

    return new Date(decoded.iat * 1000);
  }
}

export const jwtHelper = new JWTHelper();
