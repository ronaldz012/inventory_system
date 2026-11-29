import { Component, OnInit, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { form, FormField, required, validate } from '@angular/forms/signals';
import { AntiforgeryService } from '@core/services/antiforgery-service';
import { ConnectivityService } from '@core/services/connectivity-service';
import { AuthService } from '../services/auth-service';
import { SessionService } from '../services/session-service';

interface LoginForm {
  email: string;
  password: string;
}

/**
 * Login propio del auth self-hosted (ver `.auth-migration.md` §3.1):
 * `POST /api/Auth/login` — la cookie de sesión la setea el backend.
 *
 * Casos especiales:
 * - 400 "Debe establecer su contraseña…" → /setup-password (PendingPasswordSetup).
 * - `?returnUrl` (guard) / `?reason` (session-expired | deactivated).
 */
@Component({
  selector: 'app-login',
  imports: [FormField],
  templateUrl: './login.html',
})
export default class Login implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly antiforgery = inject(AntiforgeryService);
  private readonly connectivity = inject(ConnectivityService);
  private readonly authService = inject(AuthService);
  private readonly sessionService = inject(SessionService);

  loading = signal(false);
  checking = signal(true);
  errorMessage = signal<string | null>(null);
  loginError = signal<string | null>(null);
  canLogin = signal(false);
  showPassword = signal(false);

  /** Aviso contextual (sesión expirada / cuenta desactivada). */
  notice = signal<string | null>(null);

  model = signal<LoginForm>({ email: '', password: '' });

  loginForm = form(this.model, (schemaPath) => {
    required(schemaPath.email, { message: 'El email es requerido' });
    validate(schemaPath.email, ({ value }) =>
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value())
        ? null
        : { kind: 'invalid', message: 'Ingresá un email válido' },
    );
    required(schemaPath.password, { message: 'La contraseña es requerida' });
  });

  constructor() {
    effect(() => {
      if (this.connectivity.isOnline()) {
        if (!this.checking()) {
          this.errorMessage.set(null);
          this.canLogin.set(true);
        }
      } else {
        this.canLogin.set(false);
        if (!this.checking()) {
          this.errorMessage.set(
            this.connectivity.status() === 'server-down'
              ? 'No pudimos conectar con el servidor.'
              : 'Sin conexión. Revisá tu conexión a internet.',
          );
        }
      }
    });
  }

  ngOnInit(): void {
    this.readQueryParams();
    this.checkConnectivity();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.checkConnectivity());
      window.addEventListener('offline', () => {
        this.canLogin.set(false);
        this.checking.set(false);
        this.errorMessage.set('Sin conexión. Revisá tu conexión a internet.');
      });
    }
  }

  private readQueryParams(): void {
    const params = this.route.snapshot.queryParamMap;
    const reason = params.get('reason');
    if (reason === 'session-expired') {
      this.notice.set('Tu sesión expiró. Iniciá sesión para continuar.');
    } else if (reason === 'deactivated') {
      this.notice.set('Tu cuenta fue desactivada. Contactá a tu administrador.');
    }
    // Email prefilleado (viene del setup-password o del flujo de reset).
    const email = params.get('email');
    if (email) this.model.update((m) => ({ ...m, email }));
  }

  private checkConnectivity(): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.canLogin.set(false);
      this.checking.set(false);
      this.errorMessage.set('Sin conexión. Revisá tu conexión a internet.');
      this.connectivity.reportFailure();
      return;
    }
    this.checking.set(true);
    this.errorMessage.set(null);
    this.connectivity.checkNow().subscribe((ok) => {
      this.checking.set(false);
      if (ok) {
        this.canLogin.set(true);
        this.errorMessage.set(null);
      } else {
        this.canLogin.set(false);
        this.errorMessage.set(
          this.connectivity.status() === 'server-down'
            ? 'No pudimos conectar con el servidor.'
            : 'Sin conexión. Revisá tu conexión a internet.',
        );
      }
    });
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    if (this.loading()) return;

    if (!this.canLogin() || this.checking()) {
      this.errorMessage.set(
        this.connectivity.status() === 'server-down'
          ? 'No pudimos conectar con el servidor.'
          : 'Sin conexión. Revisá tu conexión a internet.',
      );
      return;
    }

    this.loading.set(true);
    this.loginError.set(null);
    const { email, password } = this.model();

    this.authService.login(email, password).subscribe({
      next: () => this.onLoginSuccess(),
      error: (err) => this.onLoginError(err),
    });
  }

  private onLoginSuccess(): void {
    // Rotó la identidad: token anti-CSRF nuevo para las próximas escrituras.
    this.antiforgery.refresh().subscribe({ error: () => {} });
    this.sessionService.restore().subscribe({
      next: () => {
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
        this.router.navigateByUrl(returnUrl?.startsWith('/') ? returnUrl : '/dashboard');
      },
      error: () => {
        this.loading.set(false);
        this.loginError.set('No pudimos cargar tu sesión. Intentá de nuevo.');
      },
    });
  }

  private onLoginError(err: { status?: number; error?: { detail?: string } | string }): void {
    this.loading.set(false);
    const status = err?.status;
    const detail =
      typeof err?.error === 'string'
        ? err.error
        : (err?.error as { detail?: string } | null)?.detail;

    // 400 especial: existe la cuenta pero nunca seteó contraseña (usuario migrado).
    if (status === 400 && String(detail ?? '').includes('Debe establecer')) {
      this.router.navigate(['/setup-password'], {
        queryParams: { email: this.model().email },
      });
      return;
    }
    if (status === 403) {
      this.loginError.set('Cuenta bloqueada por intentos fallidos. Intentá más tarde.');
      return;
    }
    this.loginError.set(detail ?? 'Email o contraseña incorrectos.');
  }

  toggleShowPassword(): void {
    this.showPassword.update((v) => !v);
  }

  retry(): void {
    this.checkConnectivity();
  }
}
