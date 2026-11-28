namespace MixServer.IntegrationTests;

// The subset of the API's response shapes these tests read.
public sealed record SessionDto(Guid Id, bool Playing, double CurrentTime, Guid? DeviceId, FileDto File, StreamKeyDto StreamKey);

public sealed record StreamKeyDto(string Key, double Expires);

public sealed record FileDto(PathDto Path);

public sealed record PathDto(string RootPath, string RelativePath);

public sealed record QueueItemDto(Guid Id, string Type, FileDto File);

public sealed record QueueDto(Guid? CurrentQueuePosition, List<QueueItemDto> Items);

public sealed record CurrentSessionUpdatedDto(SessionDto? Session, QueueDto Queue);

public sealed record SyncResponse(bool UseClientState, SessionDto? Session);

public sealed record HistoryResponse(List<SessionDto> Sessions);
