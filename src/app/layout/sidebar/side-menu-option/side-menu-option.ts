import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MenuEntry } from '@core/menu/menu-config';

@Component({
  selector: 'app-side-menu-option',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './side-menu-option.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class SideMenuOption {
  /** Entradas ya filtradas por permiso (la selección vive en el sidebar). */
  menu = input.required<MenuEntry[]>();
  onNavigate = output<void>();
}
