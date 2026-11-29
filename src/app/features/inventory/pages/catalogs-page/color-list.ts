import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ColorService } from '@features/inventory/services/color-service';
import CreateColor from '@features/inventory/components/create-color/create-color.component';
import EditColor from '@features/inventory/components/edit-color/edit-color';
import { ConfirmActionModal } from '@features/inventory/pages/transfer-page/confirm-action-modal/confirm-action-modal';
import { Color } from '@features/inventory/dtos/colors/color';
import { UpdateColorDto } from '@features/inventory/dtos/colors/update-color-dto';
import { ToastService } from '@core/services/toast-service';
import { closeModal, getModalId, openModal } from '@shared/utils/modal-query';
import { PermissionService } from '@features/auth/services/permission-service';
import CatalogList from './catalog-list';

@Component({
  selector: 'app-color-list',
  imports: [CatalogList, CreateColor, EditColor, ConfirmActionModal],
  template: `
    <div class="flex flex-col gap-4 w-full">
      <div class="flex items-center justify-between gap-3">
        <div class="relative flex-1 max-w-xs">
          <span
            class="material-icons absolute left-3 top-1/2 -translate-y-1/2 text-text-soft text-lg"
            >search</span
          >
          <input
            type="text"
            placeholder="Buscar color..."
            [value]="query()"
            (input)="onQuery($event)"
            class="w-full pl-9 pr-3 py-2 text-sm text-text-main bg-bg-surface border border-border rounded-lg
                   focus:outline-none focus:border-border-strong focus:ring-2 focus:ring-ring-focus-ring"
          />
        </div>

        <div class="flex items-center gap-3 shrink-0">
          <label
            class="flex items-center gap-2 cursor-pointer select-none"
            title="Mostrar también inactivos"
          >
            <span class="relative inline-flex items-center">
              <input
                type="checkbox"
                class="sr-only peer"
                [checked]="includeInactive()"
                (change)="onToggleInactive($event)"
              />
              <div
                class="w-9 h-5 bg-bg-muted rounded-full peer peer-checked:bg-accent-ui peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all"
              ></div>
            </span>
            <span class="text-sm text-text-muted">Incluir inactivos</span>
          </label>

          @if (perm.can('inventory','products','create')) {
          <button
            type="button"
            (click)="openCreate()"
            class="btn btn-primary btn-sm flex items-center gap-1"
          >
            <span class="material-icons text-base">add</span>
            Nuevo color
          </button>
          }
        </div>
      </div>

      <app-catalog-list
        [loading]="loading()"
        [items]="filtered()"
        [headers]="['Nombre', 'Estado', '']"
        cols="1fr 90px 72px"
        [emptyMessage]="emptyMessage()"
        [itemTemplate]="rowTpl"
      />
    </div>

    <ng-template #rowTpl let-color>
      <div
        class="hidden lg:grid px-4 py-3 border-b border-border last:border-0 hover:bg-accent-ui/5 transition-colors items-center"
        style="grid-template-columns: 1fr 90px 72px"
      >
        <span class="text-sm font-medium text-text-main truncate">{{ color.name }}</span>
        <span class="inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold justify-self-start"
          [class]="color.isActive ? 'bg-feedback-success text-feedback-success-text' : 'bg-feedback-warning text-feedback-warning-text'">
          {{ color.isActive ? 'Activo' : 'Inactivo' }}
        </span>
        <div class="flex justify-end gap-1">
          @if (perm.can('inventory','products','update')) {
          <button type="button" (click)="openStatusConfirm(color)" class="action-btn" [class.action-btn--edit]="color.isActive" [class.action-btn--delete]="!color.isActive" [title]="color.isActive ? 'Desactivar' : 'Activar'">
            <span class="material-icons text-base">{{ color.isActive ? 'toggle_on' : 'toggle_off' }}</span>
          </button>
          <button type="button" (click)="openEdit(color)" class="action-btn action-btn--edit" title="Editar">
            <span class="material-icons text-base">edit</span>
          </button>
          }
        </div>
      </div>

      <div class="lg:hidden px-4 py-3 border-b border-border last:border-0 flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-sm font-semibold text-text-main truncate">{{ color.name }}</span>
          <span class="inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold shrink-0"
            [class]="color.isActive ? 'bg-feedback-success text-feedback-success-text' : 'bg-feedback-warning text-feedback-warning-text'">
            {{ color.isActive ? 'Activo' : 'Inactivo' }}
          </span>
        </div>
        <div class="flex items-center gap-3">
          @if (perm.can('inventory','products','update')) {
          <button type="button" (click)="openStatusConfirm(color)" class="action-text" [class.action-text--edit]="color.isActive" [class.action-text--delete]="!color.isActive">
            {{ color.isActive ? 'Desactivar' : 'Activar' }}
          </button>
          <button type="button" (click)="openEdit(color)" class="action-text action-text--edit">Editar</button>
          }
        </div>
      </div>
    </ng-template>

    @if (showCreate()) {
      <div
        class="fixed inset-0 bg-overlay z-40 flex items-center justify-center p-4"
        (click)="closeCreate()"
      >
        <div class="w-full max-w-xs" (click)="$event.stopPropagation()">
          <app-create-color
            [initialName]="''"
            (created)="onCreated($event)"
            (closed)="closeCreate()"
          />
        </div>
      </div>
    }

    @if (editing()) {
      <div
        class="fixed inset-0 bg-overlay z-40 flex items-center justify-center p-4"
        (click)="closeEdit()"
      >
        <div class="w-full max-w-xs" (click)="$event.stopPropagation()">
          <app-edit-color
            [item]="editing()!"
            [saving]="saving()"
            (saved)="onUpdated($event)"
            (closed)="closeEdit()"
          />
        </div>
      </div>
    }

    @if (statusConfirm()) {
      <app-confirm-action-modal
        [title]="statusConfirm()!.isActive ? '¿Desactivar color?' : '¿Activar color?'"
        [description]="
          statusConfirm()!.isActive
            ? 'El color dejará de estar disponible para nuevas variantes.'
            : 'El color volverá a estar disponible para nuevas variantes.'
        "
        [confirmLabel]="statusConfirm()!.isActive ? 'Sí, desactivar' : 'Sí, activar'"
        [submitting]="saving()"
        (confirm)="onStatusConfirm()"
        (close)="closeModal()"
      />
    }
  `,
})
export default class ColorList {
  readonly perm = inject(PermissionService);
  readonly service = inject(ColorService);
  private toastService = inject(ToastService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  items = signal<Color[]>([]);
  loading = signal(false);

  query = signal('');
  includeInactive = signal(false);

  showCreate = signal(false);
  editing = signal<Color | null>(null);
  statusConfirm = signal<Color | null>(null);
  saving = signal(false);

  filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = this.items();
    if (!q) return all;
    return all.filter((c) => c.name.toLowerCase().includes(q));
  });

  emptyMessage = computed(() =>
    this.query() ? 'No hay colores que coincidan con tu búsqueda.' : 'Registrá tu primer color.',
  );

  constructor() {
    this.load();
    this.route.queryParamMap.subscribe((params) => {
      const tab = params.get('tab');
      const modal = params.get('modal');
      if (tab && tab !== 'colores') {
        this.showCreate.set(false);
        this.editing.set(null);
        this.statusConfirm.set(null);
        return;
      }
      this.showCreate.set(modal === 'create');
      const editId = getModalId(modal, 'edit');
      const statusId = getModalId(modal, 'status');
      if (editId) {
        this.editing.set(this.items().find((b) => b.id === editId) ?? null);
      } else {
        this.editing.set(null);
      }
      if (statusId) {
        this.statusConfirm.set(this.items().find((b) => b.id === statusId) ?? null);
      } else {
        this.statusConfirm.set(null);
      }
    });
  }

  closeModal(): void {
    closeModal(this.router, this.route);
  }

  load(): void {
    this.loading.set(true);
    this.service.getAll(this.includeInactive()).subscribe({
      next: (data) => {
        this.items.set(data);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  onQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  onToggleInactive(event: Event): void {
    this.includeInactive.set((event.target as HTMLInputElement).checked);
    this.load();
  }

  openCreate(): void {
    if (!this.perm.can('inventory','products','create')) return;
    openModal(this.router, this.route, 'create');
  }

  onCreated(color: Color): void {
    this.toastService.success('Color creado');
    this.closeCreate();
    this.load();
  }

  openEdit(color: Color): void {
    if (!this.perm.can('inventory','products','update')) return;
    openModal(this.router, this.route, `edit:${ color.id }`);
  }

  closeEdit(): void {
    this.closeModal();
  }

  onUpdated(dto: UpdateColorDto): void {
    const id = this.editing()!.id;
    this.saving.set(true);
    this.service.updateItem(id, dto).subscribe({
      next: () => {
        this.saving.set(false);
        this.toastService.success('Color actualizado');
        this.closeEdit();
        this.load();
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const e = err as { error?: { detail?: string; title?: string }; message?: string };
        this.toastService.error(e?.error?.detail || e?.error?.title || e?.message || 'Error al actualizar el color.');
      },
    });
  }

  openStatusConfirm(color: Color): void {
    if (!this.perm.can('inventory','products','update')) return;
    openModal(this.router, this.route, `status:${ color.id }`);
  }

  onStatusConfirm(): void {
    const id = this.statusConfirm()!.id;
    this.saving.set(true);
    this.service.updateStatus(id).subscribe({
      next: (isActive) => {
        this.saving.set(false);
        this.items.update((list) => list.map((c) => (c.id === id ? { ...c, isActive } : c)));
        this.toastService.success(isActive ? 'Color activado' : 'Color desactivado');
        this.closeModal();
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const e = err as { error?: { detail?: string; title?: string }; message?: string };
        this.toastService.error(e?.error?.detail || e?.error?.title || e?.message || 'Error al cambiar el estado del color.');
      },
    });
  }

  closeCreate(): void {
    this.closeModal();
  }
}
