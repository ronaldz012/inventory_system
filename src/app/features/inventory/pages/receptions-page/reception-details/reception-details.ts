import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { MoneyPipe } from '@shared/pipes/money-pipe';
import { Observable, map, throwError } from 'rxjs';
import {
  CheckActionResult,
  VerifyActionModal,
} from '@shared/components/verify-action-modal/verify-action-modal';

import { ReceptionService } from '../../../services/reception-service';
import { LabelData } from '../../../interfaces/reception-labels';
import { LabelPrintService, SheetFormat } from '../../../services/print-label-service';
import { ReceptionLabelsDto } from '../../../dtos/receptions/reception-labels-dto';
import { ReceptionStatus } from '../../../dtos/receptions/stock-reception-list-dto';
import {
  StockReceptionDetailDto,
  MIN_UNIT_COST,
} from '../../../dtos/receptions/stock-reception-details-dto';
import SkeletonList from '@shared/ui/skeleton-list/skeleton-list';
import { ModalStackService, useStackedModal } from '@core/modal-stack-service';
import { ConfirmActionModal } from '../../transfer-page/confirm-action-modal/confirm-action-modal';
import { ReceptionConfirmModal } from '../reception-form/reception-confirm-modal';
import { ToastService } from '@core/services/toast-service';
import { PermissionService } from '@features/auth/services/permission-service';
import { BranchContextService } from '@core/services/branch-context-service';

@Component({
  selector: 'app-reception-details',
  imports: [
    RouterLink,
    DatePipe,
    MoneyPipe,
    SkeletonList,
    VerifyActionModal,
    ReceptionConfirmModal,
    ConfirmActionModal,
  ],
  templateUrl: './reception-details.html',
  styles: `
    @keyframes fade-up {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
    .fade-up {
      animation: fade-up 240ms ease both;
    }
  `,
})
export default class ReceptionDetails implements OnInit, OnDestroy {
  private receptionService = inject(ReceptionService);
  private route = inject(ActivatedRoute);
  private stack = inject(ModalStackService);
  readonly router = inject(Router);
  private toast = inject(ToastService);
  readonly perm = inject(PermissionService);
  readonly branchContext = inject(BranchContextService);

  readonly Status = ReceptionStatus;

  reception = signal<StockReceptionDetailDto | null>(null);
  loading = signal(true);
  error = signal<string | null>(null);

  /** Ítems sin costo: el borrador los permite, el confirm no (mín. Bs 0.50). */
  uncostedCount = computed(
    () => this.reception()?.items.filter((i) => i.unitCost < MIN_UNIT_COST).length ?? 0,
  );
  /** Borrador sin ítems: puede existir (contenedor), pero no confirmarse. */
  itemsCount = computed(() => this.reception()?.items.length ?? 0);
  readonly MIN_UNIT_COST = MIN_UNIT_COST;

  /** Para el modal de confirmación (el mismo del alta). */
  totalUnits = computed(
    () => this.reception()?.items.reduce((sum, i) => sum + i.quantityReceived, 0) ?? 0,
  );
  productCount = computed(() => this.reception()?.items.length ?? 0);
  totalCost = computed(() => this.reception()?.totalCost ?? 0);
  providerName = computed(() => this.reception()?.providerName ?? '—');

  rollbackModalOpen = signal(false);
  private rollbackModal = useStackedModal(this.stack, this.rollbackModalOpen);

  /** Confirmación de borrador → deja de ser draft e ingresa stock. */
  confirming = signal(false);
  confirmModalOpen = signal(false);
  private confirmModal = useStackedModal(
    this.stack,
    this.confirmModalOpen,
    () => !this.confirming(),
  );

  /** Eliminación de borrador — permiso receptions `delete`, solo status Draft. */
  deleting = signal(false);
  deleteModalOpen = signal(false);
  private deleteModal = useStackedModal(this.stack, this.deleteModalOpen, () => !this.deleting());
  private printService = inject(LabelPrintService);

