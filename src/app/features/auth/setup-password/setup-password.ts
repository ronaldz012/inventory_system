import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { form, FormField, required, validate } from '@angular/forms/signals';
import { ToastService } from '@core/services/toast-service';
import { AuthService } from '../services/auth-service';

interface SetupForm {
  email: string;
  token: string;
  password: string;
  confirmPassword: string;
}

/**
 * Password setup: primer login de usuarios migrados Y reseteo posterior —
 * mismo contrato (`POST /api/Auth/password-setup`, ver `.auth-migration.md`
 * §3.3). El token lo entrega el admin fuera de banda (Fase 1: a mano;
 * Fase 2: botón en el panel de usuarios).
 *
 * No hay pre-verificación del token: el 400 del submit avisa si es inválido
 * o expiró. Se llega prefilleado desde un enlace (`?email=&token=`) o vacío.
 */
@Component({
  selector: 'app-setup-password',
  imports: [FormField],
  templateUrl: './setup-password.html',
})
export default class SetupPassword implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly toast = inject(ToastService);

  submitting = signal(false);
  submitError = signal<string | null>(null);
  showPassword = signal(false);
  showConfirm = signal(false);

  model = signal<SetupForm>({ email: '', token: '', password: '', confirmPassword: '' });

  setupForm = form(this.model, (schemaPath) => {
    required(schemaPath.email, { message: 'El email es requerido' });
    validate(schemaPath.email, ({ value }) =>
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value())
        ? null
        : { kind: 'invalid', message: 'Ingresá un email válido' },
    );
    required(schemaPath.token, { message: 'El token es requerido' });
    required(schemaPath.password, { message: 'La contraseña es requerida' });
    validate(schemaPath.password, ({ value }) =>
      value().length >= 8 ? null : { kind: 'min', message: 'Mínimo 8 caracteres' },
    );
    required(schemaPath.confirmPassword, { message: 'Confirma tu contraseña' });
    validate(schemaPath.confirmPassword, ({ value, valueOf }) => {
      if (value() !== valueOf(schemaPath.password)) {
        return { kind: 'mismatch', message: 'Las contraseñas no coinciden' };
      }
      return null;
    });
  });

  ngOnInit(): void {
    // Prefill del enlace (email + token). Acepta también `code`, el nombre
    // viejo del parámetro, para no romper enlaces ya compartidos.
    const params = this.route.snapshot.queryParamMap;
    const token = params.get('token') ?? params.get('code') ?? '';
    const email = params.get('email') ?? '';
    this.model.set({ email, token, password: '', confirmPassword: '' });
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    if (this.setupForm().invalid() || this.submitting()) return;
    this.submitting.set(true);
    this.submitError.set(null);
    const { email, token, password } = this.model();

    this.authService.passwordSetup(email, token, password).subscribe({
      next: () => {
        this.toast.success('Contraseña configurada. Ingresá con ella.');
        this.router.navigate(['/login'], { queryParams: { email } });
      },
      error: (err: { error?: { detail?: string } | string }) => {
        const detail =
          typeof err?.error === 'string'
            ? err.error
            : (err?.error as { detail?: string } | null)?.detail;
        this.submitError.set(detail ?? 'El enlace de configuración es inválido o ha expirado.');
        this.submitting.set(false);
      },
    });
  }

  toggleShowPassword(): void {
    this.showPassword.update((v) => !v);
  }

  toggleShowConfirm(): void {
    this.showConfirm.update((v) => !v);
  }
}
