import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { environment } from 'environments/environment';
import { Observable } from 'rxjs';
import { Provider } from '../dtos/providers/provider';
import { CreateProviderDto } from '../dtos/providers/create-provider-dto';
import { UpdateProviderDto } from '../dtos/providers/update-provider-dto';

@Injectable({ providedIn: 'root' })
export class ProviderService {
  private http = inject(HttpClient);
  private url = environment.BACKEND_URL + '/api/Provider';

  // ── Estado: única fuente de verdad del catálogo ───────────────────────
  private readonly _items = signal<Provider[]>([]);
  private readonly _loading = signal(false);
  private readonly _loaded = signal(false);

  /** Todos, incluidos los inactivos (listados). */
  readonly items = this._items.asReadonly();
  /** Solo activos: lo que ofrecen los selects. */
  readonly providers = computed(() => this._items().filter((p) => p.isActive));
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
  add(provider: Provider): void {
    this._items.update((list) => [...list, { ...provider, isActive: provider.isActive ?? true }]);
  }

  update(provider: Provider): void {
    this._items.update((list) => list.map((p) => (p.id === provider.id ? provider : p)));
  }

  setStatus(id: GUID, isActive: boolean): void {
    this._items.update((list) => list.map((p) => (p.id === id ? { ...p, isActive } : p)));
  }

  remove(id: GUID): void {
    this._items.update((list) => list.filter((p) => p.id !== id));
  }

  // ── API ───────────────────────────────────────────────────────────────
  getAll(includeInactive?: boolean): Observable<Provider[]> {
    let params = new HttpParams();
    if (includeInactive) {
      params = params.set('includeInactive', 'true');
    }
    return this.http.get<Provider[]>(this.url, { params });
  }

  create(body: CreateProviderDto): Observable<Provider> {
    return this.http.post<Provider>(this.url, body);
  }

  updateItem(id: GUID, dto: UpdateProviderDto): Observable<boolean> {
    return this.http.put<boolean>(`${this.url}/${id}`, dto);
  }

  updateStatus(id: GUID): Observable<boolean> {
    return this.http.patch<boolean>(`${this.url}/${id}/status`, undefined);
  }
}
