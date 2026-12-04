/**
 * `GET /api/Product/stats/summary` — KPIs y breakdowns sobre todo el conjunto
 * filtrado (no paginado).
 *
 * Campos de plata: llegan `null` cuando el actor no tiene el permiso
 * (`stockAtCost`/`nominalMarginPct` → `products.cost`;
 * `netRevenue`/`revenue` → `sales.readAll`). El frontend muestra `—`
 * (MoneyPipe lo hace solo) y oculta columnas según `capabilities` — nunca cero.
 */

export interface ProductStatsCapabilities {
  canSeeCost: boolean;
  canSeeRevenue: boolean;
  /** Umbral de `coverStatus = Crit` (default 3). */
  coverCritWeeks: number;
  /** Umbral de `coverStatus = Warn` y objetivo de reposición (default 8). */
  coverOkWeeks: number;
}

export interface ProductStatsTotals {
  branchesInScope: number;
  variantsInScope: number;
  unitsSold: number;
  stockUnits: number;
  sellThroughPct: number;
  /** `products.cost` — `null` sin permiso. */
  stockAtCost: number | null;
  /** `products.cost` — `null` sin permiso. */
  nominalMarginPct: number | null;
  /** `sales.readAll` — `null` sin permiso. */
  netRevenue: number | null;
}

/** Fila de `byCategory` / `byBrand` / `bySize` / `byBranch`. */
export interface ProductStatsBreakdownEntry {
  id: string;
  label: string;
  units: number;
  stockUnits: number;
  /** `sales.readAll` — `null` sin permiso. */
  revenue: number | null;
  sharePct: number;
}

export interface ProductStatsSummaryDto {
  totals: ProductStatsTotals;
  capabilities: ProductStatsCapabilities;
  byCategory: ProductStatsBreakdownEntry[];
  byBrand: ProductStatsBreakdownEntry[];
  /** Ordenado por `SortOrder` de la talla. */
  bySize: ProductStatsBreakdownEntry[];
  /** Una entrada por sucursal del scope (con ceros si no movió nada). */
  byBranch: ProductStatsBreakdownEntry[];
}
