import { asNumber, asOptionalBool, asOptionalString } from '@shared/utils/list-query';

/**
 * Query de Product Stats — estado completo de la vista en la URL
 * (mismo patrón que `sales-stats-query-dto`).
 *
 * Las fechas van en la URL como días locales `YYYY-MM-DD` (legibles y sin
 * matemática de TZ al prefiliar los inputs); la conversión a instantes ISO
 * (medianoche local → UTC-4 = `04:00Z`) ocurre recién al armar el request.
 * `dateTo` es EXCLUSIVO en el backend: se manda la medianoche del día
 * siguiente al último día incluido (ver contrato Product Stats v1).
 */

/** Género tal cual lo espera el backend (param de filtro). */
export type StatsGender = 'Unisex' | 'Male' | 'Female';

export const STATS_GENDERS: readonly StatsGender[] = ['Unisex', 'Male', 'Female'];

export const STATS_GENDER_LABELS: Record<StatsGender, string> = {
  Unisex: 'Unisex',
  Male: 'Hombre',
  Female: 'Mujer',
};

/** Opciones de `sortBy` de la tabla — tal cual las espera el backend. */
export type StatsSortBy =
  | 'Revenue'
  | 'Units'
  | 'Margin'
  | 'Stock'
  | 'StockValue'
  | 'DaysSinceLastSale'
  | 'WeeksOfCover'
  | 'SellThrough'
  | 'Sku'
  | 'ProductName';

export const STATS_SORT_VALUES: readonly StatsSortBy[] = [
  'Revenue',
  'Units',
  'Margin',
  'Stock',
  'StockValue',
  'DaysSinceLastSale',
  'WeeksOfCover',
  'SellThrough',
  'Sku',
  'ProductName',
];

/** Filtros de datos: un cambio re-llama summary(s) + variants. */
export interface ProductStatsFilters {
  /** Primer día incluido, `YYYY-MM-DD` local. */
  from: string;
  /** Último día incluido, `YYYY-MM-DD` local. */
  to: string;
  search?: string;
  categoryId?: GUID;
  brandId?: GUID;
  gender?: StatsGender;
  /** Receta "dormidos": solo variantes con stock. */
  withStock?: boolean;
  /** Receta "dormidos": variantes con stock y sin venta en N días. */
  slowMoverDays?: number;
  /**
   * Receta "por acabarse": solo variantes que VENDEN y cuyo stock cubre
   * menos de N semanas (lista de reposición). Las que no venden quedan fuera.
   */
  maxWeeksOfCover?: number;
  /** Backend default `true` — solo se envía cuando es `false`. */
  includeInactive?: boolean;
}

/** Estado completo de la vista: filtros + paginación + orden + sucursal. */
export interface ProductStatsViewState extends ProductStatsFilters {
  sortBy: StatsSortBy;
  sortDescending: boolean;
  page: number;
  pageSize: number;
  /** `undefined` = Todas las sucursales con `products.stats`. */
  branch?: GUID;
}

export const STATS_DEFAULTS = {
  sortBy: 'Revenue' as StatsSortBy,
  sortDescending: true,
  page: 1,
  pageSize: 25,
};

/** `YYYY-MM-DD` en hora local (no usar toISOString: en UTC-4 cambia de día de noche). */
export function dayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayKey(now = new Date()): string {
  return dayKey(now);
}

function isDay(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(new Date(`${value}T12:00:00`).getTime());
}

/** Al entrar sin parámetros: últimos 30 días (hoy incluido). */
export function defaultProductStatsFilters(now = new Date()): ProductStatsFilters {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - 29);
  return { from: dayKey(start), to: todayKey(now) };
}

/** Día local `YYYY-MM-DD` → medianoche local como instante ISO (UTC-4 → `04:00Z`). */
export function startOfLocalDayIso(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date).toISOString();
}

/**
 * `dateTo` EXCLUSIVO: medianoche local del día SIGUIENTE al último incluido
 * (`new Date(y, m, d + 1)` rola el mes solo).
 */
export function endOfLocalDayExclusiveIso(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date + 1).toISOString();
}

