using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using MixServer.Domain.FileExplorer.Settings;
using MixServer.Domain.Settings;
using MixServer.Infrastructure.EF;

namespace MixServer.IntegrationTests;

public sealed class SmokeTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public void host_uses_only_the_temp_directories_and_ignores_local_settings_files()
    {
        // Arrange
        var services = _factory.Services;
        using var scope = services.CreateScope();

        // Act
        var rootFolders = services.GetRequiredService<IOptions<RootFolderSettings>>().Value.ChildrenSplit;
        var cacheDirectory = services.GetRequiredService<IOptions<CacheFolderSettings>>().Value.DirectoryAbsolutePath;
        var connectionString = scope.ServiceProvider.GetRequiredService<MixServerDbContext>()
            .Database.GetConnectionString();
        var loadedSettingsFiles = ((IConfigurationRoot)services.GetRequiredService<IConfiguration>()).Providers
            .OfType<FileConfigurationProvider>()
            .Select(p => p.Source.FileProvider?.GetFileInfo(p.Source.Path ?? string.Empty))
            .Where(f => f is { Exists: true })
            .Select(f => f!.PhysicalPath)
            .ToList();

        // Assert
        rootFolders.ShouldBe([_factory.MediaDirectory]);
        cacheDirectory.ShouldBe(_factory.CacheDirectory);
        connectionString.ShouldBe($"Data Source={_factory.DatabasePath}");
        loadedSettingsFiles.ShouldBe([Path.Join(_factory.ContentRoot, "appsettings.json")]);
    }

    [Fact]
    public async Task unauthenticated_request_to_a_protected_endpoint_returns_401()
    {
        // Arrange
        var client = _factory.CreateClient();

        // Act
        var response = await client.GetAsync("api/user", TestContext.Current.CancellationToken);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task login_with_the_initial_user_returns_200_and_flags_password_reset_required()
    {
        // Arrange
        var client = _factory.CreateClient();
        var request = new
        {
            username = MixServerFactory.InitialUsername,
            password = MixServerFactory.InitialPassword
        };

        // Act
        var response = await client.PostAsJsonAsync("api/user/login", request, TestContext.Current.CancellationToken);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await response.Content.ReadFromJsonAsync<LoginResponse>(TestContext.Current.CancellationToken);
        body.ShouldNotBeNull();
        body.PasswordResetRequired.ShouldBeTrue();
        body.AccessToken.ShouldNotBeNullOrWhiteSpace();
    }

    [Fact]
    public async Task login_token_is_accepted_but_protected_endpoints_require_a_password_reset_first()
    {
        // Arrange
        var client = _factory.CreateClient();
        var login = await client.PostAsJsonAsync(
            "api/user/login",
            new { username = MixServerFactory.InitialUsername, password = MixServerFactory.InitialPassword },
            TestContext.Current.CancellationToken);
        var body = await login.Content.ReadFromJsonAsync<LoginResponse>(TestContext.Current.CancellationToken);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", body!.AccessToken);

        // Act
        var response = await client.GetAsync("api/user", TestContext.Current.CancellationToken);

        // Assert
        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    private sealed record LoginResponse(bool PasswordResetRequired, string AccessToken);
}
