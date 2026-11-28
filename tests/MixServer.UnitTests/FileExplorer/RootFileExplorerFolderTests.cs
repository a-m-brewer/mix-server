using Microsoft.Extensions.Options;
using MixServer.Domain.Exceptions;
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

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void get_node_path_for_a_file_under_a_root_whose_sibling_root_is_a_name_prefix_resolves_to_that_root(
        bool prefixRootFirst)
    {
        // Arrange
        var prefixRoot = CreateDirectory("m", "media");
        var longerRoot = CreateDirectory("m", "media2");
        var root = prefixRootFirst ? CreateRoot(prefixRoot, longerRoot) : CreateRoot(longerRoot, prefixRoot);

        // Act
        var nodePath = root.GetNodePath(Path.Join(longerRoot, "mix.mp3"));

        // Assert
        nodePath.RootPath.ShouldBe(longerRoot);
        nodePath.RelativePath.ShouldBe("mix.mp3");
    }

    [Fact]
    public void get_node_path_for_a_path_under_a_sibling_of_the_cache_folder_sharing_its_name_prefix_throws_not_found()
    {
        // Arrange
        var root = CreateRoot(CreateDirectory("media"));
        var cacheSibling = CreateDirectory("cache2");

        // Act
        var act = () => root.GetNodePath(Path.Join(cacheSibling, "mix.mp3"));

        // Assert
        act.ShouldThrow<NotFoundException>();
    }

    [Fact]
    public void get_node_path_for_a_file_inside_a_root_resolves_relative_to_that_root()
    {
        // Arrange
        var mediaRoot = CreateDirectory("media");
        var root = CreateRoot(mediaRoot);

        // Act
        var nodePath = root.GetNodePath(Path.Join(mediaRoot, "sets", "mix.mp3"));

        // Assert
        nodePath.RootPath.ShouldBe(mediaRoot);
        nodePath.RelativePath.ShouldBe(Path.Join("sets", "mix.mp3"));
    }

    [Fact]
    public void get_node_path_for_a_file_under_a_root_configured_with_a_trailing_separator_resolves_to_that_root()
    {
        // Arrange
        var mediaRoot = CreateDirectory("media");
        var root = CreateRoot(mediaRoot + Path.DirectorySeparatorChar);

        // Act
        var nodePath = root.GetNodePath(Path.Join(mediaRoot, "mix.mp3"));

        // Assert
        nodePath.AbsolutePath.ShouldBe(Path.Join(mediaRoot, "mix.mp3"));
        nodePath.RelativePath.ShouldBe("mix.mp3");
    }

    [Fact]
    public void get_node_path_for_a_root_path_itself_resolves_to_the_root_child_path()
    {
        // Arrange
        var mediaRoot = CreateDirectory("media");
        var root = CreateRoot(mediaRoot);

        // Act
        var nodePath = root.GetNodePath(mediaRoot);

        // Assert
        nodePath.ShouldBe(new NodePath(mediaRoot, string.Empty));
    }

    [Fact]
    public void get_node_path_for_a_file_inside_the_cache_folder_resolves_to_the_cache_folder()
    {
        // Arrange
        var root = CreateRoot(CreateDirectory("media"));
        var cacheFolder = CreateDirectory("cache");

        // Act
        var nodePath = root.GetNodePath(Path.Join(cacheFolder, "transcodes", "abc.m3u8"));

        // Assert
        nodePath.ShouldBe(new NodePath(cacheFolder, Path.Join("transcodes", "abc.m3u8")));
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
