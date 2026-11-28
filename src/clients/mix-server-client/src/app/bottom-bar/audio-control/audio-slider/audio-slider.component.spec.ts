import { beforeEach, describe, expect, it } from "vitest";
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject } from "rxjs";
import { AudioPlayerService } from "../../../services/audio-player/audio-player.service";
import { CurrentPlaybackSessionRepositoryService } from "../../../services/repositories/current-playback-session-repository.service";
import { AudioSliderComponent } from './audio-slider.component';

describe('AudioSliderComponent', () => {
    let currentTime$: Subject<number>;
    let fixture: ComponentFixture<AudioSliderComponent>;

    beforeEach(async () => {
        currentTime$ = new Subject<number>();

        await TestBed.configureTestingModule({
            imports: [AudioSliderComponent],
            providers: [
                { provide: AudioPlayerService, useValue: { currentTime$, duration$: new Subject() } },
                { provide: CurrentPlaybackSessionRepositoryService, useValue: { currentSessionTracklistChanged$: new Subject() } }
            ]
        })
            .overrideTemplate(AudioSliderComponent, '')
            .compileComponents();

        fixture = TestBed.createComponent(AudioSliderComponent);
        fixture.detectChanges();
    });

    it('ngOnDestroy_Destroyed_UnsubscribesFromCurrentTime', () => {
        // Act
        fixture.destroy();

        // Assert
        expect(currentTime$.observed).toBe(false);
    });

    it('ngOnDestroy_Destroyed_UnsubscribesFromThumbMarkerIndex', () => {
        // Arrange
        const thumbMarkerIndex$ = fixture.componentInstance['_thumbMarkerIndex$'] as BehaviorSubject<number>;

        // Act
        fixture.destroy();

        // Assert
        expect(thumbMarkerIndex$.observed).toBe(false);
    });
});
