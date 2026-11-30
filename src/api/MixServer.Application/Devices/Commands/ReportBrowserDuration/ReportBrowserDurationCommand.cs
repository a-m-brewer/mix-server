using MixServer.Application.FileExplorer.Dtos;

namespace MixServer.Application.Devices.Commands.ReportBrowserDuration;

public class ReportBrowserDurationCommand
{
    public required NodePathRequestDto NodePath { get; init; }

    /// <summary>How long the browser says the file is, in seconds.</summary>
    public required double Duration { get; init; }
}
