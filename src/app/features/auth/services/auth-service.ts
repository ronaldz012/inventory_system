import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { AntiforgeryService } from '@core/services/antiforgery-service';
import { BranchContextService } from '@core/services/branch-context-service';
import { environment } from 'environments/environment';
import { CurrentUserService } from './current-user-service';
import { SessionService } from './session-service';

/**
 * Auth self-hosted por cookies (ver `.auth-migration.md` §3): el interceptor
 * agrega `withCredentials` + el header anti-CSRF; acá solo los endpoints.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly currentUserService = inject(CurrentUserService);
  private readonly branchContext = inject(BranchContextService);
  private readonly sessionService = inject(SessionService);
  private readonly antiforgery = inject(AntiforgeryService);
  private readonly url = environment.BACKEND_URL + '/api/Auth';

  /**
   * `POST /api/Auth/login` — la cookie de sesión la setea el backend.
   * Errores esperados (los maneja el caller):
   * - 401 email/contraseña incorrectos · 403 cuenta bloqueada.
   * - 400 "Debe establecer su contraseña…" → flujo de setup (`PendingPasswordSetup`).
   */
  login(email: string, password: string): Observable<boolean> {
    return this.http.post<boolean>(`${this.url}/login`, { email, password });
  }

  /**
   * `POST /api/Auth/password-setup` — primer login Y reseteo (mismo flujo):
   * el token lo entrega el admin fuera de banda.
   * 400 = token inválido o expirado.
   */
  passwordSetup(email: string, token: string, newPassword: string): Observable<boolean> {
    return this.http.post<boolean>(`${this.url}/password-setup`, { email, token, newPassword });
  }

  logout(): void {
    // El token anti-CSRF se mintea CONTRA una sesión concreta: hay que
    // renovarlo recién cuando el logout RESPONDIÓ (la sesión vieja murió).
    // Un GET en paralelo mintea contra la sesión que estamos cerrando y el
    // token queda inválido para el próximo login.
    const renewCsrf = () => this.antiforgery.refresh().subscribe({ error: () => {} });
    this.http.post(`${this.url}/logout`, null).subscribe({
      complete: renewCsrf,
      error: renewCsrf,
    });
    this.currentUserService.clear();
    this.branchContext.clear();
    this.sessionService.clear();
    this.router.navigate(['/login']);
  }
}
