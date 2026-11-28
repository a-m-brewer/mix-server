using Microsoft.Extensions.Logging;
using MixServer.Domain.Tracklists.Builders;
using MixServer.Domain.Tracklists.Dtos.Import;
using MixServer.Domain.Tracklists.Enums;
using MixServer.Domain.Tracklists.Factories;
using MixServer.Domain.Tracklists.Models;

namespace MixServer.Domain.Tracklists.Services;

public interface ITracklistTagService
{
    void SaveTags(string absoluteFilePath, ImportTracklistDto tracklist);
    ImportTracklistDto GetTracklist(IReadOnlyTagBuilder tagBuilder);
}

public class TracklistTagService(
    ITagBuilderFactory factory,
    ILogger<TracklistTagService> logger) : ITracklistTagService
{
    private const string IdPrefix = "ms-ch-";
    
    public void SaveTags(string absoluteFilePath, ImportTracklistDto tracklist)
    {
        using var tagBuilder = factory.Create(absoluteFilePath);
        
        // TODO: actually compare tags
        tagBuilder.ClearChapters(c => c.Id.StartsWith(IdPrefix));

        foreach (var cue in tracklist.Cues)
        {
            if (cue.Tracks.Count == 0)
            {
                logger.LogWarning("Skipping cue: {Cue} with no tracks", cue.Cue);
                continue;
            }

            var primaryTrack = cue.Tracks.First();
            var additionalTracks = cue.Tracks.Skip(1).ToList();

            var occurrences = new Dictionary<string, int>();
            var customTags = (from track in cue.Tracks
                let description = PlayersDescription(track.Name, track.Artist, occurrences)
                let lines =
                    (from player in track.Players
                        let urls = string.Join(",", player.Urls.Select(EncodeUrl))
                        where urls.Length > 0
                        select $"{player.Type};{urls}").ToArray()
                where lines.Length > 0
                select new CustomTag(description, lines)).ToList();

            tagBuilder.AddChapter(
                $"{IdPrefix}{cue.Cue}",
                primaryTrack.Name,
                additionalTracks.Select(t => t.Name).ToArray(),
                cue.Tracks.Select(t => t.Artist).ToArray(),
                customTags);
        }

        tagBuilder.Save();
    }
    
    public ImportTracklistDto GetTracklist(IReadOnlyTagBuilder tagBuilder)
    {
        var cues = new List<ImportCueDto>();

        foreach (var chapter in tagBuilder.Chapters.Where(c => c.Id.StartsWith(IdPrefix)))
        {
            if (!TimeSpan.TryParse(chapter.Id.Replace(IdPrefix, ""), out var startTime))
            {
                logger.LogWarning("Skipping chapter with no timestamp: {Id}", chapter.Id);
                continue;
            }

            var titles = new List<string> { chapter.Title };
            titles.AddRange(chapter.SubTitles);
            var artists = chapter.Artists;
            
            var cue = new ImportCueDto
            {
                Cue = startTime,
                Tracks = []
            };
            var occurrences = new Dictionary<string, int>();
            
            for (var i = 0; i < titles.Count; i++)
            {
                var title = titles[i];
                
                if (string.IsNullOrWhiteSpace(title))
                {
                    continue;
                }

                var artist = i < artists.Length ? artists[i] : "Unknown Artist";
                
                var track = new ImportTrackDto
                {
                    Name = title,
                    Artist = artist,
                    Players = ReadPlayers(chapter.CustomTags, PlayersDescription(title, artist, occurrences))
                };
                
                cue.Tracks.Add(track);
            }
            
            cues.Add(cue);
        }
        
        return new ImportTracklistDto
        {
            Cues = cues
        };
    }

    // Matched by exact equality rather than parsed, so a ";" in a name or artist cannot break it. The first track
    // with a description in a cue keeps the original format; later duplicates get ";{n}" (n = 2, 3, ...) so each
    // keeps its own players. That ends in a digit, so it never equals a first occurrence's ";Players".
    private static string PlayersDescription(string trackName, string artist, Dictionary<string, int> occurrences)
    {
        var description = $"{Chapter.SanitiseTitle(trackName)};{artist};Players";
        var occurrence = occurrences[description] = occurrences.GetValueOrDefault(description) + 1;
        return occurrence == 1 ? description : $"{description};{occurrence}";
    }

    // URLs are joined with ",", so a "," inside a URL is stored as "%2C". Only "," is encoded (not "%"), so URLs
    // written before this encoding read exactly as before unless they contained a literal "%2C".
    private static string EncodeUrl(string url) => url.Replace(",", "%2C");

    private static string DecodeUrl(string url) => url.Replace("%2C", ",");

    private List<ImportPlayerDto> ReadPlayers(IEnumerable<CustomTag> customTags, string description)
    {
        var players = new List<ImportPlayerDto>();
        foreach (var tagValue in customTags.Where(t => t.description == description).SelectMany(t => t.values))
        {
            // Only the first ";" separates the player type, so a ";" inside a URL survives.
            var separatorIndex = tagValue.IndexOf(';');
            if (separatorIndex < 0)
            {
                logger.LogWarning("Skipping custom player tag with unexpected value format (no separator): {Value}", tagValue);
                continue;
            }

            var playerType = tagValue[..separatorIndex];

            if (!Enum.TryParse<TracklistPlayerType>(playerType, true, out var playerTypeEnum))
            {
                logger.LogWarning("Skipping custom player tag with unexpected player type: {PlayerType}", playerType);
                continue;
            }

            players.Add(new ImportPlayerDto
            {
                Type = playerTypeEnum,
                Urls = tagValue[(separatorIndex + 1)..].Split(",").Select(DecodeUrl).ToList()
            });
        }

        return players;
    }
}