import {ErrorHandler, Injectable, Injector, NgZone} from '@angular/core';
import {HttpErrorResponse} from '@angular/common/http';
import {ErrorReportService} from './error-report.service';

import * as Sentry from '@sentry/browser';
import {Event, EventHint} from '@sentry/types';
import {environment} from '../environments/environment';
import {Router} from '@angular/router';

if (environment.production) {
    Sentry.init({
        dsn: environment.sentryDsn,
        // Same build is deployed on every server, so detect the environment from the hostname
        environment: window.location.hostname.startsWith('staging.') ? 'staging' : 'production',
        // Errors thrown by scripts injected by in-app browsers (Facebook, Instagram...), not by our code
        ignoreErrors: [
            'Java object is gone',
        ],
        denyUrls: [
            /^iabjs:\/\//,
            // Errors thrown by browser extensions
            /^(chrome|moz|safari(-web)?)-extension:\/\//,
        ],
        beforeSend(event: Event, hint?: EventHint) {
            // Expired session: NhbkErrorHandler redirects to the login page, nothing to report.
            // Those can reach Sentry directly when RxJS rethrows an unhandled subscription error in a setTimeout.
            if (hint?.originalException instanceof HttpErrorResponse && hint.originalException.status === 401) {
                return null;
            }
            const processedEvent = {...event};
            if (hint && hint.originalException && hint.originalException instanceof Error) {
                processedEvent.extra = processedEvent.extra || {};
                for (let key in hint.originalException) {
                    if (!hint.originalException.hasOwnProperty(key)) {
                        continue;
                    }
                    processedEvent.extra['___error.' + key] = hint.originalException[key];
                }
            }

            return processedEvent;
        },
    });
}

@Injectable({providedIn: 'root'})
export class NhbkErrorHandler extends ErrorHandler {
    private count = 0;

    constructor(
        private readonly ngZone: NgZone,
        private readonly errorReportService: ErrorReportService,
        private readonly injector: Injector
    ) {
        super();
    }

    handleError(error: any) {
        if (error instanceof HttpErrorResponse) {
            if (error.status === 401) {
                super.handleError(error);
                this.ngZone.run(() => {
                    this.errorReportService.notify('Vous êtes déconnecté', error);
                    this.injector.get(Router).navigate(['login', encodeURIComponent(document.location.pathname)]);
                });
                return;
            }
        }

        this.count++;
        if (this.count > 10) {
            return;
        }

        this.ngZone.run(() => {
            this.errorReportService.notify('Une erreur est survenue', error);
        });

        super.handleError(error);

        if (error instanceof HttpErrorResponse) {
            if (error.status === 502) {
                return;
            }
        }

        if (environment.production) {
            try {
                const eventId = Sentry.captureException(error.originalError || error);
                Sentry.showReportDialog({
                    eventId,
                    lang: 'fr',
                    user: {
                        name: 'Nobody',
                        email: 'nobody@nobody.com'
                    },
                    title: 'Échec Critique',
                    subtitle: 'Une erreur est survenue, les informations de l\'erreur ont été enregistré pour pouvoir la corriger.'
                });
            } catch (e) {
                console.error(error);
                console.error(e);
                Sentry.captureException(new Error(`An error occured while logging another error.\n`
                    + ` OriginalError message: ${(error.originalError || error).message}, sentry error: ${e.message}`));
            }
        }
    }
}
