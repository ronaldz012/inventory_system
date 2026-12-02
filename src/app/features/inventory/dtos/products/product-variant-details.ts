export interface ProductVariantDetailsDto {
  id: string;

  productId: string;

  productName: string;

  productCategory: string;

  productBrand: string;

  sku: string;

  description: string;

  size: string;

  color: string;

  price: number;

  /** `products.cost` — `null` sin permiso (contrato Product Stats v1). */
  averageCost?: number | null;

  currentStock: number;
}
