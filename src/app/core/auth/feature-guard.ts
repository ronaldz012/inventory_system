import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { BranchContextService } from '@core/services/branch-context-service';
import { SessionFeatureDto } from '@features/auth/models/session-state';

export type FeaturePermission =
  'read' | 'create' | 'update' | 'delete' | 'margin' | 'readAll' | 'stats' | 'cost';

export interface FeatureRouteData {
  module: string;
  feature: string;
  permission?: FeaturePermission;
}

export const featureGuard: CanActivateFn = (route) => {
  const router = inject(Router);
  const branchContext = inject(BranchContextService);

  // `module` queda informativo (el gating es por `key` — ver .auth-migration.md §4).
  const { feature: featureRoute, permission = 'read' } = route.data as FeatureRouteData;

  // Sin datos de ruta configurados → dejar pasar (rutas sin restricción de feature)
  if (!featureRoute) return true;

  const active = branchContext.active();

  if (!active) {
    return router.createUrlTree(['/login']);
  }

  // El gating es por `key` (el module queda informativo — ver .auth-migration.md §4).
  const feature: SessionFeatureDto | undefined = active.features.find(
    (f) => f.key === featureRoute,
  );

  const perms = feature?.permissions ?? [];
  if (!feature || !(perms.includes('*') || perms.includes(permission))) {
    return router.createUrlTree(['/unauthorized']);
  }

  return true;
};
