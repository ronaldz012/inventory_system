import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from 'environments/environment';
import { PagedResult } from '../dtos/paged-result';
import { ProductStatsSummaryDto } from '../dtos/stats/product-stats-summary-dto';
import { ProductStatsVariantRow } from '../dtos/stats/product-stats-variant-dto';
import {
  endOfLocalDayExclusiveIso,
  ProductStatsFilters,
  ProductStatsViewState,
  startOfLocalDayIso,
} from '../dtos/stats/product-stats-query-dto';

/**
 * Product Stats v1 — `/api/Product/stats/*` (contrato congelado).
 *
 * Scope de sucursales por header (una o varias, coma-separadas): el
 * interceptor respeta un `X-Branch-Id` que ya viene en el request, así que
 * acá se pasa explícito y el global no interfiere (mismo patrón que
 * `ProductService.getById`). Los GET no llevan CSRF.
 */
@Injectable({
  providedIn: 'root',
})
export class ProductStatsService {
  private readonly url = `${environment.BACKEND_URL}/api/Product/stats`;
  private readonly http = inject(HttpClient);

  /** KPIs + breakdowns del conjunto filtrado (no paginado). */
  summary(filters: ProductStatsFilters, branchIds: string): Observable<ProductStatsSummaryDto> {
    return this.http.get<ProductStatsSummaryDto>(`${this.url}/summary`, {
      headers: branchHeaders(branchIds),
      params: this.buildParams(filters),
    });
  }

  /** Tabla paginada por variante (orden y página incluidos). */
  variants(
    view: ProductStatsViewState,
    branchIds: string,
  ): Observable<PagedResult<ProductStatsVariantRow>> {
    const params = this.buildParams(view)
      .set('sortBy', view.sortBy)
      .set('sortDescending', String(view.sortDescending))
      .set('page', String(view.page))
      .set('pageSize', String(view.pageSize));
    return this.http.get<PagedResult<ProductStatsVariantRow>>(`${this.url}/variants`, {
      headers: branchHeaders(branchIds),
      params,
    });
  }

  /**
   * Filtros comunes a ambos endpoints. `dateTo` exclusivo (medianoche del día
   * siguiente); `includeInactive` solo se manda cuando es `false` (default
   * del backend: `true`).
   */
  private buildParams(f: ProductStatsFilters): HttpParams {
    let params = new HttpParams()
      .set('dateFrom', startOfLocalDayIso(f.from))
      .set('dateTo', endOfLocalDayExclusiveIso(f.to));
    if (f.search) params = params.set('search', f.search);
    if (f.categoryId) params = params.set('categoryId', f.categoryId);
    if (f.brandId) params = params.set('brandId', f.brandId);
    if (f.gender) params = params.set('gender', f.gender);
    if (f.withStock !== undefined) params = params.set('withStock', String(f.withStock));
    if (f.slowMoverDays !== undefined)
      params = params.set('slowMoverDays', String(f.slowMoverDays));
    if (f.maxWeeksOfCover !== undefined)
      params = params.set('maxWeeksOfCover', String(f.maxWeeksOfCover));
    if (f.includeInactive === false) params = params.set('includeInactive', 'false');
    return params;
  }
}

function branchHeaders(branchIds: string): HttpHeaders | undefined {
  return branchIds ? new HttpHeaders({ 'X-Branch-Id': branchIds }) : undefined;
}
