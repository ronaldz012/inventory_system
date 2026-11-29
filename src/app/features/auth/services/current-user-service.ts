import { Injectable, signal } from '@angular/core';
import { User } from '../models/session-state';

@Injectable({ providedIn: 'root' })
export class CurrentUserService {
  private readonly _user = signal<User | null>(null);
  private readonly _tenantWidePermissions = signal<string[]>([]);

  readonly user = this._user.asReadonly();
  /** Permisos de administración del tenant (Fase 2: gating de la sección admin). */
  readonly tenantWidePermissions = this._tenantWidePermissions.asReadonly();

  get username(): string {
    return this._user()?.username ?? '';
  }
  get email(): string {
    return this._user()?.email ?? '';
  }
  get id(): GUID {
    return this._user()?.id ?? '';
  }

  set(user: User, tenantWidePermissions: string[] = []): void {
    this._user.set(user);
    this._tenantWidePermissions.set(tenantWidePermissions);
  }

  clear(): void {
    this._user.set(null);
    this._tenantWidePermissions.set([]);
  }
}
