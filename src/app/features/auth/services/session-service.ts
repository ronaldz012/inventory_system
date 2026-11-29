import { inject, Injectable } from '@angular/core';
import { HttpContext, HttpClient } from '@angular/common/http';
import { environment } from 'environments/environment';
import { Observable, of, map, tap, catchError, throwError, finalize } from 'rxjs';
import { SessionState } from '../models/session-state';
import { CurrentUserService } from './current-user-service';
import { BranchContextService } from '@core/services/branch-context-service';
import { SKIP_SESSION_EXPIRED_REDIRECT } from '@core/auth/http-tokens';

@Injectable({ providedIn: 'root' })
export class SessionService {
  private http = inject(HttpClient);
  private currentUser = inject(CurrentUserService);
  private branchContext = inject(BranchContextService);
  private url = environment.BACKEND_URL + '/api/Auth';

  private _restored = false;
  private inflight$: Observable<void> | null = null;

  /**
   * Hidrata la sesión una vez por carga (o tras logout) con `GET /Me`.
   * El 401 lo maneja el caller (authGuard → /login con returnUrl): el flag
   * de contexto evita el redirect genérico del interceptor.
   */
  restore(): Observable<void> {
    if (this._restored) return of(void 0);
    if (this.inflight$) return this.inflight$;

    this.inflight$ = this.http
      .get<SessionState>(`${this.url}/Me`, {
        context: new HttpContext().set(SKIP_SESSION_EXPIRED_REDIRECT, true),
      })
      .pipe(
        tap((res) => {
          this.currentUser.set(res.user, res.tenantWidePermissions ?? []);
          this.branchContext.initialize(res.branches);
          this._restored = true;
        }),
        map(() => void 0),
        catchError((err) => {
          this._restored = false;
          this.currentUser.clear();
          this.branchContext.clear();
          return throwError(() => err);
        }),
        finalize(() => {
          this.inflight$ = null;
        }),
      );
    return this.inflight$;
  }

  clear(): void {
    this._restored = false;
    this.inflight$ = null;
  }
}
