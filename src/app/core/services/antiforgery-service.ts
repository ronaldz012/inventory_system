import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, finalize, map, of, share, tap } from 'rxjs';
import { environment } from 'environments/environment';

/**
 * Token anti-CSRF del auth self-hosted (ver `.auth-migration.md` §2): viaja
 * en el header `X-XSRF-TOKEN` de todo método no-GET — lo agrega el
 * auth-interceptor.
 *
 * Se guarda del BODY de `GET /api/Auth/antiforgery`, no de la cookie
 * `XSRF-TOKEN`: en producción la app (app.mitalla.net) no puede leer cookies
 * del API (api.mitalla.net) por ser cross-origin. Por eso también se
 * desactiva el XSRF built-in de Angular (app.config: `withNoXsrfProtection`).
 *
 * Es lazy — lo pide el primer no-GET — y se renueva tras login/logout porque
 * en ambos casos rota la identidad de la sesión.
 */
@Injectable({ providedIn: 'root' })
export class AntiforgeryService {
  private readonly http = inject(HttpClient);
  private readonly url = environment.BACKEND_URL + '/api/Auth/antiforgery';

  private token: string | null = null;
  private inflight$: Observable<string> | null = null;

  /** Emite el token vigente; si no hay, pide uno (compartiendo el request). */
  ensure(): Observable<string> {
    if (this.token) return of(this.token);
    if (!this.inflight$) {
      this.inflight$ = this.http.get<{ token: string }>(this.url).pipe(
        map((res) => res.token),
        tap((token) => (this.token = token)),
        finalize(() => (this.inflight$ = null)),
        share(),
      );
    }
    return this.inflight$;
  }

  /** Fuerza que el próximo `ensure()` pida un token nuevo (tras login/logout). */
  refresh(): Observable<string> {
    this.token = null;
    return this.ensure();
  }
}
