import { beforeEach, describe, expect, it, vi } from "vitest";
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from "rxjs";
import { AuthenticationService } from "../services/auth/authentication.service";
import { AudioPlayerStateService } from "../services/audio-player/audio-player-state.service";
import { CurrentPlaybackSessionRepositoryService } from "../services/repositories/current-playback-session-repository.service";
import { HistoryRepositoryService } from "../services/repositories/history-repository.service";
import { LoadingRepositoryService } from "../services/repositories/loading-repository.service";
import { SessionService } from "../services/sessions/session.service";
import { HistoryPageComponent } from './history-page.component';

describe('HistoryPageComponent', () => {
    let connected$: Subject<boolean>;
    let fixture: ComponentFixture<HistoryPageComponent>;

    beforeEach(async () => {
        connected$ = new Subject<boolean>();

        await TestBed.configureTestingModule({
            declarations: [HistoryPageComponent],
            providers: [
                { provide: AuthenticationService, useValue: { connected$ } },
                { provide: AudioPlayerStateService, useValue: { state$: new Subject() } },
                { provide: CurrentPlaybackSessionRepositoryService, useValue: { currentSession$: new Subject() } },
                { provide: HistoryRepositoryService, useValue: { fetchRange: vi.fn().mockResolvedValue([]) } },
                { provide: LoadingRepositoryService, useValue: { status$: () => new Subject() } },
                { provide: SessionService, useValue: {} }
            ]
        })
            .overrideTemplate(HistoryPageComponent, '')
            .compileComponents();

        fixture = TestBed.createComponent(HistoryPageComponent);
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
