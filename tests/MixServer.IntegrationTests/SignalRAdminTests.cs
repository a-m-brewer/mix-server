using System.Net.Http.Json;
using Microsoft.AspNetCore.SignalR.Client;
using MixServer.SignalR;

namespace MixServer.IntegrationTests;

/// <summary>Device and user administration events, which reach every device of the user (or of each admin).</summary>
public sealed class SignalRAdminTests : IAsyncDisposable
{
    private readonly MixServerFactory _factory = new();

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task deleting_device_b_from_a_tells_both_devices()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);

        // Act
        (await deviceA.Http.DeleteAsync($"api/device/{deviceB.DeviceId}", ct)).EnsureSuccessStatusCode();

        // Assert
        foreach (var device in new[] { deviceA, deviceB })
        {
            (await device.NextAsync<DeviceDeletedEvent>(nameof(ISignalRCallbackClient.DeviceDeleted), ct))
                .DeviceId.ShouldBe(deviceB.DeviceId);
        }
    }

    [Fact]
    public async Task deleting_device_b_closes_its_connection_and_a_keeps_receiving_events()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceC = await SignalRDevice.ConnectAsync(_factory, ct);
        var bClosed = new TaskCompletionSource();
        deviceB.Connection.Closed += _ =>
        {
            bClosed.TrySetResult();
            return Task.CompletedTask;
        };

        // Act
        (await deviceA.Http.DeleteAsync($"api/device/{deviceB.DeviceId}", ct)).EnsureSuccessStatusCode();

        // Assert
        await bClosed.Task.WaitAsync(SignalRDevice.Timeout, ct);
        deviceB.Connection.State.ShouldBe(HubConnectionState.Disconnected);
        deviceA.Connection.State.ShouldBe(HubConnectionState.Connected);
        (await deviceA.Http.DeleteAsync($"api/device/{deviceC.DeviceId}", ct)).EnsureSuccessStatusCode();
        await deviceA.WaitForAsync<DeviceDeletedEvent>(nameof(ISignalRCallbackClient.DeviceDeleted),
            e => e.DeviceId == deviceC.DeviceId, ct);
    }

    [Fact]
    public async Task adding_updating_and_deleting_a_user_from_a_tells_both_devices_of_the_owner()
    {
        // Arrange
        var ct = TestContext.Current.CancellationToken;
        await using var deviceA = await SignalRDevice.ConnectAsync(_factory, ct);
        await using var deviceB = await SignalRDevice.ConnectAsync(_factory, ct);
        var devices = new[] { deviceA, deviceB };

        // Act
        await deviceA.Device.PostAsync("api/user", new { username = "second-user", roles = Array.Empty<string>() }, ct);
        var added = await Task.WhenAll(devices.Select(d => d.NextAsync<UserEvent>(nameof(ISignalRCallbackClient.UserAdded), ct)));
        var userId = added[0].UserId;
        (await deviceA.Http.PutAsJsonAsync($"api/user/{userId}", new { roles = new[] { "Administrator" } }, ct))
            .EnsureSuccessStatusCode();
        var updated = await Task.WhenAll(devices.Select(d => d.NextAsync<UserEvent>(nameof(ISignalRCallbackClient.UserUpdated), ct)));
        (await deviceA.Http.DeleteAsync($"api/user/{userId}", ct)).EnsureSuccessStatusCode();
        var deleted = await Task.WhenAll(devices.Select(d => d.NextAsync<UserDeletedEvent>(nameof(ISignalRCallbackClient.UserDeleted), ct)));

        // Assert
        added.ShouldAllBe(u => u.Username == "second-user" && u.UserId == userId && u.Roles.Count == 0);
        updated.ShouldAllBe(u => u.UserId == userId && u.Roles.SequenceEqual(new[] { "Administrator" }));
        deleted.ShouldAllBe(u => u.UserId == userId);
        // The initial user is both Owner and Administrator, and each event is still delivered once per device.
        foreach (var device in devices)
        {
            await device.AssertNoEventAsync(nameof(ISignalRCallbackClient.UserAdded), ct);
            await device.AssertNoEventAsync(nameof(ISignalRCallbackClient.UserUpdated), ct);
            await device.AssertNoEventAsync(nameof(ISignalRCallbackClient.UserDeleted), ct);
        }
    }
}
