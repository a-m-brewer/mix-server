using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;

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

    // Obviously fake, test-only signing key (>= 256 bits); not a secret.
    private const string JwtSecurityKey = "integration-tests-only-fake-jwt-signing-key-not-a-secret";

    public MixServerFactory()
    {
        // Program.cs adds MIX_SERVER_* environment variables after our settings, so they would win (e.g. pointing
        // RootFolder or CacheSettings at real folders). Test processes run nothing else, so clear them, not restore.
        foreach (var name in Environment.GetEnvironmentVariables().Keys.Cast<string>()
                     .Where(n => n.StartsWith("MIX_SERVER_", StringComparison.OrdinalIgnoreCase)))
        {
            Environment.SetEnvironmentVariable(name, null);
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
    public string ContentRoot => Path.Join(RootDirectory, "content");
    public string DatabasePath => Path.Join(RootDirectory, "data", "mix-server.db");
    public string CacheDirectory => Path.Join(RootDirectory, "cache");
    public string MediaDirectory => Path.Join(RootDirectory, "media");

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
            .UseSetting("InitialUser:TemporaryPassword", InitialPassword);
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        SqliteConnection.ClearAllPools();
        Directory.Delete(RootDirectory, recursive: true);
    }
}
