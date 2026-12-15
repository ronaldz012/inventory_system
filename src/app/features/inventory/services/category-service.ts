import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { environment } from 'environments/environment';
import { Category } from '../dtos/categories/category-dto';
import { Observable } from 'rxjs';
import { CreateCategoryDto } from '../dtos/categories/create-category-dto';
import { UpdateCategoryDto } from '../dtos/categories/update-category-dto';

@Injectable({ providedIn: 'root' })
export class CategoryService {
  private http = inject(HttpClient);
  private url = environment.BACKEND_URL + '/api/Category';

  // ── Estado: única fuente de verdad del catálogo ───────────────────────
  private readonly _items = signal<Category[]>([]);
  private readonly _loading = signal(false);
  private readonly _loaded = signal(false);

  /** Todas, incluidas las inactivas (listados). */
  readonly items = this._items.asReadonly();
  /** Solo activas: lo que ofrecen los selects. */
  readonly categories = computed(() => this._items().filter((c) => c.isActive));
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
  add(category: Category): void {
    this._items.update((list) => [...list, { ...category, isActive: category.isActive ?? true }]);
  }

  remove(id: GUID): void {
    this._items.update((list) => list.filter((c) => c.id !== id));
  }

  update(category: Category): void {
    this._items.update((list) => list.map((c) => (c.id === category.id ? category : c)));
  }

  setStatus(id: GUID, isActive: boolean): void {
    this._items.update((list) => list.map((c) => (c.id === id ? { ...c, isActive } : c)));
  }

  // ── API ───────────────────────────────────────────────────────────────
  getAll(includeInactive?: boolean): Observable<Category[]> {
    let params = new HttpParams();
    if (includeInactive) {
      params = params.set('includeInactive', 'true');
    }
    return this.http.get<Category[]>(this.url, { params });
  }

  create(createCategory: CreateCategoryDto): Observable<Category> {
    return this.http.post<Category>(this.url, createCategory);
  }

  updateItem(id: GUID, dto: UpdateCategoryDto): Observable<boolean> {
    return this.http.put<boolean>(`${this.url}/${id}`, dto);
  }

  updateStatus(id: GUID): Observable<boolean> {
    return this.http.patch<boolean>(`${this.url}/${id}/status`, undefined);
  }
}
