using Microsoft.AspNetCore.Http;
using MixServer.Application.Users.Extensions;
using MixServer.Domain.Exceptions;
using Moq;

namespace MixServer.UnitTests.Users;

public sealed class HttpContextExtensionsTests
{
    [Fact]
    public void a_request_with_a_host_returns_the_host_and_port()
    {
        // Arrange
        var context = new DefaultHttpContext();
        context.Request.Host = new HostString("mix.example.com", 5225);
        var accessor = Accessor(context);

        // Act
        var authority = accessor.GetRequestAuthority();

        // Assert
        authority.ShouldBe("mix.example.com:5225");
    }

    [Fact]
    public void a_request_without_a_host_throws_unauthorized()
    {
        // Arrange
        var accessor = Accessor(new DefaultHttpContext());

        // Act
        var act = () => accessor.GetRequestAuthority();

        // Assert
        act.ShouldThrow<UnauthorizedRequestException>();
    }

    [Fact]
    public void no_http_context_throws_unauthorized()
    {
        // Arrange
        var accessor = Accessor(null);

        // Act
        var act = () => accessor.GetRequestAuthority();

        // Assert
        act.ShouldThrow<UnauthorizedRequestException>();
    }

    private static IHttpContextAccessor Accessor(HttpContext? context)
    {
        var accessor = new Mock<IHttpContextAccessor>();
        accessor.SetupGet(a => a.HttpContext).Returns(context);
        return accessor.Object;
    }
}
