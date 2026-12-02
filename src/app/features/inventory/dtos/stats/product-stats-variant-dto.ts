/**
 * `GET /api/Product/stats/variants` — tabla paginada a nivel variante (SKU).
 * Contrato congelado (ver doc de Product Stats v1).
 *
 * Costos/márgenes (`averageCost`, `unitMargin`, `unitMarginPct`,
 * `stockValueAtCost`) → `null` sin `products.cost`.
 * `netRevenue` → `null` sin `sales.readAll`.
 * Se muestran como `—` u ocultando la columna según `capabilities`.
 */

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
  sellThroughPct: number;
  /** `null` = nunca vendida. */
  lastSoldAt: string | null;
  /** `null` = nunca vendida. */
  daysSinceLastSale: number | null;
  isSlowMover: boolean;
}
