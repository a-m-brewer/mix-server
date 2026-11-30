namespace MixServer.Application.Devices.Commands.ReportBrowserDuration;

public class ReportBrowserDurationResponse
{
    /// <summary>True only for the report that made the device's browser stop being trusted with the file's mime type.</summary>
    public required bool NewlyUnreliable { get; init; }
}
