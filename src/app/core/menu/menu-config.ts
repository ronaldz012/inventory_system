/**
 * Menú propio del frontend (ver `.auth-migration.md` §4): rutas, iconos y
 * labels se definen ACÁ — el backend solo manda `key` + `permissions` por
 * feature (los campos route/icon/isMenu/displayName que sigue enviando por
 * compatibilidad SE IGNORAN).
 *
 * Gating: la feature debe existir en la branch activa con permiso `read`.
 */
export interface MenuEntry {
  /** Key de la feature en el `Me` (p.ej. 'products'). */
  key: string;
  label: string;
  icon: string;
  /** Ruta del frontend — definida acá, no la manda el backend. */
  route: string;
}

/** Orden fijo del menú — lista plana, como hasta ahora. */
export const MENU: readonly MenuEntry[] = [
  { key: 'products', label: 'Productos', icon: 'inventory_2', route: '/inventory/products' },
  { key: 'receptions', label: 'Recepciones', icon: 'archive', route: '/inventory/receptions' },
  { key: 'transfers', label: 'Transferencias', icon: 'swap_horiz', route: '/inventory/transfers' },
  { key: 'pos', label: 'Punto de Venta', icon: 'point_of_sale', route: '/sales/pos' },
  { key: 'sales', label: 'Ventas', icon: 'receipt_long', route: '/sales/sales' },
  { key: 'closures', label: 'Cierres de Caja', icon: 'request_quote', route: '/sales/closures' },
];

/**
 * Entradas de menú visibles para las features de una branch: existe la
 * feature con esa `key` y tiene permiso `read` (o `*`).
 */
export function visibleMenu(
  features: readonly { key: string; permissions?: string[] }[] | null | undefined,
): MenuEntry[] {
  if (!features) return [];
  return MENU.filter((entry) => {
    const feature = features.find((f) => f.key === entry.key);
    const perms = feature?.permissions ?? [];
    return perms.includes('*') || perms.includes('read');
  });
}
