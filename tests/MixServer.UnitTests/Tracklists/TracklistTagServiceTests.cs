using System.Security.Cryptography;
using Microsoft.Extensions.Logging.Abstractions;
using MixServer.Domain.Tracklists.Dtos.Import;
using MixServer.Domain.Tracklists.Enums;
using MixServer.Domain.Tracklists.Models;
using MixServer.Domain.Tracklists.Services;
using MixServer.Infrastructure.Tracklist.Factories;
using MixServer.UnitTests.Fixtures;

namespace MixServer.UnitTests.Tracklists;

// Every test works on a temp copy of a committed fixture (see TempFixture); nothing here may touch real media.
public sealed class TracklistTagServiceTests
{
    private const string Plain = "plain.mp3";
    private const string Tagged = "tagged.mp3";

    private readonly TagLibSharpTagBuilderFactory _factory = new(NullLoggerFactory.Instance);
    private readonly TracklistTagService _service;

    public TracklistTagServiceTests()
    {
        _service = new TracklistTagService(_factory, NullLogger<TracklistTagService>.Instance);
    }

    [Fact]
    public void save_tags_then_get_tracklist_round_trips_cues_tracks_artists_and_players()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        var tracklist = Tracklist(
            Cue(TimeSpan.FromSeconds(90),
                Track("First Track", "First Artist",
                    Player(TracklistPlayerType.Beatport, "https://www.beatport.com/track/first/1", "https://www.beatport.com/track/first/2"),
                    Player(TracklistPlayerType.Spotify, "https://open.spotify.com/track/aaa", "https://open.spotify.com/track/bbb")),
                Track("Second Track", "Second Artist",
                    Player(TracklistPlayerType.Youtube, "https://www.youtube.com/watch?v=ccc"),
                    Player(TracklistPlayerType.Soundcloud, "https://soundcloud.com/x/ddd", "https://soundcloud.com/x/eee"))),
            Cue(new TimeSpan(1, 2, 3),
                Track("Solo Track", "Solo Artist")));

        // Act
        _service.SaveTags(fixture.Path, tracklist);
        var result = ReadTracklist(fixture.Path);

        // Assert
        result.Cues.Select(c => c.Cue).ShouldBe([TimeSpan.FromSeconds(90), new TimeSpan(1, 2, 3)]);

        var first = result.Cues[0].Tracks;
        first.Select(t => (t.Name, t.Artist)).ShouldBe([("First Track", "First Artist"), ("Second Track", "Second Artist")]);
        Players(first[0]).ShouldBe([
            (TracklistPlayerType.Beatport, "https://www.beatport.com/track/first/1,https://www.beatport.com/track/first/2"),
            (TracklistPlayerType.Spotify, "https://open.spotify.com/track/aaa,https://open.spotify.com/track/bbb")
        ]);
        Players(first[1]).ShouldBe([
            (TracklistPlayerType.Youtube, "https://www.youtube.com/watch?v=ccc"),
            (TracklistPlayerType.Soundcloud, "https://soundcloud.com/x/ddd,https://soundcloud.com/x/eee")
        ]);

