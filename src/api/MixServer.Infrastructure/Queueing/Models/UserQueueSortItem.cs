namespace MixServer.Infrastructure.Queueing.Models;

public class UserQueueSortItem : QueueSortItem
{
    public required Guid? PreviousFolderItemId { get; init; }

    public required DateTime Added { get; init; }
}
