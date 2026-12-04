/**
 * `GET /api/Product/stats/variants` — tabla paginada a nivel variante (SKU).
 *
 * Costos/márgenes (`averageCost`, `unitMargin`, `unitMarginPct`,
 * `stockValueAtCost`) → `null` sin `products.cost`.
 * `netRevenue` → `null` sin `sales.readAll`.
 *
 * `coverStatus` y `suggestedRestockUnits` vienen calculados por el backend:
 * el frontend solo traduce el enum y formatea. Nunca se inventan umbrales.
 */

/**
 * `coverStatus` serializado como número:
 * 0 = Crit, 1 = Warn, 2 = Ok, 3 = Dead, `null` = sin stock y sin ventas.
 */
export type StatsCoverStatus = 0 | 1 | 2 | 3;

export interface ProductStatsVariantRow {
  variantId: GUID;
  productId: GUID;
  productName: string;
  sku: string;
  productIsActive: boolean;
  categoryId: GUID;
  categoryName: string;
  brandId: GUID;
  brandName: string;
  colorId: GUID;
  colorName: string;
  sizeId: GUID;
  sizeName: string;
  listPrice: number;
  /** `products.cost` — `null` sin permiso. */
  averageCost: number | null;
  /** `products.cost` — `null` sin permiso. */
  unitMargin: number | null;
  /** `products.cost` — `null` sin permiso. */
  unitMarginPct: number | null;
  unitsSold: number;
  unitsReturned: number;
  netUnits: number;
  /** `sales.readAll` — `null` sin permiso. */
  netRevenue: number | null;
  stock: number;
  /** `products.cost` — `null` sin permiso. */
  stockValueAtCost: number | null;
  avgDailyUnits: number;
  /** `null` si no vendió nada en la ventana. */
  weeksOfCover: number | null;
  /** Semáforo calculado por el backend (ver `StatsCoverStatus`). */
  coverStatus: StatsCoverStatus | null;
  /** Hoy + cobertura, en UTC. `null` si no vende. */
  estimatedRunOutDate: string | null;
  /** Unidades sugeridas para llegar a `coverOkWeeks`. Solo Crit/Warn. */
  suggestedRestockUnits: number | null;
  sellThroughPct: number;
  /** `null` = nunca vendida. */
  lastSoldAt: string | null;
  /** `null` = nunca vendida. */
  daysSinceLastSale: number | null;
}
