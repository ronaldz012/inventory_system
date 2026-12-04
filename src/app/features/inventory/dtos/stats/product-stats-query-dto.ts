import { asNumber, asOptionalBool, asOptionalString } from '@shared/utils/list-query';

/**
 * Query de Product Stats — estado completo de la vista en la URL.
 *
 * · El PERÍODO es la única ventana de ventas: aplica a totals, vistas y tabla.
 * · Las vistas (estancados / por acabarse) son presets de UI que combinan
 *   período, filtros y orden; no son conceptos nuevos del backend. La vista
 *   se DERIVA del estado (`viewOf`), nunca se guarda.
 * · Las fechas viven en la URL como días locales `YYYY-MM-DD` (legibles y sin
 *   matemática de TZ al prefiliar los inputs); la conversión a ISO ocurre al
 *   armar el request. `dateTo` es exclusivo (medianoche del día siguiente).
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

/** Etiquetas de UI para el menú de orden (el backend recibe el enum). */
export const STATS_SORT_LABELS: Record<StatsSortBy, string> = {
  Revenue: 'Ingresos',
  Units: 'Más vendidos',
  Margin: 'Margen',
  Stock: 'Stock',
  StockValue: 'Valor a costo',
  DaysSinceLastSale: 'Días sin venta',
  WeeksOfCover: 'Cobertura',
  SellThrough: 'Rotación',
  Sku: 'SKU',
  ProductName: 'Producto',
};

/** Presets de período del select. */
export type StatsPeriodPreset = 'today' | 'week' | 'month30' | 'days60' | 'month';

export const STATS_PERIOD_PRESETS = ['today', 'week', 'month30', 'days60', 'month'] as const;

export const STATS_PERIOD_LABELS: Record<StatsPeriodPreset, string> = {
  today: 'Hoy',
  week: 'Últimos 7 días',
  month30: 'Últimos 30 días',
  days60: 'Últimos 60 días',
  month: 'Este mes',
};

/** Valor del select de período: un preset o el rango a medida. */
export type PeriodValue = StatsPeriodPreset | 'custom';

/** Filtros de datos: un cambio re-llama summary(s) + variants. */
export interface ProductStatsFilters {
  /** Primer día incluido, `YYYY-MM-DD` local. */
  from: string;
  /** Último día incluido, `YYYY-MM-DD` local. */
  to: string;
  search?: string;
  categoryId?: GUID;
  gender?: StatsGender;
  /** Solo variantes con stock. */
  withStock?: boolean;
  /**
   * Receta "estancados": solo variantes con stock y `netUnits <= N` en el
   * período (`0` = sin ventas netas, incluye neto negativo). El backend no
   * filtra por stock ni por rotación: eso se resuelve con el orden y la
   * columna `sellThroughPct`.
   */
  maxNetUnits?: number;
  /**
   * Receta "por acabarse": solo variantes que VENDEN y cuyo stock cubre
   * ≤ N semanas (lista de reposición). Las que no venden quedan fuera.
   * No se combina con `withStock`: stock 0 es lo más urgente.
   */
  maxWeeksOfCover?: number;
  /** Backend default `false` (solo activos) — se envía cuando es `true`. */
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

/** Ventana de la vista "estancados" (60 días). El default de la pantalla es 30. */
export const STALLED_DAYS = 60;

/** Receta "por acabarse": cobertura ≤ N semanas (urgente, no el target del server). */
export const LOW_COVER_WEEKS = 2;

/**
 * Receta "estancados": `maxNetUnits` del preset (≈1 unidad/mes en la ventana).
 * El backend solo filtra por unidades netas; el peso real lo pone el orden por
 * stock y la columna de rotación (`sellThroughPct`).
 */
export const STALLED_MAX_NET_UNITS = 2;

/** Vista de la pantalla: estado de fábrica, preset o combinación a medida. */
export type StatsView = 'default' | 'stalled' | 'lowCover' | 'custom';

export const STATS_VIEW_LABELS: Record<StatsView, string> = {
  default: 'Estándar',
  stalled: 'Estancados',
  lowCover: 'Por acabarse',
  custom: 'Personalizado',
};

/**
 * Vista DERIVADA del estado (nunca se guarda): el preset es solo una
 * combinación de filtros, período y orden; si se toca, cae en "Personalizado".
 */
export function viewOf(s: ProductStatsViewState): StatsView {
  if (s.maxWeeksOfCover != null) return 'lowCover';
  if (s.maxNetUnits != null && s.withStock) return 'stalled';
  return isStatsDefault(s) ? 'default' : 'custom';
}

/** Estado de fábrica: 30 días, sin filtros, orden por ingresos. */
export function defaultStatsState(now = new Date()): ProductStatsViewState {
  return {
    ...defaultProductStatsFilters(now),
    search: undefined,
    categoryId: undefined,
    gender: undefined,
    withStock: undefined,
    maxNetUnits: undefined,
    maxWeeksOfCover: undefined,
    includeInactive: undefined,
    ...STATS_DEFAULTS,
  };
}

/** ¿Está todo en fábrica? La sucursal no cuenta: es alcance, no filtro. */
export function isStatsDefault(s: ProductStatsViewState): boolean {
  const d = defaultStatsState();
  return (
    s.from === d.from &&
    s.to === d.to &&
    !s.search &&
    !s.categoryId &&
    !s.gender &&
    s.withStock !== true &&
    s.maxNetUnits == null &&
    s.maxWeeksOfCover == null &&
    s.includeInactive !== true &&
    s.sortBy === d.sortBy &&
    s.sortDescending === d.sortDescending &&
    s.page === d.page &&
    s.pageSize === d.pageSize
  );
}

/** Aplica un preset completo (o suelta el de stock en "Personalizado"). */
export function applyStatsView(s: ProductStatsViewState, view: StatsView): ProductStatsViewState {
  if (view === 'stalled') {
    return {
      ...s,
      ...daysAgoRange(STALLED_DAYS),
      withStock: true,
      maxNetUnits: STALLED_MAX_NET_UNITS,
      maxWeeksOfCover: undefined,
      // Las unidades netas filtran; el stock ordena: lo que más pesa, primero.
      sortBy: 'Stock',
      sortDescending: true,
      page: 1,
    };
  }
  if (view === 'lowCover') {
    return {
      ...s,
      // Stock 0 es lo más urgente: la receta no filtra por stock.
      withStock: undefined,
      maxNetUnits: undefined,
      maxWeeksOfCover: LOW_COVER_WEEKS,
      sortBy: 'WeeksOfCover',
      sortDescending: false,
      page: 1,
    };
  }
  if (view === 'custom') {
    return { ...s, maxNetUnits: undefined, maxWeeksOfCover: undefined, page: 1 };
  }
  return { ...defaultStatsState(), branch: s.branch };
}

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

/** Últimos `days` días, hoy incluido (`days: 30` → hoy-29..hoy). */
export function daysAgoRange(days: number, now = new Date()): { from: string; to: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - (days - 1));
  return { from: dayKey(start), to: todayKey(now) };
}

