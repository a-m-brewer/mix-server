using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using MixServer.Infrastructure.EF;

namespace MixServer.UnitTests.Persistence;

public sealed class MixServerDbContextTests : IDisposable
{
    private readonly DirectoryInfo _tempDirectory = Directory.CreateTempSubdirectory("mix-server-tests-");
    private readonly MixServerDbContext _context;

    public MixServerDbContextTests()
    {
        var options = new DbContextOptionsBuilder<MixServerDbContext>()
            .UseSqlite($"Data Source={Path.Join(_tempDirectory.FullName, "test.db")}")
            .Options;
        _context = new MixServerDbContext(options);
    }

    public void Dispose()
    {
        _context.Dispose();
        SqliteConnection.ClearAllPools();
        _tempDirectory.Delete(recursive: true);
    }

    [Fact]
    public void model_has_no_pending_changes_compared_to_the_latest_migration()
    {
        // Act
        var hasPendingModelChanges = _context.Database.HasPendingModelChanges();

        // Assert
        hasPendingModelChanges.ShouldBeFalse(
            "the EF model differs from the latest migration snapshot; add a migration with scripts/migration-add.ps1");
    }

    [Fact]
    public void all_migrations_apply_to_an_empty_database()
    {
        // Act
        _context.Database.Migrate();

        // Assert
        _context.Database.GetPendingMigrations().ShouldBeEmpty();
        _context.Database.GetAppliedMigrations().ShouldBe(_context.Database.GetMigrations());
    }

    [Fact]
    public async Task migrating_a_database_with_credentials_keeps_them_and_leaves_their_refresh_token_expiry_empty()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var migrator = _context.GetService<IMigrator>();
        await migrator.MigrateAsync("20250525100932_BasicNodeEntities", ct);
        await _context.Database.ExecuteSqlRawAsync(
            """
            INSERT INTO AspNetUsers (Id, UserName, AccessFailedCount, EmailConfirmed, LockoutEnabled,
                                     PasswordResetRequired, PhoneNumberConfirmed, TwoFactorEnabled)
            VALUES ('user-1', 'existing-user', 0, 0, 0, 0, 0, 0);
            INSERT INTO Devices (Id, ClientType, DeviceType, LastSeen)
            VALUES ('6f1c1c39-2b4f-4c2e-9d0e-3c1f4a6e9b01', 0, 0, '2026-01-01 00:00:00');
            INSERT INTO UserCredentials (Id, AccessToken, RefreshToken, UserId, DeviceId)
            VALUES ('a3c6d5e2-8f4b-4b7a-9c1d-2e5f6a7b8c90', 'existing-access', 'existing-refresh', 'user-1',
                    '6f1c1c39-2b4f-4c2e-9d0e-3c1f4a6e9b01');
            """, ct);

        // Act
        await _context.Database.MigrateAsync(ct);

        // Assert
        var rows = await _context.Database
            .SqlQueryRaw<MigratedCredentialRow>(
                "SELECT RefreshToken, UserId, RefreshTokenExpiresAt FROM UserCredentials")
            .ToListAsync(ct);
        var row = rows.ShouldHaveSingleItem();
        row.RefreshToken.ShouldBe("existing-refresh");
        row.UserId.ShouldBe("user-1");
        row.RefreshTokenExpiresAt.ShouldBeNull();
    }

    [Fact]
    public async Task migrating_a_database_with_devices_keeps_them_with_no_unreliable_mime_types_and_stores_them_afterwards()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        var migrator = _context.GetService<IMigrator>();
        await migrator.MigrateAsync("20261129074229_RefreshTokenExpiry", ct);
        await _context.Database.ExecuteSqlRawAsync(
            """
            INSERT INTO Devices (Id, ClientType, DeviceType, LastSeen)
            VALUES ('6F1C1C39-2B4F-4C2E-9D0E-3C1F4A6E9B01', 0, 0, '2026-01-01 00:00:00');
            """, ct);

        // Act
        await _context.Database.MigrateAsync(ct);

        // Assert
        var device = await _context.Devices.SingleAsync(ct);
        device.UnreliableMimeTypes.ShouldBeEmpty();

        // Act
        device.MarkMimeTypeUnreliable("audio/ogg");
        await _context.SaveChangesAsync(ct);
        _context.ChangeTracker.Clear();

        // Assert
        (await _context.Devices.SingleAsync(ct)).UnreliableMimeTypes.ShouldBe(["audio/ogg"]);
    }

    private sealed class MigratedCredentialRow
    {
        public string RefreshToken { get; init; } = string.Empty;
        public string UserId { get; init; } = string.Empty;
        public string? RefreshTokenExpiresAt { get; init; }
    }
}
