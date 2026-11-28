using System.Reflection;
using System.Text.RegularExpressions;

namespace MixServer.UnitTests.Architecture;

// Compiled into both test projects (MixServer.IntegrationTests links this file), so each checks its own tests.
public partial class TestNamingTests
{
    [Fact]
    public void test_names_are_lower_snake_case_sentences()
    {
        // Arrange
        var tests = typeof(TestNamingTests).Assembly.GetTypes()
            .SelectMany(t => t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly))
            .Where(m => m.GetCustomAttributes<FactAttribute>(inherit: true).Any())
            .ToList();
        tests.ShouldNotBeEmpty();

        // Act
        var badNames = tests
            .Where(m => !SnakeCase().IsMatch(m.Name))
            .Select(m => $"{m.DeclaringType!.Name}.{m.Name}")
            .ToList();

        // Assert
        badNames.ShouldBeEmpty("test names are snake_case sentences, e.g. removing_the_current_item_returns_400");
    }

    [GeneratedRegex("^[a-z][a-z0-9]*(_[a-z0-9]+)*$")]
    private static partial Regex SnakeCase();
}
