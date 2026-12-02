import {
  Component,
  computed,
  effect,
  HostListener,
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
import { CategoryService } from '../../../services/category-service';
import { ProductStatsService } from '../../../services/product-stats-service';
import { PagedResult } from '../../../dtos/paged-result';
import {
  dayKey,
  defaultProductStatsFilters,
  parseProductStatsView,
  ProductStatsFilters,
  ProductStatsViewState,
  sameStatsBase,
  sameStatsTable,
  serializeProductStatsView,
  STATS_GENDERS,
  STATS_GENDER_LABELS,
  StatsGender,
  StatsSortBy,
  todayKey,
} from '../../../dtos/stats/product-stats-query-dto';
import { ProductStatsSummaryDto } from '../../../dtos/stats/product-stats-summary-dto';
import { ProductStatsVariantRow } from '../../../dtos/stats/product-stats-variant-dto';

/** Receta "dormidos": con stock y sin venta en N días (contrato: 60). */
const SLOW_MOVER_DAYS = 60;
/** Receta "por acabarse": cobertura menor a N semanas (contrato: 4). */
const LOW_COVER_WEEKS = 4;
const SEARCH_DEBOUNCE_MS = 350;

type PeriodPreset = 'today' | 'week' | 'month30' | 'month';
type PeriodValue = PeriodPreset | 'custom';
type TableMode = 'default' | 'dormidos' | 'porAcabarse';

/**
 * Estadísticas de Productos v1 (`/inventory/products/stats`) — UNA pantalla,
 * sin tabs (ver contrato v1 final, §"UI sugerida").
 *
 * Franjas de arriba a abajo:
 * 1. Controles: período + sucursal + Filtros ⚙ — y el dinero global
 *    (vendido + margen) inline a la derecha.
 * 2. Recetas en una línea de chips (dormidos / por acabarse): ícono + count
 *    (+ plata dormida) + "ver" → pre-filtran la tabla de abajo.
 * 3. Tabla: el cuerpo. Columnas según el contexto (receta activa), nunca las
 *    15 juntas.
 * 4. Surtido: colapsado abajo, curva de tallas de una categoría + mix.
 *
 * Llamadas: header y cada receta son `summary` con distinto filtro (en
 * paralelo); la tabla es `variants`. Cambios de página/orden → solo
 * `variants`; fechas/sucursal/búsqueda/catálogo → header + recetas + tabla.
 */
@Component({
  selector: 'app-product-stats',
  imports: [MoneyPipe, SkeletonList, Paginator],
  templateUrl: './product-stats.html',
})
export default class ProductStats implements OnInit, OnDestroy {
  private readonly statsService = inject(ProductStatsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly branchContext = inject(BranchContextService);
  readonly categoryService = inject(CategoryService);

  readonly genderOptions: readonly { value: StatsGender; label: string }[] = STATS_GENDERS.map(
    (g) => ({ value: g, label: STATS_GENDER_LABELS[g] }),
  );
  readonly maxDay = todayKey();

  // ── Datos ───────────────────────────────────────────────────────────────

  /** Summary sin receta: dinero del header y capabilities. */
  header = signal<ProductStatsSummaryDto | null>(null);
  /** Receta "dormidos": deadVariants + stockAtCost (plata dormida). */
  dormidos = signal<ProductStatsSummaryDto | null>(null);
  /** Receta "por acabarse": variantsInScope con la receta aplicada. */
  porAcabarse = signal<ProductStatsSummaryDto | null>(null);
  /** Surtido: summary de UNA categoría (curva de tallas). */
  surtido = signal<ProductStatsSummaryDto | null>(null);

  error = signal<string | null>(null);

  rows = signal<PagedResult<ProductStatsVariantRow> | null>(null);
  rowsLoading = signal(true);
  rowsError = signal<string | null>(null);

  surtidoOpen = signal(false);
  surtidoCategoryId = signal<GUID | undefined>(undefined);
  surtidoLoading = signal(false);
  surtidoError = signal<string | null>(null);

  filtersOpen = signal(false);
  searchValue = signal('');

  /** Borrador del rango custom: solo se commitea cuando el rango es válido. */
  private readonly dateDraft = signal<{ from: string; to: string } | null>(null);
  /** "Personalizado" elegido en el select de período (muestra las fechas). */
  private readonly customMode = signal(false);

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

  // ── Período ─────────────────────────────────────────────────────────────

  readonly draftRange = computed(
    () => this.dateDraft() ?? { from: this.state().from, to: this.state().to },
  );
  readonly invalidRange = computed(() => this.draftRange().from > this.draftRange().to);

  readonly periodValue = computed<PeriodValue>(() => {
    if (this.customMode()) return 'custom';
    const s = this.state();
    for (const preset of ['today', 'week', 'month30', 'month'] as const) {
      const r = this.presetRange(preset);
      if (s.from === r.from && s.to === r.to) return preset;
    }
    return 'custom';
  });

  readonly catalogFilterCount = computed(() => {
    const s = this.state();
    return (s.categoryId ? 1 : 0) + (s.brandId ? 1 : 0) + (s.gender ? 1 : 0);
  });

  // ── Recetas ─────────────────────────────────────────────────────────────

  readonly tableMode = computed<TableMode>(() => {
    const s = this.state();
    if (s.slowMoverDays != null) return 'dormidos';
    if (s.maxWeeksOfCover != null) return 'porAcabarse';
    return 'default';
  });

  readonly dormidosActive = computed(() => this.state().slowMoverDays != null);
  readonly porAcabarseActive = computed(() => this.state().maxWeeksOfCover != null);

  readonly dormidosCount = computed(() => this.dormidos()?.totals.deadVariants ?? null);
  readonly dormidosCost = computed(() => this.dormidos()?.totals.stockAtCost ?? null);
  readonly porAcabarseCount = computed(() => this.porAcabarse()?.totals.variantsInScope ?? null);

  // ── Surtido (colapsado abajo) ───────────────────────────────────────────

  readonly sizeCurve = computed(() => this.surtido()?.bySize ?? []);
  readonly mixCategories = computed(() => this.header()?.byCategory ?? []);
  readonly mixBrands = computed(() => this.header()?.byBrand ?? []);

  /** Grilla de la tabla según el contexto: nunca las 15 columnas juntas. */
  readonly gridCols = computed(() => {
    const mode = this.tableMode();
    const cost = this.canSeeCost();
    if (mode === 'dormidos') {
      const cols = ['9rem', 'minmax(12rem,2fr)', '4rem', '6.5rem'];
      if (cost) cols.push('6.5rem');
      return cols.join(' ');
    }
    if (mode === 'porAcabarse') {
      return ['9rem', 'minmax(12rem,2fr)', '5.5rem', '5.5rem', '4rem'].join(' ');
    }
    const cols = ['9rem', 'minmax(12rem,2fr)', '5rem', '4rem', '5.5rem', '6.5rem'];
    if (cost) cols.push('6.5rem');
    return cols.join(' ');
  });

  constructor() {
    effect(() => {
      const state = this.state();
      untracked(() => {
        // La URL manda: si cambió por fuera (atrás/adelante), se descarta el borrador.
        this.dateDraft.set(null);
        this.searchValue.set(state.search ?? '');
        const prev = this.lastLoaded;
        this.lastLoaded = state;

        // Fechas/sucursal/búsqueda/catálogo → header + recetas + tabla.
        if (!prev || !sameStatsBase(prev, state)) {
          this.loadAll(state);
          return;
        }
        // Página/orden/receta → solo la tabla.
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
  }

  ngOnDestroy(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  /** Click fuera del popover de filtros lo cierra. */
  @HostListener('document:click', ['$event.target'])
  onDocumentClick(target: EventTarget | null): void {
    if (!(target instanceof HTMLElement)) return;
    if (!target.closest('[data-stats-filters]')) {
      this.filtersOpen.set(false);
    }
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

  /** Filtros BASE (sin overrides de receta) — header y chips. */
  private baseFilters(): ProductStatsFilters {
    const s = this.state();
    return {
      from: s.from,
      to: s.to,
      search: s.search,
      categoryId: s.categoryId,
      brandId: s.brandId,
      gender: s.gender,
      includeInactive: s.includeInactive,
    };
  }

  private loadAll(state: ProductStatsViewState): void {
    const base = this.baseFilters();
    this.loadHeader(base);
    this.loadRecipes(base);
    this.loadTable(state);
    if (this.surtidoOpen() && this.surtidoCategoryId()) {
      this.loadSurtido(base);
    }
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

  /** Chips: cada receta es un summary con SU filtro (independiente del activo). */
  private loadRecipes(base: ProductStatsFilters): void {
    const ids = this.branchIds();
    this.statsService
      .summary({ ...base, withStock: true, slowMoverDays: SLOW_MOVER_DAYS }, ids)
      .subscribe({
        next: (s) => this.dormidos.set(s),
        error: () => this.dormidos.set(null),
      });
    this.statsService
      .summary({ ...base, withStock: true, maxWeeksOfCover: LOW_COVER_WEEKS }, ids)
      .subscribe({
        next: (s) => this.porAcabarse.set(s),
        error: () => this.porAcabarse.set(null),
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

  private loadSurtido(base: ProductStatsFilters): void {
    const categoryId = this.surtidoCategoryId();
    if (!categoryId) return;
    this.surtidoLoading.set(true);
    this.surtidoError.set(null);
    this.statsService.summary({ ...base, categoryId }, this.branchIds()).subscribe({
      next: (s) => {
        this.surtido.set(s);
        this.surtidoLoading.set(false);
      },
      error: (err: unknown) => {
        this.surtido.set(null);
        this.surtidoLoading.set(false);
        this.surtidoError.set(this.errText(err, 'No se pudo cargar el surtido.'));
      },
    });
  }

  retryAll(): void {
    this.loadAll(this.state());
  }

  retryRows(): void {
    this.loadTable(this.state());
  }

  retrySurtido(): void {
    this.loadSurtido(this.baseFilters());
  }

  private errText(err: unknown, fallback: string): string {
    const e = err as { error?: { detail?: string; title?: string }; message?: string };
    return e?.error?.detail || e?.error?.title || e?.message || fallback;
  }

  // ── Acciones ─────────────────────────────────────────────────────────────

  private commit(patch: Partial<ProductStatsViewState>): void {
    writeQuery(this.router, this.route, serializeProductStatsView({ ...this.state(), ...patch }));
  }

  clearFilters(): void {
    this.customMode.set(false);
    this.dateDraft.set(null);
    this.commit({ ...defaultProductStatsFilters(), page: 1 });
  }

  clearCatalogFilters(): void {
    this.commit({ categoryId: undefined, brandId: undefined, gender: undefined, page: 1 });
  }

  // ── Período ─────────────────────────────────────────────────────────────

  private presetRange(preset: PeriodPreset): { from: string; to: string } {
    const now = new Date();
    const to = todayKey(now);
    if (preset === 'today') return { from: to, to };
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (preset === 'week') start.setDate(start.getDate() - 6);
    else if (preset === 'month30') start.setDate(start.getDate() - 29);
    else start.setDate(1);
    return { from: dayKey(start), to };
  }

  onPeriodChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as PeriodValue;
    if (value === 'custom') {
      this.customMode.set(true);
      return;
    }
    this.customMode.set(false);
    this.dateDraft.set(null);
    this.commit({ ...this.presetRange(value), page: 1 });
  }

  onFromChange(event: Event): void {
    const day = (event.target as HTMLInputElement).value;
    if (!day) return;
    this.dateDraft.set({ ...this.draftRange(), from: day });
    this.commitDatesIfValid();
  }

  onToChange(event: Event): void {
    const day = (event.target as HTMLInputElement).value;
    if (!day) return;
    this.dateDraft.set({ ...this.draftRange(), to: day });
    this.commitDatesIfValid();
  }

  /** Rango custom: commitea solo cuando es válido (nunca manda 400 al server). */
  private commitDatesIfValid(): void {
    const range = this.draftRange();
    if (range.from > range.to) return;
    this.dateDraft.set(null);
    this.commit({ from: range.from, to: range.to, page: 1 });
  }

  // ── Sucursal / filtros de catálogo / búsqueda ───────────────────────────

  onBranchChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.commit({ branch: value === 'all' ? undefined : value, page: 1 });
  }

  onCategoryChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.commit({ categoryId: value || undefined, page: 1 });
  }

  onGenderChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as StatsGender | '';
    this.commit({ gender: value || undefined, page: 1 });
  }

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

  // ── Recetas ─────────────────────────────────────────────────────────────

  /** "Dormidos" → la tabla pre-filtrada; click de nuevo la quita. */
  showDormidos(): void {
    this.commit(
      this.dormidosActive()
        ? { slowMoverDays: undefined, withStock: undefined, page: 1 }
        : {
            slowMoverDays: SLOW_MOVER_DAYS,
            withStock: true,
            maxWeeksOfCover: undefined,
            page: 1,
          },
    );
  }

  /** "Por acabarse" → la tabla pre-filtrada; click de nuevo la quita. */
  showPorAcabarse(): void {
    this.commit(
      this.porAcabarseActive()
        ? { maxWeeksOfCover: undefined, withStock: undefined, page: 1 }
        : {
            maxWeeksOfCover: LOW_COVER_WEEKS,
            withStock: true,
            slowMoverDays: undefined,
            page: 1,
          },
    );
  }

  // ── Surtido ─────────────────────────────────────────────────────────────

  toggleSurtido(): void {
    const open = !this.surtidoOpen();
    this.surtidoOpen.set(open);
    if (open && this.surtidoCategoryId() && !this.surtido()) {
      this.loadSurtido(this.baseFilters());
    }
  }

  onSurtidoCategoryChange(event: Event): void {
    const id = (event.target as HTMLSelectElement).value || undefined;
    this.surtidoCategoryId.set(id);
    this.surtido.set(null);
    this.surtidoError.set(null);
    if (id) this.loadSurtido(this.baseFilters());
  }

  // ── Tabla ───────────────────────────────────────────────────────────────

  toggleSort(sortBy: StatsSortBy): void {
    const cur = this.state();
    this.commit(
      cur.sortBy === sortBy
        ? { sortDescending: !cur.sortDescending, page: 1 }
        : { sortBy, sortDescending: true, page: 1 },
    );
  }

  onPageChange(page: number): void {
    this.commit({ page });
  }

  onPageSizeChange(pageSize: number): void {
    this.commit({ pageSize, page: 1 });
  }

  // ── Formateos de celda ───────────────────────────────────────────────────

  sortIcon(sortBy: StatsSortBy): string {
    const s = this.state();
    if (s.sortBy !== sortBy) return '';
    return s.sortDescending ? 'arrow_drop_down' : 'arrow_drop_up';
  }

  coverLabel(row: ProductStatsVariantRow): string {
    return row.weeksOfCover == null ? '—' : `${row.weeksOfCover.toFixed(1)} sem`;
  }

  /** Días sin venta en llano: "Nunca" o "90 d". */
  daysLabel(row: ProductStatsVariantRow): string {
    return row.daysSinceLastSale == null ? 'Nunca' : `${row.daysSinceLastSale} d`;
  }

  /** Unidades por semana (la métrica accionable de "por acabarse"). */
  perWeek(row: ProductStatsVariantRow): string {
    return (row.avgDailyUnits * 7).toFixed(2);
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

  goBack(): void {
    void this.router.navigate(['/inventory/products']);
  }
}
