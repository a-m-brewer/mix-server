using Microsoft.Extensions.Options;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.FileExplorer.Settings;
using MixServer.Domain.Settings;

namespace MixServer.UnitTests.FileExplorer;

public sealed class RootFileExplorerFolderTests : IDisposable
{
    private readonly DirectoryInfo _tempDirectory = Directory.CreateTempSubdirectory("mix-server-tests-");

    public void Dispose()
    {
        _tempDirectory.Delete(recursive: true);
    }

    [Fact]
    public void refresh_children_with_two_roots_sharing_a_directory_name_keeps_both_roots()
    {
        // Arrange
        var firstRoot = CreateDirectory("a", "media");
        var secondRoot = CreateDirectory("b", "media");
        var root = CreateRoot(firstRoot, secondRoot);

        // Act
        root.RefreshChildren();

        // Assert
        root.Children
            .Select(child => child.Path.RootPath)
            .ShouldBe([firstRoot, secondRoot], ignoreOrder: true);
    }

    [Fact]
    public void get_node_path_for_a_file_under_the_second_of_two_same_name_roots_resolves_to_that_root()
    {
        // Arrange
        var firstRoot = CreateDirectory("a", "media");
        var secondRoot = CreateDirectory("b", "media");
        var root = CreateRoot(firstRoot, secondRoot);

        // Act
        var nodePath = root.GetNodePath(Path.Join(secondRoot, "mix.mp3"));

        // Assert
        nodePath.RootPath.ShouldBe(secondRoot);
        nodePath.RelativePath.ShouldBe("mix.mp3");
    }

    private string CreateDirectory(params string[] segments)
    {
        return Directory.CreateDirectory(Path.Join([_tempDirectory.FullName, .. segments])).FullName;
    }

    private RootFileExplorerFolder CreateRoot(params string[] rootFolders)
    {
        return new RootFileExplorerFolder(
            Options.Create(new CacheFolderSettings { Directory = CreateDirectory("cache") }),
            Options.Create(new RootFolderSettings { Children = string.Join(";", rootFolders) }));
    }
}
