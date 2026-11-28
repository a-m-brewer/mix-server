using System.Collections.Concurrent;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using MixServer.SignalR;

namespace MixServer.IntegrationTests;

/// <summary>
/// A device of the initial user with a real SignalR connection to the in-process hub, connected the way the Angular
/// client connects (WebSockets, access token in the query string). Every event in <see cref="ISignalRCallbackClient"/>
/// is recorded in its own queue, which tests await with a timeout instead of sleeping.
/// </summary>
public sealed class SignalRDevice : IAsyncDisposable
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(15);

    // Sent by tests straight to one connection through the hub context; not part of ISignalRCallbackClient.
    private const string BarrierMethod = "IntegrationTestBarrier";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly MixServerFactory _factory;
    private readonly ConcurrentDictionary<string, Channel<JsonElement>> _events = new();
    private readonly Channel<Guid> _barriers = Channel.CreateUnbounded<Guid>();

    private SignalRDevice(MixServerFactory factory, DeviceClient device, HubConnection connection)
    {
        _factory = factory;
        Device = device;
        Connection = connection;

        foreach (var method in typeof(ISignalRCallbackClient).GetMethods())
        {
            var queue = _events.GetOrAdd(method.Name, _ => Channel.CreateUnbounded<JsonElement>());
            var parameterTypes = method.GetParameters().Select(_ => typeof(JsonElement)).ToArray();
            Connection.On(method.Name, parameterTypes, args =>
            {
                queue.Writer.TryWrite(args.Length == 0 ? default : (JsonElement)args[0]!);
                return Task.CompletedTask;
            });
        }

        Connection.On<Guid>(BarrierMethod, token => _barriers.Writer.TryWrite(token));
    }

    public DeviceClient Device { get; }
    public HubConnection Connection { get; }
    public Guid DeviceId => Device.DeviceId;
    public HttpClient Http => Device.Http;

    /// <summary>Logs in as a new device of the initial user and connects it to the hub.</summary>
    public static async Task<SignalRDevice> ConnectAsync(MixServerFactory factory, CancellationToken ct)
    {
        var device = await factory.CreateDeviceClientAsync(ct);
        var connection = BuildConnection(factory, device.Http.DefaultRequestHeaders.Authorization!.Parameter);
        var signalRDevice = new SignalRDevice(factory, device, connection);

        try
        {
            await connection.StartAsync(ct);

            // The server sends the handshake before OnConnectedAsync registers the connection with the user manager,
            // but runs hub methods only after it, so a completed invocation means this device now receives events.
            await connection.InvokeAsync("Log", new { level = nameof(LogLevel.Debug), message = "connected" }, ct);
        }
        catch
        {
            await signalRDevice.DisposeAsync();
            throw;
        }

        return signalRDevice;
    }

    /// <summary>A hub connection like the Angular client's; a null token connects anonymously.</summary>
    public static HubConnection BuildConnection(MixServerFactory factory, string? accessToken)
    {
        var server = factory.Server;

        return new HubConnectionBuilder()
            .WithUrl(new Uri(server.BaseAddress, "callbacks"), options =>
            {
                options.Transports = HttpTransportType.WebSockets;
                // Negotiate sends the token as a bearer header; the browser WebSocket sends it as ?access_token=.
                options.AccessTokenProvider = () => Task.FromResult(accessToken);
                options.HttpMessageHandlerFactory = _ => server.CreateHandler();
                options.WebSocketFactory = async (context, cancellationToken) =>
                {
                    var uri = accessToken is null
                        ? context.Uri
                        : new UriBuilder(context.Uri) { Query = $"{context.Uri.Query.TrimStart('?')}&access_token={Uri.EscapeDataString(accessToken)}" }.Uri;

                    return await server.CreateWebSocketClient().ConnectAsync(uri, cancellationToken);
                };
            })
            .Build();
    }

    /// <summary>Returns the next <paramref name="eventName"/> event, whatever it contains.</summary>
    public async Task<T> NextAsync<T>(string eventName, CancellationToken ct) =>
        (await ReadAsync(eventName, ct)).Deserialize<T>(JsonOptions)!;

    /// <summary>Waits for the next <paramref name="eventName"/> event and ignores its payload (e.g. PauseRequested).</summary>
    public async Task NextAsync(string eventName, CancellationToken ct) => await ReadAsync(eventName, ct);

    /// <summary>Skips <paramref name="eventName"/> events until one matches, e.g. the device state of one device.</summary>
    public async Task<T> WaitForAsync<T>(string eventName, Func<T, bool> predicate, CancellationToken ct)
    {
        while (true)
        {
            var next = await NextAsync<T>(eventName, ct);
            if (predicate(next))
            {
                return next;
            }
        }
    }

    /// <summary>
    /// Asserts that no (unread) <paramref name="eventName"/> event has arrived. Deterministic, not a sleep: a barrier
    /// message is sent to this connection after whatever the test triggered has been sent (the triggering HTTP call
    /// has returned), and one connection's messages are dispatched in order, so once the barrier arrives any earlier
    /// event would already be queued.
    /// </summary>
    public async Task AssertNoEventAsync(string eventName, CancellationToken ct)
    {
        await BarrierAsync(ct);

        Queue(eventName).Reader.TryPeek(out _).ShouldBeFalse($"device {DeviceId} received an unexpected {eventName}");
    }

    /// <summary>Discards every event received so far (e.g. the device state updates from connecting).</summary>
    public async Task DrainAsync(CancellationToken ct)
    {
        await BarrierAsync(ct);

        foreach (var queue in _events.Values)
        {
            while (queue.Reader.TryRead(out _))
            {
            }
        }
    }

    private async Task<JsonElement> ReadAsync(string eventName, CancellationToken ct)
    {
        using var timeout = StartTimeout(ct);
        try
        {
            return await Queue(eventName).Reader.ReadAsync(timeout.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw TimedOut(eventName);
        }
    }

    private async Task BarrierAsync(CancellationToken ct)
    {
        var token = Guid.NewGuid();
        var hub = _factory.Services.GetRequiredService<IHubContext<SignalRCallbackHub>>();
        await hub.Clients.Client(Connection.ConnectionId!).SendAsync(BarrierMethod, token, ct);

        using var timeout = StartTimeout(ct);
        try
        {
            while (await _barriers.Reader.ReadAsync(timeout.Token) != token)
            {
            }
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw TimedOut(BarrierMethod);
        }
    }

    private Channel<JsonElement> Queue(string eventName) =>
        _events.TryGetValue(eventName, out var queue)
            ? queue
            : throw new ArgumentException($"{eventName} is not an {nameof(ISignalRCallbackClient)} event", nameof(eventName));

    private static CancellationTokenSource StartTimeout(CancellationToken ct)
    {
        var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(Timeout);
        return timeout;
    }

    private TimeoutException TimedOut(string eventName) =>
        new($"Device {DeviceId} timed out after {Timeout.TotalSeconds}s waiting for {eventName}");

    public async ValueTask DisposeAsync()
    {
        await Connection.DisposeAsync();
        Device.Http.Dispose();
    }
}
