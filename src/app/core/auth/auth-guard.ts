import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { SessionService } from '@features/auth/services/session-service';
import { catchError, map, of } from 'rxjs';

/**
 * Root guard — auth por cookies: hidrata la sesión con `GET /api/Auth/Me`.
 * - Sin cookie / expirada (401) → login conservando el returnUrl.
 * - Cuenta desactivada (403 / 401 con reason 'deactivated') → login con aviso.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const router = inject(Router);
  const sessionService = inject(SessionService);

  return sessionService.restore().pipe(
    map(() => true),
    catchError((err: { status?: number; error?: { reason?: string } }) => {
      const deactivated =
        err?.status === 403 || (err?.status === 401 && err?.error?.reason === 'deactivated');
      if (deactivated) {
        return of(router.createUrlTree(['/login'], { queryParams: { reason: 'deactivated' } }));
      }
      return of(router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } }));
    }),
  );
};
