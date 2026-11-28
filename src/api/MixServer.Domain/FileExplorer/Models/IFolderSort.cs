using MixServer.Domain.FileExplorer.Enums;

namespace MixServer.Domain.FileExplorer.Models;

public interface IFolderSort
{
    bool Descending { get; }

    FolderSortMode SortMode { get; }
}
