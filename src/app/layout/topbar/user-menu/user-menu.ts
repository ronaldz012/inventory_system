import { Component, HostListener, inject } from '@angular/core';
import { AuthService } from '@features/auth/services/auth-service';
import { CurrentUserService } from '@features/auth/services/current-user-service';

@Component({
  selector: 'app-user-menu',
  imports: [],
  templateUrl: './user-menu.html',
  styles: ``,
})
export class UserMenu {
  private readonly auth = inject(AuthService);
  readonly currentUser = inject(CurrentUserService);

  isOpen = false;

  logout(): void {
    // El logout navega a /login y rota el token anti-CSRF (AuthService).
    this.auth.logout();
  }

  @HostListener('document:click', ['$event.target'])
  onDocumentClick(target: EventTarget | null): void {
    if (!(target instanceof HTMLElement)) return;
    if (!target.closest('app-user-menu')) {
      this.isOpen = false;
    }
  }

  get initials(): string {
    return this.currentUser.username
      .split(' ')
      .map((w) => w[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }
}
