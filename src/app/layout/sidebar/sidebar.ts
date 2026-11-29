import { Component, computed, inject, HostListener, signal, afterNextRender } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import SideMenuOption from './side-menu-option/side-menu-option';
import { SideBarService } from '@layout/services/side-bar-service';
import { visibleMenu } from '@core/menu/menu-config';
import { BranchContextService } from '@core/services/branch-context-service';
import { ThemeService } from '@core/services/theme.service';

@Component({
  selector: 'app-sidebar',
  imports: [SideMenuOption, RouterLink, RouterLinkActive],
  template: `
    @if (sidebarSvc.isOpen()) {
      <div class="fixed inset-0 z-20 md:hidden bg-black/40" (click)="sidebarSvc.close()"></div>
    }

    <aside
      class="fixed top-0 left-0 z-30 md:sticky md:z-auto md:translate-x-0 flex flex-col w-64 h-screen bg-layout-sidebar text-layout-sidebar-text"
      [class.transition-transform]="ready()"
      [class.duration-300]="ready()"
      [class.ease-in-out]="ready()"
      [class.-translate-x-full]="!sidebarSvc.isOpen()"
      [class.translate-x-0]="sidebarSvc.isOpen()"
    >
      <!-- CABECERA DEL SIDEBAR (Solo móvil para el botón de cerrar) -->
      <div class="flex items-center justify-end p-4 md:hidden">
        <button
          (click)="sidebarSvc.close()"
          class="p-2 rounded-md hover:bg-white/10 text-layout-sidebar-text focus:outline-none focus:ring-2 focus:ring-white/20"
          aria-label="Cerrar menú"
        >
          <!-- Icono de X (SVG) -->
          <svg
            class="h-6 w-6"
            fill="none"
            viewBox="0 0 24 24"
            stroke-width="1.5"
            stroke="currentColor"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div class="flex-1 overflow-y-auto flex flex-col">
        <nav class="px-2 pt-2">
          <a
            #rla="routerLinkActive"
            class="relative flex items-center gap-2 mx-2 px-3 py-2
                   font-inter text-sm font-medium
                   text-layout-sidebar-text rounded-lg
                   transition-colors duration-200
                   hover:bg-white/5
                   focus-visible:outline-none focus-visible:ring-2
                   focus-visible:ring-focus-ring focus-visible:ring-offset-2
                   focus-visible:ring-offset-focus-ring-offset
                   before:absolute before:left-0 before:top-1/2 before:-translate-y-1/2
                   before:w-[3px] before:h-0 before:rounded-full before:bg-layout-nav-active-border
                   before:transition-all before:duration-200"
            routerLink="/dashboard"
            [routerLinkActiveOptions]="{ exact: false }"
            routerLinkActive="bg-layout-nav-active text-layout-nav-active-text font-bold before:!h-5"
            (click)="sidebarSvc.close()"
          >
            <span class="material-icons text-lg">dashboard</span>
            Dashboard
          </a>
        </nav>

        <!-- Menú propio del frontend (rutas/iconos acá, gating por permisos del Me). -->
        <app-side-menu-option [menu]="menu()" (onNavigate)="sidebarSvc.close()" />

        <!-- Theme toggle -->
        <div class="mt-auto px-2 pb-2">
          <button
            type="button"
            (click)="themeSvc.toggle()"
            class="flex w-full items-center gap-2 mx-2 px-3 py-2 font-inter text-sm font-medium text-layout-sidebar-text rounded-lg hover:bg-white/5 transition-colors"
          >
            <span class="material-icons text-lg">{{
              themeSvc.isDark() ? 'light_mode' : 'dark_mode'
            }}</span>
            {{ themeSvc.isDark() ? 'Modo claro' : 'Modo oscuro' }}
          </button>
        </div>
      </div>
    </aside>
  `,
})
export default class Sidebar {
  readonly sidebarSvc = inject(SideBarService);
  readonly branchContext = inject(BranchContextService);
  readonly themeSvc = inject(ThemeService);
  readonly ready = signal(false);

  /** Entradas visibles: features de la branch activa con permiso `read`. */
  readonly menu = computed(() => visibleMenu(this.branchContext.active()?.features));

  constructor() {
    afterNextRender(() => this.ready.set(true));
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.sidebarSvc.close();
  }
}
