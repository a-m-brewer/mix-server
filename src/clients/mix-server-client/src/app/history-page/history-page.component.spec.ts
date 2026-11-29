import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CdkVirtualScrollViewport, ScrollingModule } from "@angular/cdk/scrolling";
import { Subject } from "rxjs";
import { AuthenticationService } from "../services/auth/authentication.service";
import { AudioPlayerStateService } from "../services/audio-player/audio-player-state.service";
import { CurrentPlaybackSessionRepositoryService } from "../services/repositories/current-playback-session-repository.service";
import { HistoryRepositoryService } from "../services/repositories/history-repository.service";
import { LoadingRepositoryService } from "../services/repositories/loading-repository.service";
import { NodeListItemStubComponent } from "../testing/node-list-item-stub.component";
import { SessionService } from "../services/sessions/session.service";
import { PlaybackSession } from "../services/repositories/models/playback-session";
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

describe('HistoryPageComponent rendering', () => {
    const session = (id: string, fileName: string): PlaybackSession => ({
        id,
        currentNode: { path: { key: `${id}-key`, fileName }, metadata: {}, parent: {} }
    }) as unknown as PlaybackSession;

    it('dataSource_ReemitsSessionsWithSameIds_KeepsRowElements', async () => {
        // Arrange
        const fetchRange = vi.fn()
            .mockResolvedValueOnce([session('a', 'Mix A'), session('b', 'Mix B')])
            .mockResolvedValueOnce([session('a', 'Mix A2'), session('b', 'Mix B2')]);
        await TestBed.configureTestingModule({
            declarations: [HistoryPageComponent],
            imports: [ScrollingModule, NodeListItemStubComponent],
            schemas: [NO_ERRORS_SCHEMA],
            providers: [
                { provide: AuthenticationService, useValue: { connected$: new Subject() } },
                { provide: AudioPlayerStateService, useValue: { state$: new Subject() } },
                { provide: CurrentPlaybackSessionRepositoryService, useValue: { currentSession$: new Subject() } },
                { provide: HistoryRepositoryService, useValue: { fetchRange } },
                { provide: LoadingRepositoryService, useValue: { status$: () => new Subject() } },
                { provide: SessionService, useValue: {} }
            ]
        }).compileComponents();
        // jsdom has no layout: give the viewport room for every row.
        vi.spyOn(CdkVirtualScrollViewport.prototype, 'getViewportSize').mockReturnValue(560);
        const fixture = TestBed.createComponent(HistoryPageComponent);
        fixture.detectChanges();
        const settle = async (): Promise<void> => {
            for (let i = 0; i < 3; i++) {
                fixture.detectChanges();
                await fixture.whenStable();
            }
        };
        await fixture.componentInstance.dataSource.initialize();
        await settle();
        const rows = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('app-node-list-item'));
        const before = rows();

        // Act
        await fixture.componentInstance.dataSource.reset();
        await settle();

        // Assert
        const after = rows();
        expect(before.length).toBe(2);
        expect(after.length).toBe(2);
        expect(after[0]).toBe(before[0]);
        expect(after[1]).toBe(before[1]);
        expect(after.map(r => r.textContent?.trim())).toEqual(['Mix A2', 'Mix B2']);
    });
});
