import { beforeEach, describe, expect, it } from "vitest";
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Event, NavigationEnd, Router } from "@angular/router";
import { Subject } from "rxjs";
import { AuthenticationService } from "../services/auth/authentication.service";
import { FileExplorerNodeRepositoryService } from "../services/repositories/file-explorer-node-repository.service";
import { LoadingRepositoryService } from "../services/repositories/loading-repository.service";
import { WindowSizeRepositoryService } from "../services/repositories/window-size-repository.service";
import { NavBarComponent } from './nav-bar.component';

describe('NavBarComponent', () => {
    let fixture: ComponentFixture<NavBarComponent>;
    let routerEvents$: Subject<Event>;

    beforeEach(async () => {
        routerEvents$ = new Subject<Event>();

        await TestBed.configureTestingModule({
            imports: [NavBarComponent],
            providers: [
                { provide: AuthenticationService, useValue: { serverConnectionStatus$: new Subject() } },
                { provide: FileExplorerNodeRepositoryService, useValue: { currentFolder$: new Subject() } },
                { provide: LoadingRepositoryService, useValue: { status$: () => new Subject() } },
                { provide: Router, useValue: { events: routerEvents$ } },
                { provide: WindowSizeRepositoryService, useValue: { windowType$: new Subject() } }
            ]
        })
            .overrideTemplate(NavBarComponent, '')
            .compileComponents();

        fixture = TestBed.createComponent(NavBarComponent);
        fixture.detectChanges();
    });

    it('ngOnDestroy_NavigationAfterDestroy_UnsubscribesFromRouterEvents', () => {
        // Arrange
        expect(routerEvents$.observed).toBe(true);

        // Act
        fixture.destroy();
        routerEvents$.next(new NavigationEnd(1, '/queue', '/queue'));

        // Assert
        expect(routerEvents$.observed).toBe(false);
    });
});
