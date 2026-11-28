import { beforeEach, describe, expect, it, vi } from "vitest";
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from "rxjs";
import { AuthenticationService } from "../services/auth/authentication.service";
import { AudioPlayerStateService } from "../services/audio-player/audio-player-state.service";
import { LoadingRepositoryService } from "../services/repositories/loading-repository.service";
import { QueueEditFormRepositoryService } from "../services/repositories/queue-edit-form-repository.service";
import { QueueRepositoryService } from "../services/repositories/queue-repository.service";
import { SessionService } from "../services/sessions/session.service";
import { QueuePageComponent } from './queue-page.component';

describe('QueuePageComponent', () => {
    let connected$: Subject<boolean>;
    let fixture: ComponentFixture<QueuePageComponent>;

    beforeEach(async () => {
        connected$ = new Subject<boolean>();

        await TestBed.configureTestingModule({
            declarations: [QueuePageComponent],
            providers: [
                { provide: AuthenticationService, useValue: { connected$ } },
                { provide: AudioPlayerStateService, useValue: { state$: new Subject() } },
                { provide: LoadingRepositoryService, useValue: { status$: () => new Subject() } },
                { provide: QueueEditFormRepositoryService, useValue: { editForm$: new Subject() } },
                { provide: QueueRepositoryService, useValue: { fetchRange: vi.fn().mockResolvedValue([]), queue$: () => new Subject() } },
                { provide: SessionService, useValue: {} }
            ]
        })
            .overrideTemplate(QueuePageComponent, '')
            .compileComponents();

        fixture = TestBed.createComponent(QueuePageComponent);
        fixture.detectChanges();
    });

    it('ngOnDestroy_ConnectedAfterDestroy_DoesNotInitializeDataSource', () => {
        // Arrange
        const initialize = vi.spyOn(fixture.componentInstance.dataSource, 'initialize').mockResolvedValue();

        // Act
        fixture.destroy();
        connected$.next(true);

        // Assert
        expect(initialize).not.toHaveBeenCalled();
        expect(connected$.observed).toBe(false);
    });
});
