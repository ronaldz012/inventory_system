import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { environment } from 'environments/environment';
import { Observable } from 'rxjs';
import { Size } from '../dtos/sizes/size';
import { CreateSizeDto } from '../dtos/sizes/create-size-dto';
import { UpdateSizeDto } from '../dtos/sizes/update-size-dto';

@Injectable({
  providedIn: 'root',
})
export class SizeService {
  private http = inject(HttpClient);
  private url = environment.BACKEND_URL + '/api/Size';

  // ── Estado: única fuente de verdad del catálogo ───────────────────────
  private readonly _items = signal<Size[]>([]);
  private readonly _loading = signal(false);
  private readonly _loaded = signal(false);

  /** Todas, incluidas las inactivas (listados). */
  readonly items = this._items.asReadonly();
  /** Solo activas: lo que ofrecen los selects. */
  readonly sizes = computed(() => this._items().filter((s) => s.isActive));
  readonly loading = this._loading.asReadonly();

  // ── Carga lazy (una sola vez; `reload()` fuerza) ──────────────────────
  load(): void {
    if (this._loaded() || this._loading()) return;
    this.reload();
  }

  reload(): void {
    this._loading.set(true);
    this.getAll(true).subscribe({
      next: (data) => {
        this._items.set(data);
        this._loaded.set(true);
        this._loading.set(false);
      },
      error: () => this._loading.set(false),
    });
  }

  // ── Mutaciones locales (sincronizan todas las pantallas) ──────────────
  /** El `POST` de creación no garantiza `isActive`: lo creado nace activo. */
  add(size: Size): void {
    this._items.update((list) => [...list, { ...size, isActive: size.isActive ?? true }]);
  }

  remove(id: GUID): void {
    this._items.update((list) => list.filter((s) => s.id !== id));
  }

  update(size: Size): void {
    this._items.update((list) => list.map((s) => (s.id === size.id ? size : s)));
  }

  setStatus(id: GUID, isActive: boolean): void {
    this._items.update((list) => list.map((s) => (s.id === id ? { ...s, isActive } : s)));
  }

  // ── API ───────────────────────────────────────────────────────────────
  getAll(includeInactive?: boolean): Observable<Size[]> {
    let params = new HttpParams();
    if (includeInactive) {
      params = params.set('includeInactive', 'true');
    }
    return this.http.get<Size[]>(this.url, { params });
  }

  create(body: CreateSizeDto): Observable<Size> {
    return this.http.post<Size>(this.url, body);
  }

  updateItem(id: GUID, dto: UpdateSizeDto): Observable<boolean> {
    return this.http.put<boolean>(`${this.url}/${id}`, dto);
  }

  updateStatus(id: GUID): Observable<boolean> {
    return this.http.patch<boolean>(`${this.url}/${id}/status`, undefined);
  }
}
