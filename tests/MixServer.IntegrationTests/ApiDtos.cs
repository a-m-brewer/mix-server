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

// SignalR event payloads (ISignalRCallbackClient) as the client reads them.
public sealed record SessionUpdatedEvent(SessionDto? CurrentPlaybackSession);

public sealed record PlaybackStateEvent(Guid? DeviceId, bool Playing, double CurrentTime, string UpdateType, bool? UseDeviceCurrentTime);

public sealed record DeviceStateEvent(Guid DeviceId, bool Online, bool InteractedWith);

public sealed record NodeEvent(PathDto Path);

public sealed record FolderSortEvent(bool Descending, string SortMode);

public sealed record FolderEvent(NodeEvent Node, List<NodeEvent> Children, FolderSortEvent Sort);
