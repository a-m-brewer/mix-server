using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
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
}
