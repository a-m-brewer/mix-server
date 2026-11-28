namespace MixServer.Domain.Sessions.Requests;

public interface IUpdateSessionRequest
{
    TimeSpan CurrentTime { get; }
}
