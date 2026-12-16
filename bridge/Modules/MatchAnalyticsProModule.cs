using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using FM.GamePlugin;
using FM.UI;
using SI.Bindable;
using SI.Core;
using SI.Interop;

namespace FM27StudioBridge
{
    internal sealed class MatchMapsPassNodeRecord
    {
        public string Id = "";
        public long Uid;
        public string RefKey = "";
        public string Name = "";
        public string Position = "";
        public int SquadNumber;
        public double X = 50.0;
        public double Y = 50.0;
        public bool HasLiveCoords;
        public int Passes;
        public int TotalCombinations;
        public double PassMapSize;
        public double CompletionPct;
        public double Rating;
        public bool IsSub;
    }

    internal sealed class MatchMapsPassLinkRecord
    {
        public string From = "";
        public string To = "";
        public string FromName = "";
        public string ToName = "";
        public int Count;
        public double Size;
        public double ColorScale;
    }

    internal sealed class MatchMapsShotLocationRecord
    {
        public string Zone = "";
        public string Label = "";
        public int Count;
        public double Xg;
        public double? X;
        public double? Y;
        public string Outcome = "";
        public int? Minute;
        public string PlayerName = "";
    }

    internal sealed class MatchMapsAssistZonesRecord
    {
        public int InsideBox;
        public int OutsideBoxCentral;
        public int OutsideBoxLeft;
        public int OutsideBoxRight;
        public int OwnHalf;
    }

    internal sealed class MatchMapsShotMapRecord
    {
        public double ExpectedGoals;
        public int Goals;
        public int Shots;
        public int ShotsOnTarget;
        public int ShotsSaved;
        public int ShotsBlocked;
        public int ShotsMissed;
        public int WithFeet;
        public int WithHead;
        public int SetPiece;
        public double XgDelta;
        public double ConversionPct;
        public double OnTargetPct;
        public double XgPerShot;
        public string ClinicalRating = "none";
        public string PerformanceSummary = "";
        public List<MatchMapsShotLocationRecord> Locations = new List<MatchMapsShotLocationRecord>();
        public MatchMapsAssistZonesRecord AssistZones = new MatchMapsAssistZonesRecord();
    }

    internal sealed class MatchMapsPassMapRecord
    {
        public List<MatchMapsPassNodeRecord> Players = new List<MatchMapsPassNodeRecord>();
        public List<MatchMapsPassLinkRecord> Links = new List<MatchMapsPassLinkRecord>();
        public double CompletionPct;
        public string PlayersIncluded = "";
    }

    internal sealed class MatchMapsActionZonesRecord
    {
        public string Summary = "";
        public double HomeDef;
        public double HomeMid;
        public double HomeAtt;
        public double AwayDef;
        public double AwayMid;
        public double AwayAtt;
    }

    internal sealed class MatchMapsHeatPlayerRecord
    {
        public string Side = "home";
        public long Uid;
        public string RefKey = "";
        public string Name = "";
        public string Position = "";
        public int SquadNumber;
        public int PlayerIndex;
        public bool IsSub;
        public double AvgX = 50.0;
        public double AvgY = 50.0;
        public int Passes;
        public double CompletionPct;
        public double Rating;
        public double[][] HeatGrid;
    }

    internal sealed class MatchMapsMomentumRecord
    {
        public int Minute;
        public double HomeMomentum;
        public double AwayMomentum;
        public double Delta;
        public double HomeXg;
        public double AwayXg;
        public int HomeGoals;
        public int AwayGoals;
        public string EventText = "";
    }

    internal static class MatchAnalyticsProHelper
    {
        public const int MaxPassPlayers = 16;
        public const int MaxPassCombinationsPerPlayer = 16;
        public const int MaxPassLinks = 80;
        public const int MaxHeatMapPlayers = 18;
        public const int MaxShotLocations = 32;
        public const int MaxKeyFindings = 16;
        public const int MaxMomentumPoints = 30;

        public static readonly string[] TeamProbeProps = new[]
        {
            "Name", "ShortName", "UniqueId",
            "LastFixture", "PreviousMatchOpponent", "PreviousMatchLocation", "RecentFormFixtures"
        };

        public static readonly string[] FixtureProbeProps = new[]
        {
            "FixtureName", "FixtureNameNoComp", "FixtureDate",
            "HomeTeam", "AwayTeam", "HomeScore", "AwayScore",
            "HomeShots", "AwayShots", "HomeShotsOnTarget", "AwayShotsOnTarget",
            "HomePossession", "AwayPossession", "HomeExpectedGoals", "AwayExpectedGoals",
            "IsHomeTeamHuman", "MatchVenue", "Result", "Competition",
            "PlayerOfTheMatch", "PlayerOfTheMatchRating",
            "HomePassMap", "AwayPassMap", "HomeShotMap", "AwayShotMap",
            "ActionZonesVisualisation",
            "HeatMapHomeTeamPlayerList", "HeatMapAwayTeamPlayerList",
            "HomeHeatMap", "AwayHeatMap",
            "PostMatchAnalysisKeyFindings", "PlayerMatchStatsOnPitch"
        };

        public static readonly string[] ShotMapProps = new[]
        {
            "ExpectedGoals", "Goals", "ShotAttempts", "ShotsOnTarget",
            "ShotsSaved", "ShotsBlocked", "ShotsMissed",
            "WithFeetShotType", "WithHeadShotType", "SetPieceShotType",
            "PerformanceSummaryExtended", "PerformanceSummaryState", "ShotLocationPitch"
        };

        public static readonly string[] ShotLocationPitchProps = new[]
        {
            "DataPoints", "Points", "ShotLocations", "Locations", "Items", "Shots", "ShotLocationDataPoints",
            "SixYardBox", "PenaltyArea", "PenaltyBox", "InsideBox", "OutsideBox",
            "OutsideBoxCentral", "OutsideBoxLeft", "OutsideBoxRight", "OwnHalf",
            "AssistLocationInsideBox", "AssistLocationOutsideBoxCentral",
            "AssistLocationOutsideBoxLeft", "AssistLocationOutsideBoxRight", "AssistLocationOwnHalf"
        };

        public static readonly string[] ShotLocationPointProps = new[]
        {
            "ShotLocationType", "SubjectStatValue", "XgValue",
            "X", "Y", "PosX", "PosY", "IsGoal", "Outcome", "Minute", "PlayerName", "Name"
        };

        public static readonly string[] PassMapProps = new[]
        {
            "SubjectTeamPlayerData", "PassCompletionData", "PlayersIncludedString", "OppositionTeamPlayerData"
        };

        public static readonly string[] PassMapPlayerProps = new[]
        {
            "PassCombinations", "PassMapSize", "PlayerMatchData", "TotalPassCombinations", "PassCompletionPercentage",
            "Player", "Person", "Name", "PlayerName", "UniqueId", "Position", "PositionShort", "SquadNumber",
            "X", "Y", "PosX", "PosY", "AvgX", "AvgY", "Passes", "Touches", "Rating"
        };

        public static readonly string[] PassPlayerMatchDataProps = new[]
        {
            "Player", "Person", "Name", "PlayerName", "UniqueId",
            "Position", "PositionShort", "PositionCombinedString", "NaturalPositionShortString", "TacticalPosition",
            "SquadNumber", "X", "Y", "PosX", "PosY", "AvgX", "AvgY",
            "PassesCompleted", "PassCompleted", "PassAttempts", "PassesAttempted", "Passes",
            "PassCompletionPercentage", "Rating", "MatchRating", "Touches", "KeyPasses", "IsSub"
        };

        public static readonly string[] PassCombinationProps = new[]
        {
            "PassMapColourScale", "PassMapSize", "Player", "Person",
            "Name", "PlayerName", "UniqueId", "Count", "Passes", "Weight"
        };

        public static readonly string[] PassCompletionDataProps = new[]
        {
            "PassCompletionPercentage", "Percentage", "PropertyValue", "DisplayValue",
            "SubjectStatValue", "Value", "PassesCompleted", "PassAttempts", "Completed", "Attempted"
        };

        public static readonly string[] ActionZonesProps = new[]
        {
            "HomeTeamActionZonesData", "AwayTeamActionZonesData", "PerformanceSummary"
        };

        public static readonly string[] ActionZonesDataProps = new[]
        {
            "DefensiveThird", "MiddleThird", "AttackingThird",
            "OwnThird", "MidfieldThird", "OppositionThird",
            "LeftThird", "CentreThird", "CenterThird", "RightThird",
            "Zone0", "Zone1", "Zone2", "Zone3",
            "Zones", "Values", "Data", "Percentages", "ActionZones", "Items",
            "PropertyValue", "DisplayValue", "SubjectStatValue"
        };

        public static readonly string[] HeatMapPlayerProps = new[]
        {
            "Player", "IsSub", "SquadNumber", "PlayerIndex",
            "Name", "UniqueId", "Position", "PositionShort", "Rating"
        };

        public static readonly string[] HeatMapContainerProps = new[]
        {
            "HeatMapXResolution", "HeatMapYResolution", "SubjectTeamPlayerData",
            "TeamMatchVisualisationData", "Data", "Values", "Grid", "Cells"
        };

        public static readonly string[] PersonResolveProps = new[]
        {
            "Name", "ShortName", "UniqueId",
            "PositionCombinedString", "NaturalPositionShortString", "SquadNumber"
        };

        public static readonly string[] TeamResolveProps = new[]
        {
            "Name", "ShortName", "UniqueId"
        };

        public static readonly string[] FixtureNameProps = new[]
        {
            "DisplayValue", "PropertyValue", "Name", "Text", "ShortName", "HomeTeamName", "AwayTeamName"
        };

        public static readonly string[] FindingItemProps = new[]
        {
            "Text", "Description", "Title", "DisplayValue", "PropertyValue", "Summary", "Finding", "Body"
        };

        public static string NormalizeShotOutcome(string raw, bool isGoal)
        {
            if (isGoal) return "goal";
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string s = MiniJson.CleanRichText(raw).Trim().ToLowerInvariant();
            if (s.Contains("goal") || s.Contains("score") || s.Contains("bàn thắng")) return "goal";
            if (s.Contains("save") || s.Contains("keep") || s.Contains("parr") || s.Contains("held") || s.Contains("cản")) return "saved";
            if (s.Contains("block") || s.Contains("deflect") || s.Contains("chặn")) return "blocked";
            if (s.Contains("miss") || s.Contains("wide") || s.Contains("over") || s.Contains("post") || s.Contains("ra ngoài")) return "missed";
            return "";
        }

        public static MatchMapsMomentumRecord NormalizeMomentumPoint(
            int minute,
            double homeMomentum,
            double awayMomentum,
            double homeXg,
            double awayXg,
            int homeGoals,
            int awayGoals,
            string eventText)
        {
            int safeMin = minute < 0 ? 0 : (minute > 125 ? 125 : minute);
            double hm = Math.Round(ClampCoord(homeMomentum, 0.0, 100.0), 1);
            double am = Math.Round(ClampCoord(awayMomentum, 0.0, 100.0), 1);
            double delta = Math.Round(ClampCoord(hm - am, -100.0, 100.0), 1);
            return new MatchMapsMomentumRecord
            {
                Minute = safeMin,
                HomeMomentum = hm,
                AwayMomentum = am,
                Delta = delta,
                HomeXg = Math.Round(ClampCoord(homeXg, 0.0, 30.0), 2),
                AwayXg = Math.Round(ClampCoord(awayXg, 0.0, 30.0), 2),
                HomeGoals = Math.Max(0, homeGoals),
                AwayGoals = Math.Max(0, awayGoals),
                EventText = MiniJson.CleanRichText(eventText ?? "")
            };
        }

        public static string NormalizeSide(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "auto";
            string s = raw.Trim().ToLowerInvariant();
            if (s == "home" || s == "h") return "home";
            if (s == "away" || s == "a") return "away";
            return "auto";
        }

        public static double ClampCoord(double value, double min = 0.0, double max = 100.0)
        {
            if (double.IsNaN(value) || double.IsInfinity(value)) return min;
            if (value < min) return min;
            if (value > max) return max;
            return value;
        }

        public static double NormalizePitchCoord(double? raw, out bool valid)
        {
            valid = false;
            if (!raw.HasValue || double.IsNaN(raw.Value) || double.IsInfinity(raw.Value))
                return 50.0;

            double v = raw.Value;
            if (v < 0.0) return 50.0;
            valid = true;
            if (v > 0.0 && v <= 1.0) v *= 100.0;
            return Math.Round(ClampCoord(v, 0.0, 100.0), 2);
        }

        public static double ComputeXgDelta(int goals, double expectedGoals)
        {
            double xg = ClampCoord(expectedGoals, 0.0, 30.0);
            int g = goals < 0 ? 0 : goals;
            return Math.Round(g - xg, 2);
        }

        public static string ComputeClinicalRating(int goals, double expectedGoals, int shots, int shotsOnTarget)
        {
            if (shots <= 0 && expectedGoals <= 0.01 && goals <= 0) return "none";
            double delta = ComputeXgDelta(goals, expectedGoals);
            double onTargetRatio = shots > 0 ? (double)shotsOnTarget / shots : 0.0;

            if (delta >= 0.75 || (goals >= 2 && delta >= 0.45 && onTargetRatio >= 0.45))
                return "clinical";
            if (delta >= 0.15 || (goals >= 1 && onTargetRatio >= 0.5 && delta >= -0.1))
                return "sharp";
            if (delta <= -0.75 || (expectedGoals >= 1.2 && goals == 0))
                return "wasteful";
            return "average";
        }

        public static MatchMapsShotMapRecord NormalizeShotMapStats(
            double expectedGoals,
            int goals,
            int shots,
            int shotsOnTarget,
            int shotsSaved,
            int shotsBlocked,
            int shotsMissed,
            int withFeet,
            int withHead,
            int setPiece,
            string performanceSummary,
            List<MatchMapsShotLocationRecord> locations,
            MatchMapsAssistZonesRecord assistZones)
        {
            double safeXg = Math.Round(ClampCoord(expectedGoals, 0.0, 30.0), 2);
            int safeGoals = Math.Max(0, goals);
            int safeSaved = Math.Max(0, shotsSaved);
            int safeBlocked = Math.Max(0, shotsBlocked);
            int safeMissed = Math.Max(0, shotsMissed);
            int safeOnTarget = Math.Max(0, shotsOnTarget);
            if (safeOnTarget < safeGoals) safeOnTarget = safeGoals;
            if (safeSaved == 0 && safeOnTarget > safeGoals) safeSaved = safeOnTarget - safeGoals;

            int minShots = Math.Max(safeOnTarget, safeGoals + safeSaved + safeBlocked + safeMissed);
            int safeShots = Math.Max(Math.Max(0, shots), minShots);
            if (safeShots > 0 && safeMissed == 0 && safeBlocked == 0 && safeShots > safeOnTarget)
                safeMissed = safeShots - safeOnTarget;

            double delta = ComputeXgDelta(safeGoals, safeXg);
            double convPct = safeShots > 0 ? Math.Round(ClampCoord((safeGoals * 100.0) / safeShots, 0.0, 100.0), 1) : 0.0;
            double onTargetPct = safeShots > 0 ? Math.Round(ClampCoord((safeOnTarget * 100.0) / safeShots, 0.0, 100.0), 1) : 0.0;
            double xgPerShot = safeShots > 0 ? Math.Round(safeXg / safeShots, 2) : 0.0;

            return new MatchMapsShotMapRecord
            {
                ExpectedGoals = safeXg,
                Goals = safeGoals,
                Shots = safeShots,
                ShotsOnTarget = safeOnTarget,
                ShotsSaved = safeSaved,
                ShotsBlocked = safeBlocked,
                ShotsMissed = safeMissed,
                WithFeet = Math.Max(0, withFeet),
                WithHead = Math.Max(0, withHead),
                SetPiece = Math.Max(0, setPiece),
                XgDelta = delta,
                ConversionPct = convPct,
                OnTargetPct = onTargetPct,
                XgPerShot = xgPerShot,
                ClinicalRating = ComputeClinicalRating(safeGoals, safeXg, safeShots, safeOnTarget),
                PerformanceSummary = MiniJson.CleanRichText(performanceSummary ?? ""),
                Locations = locations ?? new List<MatchMapsShotLocationRecord>(),
                AssistZones = assistZones ?? new MatchMapsAssistZonesRecord()
            };
        }

