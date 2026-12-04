import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { Category } from '../../../../dtos/categories/category-dto';
import {
  applyStatsView,
  defaultStatsState,
  isStatsDefault,
  LOW_COVER_WEEKS,
  matchPeriod,
  PeriodValue,
  ProductStatsViewState,
  STALLED_DAYS,
  STALLED_MAX_NET_UNITS,
  STATS_GENDERS,
  STATS_GENDER_LABELS,
  STATS_PERIOD_LABELS,
  STATS_PERIOD_PRESETS,
  StatsGender,
  StatsSortBy,
  StatsView,
  statsPeriodRange,
  todayKey,
  viewOf,
} from '../../../../dtos/stats/product-stats-query-dto';

/** Campos que se leen mejor de menor a mayor (el resto, descendente). */
const ASCENDING_SORTS: readonly StatsSortBy[] = [
  'Sku',
  'ProductName',
  'WeeksOfCover',
  'SellThrough',
];

/**
 * Panel de período, vista, filtros y orden — un BORRADOR.
 *
 * Los controles editan `draft` y la tabla de atrás no se mueve. Recién "Listo"
 * emite el estado completo al contenedor (una navegación + un request); cerrar
 * sin "Listo" descarta el borrador (el componente se destruye).
 *
 * La sucursal NO vive acá: es alcance de la pantalla y va en la toolbar.
 */
@Component({
  selector: 'app-product-stats-panel',
  templateUrl: './product-stats-panel.html',
  host: { '(document:keydown.escape)': 'close()' },
})
export default class ProductStatsPanel {
  /** Estado aplicado: semilla del borrador. */
  readonly state = input.required<ProductStatsViewState>();
  readonly categories = input<readonly Category[]>([]);
  readonly sortOptions = input.required<readonly { value: StatsSortBy; label: string }[]>();
  /** Conteos de referencia de cada preset (cada uno con SU combinación). */
  readonly stalledCount = input<number | null>(null);
  readonly lowCoverCount = input<number | null>(null);

  readonly closed = output<void>();
  readonly applied = output<ProductStatsViewState>();

  readonly genderOptions: readonly { value: StatsGender; label: string }[] = STATS_GENDERS.map(
    (g) => ({ value: g, label: STATS_GENDER_LABELS[g] }),
  );
  readonly periodOptions = STATS_PERIOD_PRESETS.map((value) => ({
    value,
    label: STATS_PERIOD_LABELS[value],
  }));
  readonly maxDay = todayKey();
  readonly lowCoverWeeks = LOW_COVER_WEEKS;
  readonly stalledMaxNetUnits = STALLED_MAX_NET_UNITS;
  readonly stalledDays = STALLED_DAYS;

  /** Borrador: única fuente de los controles hasta "Listo". */
  readonly draft = linkedSignal<ProductStatsViewState>(() => this.state());

  /** Rango a medio editar: solo se commitea cuando es válido. */
  private readonly dateDraft = signal<{ from: string; to: string } | null>(null);
  /** "Personalizado" elegido en el select (muestra las fechas). */
  private readonly customMode = signal(false);

  readonly periodValue = computed<PeriodValue>(() =>
    this.customMode() ? 'custom' : matchPeriod(this.draft()),
  );
  readonly draftRange = computed(
    () => this.dateDraft() ?? { from: this.draft().from, to: this.draft().to },
  );
  readonly invalidRange = computed(() => this.draftRange().from > this.draftRange().to);

  readonly view = computed<StatsView>(() => viewOf(this.draft()));
  readonly canClear = computed(() => !isStatsDefault(this.draft()));

  /** Valor del select: si el orden no está permitido, cae a "Más vendidos". */
  readonly sortValue = computed<StatsSortBy>(() => {
    const current = this.draft().sortBy;
    return this.sortOptions().some((o) => o.value === current) ? current : 'Units';
  });

  // ── Vista (preset completo) ─────────────────────────────────────────────

