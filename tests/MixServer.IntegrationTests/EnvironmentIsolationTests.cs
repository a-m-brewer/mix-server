using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using MixServer.Domain.FileExplorer.Settings;

namespace MixServer.IntegrationTests;

public sealed class EnvironmentIsolationTests
{
    // RootFolder is bound lazily through IOptions, so a MIX_SERVER_ variable outranks the factory's UseSetting.
    private const string LeakingVariable = "MIX_SERVER_RootFolder__Children";

    [Fact]
    public async Task mix_server_environment_variables_do_not_override_the_temp_media_folder()
    {
        // Arrange
        var leakedFolder = Path.Join(Path.GetTempPath(), "mix-server-env-leak-must-not-be-used");
        Environment.SetEnvironmentVariable(LeakingVariable, leakedFolder);
        try
        {
            await using var factory = new MixServerFactory();

            // Act
            var rootFolders = factory.Services.GetRequiredService<IOptions<RootFolderSettings>>().Value.ChildrenSplit;

            // Assert
            rootFolders.ShouldBe([factory.MediaDirectory]);
        }
        finally
        {
            Environment.SetEnvironmentVariable(LeakingVariable, null);
        }
    }
}
