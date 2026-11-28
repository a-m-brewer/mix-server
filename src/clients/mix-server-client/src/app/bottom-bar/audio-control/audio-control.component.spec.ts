import { beforeEach, describe, expect, it } from "vitest";
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from "rxjs";
import { AuthenticationService } from "../../services/auth/authentication.service";
import { AudioPlayerService } from "../../services/audio-player/audio-player.service";
import { CurrentPlaybackSessionRepositoryService } from "../../services/repositories/current-playback-session-repository.service";
import { DeviceRepositoryService } from "../../services/repositories/device-repository.service";
import { QueueRepositoryService } from "../../services/repositories/queue-repository.service";
import { AudioControlComponent } from './audio-control.component';

describe('AudioControlComponent', () => {
    let connected$: Subject<boolean>;
    let fixture: ComponentFixture<AudioControlComponent>;

    beforeEach(async () => {
        connected$ = new Subject<boolean>();

        await TestBed.configureTestingModule({
            declarations: [AudioControlComponent],
            providers: [
                { provide: AuthenticationService, useValue: { connected$ } },
                { provide: AudioPlayerService, useValue: { currentTime$: new Subject(), currentCue$: new Subject(), volume: 1 } },
                { provide: CurrentPlaybackSessionRepositoryService, useValue: { currentSession$: new Subject(), currentPlaybackDevice$: new Subject() } },
                { provide: DeviceRepositoryService, useValue: { currentDevice$: new Subject() } },
                { provide: QueueRepositoryService, useValue: { nextQueueItem$: () => new Subject(), previousQueueItem$: () => new Subject() } }
            ]
        })
            .overrideTemplate(AudioControlComponent, '')
            .compileComponents();

        fixture = TestBed.createComponent(AudioControlComponent);
        fixture.detectChanges();
    });

    it('ngOnDestroy_ConnectedAfterDestroy_DoesNotUpdateDisconnected', () => {
        // Arrange
        const component = fixture.componentInstance;

        // Act
        fixture.destroy();
        connected$.next(true);

        // Assert
        expect(component.disconnected).toBe(true);
        expect(connected$.observed).toBe(false);
    });
});