function parseSortBy(raw: string | undefined): StatsSortBy {
  return STATS_SORT_VALUES.includes(raw as StatsSortBy)
    ? (raw as StatsSortBy)
    : STATS_DEFAULTS.sortBy;
}

/**
 * URL → estado. Días inválidos/ausentes caen al default (últimos 30 días); el
 * contenedor normaliza la URL después para que quede explícita.
 */
export function parseProductStatsView(raw: Record<string, string>): ProductStatsViewState {
  const fallback = defaultProductStatsFilters();
  const genderRaw = raw['gender'] as StatsGender | undefined;
  return {
    from: isDay(raw['from']) ? raw['from'] : fallback.from,
    to: isDay(raw['to']) ? raw['to'] : fallback.to,
    search: asOptionalString(raw['search']),
    categoryId: asOptionalString(raw['categoryId']),
    brandId: asOptionalString(raw['brandId']),
    gender: STATS_GENDERS.includes(genderRaw as StatsGender) ? genderRaw : undefined,
    withStock: asOptionalBool(raw['withStock']),
    slowMoverDays: asOptionalString(raw['slowMoverDays'])
      ? asNumber(raw['slowMoverDays'], 60)
      : undefined,
    maxWeeksOfCover: asOptionalString(raw['maxWeeksOfCover'])
      ? asNumber(raw['maxWeeksOfCover'], 4)
      : undefined,
    includeInactive: asOptionalBool(raw['includeInactive']),
    sortBy: parseSortBy(raw['sortBy']),
    sortDescending: raw['sortDescending'] === undefined ? true : raw['sortDescending'] !== 'false',
    page: Math.max(1, asNumber(raw['page'], STATS_DEFAULTS.page)),
    pageSize: Math.min(200, Math.max(1, asNumber(raw['pageSize'], STATS_DEFAULTS.pageSize))),
    branch: asOptionalString(raw['branch']),
  };
}

/**
 * Estado → params. Siempre explícitos los días; el resto solo cuando se aleja
 * del default (URLs cortas, y `undefined` limpia el param con `merge`).
 */
export function serializeProductStatsView(
  s: ProductStatsViewState,
): Record<string, string | number | boolean | undefined> {
  return {
    from: s.from,
    to: s.to,
    search: s.search || undefined,
    categoryId: s.categoryId,
    brandId: s.brandId,
    gender: s.gender,
    withStock: s.withStock ? true : undefined,
    slowMoverDays: s.slowMoverDays,
    maxWeeksOfCover: s.maxWeeksOfCover,
    includeInactive: s.includeInactive === false ? false : undefined,
    sortBy: s.sortBy === STATS_DEFAULTS.sortBy ? undefined : s.sortBy,
    sortDescending: s.sortDescending ? undefined : false,
    page: s.page > 1 ? s.page : undefined,
    pageSize: s.pageSize !== STATS_DEFAULTS.pageSize ? s.pageSize : undefined,
    branch: s.branch,
  };
}

/**
 * ¿Cambió la BASE? (fechas, sucursal, búsqueda, filtros de catálogo) — afecta
 * al header, a las recetas y a la tabla.
 */
export function sameStatsBase(a: ProductStatsViewState, b: ProductStatsViewState): boolean {
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.search === b.search &&
    a.categoryId === b.categoryId &&
    a.brandId === b.brandId &&
    a.gender === b.gender &&
    a.includeInactive === b.includeInactive &&
    a.branch === b.branch
  );
}

/**
 * ¿Cambió lo que ve la TABLA? (base + receta activa + orden + página) —
 * re-llama solo `variants`.
 */
export function sameStatsTable(a: ProductStatsViewState, b: ProductStatsViewState): boolean {
  return (
    sameStatsBase(a, b) &&
    a.withStock === b.withStock &&
    a.slowMoverDays === b.slowMoverDays &&
    a.maxWeeksOfCover === b.maxWeeksOfCover &&
    a.sortBy === b.sortBy &&
    a.sortDescending === b.sortDescending &&
    a.page === b.page &&
    a.pageSize === b.pageSize
  );
}
