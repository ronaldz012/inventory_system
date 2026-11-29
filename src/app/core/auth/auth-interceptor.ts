import {
  HttpErrorResponse,
  HttpEvent,
  HttpEventType,
  HttpInterceptorFn,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { AntiforgeryService } from '@core/services/antiforgery-service';
import { BranchContextService } from '@core/services/branch-context-service';
import { ConnectivityService } from '@core/services/connectivity-service';
import { CurrentUserService } from '@features/auth/services/current-user-service';
import { SessionService } from '@features/auth/services/session-service';
import { SKIP_SESSION_EXPIRED_REDIRECT } from './http-tokens';
import { environment } from 'environments/environment';
import {
  MonoTypeOperatorFunction,
  Observable,
  catchError,
  concatMap,
  switchMap,
  throwError,
  timeout,
  tap,
  timer,
} from 'rxjs';

const BACKEND_URL = environment.BACKEND_URL;

/** Presupuesto por intento: en redes débiles un request legítimo puede tardar. */
const REQUEST_TIMEOUT_MS = 8000;

/** Reintentos solo para lecturas idempotentes (GET). */
const MAX_GET_RETRIES = 2;
const RETRY_BASE_DELAYS_MS = [600, 1500];
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const RETRYABLE_METHODS = new Set(['GET', 'HEAD']);
/** Métodos que no necesitan el header anti-CSRF. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Fragmento del detail con el que el backend rechaza el token anti-CSRF. */
const CSRF_ERROR_HINT = 'anti-CSRF';

/**
 * 400 del backend por token anti-CSRF faltante/inválido. El request nunca
 * llegó a ejecutarse — reintentarlo es seguro.
 */
function isCsrfFailure(res: unknown): boolean {
  const r = res as HttpErrorResponse;
  if (r?.status !== 400) return false;
  const body = r.error;
  const detail =
    typeof body === 'string' ? body : ((body as { detail?: string } | null)?.detail ?? '');
  return String(detail).includes(CSRF_ERROR_HINT);
}

/**
 * Fallo de red o request muerta por timeout: lo único que apaga la conexión.
 * Un 429/500/404 prueba lo contrario (el servidor respondió).
 */
function isNetworkError(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  const name = (error as { name?: string } | null)?.name;
  return status === 0 || name === 'TimeoutError';
}

function isRetryableError(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status ?? -1;
  return isNetworkError(error) || RETRYABLE_STATUS.has(status);
}

/** Backoff con jitter (±30%) para que clientes en la misma red no fallen en fila. */
function backoffMs(attempt: number): number {
  const base = RETRY_BASE_DELAYS_MS[Math.min(attempt - 1, RETRY_BASE_DELAYS_MS.length - 1)];
  const jitter = 0.7 + Math.random() * 0.6;
  return Math.round(base * jitter);
}

/**
 * Reintenta lecturas (GET/HEAD) ante red rota, timeout, 5xx y 429. Cada
 * intento tiene su propio presupuesto de timeout. Solo notifica el error al
 * resto de la cadena cuando se agotan los reintentos.
 */
function withGetRetry<T>(): MonoTypeOperatorFunction<T> {
  let attempt = 0;
  return (source) =>
    source.pipe(
      timeout(REQUEST_TIMEOUT_MS),
      catchError((error: unknown, retried: Observable<T>) => {
        attempt += 1;
        if (attempt > MAX_GET_RETRIES || !isRetryableError(error)) {
          return throwError(() => error);
        }
        return timer(backoffMs(attempt)).pipe(concatMap(() => retried));
      }),
    );
}

/**
 * Estado de conexión: un éxito enciende, SOLO un fallo de red apaga. El error
 * sigue su curso (reintento agotado, toast, error inline) sin duplicar avisos.
 */
function withNetworkTracking<T extends HttpEvent<unknown>>(
  connectivity: ConnectivityService,
): MonoTypeOperatorFunction<T> {
  return (source) =>
    source.pipe(
      tap((event) => {
        // Solo una respuesta real del servidor enciende la conexión:
        // el stream también emite `Sent` al despachar (sin respuesta aún).
        if (event.type === HttpEventType.Response) connectivity.reportSuccess();
      }),
      catchError((error: unknown) => {
        if (isNetworkError(error)) connectivity.reportFailure();
        Object.assign(error as object, { __connectivityHandled: true });
        return throwError(() => error as HttpErrorResponse);
      }),
    );
}

/**
 * Auth self-hosted por cookies (ver `.auth-migration.md`):
 * - `withCredentials: true` en todo request al backend (la cookie de sesión
 *   viaja sola; dev y prod son cross-origin).
 * - `X-Branch-Id` igual que siempre (solo si el request no lo trae).
 * - No-GET: header `X-XSRF-TOKEN` (token anti-CSRF, pedido lazy una vez).
 * - 401 (cookie expirada) → limpia sesión y va a /login — excepto el login
 *   mismo (401 = credenciales malas) y requests marcados con
 *   `SKIP_SESSION_EXPIRED_REDIRECT` (el caller ya lo maneja).
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const antiforgery = inject(AntiforgeryService);
  const branchContext = inject(BranchContextService);
  const connectivity = inject(ConnectivityService);
  const currentUser = inject(CurrentUserService);
  const session = inject(SessionService);
  const router = inject(Router);

  if (req.url.includes('/api/Auth/health') || req.url.includes('gstatic.com/generate_204')) {
    return next(req);
  }

  if (!req.url.startsWith(BACKEND_URL)) {
    return next(req).pipe(timeout(REQUEST_TIMEOUT_MS), withNetworkTracking(connectivity));
  }

  /** Cookie de sesión + branch en todo request al backend. */
  const withSession = (r: typeof req) => {
    const headers: Record<string, string> = {};
    const existingBranchId = r.headers.get('X-Branch-Id');
    if (!existingBranchId) {
      const branchId = branchContext.getActiveBranchId();
      if (branchId) headers['X-Branch-Id'] = branchId;
    }
    return r.clone({ withCredentials: true, setHeaders: headers });
  };

  const dispatch = (r: typeof req) => {
    // Solo lecturas idempotentes se reintentan solas; una venta duplicada no
    // se arregla con un retry (eso es trabajo del usuario o, a futuro, de
    // idempotency keys).
    const attempt = RETRYABLE_METHODS.has(r.method)
      ? next(r).pipe(withGetRetry())
      : next(r).pipe(timeout(REQUEST_TIMEOUT_MS));

    return attempt.pipe(
      withNetworkTracking(connectivity),
      catchError((error: unknown) => {
        const res = error as HttpErrorResponse;
        const sessionExpired =
          res?.status === 401 &&
          !req.context.get(SKIP_SESSION_EXPIRED_REDIRECT) &&
          !req.url.includes('/api/Auth/login');

        if (sessionExpired) {
          // Cookie muerta (sliding 8h): fuera de la app, sin toast duplicado.
          currentUser.clear();
          branchContext.clear();
          session.clear();
          router.navigate(['/login'], { queryParams: { reason: 'session-expired' } });
        }
        return throwError(() => res);
      }),
    );
  };

  if (SAFE_METHODS.has(req.method)) {
    return dispatch(withSession(req));
  }

  // No-GET: token anti-CSRF antes de despachar (comparte el primer fetch).
  // Si el backend lo rechaza (venció o quedó minteado contra otra sesión —
  // p.ej. un login/logout en otra tab), se renueva y se reintenta UNA vez:
  // el 400 CSRF no ejecutó nada server-side y `catchError` es one-shot.
  return antiforgery.ensure().pipe(
    switchMap((token) =>
      dispatch(withSession(req.clone({ setHeaders: { 'X-XSRF-TOKEN': token } }))),
    ),
    catchError((error: unknown) => {
      if (!isCsrfFailure(error)) {
        return throwError(() => error);
      }
      return antiforgery
        .refresh()
        .pipe(
          switchMap((token) =>
            dispatch(withSession(req.clone({ setHeaders: { 'X-XSRF-TOKEN': token } }))),
          ),
        );
    }),
  );
};
