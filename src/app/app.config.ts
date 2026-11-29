import { ApplicationConfig, provideBrowserGlobalErrorListeners, isDevMode } from '@angular/core';
import { provideRouter, withRouterConfig } from '@angular/router';

import { routes } from './app.routes';
import {
  provideHttpClient,
  withFetch,
  withInterceptors,
  withNoXsrfProtection,
} from '@angular/common/http';
import { authInterceptor } from '@core/auth/auth-interceptor';
import { provideServiceWorker } from '@angular/service-worker';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // 'computed' restaura pops cancelados con history.go (sin reescribir entradas).
    // Necesario para que modalGuard no coma entradas del historial al cerrar modales.
    provideRouter(routes, withRouterConfig({ canceledNavigationResolution: 'computed' })),
    // Auth por cookies + CSRF propio: el XSRF built-in de Angular (cookie
    // XSRF-TOKEN legible) se desactiva porque la app y el API son
    // cross-origin — el token se guarda en memoria desde el body de
    // /api/Auth/antiforgery (AntiforgeryService + authInterceptor).
    provideHttpClient(withFetch(), withInterceptors([authInterceptor]), withNoXsrfProtection()),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
