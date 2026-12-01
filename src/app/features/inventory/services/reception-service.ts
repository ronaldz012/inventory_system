import { inject, Injectable } from '@angular/core';
import createReceptionDto from '../dtos/receptions/create-reception-dto';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from 'environments/environment';
import {
  ReceptionQueryParams,
  StockReceptionListDto,
} from '../dtos/receptions/stock-reception-list-dto';
import { PagedResult } from '../dtos/paged-result';
import { StockReceptionDetailDto } from '../dtos/receptions/stock-reception-details-dto';
import { ReceptionLabelsDto } from '../dtos/receptions/reception-labels-dto';
import { StockReceptionRevertCheckDto } from '../dtos/receptions/stock-reception-revert-check-dto';
import { StockReceptionResultDto } from '../dtos/receptions/stock-reception-result-dto';
import UpdateDraftDto from '../dtos/receptions/update-draft-dto';
import { AddDraftItemsDto } from '../dtos/receptions/add-draft-items-dto';

@Injectable({
  providedIn: 'root',
})
export class ReceptionService {
  private url = `${environment.BACKEND_URL}/api/Reception`;
  private http = inject(HttpClient);
  create(payload: createReceptionDto): Observable<StockReceptionResultDto> {
    return this.http.post<StockReceptionResultDto>(this.url, payload);
  }

  /** PUT /api/Reception/{id} — full-replace del borrador (solo status Draft). */
  updateDraft(id: GUID, dto: UpdateDraftDto): Observable<StockReceptionResultDto> {
    return this.http.put<StockReceptionResultDto>(`${this.url}/${id}`, dto);
  }

  /**
   * POST /api/Reception/{id}/items — agrega variantes a un borrador (upsert:
   * suma cantidades y conserva el costo cuando `unitCost` es 0).
   */
  addItemsToDraft(id: GUID, dto: AddDraftItemsDto): Observable<StockReceptionResultDto> {
    return this.http.post<StockReceptionResultDto>(`${this.url}/${id}/items`, dto);
  }

  /**
   * DELETE /api/Reception/{id} — elimina un borrador (solo status Draft).
   * Permiso: receptions `delete`. No devuelve nada consumible.
   */
  deleteDraft(id: GUID): Observable<unknown> {
    return this.http.delete<unknown>(`${this.url}/${id}`);
  }

  getAll(query: ReceptionQueryParams): Observable<PagedResult<StockReceptionListDto>> {
    let params = new HttpParams();

    Object.entries(query).forEach(([key, value]) => {
      if (value !== null && value !== undefined) {
        params = params.set(key, value.toString());
      }
    });
    return this.http.get<PagedResult<StockReceptionListDto>>(this.url, { params: params });
  }

  checkCanRevert(id: GUID): Observable<StockReceptionRevertCheckDto> {
    return this.http.get<StockReceptionRevertCheckDto>(`${this.url}/${id}/can-revert`);
  }

  confirmReception(id: GUID): Observable<StockReceptionResultDto> {
    return this.http.post<StockReceptionResultDto>(`${this.url}/${id}/confirm`, null);
  }

  rollbackReception(id: GUID): Observable<boolean> {
    return this.http.post<boolean>(`${this.url}/${id}/revert`, null);
  }

  getReceptionDetail(number: GUID) {
    return this.http.get<StockReceptionDetailDto>(this.url + '/' + number);
  }
  getReceptionLabels(id: GUID): Observable<ReceptionLabelsDto> {
    return this.http.get<ReceptionLabelsDto>(this.url + '/' + id + '/labels');
  }
}
