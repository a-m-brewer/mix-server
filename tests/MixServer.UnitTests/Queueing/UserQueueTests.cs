using MixServer.Domain.Exceptions;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.Queueing.Enums;
using MixServer.Domain.Utilities;
using MixServer.Infrastructure.Queueing.Models;
using Moq;

namespace MixServer.UnitTests.Queueing;

public sealed class UserQueueTests
{
    private const string Root = "/music";

    private readonly UserQueue _queue = new("user-1", new ReadWriteLock(), new DateTimeProvider());

    [Fact]
    public void regenerate_folder_queue_sort_items_queues_files_in_the_given_order_and_skips_files_without_a_path()
    {
        // Arrange
        var b = FileAt("b.mp3");
        var a = FileAt("a.mp3");
        var noPath = CreateFile(new NodePath(string.Empty, string.Empty));

        // Act
        _queue.RegenerateFolderQueueSortItems([b, noPath, a]);

        // Assert
        Snapshot(b, noPath, a).ShouldBe([(QueueSnapshotItemType.Folder, b), (QueueSnapshotItemType.Folder, a)]);
    }

    [Fact]
    public void add_to_queue_while_a_folder_item_is_current_plays_the_user_item_straight_after_it()
    {
        // Arrange
        var first = FileAt("1.mp3");
        var second = FileAt("2.mp3");
        var third = FileAt("3.mp3");
        var queued = FileAt("queued.mp3");
        _queue.RegenerateFolderQueueSortItems([first, second, third]);
        _queue.SetQueuePositionFromFolderItemOrThrow(first.Path);

        // Act
        _queue.AddToQueue(queued);

        // Assert
        Snapshot(first, second, third, queued).ShouldBe([
            (QueueSnapshotItemType.Folder, first),
            (QueueSnapshotItemType.User, queued),
            (QueueSnapshotItemType.Folder, second),
            (QueueSnapshotItemType.Folder, third)
        ]);
    }

    [Fact]
    public void add_to_queue_before_any_position_is_set_puts_the_user_item_first()
    {
        // Arrange
        var first = FileAt("1.mp3");
        var second = FileAt("2.mp3");
        var queued = FileAt("queued.mp3");
        _queue.RegenerateFolderQueueSortItems([first, second]);

        // Act
        _queue.AddToQueue(queued);

        // Assert
        Snapshot(first, second, queued).ShouldBe([
            (QueueSnapshotItemType.User, queued),
            (QueueSnapshotItemType.Folder, first),
            (QueueSnapshotItemType.Folder, second)
        ]);
    }

    [Fact]
    public void sort_reorders_folder_items_to_the_new_order()
    {
        // Arrange
        var a = FileAt("a.mp3");
        var b = FileAt("b.mp3");
        var c = FileAt("c.mp3");
        _queue.RegenerateFolderQueueSortItems([a, b, c]);

        // Act
        _queue.Sort([c, a, b]);

        // Assert
        Snapshot(a, b, c).ShouldBe([
            (QueueSnapshotItemType.Folder, c),
            (QueueSnapshotItemType.Folder, a),
            (QueueSnapshotItemType.Folder, b)
        ]);
    }

    [Fact]
    public void set_queue_position_from_folder_item_for_a_path_not_in_the_folder_throws_not_found()
    {
        // Arrange
        _queue.RegenerateFolderQueueSortItems([FileAt("a.mp3")]);

        // Act
        var act = () => _queue.SetQueuePositionFromFolderItemOrThrow(new NodePath(Root, "missing.mp3"));

        // Assert
        act.ShouldThrow<NotFoundException>();
    }

    private List<(QueueSnapshotItemType Type, IFileExplorerFileNode File)> Snapshot(params IFileExplorerFileNode[] files)
    {
        return _queue
            .GenerateQueueSnapshotItems(files.ToDictionary(f => f.Path))
            .Select(item => (item.Type, item.File))
            .ToList();
    }

    private static IFileExplorerFileNode FileAt(string relativePath) => CreateFile(new NodePath(Root, relativePath));

    private static IFileExplorerFileNode CreateFile(NodePath path) => Mock.Of<IFileExplorerFileNode>(f => f.Path == path);
}
