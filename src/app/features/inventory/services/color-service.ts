import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { environment } from 'environments/environment';
import { Observable } from 'rxjs';
import { Color } from '../dtos/colors/color';
import { CreateColorDto } from '../dtos/colors/create-color-dto';
import { UpdateColorDto } from '../dtos/colors/update-color-dto';

// Asegúrate de tener GUID disponible o cámbialo por string/number según corresponda
type GUID = string;

@Injectable({
  providedIn: 'root',
})
export class ColorService {
  private http = inject(HttpClient);
  private url = environment.BACKEND_URL + '/api/Color';

  // ── Estado: única fuente de verdad del catálogo ───────────────────────
  private readonly _items = signal<Color[]>([]);
  private readonly _loading = signal(false);
  private readonly _loaded = signal(false);

  /** Todos, incluidos los inactivos (listados). */
  readonly items = this._items.asReadonly();
  /** Solo activos: lo que ofrecen los selects. */
  readonly colors = computed(() => this._items().filter((c) => c.isActive));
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
  add(color: Color): void {
    this._items.update((list) => [...list, { ...color, isActive: color.isActive ?? true }]);
  }

  remove(id: GUID): void {
    this._items.update((list) => list.filter((c) => c.id !== id));
  }

  update(color: Color): void {
    this._items.update((list) => list.map((c) => (c.id === color.id ? color : c)));
  }

  setStatus(id: GUID, isActive: boolean): void {
    this._items.update((list) => list.map((c) => (c.id === id ? { ...c, isActive } : c)));
  }

  // ── API ───────────────────────────────────────────────────────────────
  getAll(includeInactive?: boolean): Observable<Color[]> {
    let params = new HttpParams();
    if (includeInactive) {
      params = params.set('includeInactive', 'true');
    }
    return this.http.get<Color[]>(this.url, { params });
  }

  create(body: CreateColorDto): Observable<Color> {
    return this.http.post<Color>(this.url, body);
  }

  updateItem(id: GUID, dto: UpdateColorDto): Observable<boolean> {
    return this.http.put<boolean>(`${this.url}/${id}`, dto);
  }

  updateStatus(id: GUID): Observable<boolean> {
    return this.http.patch<boolean>(`${this.url}/${id}/status`, undefined);
  }
}