        var solo = result.Cues[1].Tracks.ShouldHaveSingleItem();
        solo.Name.ShouldBe("Solo Track");
        solo.Artist.ShouldBe("Solo Artist");
        solo.Players.ShouldBeEmpty();
    }

    [Fact]
    public void save_tags_on_a_file_without_any_tags_creates_the_chapters()
    {
        // Arrange
        using var fixture = new TempFixture(Plain);
        using (var before = TagLib.File.Create(fixture.Path))
        {
            before.TagTypesOnDisk.ShouldBe(TagLib.TagTypes.None);
        }

        // Act
        _service.SaveTags(fixture.Path, Tracklist(Cue(TimeSpan.FromSeconds(10), Track("Track", "Artist"))));

        // Assert
        var cue = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem();
        cue.Cue.ShouldBe(TimeSpan.FromSeconds(10));
        var track = cue.Tracks.ShouldHaveSingleItem();
        track.Name.ShouldBe("Track");
        track.Artist.ShouldBe("Artist");
    }

    [Fact]
    public void save_tags_twice_replaces_the_previous_tracklist_instead_of_duplicating()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        _service.SaveTags(fixture.Path, Tracklist(
            Cue(TimeSpan.FromSeconds(10), Track("Old One", "Old Artist")),
            Cue(TimeSpan.FromSeconds(20), Track("Old Two", "Old Artist")),
            Cue(TimeSpan.FromSeconds(30), Track("Old Three", "Old Artist"))));

        // Act
        _service.SaveTags(fixture.Path, Tracklist(
            Cue(TimeSpan.FromSeconds(10), Track("New One", "New Artist")),
            Cue(TimeSpan.FromSeconds(45), Track("New Two", "New Artist"))));

        // Assert
        var result = ReadTracklist(fixture.Path);
        result.Cues.Select(c => (c.Cue, c.Tracks.Single().Name)).ShouldBe([
            (TimeSpan.FromSeconds(10), "New One"),
            (TimeSpan.FromSeconds(45), "New Two")
        ]);
        using var reader = _factory.CreateReadOnly(fixture.Path);
        reader.Chapters.Count.ShouldBe(2);
    }

    [Fact]
    public void save_tags_with_an_empty_tracklist_removes_previously_saved_chapters()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        _service.SaveTags(fixture.Path, Tracklist(Cue(TimeSpan.FromSeconds(10), Track("Track", "Artist"))));

        // Act
        _service.SaveTags(fixture.Path, Tracklist());

        // Assert
        ReadTracklist(fixture.Path).Cues.ShouldBeEmpty();
        using var reader = _factory.CreateReadOnly(fixture.Path);
        reader.Chapters.ShouldBeEmpty();
    }

    [Fact]
    public void save_tags_keeps_chapters_that_mix_server_did_not_write()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        using (var builder = _factory.Create(fixture.Path))
        {
            builder.AddChapter("foreign-chapter", "Foreign Title", [], ["Foreign Artist"], []);
            builder.Save();
        }

        // Act
        _service.SaveTags(fixture.Path, Tracklist(Cue(TimeSpan.FromSeconds(10), Track("Track", "Artist"))));

        // Assert
        using var reader = _factory.CreateReadOnly(fixture.Path);
        var foreign = reader.Chapters.Where(c => c.Id == "foreign-chapter").ShouldHaveSingleItem();
        foreign.Title.ShouldBe("Foreign Title");
        foreign.Artists.ShouldBe(["Foreign Artist"]);
        reader.Chapters.Count.ShouldBe(2);

        var cue = _service.GetTracklist(reader).Cues.ShouldHaveSingleItem();
        cue.Tracks.Single().Name.ShouldBe("Track");
    }

    [Fact]
    public void save_tags_keeps_existing_title_and_artist_and_audio_properties()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        TimeSpan durationBefore;
        int bitrateBefore;
        byte[] audioBefore;
        using (var before = TagLib.File.Create(fixture.Path))
        {
            before.Tag.Title.ShouldBe("Fixture Title");
            before.Tag.FirstPerformer.ShouldBe("Fixture Artist");
            durationBefore = before.Properties.Duration;
            bitrateBefore = before.Properties.AudioBitrate;
            audioBefore = AudioBytes(fixture.Path, before);
        }

        // Act
        _service.SaveTags(fixture.Path, Tracklist(Cue(TimeSpan.FromSeconds(10), Track("Track", "Artist"))));

        // Assert
        using var after = TagLib.File.Create(fixture.Path);
        after.Tag.Title.ShouldBe("Fixture Title");
        after.Tag.FirstPerformer.ShouldBe("Fixture Artist");
        after.Properties.Duration.ShouldBe(durationBefore);
        after.Properties.AudioBitrate.ShouldBe(bitrateBefore);
        AudioBytes(fixture.Path, after).ShouldBe(audioBefore);
    }

    [Fact]
    public void save_tags_skips_a_cue_with_no_tracks()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        var tracklist = Tracklist(
            Cue(TimeSpan.FromSeconds(10)),
            Cue(TimeSpan.FromSeconds(20), Track("Track", "Artist")));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var cue = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem();
        cue.Cue.ShouldBe(TimeSpan.FromSeconds(20));
        using var reader = _factory.CreateReadOnly(fixture.Path);
        reader.Chapters.Count.ShouldBe(1);
    }

    // Documents current behaviour: AddChapter replaces "/" with "-" in chapter titles and subtitles.
    [Fact]
    public void a_slash_in_a_track_name_is_stored_as_a_dash()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("Primary A/B", "Artist One"),
            Track("Secondary C/D", "Artist Two")));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("Primary A-B", "Artist One"), ("Secondary C-D", "Artist Two")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void a_track_name_without_a_slash_keeps_its_players(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("Track A", "Artist", Player(TracklistPlayerType.Beatport, "https://example.com/a", "https://example.com/b"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var track = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        track.Name.ShouldBe("Track A");
        Players(track).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a,https://example.com/b")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void a_track_name_with_a_slash_keeps_its_players(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("Track A/B", "Artist", Player(TracklistPlayerType.Beatport, "https://example.com/a", "https://example.com/b"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var track = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        track.Name.ShouldBe("Track A-B");
        Players(track).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a,https://example.com/b")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void a_secondary_track_name_with_a_slash_keeps_its_players(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("Intro", "First Artist", Player(TracklistPlayerType.Spotify, "https://example.com/intro")),
            Track("Track A/B", "Second Artist", Player(TracklistPlayerType.Youtube, "https://example.com/a", "https://example.com/b"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("Intro", "First Artist"), ("Track A-B", "Second Artist")]);
        Players(tracks[0]).ShouldBe([(TracklistPlayerType.Spotify, "https://example.com/intro")]);
        Players(tracks[1]).ShouldBe([(TracklistPlayerType.Youtube, "https://example.com/a,https://example.com/b")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void artists_without_a_slash_round_trip(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("One", "First"),
            Track("Two", "Second"),
            Track("Three", "Third")));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("One", "First"), ("Two", "Second"), ("Three", "Third")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void an_artist_with_a_slash_round_trips(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("One", "AC/DC"),
            Track("Two", "Second")));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("One", "AC/DC"), ("Two", "Second")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void an_artist_with_a_slash_in_the_second_track_round_trips(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("One", "First"),
            Track("Two", "AC/DC"),
            Track("Three", "Third")));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("One", "First"), ("Two", "AC/DC"), ("Three", "Third")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void an_artist_with_a_slash_keeps_its_players(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("One", "AC/DC", Player(TracklistPlayerType.Beatport, "https://example.com/a"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var track = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        track.Artist.ShouldBe("AC/DC");
        Players(track).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void a_track_name_with_a_semicolon_keeps_its_players(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("Intro", "First Artist", Player(TracklistPlayerType.Spotify, "https://example.com/intro")),
            Track("Track A;B", "Second Artist", Player(TracklistPlayerType.Beatport, "https://example.com/a"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("Intro", "First Artist"), ("Track A;B", "Second Artist")]);
        Players(tracks[0]).ShouldBe([(TracklistPlayerType.Spotify, "https://example.com/intro")]);
        Players(tracks[1]).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void an_artist_with_a_semicolon_keeps_its_players(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("One", "Artist A; Artist B", Player(TracklistPlayerType.Beatport, "https://example.com/a"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var track = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        track.Artist.ShouldBe("Artist A; Artist B");
        Players(track).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void a_player_url_with_a_semicolon_round_trips(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("One", "Artist", Player(TracklistPlayerType.Youtube, "https://example.com/watch?v=a;t=10", "https://example.com/b"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var track = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        SeparateUrls(track).ShouldBe([(TracklistPlayerType.Youtube, "https://example.com/watch?v=a;t=10 | https://example.com/b")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void a_player_url_with_a_comma_round_trips_as_one_url(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("One", "Artist", Player(TracklistPlayerType.Beatport, "https://example.com/a?ids=1,2", "https://example.com/b"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var track = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        SeparateUrls(track).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a?ids=1,2 | https://example.com/b")]);
    }

    [Fact]
    public void get_tracklist_reads_comma_joined_urls_written_by_the_old_code_as_separate_urls()
    {
        // Arrange: the old code joined URLs with a literal ",".
        using var fixture = new TempFixture(Tagged);
        using (var builder = _factory.Create(fixture.Path))
        {
            builder.AddChapter("ms-ch-00:00:10", "Track", [], ["Artist"], [
                new CustomTag("Track;Artist;Players", ["Beatport;https://example.com/a,https://example.com/b?q=%20x%25"])
            ]);
            builder.Save();
        }

        // Act
        var result = ReadTracklist(fixture.Path);

        // Assert
        var track = result.Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        SeparateUrls(track).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a | https://example.com/b?q=%20x%25")]);
    }

    // Documents the one known ambiguity: "%2C" is how a "," inside a URL is now stored, so an old URL that
    // contained a literal "%2C" reads back with "," instead (an equivalent URL in practice).
    [Fact]
    public void get_tracklist_reads_a_literal_percent_2c_written_by_the_old_code_as_a_comma()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        using (var builder = _factory.Create(fixture.Path))
        {
            builder.AddChapter("ms-ch-00:00:10", "Track", [], ["Artist"], [
                new CustomTag("Track;Artist;Players", ["Beatport;https://example.com/a%2Cb,https://example.com/c"])
            ]);
            builder.Save();
        }

        // Act
        var result = ReadTracklist(fixture.Path);

        // Assert
        var track = result.Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        SeparateUrls(track).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a,b | https://example.com/c")]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void two_tracks_with_the_same_name_and_artist_in_one_cue_keep_their_own_players(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("Same", "Artist", Player(TracklistPlayerType.Beatport, "https://example.com/first")),
            Track("Same", "Artist", Player(TracklistPlayerType.Spotify, "https://example.com/second"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("Same", "Artist"), ("Same", "Artist")]);
        Players(tracks[0]).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/first")]);
        Players(tracks[1]).ShouldBe([(TracklistPlayerType.Spotify, "https://example.com/second")]);

        // The first occurrence keeps the format older versions of mix-server read.
        using var reader = _factory.CreateReadOnly(fixture.Path);
        reader.Chapters.ShouldHaveSingleItem().CustomTags.Select(t => t.description)
            .ShouldBe(["Same;Artist;Players", "Same;Artist;Players;2"]);
    }

    [Theory]
    [InlineData(Tagged)]
    [InlineData(Plain)]
    public void a_duplicate_track_without_players_does_not_take_the_players_of_a_later_duplicate(string fixtureName)
    {
        // Arrange
        using var fixture = new TempFixture(fixtureName);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("Same", "Artist"),
            Track("Same", "Artist", Player(TracklistPlayerType.Spotify, "https://example.com/second")),
            Track("Other", "Artist", Player(TracklistPlayerType.Beatport, "https://example.com/other")),
            Track("Same", "Artist", Player(TracklistPlayerType.Youtube, "https://example.com/third"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => t.Name).ShouldBe(["Same", "Same", "Other", "Same"]);
        Players(tracks[0]).ShouldBeEmpty();
        Players(tracks[1]).ShouldBe([(TracklistPlayerType.Spotify, "https://example.com/second")]);
        Players(tracks[2]).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/other")]);
        Players(tracks[3]).ShouldBe([(TracklistPlayerType.Youtube, "https://example.com/third")]);
    }

    // "A/B" is still stored and read back as "A-B", but the two tracks no longer share players.
    [Fact]
    public void tracks_whose_names_only_differ_by_slash_and_dash_keep_their_own_players()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        var tracklist = Tracklist(Cue(TimeSpan.FromSeconds(10),
            Track("A/B", "Artist", Player(TracklistPlayerType.Beatport, "https://example.com/slash")),
            Track("A-B", "Artist", Player(TracklistPlayerType.Spotify, "https://example.com/dash"))));

        // Act
        _service.SaveTags(fixture.Path, tracklist);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => t.Name).ShouldBe(["A-B", "A-B"]);
        Players(tracks[0]).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/slash")]);
        Players(tracks[1]).ShouldBe([(TracklistPlayerType.Spotify, "https://example.com/dash")]);
    }

    [Fact]
    public void get_tracklist_reads_a_single_track_tag_written_by_the_old_code_for_the_first_occurrence_only()
    {
        // Arrange: the old code wrote the same description for every duplicate; here only one had players.
        using var fixture = new TempFixture(Tagged);
        using (var builder = _factory.Create(fixture.Path))
        {
            builder.AddChapter("ms-ch-00:00:10", "Same", ["Same"], ["Artist", "Artist"], [
                new CustomTag("Same;Artist;Players", ["Beatport;https://example.com/a"])
            ]);
            builder.Save();
        }

        // Act
        var result = ReadTracklist(fixture.Path);

        // Assert
        var tracks = result.Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("Same", "Artist"), ("Same", "Artist")]);
        Players(tracks[0]).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a")]);
        Players(tracks[1]).ShouldBeEmpty();
    }

    // The old code gave each duplicate both tracks' players; which player belonged to which track is not
    // recoverable from these files, so all of them now go to the first occurrence.
    [Fact]
    public void get_tracklist_reads_duplicate_track_tags_written_by_the_old_code_for_the_first_occurrence()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        using (var builder = _factory.Create(fixture.Path))
        {
            builder.AddChapter("ms-ch-00:00:10", "Same", ["Same"], ["Artist", "Artist"], [
                new CustomTag("Same;Artist;Players", ["Beatport;https://example.com/a"]),
                new CustomTag("Same;Artist;Players", ["Spotify;https://example.com/b"])
            ]);
            builder.Save();
        }

        // Act
        var result = ReadTracklist(fixture.Path);

        // Assert
        var tracks = result.Cues.ShouldHaveSingleItem().Tracks;
        Players(tracks[0]).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a"), (TracklistPlayerType.Spotify, "https://example.com/b")]);
        Players(tracks[1]).ShouldBeEmpty();
    }

    [Fact]
    public void get_tracklist_reads_player_tags_written_by_the_old_code_unchanged()
    {
        // Arrange: chapter and TXXX frames exactly as the old code wrote them.
        using var fixture = new TempFixture(Tagged);
        using (var builder = _factory.Create(fixture.Path))
        {
            builder.AddChapter("ms-ch-00:00:10", "Track A-B", ["Second Track"], ["First Artist", "Second Artist"], [
                new CustomTag("Track A-B;First Artist;Players", ["Beatport;https://example.com/a,https://example.com/b", "Spotify;https://example.com/s"]),
                new CustomTag("Second Track;Second Artist;Players", ["Youtube;https://example.com/y"])
            ]);
            builder.Save();
        }

        // Act
        var result = ReadTracklist(fixture.Path);

        // Assert
        var tracks = result.Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe([("Track A-B", "First Artist"), ("Second Track", "Second Artist")]);
        SeparateUrls(tracks[0]).ShouldBe([
            (TracklistPlayerType.Beatport, "https://example.com/a | https://example.com/b"),
            (TracklistPlayerType.Spotify, "https://example.com/s")
        ]);
        SeparateUrls(tracks[1]).ShouldBe([(TracklistPlayerType.Youtube, "https://example.com/y")]);
    }

    [Fact]
    public void a_file_with_chapters_written_as_id3v2_3_by_the_old_code_reads_and_re_saves_without_loss()
    {
        // Arrange: frames as the old code wrote them, rendered as ID3v2.3 (TagLib's default version).
        using var fixture = new TempFixture(Tagged);
        using (var file = TagLib.File.Create(fixture.Path))
        {
            var tag = (TagLib.Id3v2.Tag)file.GetTag(TagLib.TagTypes.Id3v2);
            tag.Year = 2001;
            tag.Comment = "Fixture Comment";
            var chapter = new TagLib.Id3v2.ChapterFrame("ms-ch-00:00:10", "Track A-B");
            chapter.SubFrames.Add(new TagLib.Id3v2.TextInformationFrame((TagLib.ByteVector)"TIT3") { Text = ["Second Track"] });
            chapter.SubFrames.Add(new TagLib.Id3v2.TextInformationFrame((TagLib.ByteVector)"TPE1") { Text = ["First Artist", "Second Artist"] });
            chapter.SubFrames.Add(new TagLib.Id3v2.UserTextInformationFrame("Track A-B;First Artist;Players") { Text = ["Beatport;https://example.com/a"] });
            tag.AddFrame(chapter);
            file.Save();
            tag.Version.ShouldBe((byte)3);
        }

        var expectedTracks = new[] { ("Track A-B", "First Artist"), ("Second Track", "Second Artist") };
        var legacy = ReadTracklist(fixture.Path);
        var legacyTracks = legacy.Cues.ShouldHaveSingleItem().Tracks;
        legacyTracks.Select(t => (t.Name, t.Artist)).ShouldBe(expectedTracks);
        Players(legacyTracks[0]).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a")]);

        // Act
        _service.SaveTags(fixture.Path, legacy);

        // Assert
        var tracks = ReadTracklist(fixture.Path).Cues.ShouldHaveSingleItem().Tracks;
        tracks.Select(t => (t.Name, t.Artist)).ShouldBe(expectedTracks);
        Players(tracks[0]).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/a")]);
        Players(tracks[1]).ShouldBeEmpty();

        using var after = TagLib.File.Create(fixture.Path);
        ((TagLib.Id3v2.Tag)after.GetTag(TagLib.TagTypes.Id3v2)).Version.ShouldBe((byte)4);
        after.Tag.Title.ShouldBe("Fixture Title");
        after.Tag.FirstPerformer.ShouldBe("Fixture Artist");
        after.Tag.Year.ShouldBe(2001u);
        after.Tag.Comment.ShouldBe("Fixture Comment");
    }

    [Fact]
    public void get_tracklist_ignores_chapters_whose_id_has_no_valid_timestamp()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        using (var builder = _factory.Create(fixture.Path))
        {
            builder.AddChapter("ms-ch-not-a-time", "Broken", [], ["Artist"], []);
            builder.AddChapter("ms-ch-00:02:00", "Valid", [], ["Artist"], []);
            builder.Save();
        }

        // Act
        var result = ReadTracklist(fixture.Path);

        // Assert
        var cue = result.Cues.ShouldHaveSingleItem();
        cue.Cue.ShouldBe(TimeSpan.FromMinutes(2));
        cue.Tracks.Single().Name.ShouldBe("Valid");
    }

    [Fact]
    public void get_tracklist_ignores_player_tags_with_an_unknown_player_type()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        using (var builder = _factory.Create(fixture.Path))
        {
            builder.AddChapter("ms-ch-00:01:00", "Track", [], ["Artist"], [
                new CustomTag("Track;Artist;Players", ["NotAPlayer;https://example.com/a", "Beatport;https://example.com/b"])
            ]);
            builder.Save();
        }

        // Act
        var result = ReadTracklist(fixture.Path);

        // Assert
        var track = result.Cues.ShouldHaveSingleItem().Tracks.ShouldHaveSingleItem();
        Players(track).ShouldBe([(TracklistPlayerType.Beatport, "https://example.com/b")]);
    }

    [Fact]
    public void save_tags_on_a_temp_copy_never_modifies_the_committed_fixture()
    {
        // Arrange
        using var fixture = new TempFixture(Tagged);
        var sourceHashBefore = Sha256(fixture.SourcePath);
        Sha256(fixture.Path).ShouldBe(sourceHashBefore);

        // Act
        _service.SaveTags(fixture.Path, Tracklist(Cue(TimeSpan.FromSeconds(10), Track("Track", "Artist"))));

        // Assert
        Sha256(fixture.SourcePath).ShouldBe(sourceHashBefore);
        Sha256(fixture.Path).ShouldNotBe(sourceHashBefore);
    }

    private ImportTracklistDto ReadTracklist(string path)
    {
        using var reader = _factory.CreateReadOnly(path);
        return _service.GetTracklist(reader);
    }

    private static (TracklistPlayerType Type, string Urls)[] Players(ImportTrackDto track) =>
        track.Players.Select(p => (p.Type, string.Join(",", p.Urls))).ToArray();

    // Unlike Players, keeps "a,b" (one URL) distinguishable from "a" and "b" (two URLs).
    private static (TracklistPlayerType Type, string Urls)[] SeparateUrls(ImportTrackDto track) =>
        track.Players.Select(p => (p.Type, string.Join(" | ", p.Urls))).ToArray();

    private static byte[] AudioBytes(string path, TagLib.File file)
    {
        var start = file.InvariantStartPosition;
        var length = file.InvariantEndPosition - start;
        length.ShouldBeGreaterThan(0);
        return File.ReadAllBytes(path).AsSpan((int)start, (int)length).ToArray();
    }

    private static string Sha256(string path) => Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(path)));

    private static ImportTracklistDto Tracklist(params ImportCueDto[] cues) => new() { Cues = [.. cues] };

    private static ImportCueDto Cue(TimeSpan cue, params ImportTrackDto[] tracks) => new() { Cue = cue, Tracks = [.. tracks] };

    private static ImportTrackDto Track(string name, string artist, params ImportPlayerDto[] players) =>
        new() { Name = name, Artist = artist, Players = [.. players] };

    private static ImportPlayerDto Player(TracklistPlayerType type, params string[] urls) => new() { Type = type, Urls = [.. urls] };
}
