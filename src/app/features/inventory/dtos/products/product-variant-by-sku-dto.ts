export interface ProductVariantBySkuDto {
  id: GUID; // GUID
  sku: string;
  displayName: string;
  description: string;
  size: string;
  sizeId: GUID;
  colorId: GUID;
  colorName: string;
  price: number;
  /** `products.cost` — `null` sin permiso (contrato Product Stats v1). */
  averageCost?: number | null;
  branchId: GUID;
  availableStockInBranch: number;
  productId: GUID;
  productName: string;
  productDescription: string;
  gender: number | string;
  branchName: string;
  brandName: string;
  categoryName: string;
  isActive?: boolean;
}