  sheetFormat = signal<SheetFormat>('a4');
  readonly sheetOptions: { value: SheetFormat; label: string }[] = [
    { value: 'a4', label: 'A4 · 56' },
    { value: 'a5', label: 'A5 · 24' },
    { value: 'a6', label: 'A6 · 12' },
  ];

  onSheetFormatChange(value: string): void {
    this.sheetFormat.set(value as SheetFormat);
  }

  goBack(): void {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      this.router.navigate(['inventory', 'receptions']);
    }
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.loadDetail(id);
  }

  ngOnDestroy(): void {
    this.rollbackModal.destroy();
    this.confirmModal.destroy();
    this.deleteModal.destroy();
  }

  private loadDetail(id: GUID): void {
    this.loading.set(true);
    this.error.set(null);
    this.receptionService.getReceptionDetail(id).subscribe({
      next: (data) => {
        this.reception.set(data);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No se pudo cargar la recepción.');
        this.loading.set(false);
      },
    });
  }

  // ── Modal: Rollback ───────────────────────────────────────────────────────
  openRollbackModal(): void {
    this.rollbackModal.open();
  }
  closeRollbackModal(): void {
    this.rollbackModal.close();
  }

  onRollbackSuccess(): void {
    this.closeRollbackModal();
    this.goBack();
  }

  // ── Modal: Eliminar borrador ───────────────────────────────────────────────
  openDeleteModal(): void {
    this.deleteModal.open();
  }

  closeDeleteModal(): void {
    this.deleteModal.close();
  }

  executeDelete(): void {
    const id = this.reception()?.id;
    if (!id || this.deleting()) return;

    this.deleting.set(true);
    this.receptionService.deleteDraft(id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.closeDeleteModal();
        this.toast.success('Borrador eliminado.');
        // Atrás natural (mismo patrón que el revert): pop de la entrada del
        // detalle muerto, sin duplicar la entrada del listado. Deep link sin
        // historial → reemplazo (no hay listado previo que duplicar).
        if (window.history.length > 1) {
          window.history.back();
        } else {
          this.router.navigate(['inventory', 'receptions'], { replaceUrl: true });
        }
      },
      error: (err: unknown) => {
        this.deleting.set(false);
        const e = err as { error?: { detail?: string; title?: string }; message?: string };
        const msg =
          e?.error?.detail ||
          e?.error?.title ||
          'No se pudo eliminar el borrador. Intentá de nuevo.';
        this.toast.error(msg);
      },
    });
  }

  // ── Modal: Confirmar borrador ─────────────────────────────────────────────
  openConfirmModal(): void {
    if (this.itemsCount() === 0 || this.uncostedCount() > 0) return;
    this.confirmModal.open();
  }

  closeConfirmModal(): void {
    this.confirmModal.close();
  }

  executeConfirm(): void {
    const id = this.reception()?.id;
    if (!id || this.confirming()) return;

    this.confirming.set(true);
    this.receptionService.confirmReception(id).subscribe({
      next: () => {
        this.confirming.set(false);
        this.closeConfirmModal();
        this.toast.success('Recepción confirmada.');
        this.loadDetail(id);
      },
      error: (err: unknown) => {
        this.confirming.set(false);
        const e = err as { error?: { detail?: string; title?: string }; message?: string };
        const msg =
          e?.error?.detail ||
          e?.error?.title ||
          'No se pudo confirmar la recepción. Intentá de nuevo.';
        this.toast.error(msg);
      },
    });
  }

  readonly rollbackReasonMessages: Record<string, string> = {
    ALREADY_REVERTED: 'Esta recepción ya fue revertida anteriormente.',
    OUTDATED: 'No se puede revertir: la recepción supera las 24 horas.',
    NOT_ENOUGH_STOCK: 'No se puede revertir: stock insuficiente en la sucursal.',
  };

  readonly checkRollback = (): Observable<CheckActionResult> => {
    const id = this.reception()?.id;
    if (!id) return throwError(() => new Error('Sin recepción'));
    return this.receptionService
      .checkCanRevert(id)
      .pipe(map((r) => ({ canProceed: r.canRevert, reason: r.reason || undefined })));
  };

  readonly executeRollback = (): Observable<void> => {
    const id = this.reception()?.id;
    if (!id) return throwError(() => new Error('Sin recepción'));
    return this.receptionService.rollbackReception(id).pipe(map(() => void 0));
  };

  // ── Helpers ───────────────────────────────────────────────────────────────
  statusClasses(s: ReceptionStatus): string {
    const map: Record<ReceptionStatus, string> = {
      [ReceptionStatus.Borrador]: 'badge-warning',
      [ReceptionStatus.Confirmado]: 'badge-success',
      [ReceptionStatus.Rechazado]: 'badge-error',
      [ReceptionStatus.Revertida]: 'badge-error',
    };
    return map[s];
  }

  /** Items agrupados producto → color (solo vista): preserva el orden del backend. */
  groupedItems = computed(() => {
    const items = this.reception()?.items ?? [];
    interface SizeRow {
      size: string;
      qty: number;
      unitCost: number;
      subtotal: number;
      sku: string;
    }
    interface ColorGroup {
      color: string;
      units: number;
      subtotal: number;
      unitCost: number | null;
      summary: string;
      skus: string;
      sizes: SizeRow[];
    }
    interface ProductGroup {
      productId: GUID;
      productName: string;
      brandName: string;
      units: number;
      subtotal: number;
      colors: ColorGroup[];
    }
    const products = new Map<GUID, ProductGroup>();
    for (const item of items) {
      let p = products.get(item.productId);
      if (!p) {
        p = {
          productId: item.productId,
          productName: item.productName,
          brandName: item.brandName,
          units: 0,
          subtotal: 0,
          colors: [],
        };
        products.set(item.productId, p);
      }
      let c = p.colors.find((g) => g.color === item.color);
      if (!c) {
        c = {
          color: item.color,
          units: 0,
          subtotal: 0,
          unitCost: item.unitCost,
          summary: '',
          skus: '',
          sizes: [],
        };
        p.colors.push(c);
      }
      if (c.unitCost !== item.unitCost) c.unitCost = null;
      c.sizes.push({
        size: item.size,
        qty: item.quantityReceived,
        unitCost: item.unitCost,
        subtotal: item.subtotal,
        sku: item.sku,
      });
      c.units += item.quantityReceived;
      c.subtotal += item.subtotal;
      p.units += item.quantityReceived;
      p.subtotal += item.subtotal;
    }
    for (const p of products.values()) {
      for (const c of p.colors) {
        c.summary = c.sizes.map((s) => `${s.size} ×${s.qty}`).join(' · ');
        c.skus = [...new Set(c.sizes.map((s) => s.sku))].join(' · ');
      }
    }
    return [...products.values()];
  });

  get totalQuantity(): number {
    return this.reception()?.items.reduce((sum, i) => sum + i.quantityReceived, 0) ?? 0;
  }

  async generarEtiquetas(): Promise<void> {
    const id = this.reception()?.id;
    if (!id) return;

    this.loading.set(true);

    this.receptionService.getReceptionLabels(id).subscribe({
      next: async (data: ReceptionLabelsDto) => {
        try {
          const labels: LabelData[] = data.items.flatMap((item) =>
            Array.from({ length: item.quantity }, (): LabelData => ({
              variantId: item.variantId,
              sku: item.sku,
              productName: item.productName,
              brandName: item.brandName,
              size: item.size,
              color: item.color,
              gender: item.gender,
              price: item.price,
              receptionId: data.receptionId,
            })),
          );
          const doc = await this.printService.generatePdfCompact(labels, this.sheetFormat());
          doc.save(
            `etiquetas-recepcion-${data.number ?? data.receptionId}-${this.sheetFormat()}.pdf`,
          );
        } catch (e) {
          console.error('Error generando PDF de etiquetas', e);
        } finally {
          this.loading.set(false);
        }
      },
      error: () => {
        this.loading.set(false);
        console.error('No se pudieron obtener las etiquetas.');
      },
    });
  }

  protected readonly print = print;
}