        public static (double defensive, double middle, double attacking) NormalizeActionZones(
            double? defensiveRaw,
            double? middleRaw,
            double? attackingRaw)
        {
            double d = defensiveRaw.HasValue && !double.IsNaN(defensiveRaw.Value) && !double.IsInfinity(defensiveRaw.Value)
                ? Math.Max(0.0, defensiveRaw.Value)
                : 0.0;
            double m = middleRaw.HasValue && !double.IsNaN(middleRaw.Value) && !double.IsInfinity(middleRaw.Value)
                ? Math.Max(0.0, middleRaw.Value)
                : 0.0;
            double a = attackingRaw.HasValue && !double.IsNaN(attackingRaw.Value) && !double.IsInfinity(attackingRaw.Value)
                ? Math.Max(0.0, attackingRaw.Value)
                : 0.0;

            double total = d + m + a;
            if (total <= 0.0001) return (0.0, 0.0, 0.0);

            double dPct = Math.Round((d / total) * 100.0, 1);
            double mPct = Math.Round((m / total) * 100.0, 1);
            double aPct = Math.Round(Math.Max(0.0, 100.0 - dPct - mPct), 1);
            return (dPct, mPct, aPct);
        }

        public static MatchMapsPassNodeRecord NormalizePassMapNode(
            string id,
            long uid,
            string refKey,
            string name,
            string position,
            int squadNumber,
            double? rawX,
            double? rawY,
            int passes,
            int totalCombinations,
            double passMapSize,
            double completionPct,
            double rating,
            bool isSub,
            int fallbackSlot,
            int totalSlots)
        {
            bool xValid;
            bool yValid;
            double x = NormalizePitchCoord(rawX, out xValid);
            double y = NormalizePitchCoord(rawY, out yValid);
            bool hasLive = xValid && yValid && (Math.Abs(x) > 0.01 || Math.Abs(y) > 0.01);

            if (!hasLive)
            {
                var inferred = InferPositionPitchCoords(position, fallbackSlot, totalSlots);
                x = inferred.x;
                y = inferred.y;
            }

            double safePct = completionPct;
            if (safePct > 0.0 && safePct <= 1.0) safePct *= 100.0;
            safePct = Math.Round(ClampCoord(safePct, 0.0, 100.0), 1);

            int safePasses = Math.Max(0, passes);
            int safeComb = Math.Max(0, totalCombinations);
            double safeSize = Math.Round(ClampCoord(passMapSize, 0.0, 500.0), 2);
            if (safePasses == 0 && safeComb > 0) safePasses = safeComb;
            if (safePasses == 0 && safeSize > 1.0) safePasses = (int)Math.Round(safeSize);

            double safeRating = Math.Round(ClampCoord(rating, 0.0, 10.0), 2);
            string cleanName = MiniJson.CleanRichText(name ?? "");
            string cleanPos = MiniJson.CleanRichText(position ?? "");
            string safeId = !string.IsNullOrWhiteSpace(id)
                ? id.Trim()
                : (uid > 0 ? MiniJson.Num(uid) : $"slot_{MiniJson.Num(fallbackSlot + 1)}");

            return new MatchMapsPassNodeRecord
            {
                Id = safeId,
                Uid = uid > 0 ? uid : 0,
                RefKey = refKey ?? "",
                Name = cleanName,
                Position = cleanPos,
                SquadNumber = squadNumber > 0 && squadNumber <= 99 ? squadNumber : 0,
                X = Math.Round(ClampCoord(x, 0.0, 100.0), 2),
                Y = Math.Round(ClampCoord(y, 0.0, 100.0), 2),
                HasLiveCoords = hasLive,
                Passes = safePasses,
                TotalCombinations = safeComb,
                PassMapSize = safeSize,
                CompletionPct = safePct,
                Rating = safeRating,
                IsSub = isSub
            };
        }

        public static List<MatchMapsPassLinkRecord> NormalizePassMapLinks(List<MatchMapsPassLinkRecord> rawLinks)
        {
            var result = new List<MatchMapsPassLinkRecord>();
            if (rawLinks == null || rawLinks.Count == 0) return result;

            var merged = new Dictionary<string, MatchMapsPassLinkRecord>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < rawLinks.Count; i++)
            {
                var lnk = rawLinks[i];
                if (lnk == null) continue;
                string from = (lnk.From ?? "").Trim();
                string to = (lnk.To ?? "").Trim();
                if (string.IsNullOrEmpty(from) || string.IsNullOrEmpty(to)) continue;
                if (string.Equals(from, to, StringComparison.OrdinalIgnoreCase)) continue;

                int cnt = lnk.Count;
                if (cnt <= 0 && lnk.Size > 0.0)
                    cnt = lnk.Size <= 1.0 ? Math.Max(1, (int)Math.Round(lnk.Size * 15.0)) : Math.Max(1, (int)Math.Round(lnk.Size));
                if (cnt <= 0) continue;

                double size = Math.Round(ClampCoord(lnk.Size > 0.0 ? lnk.Size : cnt, 0.0, 100.0), 2);
                double colorScale = Math.Round(ClampCoord(lnk.ColorScale, 0.0, 100.0), 2);

                string a = string.CompareOrdinal(from, to) <= 0 ? from : to;
                string b = string.CompareOrdinal(from, to) <= 0 ? to : from;
                string key = a + "->" + b;

                if (merged.TryGetValue(key, out var existing))
                {
                    existing.Count += cnt;
                    existing.Size = Math.Round(Math.Max(existing.Size, size), 2);
                    existing.ColorScale = Math.Round(Math.Max(existing.ColorScale, colorScale), 2);
                }
                else
                {
                    merged[key] = new MatchMapsPassLinkRecord
                    {
                        From = from,
                        To = to,
                        FromName = MiniJson.CleanRichText(lnk.FromName ?? ""),
                        ToName = MiniJson.CleanRichText(lnk.ToName ?? ""),
                        Count = cnt,
                        Size = size,
                        ColorScale = colorScale
                    };
                }
            }

            return merged.Values
                .OrderByDescending(l => l.Count)
                .ThenByDescending(l => l.Size)
                .Take(MaxPassLinks)
                .ToList();
        }

        public static (double x, double y) InferPositionPitchCoords(string position, int slotIndex, int totalPlayers)
        {
            string p = (position ?? "").Trim().ToUpperInvariant();
            if (p.Contains("GK")) return (10.0, 50.0);
            if (p.Contains("WBL")) return (36.0, 14.0);
            if (p.Contains("WBR")) return (36.0, 86.0);
            if (p.Contains("DL") || p.Contains("LB")) return (27.0, 16.0);
            if (p.Contains("DR") || p.Contains("RB")) return (27.0, 84.0);
            if (p.Contains("DC") || p.Contains("CB"))
                return (slotIndex % 2 == 0) ? (24.0, 38.0) : (24.0, 62.0);
            if (p.Contains("DM")) return (41.0, 50.0);
            if (p.Contains("AML") || p.Contains("LW")) return (74.0, 18.0);
            if (p.Contains("AMR") || p.Contains("RW")) return (74.0, 82.0);
            if (p.Contains("AMC") || p.Contains("AM")) return (70.0, 50.0);
            if (p.Contains("ML") || p.Contains("LM")) return (55.0, 18.0);
            if (p.Contains("MR") || p.Contains("RM")) return (55.0, 82.0);
            if (p.Contains("MC") || p.Contains("CM"))
                return (slotIndex % 2 == 0) ? (54.0, 36.0) : (54.0, 64.0);
            if (p.Contains("ST") || p.Contains("CF") || p.Contains("FW")) return (84.0, 50.0);

            // Standard 4-3-3 slot fallback when position text is missing
            double[,] slots = new double[,]
            {
                { 10.0, 50.0 },
                { 27.0, 16.0 }, { 24.0, 38.0 }, { 24.0, 62.0 }, { 27.0, 84.0 },
                { 43.0, 50.0 }, { 56.0, 32.0 }, { 56.0, 68.0 },
                { 74.0, 18.0 }, { 74.0, 82.0 }, { 85.0, 50.0 },
                { 64.0, 26.0 }, { 64.0, 74.0 }, { 78.0, 38.0 }, { 78.0, 62.0 }, { 48.0, 22.0 }
            };
            int clampedIdx = slotIndex >= 0 ? slotIndex % slots.GetLength(0) : 0;
            if (totalPlayers > 0 && slotIndex >= slots.GetLength(0))
                clampedIdx = slotIndex % slots.GetLength(0);
            return (slots[clampedIdx, 0], slots[clampedIdx, 1]);
        }

        public static double[][] BuildPlayerActivityGrid(double avgX, double avgY, string position, int touches)
        {
            double cx = ClampCoord(avgX, 6.0, 94.0);
            double cy = ClampCoord(avgY, 6.0, 94.0);
            string p = (position ?? "").Trim().ToUpperInvariant();
            double spreadX = p.Contains("GK") ? 14.0 : (p.Contains("M") || p.Contains("WB") ? 28.0 : 22.0);
            double spreadY = p.Contains("GK") ? 18.0 : (p.Contains("C") ? 28.0 : 22.0);
            double weightScale = touches > 0 ? ClampCoord(0.65 + (touches / 85.0) * 0.35, 0.65, 1.0) : 0.85;

            var grid = new double[6][];
            for (int c = 0; c < 6; c++)
            {
                grid[c] = new double[4];
                double cellX = ((c + 0.5) / 6.0) * 100.0;
                for (int r = 0; r < 4; r++)
                {
                    double cellY = ((r + 0.5) / 4.0) * 100.0;
                    double dx = (cellX - cx) / spreadX;
                    double dy = (cellY - cy) / spreadY;
                    double val = Math.Exp(-0.5 * (dx * dx + dy * dy)) * 100.0 * weightScale;
                    grid[c][r] = Math.Round(ClampCoord(val, 0.0, 100.0), 1);
                }
            }
            return grid;
        }

        public static string SanitizeVenue(string rawVenue, string managedSide = "")
        {
            string clean = MiniJson.CleanRichText(rawVenue ?? "").Trim();
            if (string.IsNullOrEmpty(clean)) return "";
            if (clean == "1") return "Sân nhà";
            if (clean == "0" || clean == "2") return "Sân khách";

            bool allDigits = true;
            for (int i = 0; i < clean.Length; i++)
            {
                if (clean[i] < '0' || clean[i] > '9')
                {
                    allDigits = false;
                    break;
                }
            }
            if (allDigits)
            {
                if (string.Equals(managedSide, "home", StringComparison.OrdinalIgnoreCase)) return "Sân nhà";
                if (string.Equals(managedSide, "away", StringComparison.OrdinalIgnoreCase)) return "Sân khách";
                return "";
            }
            return clean;
        }

        public static string DetectManagedSide(
            bool? isHomeTeamHuman,
            string venueText,
            string prevLocationText,
            string homeTeamName,
            string awayTeamName,
            string managedTeamName,
            string managedClubName)
        {
            if (isHomeTeamHuman.HasValue)
                return isHomeTeamHuman.Value ? "home" : "away";

            string loc = ((venueText ?? "") + " " + (prevLocationText ?? "")).Trim().ToLowerInvariant();
            if (!string.IsNullOrEmpty(loc))
            {
                if (loc.Contains("sân nhà") || loc.Contains("san nha") || loc == "home" || loc == "h" || loc.Contains("(h)"))
                    return "home";
                if (loc.Contains("sân khách") || loc.Contains("san khach") || loc == "away" || loc == "a" || loc.Contains("(a)"))
                    return "away";
            }

            if (!string.IsNullOrWhiteSpace(managedTeamName) || !string.IsNullOrWhiteSpace(managedClubName))
            {
                bool homeMatch = MatchTeamName(homeTeamName, managedTeamName, managedClubName);
                bool awayMatch = MatchTeamName(awayTeamName, managedTeamName, managedClubName);
                if (homeMatch && !awayMatch) return "home";
                if (awayMatch && !homeMatch) return "away";
            }

            return "home";
        }

