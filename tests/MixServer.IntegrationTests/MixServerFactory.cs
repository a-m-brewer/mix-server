using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using MixServer.Domain.Utilities;

namespace MixServer.IntegrationTests;

/// <summary>
/// Hosts the real API in-process on throwaway directories. Environment "Testing" and a temp content root
/// holding only a copy of appsettings.json mean appsettings.Development.json and appsettings.Local.json
/// (which may point at real media and the repo data/ folder) are never loaded.
/// </summary>
public sealed class MixServerFactory : WebApplicationFactory<Program>
{
    public const string InitialUsername = "integration-test-user";
    public const string InitialPassword = "Integration-Test-P@ssw0rd";
    public const string ResetPassword = "Integration-Test-Reset-P@ssw0rd";

    private readonly SemaphoreSlim _passwordResetLock = new(1, 1);
    private bool _passwordReset;

    // Obviously fake, test-only signing key (>= 256 bits); not a secret.
    private const string JwtSecurityKey = "integration-tests-only-fake-jwt-signing-key-not-a-secret";

    public MixServerFactory() : this(rootDirectory: null)
    {
    }

    /// <summary>
    /// A server on <paramref name="rootDirectory"/> (another factory's <see cref="RootDirectory"/>, disposed with
    /// <see cref="KeepDirectoryOnDispose"/>), reusing its database, cache and media: a restart of that server.
    /// </summary>
    public MixServerFactory(string? rootDirectory)
    {
        // Program.cs adds MIX_SERVER_* environment variables after our settings, so they would win (e.g. pointing
        // RootFolder or CacheSettings at real folders). Test processes run nothing else, so clear them, not restore.
        foreach (var name in Environment.GetEnvironmentVariables().Keys.Cast<string>()
                     .Where(n => n.StartsWith("MIX_SERVER_", StringComparison.OrdinalIgnoreCase)))
        {
            Environment.SetEnvironmentVariable(name, null);
        }

        if (rootDirectory is not null)
        {
            RootDirectory = rootDirectory;
            // The previous server already reset the initial user's temporary password.
            _passwordReset = true;
            return;
        }

        RootDirectory = Directory.CreateTempSubdirectory("mix-server-integration-").FullName;
        Directory.CreateDirectory(ContentRoot);
        Directory.CreateDirectory(Path.Join(RootDirectory, "data"));
        Directory.CreateDirectory(CacheDirectory);
        Directory.CreateDirectory(Path.Join(MediaDirectory, "Generated Folder"));
        File.Copy(
            Path.Join(AppContext.BaseDirectory, "appsettings.json"),
            Path.Join(ContentRoot, "appsettings.json"));
    }

    public string RootDirectory { get; }

    /// <summary>The server's clock (<see cref="IDateTimeProvider"/>): real time plus an offset tests can advance.</summary>
    public OffsetDateTimeProvider Clock { get; } = new();

    /// <summary>Keeps <see cref="RootDirectory"/> on dispose, to start a new factory on it.</summary>
    public bool KeepDirectoryOnDispose { get; set; }
    public string ContentRoot => Path.Join(RootDirectory, "content");
    public string DatabasePath => Path.Join(RootDirectory, "data", "mix-server.db");
    public string CacheDirectory => Path.Join(RootDirectory, "cache");
    public string MediaDirectory => Path.Join(RootDirectory, "media");

    /// <summary>Copies a committed mp3 fixture into the temp media folder and returns its node path.</summary>
    public MediaPath AddMediaFile(string fileName, string fixtureName = "plain.mp3")
    {
        File.Copy(Path.Join(AppContext.BaseDirectory, "Fixtures", fixtureName), Path.Join(MediaDirectory, fileName));

        return new MediaPath(MediaDirectory, fileName);
    }

    /// <summary>
    /// Logs in as the initial user from a new device (resetting the temporary password on first use) and returns a
    /// client authenticated as that device, which has been interacted with and reports whether it can play audio/mpeg.
    /// </summary>
    public async Task<DeviceClient> CreateDeviceClientAsync(CancellationToken cancellationToken, bool canPlayMpeg = true)
    {
        var client = CreateClient();

        await _passwordResetLock.WaitAsync(cancellationToken);
        try
        {
            if (!_passwordReset)
            {
                var initial = await LoginAsync(client, InitialPassword, cancellationToken);
                client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", initial.AccessToken);
                var reset = await client.PostAsJsonAsync("api/user/reset", new
                {
                    currentPassword = InitialPassword,
                    newPassword = ResetPassword,
                    newPasswordConfirmation = ResetPassword
                }, cancellationToken);
                reset.EnsureSuccessStatusCode();
                _passwordReset = true;
            }
        }
        finally
        {
            _passwordResetLock.Release();
        }

        var login = await LoginAsync(client, ResetPassword, cancellationToken);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.AccessToken);

        (await client.PostAsJsonAsync("api/device/capabilities",
            new { capabilities = new Dictionary<string, bool> { ["audio/mpeg"] = canPlayMpeg } },
            cancellationToken)).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync("api/device/interacted", new { interacted = true }, cancellationToken))
            .EnsureSuccessStatusCode();

        return new DeviceClient(client, login.DeviceId);
    }

    private static async Task<LoginResponse> LoginAsync(HttpClient client, string password, CancellationToken cancellationToken)
    {
        var response = await client.PostAsJsonAsync("api/user/login",
            new { username = InitialUsername, password }, cancellationToken);
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<LoginResponse>(cancellationToken))!;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder
            .UseEnvironment("Testing")
            .UseContentRoot(ContentRoot)
            .UseSetting("ConnectionStrings:DefaultConnection", $"Data Source={DatabasePath}")
            .UseSetting("CacheSettings:Directory", CacheDirectory)
            .UseSetting("RootFolder:Children", MediaDirectory)
            .UseSetting("Jwt:SecurityKey", JwtSecurityKey)
            .UseSetting("Jwt:validIssuer", "MixServerApi")
            .UseSetting("Jwt:expiryInMinutes", "5")
            .UseSetting("HostSettings:ValidSchemes:0", "http")
            .UseSetting("HostSettings:ValidDomains:0", "localhost")
            .UseSetting("HostSettings:ValidPorts:0", "")
            .UseSetting("InitialUser:Username", InitialUsername)
            .UseSetting("InitialUser:TemporaryPassword", InitialPassword)
            .ConfigureTestServices(services => services.AddSingleton<IDateTimeProvider>(Clock));
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        SqliteConnection.ClearAllPools();
        if (!KeepDirectoryOnDispose)
        {
            Directory.Delete(RootDirectory, recursive: true);
        }
    }
}

public sealed class OffsetDateTimeProvider : IDateTimeProvider
{
    private readonly DateTimeProvider _inner = new();

    public TimeSpan Offset { get; set; }

    public DateTime UtcNow => _inner.UtcNow + Offset;

    public DateTime CreateUtcTime(DateTime utcTime) => _inner.CreateUtcTime(utcTime);

    public DateTime? CreateUtcTime(DateTime? utcTime) => _inner.CreateUtcTime(utcTime);
}

public sealed record DeviceClient(HttpClient Http, Guid DeviceId);

public sealed record MediaPath(string RootPath, string RelativePath);

internal sealed record LoginResponse(bool PasswordResetRequired, string AccessToken, Guid DeviceId);