  setView(view: StatsView): void {
    // Radio: click en la vista activa no re-mueve los valores ya ajustados.
    if (this.view() === view) return;
    this.customMode.set(false);
    this.dateDraft.set(null);
    this.draft.set(applyStatsView(this.draft(), view));
  }

  // ── Período ─────────────────────────────────────────────────────────────

  onPeriodChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as PeriodValue;
    if (value === 'custom') {
      this.customMode.set(true);
      return;
    }
    this.customMode.set(false);
    this.dateDraft.set(null);
    this.update({ ...statsPeriodRange(value), page: 1 });
  }

  onFromChange(event: Event): void {
    const day = (event.target as HTMLInputElement).value;
    if (!day) return;
    this.dateDraft.set({ ...this.draftRange(), from: day });
    this.updateDatesIfValid();
  }

  onToChange(event: Event): void {
    const day = (event.target as HTMLInputElement).value;
    if (!day) return;
    this.dateDraft.set({ ...this.draftRange(), to: day });
    this.updateDatesIfValid();
  }

  /** Rango custom: actualiza el borrador solo cuando es válido. */
  private updateDatesIfValid(): void {
    const range = this.draftRange();
    if (range.from > range.to) return;
    this.dateDraft.set(null);
    this.update({ from: range.from, to: range.to, page: 1 });
  }

  // ── Catálogo ────────────────────────────────────────────────────────────

  onCategoryChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.update({ categoryId: value || undefined, page: 1 });
  }

  onGenderChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as StatsGender | '';
    this.update({ gender: value || undefined, page: 1 });
  }

  // ── Filtros de stock (los presets son solo combinaciones de estos) ──────

  toggleWithStock(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.update({ withStock: checked ? true : undefined, page: 1 });
  }

  toggleMaxNetUnits(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.update({
      maxNetUnits: checked ? (this.draft().maxNetUnits ?? STALLED_MAX_NET_UNITS) : undefined,
      // "Con stock" es parte de la receta; y cobertura baja es lo contrario.
      withStock: checked ? true : this.draft().withStock,
      maxWeeksOfCover: checked ? undefined : this.draft().maxWeeksOfCover,
      page: 1,
    });
  }

  toggleMaxCover(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.update({
      maxWeeksOfCover: checked ? (this.draft().maxWeeksOfCover ?? LOW_COVER_WEEKS) : undefined,
      maxNetUnits: checked ? undefined : this.draft().maxNetUnits,
      // La receta incluye stock 0 (lo más urgente): no se combina con "solo con stock".
      withStock: checked ? undefined : this.draft().withStock,
      page: 1,
    });
  }

  onMaxNetUnitsChange(event: Event): void {
    const raw = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(raw)) return;
    const units = Math.min(9999, Math.max(0, Math.round(raw)));
    this.update({ maxNetUnits: units, page: 1 });
  }

  onCoverWeeksChange(event: Event): void {
    const raw = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(raw)) return;
    const weeks = Math.min(52, Math.max(1, Math.round(raw)));
    this.update({ maxWeeksOfCover: weeks, page: 1 });
  }

  // ── Orden ───────────────────────────────────────────────────────────────

  onSortChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as StatsSortBy;
    const descending = !ASCENDING_SORTS.includes(value);
    this.update({ sortBy: value, sortDescending: descending, page: 1 });
  }

  toggleSortDirection(): void {
    this.update({ sortDescending: !this.draft().sortDescending, page: 1 });
  }

  // ── Footer ──────────────────────────────────────────────────────────────

  /** "Limpiar todo": vuelve a fábrica dentro del borrador (se aplica con "Listo"). */
  clear(): void {
    this.customMode.set(false);
    this.dateDraft.set(null);
    this.draft.set({ ...defaultStatsState(), branch: this.state().branch });
  }

  apply(): void {
    this.applied.emit(this.draft());
  }

  close(): void {
    this.closed.emit();
  }

  private update(patch: Partial<ProductStatsViewState>): void {
    this.draft.set({ ...this.draft(), ...patch });
  }
}
