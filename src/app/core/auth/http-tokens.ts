import { HttpContextToken } from '@angular/common/http';

/**
 * Marca requests cuyo 401 lo maneja explícitamente el caller (p.ej. el
 * `authGuard`, que redirige a /login conservando el `returnUrl`) — el
 * interceptor no debe disparar su redirect genérico de "sesión expirada"
 * para esos.
 */
export const SKIP_SESSION_EXPIRED_REDIRECT = new HttpContextToken<boolean>(() => false);
