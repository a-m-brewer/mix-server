import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CdkVirtualScrollViewport, ScrollingModule } from "@angular/cdk/scrolling";
import { Subject } from "rxjs";
import { AuthenticationService } from "../services/auth/authentication.service";
import { AudioPlayerStateService } from "../services/audio-player/audio-player-state.service";
import { LoadingRepositoryService } from "../services/repositories/loading-repository.service";
import { QueueEditFormRepositoryService } from "../services/repositories/queue-edit-form-repository.service";
import { QueueRepositoryService } from "../services/repositories/queue-repository.service";
import { NodeListItemStubComponent } from "../testing/node-list-item-stub.component";
import { SessionService } from "../services/sessions/session.service";
import { QueueItem } from "../services/repositories/models/queue-item";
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

describe('QueuePageComponent rendering', () => {
    const queueItem = (id: string, name: string): QueueItem => ({
        id,
        name,
        file: { metadata: {}, parent: {} }
    }) as unknown as QueueItem;

    it('dataSource_ReemitsItemsWithSameIds_KeepsRowElements', async () => {
        // Arrange
        const fetchRange = vi.fn()
            .mockResolvedValueOnce({ items: [queueItem('a', 'Mix A'), queueItem('b', 'Mix B')], totalCount: 2 })
            .mockResolvedValueOnce({ items: [queueItem('a', 'Mix A2'), queueItem('b', 'Mix B2')], totalCount: 2 });
        await TestBed.configureTestingModule({
            declarations: [QueuePageComponent],
            imports: [ScrollingModule, NodeListItemStubComponent],
            schemas: [NO_ERRORS_SCHEMA],
            providers: [
                { provide: AuthenticationService, useValue: { connected$: new Subject() } },
                { provide: AudioPlayerStateService, useValue: { state$: new Subject() } },
                { provide: LoadingRepositoryService, useValue: { status$: () => new Subject() } },
                { provide: QueueEditFormRepositoryService, useValue: { editForm$: new Subject() } },
                { provide: QueueRepositoryService, useValue: { fetchRange, queue$: () => new Subject() } },
                { provide: SessionService, useValue: {} }
            ]
        }).compileComponents();
        // jsdom has no layout: give the viewport room for every row.
        vi.spyOn(CdkVirtualScrollViewport.prototype, 'getViewportSize').mockReturnValue(560);
        const fixture = TestBed.createComponent(QueuePageComponent);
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
