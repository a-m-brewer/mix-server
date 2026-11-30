using System.Collections.Concurrent;
using System.ComponentModel.DataAnnotations.Schema;
using MixServer.Domain.FileExplorer.Models;
using MixServer.Domain.Users.Enums;
using MixServer.Domain.Users.Models;

namespace MixServer.Domain.Users.Entities;

public interface IDevice : IDeviceInfo, IDeviceState
{
    Guid Id { get; }
    DateTime LastSeen { get; }
}

public class Device : IDevice
{
    public Guid Id { get; set; }
    public DateTime LastSeen { get; set; }

    public List<UserCredential> UserCredentials { get; set; } = [];

    /// <summary>
    /// Mime types this device's browser plays directly but reads wrongly (a duration far from the file's real one, so
    /// seeking lands in the wrong place). They count as unsupported whatever the browser claims, and the flag outlives
    /// the in-memory capabilities, which the client sends again on every connect.
    /// </summary>
    public List<string> UnreliableMimeTypes { get; set; } = [];

    [NotMapped]
    public Guid DeviceId => Id;

    [NotMapped]
    public string LastInteractedWith { get; private set; } = string.Empty;

    [NotMapped]
    public bool InteractedWith { get; private set; }

    [NotMapped]
    public bool Online { get; set; }

    [NotMapped]
    public ConcurrentDictionary<string, bool> Capabilities { get; private set; } = new();

    public bool CanPlay(IFileExplorerFileNode? sessionFile)
    {
        if (sessionFile is null)
        {
            return false;
        }

        return Capabilities.TryGetValue(sessionFile.Metadata.MimeType, out var supported) && supported;
    }

    /// <summary>Returns false when the mime type was already marked.</summary>
    public bool MarkMimeTypeUnreliable(string mimeType)
    {
        if (UnreliableMimeTypes.Contains(mimeType))
        {
            return false;
        }

        // Assigned rather than added to, so EF notices the change to the collection.
        UnreliableMimeTypes = [.. UnreliableMimeTypes, mimeType];
        return true;
    }

    public void Populate(IDeviceState state)
    {
        Online = state.Online;
        LastInteractedWith = state.LastInteractedWith;
        InteractedWith = state.InteractedWith;
        Capabilities = state.Capabilities;
    }

    #region DeviceInfo

    public ClientType ClientType { get; set; }
    public DeviceType DeviceType { get; set; }
    public string? BrowserName { get; set; }
    public string? Model { get; set; }
    public string? Brand { get; set; }
    public string? OsName { get; set; }
    public string? OsVersion { get; set; }

    #endregion

    public void UpdateDeviceInfo(IDeviceInfo deviceInfo)
    {
        ClientType = deviceInfo.ClientType;
        DeviceType = deviceInfo.DeviceType;
        BrowserName = deviceInfo.BrowserName;
        Model = deviceInfo.Model;
        Brand = deviceInfo.Brand;
        OsName = deviceInfo.OsName;
        OsVersion = deviceInfo.OsVersion;
    }
}