/** Rango de un preset de período (misma función para el select y el parse). */
export function statsPeriodRange(
  preset: StatsPeriodPreset,
  now = new Date(),
): { from: string; to: string } {
  if (preset === 'today') {
    const to = todayKey(now);
    return { from: to, to };
  }
  if (preset === 'month30') return daysAgoRange(30, now);
  if (preset === 'days60') return daysAgoRange(STALLED_DAYS, now);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === 'week') start.setDate(start.getDate() - 6);
  else start.setDate(1);
  return { from: dayKey(start), to: todayKey(now) };
}

/** Rango ↔ preset: el que no matchea ninguno es "Personalizado". */
export function matchPeriod(s: { from: string; to: string }, now = new Date()): PeriodValue {
  for (const preset of STATS_PERIOD_PRESETS) {
    const r = statsPeriodRange(preset, now);
    if (s.from === r.from && s.to === r.to) return preset;
  }
  return 'custom';
}

function isDay(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(new Date(`${value}T12:00:00`).getTime());
}

/** Al entrar sin parámetros: últimos 30 días (hoy incluido). */
export function defaultProductStatsFilters(now = new Date()): ProductStatsFilters {
  return daysAgoRange(30, now);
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
    gender: STATS_GENDERS.includes(genderRaw as StatsGender) ? genderRaw : undefined,
    withStock: asOptionalBool(raw['withStock']),
    maxNetUnits: asOptionalString(raw['maxNetUnits'])
      ? asNumber(raw['maxNetUnits'], STALLED_MAX_NET_UNITS)
      : undefined,
    maxWeeksOfCover: asOptionalString(raw['maxWeeksOfCover'])
      ? asNumber(raw['maxWeeksOfCover'], LOW_COVER_WEEKS)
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
    gender: s.gender,
    withStock: s.withStock ? true : undefined,
    maxNetUnits: s.maxNetUnits,
    maxWeeksOfCover: s.maxWeeksOfCover,
    includeInactive: s.includeInactive ? true : undefined,
    sortBy: s.sortBy === STATS_DEFAULTS.sortBy ? undefined : s.sortBy,
    sortDescending: s.sortDescending ? undefined : false,
    page: s.page > 1 ? s.page : undefined,
    pageSize: s.pageSize !== STATS_DEFAULTS.pageSize ? s.pageSize : undefined,
    branch: s.branch,
  };
}

/**
 * ¿Cambió la BASE? (período, sucursal, búsqueda, filtros de catálogo) — afecta
 * al header, a los conteos de las vistas y a la tabla.
 */
export function sameStatsBase(a: ProductStatsViewState, b: ProductStatsViewState): boolean {
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.search === b.search &&
    a.categoryId === b.categoryId &&
    a.gender === b.gender &&
    a.includeInactive === b.includeInactive &&
    a.branch === b.branch
  );
}

/**
 * ¿Cambió lo que ve la TABLA? (base + vista activa + orden + página) —
 * re-llama solo `variants`.
 */
export function sameStatsTable(a: ProductStatsViewState, b: ProductStatsViewState): boolean {
  return (
    sameStatsBase(a, b) &&
    a.withStock === b.withStock &&
    a.maxNetUnits === b.maxNetUnits &&
    a.maxWeeksOfCover === b.maxWeeksOfCover &&
    a.sortBy === b.sortBy &&
    a.sortDescending === b.sortDescending &&
    a.page === b.page &&
    a.pageSize === b.pageSize
  );
}
