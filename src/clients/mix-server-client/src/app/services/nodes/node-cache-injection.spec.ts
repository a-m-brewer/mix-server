import { describe, expect, it } from "vitest";
import { TestBed } from "@angular/core/testing";
import { provideHttpClient } from "@angular/common/http";
import { provideHttpClientTesting } from "@angular/common/http/testing";
import { MIXSERVER_BASE_URL } from "../../generated-clients/mix-server-clients";
import { MixServerSignalrConnectionServiceService } from "../signalr/mix-server-signalr-connection-service.service";
import { NodeCacheService } from "./node-cache.service";

describe('NodeCacheService injection', () => {
  it('inject_RealProviders_NoCircularDependencyWithTheSignalRConnection', () => {
    // Arrange
    // The SignalR clients depend on converters that depend on the node cache, so the cache must not depend on the
    // connection service: the app would not bootstrap (NG0200), which the specs that `new` the services cannot see.
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: MIXSERVER_BASE_URL, useValue: '' }]
    });

    // Act
    const inject = () => {
      TestBed.inject(MixServerSignalrConnectionServiceService);
      TestBed.inject(NodeCacheService);
    };

    // Assert
    expect(inject).not.toThrow();
  });
});
