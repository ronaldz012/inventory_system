/**
 * Shape del `GET /api/Auth/Me` — sesión hidratada al arrancar la app.
 * Contrato post-migración (ver `.auth-migration.md` §4).
 */
export interface SessionState {
  user: User;
  branches: Branch[];
  tenantPlan: TenantPlanUsage;
  /**
   * Permisos de administración del tenant (p.ej. 'users.read').
   * Fase 1: la sección admin está oculta — se consumen en Fase 2.
   */
  tenantWidePermissions: string[];
}

export interface TenantPlanUsage {
  planName: string;
  features: string[];
  maxUsers: number;
  activeUsers: number;
  maxBranches: number;
  activeBranches: number;
}

export interface User {
  id: string;
  username: string;
  email: string;
  /**
   * `true` = dueño del tenant (`IsTenantOwner`): SOLO para badge.
   * El gating se hace por permisos, nunca por isAdmin.
   */
  isAdmin: boolean;
  firstName: string;
  lastName: string;
  tenantId: string;
  isActive: boolean;
}

export interface Branch {
  branchId: string;
  branchName: string;
  role: string;
  features: SessionFeatureDto[];
}

/**
 * Feature habilitada en una branch. El backend manda más campos por
 * compatibilidad (route/icon/isMenu/displayName) — SE IGNORAN: rutas, iconos
 * y labels del menú se definen en el frontend (`core/menu/menu-config.ts`).
 * El gating es por `key` + `permissions`.
 */
export interface SessionFeatureDto {
  key: string;
  /** Informativo (agrupación lógica) — no se usa para gatear. */
  module?: string;
  permissions: string[];
}

/**
 * LEGACY del auth viejo por tipo de usuario. Solo lo consumen las pantallas
 * de administración en cuarentena (rutas deshabilitadas en Fase 1); se
 * elimina junto con esas pantallas cuando llegue el panel nuevo (Fase 2).
 */
export enum UserType {
  Standard,
  TenantAdmin,
  Owner,
}
