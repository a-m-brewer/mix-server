namespace MixServer.UnitTests.Fixtures;

/// <summary>
/// Copies a committed fixture from the test output directory into a fresh temp
/// directory. Tests must only ever pass <see cref="Path"/> to code under test.
/// </summary>
public sealed class TempFixture : IDisposable
{
    private readonly DirectoryInfo _tempDirectory = Directory.CreateTempSubdirectory("mix-server-tests-");

    public TempFixture(string fixtureName)
    {
        SourcePath = System.IO.Path.Join(AppContext.BaseDirectory, "Fixtures", fixtureName);
        Path = System.IO.Path.Join(_tempDirectory.FullName, fixtureName);
        File.Copy(SourcePath, Path);
    }

    /// <summary>The committed fixture in the test output directory. Never write to it.</summary>
    public string SourcePath { get; }

    /// <summary>The temp copy that tests may modify.</summary>
    public string Path { get; }

    public void Dispose()
    {
        _tempDirectory.Delete(recursive: true);
    }
}