        private static bool MatchTeamName(string candidate, string managedTeam, string managedClub)
        {
            if (string.IsNullOrWhiteSpace(candidate)) return false;
            string c = candidate.Trim();
            if (!string.IsNullOrWhiteSpace(managedTeam) && c.Equals(managedTeam.Trim(), StringComparison.OrdinalIgnoreCase))
                return true;
            if (!string.IsNullOrWhiteSpace(managedClub) && c.Equals(managedClub.Trim(), StringComparison.OrdinalIgnoreCase))
                return true;
            return false;
        }
    }

    internal sealed partial class BridgeController
    {
        private sealed class MatchMapsPersonMeta
        {
            public long Uid;
            public string RefKey = "";
            public string Name = "";
            public string Position = "";
            public int SquadNumber;
        }

        private sealed class MatchMapsFixtureMeta
        {
            public string Name = "";
            public string Date = "";
            public string Competition = "";
            public string Opponent = "";
            public string Venue = "";
            public string HomeTeam = "";
            public string AwayTeam = "";
            public long HomeTeamUid;
            public long AwayTeamUid;
            public int? HomeScore;
            public int? AwayScore;
            public int HomeShots;
            public int AwayShots;
            public int HomeShotsOnTarget;
            public int AwayShotsOnTarget;
            public double? HomePossession;
            public double? AwayPossession;
            public double? HomeXgDirect;
            public double? AwayXgDirect;
            public bool? IsHomeTeamHuman;
            public string Potm = "";
            public long PotmUid;
            public string PotmRefKey = "";
            public double PotmRating;
            public string Summary = "";
            public List<string> KeyFindings = new List<string>();
        }

        // ==================== /api/analytics/match-maps (Tactical Match Visuals Pro) ====================
        private void HandleMatchAnalyticsMaps(string side, Action<string> onDone)
        {
            int doneFlag = 0;
            Action<string> finish = json =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                {
                    try { onDone?.Invoke(json); } catch { }
                }
            };

            string requestedSide = MatchAnalyticsProHelper.NormalizeSide(side);

            try
            {
                if (!EnsureSubsystems(out var err))
                {
                    finish(MatchMapsSerializeError(err ?? "Subsystems not ready", requestedSide));
                    return;
                }

                EnsureContextRefsThen(() =>
                {
                    try
                    {
                        if (_cachedTeamRef == null)
                        {
                            finish(MatchMapsSerializeUnavailable(requestedSide, "Chưa phát hiện đội bóng đang quản lý trong save."));
                            return;
                        }

                        var teamProps = new List<string>(MatchAnalyticsProHelper.TeamProbeProps);
                        BindObjPropsWithContext(
                            _cachedTeamRef,
                            teamProps,
                            600,
                            false,
                            _cachedMgrRef,
                            _cachedTeamRef,
                            _cachedClubRef,
                            (tVals, _) =>
                            {
                                try
                                {
                                    string managedTeamName = TvToStr(tVals.GetValueOrDefault("Name"));
                                    string managedTeamShort = TvToStr(tVals.GetValueOrDefault("ShortName"));
                                    string prevLocation = TvToStrOrDyn(tVals.GetValueOrDefault("PreviousMatchLocation"));
                                    var prevOppTv = tVals.GetValueOrDefault("PreviousMatchOpponent");
                                    var prevOppRef = AsLiveRef(prevOppTv);
                                    string prevOppStr = TvToStrOrDyn(prevOppTv);

                                    var lastFixtureRef = AsLiveRef(tVals.GetValueOrDefault("LastFixture"));
                                    if (lastFixtureRef == null)
                                    {
                                        var recentList = TryGetTypedList(tVals.GetValueOrDefault("RecentFormFixtures"));
                                        if (recentList != null && recentList.Count > 0)
                                        {
                                            for (int rIdx = recentList.Count - 1; rIdx >= 0; rIdx--)
                                            {
                                                var candRef = AsLiveRef(recentList[rIdx]);
                                                if (candRef != null)
                                                {
                                                    lastFixtureRef = candRef;
                                                    break;
                                                }
                                            }
                                        }
                                    }

                                    if (lastFixtureRef == null)
                                    {
                                        finish(MatchMapsSerializeUnavailable(requestedSide, "Đội chưa có trận đấu gần nhất (LastFixture) trong save hiện tại."));
                                        return;
                                    }

                                    CaptureSaveGuid(lastFixtureRef);
                                    var fixProps = new List<string>(MatchAnalyticsProHelper.FixtureProbeProps);
                                    BindObjPropsWithContext(
                                        lastFixtureRef,
                                        fixProps,
                                        780,
                                        false,
                                        _cachedMgrRef,
                                        _cachedTeamRef,
                                        _cachedClubRef,
                                        (fVals, __) =>
                                        {
                                            try
                                            {
                                                MatchMapsAssembleFromFixture(
                                                    lastFixtureRef,
                                                    fVals ?? new Dictionary<string, TypedValue>(),
                                                    requestedSide,
                                                    managedTeamName,
                                                    managedTeamShort,
                                                    prevOppRef,
                                                    prevOppStr,
                                                    prevLocation,
                                                    false,
                                                    finish);
                                            }
                                            catch (Exception ex)
                                            {
                                                Plugin.WriteLog("HandleMatchAnalyticsMaps fixture assemble error: " + ex.Message);
                                                finish(MatchMapsSerializeError(ex.Message, requestedSide));
                                            }
                                        });
                                }
                                catch (Exception ex)
                                {
                                    Plugin.WriteLog("HandleMatchAnalyticsMaps team callback error: " + ex.Message);
                                    finish(MatchMapsSerializeError(ex.Message, requestedSide));
                                }
                            });
                    }
                    catch (Exception ex)
                    {
                        Plugin.WriteLog("HandleMatchAnalyticsMaps context error: " + ex.Message);
                        finish(MatchMapsSerializeError(ex.Message, requestedSide));
                    }
                });
            }
            catch (Exception ex)
            {
                Plugin.WriteLog("HandleMatchAnalyticsMaps top-level error: " + ex.Message);
                finish(MatchMapsSerializeError(ex.Message, requestedSide));
            }
        }

        private void MatchMapsAssembleFromFixture(
            InteropReference lastFixtureRef,
            Dictionary<string, TypedValue> fVals,
            string requestedSide,
            string managedTeamName,
            string managedClubName,
            InteropReference prevOppRef,
            string prevOppStr,
            string prevLocation,
            bool isRetry,
            Action<string> finish)
        {
            var meta = new MatchMapsFixtureMeta
            {
                Date = FormatDateOrStr(fVals.GetValueOrDefault("FixtureDate")),
                Opponent = prevOppStr ?? "",
                Venue = FirstNonEmptyText(TvToStrOrDyn(fVals.GetValueOrDefault("MatchVenue")), prevLocation),
                HomeShots = (int)Math.Max(0, TvToStatLong(fVals.GetValueOrDefault("HomeShots")) ?? 0),
                AwayShots = (int)Math.Max(0, TvToStatLong(fVals.GetValueOrDefault("AwayShots")) ?? 0),
                HomeShotsOnTarget = (int)Math.Max(0, TvToStatLong(fVals.GetValueOrDefault("HomeShotsOnTarget")) ?? 0),
                AwayShotsOnTarget = (int)Math.Max(0, TvToStatLong(fVals.GetValueOrDefault("AwayShotsOnTarget")) ?? 0),
                HomePossession = TvToStatDouble(fVals.GetValueOrDefault("HomePossession")),
                AwayPossession = TvToStatDouble(fVals.GetValueOrDefault("AwayPossession")),
                HomeXgDirect = TvToStatDouble(fVals.GetValueOrDefault("HomeExpectedGoals")),
                AwayXgDirect = TvToStatDouble(fVals.GetValueOrDefault("AwayExpectedGoals")),
                PotmRating = Math.Round(MatchAnalyticsProHelper.ClampCoord(TvToStatDouble(fVals.GetValueOrDefault("PlayerOfTheMatchRating")) ?? 0.0, 0.0, 10.0), 2)
            };

            long? hsRaw = TvToStatLong(fVals.GetValueOrDefault("HomeScore"));
            long? asRaw = TvToStatLong(fVals.GetValueOrDefault("AwayScore"));
            if (hsRaw.HasValue && hsRaw.Value >= 0) meta.HomeScore = (int)hsRaw.Value;
            if (asRaw.HasValue && asRaw.Value >= 0) meta.AwayScore = (int)asRaw.Value;

            var isHomeHumanTv = fVals.GetValueOrDefault("IsHomeTeamHuman");
            if (IsLiveTypedValue(isHomeHumanTv))
                meta.IsHomeTeamHuman = TvToBool(isHomeHumanTv);

            var homeShotMap = MatchAnalyticsProHelper.NormalizeShotMapStats(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", null, null);
            var awayShotMap = MatchAnalyticsProHelper.NormalizeShotMapStats(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", null, null);
            var homePassMap = new MatchMapsPassMapRecord();
            var awayPassMap = new MatchMapsPassMapRecord();
            var actionZones = new MatchMapsActionZonesRecord();
            var heatPlayers = new List<MatchMapsHeatPlayerRecord>();
            var momentumPoints = new List<MatchMapsMomentumRecord>();

            int pendingBranches = 6;
            Action onBranchDone = () =>
            {
                if (Interlocked.Decrement(ref pendingBranches) != 0) return;
                try
                {
                    // Reconcile shot map stats with fixture-level totals when sub-object is partial
                    homeShotMap = MatchMapsReconcileShotMap(
                        homeShotMap,
                        meta.HomeXgDirect,
                        meta.HomeScore,
                        meta.HomeShots,
                        meta.HomeShotsOnTarget);
                    awayShotMap = MatchMapsReconcileShotMap(
                        awayShotMap,
                        meta.AwayXgDirect,
                        meta.AwayScore,
                        meta.AwayShots,
                        meta.AwayShotsOnTarget);

                    if (meta.HomeShots <= 0 && homeShotMap.Shots > 0) meta.HomeShots = homeShotMap.Shots;
                    if (meta.AwayShots <= 0 && awayShotMap.Shots > 0) meta.AwayShots = awayShotMap.Shots;
                    if (meta.HomeShotsOnTarget <= 0 && homeShotMap.ShotsOnTarget > 0) meta.HomeShotsOnTarget = homeShotMap.ShotsOnTarget;
                    if (meta.AwayShotsOnTarget <= 0 && awayShotMap.ShotsOnTarget > 0) meta.AwayShotsOnTarget = awayShotMap.ShotsOnTarget;
                    if (!meta.HomeScore.HasValue && homeShotMap.Goals > 0) meta.HomeScore = homeShotMap.Goals;
                    if (!meta.AwayScore.HasValue && awayShotMap.Goals > 0) meta.AwayScore = awayShotMap.Goals;

                    // Cold-load guard: if first read after loading a save yields empty MatchData,
                    // perform ONE automatic retry pass after FM27 warms its MatchData binding cache.
                    int passPlayersCount = homePassMap.Players.Count + awayPassMap.Players.Count;
                    if (!isRetry && lastFixtureRef != null
                        && !meta.HomeScore.HasValue && !meta.AwayScore.HasValue
                        && homeShotMap.Shots == 0 && awayShotMap.Shots == 0
                        && meta.HomeShots == 0 && meta.AwayShots == 0
                        && passPlayersCount == 0)
                    {
                        Plugin.WriteLog("[MatchMaps] Cold-load empty LastFixture detected; performing 1 automatic retry pass...");
                        RunDelayed(180, () =>
                        {
                            try
                            {
                                var retryFixProps = new List<string>(MatchAnalyticsProHelper.FixtureProbeProps);
                                BindObjPropsWithContext(
                                    lastFixtureRef,
                                    retryFixProps,
                                    850,
                                    false,
                                    _cachedMgrRef,
                                    _cachedTeamRef,
                                    _cachedClubRef,
                                    (retryVals, ___) =>
                                    {
                                        try
                                        {
                                            MatchMapsAssembleFromFixture(
                                                lastFixtureRef,
                                                retryVals ?? new Dictionary<string, TypedValue>(),
                                                requestedSide,
                                                managedTeamName,
                                                managedClubName,
                                                prevOppRef,
                                                prevOppStr,
                                                prevLocation,
                                                true,
                                                finish);
                                        }
                                        catch (Exception rex)
                                        {
                                            Plugin.WriteLog("HandleMatchAnalyticsMaps retry assemble error: " + rex.Message);
                                            finish(MatchMapsSerializeError(rex.Message, requestedSide));
                                        }
                                    });
                            }
                            catch (Exception rex2)
                            {
                                Plugin.WriteLog("HandleMatchAnalyticsMaps retry bind error: " + rex2.Message);
                                finish(MatchMapsSerializeError(rex2.Message, requestedSide));
                            }
                        });
                        return;
                    }

                    // Capture hadRealMatchData BEFORE filling placeholder fallback strings so available is accurate
                    bool hadRealMatchData =
                        !string.IsNullOrWhiteSpace(meta.Name)
                        || meta.HomeScore.HasValue || meta.AwayScore.HasValue
                        || meta.HomeShots > 0 || meta.AwayShots > 0
                        || meta.HomePossession.HasValue || meta.AwayPossession.HasValue
                        || homeShotMap.Shots > 0 || awayShotMap.Shots > 0
                        || homeShotMap.ExpectedGoals > 0 || awayShotMap.ExpectedGoals > 0
                        || homePassMap.Players.Count > 0 || awayPassMap.Players.Count > 0
                        || (actionZones.HomeDef + actionZones.HomeMid + actionZones.HomeAtt) > 0
                        || (actionZones.AwayDef + actionZones.AwayMid + actionZones.AwayAtt) > 0
                        || heatPlayers.Count > 0;

                    string sanitizedPrevLoc = MatchAnalyticsProHelper.SanitizeVenue(prevLocation);
                    meta.Venue = MatchAnalyticsProHelper.SanitizeVenue(meta.Venue);

                    string managedSide = MatchAnalyticsProHelper.DetectManagedSide(
                        meta.IsHomeTeamHuman,
                        meta.Venue,
                        sanitizedPrevLoc,
                        meta.HomeTeam,
                        meta.AwayTeam,
                        managedTeamName,
                        managedClubName);

                    meta.Venue = MatchAnalyticsProHelper.SanitizeVenue(meta.Venue, managedSide);

                    string activeSide = requestedSide == "auto" ? managedSide : requestedSide;

                    if (string.IsNullOrWhiteSpace(meta.HomeTeam))
                        meta.HomeTeam = managedSide == "home"
                            ? FirstNonEmptyText(managedTeamName, "Đội nhà")
                            : FirstNonEmptyText(meta.Opponent, "Đội nhà");
                    if (string.IsNullOrWhiteSpace(meta.AwayTeam))
                        meta.AwayTeam = managedSide == "away"
                            ? FirstNonEmptyText(managedTeamName, "Đội khách")
                            : FirstNonEmptyText(meta.Opponent, "Đội khách");
                    if (string.IsNullOrWhiteSpace(meta.Opponent))
                        meta.Opponent = managedSide == "home" ? meta.AwayTeam : meta.HomeTeam;

                    if (string.IsNullOrWhiteSpace(meta.Name))
                    {
                        meta.Name = (meta.HomeScore.HasValue && meta.AwayScore.HasValue)
                            ? $"{meta.HomeTeam} {MiniJson.Num(meta.HomeScore.Value)}-{MiniJson.Num(meta.AwayScore.Value)} {meta.AwayTeam}"
                            : $"{meta.HomeTeam} vs {meta.AwayTeam}";
                    }

                    if (string.IsNullOrWhiteSpace(meta.Summary))
                    {
                        meta.Summary = FirstNonEmptyText(
                            actionZones.Summary,
                            activeSide == "away" ? awayShotMap.PerformanceSummary : homeShotMap.PerformanceSummary,
                            homeShotMap.PerformanceSummary,
                            awayShotMap.PerformanceSummary);
                    }

                    MatchMapsEnrichHeatMapPlayers(heatPlayers, homePassMap, awayPassMap);

                    finish(MatchMapsSerializeResponse(
                        hadRealMatchData,
                        requestedSide,
                        activeSide,
                        managedSide,
                        meta,
                        homeShotMap,
                        awayShotMap,
                        homePassMap,
                        awayPassMap,
                        actionZones,
                        heatPlayers,
                        momentumPoints));
                }
                catch (Exception ex)
                {
                    Plugin.WriteLog("MatchMapsAssembleFromFixture finalize error: " + ex.Message);
                    finish(MatchMapsSerializeError(ex.Message, requestedSide));
                }
            };

            // Branch 1: Fixture header metadata (Teams, FixtureName, POTM, KeyFindings)
            MatchMapsReadFixtureHeaderBranch(fVals, prevOppRef, meta, onBranchDone);

            // Branch 2: HomeShotMap
            MatchMapsReadShotMapBranch(fVals.GetValueOrDefault("HomeShotMap"), parsed =>
            {
                if (parsed != null) homeShotMap = parsed;
                onBranchDone();
            });

            // Branch 3: AwayShotMap
            MatchMapsReadShotMapBranch(fVals.GetValueOrDefault("AwayShotMap"), parsed =>
            {
                if (parsed != null) awayShotMap = parsed;
                onBranchDone();
            });

            // Branch 4: HomePassMap
            MatchMapsReadPassMapBranch(fVals.GetValueOrDefault("HomePassMap"), "h", parsed =>
            {
                if (parsed != null) homePassMap = parsed;
                onBranchDone();
            });

            // Branch 5: AwayPassMap
            MatchMapsReadPassMapBranch(fVals.GetValueOrDefault("AwayPassMap"), "a", parsed =>
            {
                if (parsed != null) awayPassMap = parsed;
                onBranchDone();
            });

            // Branch 6: ActionZones + HeatMap player lists + PlayerMatchStatsOnPitch
            MatchMapsReadActionZonesAndHeatBranch(
                fVals.GetValueOrDefault("ActionZonesVisualisation"),
                fVals.GetValueOrDefault("HeatMapHomeTeamPlayerList"),
                fVals.GetValueOrDefault("HeatMapAwayTeamPlayerList"),
                fVals.GetValueOrDefault("HomeHeatMap"),
                fVals.GetValueOrDefault("AwayHeatMap"),
                fVals.GetValueOrDefault("PlayerMatchStatsOnPitch"),
                (az, hp) =>
                {
                    if (az != null) actionZones = az;
                    if (hp != null) heatPlayers = hp;
                    onBranchDone();
                });
        }

        private void MatchMapsReadFixtureHeaderBranch(
            Dictionary<string, TypedValue> fVals,
            InteropReference prevOppRef,
            MatchMapsFixtureMeta meta,
            Action onDone)
        {
            int doneFlag = 0;
            Action completeOnce = () =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone();
            };

            try
            {
                string directName = FirstNonEmptyText(
                    TvToStrOrDyn(fVals.GetValueOrDefault("FixtureNameNoComp")),
                    TvToStrOrDyn(fVals.GetValueOrDefault("FixtureName")),
                    TvToStrOrDyn(fVals.GetValueOrDefault("Result")));
                if (!string.IsNullOrEmpty(directName)) meta.Name = directName;

                string directComp = TvToStrOrDyn(fVals.GetValueOrDefault("Competition"));
                if (!string.IsNullOrEmpty(directComp)) meta.Competition = directComp;

                string directPotm = TvToStrOrDyn(fVals.GetValueOrDefault("PlayerOfTheMatch"));
                if (!string.IsNullOrEmpty(directPotm)) meta.Potm = directPotm;

                var fixtureNameTv = fVals.GetValueOrDefault("FixtureName");
                var homeTeamRef = AsLiveRef(fVals.GetValueOrDefault("HomeTeam"));
                var awayTeamRef = AsLiveRef(fVals.GetValueOrDefault("AwayTeam"));
                var compRef = AsLiveRef(fVals.GetValueOrDefault("Competition"));
                var potmRef = AsLiveRef(fVals.GetValueOrDefault("PlayerOfTheMatch"));
                var findingsTv = fVals.GetValueOrDefault("PostMatchAnalysisKeyFindings");

                bool readFixName = string.IsNullOrEmpty(meta.Name) && IsLiveTypedValue(fixtureNameTv);
                bool readHomeTeam = homeTeamRef != null;
                bool readAwayTeam = awayTeamRef != null;
                bool readPrevOpp = prevOppRef != null && string.IsNullOrEmpty(meta.Opponent);
                bool readComp = compRef != null && string.IsNullOrEmpty(meta.Competition);
                bool readPotm = potmRef != null;
                bool readFindings = IsLiveTypedValue(findingsTv);

                int sub = (readFixName ? 1 : 0) + (readHomeTeam ? 1 : 0) + (readAwayTeam ? 1 : 0)
                    + (readPrevOpp ? 1 : 0) + (readComp ? 1 : 0) + (readPotm ? 1 : 0) + (readFindings ? 1 : 0);
                if (sub == 0)
                {
                    completeOnce();
                    return;
                }

                Action subDone = () =>
                {
                    if (Interlocked.Decrement(ref sub) == 0) completeOnce();
                };

                if (readFixName)
                {
                    MatchMapsReadContainerProps(fixtureNameTv, new List<string>(MatchAnalyticsProHelper.FixtureNameProps), 220, fnVals =>
                    {
                        try
                        {
                            string fn = FirstNonEmptyText(
                                TvToStrOrDyn(fnVals.GetValueOrDefault("DisplayValue")),
                                TvToStrOrDyn(fnVals.GetValueOrDefault("PropertyValue")),
                                TvToStrOrDyn(fnVals.GetValueOrDefault("Name")),
                                TvToStrOrDyn(fnVals.GetValueOrDefault("Text")),
                                TvToStrOrDyn(fnVals.GetValueOrDefault("ShortName")));
                            if (!string.IsNullOrEmpty(fn)) meta.Name = fn;
                        }
                        catch { }
                        finally { subDone(); }
                    });
                }

                if (readHomeTeam)
                {
                    BindObjPropsWithContext(homeTeamRef, new List<string>(MatchAnalyticsProHelper.TeamResolveProps), 260, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (hv, _) =>
                    {
                        try
                        {
                            meta.HomeTeam = FirstNonEmptyText(TvToStr(hv.GetValueOrDefault("Name")), TvToStr(hv.GetValueOrDefault("ShortName")));
                            meta.HomeTeamUid = TvToLong(hv.GetValueOrDefault("UniqueId")) ?? 0;
                        }
                        catch { }
                        finally { subDone(); }
                    });
                }

                if (readAwayTeam)
                {
                    BindObjPropsWithContext(awayTeamRef, new List<string>(MatchAnalyticsProHelper.TeamResolveProps), 260, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (av, _) =>
                    {
                        try
                        {
                            meta.AwayTeam = FirstNonEmptyText(TvToStr(av.GetValueOrDefault("Name")), TvToStr(av.GetValueOrDefault("ShortName")));
                            meta.AwayTeamUid = TvToLong(av.GetValueOrDefault("UniqueId")) ?? 0;
                        }
                        catch { }
                        finally { subDone(); }
                    });
                }

                if (readPrevOpp)
                {
                    BindObjPropsWithContext(prevOppRef, new List<string>(MatchAnalyticsProHelper.TeamResolveProps), 240, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (ov, _) =>
                    {
                        try
                        {
                            string opp = FirstNonEmptyText(TvToStr(ov.GetValueOrDefault("Name")), TvToStr(ov.GetValueOrDefault("ShortName")));
                            if (!string.IsNullOrEmpty(opp)) meta.Opponent = opp;
                        }
                        catch { }
                        finally { subDone(); }
                    });
                }

                if (readComp)
                {
                    BindObjPropsWithContext(compRef, new List<string>(MatchAnalyticsProHelper.TeamResolveProps), 240, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (cv, _) =>
                    {
                        try
                        {
                            string cname = FirstNonEmptyText(TvToStr(cv.GetValueOrDefault("Name")), TvToStr(cv.GetValueOrDefault("ShortName")));
                            if (!string.IsNullOrEmpty(cname)) meta.Competition = cname;
                        }
                        catch { }
                        finally { subDone(); }
                    });
                }

                if (readPotm)
                {
                    BindObjPropsWithContext(potmRef, new List<string>(MatchAnalyticsProHelper.PersonResolveProps), 260, false, _cachedMgrRef, _cachedTeamRef, _cachedClubRef, (pv, _) =>
                    {
                        try
                        {
                            long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                            int dbIdx = ExtractCategoryDbIndex(potmRef, EntityCategory.Person);
                            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, "potm");
                            CacheEntity(refKey, potmRef);
                            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", potmRef);
                            string pname = FirstNonEmptyText(TvToStr(pv.GetValueOrDefault("Name")), TvToStr(pv.GetValueOrDefault("ShortName")));
                            if (!string.IsNullOrEmpty(pname)) meta.Potm = pname;
                            meta.PotmUid = uid;
                            meta.PotmRefKey = refKey;
                        }
                        catch { }
                        finally { subDone(); }
                    });
                }

                if (readFindings)
                {
                    MatchMapsReadKeyFindings(findingsTv, findings =>
                    {
                        if (findings != null && findings.Count > 0)
                            meta.KeyFindings = findings;
                        subDone();
                    });
                }
            }
            catch
            {
                completeOnce();
            }
        }

        private void MatchMapsReadKeyFindings(TypedValue findingsTv, Action<List<string>> onDone)
        {
            var results = new List<string>();
            try
            {
                var list = TryGetTypedList(findingsTv);
                if (list == null)
                {
                    string single = TvToStrOrDyn(findingsTv);
                    if (!string.IsNullOrWhiteSpace(single)) results.Add(single);
                    onDone(results);
                    return;
                }

                int count = Math.Min(list.Count, MatchAnalyticsProHelper.MaxKeyFindings);
                if (count == 0)
                {
                    onDone(results);
                    return;
                }

                var slots = new string[count];
                var props = new List<string>(MatchAnalyticsProHelper.FindingItemProps);
                BoundedAsyncWindow.Run(
                    count,
                    BoundedAsyncWindow.DefaultBindWindow,
                    (idx, finishSlot) =>
                    {
                        try
                        {
                            TypedValue elem = null;
                            try { elem = list[idx]; } catch { }
                            if (elem == null || elem.IsNull) { finishSlot(); return; }

                            string direct = TvToStrOrDyn(elem);
                            if (!string.IsNullOrWhiteSpace(direct))
                            {
                                slots[idx] = direct;
                                finishSlot();
                                return;
                            }

                            MatchMapsReadContainerProps(elem, props, 200, fv =>
                            {
                                try
                                {
                                    string text = FirstNonEmptyText(
                                        TvToStrOrDyn(fv.GetValueOrDefault("Text")),
                                        TvToStrOrDyn(fv.GetValueOrDefault("Description")),
                                        TvToStrOrDyn(fv.GetValueOrDefault("Summary")),
                                        TvToStrOrDyn(fv.GetValueOrDefault("Finding")),
                                        TvToStrOrDyn(fv.GetValueOrDefault("DisplayValue")),
                                        TvToStrOrDyn(fv.GetValueOrDefault("PropertyValue")),
                                        TvToStrOrDyn(fv.GetValueOrDefault("Title")),
                                        TvToStrOrDyn(fv.GetValueOrDefault("Body")));
                                    if (!string.IsNullOrWhiteSpace(text)) slots[idx] = text;
                                }
                                catch { }
                                finally { finishSlot(); }
                            });
                        }
                        catch { finishSlot(); }
                    },
                    () =>
                    {
                        for (int i = 0; i < slots.Length; i++)
                        {
                            if (!string.IsNullOrWhiteSpace(slots[i]))
                                results.Add(slots[i]);
                        }
                        onDone(results);
                    });
            }
            catch
            {
                onDone(results);
            }
        }

        private void MatchMapsReadShotMapBranch(TypedValue shotMapTv, Action<MatchMapsShotMapRecord> onDone)
        {
            var empty = MatchAnalyticsProHelper.NormalizeShotMapStats(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", null, null);
            if (!IsLiveTypedValue(shotMapTv))
            {
                onDone(empty);
                return;
            }

            try
            {
                var props = new List<string>(MatchAnalyticsProHelper.ShotMapProps);
                MatchMapsReadContainerProps(shotMapTv, props, 650, smVals =>
                {
                    try
                    {
                        double xg = TvToStatDouble(smVals.GetValueOrDefault("ExpectedGoals")) ?? 0.0;
                        int goals = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("Goals")) ?? 0);
                        int attempts = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("ShotAttempts")) ?? 0);
                        int onTarget = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("ShotsOnTarget")) ?? 0);
                        int saved = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("ShotsSaved")) ?? 0);
                        int blocked = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("ShotsBlocked")) ?? 0);
                        int missed = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("ShotsMissed")) ?? 0);
                        int withFeet = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("WithFeetShotType")) ?? 0);
                        int withHead = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("WithHeadShotType")) ?? 0);
                        int setPiece = (int)Math.Max(0, TvToStatLong(smVals.GetValueOrDefault("SetPieceShotType")) ?? 0);
                        string summary = TvToStrOrDyn(smVals.GetValueOrDefault("PerformanceSummaryExtended"));

                        var pitchTv = smVals.GetValueOrDefault("ShotLocationPitch");
                        if (!IsLiveTypedValue(pitchTv))
                        {
                            onDone(MatchAnalyticsProHelper.NormalizeShotMapStats(
                                xg, goals, attempts, onTarget, saved, blocked, missed,
                                withFeet, withHead, setPiece, summary, null, null));
                            return;
                        }

                        MatchMapsReadShotLocationPitch(pitchTv, (locations, assistZones) =>
                        {
                            onDone(MatchAnalyticsProHelper.NormalizeShotMapStats(
                                xg, goals, attempts, onTarget, saved, blocked, missed,
                                withFeet, withHead, setPiece, summary, locations, assistZones));
                        });
                    }
                    catch
                    {
                        onDone(empty);
                    }
                });
            }
            catch
            {
                onDone(empty);
            }
        }

        private void MatchMapsReadShotLocationPitch(
            TypedValue pitchTv,
            Action<List<MatchMapsShotLocationRecord>, MatchMapsAssistZonesRecord> onDone)
        {
            var locations = new List<MatchMapsShotLocationRecord>();
            var assistZones = new MatchMapsAssistZonesRecord();

            try
            {
                var directList = TryGetTypedList(pitchTv);
                if (directList != null && directList.Count > 0)
                {
                    MatchMapsParseShotLocationPoints(directList, pts => onDone(pts, assistZones));
                    return;
                }

                var pitchProps = new List<string>(MatchAnalyticsProHelper.ShotLocationPitchProps);
                MatchMapsReadContainerProps(pitchTv, pitchProps, 260, pv =>
                {
                    try
                    {
                        assistZones.InsideBox = (int)Math.Max(0, TvToStatLong(pv.GetValueOrDefault("AssistLocationInsideBox")) ?? 0);
                        assistZones.OutsideBoxCentral = (int)Math.Max(0, TvToStatLong(pv.GetValueOrDefault("AssistLocationOutsideBoxCentral")) ?? 0);
                        assistZones.OutsideBoxLeft = (int)Math.Max(0, TvToStatLong(pv.GetValueOrDefault("AssistLocationOutsideBoxLeft")) ?? 0);
                        assistZones.OutsideBoxRight = (int)Math.Max(0, TvToStatLong(pv.GetValueOrDefault("AssistLocationOutsideBoxRight")) ?? 0);
                        assistZones.OwnHalf = (int)Math.Max(0, TvToStatLong(pv.GetValueOrDefault("AssistLocationOwnHalf")) ?? 0);

                        string[] listKeys = new[] { "DataPoints", "Points", "ShotLocations", "Locations", "Items", "Shots", "ShotLocationDataPoints" };
                        Il2CppSystem.Collections.Generic.List<TypedValue> pointList = null;
                        for (int i = 0; i < listKeys.Length; i++)
                        {
                            pointList = TryGetTypedList(pv.GetValueOrDefault(listKeys[i]));
                            if (pointList != null && pointList.Count > 0) break;
                        }

                        if (pointList != null && pointList.Count > 0)
                        {
                            MatchMapsParseShotLocationPoints(pointList, pts => onDone(pts, assistZones));
                            return;
                        }

                        var zoneMappings = new (string key, string zoneId, string label)[]
                        {
                            ("SixYardBox", "six_yard", "Vòng 5m50"),
                            ("PenaltyArea", "penalty_box", "Vòng cấm 16m50"),
                            ("PenaltyBox", "penalty_box", "Vòng cấm 16m50"),
                            ("InsideBox", "inside_box", "Trong vòng cấm"),
                            ("OutsideBox", "outside_box", "Ngoài vòng cấm"),
                            ("OutsideBoxCentral", "outside_central", "Trung lộ ngoài vòng cấm"),
                            ("OutsideBoxLeft", "outside_left", "Cánh trái ngoài vòng cấm"),
                            ("OutsideBoxRight", "outside_right", "Cánh phải ngoài vòng cấm"),
                            ("OwnHalf", "own_half", "Sân nhà")
                        };

                        var seenZones = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                        for (int i = 0; i < zoneMappings.Length; i++)
                        {
                            var zm = zoneMappings[i];
                            if (seenZones.Contains(zm.zoneId)) continue;
                            var zTv = pv.GetValueOrDefault(zm.key);
                            if (zTv == null || zTv.IsNull) continue;
                            long? cnt = TvToStatLong(zTv);
                            if (cnt.HasValue && cnt.Value > 0)
                            {
                                seenZones.Add(zm.zoneId);
                                locations.Add(new MatchMapsShotLocationRecord
                                {
                                    Zone = zm.zoneId,
                                    Label = zm.label,
                                    Count = (int)cnt.Value,
                                    Xg = 0.0
                                });
                            }
                        }

                        onDone(locations, assistZones);
                    }
                    catch
                    {
                        onDone(locations, assistZones);
                    }
                });
            }
            catch
            {
                onDone(locations, assistZones);
            }
        }

        private void MatchMapsParseShotLocationPoints(
            Il2CppSystem.Collections.Generic.List<TypedValue> list,
            Action<List<MatchMapsShotLocationRecord>> onDone)
        {
            int count = Math.Min(list != null ? list.Count : 0, MatchAnalyticsProHelper.MaxShotLocations);
            if (count == 0)
            {
                onDone(new List<MatchMapsShotLocationRecord>());
                return;
            }

            var slots = new MatchMapsShotLocationRecord[count];
            var ptProps = new List<string>(MatchAnalyticsProHelper.ShotLocationPointProps);
            BoundedAsyncWindow.Run(
                count,
                BoundedAsyncWindow.DefaultBindWindow,
                (idx, finishSlot) =>
                {
                    try
                    {
                        TypedValue elem = null;
                        try { elem = list[idx]; } catch { }
                        if (!IsLiveTypedValue(elem)) { finishSlot(); return; }

                        MatchMapsReadContainerProps(elem, ptProps, 200, dv =>
                        {
                            try
                            {
                                string zoneType = TvToStrOrDyn(dv.GetValueOrDefault("ShotLocationType"));
                                long statVal = TvToStatLong(dv.GetValueOrDefault("SubjectStatValue")) ?? 1;
                                double xgVal = TvToStatDouble(dv.GetValueOrDefault("XgValue")) ?? 0.0;
                                double? rawX = TvToStatDouble(dv.GetValueOrDefault("X")) ?? TvToStatDouble(dv.GetValueOrDefault("PosX"));
                                double? rawY = TvToStatDouble(dv.GetValueOrDefault("Y")) ?? TvToStatDouble(dv.GetValueOrDefault("PosY"));
                                bool isGoal = TvToBool(dv.GetValueOrDefault("IsGoal"));
                                string outcomeRaw = TvToStrOrDyn(dv.GetValueOrDefault("Outcome"));
                                long? minute = TvToStatLong(dv.GetValueOrDefault("Minute"));
                                string playerName = FirstNonEmptyText(
                                    TvToStrOrDyn(dv.GetValueOrDefault("PlayerName")),
                                    TvToStrOrDyn(dv.GetValueOrDefault("Name")));

                                bool hasX;
                                bool hasY;
                                double nx = MatchAnalyticsProHelper.NormalizePitchCoord(rawX, out hasX);
                                double ny = MatchAnalyticsProHelper.NormalizePitchCoord(rawY, out hasY);

                                slots[idx] = new MatchMapsShotLocationRecord
                                {
                                    Zone = !string.IsNullOrWhiteSpace(zoneType) ? zoneType : $"zone_{MiniJson.Num(idx + 1)}",
                                    Label = !string.IsNullOrWhiteSpace(zoneType) ? zoneType : $"Khu vực #{MiniJson.Num(idx + 1)}",
                                    Count = (int)Math.Max(0, statVal),
                                    Xg = Math.Round(MatchAnalyticsProHelper.ClampCoord(xgVal, 0.0, 10.0), 2),
                                    X = hasX ? (double?)nx : null,
                                    Y = hasY ? (double?)ny : null,
                                    Outcome = !string.IsNullOrWhiteSpace(outcomeRaw) || isGoal
                                        ? MatchAnalyticsProHelper.NormalizeShotOutcome(outcomeRaw, isGoal)
                                        : "",
                                    Minute = minute.HasValue && minute.Value >= 0 ? (int?)minute.Value : null,
                                    PlayerName = playerName
                                };
                            }
                            catch { }
                            finally { finishSlot(); }
                        });
                    }
                    catch { finishSlot(); }
                },
                () =>
                {
                    var listOut = new List<MatchMapsShotLocationRecord>(count);
                    for (int i = 0; i < slots.Length; i++)
                    {
                        if (slots[i] != null) listOut.Add(slots[i]);
                    }
                    onDone(listOut);
                });
        }

        private sealed class MatchMapsRawPassCombo
        {
            public string PeerName = "";
            public long PeerUid;
            public InteropReference PeerRef;
            public int Count;
            public double Size;
            public double ColorScale;
        }

        private sealed class MatchMapsRawPassPlayer
        {
            public long Uid;
            public string Name = "";
            public string Position = "";
            public int SquadNumber;
            public InteropReference PersonRef;
            public double? RawX;
            public double? RawY;
            public int Passes;
            public int TotalCombinations;
            public double PassMapSize;
            public double CompletionPct;
            public double Rating;
            public bool IsSub;
            public List<MatchMapsRawPassCombo> Combos = new List<MatchMapsRawPassCombo>();
        }

        private void MatchMapsReadPassMapBranch(TypedValue passMapTv, string sidePrefix, Action<MatchMapsPassMapRecord> onDone)
        {
            var empty = new MatchMapsPassMapRecord();
            int doneFlag = 0;
            Action<MatchMapsPassMapRecord> completeOnce = rec =>
            {
                if (Interlocked.Exchange(ref doneFlag, 1) == 0)
                    onDone(rec);
            };

            if (!IsLiveTypedValue(passMapTv))
            {
                completeOnce(empty);
                return;
            }

            try
            {
                var props = new List<string>(MatchAnalyticsProHelper.PassMapProps);
                MatchMapsReadContainerProps(passMapTv, props, 650, pmVals =>
                {
                    try
                    {
                        string playersIncluded = TvToStrOrDyn(pmVals.GetValueOrDefault("PlayersIncludedString"));
                        var completionTv = pmVals.GetValueOrDefault("PassCompletionData");
                        var playerList = TryGetTypedList(pmVals.GetValueOrDefault("SubjectTeamPlayerData"));
                        int playerCount = Math.Min(playerList != null ? playerList.Count : 0, MatchAnalyticsProHelper.MaxPassPlayers);

                        double teamCompletionPct = 0.0;
                        var rawPlayers = new MatchMapsRawPassPlayer[playerCount];

                        int subBranches = 2;
                        Action onSubDone = () =>
                        {
                            if (Interlocked.Decrement(ref subBranches) != 0) return;
                            try
                            {
                                MatchMapsFinalizePassMap(rawPlayers, teamCompletionPct, playersIncluded, sidePrefix, completeOnce);
                            }
                            catch
                            {
                                completeOnce(empty);
                            }
                        };

                        // Sub 1: PassCompletionData
                        if (IsLiveTypedValue(completionTv))
                        {
                            double? directPct = TvToStatDouble(completionTv);
                            if (directPct.HasValue)
                            {
                                teamCompletionPct = directPct.Value;
                                onSubDone();
                            }
                            else
                            {
                                MatchMapsReadContainerProps(completionTv, new List<string>(MatchAnalyticsProHelper.PassCompletionDataProps), 220, cdVals =>
                                {
                                    try
                                    {
                                        double? pct = TvToStatDouble(cdVals.GetValueOrDefault("PassCompletionPercentage"))
                                            ?? TvToStatDouble(cdVals.GetValueOrDefault("Percentage"))
                                            ?? TvToStatDouble(cdVals.GetValueOrDefault("SubjectStatValue"))
                                            ?? TvToStatDouble(cdVals.GetValueOrDefault("PropertyValue"))
                                            ?? TvToStatDouble(cdVals.GetValueOrDefault("Value"))
                                            ?? TvToStatDouble(cdVals.GetValueOrDefault("DisplayValue"));
                                        if (pct.HasValue)
                                        {
                                            teamCompletionPct = pct.Value;
                                        }
                                        else
                                        {
                                            long? comp = TvToStatLong(cdVals.GetValueOrDefault("PassesCompleted")) ?? TvToStatLong(cdVals.GetValueOrDefault("Completed"));
                                            long? att = TvToStatLong(cdVals.GetValueOrDefault("PassAttempts")) ?? TvToStatLong(cdVals.GetValueOrDefault("Attempted"));
                                            if (comp.HasValue && att.HasValue && att.Value > 0)
                                                teamCompletionPct = (comp.Value * 100.0) / att.Value;
                                        }
                                    }
                                    catch { }
                                    finally { onSubDone(); }
                                });
                            }
                        }
                        else
                        {
                            onSubDone();
                        }

                        // Sub 2: SubjectTeamPlayerData entries
                        if (playerCount == 0)
                        {
                            onSubDone();
                            return;
                        }

                        var playerItemProps = new List<string>(MatchAnalyticsProHelper.PassMapPlayerProps);
                        var matchDataProps = new List<string>(MatchAnalyticsProHelper.PassPlayerMatchDataProps);
                        var comboProps = new List<string>(MatchAnalyticsProHelper.PassCombinationProps);

                        BoundedAsyncWindow.Run(
                            playerCount,
                            BoundedAsyncWindow.DefaultBindWindow,
                            (idx, finishSlot) =>
                            {
                                try
                                {
                                    TypedValue elem = null;
                                    try { elem = playerList[idx]; } catch { }
                                    if (!IsLiveTypedValue(elem)) { finishSlot(); return; }

                                    MatchMapsReadContainerProps(elem, playerItemProps, 380, pVals =>
                                    {
                                        try
                                        {
                                            var rp = new MatchMapsRawPassPlayer
                                            {
                                                Name = FirstNonEmptyText(TvToStrOrDyn(pVals.GetValueOrDefault("Name")), TvToStrOrDyn(pVals.GetValueOrDefault("PlayerName"))),
                                                Uid = TvToStatLong(pVals.GetValueOrDefault("UniqueId")) ?? 0,
                                                Position = FirstNonEmptyText(TvToStrOrDyn(pVals.GetValueOrDefault("Position")), TvToStrOrDyn(pVals.GetValueOrDefault("PositionShort"))),
                                                SquadNumber = (int)(TvToStatLong(pVals.GetValueOrDefault("SquadNumber")) ?? 0),
                                                PersonRef = AsLiveRef(pVals.GetValueOrDefault("Player")) ?? AsLiveRef(pVals.GetValueOrDefault("Person")),
                                                RawX = TvToStatDouble(pVals.GetValueOrDefault("X")) ?? TvToStatDouble(pVals.GetValueOrDefault("AvgX")) ?? TvToStatDouble(pVals.GetValueOrDefault("PosX")),
                                                RawY = TvToStatDouble(pVals.GetValueOrDefault("Y")) ?? TvToStatDouble(pVals.GetValueOrDefault("AvgY")) ?? TvToStatDouble(pVals.GetValueOrDefault("PosY")),
                                                Passes = (int)Math.Max(0, TvToStatLong(pVals.GetValueOrDefault("Passes")) ?? TvToStatLong(pVals.GetValueOrDefault("Touches")) ?? 0),
                                                TotalCombinations = (int)Math.Max(0, TvToStatLong(pVals.GetValueOrDefault("TotalPassCombinations")) ?? 0),
                                                PassMapSize = TvToStatDouble(pVals.GetValueOrDefault("PassMapSize")) ?? 0.0,
                                                CompletionPct = TvToStatDouble(pVals.GetValueOrDefault("PassCompletionPercentage")) ?? 0.0,
                                                Rating = TvToStatDouble(pVals.GetValueOrDefault("Rating")) ?? 0.0
                                            };

                                            var matchDataTv = pVals.GetValueOrDefault("PlayerMatchData");
                                            var combosList = TryGetTypedList(pVals.GetValueOrDefault("PassCombinations"));
                                            bool needMatchData = IsLiveTypedValue(matchDataTv);
                                            int comboCount = Math.Min(combosList != null ? combosList.Count : 0, MatchAnalyticsProHelper.MaxPassCombinationsPerPlayer);

                                            int innerPending = (needMatchData ? 1 : 0) + (comboCount > 0 ? 1 : 0);
                                            if (innerPending == 0)
                                            {
                                                rawPlayers[idx] = rp;
                                                finishSlot();
                                                return;
                                            }

                                            Action innerDone = () =>
                                            {
                                                if (Interlocked.Decrement(ref innerPending) == 0)
                                                {
                                                    rawPlayers[idx] = rp;
                                                    finishSlot();
                                                }
                                            };

                                            if (needMatchData)
                                            {
                                                MatchMapsReadContainerProps(matchDataTv, matchDataProps, 380, mdVals =>
                                                {
                                                    try
                                                    {
                                                        if (rp.PersonRef == null)
                                                            rp.PersonRef = AsLiveRef(mdVals.GetValueOrDefault("Player")) ?? AsLiveRef(mdVals.GetValueOrDefault("Person"));
                                                        if (string.IsNullOrEmpty(rp.Name))
                                                            rp.Name = FirstNonEmptyText(TvToStrOrDyn(mdVals.GetValueOrDefault("Name")), TvToStrOrDyn(mdVals.GetValueOrDefault("PlayerName")));
                                                        if (rp.Uid <= 0)
                                                            rp.Uid = TvToStatLong(mdVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                        if (string.IsNullOrEmpty(rp.Position))
                                                            rp.Position = FirstNonEmptyText(
                                                                TvToStrOrDyn(mdVals.GetValueOrDefault("TacticalPosition")),
                                                                TvToStrOrDyn(mdVals.GetValueOrDefault("Position")),
                                                                TvToStrOrDyn(mdVals.GetValueOrDefault("PositionShort")),
                                                                TvToStrOrDyn(mdVals.GetValueOrDefault("PositionCombinedString")),
                                                                TvToStrOrDyn(mdVals.GetValueOrDefault("NaturalPositionShortString")));
                                                        if (rp.SquadNumber <= 0)
                                                            rp.SquadNumber = (int)(TvToStatLong(mdVals.GetValueOrDefault("SquadNumber")) ?? 0);
                                                        if (!rp.RawX.HasValue)
                                                            rp.RawX = TvToStatDouble(mdVals.GetValueOrDefault("AvgX")) ?? TvToStatDouble(mdVals.GetValueOrDefault("X")) ?? TvToStatDouble(mdVals.GetValueOrDefault("PosX"));
                                                        if (!rp.RawY.HasValue)
                                                            rp.RawY = TvToStatDouble(mdVals.GetValueOrDefault("AvgY")) ?? TvToStatDouble(mdVals.GetValueOrDefault("Y")) ?? TvToStatDouble(mdVals.GetValueOrDefault("PosY"));

                                                        long? mdPasses = TvToStatLong(mdVals.GetValueOrDefault("PassesCompleted"))
                                                            ?? TvToStatLong(mdVals.GetValueOrDefault("PassCompleted"))
                                                            ?? TvToStatLong(mdVals.GetValueOrDefault("Passes"))
                                                            ?? TvToStatLong(mdVals.GetValueOrDefault("PassAttempts"))
                                                            ?? TvToStatLong(mdVals.GetValueOrDefault("PassesAttempted"))
                                                            ?? TvToStatLong(mdVals.GetValueOrDefault("Touches"));
                                                        if (mdPasses.HasValue && mdPasses.Value > rp.Passes)
                                                            rp.Passes = (int)mdPasses.Value;

                                                        double? mdPct = TvToStatDouble(mdVals.GetValueOrDefault("PassCompletionPercentage"));
                                                        if (mdPct.HasValue && rp.CompletionPct <= 0.0)
                                                            rp.CompletionPct = mdPct.Value;

                                                        double? mdRating = TvToStatDouble(mdVals.GetValueOrDefault("Rating")) ?? TvToStatDouble(mdVals.GetValueOrDefault("MatchRating"));
                                                        if (mdRating.HasValue && mdRating.Value > 0.0)
                                                            rp.Rating = mdRating.Value;

                                                        if (IsLiveTypedValue(mdVals.GetValueOrDefault("IsSub")))
                                                            rp.IsSub = TvToBool(mdVals.GetValueOrDefault("IsSub"));
                                                    }
                                                    catch { }
                                                    finally { innerDone(); }
                                                });
                                            }

                                            if (comboCount > 0)
                                            {
                                                var comboSlots = new MatchMapsRawPassCombo[comboCount];
                                                BoundedAsyncWindow.Run(
                                                    comboCount,
                                                    BoundedAsyncWindow.DefaultBindWindow,
                                                    (cIdx, finishCombo) =>
                                                    {
                                                        try
                                                        {
                                                            TypedValue cTv = null;
                                                            try { cTv = combosList[cIdx]; } catch { }
                                                            if (!IsLiveTypedValue(cTv)) { finishCombo(); return; }

                                                            MatchMapsReadContainerProps(cTv, comboProps, 180, cVals =>
                                                            {
                                                                try
                                                                {
                                                                    var peerTv = cVals.GetValueOrDefault("Player") ?? cVals.GetValueOrDefault("Person");
                                                                    var peerRef = AsLiveRef(peerTv);
                                                                    string peerName = FirstNonEmptyText(
                                                                        TvToStrOrDyn(cVals.GetValueOrDefault("Name")),
                                                                        TvToStrOrDyn(cVals.GetValueOrDefault("PlayerName")),
                                                                        peerRef == null ? TvToStrOrDyn(peerTv) : "");
                                                                    long peerUid = TvToStatLong(cVals.GetValueOrDefault("UniqueId")) ?? 0;
                                                                    double size = TvToStatDouble(cVals.GetValueOrDefault("PassMapSize")) ?? 0.0;
                                                                    double colorScale = TvToStatDouble(cVals.GetValueOrDefault("PassMapColourScale")) ?? 0.0;
                                                                    int cnt = (int)Math.Max(0, TvToStatLong(cVals.GetValueOrDefault("Count"))
                                                                        ?? TvToStatLong(cVals.GetValueOrDefault("Passes"))
                                                                        ?? TvToStatLong(cVals.GetValueOrDefault("Weight"))
                                                                        ?? 0);
                                                                    if (cnt == 0 && size > 0.0)
                                                                        cnt = size <= 1.0 ? Math.Max(1, (int)Math.Round(size * 14.0)) : Math.Max(1, (int)Math.Round(size));

                                                                    if (cnt > 0 || size > 0.0)
                                                                    {
                                                                        comboSlots[cIdx] = new MatchMapsRawPassCombo
                                                                        {
                                                                            PeerRef = peerRef,
                                                                            PeerName = peerName,
                                                                            PeerUid = peerUid,
                                                                            Count = cnt,
                                                                            Size = size,
                                                                            ColorScale = colorScale
                                                                        };
                                                                    }
                                                                }
                                                                catch { }
                                                                finally { finishCombo(); }
                                                            });
                                                        }
                                                        catch { finishCombo(); }
                                                    },
                                                    () =>
                                                    {
                                                        for (int k = 0; k < comboSlots.Length; k++)
                                                        {
                                                            if (comboSlots[k] != null) rp.Combos.Add(comboSlots[k]);
                                                        }
                                                        innerDone();
                                                    });
                                            }
                                        }
                                        catch { finishSlot(); }
                                    });
                                }
                                catch { finishSlot(); }
                            },
                            onSubDone);
                    }
                    catch
                    {
                        completeOnce(empty);
                    }
                });
            }
            catch
            {
                completeOnce(empty);
            }
        }

        private void MatchMapsFinalizePassMap(
            MatchMapsRawPassPlayer[] rawPlayers,
            double teamCompletionPct,
            string playersIncluded,
            string sidePrefix,
            Action<MatchMapsPassMapRecord> onDone)
        {
            var validPlayers = new List<MatchMapsRawPassPlayer>();
            if (rawPlayers != null)
            {
                for (int i = 0; i < rawPlayers.Length; i++)
                {
                    if (rawPlayers[i] != null) validPlayers.Add(rawPlayers[i]);
                }
            }

            if (validPlayers.Count == 0)
            {
                double safeEmptyPct = teamCompletionPct > 0.0 && teamCompletionPct <= 1.0 ? teamCompletionPct * 100.0 : teamCompletionPct;
                onDone(new MatchMapsPassMapRecord
                {
                    CompletionPct = Math.Round(MatchAnalyticsProHelper.ClampCoord(safeEmptyPct, 0.0, 100.0), 1),
                    PlayersIncluded = MiniJson.CleanRichText(playersIncluded ?? "")
                });
                return;
            }

            // Collect deduplicated Person InteropReferences (from nodes + combo peers)
            var refsByDbIdx = new Dictionary<int, InteropReference>();
            var fallbackRefs = new List<InteropReference>();
            Action<InteropReference> registerPersonRef = pref =>
            {
                if (pref == null) return;
                int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                if (dbIdx >= 0)
                {
                    if (!refsByDbIdx.ContainsKey(dbIdx)) refsByDbIdx[dbIdx] = pref;
                }
                else if (fallbackRefs.Count < 24)
                {
                    fallbackRefs.Add(pref);
                }
            };

            for (int i = 0; i < validPlayers.Count; i++)
            {
                registerPersonRef(validPlayers[i].PersonRef);
                for (int j = 0; j < validPlayers[i].Combos.Count; j++)
                    registerPersonRef(validPlayers[i].Combos[j].PeerRef);
            }

            var toResolve = new List<(int dbIdx, InteropReference pref)>();
            foreach (var kv in refsByDbIdx)
                toResolve.Add((kv.Key, kv.Value));
            for (int i = 0; i < fallbackRefs.Count; i++)
                toResolve.Add((-1 - i, fallbackRefs[i]));

            var resolvedByDbIdx = new Dictionary<int, MatchMapsPersonMeta>();
            var resolvedByRef = new Dictionary<InteropReference, MatchMapsPersonMeta>();

            Action buildOutput = () =>
            {
                var nodes = new List<MatchMapsPassNodeRecord>(validPlayers.Count);
                var nodeIdByDbIdx = new Dictionary<int, string>();
                var nodeIdByUid = new Dictionary<long, string>();
                var nodeIdByName = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                var nodeNameById = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

                for (int i = 0; i < validPlayers.Count; i++)
                {
                    var rp = validPlayers[i];
                    MatchMapsPersonMeta pMeta = null;
                    int dbIdx = rp.PersonRef != null ? ExtractCategoryDbIndex(rp.PersonRef, EntityCategory.Person) : -1;
                    if (dbIdx >= 0) resolvedByDbIdx.TryGetValue(dbIdx, out pMeta);
                    else if (rp.PersonRef != null) resolvedByRef.TryGetValue(rp.PersonRef, out pMeta);

                    long uid = rp.Uid > 0 ? rp.Uid : (pMeta != null ? pMeta.Uid : 0);
                    string refKey = pMeta != null ? pMeta.RefKey : "";
                    string name = FirstNonEmptyText(rp.Name, pMeta != null ? pMeta.Name : "", $"Cầu thủ #{MiniJson.Num(i + 1)}");
                    string pos = FirstNonEmptyText(rp.Position, pMeta != null ? pMeta.Position : "");
                    int squadNo = rp.SquadNumber > 0 ? rp.SquadNumber : (pMeta != null ? pMeta.SquadNumber : 0);
                    string nodeId = uid > 0
                        ? $"{sidePrefix}_{MiniJson.Num(uid)}"
                        : (dbIdx >= 0 ? $"{sidePrefix}_db_{MiniJson.Num(dbIdx)}" : $"{sidePrefix}_slot_{MiniJson.Num(i + 1)}");

                    var node = MatchAnalyticsProHelper.NormalizePassMapNode(
                        nodeId,
                        uid,
                        refKey,
                        name,
                        pos,
                        squadNo,
                        rp.RawX,
                        rp.RawY,
                        rp.Passes,
                        rp.TotalCombinations,
                        rp.PassMapSize,
                        rp.CompletionPct,
                        rp.Rating,
                        rp.IsSub,
                        i,
                        validPlayers.Count);

                    nodes.Add(node);
                    if (dbIdx >= 0) nodeIdByDbIdx[dbIdx] = node.Id;
                    if (uid > 0) nodeIdByUid[uid] = node.Id;
                    if (!string.IsNullOrEmpty(node.Name)) nodeIdByName[node.Name] = node.Id;
                    nodeNameById[node.Id] = node.Name;
                }

                var rawLinks = new List<MatchMapsPassLinkRecord>();
                for (int i = 0; i < validPlayers.Count; i++)
                {
                    var rp = validPlayers[i];
                    string fromId = nodes[i].Id;
                    string fromName = nodes[i].Name;

                    for (int j = 0; j < rp.Combos.Count; j++)
                    {
                        var combo = rp.Combos[j];
                        string toId = "";
                        string toName = combo.PeerName ?? "";

                        if (combo.PeerRef != null)
                        {
                            int peerDbIdx = ExtractCategoryDbIndex(combo.PeerRef, EntityCategory.Person);
                            if (peerDbIdx >= 0 && nodeIdByDbIdx.TryGetValue(peerDbIdx, out var matchedId))
                            {
                                toId = matchedId;
                            }
                            else if (peerDbIdx >= 0 && resolvedByDbIdx.TryGetValue(peerDbIdx, out var pm))
                            {
                                if (pm.Uid > 0 && nodeIdByUid.TryGetValue(pm.Uid, out var byUid)) toId = byUid;
                                else if (!string.IsNullOrEmpty(pm.Name) && nodeIdByName.TryGetValue(pm.Name, out var byNm)) toId = byNm;
                                if (string.IsNullOrEmpty(toName)) toName = pm.Name;
                            }
                        }

                        if (string.IsNullOrEmpty(toId) && combo.PeerUid > 0 && nodeIdByUid.TryGetValue(combo.PeerUid, out var uidHit))
                            toId = uidHit;
                        if (string.IsNullOrEmpty(toId) && !string.IsNullOrEmpty(toName) && nodeIdByName.TryGetValue(toName, out var nmHit))
                            toId = nmHit;

                        if (string.IsNullOrEmpty(toId)) continue;
                        if (nodeNameById.TryGetValue(toId, out var resolvedTargetName)) toName = resolvedTargetName;

                        rawLinks.Add(new MatchMapsPassLinkRecord
                        {
                            From = fromId,
                            To = toId,
                            FromName = fromName,
                            ToName = toName,
                            Count = combo.Count,
                            Size = combo.Size,
                            ColorScale = combo.ColorScale
                        });
                    }
                }

                var normalizedLinks = MatchAnalyticsProHelper.NormalizePassMapLinks(rawLinks);

                // Ensure team completionPct falls back to weighted node average if PassCompletionData was empty
                double finalTeamPct = teamCompletionPct;
                if (finalTeamPct > 0.0 && finalTeamPct <= 1.0) finalTeamPct *= 100.0;
                if (finalTeamPct <= 0.0 && nodes.Count > 0)
                {
                    double sumPct = 0.0;
                    int cntPct = 0;
                    for (int i = 0; i < nodes.Count; i++)
                    {
                        if (nodes[i].CompletionPct > 0.0)
                        {
                            sumPct += nodes[i].CompletionPct;
                            cntPct++;
                        }
                    }
                    if (cntPct > 0) finalTeamPct = sumPct / cntPct;
                }

                onDone(new MatchMapsPassMapRecord
                {
                    Players = nodes,
                    Links = normalizedLinks,
                    CompletionPct = Math.Round(MatchAnalyticsProHelper.ClampCoord(finalTeamPct, 0.0, 100.0), 1),
                    PlayersIncluded = MiniJson.CleanRichText(playersIncluded ?? "")
                });
            };

            if (toResolve.Count == 0)
            {
                buildOutput();
                return;
            }

            var resolveLock = new object();
            var personProps = new List<string>(MatchAnalyticsProHelper.PersonResolveProps);
            BoundedAsyncWindow.Run(
                toResolve.Count,
                BoundedAsyncWindow.DefaultBindWindow,
                (idx, finishSlot) =>
                {
                    var item = toResolve[idx];
                    try
                    {
                        BindObjPropsWithContext(
                            item.pref,
                            personProps,
                            260,
                            false,
                            _cachedMgrRef,
                            _cachedTeamRef,
                            _cachedClubRef,
                            (pv, _) =>
                            {
                                try
                                {
                                    long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                    int realDbIdx = ExtractCategoryDbIndex(item.pref, EntityCategory.Person);
                                    string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, realDbIdx, $"mmp_{sidePrefix}_{MiniJson.Num(idx)}");
                                    CacheEntity(refKey, item.pref);
                                    if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", item.pref);

                                    var meta = new MatchMapsPersonMeta
                                    {
                                        Uid = uid,
                                        RefKey = refKey,
                                        Name = FirstNonEmptyText(TvToStr(pv.GetValueOrDefault("Name")), TvToStr(pv.GetValueOrDefault("ShortName"))),
                                        Position = FirstNonEmptyText(TvToStr(pv.GetValueOrDefault("PositionCombinedString")), TvToStr(pv.GetValueOrDefault("NaturalPositionShortString"))),
                                        SquadNumber = (int)(TvToStatLong(pv.GetValueOrDefault("SquadNumber")) ?? 0)
                                    };
                                    lock (resolveLock)
                                    {
                                        if (item.dbIdx >= 0) resolvedByDbIdx[item.dbIdx] = meta;
                                        else resolvedByRef[item.pref] = meta;
                                    }
                                }
                                catch { }
                                finally { finishSlot(); }
                            });
                    }
                    catch { finishSlot(); }
                },
                buildOutput);
        }

        private void MatchMapsReadActionZonesAndHeatBranch(
            TypedValue actionZonesTv,
            TypedValue heatHomeListTv,
            TypedValue heatAwayListTv,
            TypedValue homeHeatMapTv,
            TypedValue awayHeatMapTv,
            TypedValue pitchStatsTv,
            Action<MatchMapsActionZonesRecord, List<MatchMapsHeatPlayerRecord>> onDone)
        {
            var azRecord = new MatchMapsActionZonesRecord();
            var homeHeatPlayers = new List<MatchMapsHeatPlayerRecord>();
            var awayHeatPlayers = new List<MatchMapsHeatPlayerRecord>();
            var pitchRatingsByName = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);

            int pending = 4;
            Action finishSub = () =>
            {
                if (Interlocked.Decrement(ref pending) != 0) return;
                try
                {
                    var allHeat = new List<MatchMapsHeatPlayerRecord>(homeHeatPlayers.Count + awayHeatPlayers.Count);
                    for (int i = 0; i < homeHeatPlayers.Count; i++)
                    {
                        var hp = homeHeatPlayers[i];
                        if (hp.Rating <= 0.0 && !string.IsNullOrEmpty(hp.Name) && pitchRatingsByName.TryGetValue(hp.Name, out double rVal))
                            hp.Rating = rVal;
                        allHeat.Add(hp);
                    }
                    for (int i = 0; i < awayHeatPlayers.Count; i++)
                    {
                        var hp = awayHeatPlayers[i];
                        if (hp.Rating <= 0.0 && !string.IsNullOrEmpty(hp.Name) && pitchRatingsByName.TryGetValue(hp.Name, out double rVal))
                            hp.Rating = rVal;
                        allHeat.Add(hp);
                    }
                    onDone(azRecord, allHeat);
                }
                catch
                {
                    onDone(azRecord, new List<MatchMapsHeatPlayerRecord>());
                }
            };

            // 1. ActionZonesVisualisation
            if (IsLiveTypedValue(actionZonesTv))
            {
                int azBranchDoneFlag = 0;
                Action finishAzBranchOnce = () =>
                {
                    if (Interlocked.Exchange(ref azBranchDoneFlag, 1) == 0)
                        finishSub();
                };

                MatchMapsReadContainerProps(actionZonesTv, new List<string>(MatchAnalyticsProHelper.ActionZonesProps), 550, azVals =>
                {
                    try
                    {
                        azRecord.Summary = TvToStrOrDyn(azVals.GetValueOrDefault("PerformanceSummary"));
                        var hZoneTv = azVals.GetValueOrDefault("HomeTeamActionZonesData");
                        var aZoneTv = azVals.GetValueOrDefault("AwayTeamActionZonesData");

                        int azSub = 2;
                        Action azSubDone = () =>
                        {
                            if (Interlocked.Decrement(ref azSub) == 0) finishAzBranchOnce();
                        };

                        MatchMapsReadSingleActionZones(hZoneTv, (d, m, a) =>
                        {
                            azRecord.HomeDef = d;
                            azRecord.HomeMid = m;
                            azRecord.HomeAtt = a;
                            azSubDone();
                        });

                        MatchMapsReadSingleActionZones(aZoneTv, (d, m, a) =>
                        {
                            azRecord.AwayDef = d;
                            azRecord.AwayMid = m;
                            azRecord.AwayAtt = a;
                            azSubDone();
                        });
                    }
                    catch { finishAzBranchOnce(); }
                });
            }
            else
            {
                finishSub();
            }

            // 2. HeatMapHomeTeamPlayerList
            MatchMapsReadHeatPlayerList(heatHomeListTv, "home", list =>
            {
                if (list != null) homeHeatPlayers = list;
                finishSub();
            });

            // 3. HeatMapAwayTeamPlayerList
            MatchMapsReadHeatPlayerList(heatAwayListTv, "away", list =>
            {
                if (list != null) awayHeatPlayers = list;
                finishSub();
            });

            // 4. Optional PlayerMatchStatsOnPitch rating enrichment
            // (Note: never assign team-wide HomeHeatMap/AwayHeatMap grids onto individual player[0] / GK)
            MatchMapsReadPitchRatings(pitchStatsTv, ratings =>
            {
                if (ratings != null)
                {
                    foreach (var kv in ratings)
                        pitchRatingsByName[kv.Key] = kv.Value;
                }
                finishSub();
            });
        }

        private void MatchMapsReadPitchRatings(TypedValue pitchStatsTv, Action<Dictionary<string, double>> onDone)
        {
            var map = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            var list = TryGetTypedList(pitchStatsTv);
            int count = Math.Min(list != null ? list.Count : 0, MatchAnalyticsProHelper.MaxHeatMapPlayers);
            if (count == 0)
            {
                onDone(map);
                return;
            }

            var syncLock = new object();
            var props = new List<string> { "Name", "PlayerName", "Rating", "MatchRating" };
            BoundedAsyncWindow.Run(
                count,
                BoundedAsyncWindow.DefaultBindWindow,
                (idx, finishSlot) =>
                {
                    try
                    {
                        TypedValue elem = null;
                        try { elem = list[idx]; } catch { }
                        if (!IsLiveTypedValue(elem)) { finishSlot(); return; }

                        MatchMapsReadContainerProps(elem, props, 180, sv =>
                        {
                            try
                            {
                                string nm = FirstNonEmptyText(TvToStrOrDyn(sv.GetValueOrDefault("Name")), TvToStrOrDyn(sv.GetValueOrDefault("PlayerName")));
                                double? rt = TvToStatDouble(sv.GetValueOrDefault("Rating")) ?? TvToStatDouble(sv.GetValueOrDefault("MatchRating"));
                                if (!string.IsNullOrEmpty(nm) && rt.HasValue && rt.Value > 0.0)
                                {
                                    double safeRt = Math.Round(MatchAnalyticsProHelper.ClampCoord(rt.Value, 0.0, 10.0), 2);
                                    lock (syncLock) { map[nm] = safeRt; }
                                }
                            }
                            catch { }
                            finally { finishSlot(); }
                        });
                    }
                    catch { finishSlot(); }
                },
                () => onDone(map));
        }

        private void MatchMapsReadSingleActionZones(TypedValue zoneTv, Action<double, double, double> onDone)
        {
            if (!IsLiveTypedValue(zoneTv))
            {
                onDone(0.0, 0.0, 0.0);
                return;
            }

            try
            {
                // Verified live FM27 FourCC keys on HomeTeamActionZonesData / AwayTeamActionZonesData DynamicReference:
                // tTk7 = Defensive Third, ESQI = Middle Third, 172I = Attacking Third
                var dyn = zoneTv.Get()?.TryCast<DynamicReference>();
                if (dyn != null)
                {
                    double? d = TvToStatDouble(ReadDynamicProp(dyn, "DefensiveThird", Cc("tTk7")));
                    double? m = TvToStatDouble(ReadDynamicProp(dyn, "MiddleThird", Cc("ESQI")));
                    double? a = TvToStatDouble(ReadDynamicProp(dyn, "AttackingThird", Cc("172I")));
                    if ((d.HasValue && d.Value > 0.0) || (m.HasValue && m.Value > 0.0) || (a.HasValue && a.Value > 0.0))
                    {
                        var normDyn = MatchAnalyticsProHelper.NormalizeActionZones(d, m, a);
                        onDone(normDyn.defensive, normDyn.middle, normDyn.attacking);
                        return;
                    }
                }

                var directList = TryGetTypedList(zoneTv);
                if (directList != null && directList.Count >= 3)
                {
                    var norm = MatchAnalyticsProHelper.NormalizeActionZones(
                        TvToStatDouble(directList[0]),
                        TvToStatDouble(directList[1]),
                        TvToStatDouble(directList[2]));
                    onDone(norm.defensive, norm.middle, norm.attacking);
                    return;
                }

                MatchMapsReadContainerProps(zoneTv, new List<string>(MatchAnalyticsProHelper.ActionZonesDataProps), 240, zv =>
                {
                    try
                    {
                        double? defVal = TvToStatDouble(zv.GetValueOrDefault("DefensiveThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("OwnThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("LeftThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("Zone0"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("Zone1"));
                        double? midVal = TvToStatDouble(zv.GetValueOrDefault("MiddleThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("MidfieldThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("CentreThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("CenterThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("Zone2"));
                        double? attVal = TvToStatDouble(zv.GetValueOrDefault("AttackingThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("OppositionThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("RightThird"))
                            ?? TvToStatDouble(zv.GetValueOrDefault("Zone3"));

                        if (!defVal.HasValue && !midVal.HasValue && !attVal.HasValue)
                        {
                            string[] listKeys = new[] { "Zones", "Values", "Data", "Percentages", "ActionZones", "Items" };
                            for (int i = 0; i < listKeys.Length; i++)
                            {
                                var zList = TryGetTypedList(zv.GetValueOrDefault(listKeys[i]));
                                if (zList != null && zList.Count >= 3)
                                {
                                    defVal = TvToStatDouble(zList[0]);
                                    midVal = TvToStatDouble(zList[1]);
                                    attVal = TvToStatDouble(zList[2]);
                                    break;
                                }
                            }
                        }

                        var norm = MatchAnalyticsProHelper.NormalizeActionZones(defVal, midVal, attVal);
                        onDone(norm.defensive, norm.middle, norm.attacking);
                    }
                    catch
                    {
                        onDone(0.0, 0.0, 0.0);
                    }
                });
            }
            catch
            {
                onDone(0.0, 0.0, 0.0);
            }
        }

        private void MatchMapsReadHeatPlayerList(
            TypedValue listTv,
            string side,
            Action<List<MatchMapsHeatPlayerRecord>> onDone)
        {
            var list = TryGetTypedList(listTv);
            int count = Math.Min(list != null ? list.Count : 0, MatchAnalyticsProHelper.MaxHeatMapPlayers);
            if (count == 0)
            {
                onDone(new List<MatchMapsHeatPlayerRecord>());
                return;
            }

            var records = new MatchMapsHeatPlayerRecord[count];
            var personRefs = new InteropReference[count];
            var hpProps = new List<string>(MatchAnalyticsProHelper.HeatMapPlayerProps);

            BoundedAsyncWindow.Run(
                count,
                BoundedAsyncWindow.DefaultBindWindow,
                (idx, finishSlot) =>
                {
                    try
                    {
                        TypedValue elem = null;
                        try { elem = list[idx]; } catch { }
                        if (!IsLiveTypedValue(elem)) { finishSlot(); return; }

                        MatchMapsReadContainerProps(elem, hpProps, 220, hv =>
                        {
                            try
                            {
                                var pref = AsLiveRef(hv.GetValueOrDefault("Player"));
                                personRefs[idx] = pref;
                                records[idx] = new MatchMapsHeatPlayerRecord
                                {
                                    Side = side,
                                    Uid = TvToStatLong(hv.GetValueOrDefault("UniqueId")) ?? 0,
                                    Name = TvToStrOrDyn(hv.GetValueOrDefault("Name")),
                                    Position = FirstNonEmptyText(TvToStrOrDyn(hv.GetValueOrDefault("Position")), TvToStrOrDyn(hv.GetValueOrDefault("PositionShort"))),
                                    SquadNumber = (int)(TvToStatLong(hv.GetValueOrDefault("SquadNumber")) ?? 0),
                                    PlayerIndex = (int)(TvToStatLong(hv.GetValueOrDefault("PlayerIndex")) ?? idx),
                                    IsSub = TvToBool(hv.GetValueOrDefault("IsSub")),
                                    Rating = Math.Round(MatchAnalyticsProHelper.ClampCoord(TvToStatDouble(hv.GetValueOrDefault("Rating")) ?? 0.0, 0.0, 10.0), 2)
                                };
                            }
                            catch { }
                            finally { finishSlot(); }
                        });
                    }
                    catch { finishSlot(); }
                },
                () =>
                {
                    // Resolve missing names/UIDs/positions from Person InteropReferences
                    var needResolveIndices = new List<int>();
                    for (int i = 0; i < count; i++)
                    {
                        if (records[i] != null && personRefs[i] != null
                            && (string.IsNullOrEmpty(records[i].Name) || records[i].Uid <= 0))
                        {
                            needResolveIndices.Add(i);
                        }
                    }

                    Action emitList = () =>
                    {
                        var outList = new List<MatchMapsHeatPlayerRecord>(count);
                        for (int i = 0; i < count; i++)
                        {
                            var rec = records[i];
                            if (rec == null) continue;
                            if (string.IsNullOrWhiteSpace(rec.Name))
                                rec.Name = $"Cầu thủ #{MiniJson.Num(rec.SquadNumber > 0 ? rec.SquadNumber : i + 1)}";
                            outList.Add(rec);
                        }
                        onDone(outList);
                    };

                    if (needResolveIndices.Count == 0)
                    {
                        emitList();
                        return;
                    }

                    var pProps = new List<string>(MatchAnalyticsProHelper.PersonResolveProps);
                    BoundedAsyncWindow.Run(
                        needResolveIndices.Count,
                        BoundedAsyncWindow.DefaultBindWindow,
                        (rIdx, finishPerson) =>
                        {
                            int slot = needResolveIndices[rIdx];
                            var pref = personRefs[slot];
                            try
                            {
                                BindObjPropsWithContext(
                                    pref,
                                    pProps,
                                    240,
                                    false,
                                    _cachedMgrRef,
                                    _cachedTeamRef,
                                    _cachedClubRef,
                                    (pv, _) =>
                                    {
                                        try
                                        {
                                            long uid = TvToLong(pv.GetValueOrDefault("UniqueId")) ?? 0;
                                            int dbIdx = ExtractCategoryDbIndex(pref, EntityCategory.Person);
                                            string refKey = RefKeyHelper.BuildRefKey(EntityCategory.Person, uid, dbIdx, $"hmp_{side}_{MiniJson.Num(slot)}");
                                            CacheEntity(refKey, pref);
                                            if (uid > 0) CacheEntity($"p_{MiniJson.Num(uid)}", pref);

                                            var rec = records[slot];
                                            if (uid > 0) rec.Uid = uid;
                                            rec.RefKey = refKey;
                                            string nm = FirstNonEmptyText(TvToStr(pv.GetValueOrDefault("Name")), TvToStr(pv.GetValueOrDefault("ShortName")));
                                            if (!string.IsNullOrEmpty(nm)) rec.Name = nm;
                                            string pos = FirstNonEmptyText(TvToStr(pv.GetValueOrDefault("PositionCombinedString")), TvToStr(pv.GetValueOrDefault("NaturalPositionShortString")));
                                            if (!string.IsNullOrEmpty(pos)) rec.Position = pos;
                                            if (rec.SquadNumber <= 0)
                                                rec.SquadNumber = (int)(TvToStatLong(pv.GetValueOrDefault("SquadNumber")) ?? 0);
                                        }
                                        catch { }
                                        finally { finishPerson(); }
                                    });
                            }
                            catch { finishPerson(); }
                        },
                        emitList);
                });
        }

        private void MatchMapsTryReadHeatGrid(TypedValue heatMapTv, Action<double[][]> onDone)
        {
            if (!IsLiveTypedValue(heatMapTv))
            {
                onDone(null);
                return;
            }

            try
            {
                var props = new List<string>(MatchAnalyticsProHelper.HeatMapContainerProps);
                MatchMapsReadContainerProps(heatMapTv, props, 240, hmVals =>
                {
                    try
                    {
                        string[] keys = new[] { "Grid", "Cells", "Data", "Values", "TeamMatchVisualisationData" };
                        for (int i = 0; i < keys.Length; i++)
                        {
                            var tv = hmVals.GetValueOrDefault(keys[i]);
                            if (!IsLiveTypedValue(tv)) continue;
                            var parsed = MatchMapsParseGrid6x4(tv);
                            if (parsed != null)
                            {
                                onDone(parsed);
                                return;
                            }
                        }
                        onDone(null);
                    }
                    catch
                    {
                        onDone(null);
                    }
                });
            }
            catch
            {
                onDone(null);
            }
        }

        private double[][] MatchMapsParseGrid6x4(TypedValue gridTv)
        {
            var outer = TryGetTypedList(gridTv);
            if (outer == null || outer.Count == 0) return null;

            var flat = new List<double>(24);
            for (int i = 0; i < outer.Count && flat.Count < 24; i++)
            {
                TypedValue elem = null;
                try { elem = outer[i]; } catch { }
                if (elem == null || elem.IsNull) continue;

                var inner = TryGetTypedList(elem);
                if (inner != null && inner.Count > 0)
                {
                    for (int j = 0; j < inner.Count && flat.Count < 24; j++)
                    {
                        double? v = TvToStatDouble(inner[j]);
                        if (v.HasValue) flat.Add(MatchAnalyticsProHelper.ClampCoord(v.Value, 0.0, 100.0));
                    }
                }
                else
                {
                    double? v = TvToStatDouble(elem);
                    if (v.HasValue) flat.Add(MatchAnalyticsProHelper.ClampCoord(v.Value, 0.0, 100.0));
                }
            }

            if (flat.Count < 6) return null;
            while (flat.Count < 24) flat.Add(0.0);

            var grid = new double[6][];
            for (int c = 0; c < 6; c++)
            {
                grid[c] = new double[4];
                for (int r = 0; r < 4; r++)
                    grid[c][r] = Math.Round(flat[c * 4 + r], 1);
            }
            return grid;
        }

        private void MatchMapsReadContainerProps(
            TypedValue containerTv,
            List<string> props,
            int waitMs,
            Action<Dictionary<string, TypedValue>> onDone)
        {
            if (containerTv == null || containerTv.IsNull || props == null || props.Count == 0)
            {
                onDone(new Dictionary<string, TypedValue>());
                return;
            }

            try
            {
                var dynRef = containerTv.Get()?.TryCast<DynamicReference>();
                if (dynRef != null)
                {
                    var dict = new Dictionary<string, TypedValue>(props.Count);
                    for (int i = 0; i < props.Count; i++)
                    {
                        string p = props[i];
                        var v = ReadDynamicProp(dynRef, p);
                        if (v != null && !v.IsNull) dict[p] = v;
                    }
                    onDone(dict);
                    return;
                }

                var liveRef = AsLiveRef(containerTv);
                if (liveRef != null)
                {
                    BindObjPropsWithContext(
                        liveRef,
                        props,
                        waitMs,
                        false,
                        _cachedMgrRef,
                        _cachedTeamRef,
                        _cachedClubRef,
                        (vals, _) => onDone(vals ?? new Dictionary<string, TypedValue>()));
                    return;
                }

                ReadDynamicOrInteropProps(containerTv, props, waitMs, vals =>
                    onDone(vals ?? new Dictionary<string, TypedValue>()));
            }
            catch
            {
                onDone(new Dictionary<string, TypedValue>());
            }
        }

        private static MatchMapsShotMapRecord MatchMapsReconcileShotMap(
            MatchMapsShotMapRecord shotMap,
            double? fixtureXg,
            int? fixtureGoals,
            int fixtureShots,
            int fixtureOnTarget)
        {
            double xg = shotMap.ExpectedGoals > 0.0 ? shotMap.ExpectedGoals : (fixtureXg ?? 0.0);
            int goals = shotMap.Goals > 0 ? shotMap.Goals : (fixtureGoals ?? 0);
            int shots = Math.Max(shotMap.Shots, fixtureShots);
            int onTarget = Math.Max(shotMap.ShotsOnTarget, fixtureOnTarget);
            return MatchAnalyticsProHelper.NormalizeShotMapStats(
                xg,
                goals,
                shots,
                onTarget,
                shotMap.ShotsSaved,
                shotMap.ShotsBlocked,
                shotMap.ShotsMissed,
                shotMap.WithFeet,
                shotMap.WithHead,
                shotMap.SetPiece,
                shotMap.PerformanceSummary,
                shotMap.Locations,
                shotMap.AssistZones);
        }

        private static void MatchMapsEnrichHeatMapPlayers(
            List<MatchMapsHeatPlayerRecord> heatPlayers,
            MatchMapsPassMapRecord homePassMap,
            MatchMapsPassMapRecord awayPassMap)
        {
            if (heatPlayers == null) return;

            // If HeatMap lists were empty, synthesize player activity entries from PassMap nodes
            if (heatPlayers.Count == 0)
            {
                for (int i = 0; i < homePassMap.Players.Count; i++)
                {
                    var n = homePassMap.Players[i];
                    heatPlayers.Add(new MatchMapsHeatPlayerRecord
                    {
                        Side = "home",
                        Uid = n.Uid,
                        RefKey = n.RefKey,
                        Name = n.Name,
                        Position = n.Position,
                        SquadNumber = n.SquadNumber,
                        PlayerIndex = i,
                        IsSub = n.IsSub,
                        AvgX = n.X,
                        AvgY = n.Y,
                        Passes = n.Passes,
                        CompletionPct = n.CompletionPct,
                        Rating = n.Rating,
                        HeatGrid = MatchAnalyticsProHelper.BuildPlayerActivityGrid(n.X, n.Y, n.Position, n.Passes)
                    });
                }
                for (int i = 0; i < awayPassMap.Players.Count; i++)
                {
                    var n = awayPassMap.Players[i];
                    heatPlayers.Add(new MatchMapsHeatPlayerRecord
                    {
                        Side = "away",
                        Uid = n.Uid,
                        RefKey = n.RefKey,
                        Name = n.Name,
                        Position = n.Position,
                        SquadNumber = n.SquadNumber,
                        PlayerIndex = i,
                        IsSub = n.IsSub,
                        AvgX = n.X,
                        AvgY = n.Y,
                        Passes = n.Passes,
                        CompletionPct = n.CompletionPct,
                        Rating = n.Rating,
                        HeatGrid = MatchAnalyticsProHelper.BuildPlayerActivityGrid(n.X, n.Y, n.Position, n.Passes)
                    });
                }
                return;
            }

            for (int i = 0; i < heatPlayers.Count; i++)
            {
                var hp = heatPlayers[i];
                var sourceNodes = hp.Side == "away" ? awayPassMap.Players : homePassMap.Players;
                MatchMapsPassNodeRecord matched = null;
                for (int j = 0; j < sourceNodes.Count; j++)
                {
                    var cand = sourceNodes[j];
                    if ((hp.Uid > 0 && cand.Uid == hp.Uid)
                        || (!string.IsNullOrEmpty(hp.Name) && string.Equals(hp.Name, cand.Name, StringComparison.OrdinalIgnoreCase))
                        || (hp.SquadNumber > 0 && cand.SquadNumber == hp.SquadNumber))
                    {
                        matched = cand;
                        break;
                    }
                }

                if (matched != null)
                {
                    hp.AvgX = matched.X;
                    hp.AvgY = matched.Y;
                    if (hp.Passes <= 0) hp.Passes = matched.Passes;
                    if (hp.CompletionPct <= 0.0) hp.CompletionPct = matched.CompletionPct;
                    if (hp.Rating <= 0.0) hp.Rating = matched.Rating;
                    if (string.IsNullOrEmpty(hp.Position)) hp.Position = matched.Position;
                    if (string.IsNullOrEmpty(hp.RefKey)) hp.RefKey = matched.RefKey;
                }
                else
                {
                    var inferred = MatchAnalyticsProHelper.InferPositionPitchCoords(hp.Position, hp.PlayerIndex, 11);
                    hp.AvgX = inferred.x;
                    hp.AvgY = inferred.y;
                }

                if (hp.HeatGrid == null)
                    hp.HeatGrid = MatchAnalyticsProHelper.BuildPlayerActivityGrid(hp.AvgX, hp.AvgY, hp.Position, hp.Passes);
            }
        }

        private static string MatchMapsSerializeError(string error, string side)
        {
            return MatchMapsSerializeUnavailableCore(false, error ?? "Unknown error", "", side);
        }

        private static string MatchMapsSerializeUnavailable(string side, string reason)
        {
            return MatchMapsSerializeUnavailableCore(true, "", reason ?? "", side);
        }

        private static string MatchMapsSerializeUnavailableCore(bool ok, string error, string reason, string side)
        {
            var sb = new StringBuilder(512);
            sb.Append("{");
            sb.Append($"\"ok\":{(ok ? "true" : "false")},");
            sb.Append("\"available\":false,");
            if (!string.IsNullOrEmpty(error)) sb.Append($"\"error\":{MiniJson.Esc(error)},");
            if (!string.IsNullOrEmpty(reason)) sb.Append($"\"reason\":{MiniJson.Esc(reason)},");
            sb.Append($"\"side\":{MiniJson.Esc(side)},");
            sb.Append("\"activeSide\":\"home\",");
            sb.Append("\"fixture\":{");
            sb.Append("\"name\":\"\",\"date\":\"\",\"competition\":\"\",\"opponent\":\"\",\"venue\":\"\",");
            sb.Append("\"homeTeam\":\"\",\"awayTeam\":\"\",\"homeTeamUid\":0,\"awayTeamUid\":0,");
            sb.Append("\"homeScore\":null,\"awayScore\":null,\"homeShots\":0,\"awayShots\":0,");
            sb.Append("\"homeShotsOnTarget\":0,\"awayShotsOnTarget\":0,\"homePossession\":null,\"awayPossession\":null,");
            sb.Append("\"managedSide\":\"home\",\"potm\":\"\",\"potmUid\":0,\"potmRefKey\":\"\",\"potmRating\":0,");
            sb.Append("\"summary\":\"\",\"keyFindings\":[]");
            sb.Append("},");
            var emptyShot = MatchAnalyticsProHelper.NormalizeShotMapStats(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "", null, null);
            sb.Append("\"homeShotMap\":");
            MatchMapsAppendShotMapJson(sb, emptyShot);
            sb.Append(",\"awayShotMap\":");
            MatchMapsAppendShotMapJson(sb, emptyShot);
            sb.Append(",\"homePassMap\":{\"players\":[],\"links\":[],\"completionPct\":0,\"playersIncluded\":\"\"}");
            sb.Append(",\"awayPassMap\":{\"players\":[],\"links\":[],\"completionPct\":0,\"playersIncluded\":\"\"}");
            sb.Append(",\"actionZones\":{\"summary\":\"\",\"homeZones\":[0,0,0],\"awayZones\":[0,0,0],\"homeThirds\":{\"defensive\":0,\"middle\":0,\"attacking\":0},\"awayThirds\":{\"defensive\":0,\"middle\":0,\"attacking\":0}}");
            sb.Append(",\"heatMapPlayers\":[],\"momentum\":[]");
            sb.Append("}");
            return sb.ToString();
        }

        private static string MatchMapsSerializeResponse(
            bool available,
            string requestedSide,
            string activeSide,
            string managedSide,
            MatchMapsFixtureMeta meta,
            MatchMapsShotMapRecord homeShotMap,
            MatchMapsShotMapRecord awayShotMap,
            MatchMapsPassMapRecord homePassMap,
            MatchMapsPassMapRecord awayPassMap,
            MatchMapsActionZonesRecord actionZones,
            List<MatchMapsHeatPlayerRecord> heatPlayers,
            List<MatchMapsMomentumRecord> momentum)
        {
            var sb = new StringBuilder(4096);
            sb.Append("{");
            sb.Append("\"ok\":true,");
            sb.Append($"\"available\":{(available ? "true" : "false")},");
            sb.Append($"\"side\":{MiniJson.Esc(requestedSide)},");
            sb.Append($"\"activeSide\":{MiniJson.Esc(activeSide)},");

            sb.Append("\"fixture\":{");
            sb.Append($"\"name\":{MiniJson.Esc(meta.Name ?? "")},");
            sb.Append($"\"date\":{MiniJson.Esc(meta.Date ?? "")},");
            sb.Append($"\"competition\":{MiniJson.Esc(meta.Competition ?? "")},");
            sb.Append($"\"opponent\":{MiniJson.Esc(meta.Opponent ?? "")},");
            sb.Append($"\"venue\":{MiniJson.Esc(meta.Venue ?? "")},");
            sb.Append($"\"homeTeam\":{MiniJson.Esc(meta.HomeTeam ?? "")},");
            sb.Append($"\"awayTeam\":{MiniJson.Esc(meta.AwayTeam ?? "")},");
            sb.Append($"\"homeTeamUid\":{MiniJson.Num(meta.HomeTeamUid)},");
            sb.Append($"\"awayTeamUid\":{MiniJson.Num(meta.AwayTeamUid)},");
            sb.Append($"\"homeScore\":{(meta.HomeScore.HasValue ? MiniJson.Num(meta.HomeScore.Value) : "null")},");
            sb.Append($"\"awayScore\":{(meta.AwayScore.HasValue ? MiniJson.Num(meta.AwayScore.Value) : "null")},");
            sb.Append($"\"homeShots\":{MiniJson.Num(meta.HomeShots)},");
            sb.Append($"\"awayShots\":{MiniJson.Num(meta.AwayShots)},");
            sb.Append($"\"homeShotsOnTarget\":{MiniJson.Num(meta.HomeShotsOnTarget)},");
            sb.Append($"\"awayShotsOnTarget\":{MiniJson.Num(meta.AwayShotsOnTarget)},");
            sb.Append($"\"homePossession\":{(meta.HomePossession.HasValue ? MiniJson.Num(meta.HomePossession.Value) : "null")},");
            sb.Append($"\"awayPossession\":{(meta.AwayPossession.HasValue ? MiniJson.Num(meta.AwayPossession.Value) : "null")},");
            sb.Append($"\"managedSide\":{MiniJson.Esc(managedSide)},");
            sb.Append($"\"potm\":{MiniJson.Esc(meta.Potm ?? "")},");
            sb.Append($"\"potmUid\":{MiniJson.Num(meta.PotmUid)},");
            sb.Append($"\"potmRefKey\":{MiniJson.Esc(meta.PotmRefKey ?? "")},");
            sb.Append($"\"potmRating\":{MiniJson.Num(meta.PotmRating)},");
            sb.Append($"\"summary\":{MiniJson.Esc(meta.Summary ?? "")},");
            sb.Append("\"keyFindings\":[");
            for (int i = 0; i < meta.KeyFindings.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(meta.KeyFindings[i]));
            }
            sb.Append("]},");

            sb.Append("\"homeShotMap\":");
            MatchMapsAppendShotMapJson(sb, homeShotMap);
            sb.Append(",\"awayShotMap\":");
            MatchMapsAppendShotMapJson(sb, awayShotMap);

            sb.Append(",\"homePassMap\":");
            MatchMapsAppendPassMapJson(sb, homePassMap);
            sb.Append(",\"awayPassMap\":");
            MatchMapsAppendPassMapJson(sb, awayPassMap);

            sb.Append(",\"actionZones\":{");
            sb.Append($"\"summary\":{MiniJson.Esc(actionZones.Summary ?? "")},");
            sb.Append($"\"homeZones\":[{MiniJson.Num(actionZones.HomeDef)},{MiniJson.Num(actionZones.HomeMid)},{MiniJson.Num(actionZones.HomeAtt)}],");
            sb.Append($"\"awayZones\":[{MiniJson.Num(actionZones.AwayDef)},{MiniJson.Num(actionZones.AwayMid)},{MiniJson.Num(actionZones.AwayAtt)}],");
            sb.Append($"\"homeThirds\":{{\"defensive\":{MiniJson.Num(actionZones.HomeDef)},\"middle\":{MiniJson.Num(actionZones.HomeMid)},\"attacking\":{MiniJson.Num(actionZones.HomeAtt)}}},");
            sb.Append($"\"awayThirds\":{{\"defensive\":{MiniJson.Num(actionZones.AwayDef)},\"middle\":{MiniJson.Num(actionZones.AwayMid)},\"attacking\":{MiniJson.Num(actionZones.AwayAtt)}}}");
            sb.Append("},");

            sb.Append("\"heatMapPlayers\":[");
            for (int i = 0; i < heatPlayers.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var hp = heatPlayers[i];
                sb.Append("{");
                sb.Append($"\"side\":{MiniJson.Esc(hp.Side)},");
                sb.Append($"\"uid\":{MiniJson.Num(hp.Uid)},");
                sb.Append($"\"refKey\":{MiniJson.Esc(hp.RefKey ?? "")},");
                sb.Append($"\"name\":{MiniJson.Esc(hp.Name ?? "")},");
                sb.Append($"\"position\":{MiniJson.Esc(hp.Position ?? "")},");
                sb.Append($"\"squadNumber\":{MiniJson.Num(hp.SquadNumber)},");
                sb.Append($"\"playerIndex\":{MiniJson.Num(hp.PlayerIndex)},");
                sb.Append($"\"isSub\":{(hp.IsSub ? "true" : "false")},");
                sb.Append($"\"avgX\":{MiniJson.Num(hp.AvgX)},");
                sb.Append($"\"avgY\":{MiniJson.Num(hp.AvgY)},");
                sb.Append($"\"passes\":{MiniJson.Num(hp.Passes)},");
                sb.Append($"\"completionPct\":{MiniJson.Num(hp.CompletionPct)},");
                sb.Append($"\"rating\":{MiniJson.Num(hp.Rating)},");
                sb.Append("\"heatGrid\":[");
                if (hp.HeatGrid != null && hp.HeatGrid.Length == 6)
                {
                    for (int c = 0; c < 6; c++)
                    {
                        if (c > 0) sb.Append(",");
                        sb.Append("[");
                        double[] col = hp.HeatGrid[c];
                        for (int r = 0; r < 4; r++)
                        {
                            if (r > 0) sb.Append(",");
                            double v = (col != null && r < col.Length) ? col[r] : 0.0;
                            sb.Append(MiniJson.Num(v));
                        }
                        sb.Append("]");
                    }
                }
                sb.Append("]}");
            }
            sb.Append("],");

            sb.Append("\"momentum\":[");
            for (int i = 0; i < momentum.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var m = momentum[i];
                sb.Append("{");
                sb.Append($"\"minute\":{MiniJson.Num(m.Minute)},");
                sb.Append($"\"homeMomentum\":{MiniJson.Num(m.HomeMomentum)},");
                sb.Append($"\"awayMomentum\":{MiniJson.Num(m.AwayMomentum)},");
                sb.Append($"\"delta\":{MiniJson.Num(m.Delta)},");
                sb.Append($"\"homeXg\":{MiniJson.Num(m.HomeXg)},");
                sb.Append($"\"awayXg\":{MiniJson.Num(m.AwayXg)},");
                sb.Append($"\"homeGoals\":{MiniJson.Num(m.HomeGoals)},");
                sb.Append($"\"awayGoals\":{MiniJson.Num(m.AwayGoals)}");
                if (!string.IsNullOrEmpty(m.EventText))
                    sb.Append($",\"event\":{MiniJson.Esc(m.EventText)}");
                sb.Append("}");
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private static void MatchMapsAppendShotMapJson(StringBuilder sb, MatchMapsShotMapRecord sm)
        {
            sb.Append("{");
            sb.Append($"\"expectedGoals\":{MiniJson.Num(sm.ExpectedGoals)},");
            sb.Append($"\"goals\":{MiniJson.Num(sm.Goals)},");
            sb.Append($"\"shots\":{MiniJson.Num(sm.Shots)},");
            sb.Append($"\"shotsOnTarget\":{MiniJson.Num(sm.ShotsOnTarget)},");
            sb.Append($"\"shotsSaved\":{MiniJson.Num(sm.ShotsSaved)},");
            sb.Append($"\"shotsBlocked\":{MiniJson.Num(sm.ShotsBlocked)},");
            sb.Append($"\"shotsMissed\":{MiniJson.Num(sm.ShotsMissed)},");
            sb.Append($"\"withFeet\":{MiniJson.Num(sm.WithFeet)},");
            sb.Append($"\"withHead\":{MiniJson.Num(sm.WithHead)},");
            sb.Append($"\"setPiece\":{MiniJson.Num(sm.SetPiece)},");
            sb.Append($"\"xgDelta\":{MiniJson.Num(sm.XgDelta)},");
            sb.Append($"\"conversionPct\":{MiniJson.Num(sm.ConversionPct)},");
            sb.Append($"\"onTargetPct\":{MiniJson.Num(sm.OnTargetPct)},");
            sb.Append($"\"xgPerShot\":{MiniJson.Num(sm.XgPerShot)},");
            sb.Append($"\"clinicalRating\":{MiniJson.Esc(sm.ClinicalRating)},");
            sb.Append($"\"performanceSummary\":{MiniJson.Esc(sm.PerformanceSummary ?? "")},");
            sb.Append("\"locations\":[");
            for (int i = 0; i < sm.Locations.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var loc = sm.Locations[i];
                sb.Append("{");
                sb.Append($"\"zone\":{MiniJson.Esc(loc.Zone)},");
                sb.Append($"\"label\":{MiniJson.Esc(loc.Label)},");
                sb.Append($"\"count\":{MiniJson.Num(loc.Count)},");
                sb.Append($"\"xg\":{MiniJson.Num(loc.Xg)}");
                if (loc.X.HasValue) sb.Append($",\"x\":{MiniJson.Num(loc.X.Value)}");
                if (loc.Y.HasValue) sb.Append($",\"y\":{MiniJson.Num(loc.Y.Value)}");
                if (!string.IsNullOrEmpty(loc.Outcome)) sb.Append($",\"outcome\":{MiniJson.Esc(loc.Outcome)}");
                if (loc.Minute.HasValue) sb.Append($",\"minute\":{MiniJson.Num(loc.Minute.Value)}");
                if (!string.IsNullOrEmpty(loc.PlayerName)) sb.Append($",\"playerName\":{MiniJson.Esc(loc.PlayerName)}");
                sb.Append("}");
            }
            sb.Append("],");
            sb.Append("\"assistZones\":{");
            sb.Append($"\"insideBox\":{MiniJson.Num(sm.AssistZones.InsideBox)},");
            sb.Append($"\"outsideBoxCentral\":{MiniJson.Num(sm.AssistZones.OutsideBoxCentral)},");
            sb.Append($"\"outsideBoxLeft\":{MiniJson.Num(sm.AssistZones.OutsideBoxLeft)},");
            sb.Append($"\"outsideBoxRight\":{MiniJson.Num(sm.AssistZones.OutsideBoxRight)},");
            sb.Append($"\"ownHalf\":{MiniJson.Num(sm.AssistZones.OwnHalf)}");
            sb.Append("}}");
        }

        private static void MatchMapsAppendPassMapJson(StringBuilder sb, MatchMapsPassMapRecord pm)
        {
            sb.Append("{");
            sb.Append("\"players\":[");
            for (int i = 0; i < pm.Players.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var p = pm.Players[i];
                sb.Append("{");
                sb.Append($"\"id\":{MiniJson.Esc(p.Id)},");
                sb.Append($"\"uid\":{MiniJson.Num(p.Uid)},");
                sb.Append($"\"refKey\":{MiniJson.Esc(p.RefKey ?? "")},");
                sb.Append($"\"name\":{MiniJson.Esc(p.Name ?? "")},");
                sb.Append($"\"position\":{MiniJson.Esc(p.Position ?? "")},");
                sb.Append($"\"squadNumber\":{MiniJson.Num(p.SquadNumber)},");
                sb.Append($"\"x\":{MiniJson.Num(p.X)},");
                sb.Append($"\"y\":{MiniJson.Num(p.Y)},");
                sb.Append($"\"hasLiveCoords\":{(p.HasLiveCoords ? "true" : "false")},");
                sb.Append($"\"passes\":{MiniJson.Num(p.Passes)},");
                sb.Append($"\"totalCombinations\":{MiniJson.Num(p.TotalCombinations)},");
                sb.Append($"\"passMapSize\":{MiniJson.Num(p.PassMapSize)},");
                sb.Append($"\"completionPct\":{MiniJson.Num(p.CompletionPct)},");
                sb.Append($"\"rating\":{MiniJson.Num(p.Rating)},");
                sb.Append($"\"isSub\":{(p.IsSub ? "true" : "false")}");
                sb.Append("}");
            }
            sb.Append("],\"links\":[");
            for (int i = 0; i < pm.Links.Count; i++)
            {
                if (i > 0) sb.Append(",");
                var l = pm.Links[i];
                sb.Append("{");
                sb.Append($"\"from\":{MiniJson.Esc(l.From)},");
                sb.Append($"\"to\":{MiniJson.Esc(l.To)},");
                sb.Append($"\"fromName\":{MiniJson.Esc(l.FromName ?? "")},");
                sb.Append($"\"toName\":{MiniJson.Esc(l.ToName ?? "")},");
                sb.Append($"\"count\":{MiniJson.Num(l.Count)},");
                sb.Append($"\"size\":{MiniJson.Num(l.Size)},");
                sb.Append($"\"colorScale\":{MiniJson.Num(l.ColorScale)}");
                sb.Append("}");
            }
            sb.Append($"],\"completionPct\":{MiniJson.Num(pm.CompletionPct)},");
            sb.Append($"\"playersIncluded\":{MiniJson.Esc(pm.PlayersIncluded ?? "")}");
            sb.Append("}");
        }
    }
}
