import { computed, inject, Injectable, signal } from '@angular/core';
import { Brand } from '../dtos/brands/brand-dto';
import { HttpClient, HttpParams } from '@angular/common/http';
import { environment } from 'environments/environment';
import { CreateBrandDto } from '../dtos/brands/create-brand-dto';
import { UpdateBrandDto } from '../dtos/brands/update-brand-dto';
import { Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class BrandService {
  private http = inject(HttpClient);
  private url = environment.BACKEND_URL + '/api/Brand';

  // ── Estado: única fuente de verdad del catálogo ───────────────────────
  private readonly _items = signal<Brand[]>([]);
  private readonly _loading = signal(false);
  private readonly _loaded = signal(false);

  /** Todas, incluidas las inactivas (listados). */
  readonly items = this._items.asReadonly();
  /** Solo activas: lo que ofrecen los selects. */
  readonly brands = computed(() => this._items().filter((b) => b.isActive));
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
  add(brand: Brand): void {
    this._items.update((list) => [...list, { ...brand, isActive: brand.isActive ?? true }]);
  }

  remove(id: GUID): void {
    this._items.update((list) => list.filter((b) => b.id !== id));
  }

  update(brand: Brand): void {
    this._items.update((list) => list.map((b) => (b.id === brand.id ? brand : b)));
  }

  setStatus(id: GUID, isActive: boolean): void {
    this._items.update((list) => list.map((b) => (b.id === id ? { ...b, isActive } : b)));
  }

  // ── API ───────────────────────────────────────────────────────────────
  getAll(includeInactive?: boolean): Observable<Brand[]> {
    let params = new HttpParams();
    if (includeInactive) {
      params = params.set('includeInactive', 'true');
    }
    return this.http.get<Brand[]>(this.url, { params });
  }

  create(newBrand: CreateBrandDto): Observable<Brand> {
    return this.http.post<Brand>(this.url, newBrand);
  }

  updateItem(id: GUID, dto: UpdateBrandDto): Observable<boolean> {
    return this.http.put<boolean>(`${this.url}/${id}`, dto);
  }

  updateStatus(id: GUID): Observable<boolean> {
    return this.http.patch<boolean>(`${this.url}/${id}/status`, undefined);
  }
}
