import {
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  OnInit,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { MoneyPipe } from '@shared/pipes/money-pipe';
import SkeletonList from '@shared/ui/skeleton-list/skeleton-list';
import { Paginator } from '@shared/components/app-paginator/app-paginator';
import { readQuery, writeQuery } from '@shared/utils/list-query';
import { BranchContextService } from '@core/services/branch-context-service';
import { Branch } from '@features/auth/models/session-state';
import {
  isBarcodeApiAvailable,
  QrScannerModal,
} from '@features/sales/components/qr-scanner-modal/qr-scanner-modal';
import { CategoryService } from '../../../services/category-service';
import { ProductStatsService } from '../../../services/product-stats-service';
import { PagedResult } from '../../../dtos/paged-result';
import {
  daysAgoRange,
  defaultStatsState,
  isStatsDefault,
  LOW_COVER_WEEKS,
  matchPeriod,
  parseProductStatsView,
  ProductStatsFilters,
  ProductStatsViewState,
  sameStatsBase,
  sameStatsTable,
  serializeProductStatsView,
  STALLED_DAYS,
  STALLED_MAX_NET_UNITS,
  STATS_PERIOD_LABELS,
  STATS_SORT_LABELS,
  STATS_VIEW_LABELS,
  StatsSortBy,
  viewOf,
} from '../../../dtos/stats/product-stats-query-dto';
import { ProductStatsSummaryDto } from '../../../dtos/stats/product-stats-summary-dto';
import { ProductStatsVariantRow } from '../../../dtos/stats/product-stats-variant-dto';
import ProductStatsPanel from './product-stats-panel/product-stats-panel';

const SEARCH_DEBOUNCE_MS = 350;
/** Umbrales de fallback hasta que llega `capabilities` del server. */
const COVER_CRIT_FALLBACK = 3;
const COVER_OK_FALLBACK = 8;

/**
 * Estadísticas de Productos (`/inventory/products/stats`) — UNA pantalla.
 *
 * El PERÍODO es la única ventana de ventas (master). Las vistas (estancados /
 * por acabarse) son presets de UI que combinan período, filtros y orden; el
 * backend no conoce "recetas", solo filtros genéricos. La vista se DERIVA del
 * estado (`viewOf`) y el panel es un borrador (`app-product-stats-panel`).
 *
 * La toolbar tiene buscador, alcance de sucursales (aplica al instante) y el
 * botón del panel. El semáforo y la reposición vienen del backend
 * (`coverStatus`, `suggestedRestockUnits`).
 */
@Component({
  selector: 'app-product-stats',
  imports: [MoneyPipe, SkeletonList, Paginator, QrScannerModal, ProductStatsPanel],
  templateUrl: './product-stats.html',
})
export default class ProductStats implements OnInit, OnDestroy {
  private readonly statsService = inject(ProductStatsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly branchContext = inject(BranchContextService);
  readonly categoryService = inject(CategoryService);

  // ── Datos ───────────────────────────────────────────────────────────────

  /** Summary de la vista base: dinero del header, capabilities y totales. */
  header = signal<ProductStatsSummaryDto | null>(null);
  /** Conteo del preset "estancados" (con su propia ventana de 60 días). */
  stalledSummary = signal<ProductStatsSummaryDto | null>(null);
  /** Conteo del preset "por acabarse" (con el período actual). */
  lowCoverSummary = signal<ProductStatsSummaryDto | null>(null);

  error = signal<string | null>(null);

  rows = signal<PagedResult<ProductStatsVariantRow> | null>(null);
  rowsLoading = signal(true);
  rowsError = signal<string | null>(null);

  panelOpen = signal(false);
  searchValue = signal('');
  /** `BarcodeDetector` solo existe en algunos navegadores (mismo gate que ventas). */
  scannerAvailable = signal(false);

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private lastLoaded: ProductStatsViewState | null = null;

  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /** Estado aplicado (URL = fuente de verdad). */
  readonly state = computed<ProductStatsViewState>(() =>
    parseProductStatsView(readQuery(this.queryParams())),
  );

  // ── Sucursales del scope ────────────────────────────────────────────────

  /** Opciones: branches donde el actor tiene `products` + `stats`. */
  readonly statsBranches = computed<Branch[]>(() =>
    this.branchContext.available().filter((b) => {
      const f = b.features.find((x) => x.key === 'products');
      return !!f && (f.permissions.includes('*') || f.permissions.includes('stats'));
    }),
  );

  readonly showBranchPicker = computed(() => this.statsBranches().length > 1);

  /** Sucursal elegida saneada (un `branch` viejo en la URL no cuenta). */
  readonly activeBranch = computed<GUID | undefined>(() => {
    const chosen = this.state().branch;
    return chosen && this.statsBranches().some((b) => b.branchId === chosen) ? chosen : undefined;
  });

  /** Header `X-Branch-Id`: la elegida o todas las permitidas (coma-separadas). */
  readonly branchIds = computed(
    () =>
      this.activeBranch() ??
      this.statsBranches()
        .map((b) => b.branchId)
        .join(','),
  );

  readonly scopeLabel = computed(() => {
    const chosen = this.activeBranch();
    if (chosen) {
      return this.statsBranches().find((b) => b.branchId === chosen)?.branchName ?? '—';
    }
    return `Todas (${this.statsBranches().length})`;
  });

  // ── Capacidades (server truth) ──────────────────────────────────────────

  readonly capabilities = computed(() => this.header()?.capabilities ?? null);
  readonly canSeeCost = computed(() => this.capabilities()?.canSeeCost ?? false);
  readonly canSeeRevenue = computed(() => this.capabilities()?.canSeeRevenue ?? false);
  readonly coverCritWeeks = computed(
    () => this.capabilities()?.coverCritWeeks ?? COVER_CRIT_FALLBACK,
  );
  readonly coverOkWeeks = computed(() => this.capabilities()?.coverOkWeeks ?? COVER_OK_FALLBACK);

  // ── Vista (derivada) + filtros activos ──────────────────────────────────

  readonly view = computed(() => viewOf(this.state()));
  readonly periodValue = computed(() => matchPeriod(this.state()));

  readonly stalledCount = computed(() => this.stalledSummary()?.totals.variantsInScope ?? null);
  readonly lowCoverCount = computed(() => this.lowCoverSummary()?.totals.variantsInScope ?? null);

  /** Filtros de catálogo/búsqueda activos (para el punto del botón). */
  readonly hasActiveFilters = computed(() => {
    const s = this.state();
    return !!(s.search || s.categoryId || s.gender);
  });

  /** ¿Hay algo fuera de fábrica? (para mostrar "Limpiar"). */
  readonly hasAnyNonDefault = computed(() => !isStatsDefault(this.state()));

  /** Resumen del botón del panel: vista · período · orden. */
  readonly toolbarSummary = computed(() => {
    const s = this.state();
    const period = this.periodValue();
    const periodLabel =
      period === 'custom' ? `${shortDay(s.from)} – ${shortDay(s.to)}` : STATS_PERIOD_LABELS[period];
    const sort = `${STATS_SORT_LABELS[s.sortBy]} ${s.sortDescending ? '↓' : '↑'}`;
    const view = this.view();
    const viewLabel = view === 'default' ? '' : `${STATS_VIEW_LABELS[view]} · `;
    return `${viewLabel}${periodLabel} · ${sort}`;
  });

  /** Opciones de orden visibles según permisos (sin plata no se ofrece). */
  readonly sortOptions = computed<{ value: StatsSortBy; label: string }[]>(() => {
    const options: { value: StatsSortBy; label: string }[] = [
      { value: 'Units', label: STATS_SORT_LABELS.Units },
      { value: 'WeeksOfCover', label: STATS_SORT_LABELS.WeeksOfCover },
      { value: 'DaysSinceLastSale', label: STATS_SORT_LABELS.DaysSinceLastSale },
      { value: 'SellThrough', label: STATS_SORT_LABELS.SellThrough },
      { value: 'Stock', label: STATS_SORT_LABELS.Stock },
    ];
    if (this.canSeeRevenue()) options.push({ value: 'Revenue', label: STATS_SORT_LABELS.Revenue });
    if (this.canSeeCost()) {
      options.push({ value: 'StockValue', label: STATS_SORT_LABELS.StockValue });
      options.push({ value: 'Margin', label: STATS_SORT_LABELS.Margin });
    }
    options.push({ value: 'ProductName', label: STATS_SORT_LABELS.ProductName });
    options.push({ value: 'Sku', label: STATS_SORT_LABELS.Sku });
    return options;
  });

  /** Grilla de la tabla según la vista: columnas contextuales, nunca todas. */
  readonly gridCols = computed(() => {
    const view = this.view();
    const cost = this.canSeeCost();
    if (view === 'stalled') {
      // Netas + stock + rotación: el peso real del stock estancado.
      const cols = ['6.5rem', 'minmax(13rem,2fr)', '4rem', '4rem', '5rem', '6.5rem'];
      if (cost) cols.push('6.5rem');
      return cols.join(' ');
    }
    if (view === 'lowCover') {
      return ['6.5rem', 'minmax(13rem,2fr)', '5.5rem', '6.5rem', '4rem', '5.5rem'].join(' ');
    }
    const cols = ['6.5rem', 'minmax(13rem,2fr)', '5rem', '4rem', '5.5rem', '6.5rem', '5rem'];
    if (cost) cols.push('6.5rem');
    return cols.join(' ');
  });

  constructor() {
    effect(() => {
      const state = this.state();
      untracked(() => {
        // La URL manda: si cambió por fuera (atrás/adelante), el buscador se sincroniza.
        this.searchValue.set(state.search ?? '');
        const prev = this.lastLoaded;
        this.lastLoaded = state;

        // Período/sucursal/búsqueda/catálogo → header + conteos + tabla.
        if (!prev || !sameStatsBase(prev, state)) {
          this.loadAll(state);
          return;
        }
        // Vista/orden/página → solo la tabla.
        if (!sameStatsTable(prev, state)) {
          this.loadTable(state);
        }
      });
    });
  }

  ngOnInit(): void {
    this.normalizeUrl();
    // Opciones del select de categoría (mismo servicio que la barra de productos).
    this.categoryService.load();
    void this.detectScanner();
  }

  private async detectScanner(): Promise<void> {
    this.scannerAvailable.set(await isBarcodeApiAvailable());
  }

  ngOnDestroy(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  private normalizeUrl(): void {
    const raw = readQuery(this.route.snapshot.queryParamMap);
    const missingRange = !raw['from'] || !raw['to'];
    const staleBranch = !!raw['branch'] && this.activeBranch() === undefined;
    if (missingRange || staleBranch) {
      const clean = { ...this.state(), branch: staleBranch ? undefined : this.state().branch };
      writeQuery(this.router, this.route, serializeProductStatsView(clean));
    }
  }

  // ── Carga ────────────────────────────────────────────────────────────────

  /** Filtros BASE (sin la vista activa) — header y conteos. */
  private baseFilters(): ProductStatsFilters {
    const s = this.state();
    return {
      from: s.from,
      to: s.to,
      search: s.search,
      categoryId: s.categoryId,
      gender: s.gender,
      includeInactive: s.includeInactive,
    };
  }

  private loadAll(state: ProductStatsViewState): void {
    const base = this.baseFilters();
    this.loadHeader(base);
    this.loadCounts(base);
    this.loadTable(state);
  }

  private loadHeader(base: ProductStatsFilters): void {
    this.error.set(null);
    this.statsService.summary(base, this.branchIds()).subscribe({
      next: (h) => this.header.set(h),
      error: (err: unknown) => {
        this.error.set(this.errText(err, 'No se pudieron cargar las estadísticas.'));
      },
    });
  }

  /** Conteos de los presets (cada uno con SU combinación, en paralelo). */
  private loadCounts(base: ProductStatsFilters): void {
    const ids = this.branchIds();
    this.statsService
      .summary(
        {
          ...base,
          ...daysAgoRange(STALLED_DAYS),
          withStock: true,
          maxNetUnits: STALLED_MAX_NET_UNITS,
        },
        ids,
      )
      .subscribe({
        next: (s) => this.stalledSummary.set(s),
        error: () => this.stalledSummary.set(null),
      });
    // Sin `withStock`: stock 0 es lo más urgente de la lista de reposición.
    this.statsService.summary({ ...base, maxWeeksOfCover: LOW_COVER_WEEKS }, ids).subscribe({
      next: (s) => this.lowCoverSummary.set(s),
      error: () => this.lowCoverSummary.set(null),
    });
  }

  private loadTable(state: ProductStatsViewState): void {
    this.rowsLoading.set(true);
    this.rowsError.set(null);
    this.statsService.variants(state, this.branchIds()).subscribe({
      next: (r) => {
        this.rows.set(r);
        this.rowsLoading.set(false);
      },
      error: (err: unknown) => {
        this.rows.set(null);
        this.rowsLoading.set(false);
        this.rowsError.set(this.errText(err, 'No se pudo cargar el detalle por variante.'));
      },
    });
  }

  retry(): void {
    this.loadAll(this.state());
  }

  retryRows(): void {
    this.loadTable(this.state());
  }

  private errText(err: unknown, fallback: string): string {
    const e = err as { error?: { detail?: string; title?: string }; message?: string };
    return e?.error?.detail || e?.error?.title || e?.message || fallback;
  }

  // ── Acciones ─────────────────────────────────────────────────────────────

  private commit(patch: Partial<ProductStatsViewState>): void {
    writeQuery(this.router, this.route, serializeProductStatsView({ ...this.state(), ...patch }));
  }

  /** Vuelve a fábrica (30 días, sin filtros) sin tocar el alcance de sucursales. */
  clearAll(): void {
    this.commit({ ...defaultStatsState(), branch: this.state().branch });
  }

  // ── Panel (borrador) ─────────────────────────────────────────────────────

  openPanel(): void {
    this.panelOpen.set(true);
  }

  /** "Listo" del panel: aplica el borrador en una sola navegación. */
  applyPanel(next: ProductStatsViewState): void {
    this.panelOpen.set(false);
    if (sameStatsTable(this.state(), next)) return;
    this.commit(next);
  }

  // ── Sucursal (alcance, no filtro: aplica al instante) ────────────────────

  onBranchChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.commit({ branch: value || undefined, page: 1 });
  }

  // ── Búsqueda ─────────────────────────────────────────────────────────────

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchValue.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(
      () => this.commit({ search: value || undefined, page: 1 }),
      SEARCH_DEBOUNCE_MS,
    );
  }

  onSearchEnter(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.commit({ search: input.value || undefined, page: 1 });
    input.blur();
  }

  openScanner(scanner: QrScannerModal): void {
    scanner.open();
  }

  /** QR: reemplaza lo tipeado y busca el código al instante (como ventas). */
  onScanned(code: string): void {
    const value = code.trim();
    if (!value) return;
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.searchValue.set(value);
    this.commit({ search: value, page: 1 });
  }

  // ── Paginación ───────────────────────────────────────────────────────────

  onPageChange(page: number): void {
    this.commit({ page });
  }

  onPageSizeChange(pageSize: number): void {
    this.commit({ pageSize, page: 1 });
  }

  // ── Formateos de celda ───────────────────────────────────────────────────

  coverLabel(row: ProductStatsVariantRow): string {
    return row.weeksOfCover == null ? '—' : `${row.weeksOfCover.toFixed(1)} sem`;
  }

  coverStatusLabel(row: ProductStatsVariantRow): string {
    switch (row.coverStatus) {
      case 0:
        return 'Crítico';
      case 1:
        return 'Ajustado';
      case 2:
        return 'Suficiente';
      case 3:
        return 'Sin venta';
      default:
        return '';
    }
  }

  coverClass(row: ProductStatsVariantRow): string {
    switch (row.coverStatus) {
      case 0:
        return 'text-feedback-error-text font-semibold';
      case 1:
        return 'text-feedback-warning-text font-semibold';
      case 2:
        return 'text-text-main';
      case 3:
        return 'text-text-soft';
      default:
        return 'text-text-muted';
    }
  }

  coverChipClass(row: ProductStatsVariantRow): string {
    switch (row.coverStatus) {
      case 0:
        return 'bg-feedback-error/15 text-feedback-error-text';
      case 1:
        return 'bg-feedback-warning/15 text-feedback-warning-text';
      case 2:
        return 'bg-feedback-success/15 text-feedback-success-text';
      default:
        return 'bg-bg-muted text-text-muted';
    }
  }

  coverTitle(row: ProductStatsVariantRow): string {
    switch (row.coverStatus) {
      case 0:
        return `Crítico: el stock cubre ${this.coverCritWeeks()} semanas o menos.`;
      case 1:
        return `Ajustado: el stock cubre ${this.coverOkWeeks()} semanas o menos.`;
      case 2:
        return `Suficiente: más de ${this.coverOkWeeks()} semanas de stock.`;
      case 3:
        return 'Sin ventas netas en el período.';
      default:
        return 'Sin stock y sin ventas netas en el período.';
    }
  }

  /** Unidades sugeridas para reponer (viene calculado por el backend). */
  restockLabel(row: ProductStatsVariantRow): string {
    return row.suggestedRestockUnits == null ? '—' : `+${row.suggestedRestockUnits}`;
  }

  /** "40 vendidas · 2 devueltas · 38 netas" — desglose del número mostrado. */
  soldTitle(row: ProductStatsVariantRow): string {
    return `${row.unitsSold} vendidas · ${row.unitsReturned} devueltas · ${row.netUnits} netas`;
  }

  /**
   * Rotación del período (`sellThroughPct`): cuánto del stock disponible
   * (netas + stock) se vendió. El backend la calcula; acá solo se formatea y
   * se blinda el caso no finito (`netUnits = -stock`, todo devuelto).
   */
  rotationLabel(row: ProductStatsVariantRow): string {
    if (!Number.isFinite(row.sellThroughPct)) return '—';
    return `${Math.max(0, row.sellThroughPct).toFixed(0)}%`;
  }

  rotationTitle(row: ProductStatsVariantRow): string {
    if (!Number.isFinite(row.sellThroughPct)) {
      return 'Rotación no calculable: las devoluciones igualan el stock disponible.';
    }
    const total = row.netUnits + row.stock;
    return `Rotación: ${Math.max(0, row.sellThroughPct).toFixed(1)}% — de ${total} unidades disponibles (stock + netas), se vendieron ${row.netUnits}.`;
  }

  /** Días sin venta en llano: "Nunca" o "90 d". */
  daysLabel(row: ProductStatsVariantRow): string {
    return row.daysSinceLastSale == null ? 'Nunca' : `${row.daysSinceLastSale} d`;
  }

  /** "02/09/26 · 90d" — fecha real de la última venta + hace cuánto. */
  lastSaleLabel(row: ProductStatsVariantRow): string {
    if (!row.lastSoldAt) return 'Nunca';
    const date = new Date(row.lastSoldAt).toLocaleDateString('es-BO', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    });
    return row.daysSinceLastSale == null ? date : `${date} · ${row.daysSinceLastSale}d`;
  }

  /** Unidades por semana (derivado de avgDailyUnits, solo display). */
  perWeek(row: ProductStatsVariantRow): string {
    return (row.avgDailyUnits * 7).toFixed(2);
  }

  perWeekLabel(row: ProductStatsVariantRow): string {
    return `≈ ${(row.avgDailyUnits * 7).toFixed(1)} u/sem`;
  }

  goBack(): void {
    void this.router.navigate(['/inventory/products']);
  }
}

/** `YYYY-MM-DD` → `dd/MM` para el resumen del panel. */
function shortDay(day: string): string {
  const [, month, date] = day.split('-');
  return `${date}/${month}`;
}
